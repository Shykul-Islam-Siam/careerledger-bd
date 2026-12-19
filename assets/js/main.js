'use strict';
// App shell: page switching, alerts and modals, event wiring and start-up.
// Loaded last; every other script only defines functions and state.

let activePage = 'overview';

function showApp() {
  $('#auth-screen').classList.add('hidden');
  $('#app-shell').classList.remove('hidden');
}
function refreshProfileUI() {
  $('#user-name').textContent = vault.profile.name;
  $('#user-email').textContent = vault.profile.email;
  $('#user-avatar').textContent = (vault.profile.name || 'U').trim().charAt(0).toUpperCase();
  $('#profile-name').value = vault.profile.name;
  $('#profile-email').value = vault.profile.email;
  $('#deadline-reminder-toggle').checked = vault.settings.deadlineReminders !== false;
  $('#exam-reminder-toggle').checked = vault.settings.examReminders !== false;
  $('#email-reminder-toggle').checked = vault.settings.emailReminders === true;
  $('#github-form [name="username"]').value = vault.profile.githubUsername || '';
}
function renderTodayLabel() {
  $('#today-label').textContent = new Date().toLocaleDateString(locale(), {weekday:'short', day:'numeric', month:'short'});
}
function launchApp() {
  showApp();
  clearAuthMessage();
  refreshProfileUI();
  setSyncStatus('sync.savedToAccount');
  renderTodayLabel();
  loadPublicJobs().then(() => { if (!vault) return; renderAll(); checkReminders(); if (vault.profile.githubUsername) reviewGitHubUsername(vault.profile.githubUsername); });
  navigateTo('overview');
  refreshLegacyImportPanel();
}

function renderAll() {
  if (!vault) return;
  $('#gov-count').textContent = num(allJobs().filter(isGovernment).length);
  $('#private-count').textContent = num(allJobs().filter(j => !isGovernment(j)).length);
  renderOverview(); renderJobFeed('government'); renderJobFeed('private'); renderApplications(); renderExams(); renderCalendar(); renderCVs(); renderAnalytics();
}
function navigateTo(page) {
  if (!$(`#page-${page}`)) page = 'overview';
  activePage = page;
  $$('.page').forEach(section => section.classList.toggle('active', section.id === `page-${page}`));
  $$('.nav-link[data-page]').forEach(button => button.classList.toggle('active', button.dataset.page === page));
  $('#page-title').textContent = t(`page.${page}`);
  setSidebarOpen(false);
  if (!vault) return;
  if (page === 'overview') renderOverview();
  if (page === 'government') renderJobFeed('government');
  if (page === 'private') renderJobFeed('private');
  if (page === 'applications') renderApplications();
  if (page === 'exams') renderExams();
  if (page === 'calendar') renderCalendar();
  if (page === 'cv') renderCVs();
  if (page === 'analytics') renderAnalytics();
  revealPage($(`#page-${page}`));
}
function setSidebarOpen(open) { $('#sidebar').classList.toggle('open', open); }

let alertTimer = null;
function showAppAlert(message, type = 'info') {
  const alert = $('#app-alert');
  alert.textContent = message;
  alert.className = `alert alert-${type}`;
  alert.classList.remove('hidden');
  popIn(alert, {from:'translateY(-8px)', duration:220});
  window.scrollTo({top:0, behavior:'smooth'});
  clearTimeout(alertTimer);
  alertTimer = setTimeout(() => alert.classList.add('hidden'), 5500);
}
function modal(content) {
  $('#modal-root').innerHTML = `<div class="modal-backdrop" id="modal-backdrop"><div class="modal" role="dialog" aria-modal="true">${content}</div></div>`;
  fadeIn($('#modal-backdrop')); popIn($('#modal-root .modal'));
  $('#modal-backdrop').addEventListener('click', e => { if (e.target.id === 'modal-backdrop') closeModal(); });
  $('#modal-root input:not([type=hidden]), #modal-root select')?.focus();
}
function closeModal() { $('#modal-root').innerHTML = ''; }

// Re-render everything that holds translated text after a language switch.
// Stored data is never touched.
function onLanguageChange() {
  renderStatusFilter(); renderCategoryFilter(); renderFeedStatus(); applyTheme();
  setSyncStatus(lastSyncStatus.key, lastSyncStatus.params);
  rerenderAuthMessage(); renderConflict();
  $('#page-title').textContent = t(`page.${activePage}`);
  if (!vault) { renderGitHubResults(); return; }
  renderTodayLabel(); renderAll(); renderGitHubResults();
}

