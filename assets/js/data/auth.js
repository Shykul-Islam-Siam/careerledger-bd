'use strict';
// Sign-up, log-in, password reset and session start/end (Supabase email + password).

const AUTH_FORMS = {login:'#login-form', register:'#register-form', forgot:'#forgot-form', recovery:'#recovery-form'};
let recoveryMode = false;
let lastAuthMessage = null;   // {key, params, type} so the message re-translates on language change

// Messages are translation keys; `raw` shows a server message as-is.
function setAuthMessage(key, type = 'error', params = {}, raw = null) {
  lastAuthMessage = key || raw ? {key, type, params, raw} : null;
  const box = $('#auth-error');
  box.textContent = raw ?? (key ? t(key, params) : '');
  box.className = `alert alert-${type}`;
  box.classList.toggle('hidden', !lastAuthMessage);
}
const clearAuthMessage = () => setAuthMessage(null);
function rerenderAuthMessage() {
  if (lastAuthMessage) setAuthMessage(lastAuthMessage.key, lastAuthMessage.type, lastAuthMessage.params, lastAuthMessage.raw);
}
function switchAuthTab(tab) {
  $$('.auth-tab').forEach(button => button.classList.toggle('active', button.dataset.authTab === tab));
  $('.auth-tabs').classList.toggle('hidden', tab === 'forgot' || tab === 'recovery');
  for (const [name, selector] of Object.entries(AUTH_FORMS)) $(selector).classList.toggle('hidden', name !== tab);
  popIn($(AUTH_FORMS[tab]), {from:'translateY(6px)', duration:220});
  clearAuthMessage();
}
async function withBusy(form, task) {
  const button = form.querySelector('button[type="submit"]');
  if (button) button.disabled = true;
  try { return await task(); } finally { if (button) button.disabled = false; }
}
function showAuthScreen() {
  $('#app-shell').classList.add('hidden');
  $('#auth-screen').classList.remove('hidden');
}
// Known Supabase auth errors get a translated message; others are shown as sent.
function authErrorMessage(error) {
  const message = String(error?.message || error || '');
  if (/confirm/i.test(message)) return {key:'auth.errConfirm'};
  if (/invalid login|invalid credentials/i.test(message)) return {key:'auth.errInvalid'};
  if (/rate limit|too many/i.test(message)) return {key:'auth.errRateLimit'};
  if (/password/i.test(message) && /(weak|short|least)/i.test(message)) return {key:'auth.errPasswordShort'};
  if (/failed to fetch|network/i.test(message)) return {key:'auth.errNetwork'};
  return {raw:message};
}
function showAuthError(error) {
  const m = authErrorMessage(error);
  setAuthMessage(m.key || null, 'error', {}, m.raw || null);
}

async function register(event) {
  event.preventDefault(); clearAuthMessage();
  const formEl = event.currentTarget;
  const form = new FormData(formEl);
  const name = clean(form.get('name'));
  const email = clean(form.get('email')).toLowerCase();
  const password = String(form.get('password') || '');
  if (password.length < 8) return setAuthMessage('auth.errPasswordShort');
  if (password !== String(form.get('confirm') || '')) return setAuthMessage('auth.errMismatch');
  await withBusy(formEl, async () => {
    const {data, error} = await sb.auth.signUp({email, password, options:{data:{name}, emailRedirectTo:appUrl()}});
    if (error) return showAuthError(error);
    if (!data.session) {
      switchAuthTab('login');
      $('#login-form [name="email"]').value = email;
      setAuthMessage('auth.confirmSent', 'info', {email});
    }
    // With a session (email confirmation off), onAuthStateChange opens the app.
  });
}

async function login(event) {
  event.preventDefault(); clearAuthMessage();
  const formEl = event.currentTarget;
  const form = new FormData(formEl);
  const email = clean(form.get('email')).toLowerCase();
  const password = String(form.get('password') || '');
  await withBusy(formEl, async () => {
    const {error} = await sb.auth.signInWithPassword({email, password});
    if (error) return showAuthError(error);
    setAuthMessage('auth.loading', 'info');
  });
}

async function requestPasswordReset(event) {
  event.preventDefault(); clearAuthMessage();
  const formEl = event.currentTarget;
  const email = clean(new FormData(formEl).get('email')).toLowerCase();
  await withBusy(formEl, async () => {
    const {error} = await sb.auth.resetPasswordForEmail(email, {redirectTo:appUrl()});
    if (error) return showAuthError(error);
    setAuthMessage('auth.resetSent', 'info', {email});
  });
}

