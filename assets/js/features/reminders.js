'use strict';
// Browser reminders, checked when the app opens and every 15 minutes while it
// is open. Email reminders are a separate system (supabase/functions/send-reminders)
// with different rules; see CLAUDE.md.

async function checkReminders() {
  if (!vault) return;
  const alerts = [];
  if (vault.settings.deadlineReminders !== false) {
    // Remind about government circulars the user saved OR recorded as an
    // application. Do not notify about every untracked item in the public feed.
    const trackedGovernmentJobs = new Map();
    for (const savedId of vault.savedJobs) {
      const job = findJob(savedId);
      if (job && isGovernment(job) && job.deadline) trackedGovernmentJobs.set(job.id, {id:job.id, title:job.title, company:job.company || t('jobs.govJob'), deadline:job.deadline});
    }
    for (const app of vault.applications) {
      const linkedJob = findJob(app.jobId);
      if (app.sector === 'Government' || (linkedJob && isGovernment(linkedJob))) {
        const trackedId = app.jobId || `application-${app.id}`;
        trackedGovernmentJobs.set(trackedId, {id:trackedId, title:app.title, company:app.company, deadline:app.deadline || linkedJob?.deadline || null});
      }
    }
    for (const job of trackedGovernmentJobs.values()) {
      const days = daysUntil(job.deadline); const key = `gov-deadline:${job.id}:${job.deadline}`;
      if (days !== null && days >= 0 && days <= 3 && !vault.reminderSent.includes(key)) {
        const title = days === 0 ? t('reminders.govToday') : days === 1 ? t('reminders.govTomorrow') : t('reminders.govInDays', {n:num(days)});
        alerts.push({key, title, body:`${job.title} — ${job.company || t('jobs.govJob')}`});
      }
    }
  }
  if (vault.settings.examReminders !== false) {
    for (const exam of vault.exams) {
      const days = daysUntil(exam.date); const key = `exam:${exam.id}:${exam.date}`;
      if (days !== null && days >= 0 && days <= 1 && !vault.reminderSent.includes(key)) alerts.push({key, title:t(days === 0 ? 'reminders.examToday' : 'reminders.examTomorrow'), body:`${exam.title} — ${exam.centre || t('exams.centreNotSet')}`});
    }
  }
  if (alerts.length) {
    for (const item of alerts) {
      vault.reminderSent.push(item.key);
      if ('Notification' in window && Notification.permission === 'granted') new Notification(item.title, {body:item.body, icon:'assets/img/favicon.svg'});
    }
    await forceSave();
    showAppAlert(`${tn('reminders.count', alerts.length)}: ${alerts.map(x => x.title).join('; ')}`, 'info');
  }
}
async function enableNotifications() {
  if (!('Notification' in window)) { showAppAlert(t('reminders.unsupported'), 'error'); return; }
  const permission = await Notification.requestPermission();
  if (permission === 'granted') { showAppAlert(t('reminders.enabled')); checkReminders(); }
  else showAppAlert(t('reminders.denied'), 'error');
}
async function testNotification() {
  if (!('Notification' in window)) return showAppAlert(t('reminders.unsupported'), 'error');
  if (Notification.permission !== 'granted') { await enableNotifications(); return; }
  new Notification(t('reminders.testTitle'), {body:t('reminders.testBody'), icon:'assets/img/favicon.svg'});
}