function bindEvents() {
  // Preferences (work on the login screen too)
  document.addEventListener('click', e => {
    const themeBtn = e.target.closest('[data-theme-toggle]');
    if (themeBtn) { toggleTheme(); $$('[data-theme-toggle]').forEach(spin); }
    else if (e.target.closest('[data-lang-toggle]')) setLanguage(currentLang === 'bn' ? 'en' : 'bn');
  });
  $('#theme-select').addEventListener('change', e => setTheme(e.target.value));
  $('#install-app').addEventListener('click', () => installApp().catch(console.error));
  $('#language-select').addEventListener('change', e => setLanguage(e.target.value));
  document.addEventListener('languagechange', onLanguageChange);

  // Auth
  $$('.auth-tab').forEach(button => button.addEventListener('click', () => switchAuthTab(button.dataset.authTab)));
  $('#register-form').addEventListener('submit', register);
  $('#login-form').addEventListener('submit', login);
  $('#forgot-form').addEventListener('submit', requestPasswordReset);
  $('#recovery-form').addEventListener('submit', setNewPassword);
  $('#forgot-link').addEventListener('click', () => { const email = $('#login-form [name="email"]').value; switchAuthTab('forgot'); $('#forgot-form [name="email"]').value = email; });
  $('#forgot-back').addEventListener('click', () => switchAuthTab('login'));
  $('#legacy-form').addEventListener('submit', importLegacyLocal);
  $('#conflict-root').addEventListener('click', e => { const b = e.target.closest('[data-conflict]'); if (b) resolveConflict(b.dataset.conflict); });

  // Navigation
  $$('.nav-link[data-page]').forEach(button => button.addEventListener('click', () => navigateTo(button.dataset.page)));
  $$('[data-page-link]').forEach(button => button.addEventListener('click', () => navigateTo(button.dataset.pageLink)));
  $('#menu-toggle').addEventListener('click', () => setSidebarOpen(!$('#sidebar').classList.contains('open')));
  $('#sidebar-scrim').addEventListener('click', () => setSidebarOpen(false));
  $('#logout-btn').addEventListener('click', confirmLogout);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { if ($('#modal-root').innerHTML) closeModal(); else setSidebarOpen(false); } });

  // Jobs and applications
  $('#quick-add-btn').addEventListener('click', () => applicationModal());
  $('#add-application').addEventListener('click', () => applicationModal());
  $('#empty-add-application').addEventListener('click', () => applicationModal());
  $('#add-exam').addEventListener('click', () => examModal());
  $('#add-private-job').addEventListener('click', privateJobModal);
  $('#cal-prev').addEventListener('click', () => shiftMonth(-1));
  $('#cal-next').addEventListener('click', () => shiftMonth(1));
  $('#cal-today').addEventListener('click', calendarToday);
  $('#export-ics').addEventListener('click', exportICS);
  $('#gov-search').addEventListener('input', debounce(() => resetJobFeed('government'), 200));
  $('#gov-sort').addEventListener('change', () => resetJobFeed('government'));
  $('#gov-status').addEventListener('change', () => resetJobFeed('government'));
  $('#private-search').addEventListener('input', debounce(() => resetJobFeed('private'), 200));
  $('#private-sort').addEventListener('change', () => resetJobFeed('private'));
  $('#private-category').addEventListener('change', () => resetJobFeed('private'));
  $('#application-search').addEventListener('input', debounce(renderApplications, 200));
  $('#application-filter').addEventListener('change', renderApplications);

  // CV and GitHub
  $('#cv-form').addEventListener('submit', uploadCV);
  $('#github-form').addEventListener('submit', reviewGitHub);

  // Reminders and settings
  $('#notification-btn').addEventListener('click', enableNotifications);
  $('#enable-reminders-btn').addEventListener('click', enableNotifications);
  $('#test-notification').addEventListener('click', testNotification);
  $('#deadline-reminder-toggle').addEventListener('change', e => setReminderSetting('deadlineReminders', e.target.checked));
  $('#exam-reminder-toggle').addEventListener('change', e => setReminderSetting('examReminders', e.target.checked));
  $('#email-reminder-toggle').addEventListener('change', e => setReminderSetting('emailReminders', e.target.checked));
  $('#export-backup').addEventListener('click', exportBackup);
  $('#import-backup').addEventListener('change', e => importBackup(e.target));
  $('#export-stats').addEventListener('click', exportModal);
  $('#profile-form').addEventListener('submit', saveProfile);
  $('#delete-account').addEventListener('click', deleteAccount);
  $('#modal-root').addEventListener('click', e => { if (e.target.closest('[data-close-modal]')) closeModal(); });

  // Buttons inside rendered lists (one delegated handler, keyed on data-* attributes)
  document.addEventListener('click', async e => {
    if (!vault) return;
    const save = e.target.closest('[data-save-job]'); if (save) { const jobId = save.dataset.saveJob; toggleSaved(jobId); $$(`[data-save-job="${CSS.escape(jobId)}"]`).forEach(pulse); return; }
    const apply = e.target.closest('[data-apply-job]'); if (apply) { handleJobAction(apply); return; }
    const view = e.target.closest('[data-view-app]'); if (view) { const app = vault.applications.find(a => a.jobId === view.dataset.viewApp); if (app) applicationModal(null, app); return; }
    const advanceApp = e.target.closest('[data-advance-app]'); if (advanceApp) { advanceApplication(advanceApp.dataset.advanceApp); return; }
    const editApp = e.target.closest('[data-edit-app]'); if (editApp) { const app = vault.applications.find(a => a.id === editApp.dataset.editApp); if (app) applicationModal(null, app); return; }
    const calEvent = e.target.closest('[data-cal-event]'); if (calEvent) { openCalendarEvent(calEvent.dataset.calEvent); return; }
    const editExam = e.target.closest('[data-edit-exam]'); if (editExam) { const exam = vault.exams.find(x => x.id === editExam.dataset.editExam); if (exam) examModal(exam); return; }
    const runS = e.target.closest('[data-run-search]'); if (runS) { runSearch(runS.dataset.runSearch); return; }
    const saveS = e.target.closest('[data-save-search]'); if (saveS) { saveSearch(saveS.dataset.saveSearch); return; }
    const removeS = e.target.closest('[data-remove-search]'); if (removeS) { removeSearch(removeS.dataset.removeSearch); return; }
    const more = e.target.closest('[data-show-more]'); if (more) { feedLimit[more.dataset.showMore] += FEED_PAGE_SIZE; renderJobFeed(more.dataset.showMore); return; }
    const dl = e.target.closest('[data-download-cv]'); if (dl) { downloadCV(dl.dataset.downloadCv); return; }
    const del = e.target.closest('[data-delete-cv]'); if (del) { await deleteCV(del.dataset.deleteCv); return; }
    const copy = e.target.closest('[data-copy-suggestion]'); if (copy) { const text = decodeURIComponent(copy.dataset.copySuggestion); try { await navigator.clipboard.writeText(text); showAppAlert(t('github.copied')); } catch { showAppAlert(text); } return; }
    if (e.target.closest('#highlight-add-exam, #empty-add-exam')) examModal();
  });
}

async function init() {
  // A password-reset link lands here with type=recovery; remember that before
  // Supabase reads the link and signs the user in.
  recoveryMode = /type=recovery/.test(location.hash + location.search);
  document.documentElement.lang = currentLang;
  document.title = t('meta.title');
  applyTranslations(); applyTheme();
  renderStatusFilter(); renderCategoryFilter(); renderGitHubResults();
  $('#page-title').textContent = t('page.overview');
  renderStaticEmptyArt(); bindEvents(); registerServiceWorker(); renderInstallButton();
  try { sb = createSupabaseClient(); }
  catch (error) {
    console.error(error); setAuthMessage(null, 'error', {}, error.message);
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
  window.setInterval(updateCountdown, 30 * 1000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncFromCloud(); });
  window.addEventListener('online', () => { if (unsavedChanges) queueSave().catch(reportSaveError); else syncFromCloud(); });
  window.addEventListener('beforeunload', e => { if (unsavedChanges || saveTimer) { e.preventDefault(); e.returnValue = ''; } });
}

document.addEventListener('DOMContentLoaded', init);
