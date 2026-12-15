'use strict';

// Old browser-only version (encrypted IndexedDB). Kept only so existing local
// accounts and encrypted backups can be imported into a cloud account.
const LEGACY_DB_NAME = 'careerledger-bd-v1';
const LEGACY_DB_STORE = 'accounts';
const PBKDF2_ITERATIONS = 310000;

const MAX_CV_BYTES = 6 * 1024 * 1024;
const CV_BUCKET = 'cvs';
const SYNC_INTERVAL_MS = 2 * 60 * 1000;
let sb = null;                 // Supabase client
let currentUser = null;
let workspaceVersion = null;   // version of the cloud row this device last loaded or saved
let vault = null;
let publicJobs = [];
let activePage = 'overview';
let saveTimer = null;
let saveChain = Promise.resolve();
let unsavedChanges = false;
let conflictOpen = false;
let recoveryMode = false;
let githubLastResults = [];
const FEED_PAGE_SIZE = 30;
const feedLimit = {government:FEED_PAGE_SIZE, private:FEED_PAGE_SIZE};
const debounce = (fn, ms) => { let t; return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); }; };

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const id = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);
const clean = (value) => String(value ?? '').trim();
const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
const fmtDate = (value, options = {day:'numeric',month:'short',year:'numeric'}) => {
  if (!value) return 'Not set';
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? 'Not set' : date.toLocaleDateString('en-GB', options);
};
const daysUntil = (dateValue) => {
  if (!dateValue) return null;
  const now = new Date(`${todayISO()}T00:00:00`);
  const due = new Date(`${dateValue}T00:00:00`);
  return Math.round((due - now) / 86400000);
};
const base64ToBytes = (base64) => Uint8Array.from(atob(base64), c => c.charCodeAt(0));
const appUrl = () => `${location.origin}${location.pathname}`;

function createSupabaseClient() {
  const config = window.CAREERLEDGER_CONFIG || {};
  const url = clean(config.supabaseUrl);
  const key = clean(config.supabaseKey);
  if (!window.supabase?.createClient) throw new Error('The Supabase library did not load. Check your internet connection and reload the page.');
  if (!url || !key || url.includes('YOUR-PROJECT') || key.startsWith('YOUR-')) throw new Error('Supabase is not configured yet. Add your project URL and key to assets/config.js.');
  return window.supabase.createClient(url, key, {auth:{persistSession:true, autoRefreshToken:true, detectSessionInUrl:true}});
}

function defaultVault(name, email) {
  return {
    profile:{name,email,githubUsername:''},
    privateJobs:[], savedJobs:[], applications:[], exams:[], cvs:[],
    settings:{deadlineReminders:true, examReminders:true, emailReminders:false}, reminderSent:[]
  };
}
function normalizeVault(data, user) {
  const base = defaultVault(clean(user.user_metadata?.name) || user.email.split('@')[0], user.email);
  const result = {...base, ...(data || {})};
  result.profile = {...base.profile, ...(data?.profile || {}), email:user.email};
  result.settings = {...base.settings, ...(data?.settings || {})};
  for (const key of ['privateJobs','savedJobs','applications','exams','cvs','reminderSent']) if (!Array.isArray(result[key])) result[key] = [];
  return result;
}

