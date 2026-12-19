'use strict';
// The signed-in user's workspace ("vault"): one JSON row in public.workspaces.
// Never write to Supabase directly from features: change `vault`, then call
// scheduleSave() (debounced) or await forceSave() (immediate, returns false on failure).
// Saves use optimistic concurrency: the update only applies where `version`
// still matches, otherwise another device saved first and the user chooses.

const SYNC_INTERVAL_MS = 2 * 60 * 1000;
let sb = null;                 // Supabase client
let currentUser = null;
let workspaceVersion = null;   // version of the cloud row this device last loaded or saved
let vault = null;
let saveTimer = null;
let saveChain = Promise.resolve();
let unsavedChanges = false;
let conflictOpen = false;
let lastSyncStatus = {key:'sync.saved', params:{}};

function createSupabaseClient() {
  const config = window.CAREERLEDGER_CONFIG || {};
  const url = clean(config.supabaseUrl).replace(/\/(rest|auth)\/v1\/?$/, '').replace(/\/$/, '');
  const key = clean(config.supabaseKey);
  if (!window.supabase?.createClient) throw new Error(t('error.supabaseMissing'));
  if (!url || !key || url.includes('YOUR-PROJECT') || key.startsWith('YOUR-')) throw new Error(t('error.supabaseConfig'));
  return window.supabase.createClient(url, key, {auth:{persistSession:true, autoRefreshToken:true, detectSessionInUrl:true}});
}

// When adding a field, give it a default here so older rows still load.
function defaultVault(name, email) {
  return {
    profile:{name, email, githubUsername:''},
    privateJobs:[], savedJobs:[], savedSearches:[], applications:[], exams:[], cvs:[],
    settings:{deadlineReminders:true, examReminders:true, emailReminders:false}, reminderSent:[]
  };
}
function normalizeVault(data, user) {
  const base = defaultVault(clean(user.user_metadata?.name) || user.email.split('@')[0], user.email);
  const result = {...base, ...(data || {})};
  result.profile = {...base.profile, ...(data?.profile || {}), email:user.email};
  result.settings = {...base.settings, ...(data?.settings || {})};
  for (const key of ['privateJobs','savedJobs','savedSearches','applications','exams','cvs','reminderSent']) if (!Array.isArray(result[key])) result[key] = [];
  return result;
}

// A copy of the workspace on this device, so the installed app opens offline.
// `pending` marks changes not yet saved to the account; they are sent on the next
// start (through the normal version check). Cleared when the user signs out.
const OFFLINE_KEY = 'careerledger-offline';
function rememberOffline(pending = unsavedChanges) {
  if (!currentUser || !vault) return;
  try { localStorage.setItem(OFFLINE_KEY, JSON.stringify({userId:currentUser.id, version:workspaceVersion, pending, data:vault})); }
  catch (error) { console.warn('Offline copy not kept:', error); }
}
function readOffline(userId) {
  try { const copy = JSON.parse(localStorage.getItem(OFFLINE_KEY) || 'null'); return copy?.userId === userId && copy.data ? copy : null; }
  catch { return null; }
}
function forgetOffline() { try { localStorage.removeItem(OFFLINE_KEY); } catch {} }

async function fetchWorkspace(columns = 'data,version') {
  const {data, error} = await sb.from('workspaces').select(columns).eq('user_id', currentUser.id).maybeSingle();
  if (error) throw error;
  return data;
}

// Sync status in the sidebar; stored as a key so it re-translates on language change.
function setSyncStatus(key, params = {}) {
  lastSyncStatus = {key, params};
  const el = $('#sync-status');
  if (el) el.textContent = t(key, params);
}
async function persistVault() {
  if (!currentUser || !vault) return;
  if (conflictOpen) { unsavedChanges = true; return; }
  unsavedChanges = true; rememberOffline(true);
  setSyncStatus('sync.saving');
  const {data, error} = await sb.from('workspaces').update({data:vault}).eq('user_id', currentUser.id).eq('version', workspaceVersion).select('version');
  if (error) { setSyncStatus('sync.notSaved'); throw error; }
  if (!data.length) { await handleConflict(); return; }
  workspaceVersion = data[0].version;
  unsavedChanges = false; rememberOffline(false);
  setSyncStatus('sync.savedAt', {time: fmtTime(new Date())});
}
function queueSave() {
  const run = saveChain.then(persistVault);
  saveChain = run.catch(() => {});
  return run;
}
function reportSaveError(error) {
  console.error(error);
  showAppAlert(t('sync.saveError'), 'error');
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

// Pull changes made on another device (on focus, when back online and every few minutes).
async function syncFromCloud() {
  if (!currentUser || !vault || conflictOpen || recoveryMode) return;
  if (unsavedChanges || saveTimer) { if (!saveTimer) queueSave().catch(reportSaveError); return; }
  try {
    const meta = await fetchWorkspace('version');
    if (!meta || meta.version === workspaceVersion || unsavedChanges || saveTimer) return;
    const row = await fetchWorkspace();
    if (!row || unsavedChanges || saveTimer) return;
    vault = normalizeVault(row.data, currentUser);
    workspaceVersion = row.version; rememberOffline(false);
    refreshProfileUI(); renderAll();
    setSyncStatus('sync.updatedRemote');
  } catch (error) {
    console.warn('Sync check failed:', error);
  }
}

// Another device saved since this one last loaded: let the user choose.
async function handleConflict() {
  conflictOpen = true;
  setSyncStatus('sync.conflict');
  renderConflict();
}
function renderConflict() {
  if (!conflictOpen) return;
  $('#conflict-root').innerHTML = `<div class="modal-backdrop"><div class="modal confirm-modal" role="alertdialog" aria-modal="true"><h2>${escapeHTML(t('conflict.title'))}</h2><p>${escapeHTML(t('conflict.text'))}</p><div class="confirm-actions"><button class="btn btn-outline" data-conflict="remote">${escapeHTML(t('conflict.useRemote'))}</button><button class="btn btn-primary" data-conflict="local">${escapeHTML(t('conflict.keepLocal'))}</button></div></div></div>`;
  popIn($('#conflict-root .modal'));
}
function closeConflict() { conflictOpen = false; const root = $('#conflict-root'); if (root) root.innerHTML = ''; }
async function resolveConflict(choice) {
  try {
    const row = await fetchWorkspace();
    if (choice === 'remote' && row) {
      vault = normalizeVault(row.data, currentUser);
      workspaceVersion = row.version;
      unsavedChanges = false; rememberOffline(false);
      closeConflict(); refreshProfileUI(); renderAll();
      setSyncStatus('sync.loadedRemote');
    } else {
      workspaceVersion = row ? row.version : workspaceVersion;
      closeConflict();
      if (await forceSave()) showAppAlert(t('sync.keptLocal'));
    }
  } catch (error) {
    console.error(error);
    showAppAlert(t('sync.unreachable'), 'error');
  }
}
