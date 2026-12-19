'use strict';
// Import from the old browser-only version (AES-GCM-encrypted accounts in
// IndexedDB, and its encrypted backup files) and from plain backup files.
// mergeIntoWorkspace() only adds records; it never replaces anything.

const LEGACY_DB_NAME = 'careerledger-bd-v1';
const LEGACY_DB_STORE = 'accounts';
const PBKDF2_ITERATIONS = 310000;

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
  } catch { throw new Error(t('legacy.wrongPassword')); }
}
async function mergeIntoWorkspace(old) {
  const counts = {applications:0, exams:0, privateJobs:0, cvs:0};
  for (const key of ['applications','exams','privateJobs']) {
    const have = new Set(vault[key].map(x => x.id));
    for (const item of (Array.isArray(old[key]) ? old[key] : [])) if (item?.id && !have.has(item.id)) { vault[key].push(item); counts[key]++; }
  }
  vault.savedJobs = [...new Set([...vault.savedJobs, ...(old.savedJobs || [])])];
  const haveQueries = new Set(vault.savedSearches.map(s => s.query.toLowerCase()));
  for (const s of (Array.isArray(old.savedSearches) ? old.savedSearches : [])) if (s?.query && !haveQueries.has(s.query.toLowerCase())) { vault.savedSearches.push(s); haveQueries.add(s.query.toLowerCase()); }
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
  return t('legacy.imported', {apps:num(counts.applications), exams:num(counts.exams), jobs:num(counts.privateJobs), cvs:num(counts.cvs)});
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
      if (!record) throw new Error(t('legacy.gone'));
      const old = await decryptLegacyRecord(record, String(fd.get('password') || ''));
      formEl.reset();
      showAppAlert(await mergeIntoWorkspace(old));
    } catch (error) { console.error(error); showAppAlert(error.message || t('legacy.failed'), 'error'); }
  });
}
function legacyPasswordModal(record) {
  modal(`<div class="modal-head"><div><h2>${escapeHTML(t('legacy.backupTitle'))}</h2><p>${escapeHTML(t('legacy.backupSub', {email:record.email}))}</p></div><button class="modal-close" type="button" data-close-modal aria-label="${escapeHTML(t('common.close'))}">×</button></div>
    <form id="legacy-backup-form" class="modal-form"><label class="full">${escapeHTML(t('legacy.oldPassword'))}<input type="password" name="password" autocomplete="off" required></label><div class="modal-submit"><button class="btn btn-primary btn-full" type="submit">${escapeHTML(t('legacy.backupBtn'))}</button></div></form>`);
  $('#legacy-backup-form').addEventListener('submit', async e => {
    e.preventDefault(); const formEl = e.currentTarget;
    await withBusy(formEl, async () => {
      try {
        const old = await decryptLegacyRecord(record, String(new FormData(formEl).get('password') || ''));
        closeModal(); showAppAlert(await mergeIntoWorkspace(old));
      } catch (error) { console.error(error); showAppAlert(error.message || t('legacy.failed'), 'error'); }
    });
  });
}
async function importBackup(input) {
  const file = input.files[0]; input.value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (data.format === 'careerledger-backup' && data.vault) showAppAlert(await mergeIntoWorkspace(data.vault));
    else if (data.format === 'careerledger-encrypted-backup' && data.account?.ciphertext) legacyPasswordModal(data.account);
    else throw new Error(t('backup.notBackup'));
  } catch (error) { console.error(error); showAppAlert(error instanceof SyntaxError ? t('backup.notBackup') : (error.message || t('backup.importFailed')), 'error'); }
}