// ---------- Auth screen ----------
const AUTH_FORMS = {login:'#login-form', register:'#register-form', forgot:'#forgot-form', recovery:'#recovery-form'};
function setAuthError(message, type = 'error') {
  const box = $('#auth-error');
  box.textContent = message;
  box.className = `alert alert-${type}`;
  box.classList.toggle('hidden', !message);
}
function switchAuthTab(tab) {
  $$('.auth-tab').forEach(button => button.classList.toggle('active', button.dataset.authTab === tab));
  $('.auth-tabs').classList.toggle('hidden', tab === 'forgot' || tab === 'recovery');
  for (const [name, selector] of Object.entries(AUTH_FORMS)) $(selector).classList.toggle('hidden', name !== tab);
  setAuthError('');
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

async function register(event) {
  event.preventDefault(); setAuthError('');
  const formEl = event.currentTarget;
  const form = new FormData(formEl);
  const name = clean(form.get('name'));
  const email = clean(form.get('email')).toLowerCase();
  const password = String(form.get('password') || '');
  const confirm = String(form.get('confirm') || '');
  if (password.length < 8) return setAuthError('Use a password with at least 8 characters.');
  if (password !== confirm) return setAuthError('The passwords do not match.');
  await withBusy(formEl, async () => {
    const {data, error} = await sb.auth.signUp({email, password, options:{data:{name}, emailRedirectTo:appUrl()}});
    if (error) return setAuthError(error.message);
    if (!data.session) {
      switchAuthTab('login');
      $('#login-form [name="email"]').value = email;
      setAuthError(`We sent a confirmation link to ${email}. Open it, then log in here. Check spam if it does not arrive.`, 'info');
    }
    // With a session (email confirmation off), onAuthStateChange opens the app.
  });
}

async function login(event) {
  event.preventDefault(); setAuthError('');
  const formEl = event.currentTarget;
  const form = new FormData(formEl);
  const email = clean(form.get('email')).toLowerCase();
  const password = String(form.get('password') || '');
  await withBusy(formEl, async () => {
    const {error} = await sb.auth.signInWithPassword({email, password});
    if (error) {
      const message = /confirm/i.test(error.message) ? 'Confirm your email first: open the link we sent you, then log in.' : /invalid/i.test(error.message) ? 'Incorrect email or password.' : error.message;
      return setAuthError(message);
    }
    setAuthError('Loading your workspace…', 'info');
  });
}

async function requestPasswordReset(event) {
  event.preventDefault(); setAuthError('');
  const formEl = event.currentTarget;
  const email = clean(new FormData(formEl).get('email')).toLowerCase();
  await withBusy(formEl, async () => {
    const {error} = await sb.auth.resetPasswordForEmail(email, {redirectTo:appUrl()});
    if (error) return setAuthError(error.message);
    setAuthError(`If an account exists for ${email}, a password reset link is on its way. Open it on this device to choose a new password.`, 'info');
  });
}

async function setNewPassword(event) {
  event.preventDefault(); setAuthError('');
  const formEl = event.currentTarget;
  const form = new FormData(formEl);
  const password = String(form.get('password') || '');
  if (password.length < 8) return setAuthError('Use a password with at least 8 characters.');
  if (password !== String(form.get('confirm') || '')) return setAuthError('The passwords do not match.');
  await withBusy(formEl, async () => {
    const {data, error} = await sb.auth.updateUser({password});
    if (error) return setAuthError(error.message);
    recoveryMode = false;
    history.replaceState(null, '', appUrl());
    formEl.reset();
    if (currentUser && vault) { launchApp(); showAppAlert('Your password has been changed.'); }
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

// ---------- Cloud workspace ----------
async function fetchWorkspace(columns = 'data,version') {
  const {data, error} = await sb.from('workspaces').select(columns).eq('user_id', currentUser.id).maybeSingle();
  if (error) throw error;
  return data;
}
async function startSession(user) {
  currentUser = user;
  vault = null; workspaceVersion = null; unsavedChanges = false;
  setAuthError('Loading your workspace…', 'info');
  try {
    let row = await fetchWorkspace();
    if (!row) {
      const fresh = normalizeVault(null, user);
      const {data, error} = await sb.from('workspaces').insert({user_id:user.id, data:fresh}).select('data,version').single();
      if (error && error.code !== '23505') throw error; // 23505: another device created it first
      row = data || await fetchWorkspace();
    }
    vault = normalizeVault(row.data, user);
    workspaceVersion = row.version;
    setAuthError('');
    launchApp();
  } catch (error) {
    console.error(error);
    currentUser = null; vault = null;
    showAuthScreen();
    setAuthError(`Could not load your workspace: ${error.message || error}. Check your connection and log in again.`);
  }
}
function endSession() {
  clearTimeout(saveTimer); saveTimer = null;
  currentUser = null; vault = null; workspaceVersion = null; unsavedChanges = false;
  closeModal(); closeConflict();
  showAuthScreen();
  $('#login-form').reset(); switchAuthTab('login');
  $('#github-results').innerHTML = '<div class="soft-empty">Enter your GitHub username to review recent public repositories.</div>';
}

function setSyncStatus(text) {
  const el = $('#sync-status');
  if (el) el.textContent = text;
}
async function persistVault() {
  if (!currentUser || !vault) return;
  if (conflictOpen) { unsavedChanges = true; return; }
  unsavedChanges = true;
  setSyncStatus('Saving…');
  const {data, error} = await sb.from('workspaces').update({data:vault}).eq('user_id', currentUser.id).eq('version', workspaceVersion).select('version');
  if (error) { setSyncStatus('Not saved — will retry'); throw error; }
  if (!data.length) { await handleConflict(); return; }
  workspaceVersion = data[0].version;
  unsavedChanges = false;
  setSyncStatus(`Saved ${new Date().toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'})}`);
}
function queueSave() {
  const run = saveChain.then(persistVault);
  saveChain = run.catch(() => {});
  return run;
}
function reportSaveError(error) {
  console.error(error);
  showAppAlert('Could not save to your account (are you offline?). Your change is kept here and will be saved when the connection returns.', 'error');
}
function scheduleSave() {
  unsavedChanges = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { saveTimer = null; queueSave().catch(reportSaveError); }, 450);
}
async function forceSave() {
  clearTimeout(saveTimer); saveTimer = null;
  try { await queueSave(); return true; }
  catch (error) { reportSaveError(error); return false; }
}

// Pull changes made on another device (on focus and every few minutes).
async function syncFromCloud() {
  if (!currentUser || !vault || conflictOpen || recoveryMode) return;
  if (unsavedChanges || saveTimer) { if (!saveTimer) queueSave().catch(reportSaveError); return; }
  try {
    const meta = await fetchWorkspace('version');
    if (!meta || meta.version === workspaceVersion || unsavedChanges || saveTimer) return;
    const row = await fetchWorkspace();
    if (!row || unsavedChanges || saveTimer) return;
    vault = normalizeVault(row.data, currentUser);
    workspaceVersion = row.version;
    refreshProfileUI(); renderAll();
    setSyncStatus('Updated from another device');
  } catch (error) {
    console.warn('Sync check failed:', error);
  }
}

// Another device saved since this one last loaded: let the user choose.
async function handleConflict() {
  conflictOpen = true;
  setSyncStatus('Changed on another device');
  const root = $('#conflict-root');
  root.innerHTML = `<div class="modal-backdrop"><div class="modal confirm-modal" role="alertdialog" aria-modal="true"><h2>Changed on another device</h2><p>Your workspace was updated on another phone or computer after this screen loaded. Which version do you want to keep? The changes in the other one since then will be lost.</p><div class="confirm-actions"><button class="btn btn-outline" data-conflict="remote">Use the other device's version</button><button class="btn btn-primary" data-conflict="local">Keep this device's version</button></div></div></div>`;
}
function closeConflict() { conflictOpen = false; const root = $('#conflict-root'); if (root) root.innerHTML = ''; }
async function resolveConflict(choice) {
  try {
    const row = await fetchWorkspace();
    if (choice === 'remote' && row) {
      vault = normalizeVault(row.data, currentUser);
      workspaceVersion = row.version;
      unsavedChanges = false;
      closeConflict(); refreshProfileUI(); renderAll();
      setSyncStatus('Loaded the other device\'s version');
    } else {
      workspaceVersion = row ? row.version : workspaceVersion;
      closeConflict();
      if (await forceSave()) showAppAlert('This device\'s version was saved to your account.');
    }
  } catch (error) {
    console.error(error);
    showAppAlert('Could not reach your account. Try again when you are online.', 'error');
  }
}

function showApp() {
  $('#auth-screen').classList.add('hidden');
  $('#app-shell').classList.remove('hidden');
}
function refreshProfileUI() {
  $('#user-name').textContent = vault.profile.name;
  $('#user-email').textContent = vault.profile.email;
  $('#user-avatar').textContent = (vault.profile.name || 'U').trim().charAt(0).toUpperCase();
  $('#greeting-name').textContent = vault.profile.name.split(' ')[0] || 'there';
  $('#profile-name').value = vault.profile.name;
  $('#profile-email').value = vault.profile.email;
  $('#deadline-reminder-toggle').checked = vault.settings.deadlineReminders !== false;
  $('#exam-reminder-toggle').checked = vault.settings.examReminders !== false;
  $('#email-reminder-toggle').checked = vault.settings.emailReminders === true;
  $('#github-form [name="username"]').value = vault.profile.githubUsername || '';
}
function launchApp() {
  showApp();
  setAuthError('');
  refreshProfileUI();
  setSyncStatus('Saved to your account');
  $('#today-label').textContent = new Date().toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short'});
  loadPublicJobs().then(() => { if (!vault) return; renderAll(); checkReminders(); if (vault.profile.githubUsername) reviewGitHubUsername(vault.profile.githubUsername); });
  navigateTo('overview');
  refreshLegacyImportPanel();
}

async function loadPublicJobs() {
  try {
    const response = await fetch(`data/jobs.json?v=${Date.now()}`, {cache:'no-store'});
    if (!response.ok) throw new Error(`Feed returned ${response.status}`);
    const payload = await response.json();
    publicJobs = Array.isArray(payload.jobs) ? payload.jobs : [];
    const updated = payload.lastUpdated ? new Date(payload.lastUpdated) : null;
    $('#feed-updated').textContent = updated && !Number.isNaN(updated.getTime()) ? `Feed updated ${updated.toLocaleDateString('en-GB',{day:'numeric',month:'short'})}` : 'Feed status: available';
  } catch (error) {
    console.warn('Could not load circular feed:', error);
    publicJobs = [];
    $('#feed-updated').textContent = 'Feed unavailable — retry later';
  }
}
function allJobs() { return [...publicJobs,...(vault?.privateJobs || [])]; }
function findJob(jobId) { return allJobs().find(job => job.id === jobId); }
function isGovernment(job) { return (job.sector || 'Government') === 'Government'; }
function deadlineLabel(deadline) {
  const days = daysUntil(deadline);
  if (days === null) return 'Deadline not listed';
  if (days < 0) return 'Deadline passed';
  if (days === 0) return 'Closes today';
  if (days === 1) return '1 day left';
  return `${days} days left`;
}
function deadlineClass(deadline) {
  const days = daysUntil(deadline);
  if (days === null) return 'status-unknown';
  return days < 0 ? 'status-closed' : 'status-open';
}
function hasApplication(jobId) { return vault.applications.some(app => app.jobId === jobId); }
function isSaved(jobId) { return vault.savedJobs.includes(jobId); }
function sortedJobs(jobs, sortMode) {
  const list = [...jobs];
  if (sortMode === 'oldest') list.sort((a,b) => (a.publishedAt || '').localeCompare(b.publishedAt || ''));
  else if (sortMode === 'deadline') list.sort((a,b) => (a.deadline || '9999').localeCompare(b.deadline || '9999'));
  else list.sort((a,b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''));
  return list;
}
function jobCard(job) {
  const days = daysUntil(job.deadline);
  const category = job.category || (job.sector === 'Government' ? 'Government' : 'Private');
  const company = job.company || (job.sector === 'Government' ? 'Government organisation' : 'Private employer');
  return `<article class="job-card">
    <div class="job-card-top"><span class="job-category ${job.sector === 'Private' ? 'private' : ''}">${escapeHTML(category)}</span><button class="saved-star ${isSaved(job.id) ? 'saved' : ''}" data-save-job="${escapeHTML(job.id)}" title="${isSaved(job.id) ? 'Remove from saved' : 'Save job'}">${isSaved(job.id) ? '★' : '☆'}</button></div>
    <h3>${escapeHTML(job.title)}</h3><div class="job-company">${escapeHTML(company)}</div>
    <div class="job-meta"><span>◷ ${escapeHTML(fmtDate(job.publishedAt))}</span><span>▤ ${escapeHTML(job.positions || 'Posts not specified')}</span>${job.eventNote ? `<span>▣ ${escapeHTML(job.eventNote)}</span>` : ''}</div>
    <div class="job-card-bottom"><div><small>Application deadline</small><div class="badge-status ${deadlineClass(job.deadline)}">${escapeHTML(deadlineLabel(job.deadline))}</div></div><div class="job-card-actions">${hasApplication(job.id) ? '<button data-view-app="'+escapeHTML(job.id)+'">View tracker</button>' : '<button data-apply-job="'+escapeHTML(job.id)+'">Track this post</button>'}<a href="${escapeHTML(job.sourceUrl || '#')}" target="_blank" rel="noopener">Source ↗</a></div></div>
  </article>`;
}
function governmentJobRow(job) {
  const published = job.publishedAt ? fmtDate(job.publishedAt) : 'Date not listed';
  const tracked = hasApplication(job.id);
  return `<article class="gov-circular-row">
    <div class="gov-circular-title"><a href="${escapeHTML(job.sourceUrl || '#')}" target="_blank" rel="noopener">${escapeHTML(job.title)}</a><small>${escapeHTML(job.positions || 'Posts not specified')}${job.company ? ` · ${escapeHTML(job.company)}` : ''}</small></div>
    <div class="gov-circular-date"><span>Published</span><strong>${escapeHTML(published)}</strong>${job.publishedAt && Math.abs(daysUntil(job.publishedAt)) <= 3 ? '<em>Recent</em>' : ''}</div>
    <div class="gov-circular-date gov-circular-deadline"><span>Ends</span><strong>${escapeHTML(job.deadline ? fmtDate(job.deadline) : 'Not listed')}</strong><small>${escapeHTML(deadlineLabel(job.deadline))}</small></div>
    <button class="gov-track-button ${tracked ? 'is-tracked' : ''}" ${tracked ? `data-view-app="${escapeHTML(job.id)}"` : `data-apply-job="${escapeHTML(job.id)}"`}>${tracked ? 'Tracked' : '+ Track'}</button>
  </article>`;
}
function resetJobFeed(kind) { feedLimit[kind] = FEED_PAGE_SIZE; renderJobFeed(kind); }
function renderJobFeed(kind) {
  const isGov = kind === 'government';
  const search = clean($(`#${isGov ? 'gov-search' : 'private-search'}`).value).toLowerCase();
  const sort = $(`#${isGov ? 'gov-sort' : 'private-sort'}`).value;
  const status = isGov ? $('#gov-status').value : $('#private-category').value;
  let jobs = allJobs().filter(job => isGovernment(job) === isGov);
  if (search) jobs = jobs.filter(job => `${job.title} ${job.company} ${job.category}`.toLowerCase().includes(search));
  if (isGov && status === 'open') jobs = jobs.filter(job => daysUntil(job.deadline) === null || daysUntil(job.deadline) >= 0);
  if (isGov && status === 'saved') jobs = jobs.filter(job => isSaved(job.id));
  if (!isGov && status !== 'all') jobs = jobs.filter(job => (job.category || 'Other') === status);
  jobs = sortedJobs(jobs, sort);
  const container = $(`#${isGov ? 'gov-jobs-grid' : 'private-jobs-grid'}`);
  container.classList.toggle('gov-circular-list', isGov);
  const shown = jobs.slice(0, feedLimit[kind]);
  const remaining = jobs.length - shown.length;
  const more = remaining > 0 ? `<div class="feed-more" style="grid-column:1/-1;text-align:center;padding:14px 0"><button class="btn btn-outline" data-show-more="${kind}">Show ${Math.min(remaining, FEED_PAGE_SIZE)} more <span class="muted">(${remaining} left)</span></button></div>` : '';
  container.innerHTML = jobs.length ? (isGov ? shown.map(governmentJobRow).join('') : shown.map(jobCard).join('')) + more : `<div class="panel empty-state" style="grid-column:1/-1"><div class="empty-icon">⌕</div><h3>No circulars found</h3><p>Try another search or check the source feed later.</p></div>`;
}

function statusPill(status) {
  const classes = {'Applied':'pill-applied','Pending':'pill-pending','Failed':'pill-failed','Selected':'pill-selected','Interview':'pill-interview','Draft':'pill-draft','Withdrawn':'pill-withdrawn','Admit card':'pill-exam','Exam completed':'pill-exam'};
  return `<span class="status-pill ${classes[status] || 'pill-draft'}">${status === 'Pending' ? '<span class="pending-glow" aria-hidden="true"></span>' : ''}${escapeHTML(status)}</span>`;
}
function renderOverview() {
  const apps = vault.applications;
  const failed = apps.filter(a => a.status === 'Failed').length;
  const active = apps.filter(a => !['Failed','Withdrawn','Selected'].includes(a.status)).length;
  const selected = apps.filter(a => a.status === 'Selected').length;
  const upcoming = apps.filter(a => a.deadline && daysUntil(a.deadline) >= 0 && daysUntil(a.deadline) <= 14).sort((a,b)=>a.deadline.localeCompare(b.deadline));
  $('#overview-stats').innerHTML = [
    statCard('Total applications',apps.length,'▤','All posts you have tracked'),
    statCard('In progress',active,'◷','Applications still moving'),
    statCard('Selected',selected,'✓','Successful outcomes'),
    statCard('Not selected',failed,'↘','Recorded as unsuccessful')
  ].join('');
  $('#deadline-list').innerHTML = upcoming.length ? upcoming.slice(0,4).map(app=>{
    const d = new Date(`${app.deadline}T00:00:00`);
    return `<div class="deadline-item"><div class="date-chip"><strong>${d.getDate()}</strong><small>${d.toLocaleDateString('en-GB',{month:'short'})}</small></div><div class="deadline-info"><strong>${escapeHTML(app.title)}</strong><small>${escapeHTML(app.company)} · ${escapeHTML(app.sector)}</small></div><div class="deadline-days">${escapeHTML(deadlineLabel(app.deadline))}</div></div>`;
  }).join('') : `<div class="soft-empty">No tracked deadlines in the next 14 days. Add a circular to your applications to see it here.</div>`;
  const dueSoon = apps.filter(a=>a.deadline && daysUntil(a.deadline)>=0 && daysUntil(a.deadline)<=3).length;
  const reminders = dueSoon + (vault.settings.examReminders !== false ? vault.exams.filter(e=>e.date && daysUntil(e.date)>=0 && daysUntil(e.date)<=3).length : 0);
  $('#reminder-summary').innerHTML = `<div class="reminder-hero"><div class="reminder-big">${reminders}</div><div><strong>${reminders === 1 ? 'Upcoming alert' : 'Upcoming alerts'}</strong><p>${dueSoon} deadline(s) and ${Math.max(0,reminders-dueSoon)} exam(s) in the next three days</p></div></div>`;
  const recentGov = sortedJobs(allJobs().filter(isGovernment), 'newest').slice(0,3);
  const recentPrivate = sortedJobs(allJobs().filter(j=>!isGovernment(j)), 'newest').slice(0,3);
  $('#recent-gov-jobs').innerHTML = recentGov.length ? recentGov.map(jobRow).join('') : '<div class="soft-empty">Government circular feed is empty or unavailable.</div>';
  $('#recent-private-jobs').innerHTML = recentPrivate.length ? recentPrivate.map(jobRow).join('') : '<div class="soft-empty">Private circular feed is empty or unavailable.</div>';
}
function statCard(label,value,icon,foot) {
  return `<div class="stat-card"><div class="stat-top"><span class="stat-label">${escapeHTML(label)}</span><span class="stat-icon">${icon}</span></div><div class="stat-value">${value}</div><div class="stat-foot">${escapeHTML(foot)}</div></div>`;
}
function jobRow(job) {
  const days = daysUntil(job.deadline);
  return `<div class="job-row"><div class="job-row-main"><strong>${escapeHTML(job.title)}</strong><small>${escapeHTML(job.company || 'Employer')} · Posted ${escapeHTML(fmtDate(job.publishedAt))}</small></div><div class="job-row-side"><span class="deadline-days">${escapeHTML(deadlineLabel(job.deadline))}</span><button class="mini-link" data-apply-job="${escapeHTML(job.id)}">Track</button></div></div>`;
}
function renderApplications() {
  const query = clean($('#application-search').value).toLowerCase();
  const status = $('#application-filter').value;
  let apps = [...vault.applications];
  if (query) apps = apps.filter(a=>`${a.title} ${a.company}`.toLowerCase().includes(query));
  if (status !== 'all') apps = apps.filter(a=>a.status === status);
  apps.sort((a,b)=>(b.appliedOn || '').localeCompare(a.appliedOn || ''));
  const all = vault.applications;
  const failed = all.filter(a=>a.status==='Failed').length;
  $('#application-summary').innerHTML = [
    ['Total',all.length],['Pending',all.filter(a=>a.status==='Pending').length],['Applied',all.filter(a=>a.status==='Applied').length],['Selected',all.filter(a=>a.status==='Selected').length],['Failed',failed],['Success rate',all.length ? `${Math.round(all.filter(a=>a.status==='Selected').length/all.length*100)}%` : '—']
  ].map(([label,value])=>`<div class="strip-item"><strong>${value}</strong><small>${label}</small></div>`).join('');
  $('#applications-table').innerHTML = apps.map(app=>{const circularUrl=app.sourceUrl||findJob(app.jobId)?.sourceUrl;return `<tr><td>${circularUrl?`<a class="application-circular-link" href="${escapeHTML(circularUrl)}" target="_blank" rel="noopener"><strong>${escapeHTML(app.title)}</strong></a>`:`<strong>${escapeHTML(app.title)}</strong>`}<small>${escapeHTML(app.company)}</small></td><td>${escapeHTML(app.sector)}</td><td>${statusPill(app.status)}</td><td>${escapeHTML(fmtDate(app.deadline))}</td><td><button class="table-action" data-edit-app="${escapeHTML(app.id)}">Edit</button></td></tr>`}).join('');
  $('#applications-empty').classList.toggle('hidden', apps.length > 0);
  $('.table-wrap').classList.toggle('hidden', apps.length === 0);
}
function renderExams() {
  const exams = [...vault.exams].sort((a,b)=>(a.date || '').localeCompare(b.date || ''));
  const next = exams.find(exam=>exam.date && daysUntil(exam.date)>=0);
  $('#next-exam-highlight').innerHTML = next ? `<div><div class="eyebrow">NEXT SCHEDULED EXAM</div><h2>${escapeHTML(next.title)}</h2><p>${escapeHTML(next.centre || 'Centre not set')} · Roll ${escapeHTML(next.roll || 'Not set')}</p></div><div class="exam-date-large">${escapeHTML(fmtDate(next.date,{day:'numeric',month:'short'}))}<small>${escapeHTML(next.time || 'Time not set')}</small></div>` : `<div><div class="eyebrow">NO UPCOMING EXAM</div><h2>Your next test day will appear here.</h2><p>Add an exam to keep the seat plan and admit-card details in one place.</p></div><button class="btn btn-outline" id="highlight-add-exam">＋ Add exam</button>`;
  $('#exams-list').innerHTML = exams.length ? exams.map(exam=>`<article class="exam-card"><div class="exam-card-head"><div><h3>${escapeHTML(exam.title)}</h3><p>${escapeHTML(exam.organisation || 'Organisation not set')}</p></div>${statusPill(exam.status || 'Scheduled')}</div><div class="exam-details"><div><span>Date & time</span><strong>${escapeHTML(fmtDate(exam.date))} · ${escapeHTML(exam.time || 'TBC')}</strong></div><div><span>Roll number</span><strong>${escapeHTML(exam.roll || 'Not set')}</strong></div><div><span>Centre / venue</span><strong>${escapeHTML(exam.centre || 'Not set')}</strong></div><div><span>Room / seat</span><strong>${escapeHTML(exam.room || '—')} / ${escapeHTML(exam.seat || '—')}</strong></div></div><div class="exam-card-foot">${exam.admitUrl ? `<a href="${escapeHTML(exam.admitUrl)}" target="_blank" rel="noopener">Open admit card ↗</a>` : '<span class="muted tiny">No admit-card link</span>'}<button data-edit-exam="${escapeHTML(exam.id)}">Edit details</button></div></article>`).join('') : `<div class="panel empty-state" style="grid-column:1/-1"><div class="empty-icon">▦</div><h3>No exams added</h3><p>Add an exam and save the full seat plan before test day.</p><button class="btn btn-primary" id="empty-add-exam">Add exam details</button></div>`;
}
function renderCVs() {
  $('#cv-list').innerHTML = vault.cvs.length ? [...vault.cvs].sort((a,b)=>(b.addedAt||'').localeCompare(a.addedAt||'')).map(cv=>`<div class="cv-item"><div class="cv-file-icon">${cv.name.toLowerCase().endsWith('.pdf')?'PDF':'DOC'}</div><div class="cv-item-info"><strong>${escapeHTML(cv.label)}</strong><small>${escapeHTML(cv.name)} · ${escapeHTML(fmtDate((cv.addedAt||'').slice(0,10)))}</small></div><div class="cv-item-actions"><button data-download-cv="${escapeHTML(cv.id)}">Download</button><button data-delete-cv="${escapeHTML(cv.id)}">×</button></div></div>`).join('') : '<div class="soft-empty">No CV uploaded yet. Files are stored privately in your account.</div>';
}
function renderAnalytics() {
  const apps = vault.applications;
  const count = status => apps.filter(a=>a.status===status).length;
  $('#analytics-stats').innerHTML = [
    statCard('Total applications',apps.length,'▤','All tracked applications'),
    statCard('Failed applications',count('Failed'),'↘','Marked unsuccessful'),
    statCard('Selected',count('Selected'),'✓','Recorded selections'),
    statCard('Success rate',apps.length ? `${Math.round(count('Selected')/apps.length*100)}%` : '—','◔','Selections divided by applications')
  ].join('');
  const order = ['Pending','Draft','Applied','Admit card','Exam completed','Interview','Selected','Failed','Withdrawn'];
  $('#outcome-bars').innerHTML = order.map(status=>{
    const value = count(status); const width = apps.length ? value/apps.length*100 : 0;
    const extra = status==='Failed'?'failed':status==='Selected'?'selected':status==='Interview'?'interview':'';
    return `<div class="bar-row ${extra}"><span>${escapeHTML(status)}</span><div class="bar-track"><div class="bar-fill" style="width:${width}%"></div></div><strong>${value}</strong></div>`;
  }).join('');
  const sectors = ['Government','Private'];
  $('#sector-breakdown').innerHTML = sectors.map((sector,i)=>`<div class="sector-row"><span class="sector-dot" style="background:${i===0?'#4d9a89':'#9b87b7'}"></span>${sector}<strong>${apps.filter(a=>a.sector===sector).length}</strong></div>`).join('');
  const history = [...apps].sort((a,b)=>(b.appliedOn||'').localeCompare(a.appliedOn||'')).slice(0,10);
  $('#application-history').innerHTML = history.length ? history.map(app=>`<div class="history-item"><span class="history-mark"></span><div><strong>${escapeHTML(app.title)} — ${escapeHTML(app.status)}</strong><small>${escapeHTML(app.company)} · ${escapeHTML(fmtDate(app.appliedOn))}</small></div></div>`).join('') : '<div class="soft-empty" style="grid-column:1/-1">Application history will appear when you start tracking jobs.</div>';
}
function renderAll() {
  if (!vault) return;
  $('#gov-count').textContent = allJobs().filter(isGovernment).length;
  $('#private-count').textContent = allJobs().filter(j=>!isGovernment(j)).length;
  renderOverview(); renderJobFeed('government'); renderJobFeed('private'); renderApplications(); renderExams(); renderCVs(); renderAnalytics();
}

function navigateTo(page) {
  activePage = page;
  $$('.page').forEach(section=>section.classList.toggle('active',section.id === `page-${page}`));
  $$('.nav-link[data-page]').forEach(button=>button.classList.toggle('active',button.dataset.page===page));
  const titles = {overview:'Overview',government:'Government jobs',private:'Private jobs',applications:'My applications',exams:'Exams & seat plan',cv:'CV & GitHub',analytics:'Career analytics',settings:'Settings & backup'};
  $('#page-title').textContent = titles[page] || 'Overview';
  $('#sidebar').classList.remove('open');
  if (page === 'overview') renderOverview();
  if (page === 'government') renderJobFeed('government');
  if (page === 'private') renderJobFeed('private');
  if (page === 'applications') renderApplications();
  if (page === 'exams') renderExams();
  if (page === 'cv') renderCVs();
  if (page === 'analytics') renderAnalytics();
}

function showAppAlert(message, type='info') {
  const alert = $('#app-alert');
  alert.textContent = message;
  alert.className = `alert alert-${type}`;
  alert.classList.remove('hidden');
  window.scrollTo({top:0,behavior:'smooth'});
  setTimeout(()=>alert.classList.add('hidden'),5500);
}
function modal(content) {
  $('#modal-root').innerHTML = `<div class="modal-backdrop" id="modal-backdrop"><div class="modal" role="dialog" aria-modal="true">${content}</div></div>`;
  $('#modal-backdrop').addEventListener('click',e=>{if(e.target.id==='modal-backdrop') closeModal();});
}
function closeModal() { $('#modal-root').innerHTML=''; }
function applicationModal(job=null, existing=null) {
  const app = existing || {};
  const title = app.title || job?.title || '';
  const company = app.company || job?.company || '';
  const sector = app.sector || job?.sector || 'Government';
  const jobId = app.jobId || job?.id || '';
  modal(`<div class="modal-head"><div><h2>${existing?'Update application':'Add an application'}</h2><p>Record the exact post and keep its progress up to date.</p></div><button class="modal-close" type="button" data-close-modal>×</button></div>
    <form id="application-form" class="modal-form">
      <input type="hidden" name="id" value="${escapeHTML(app.id||'')}"><input type="hidden" name="jobId" value="${escapeHTML(jobId)}">
      <label class="full">Post / position title<input name="title" value="${escapeHTML(title)}" required></label>
      <label>Organisation<input name="company" value="${escapeHTML(company)}" required></label>
      <label>Sector<select name="sector"><option ${sector==='Government'?'selected':''}>Government</option><option ${sector==='Private'?'selected':''}>Private</option></select></label>
      <label>Tracked / applied date<input type="date" name="appliedOn" value="${escapeHTML(app.appliedOn||todayISO())}"></label>
      <label>Application deadline<input type="date" name="deadline" value="${escapeHTML(app.deadline||job?.deadline||'')}"></label>
      <label>Status<select name="status">${['Pending','Applied','Admit card','Exam completed','Interview','Selected','Failed','Withdrawn','Draft'].map(s=>`<option ${((app.status||'Pending')===s)?'selected':''}>${s}</option>`).join('')}</select></label>
      <label>Application / tracking URL<input type="url" name="sourceUrl" value="${escapeHTML(app.sourceUrl||job?.sourceUrl||'')}" placeholder="https://..."></label>
      <label class="full">Notes<textarea name="notes" placeholder="Applicant ID, fee payment, follow-up or result notes">${escapeHTML(app.notes||'')}</textarea></label>
      <div class="modal-submit"><button class="btn btn-primary btn-full" type="submit">${existing?'Save changes':'Save application'}</button></div>
    </form>`);
  $('#application-form').addEventListener('submit',async e=>{
    e.preventDefault(); const fd=new FormData(e.currentTarget); const item={id:clean(fd.get('id'))||id(),jobId:clean(fd.get('jobId'))||null,title:clean(fd.get('title')),company:clean(fd.get('company')),sector:clean(fd.get('sector')),appliedOn:clean(fd.get('appliedOn'))||todayISO(),deadline:clean(fd.get('deadline'))||null,status:clean(fd.get('status')),sourceUrl:clean(fd.get('sourceUrl')),notes:clean(fd.get('notes'))};
    const index=vault.applications.findIndex(a=>a.id===item.id);
    if(index>=0) vault.applications[index]=item; else vault.applications.push(item);
    await forceSave(); closeModal(); renderAll(); checkReminders().catch(console.error); showAppAlert(existing?'Application updated.':'Application added to your tracker.','info');
  });
}
function examModal(existing=null) {
  const exam=existing||{};
  modal(`<div class="modal-head"><div><h2>${existing?'Edit exam details':'Add an exam'}</h2><p>Save all details from your notice or admit card.</p></div><button class="modal-close" type="button" data-close-modal>×</button></div>
  <form id="exam-form" class="modal-form"><input type="hidden" name="id" value="${escapeHTML(exam.id||'')}">
    <label class="full">Exam / post name<input name="title" value="${escapeHTML(exam.title||'')}" required placeholder="e.g. Senior Officer written exam"></label>
    <label class="full">Organisation<input name="organisation" value="${escapeHTML(exam.organisation||'')}" required></label>
    <label>Exam date<input type="date" name="date" value="${escapeHTML(exam.date||'')}" required></label>
    <label>Start time<input type="time" name="time" value="${escapeHTML(exam.time||'')}"></label>
    <label class="full">Exam centre / venue<input name="centre" value="${escapeHTML(exam.centre||'')}"></label>
    <label>Room / building<input name="room" value="${escapeHTML(exam.room||'')}"></label>
    <label>Seat number<input name="seat" value="${escapeHTML(exam.seat||'')}"></label>
    <label>Roll number<input name="roll" value="${escapeHTML(exam.roll||'')}"></label>
    <label>Status<select name="status">${['Scheduled','Admit card','Completed','Result pending','Passed','Failed'].map(s=>`<option ${((exam.status||'Scheduled')===s)?'selected':''}>${s}</option>`).join('')}</select></label>
    <label class="full">Admit card URL<input type="url" name="admitUrl" value="${escapeHTML(exam.admitUrl||'')}" placeholder="https://..."></label>
    <label class="full">Notes<textarea name="notes">${escapeHTML(exam.notes||'')}</textarea></label>
    <div class="modal-submit"><button class="btn btn-primary btn-full" type="submit">Save exam details</button></div>
  </form>`);
  $('#exam-form').addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget);const item={id:clean(fd.get('id'))||id(),title:clean(fd.get('title')),organisation:clean(fd.get('organisation')),date:clean(fd.get('date')),time:clean(fd.get('time')),centre:clean(fd.get('centre')),room:clean(fd.get('room')),seat:clean(fd.get('seat')),roll:clean(fd.get('roll')),status:clean(fd.get('status')),admitUrl:clean(fd.get('admitUrl')),notes:clean(fd.get('notes'))};const index=vault.exams.findIndex(x=>x.id===item.id);if(index>=0)vault.exams[index]=item;else vault.exams.push(item);await forceSave();closeModal();renderAll();showAppAlert('Exam details saved.','info');});
}
function privateJobModal() {
  modal(`<div class="modal-head"><div><h2>Add a private job</h2><p>Save a private-sector opportunity to your personal feed.</p></div><button class="modal-close" type="button" data-close-modal>×</button></div>
    <form id="private-job-form" class="modal-form"><label class="full">Position / job title<input name="title" required></label><label>Company / organisation<input name="company" required></label><label>Category<select name="category"><option>Company</option><option>Bank</option><option>NGO</option><option>Pharmaceutical</option><option>IT &amp; Software</option><option>Education</option><option>Healthcare</option><option>Internship</option><option>Telecom</option><option>Manufacturing</option><option>Other</option></select></label><label>Published date<input type="date" name="publishedAt" value="${todayISO()}"></label><label>Application deadline<input type="date" name="deadline"></label><label class="full">Circular / application URL<input name="sourceUrl" type="url" placeholder="https://..."></label><label class="full">Short note<textarea name="description" placeholder="Location, salary, requirements or source note"></textarea></label><div class="modal-submit"><button class="btn btn-primary btn-full" type="submit">Save private job</button></div></form>`);
  $('#private-job-form').addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget);const job={id:`local-${id()}`,sector:'Private',title:clean(fd.get('title')),company:clean(fd.get('company')),category:clean(fd.get('category')),publishedAt:clean(fd.get('publishedAt'))||todayISO(),deadline:clean(fd.get('deadline'))||null,sourceUrl:clean(fd.get('sourceUrl')),description:clean(fd.get('description')),positions:'Not specified',personal:true};vault.privateJobs.push(job);await forceSave();closeModal();renderAll();showAppAlert('Private job saved in your personal workspace.');});
}