async function setNewPassword(event) {
  event.preventDefault(); clearAuthMessage();
  const formEl = event.currentTarget;
  const form = new FormData(formEl);
  const password = String(form.get('password') || '');
  if (password.length < 8) return setAuthMessage('auth.errPasswordShort');
  if (password !== String(form.get('confirm') || '')) return setAuthMessage('auth.errMismatch');
  await withBusy(formEl, async () => {
    const {data, error} = await sb.auth.updateUser({password});
    if (error) return showAuthError(error);
    recoveryMode = false;
    history.replaceState(null, '', appUrl());
    formEl.reset();
    if (currentUser && vault) { launchApp(); showAppAlert(t('auth.passwordChanged')); }
    else await startSession(data.user);
  });
}

async function handleAuthChange(event, session) {
  if (event === 'PASSWORD_RECOVERY') {
    recoveryMode = true;
    showAuthScreen(); switchAuthTab('recovery');
    return;
  }
  if (recoveryMode) return;
  if (session?.user) {
    if (currentUser?.id !== session.user.id) await startSession(session.user);
    else currentUser = session.user;
  } else if (currentUser) {
    endSession();
  }
}

async function startSession(user) {
  currentUser = user;
  vault = null; workspaceVersion = null; unsavedChanges = false;
  setAuthMessage('auth.loading', 'info');
  try {
    let row = await fetchWorkspace();
    if (!row) {
      const fresh = normalizeVault(null, user);
      const {data, error} = await sb.from('workspaces').insert({user_id:user.id, data:fresh}).select('data,version').single();
      if (error && error.code !== '23505') throw error; // 23505: another device created it first
      row = data || await fetchWorkspace();
    }
    const copy = readOffline(user.id);
    if (copy?.pending) {
      // Changes made here last time that never reached the account: send them now.
      // If another device saved since, the save finds a newer version and the user chooses.
      vault = normalizeVault(copy.data, user); workspaceVersion = copy.version;
      clearAuthMessage(); launchApp();
      unsavedChanges = true; queueSave().catch(reportSaveError);
      return;
    }
    vault = normalizeVault(row.data, user);
    workspaceVersion = row.version;
    rememberOffline(false);
    clearAuthMessage();
    launchApp();
  } catch (error) {
    console.error(error);
    const copy = readOffline(user.id);
    if (copy) {
      // Offline (or the account is unreachable): open the copy kept on this device.
      vault = normalizeVault(copy.data, user); workspaceVersion = copy.version; unsavedChanges = !!copy.pending;
      clearAuthMessage(); launchApp();
      setSyncStatus('sync.offlineCopy'); showAppAlert(t('sync.offlineOpened'), 'info');
      return;
    }
    currentUser = null; vault = null;
    showAuthScreen();
    setAuthMessage('auth.loadFailed', 'error', {error: error.message || String(error)});
  }
}
function endSession() {
  clearTimeout(saveTimer); saveTimer = null; forgetOffline();
  currentUser = null; vault = null; workspaceVersion = null; unsavedChanges = false;
  closeModal(); closeConflict();
  showAuthScreen();
  $('#login-form').reset(); switchAuthTab('login');
  resetGitHubResults();
}
// Ask first: logging out also removes this device's offline copy.
function confirmLogout() {
  const pending = unsavedChanges || saveTimer;
  modal(`<div class="logout-confirm"><div class="logout-icon" aria-hidden="true">⇥</div><h2>${escapeHTML(t('logout.title'))}</h2><p>${escapeHTML(t(pending ? 'logout.textPending' : 'logout.text'))}</p><div class="confirm-actions"><button class="btn btn-outline" type="button" data-close-modal>${escapeHTML(t('logout.cancel'))}</button><button class="btn btn-primary" type="button" id="confirm-logout">${escapeHTML(t('logout.confirm'))}</button></div></div>`);
  const button = $('#confirm-logout'); button.focus();
  button.addEventListener('click', async () => { button.disabled = true; closeModal(); await logout(); });
}
async function logout() {
  if (unsavedChanges || saveTimer) await forceSave();
  const {error} = await sb.auth.signOut();
  if (error) console.error(error);
  endSession();
}
