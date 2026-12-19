'use strict';
// Settings page: profile, reminder toggles, backup export and account deletion.
// (Theme and language are per-device and live in core/theme.js and core/i18n.js.)

async function saveProfile(event) {
  event.preventDefault();
  vault.profile.name = clean(new FormData(event.currentTarget).get('name'));
  if (await forceSave()) { refreshProfileUI(); renderOverview(); showAppAlert(t('settings.profileSaved')); }
}
function setReminderSetting(key, checked) {
  vault.settings[key] = checked;
  scheduleSave();
  if (key === 'emailReminders') showAppAlert(checked ? t('settings.emailOn', {email: vault.profile.email}) : t('settings.emailOff'));
}

async function exportBackup() {
  try {
    await forceSave();
    const data = {format:'careerledger-backup', version:2, exportedAt:new Date().toISOString(), vault};
    downloadBlob(new Blob([JSON.stringify(data, null, 2)], {type:'application/json'}), `careerledger-backup-${todayISO()}.json`);
    showAppAlert(t('backup.exported'));
  } catch (error) { console.error(error); showAppAlert(t('backup.exportFailed'), 'error'); }
}

async function deleteAccount() {
  if (!currentUser) return;
  if (!window.confirm(t('settings.deleteConfirm'))) return;
  try {
    const paths = vault.cvs.map(cv => cv.path).filter(Boolean);
    if (paths.length) { const {error} = await sb.storage.from(CV_BUCKET).remove(paths); if (error) throw error; }
    const {error} = await sb.rpc('delete_my_account');
    if (error) throw error;
    await sb.auth.signOut().catch(() => {});
    endSession(); setAuthMessage('settings.deleted', 'info');
  } catch (error) { console.error(error); showAppAlert(t('settings.deleteFailed', {error: error.message || error}), 'error'); }
}