function toggleSaved(jobId) {
  if (isSaved(jobId)) vault.savedJobs=vault.savedJobs.filter(x=>x!==jobId); else vault.savedJobs.push(jobId);
  scheduleSave(); renderJobFeed('government'); renderJobFeed('private'); checkReminders().catch(console.error);
}
function handleJobAction(button) {
  const job=findJob(button.dataset.applyJob);
  if (job) applicationModal(job);
}

const CV_MIME = {pdf:'application/pdf', doc:'application/msword', docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'};
function cvMime(name, type) {
  const ext = String(name).toLowerCase().split('.').pop();
  return CV_MIME[ext] || type || 'application/octet-stream';
}
async function uploadCVBlob(blob, name) {
  const cvId = id();
  const safeName = String(name).replace(/[^\w.\-]+/g, '_').slice(-100) || 'cv';
  const path = `${currentUser.id}/${cvId}/${safeName}`;
  const mime = cvMime(name, blob.type);
  const {error} = await sb.storage.from(CV_BUCKET).upload(path, blob, {contentType:mime, upsert:false});
  if (error) throw error;
  return {id:cvId, path, mime};
}
async function uploadCV(event) {
  event.preventDefault();
  const form=event.currentTarget; const fd=new FormData(form); const file=fd.get('file'); const label=clean(fd.get('label'));
  if (!(file instanceof File) || !file.size) return showAppAlert('Choose a CV file first.','error');
  if (!/\.(pdf|docx?)$/i.test(file.name)) return showAppAlert('CV files must be PDF, DOC or DOCX.','error');
  if (file.size>MAX_CV_BYTES) return showAppAlert('CV files must be 6 MB or smaller.','error');
  await withBusy(form, async () => {
    try {
      const stored = await uploadCVBlob(file, file.name);
      vault.cvs.push({...stored,label,name:file.name,size:file.size,addedAt:new Date().toISOString()});
      await forceSave(); form.reset(); renderCVs(); showAppAlert('CV version uploaded to your account.');
    } catch(error) { console.error(error); showAppAlert(`Could not upload this file: ${error.message || error}`,'error'); }
  });
}
async function downloadCV(cvId) {
  const cv=vault.cvs.find(x=>x.id===cvId); if(!cv)return;
  try {
    let blob;
    if (cv.path) {
      const {data, error} = await sb.storage.from(CV_BUCKET).download(cv.path);
      if (error) throw error;
      blob = data;
    } else if (cv.data) {
      blob = new Blob([base64ToBytes(cv.data)],{type:cv.mime});
    } else throw new Error('This CV file is missing.');
    const url=URL.createObjectURL(blob); const a=document.createElement('a');a.href=url;a.download=cv.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  } catch(error) { console.error(error); showAppAlert(`Could not download this CV: ${error.message || error}`,'error'); }
}
async function deleteCV(cvId) {
  const cv=vault.cvs.find(x=>x.id===cvId); if(!cv)return;
  if(!confirm(`Delete CV version “${cv.label}”? The file is removed from your account.`))return;
  if (cv.path) {
    const {error} = await sb.storage.from(CV_BUCKET).remove([cv.path]);
    if (error) { console.error(error); return showAppAlert(`Could not delete the file: ${error.message}`,'error'); }
  }
  vault.cvs=vault.cvs.filter(x=>x.id!==cv.id);
  await forceSave(); renderCVs();
}
async function reviewGitHubUsername(username) {
  const result=$('#github-results');
  result.innerHTML='<div class="soft-empty">Reviewing recent public repositories and commit activity…</div>';
  try {
    const response=await fetch(`https://api.github.com/users/${encodeURIComponent(username)}/repos?sort=updated&per_page=6&type=owner`,{headers:{Accept:'application/vnd.github+json'}});
    if(!response.ok) throw new Error(response.status===404?'GitHub username not found.':`GitHub returned ${response.status}.`);
    const repos=await response.json();
    if(!Array.isArray(repos))throw new Error('Unexpected GitHub response.');
    const recentRepos=repos.slice(0,5);
    const commitLists=await Promise.all(recentRepos.map(async repo=>{
      try {
        const r=await fetch(`https://api.github.com/repos/${encodeURIComponent(username)}/${encodeURIComponent(repo.name)}/commits?per_page=3`,{headers:{Accept:'application/vnd.github+json'}});
        if(!r.ok)return [];
        const commits=await r.json();
        return Array.isArray(commits)?commits:[];
      } catch { return []; }
    }));
    githubLastResults=repos;
    vault.profile.githubUsername=username; scheduleSave();
    result.innerHTML=repos.length?repos.map((repo,index)=>{
      const description=repo.description||'No repository description is available.';
      const language=repo.language||'Language not specified';
      const updated=new Date(repo.updated_at).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
      const commits=commitLists[index]||[];
      const latestMessages=commits.slice(0,2).map(commit=>(commit.commit?.message||'').split('\n')[0]).filter(Boolean);
      const latestText=latestMessages.length?`Recent commits: ${latestMessages.join('; ')}.`:'No recent public commit messages were returned.';
      const suggestion=`Worked on ${repo.name}: ${description}. ${latestText} Main language: ${language}. Verify your contribution and outcomes before adding this to your CV.`;
      return `<div class="repo-item"><div class="repo-item-top"><a href="${escapeHTML(repo.html_url)}" target="_blank" rel="noopener">${escapeHTML(repo.name)} ↗</a><small>${escapeHTML(language)}</small></div><p>${escapeHTML(description)}</p><small>Updated ${escapeHTML(updated)} · ★ ${repo.stargazers_count}</small>${latestMessages.length?`<p><strong>Recent commit:</strong> ${escapeHTML(latestMessages.join(' · '))}</p>`:''}<div style="margin-top:7px"><button class="mini-link" data-copy-suggestion="${encodeURIComponent(suggestion)}">Copy CV draft bullet</button> <a href="${escapeHTML(repo.html_url)}/commits" target="_blank" rel="noopener" class="tiny" style="color:var(--teal);font-weight:700">Commit history ↗</a></div></div>`;
    }).join(''):'<div class="soft-empty">No public repositories were found for this account.</div>';
  } catch(error) {
    result.innerHTML=`<div class="soft-empty">${escapeHTML(error.message)} Check the username and try again. GitHub public API rate limits may also apply.</div>`;
  }
}
async function reviewGitHub(event) {
  event.preventDefault();
  const username=clean(new FormData(event.currentTarget).get('username')).replace(/^@/,'');
  if(!username)return;
  await reviewGitHubUsername(username);
}
async function checkReminders() {
  if(!vault)return;
  const alerts=[];
  if(vault.settings.deadlineReminders!==false){
    // Remind about government circulars the user saved OR recorded as an
    // application. Do not notify about every untracked item in the public feed.
    const trackedGovernmentJobs = new Map();
    for(const savedId of vault.savedJobs){
      const job=findJob(savedId);
      if(job && isGovernment(job) && job.deadline){
        trackedGovernmentJobs.set(job.id,{id:job.id,title:job.title,company:job.company||'Government job',deadline:job.deadline});
      }
    }
    for(const app of vault.applications){
      const linkedJob=findJob(app.jobId);
      if(app.sector==='Government' || (linkedJob && isGovernment(linkedJob))){
        const trackedId=app.jobId || `application-${app.id}`;
        trackedGovernmentJobs.set(trackedId,{id:trackedId,title:app.title,company:app.company,deadline:app.deadline || linkedJob?.deadline || null});
      }
    }
    for(const job of trackedGovernmentJobs.values()){
      const days=daysUntil(job.deadline); const key=`gov-deadline:${job.id}:${job.deadline}`;
      if(days!==null && days>=0 && days<=3 && !vault.reminderSent.includes(key)){
        const title=days===0?'Government job deadline is today':days===1?'Government job deadline is tomorrow':`Government job deadline in ${days} days`;
        alerts.push({key,title,body:`${job.title} — ${job.company || 'Government job'}`});
      }
    }
  }
  if(vault.settings.examReminders!==false){
    for(const exam of vault.exams){
      const days=daysUntil(exam.date); const key=`exam:${exam.id}:${exam.date}`;
      if(days!==null && days>=0 && days<=1 && !vault.reminderSent.includes(key)) alerts.push({key,title:days===0?'Exam is today':'Exam is tomorrow',body:`${exam.title} — ${exam.centre || 'Centre not set'}`});
    }
  }
  if(alerts.length){
    for(const item of alerts){
      vault.reminderSent.push(item.key);
      if('Notification' in window && Notification.permission==='granted') new Notification(item.title,{body:item.body,icon:'assets/favicon.svg'});
    }
    await forceSave();
    showAppAlert(`${alerts.length} reminder${alerts.length>1?'s':''}: ${alerts.map(x=>x.title).join('; ')}`,'info');
  }
}
async function enableNotifications() {
  if(!('Notification' in window)){showAppAlert('This browser does not support notifications.','error');return;}
  const permission=await Notification.requestPermission();
  if(permission==='granted'){showAppAlert('Browser notifications enabled. Reminders are checked when you open CareerLedger.');checkReminders();}
  else showAppAlert('Notification permission was not granted.','error');
}

async function exportBackup() {
  try {
    await forceSave();
    const data={format:'careerledger-backup',version:2,exportedAt:new Date().toISOString(),vault};
    const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});
    const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=`careerledger-backup-${todayISO()}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    showAppAlert('Backup exported. It is not encrypted and does not contain your CV files, so keep it private.');
  } catch(error){console.error(error);showAppAlert('Backup export failed.','error');}
}

// ---------- Import from the old browser-only version ----------
function openLegacyDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(LEGACY_DB_NAME, 1);
    request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains(LEGACY_DB_STORE)) request.result.createObjectStore(LEGACY_DB_STORE, {keyPath:'email'}); };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Unable to open the old local storage.'));
  });
}
async function legacyRecords() {
  if (!window.indexedDB) return [];
  if (indexedDB.databases) {
    const list = await indexedDB.databases().catch(() => null);
    if (list && !list.some(d => d.name === LEGACY_DB_NAME)) return [];
  }
  const database = await openLegacyDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const request = database.transaction(LEGACY_DB_STORE, 'readonly').objectStore(LEGACY_DB_STORE).getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error);
    });
  } finally { database.close(); }
}
async function decryptLegacyRecord(record, password) {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({name:'PBKDF2', salt:base64ToBytes(record.salt), iterations:PBKDF2_ITERATIONS, hash:'SHA-256'}, material, {name:'AES-GCM', length:256}, false, ['decrypt']);
  try {
    const clear = await crypto.subtle.decrypt({name:'AES-GCM', iv:base64ToBytes(record.iv)}, key, base64ToBytes(record.ciphertext));
    return JSON.parse(new TextDecoder().decode(clear));
  } catch { throw new Error('Incorrect password for this old account or backup.'); }
}
// Adds old records to the cloud workspace; nothing already there is replaced.
async function mergeIntoWorkspace(old) {
  const counts = {applications:0, exams:0, privateJobs:0, cvs:0};
  for (const key of ['applications','exams','privateJobs']) {
    const have = new Set(vault[key].map(x => x.id));
    for (const item of (Array.isArray(old[key]) ? old[key] : [])) if (item?.id && !have.has(item.id)) { vault[key].push(item); counts[key]++; }
  }
  vault.savedJobs = [...new Set([...vault.savedJobs, ...(old.savedJobs || [])])];
  vault.reminderSent = [...new Set([...vault.reminderSent, ...(old.reminderSent || [])])];
  if (!vault.profile.githubUsername && old.profile?.githubUsername) vault.profile.githubUsername = old.profile.githubUsername;
  const haveCvs = new Set(vault.cvs.map(x => x.importedFrom || x.id));
  for (const cv of (Array.isArray(old.cvs) ? old.cvs : [])) {
    if (!cv?.id || haveCvs.has(cv.id)) continue;
    if (cv.data) {
      const stored = await uploadCVBlob(new Blob([base64ToBytes(cv.data)], {type:cv.mime}), cv.name);
      vault.cvs.push({...stored, label:cv.label, name:cv.name, size:cv.size, addedAt:cv.addedAt, importedFrom:cv.id});
      counts.cvs++;
    }
  }
  await forceSave(); refreshProfileUI(); renderAll();
  return `Imported ${counts.applications} application(s), ${counts.exams} exam(s), ${counts.privateJobs} private job(s) and ${counts.cvs} CV file(s). Records already in your account were left as they were.`;
}
async function refreshLegacyImportPanel() {
  const panel = $('#legacy-local'); if (!panel) return;
  try {
    const records = await legacyRecords();
    panel.classList.toggle('hidden', !records.length);
    $('#legacy-form [name="email"]').innerHTML = records.map(r => `<option value="${escapeHTML(r.email)}">${escapeHTML(r.name ? `${r.name} — ${r.email}` : r.email)}</option>`).join('');
  } catch (error) { console.warn(error); panel.classList.add('hidden'); }
}
async function importLegacyLocal(event) {
  event.preventDefault();
  const formEl = event.currentTarget; const fd = new FormData(formEl);
  await withBusy(formEl, async () => {
    try {
      const record = (await legacyRecords()).find(r => r.email === fd.get('email'));
      if (!record) throw new Error('That old account is no longer in this browser.');
      const old = await decryptLegacyRecord(record, String(fd.get('password') || ''));
      formEl.reset();
      showAppAlert(await mergeIntoWorkspace(old));
    } catch (error) { console.error(error); showAppAlert(error.message || 'Import failed.', 'error'); }
  });
}
function legacyPasswordModal(record) {
  modal(`<div class="modal-head"><div><h2>Open old encrypted backup</h2><p>Enter the password this backup was created with (${escapeHTML(record.email)}).</p></div><button class="modal-close" type="button" data-close-modal>×</button></div>
    <form id="legacy-backup-form" class="modal-form"><label class="full">Old password<input type="password" name="password" autocomplete="off" required></label><div class="modal-submit"><button class="btn btn-primary btn-full" type="submit">Import backup</button></div></form>`);
  $('#legacy-backup-form').addEventListener('submit', async e => {
    e.preventDefault(); const formEl = e.currentTarget;
    await withBusy(formEl, async () => {
      try {
        const old = await decryptLegacyRecord(record, String(new FormData(formEl).get('password') || ''));
        closeModal(); showAppAlert(await mergeIntoWorkspace(old));
      } catch (error) { console.error(error); showAppAlert(error.message || 'Import failed.', 'error'); }
    });
  });
}
async function importBackup(input) {
  const file = input.files[0]; input.value = '';
  if(!file)return;
  try {
    const data=JSON.parse(await file.text());
    if (data.format==='careerledger-backup' && data.vault) showAppAlert(await mergeIntoWorkspace(data.vault));
    else if (data.format==='careerledger-encrypted-backup' && data.account?.ciphertext) legacyPasswordModal(data.account);
    else throw new Error('This is not a CareerLedger backup file.');
  } catch(error){console.error(error);showAppAlert(error.message||'Could not import backup.','error');}
}

async function logout() {
  if (unsavedChanges || saveTimer) await forceSave();
  const {error} = await sb.auth.signOut();
  if (error) console.error(error);
  endSession();
}
async function deleteAccount() {
  if(!currentUser)return;
  const accepted=window.confirm('Permanently delete your CareerLedger account, all applications, exams and CV files? This cannot be undone. Export a backup first if you may need the data.');
  if(!accepted)return;
  try {
    const paths = vault.cvs.map(cv => cv.path).filter(Boolean);
    if (paths.length) { const {error} = await sb.storage.from(CV_BUCKET).remove(paths); if (error) throw error; }
    const {error} = await sb.rpc('delete_my_account');
    if (error) throw error;
    await sb.auth.signOut().catch(() => {});
    endSession(); setAuthError('Your account and its data have been deleted.', 'info');
  } catch (error) { console.error(error); showAppAlert(`Could not delete the account: ${error.message || error}`, 'error'); }
}
function exportStats() {
  const rows=[['Post','Organisation','Sector','Applied on','Status','Deadline','Notes'],...vault.applications.map(a=>[a.title,a.company,a.sector,a.appliedOn,a.status,a.deadline||'',a.notes||''])];
  const csv=rows.map(row=>row.map(cell=>`"${String(cell).replace(/"/g,'""')}"`).join(',')).join('\r\n');
  const blob=new Blob([csv],{type:'text/csv;charset=utf-8'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='careerledger-applications.csv';a.click();URL.revokeObjectURL(url);
}

function bindEvents() {
  $$('.auth-tab').forEach(button=>button.addEventListener('click',()=>switchAuthTab(button.dataset.authTab)));
  $('#register-form').addEventListener('submit',register);
  $('#login-form').addEventListener('submit',login);
  $('#forgot-form').addEventListener('submit',requestPasswordReset);
  $('#recovery-form').addEventListener('submit',setNewPassword);
  $('#forgot-link').addEventListener('click',()=>{const email=$('#login-form [name="email"]').value;switchAuthTab('forgot');$('#forgot-form [name="email"]').value=email;});
  $('#forgot-back').addEventListener('click',()=>switchAuthTab('login'));
  $('#legacy-form').addEventListener('submit',importLegacyLocal);
  $('#conflict-root').addEventListener('click',e=>{const b=e.target.closest('[data-conflict]');if(b)resolveConflict(b.dataset.conflict);});
  $$('.nav-link[data-page]').forEach(button=>button.addEventListener('click',()=>navigateTo(button.dataset.page)));
  $$('[data-page-link]').forEach(button=>button.addEventListener('click',()=>navigateTo(button.dataset.pageLink)));
  $('#menu-toggle').addEventListener('click',()=>$('#sidebar').classList.toggle('open'));
  $('#logout-btn').addEventListener('click',logout);
  $('#quick-add-btn').addEventListener('click',()=>applicationModal());
  $('#add-application').addEventListener('click',()=>applicationModal());
  $('#empty-add-application').addEventListener('click',()=>applicationModal());
  $('#add-exam').addEventListener('click',()=>examModal());
  $('#add-private-job').addEventListener('click',privateJobModal);
  $('#gov-search').addEventListener('input',debounce(()=>resetJobFeed('government'),200));
  $('#gov-sort').addEventListener('change',()=>resetJobFeed('government'));
  $('#gov-status').addEventListener('change',()=>resetJobFeed('government'));
  $('#private-search').addEventListener('input',debounce(()=>resetJobFeed('private'),200));
  $('#private-sort').addEventListener('change',()=>resetJobFeed('private'));
  $('#private-category').addEventListener('change',()=>resetJobFeed('private'));
  $('#application-search').addEventListener('input',debounce(renderApplications,200));
  $('#application-filter').addEventListener('change',renderApplications);
  $('#cv-form').addEventListener('submit',uploadCV);
  $('#github-form').addEventListener('submit',reviewGitHub);
  $('#notification-btn').addEventListener('click',enableNotifications);
  $('#enable-reminders-btn').addEventListener('click',enableNotifications);
  $('#test-notification').addEventListener('click',async()=>{if(!('Notification' in window))return showAppAlert('Notifications are not supported in this browser.','error');if(Notification.permission!=='granted'){await enableNotifications();return;}new Notification('CareerLedger test',{body:'Browser notifications are working.'});});
  $('#deadline-reminder-toggle').addEventListener('change',e=>{vault.settings.deadlineReminders=e.target.checked;scheduleSave();});
  $('#exam-reminder-toggle').addEventListener('change',e=>{vault.settings.examReminders=e.target.checked;scheduleSave();});
  $('#email-reminder-toggle').addEventListener('change',e=>{vault.settings.emailReminders=e.target.checked;scheduleSave();showAppAlert(e.target.checked?`Email reminders on. They go to ${vault.profile.email} at 8:00 each morning.`:'Email reminders off.');});
  $('#export-backup').addEventListener('click',exportBackup);
  $('#import-backup').addEventListener('change',e=>importBackup(e.target));
  $('#export-stats').addEventListener('click',exportStats);
  $('#profile-form').addEventListener('submit',async e=>{e.preventDefault();vault.profile.name=clean(new FormData(e.currentTarget).get('name'));if(await forceSave()){refreshProfileUI();showAppAlert('Profile updated.');}});
  $('#delete-account').addEventListener('click',deleteAccount);
  $('#modal-root').addEventListener('click',e=>{if(e.target.closest('[data-close-modal]'))closeModal();});
  document.addEventListener('click',async e=>{
    const save=e.target.closest('[data-save-job]'); if(save){toggleSaved(save.dataset.saveJob);return;}
    const apply=e.target.closest('[data-apply-job]');if(apply){handleJobAction(apply);return;}
    const view=e.target.closest('[data-view-app]');if(view){const app=vault.applications.find(a=>a.jobId===view.dataset.viewApp);if(app)applicationModal(null,app);return;}
    const editApp=e.target.closest('[data-edit-app]');if(editApp){const app=vault.applications.find(a=>a.id===editApp.dataset.editApp);if(app)applicationModal(null,app);return;}
    const editExam=e.target.closest('[data-edit-exam]');if(editExam){const exam=vault.exams.find(x=>x.id===editExam.dataset.editExam);if(exam)examModal(exam);return;}
    const more=e.target.closest('[data-show-more]');if(more){feedLimit[more.dataset.showMore]+=FEED_PAGE_SIZE;renderJobFeed(more.dataset.showMore);return;}
    const dl=e.target.closest('[data-download-cv]');if(dl){downloadCV(dl.dataset.downloadCv);return;}
    const del=e.target.closest('[data-delete-cv]');if(del){await deleteCV(del.dataset.deleteCv);return;}
    const copy=e.target.closest('[data-copy-suggestion]');if(copy){const text=decodeURIComponent(copy.dataset.copySuggestion);try{await navigator.clipboard.writeText(text);showAppAlert('CV draft bullet copied. Review it before using.');}catch{showAppAlert(text);}}
    if(e.target.id==='highlight-add-exam'||e.target.id==='empty-add-exam')examModal();
  });
}

async function init() {
  // A password-reset link lands here with type=recovery; remember that before
  // Supabase reads the link and signs the user in.
  recoveryMode = /type=recovery/.test(location.hash + location.search);
  bindEvents();
  try { sb = createSupabaseClient(); }
  catch (error) {
    console.error(error); setAuthError(error.message);
    $$('#auth-screen button[type="submit"]').forEach(button => { button.disabled = true; });
    return;
  }
  if (recoveryMode) switchAuthTab('recovery');
  sb.auth.onAuthStateChange((event, session) => {
    // Supabase advises not awaiting its own calls inside this callback.
    setTimeout(() => handleAuthChange(event, session).catch(console.error), 0);
  });
  window.setInterval(() => { if (vault) checkReminders().catch(console.error); }, 15 * 60 * 1000);
  window.setInterval(syncFromCloud, SYNC_INTERVAL_MS);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncFromCloud(); });
  window.addEventListener('online', () => { if (unsavedChanges) queueSave().catch(reportSaveError); else syncFromCloud(); });
  window.addEventListener('beforeunload', e => { if (unsavedChanges || saveTimer) { e.preventDefault(); e.returnValue = ''; } });
}

document.addEventListener('DOMContentLoaded',init);
