'use strict';
// Overview page and career analytics.

function statCard(label, value, icon, foot) {
  return `<div class="stat-card"><div class="stat-top"><span class="stat-label">${escapeHTML(label)}</span><span class="stat-icon">${icon}</span></div><div class="stat-value">${escapeHTML(value)}</div><div class="stat-foot">${escapeHTML(foot)}</div></div>`;
}
function jobRow(job) {
  return `<div class="job-row"><div class="job-row-main"><strong>${escapeHTML(job.title)}</strong><small>${escapeHTML(job.company || t('jobs.employer'))} · ${escapeHTML(t('jobs.postedOn', {date: fmtDate(job.publishedAt)}))}</small></div><div class="job-row-side"><span class="deadline-days">${escapeHTML(deadlineLabel(job.deadline))}</span><button class="mini-link" data-apply-job="${escapeHTML(job.id)}">${escapeHTML(t('jobs.trackMini'))}</button></div></div>`;
}
const successRate = (apps) => apps.length ? `${num(Math.round(apps.filter(a => a.status === 'Selected').length / apps.length * 100))}%` : '—';

function renderOverview() {
  const apps = vault.applications;
  const firstName = clean(vault.profile.name).split(' ')[0];
  $('#overview-greeting').textContent = firstName ? t('overview.greeting', {name: firstName}) : t('overview.greetingNoName');
  const failed = apps.filter(a => a.status === 'Failed').length;
  const active = apps.filter(a => !['Failed','Withdrawn','Selected'].includes(a.status)).length;
  const selected = apps.filter(a => a.status === 'Selected').length;
  const upcoming = apps.filter(a => a.deadline && daysUntil(a.deadline) >= 0 && daysUntil(a.deadline) <= 14).sort((a,b) => a.deadline.localeCompare(b.deadline));
  $('#overview-stats').innerHTML = [
    statCard(t('stats.total'), num(apps.length), '▤', t('stats.totalFoot')),
    statCard(t('stats.inProgress'), num(active), '◷', t('stats.inProgressFoot')),
    statCard(t('status.Selected'), num(selected), '✓', t('stats.selectedFoot')),
    statCard(t('stats.notSelected'), num(failed), '↘', t('stats.notSelectedFoot')),
  ].join('');
  $('#deadline-list').innerHTML = upcoming.length ? upcoming.slice(0, 4).map(app => {
    const d = new Date(`${app.deadline}T00:00:00`);
    return `<div class="deadline-item"><div class="date-chip"><strong>${escapeHTML(d.toLocaleDateString(locale(), {day:'numeric'}))}</strong><small>${escapeHTML(d.toLocaleDateString(locale(), {month:'short'}))}</small></div><div class="deadline-info"><strong>${escapeHTML(app.title)}</strong><small>${escapeHTML(app.company)} · ${escapeHTML(tv('sector', app.sector))}</small></div><div class="deadline-days">${escapeHTML(deadlineLabel(app.deadline))}</div></div>`;
  }).join('') : `<div class="soft-empty">${escapeHTML(t('overview.noDeadlines'))}</div>`;
  const dueSoon = apps.filter(a => a.deadline && daysUntil(a.deadline) >= 0 && daysUntil(a.deadline) <= 3).length;
  const examsSoon = vault.settings.examReminders !== false ? vault.exams.filter(e => e.date && daysUntil(e.date) >= 0 && daysUntil(e.date) <= 3).length : 0;
  const total = dueSoon + examsSoon;
  $('#reminder-summary').innerHTML = `<div class="reminder-hero"><div class="reminder-big">${escapeHTML(num(total))}</div><div><strong>${escapeHTML(tn('overview.alerts', total))}</strong><p>${escapeHTML(t('overview.alertsDetail', {deadlines:num(dueSoon), exams:num(examsSoon)}))}</p></div></div>`;
  const recentGov = sortedJobs(allJobs().filter(isGovernment), 'newest').slice(0, 3);
  const recentPrivate = sortedJobs(allJobs().filter(j => !isGovernment(j)), 'newest').slice(0, 3);
  $('#recent-gov-jobs').innerHTML = recentGov.length ? recentGov.map(jobRow).join('') : `<div class="soft-empty">${escapeHTML(t('overview.govEmpty'))}</div>`;
  $('#recent-private-jobs').innerHTML = recentPrivate.length ? recentPrivate.map(jobRow).join('') : `<div class="soft-empty">${escapeHTML(t('overview.privateEmpty'))}</div>`;
}

function renderAnalytics() {
  const apps = vault.applications;
  const count = status => apps.filter(a => a.status === status).length;
  $('#analytics-stats').innerHTML = [
    statCard(t('stats.total'), num(apps.length), '▤', t('stats.allTracked')),
    statCard(t('stats.failed'), num(count('Failed')), '↘', t('stats.failedFoot')),
    statCard(t('status.Selected'), num(count('Selected')), '✓', t('stats.recordedSelections')),
    statCard(t('stats.successRate'), successRate(apps), '◔', t('stats.successRateFoot')),
  ].join('');
  const order = ['Pending','Draft','Applied','Admit card','Exam completed','Interview','Selected','Failed','Withdrawn'];
  $('#outcome-bars').innerHTML = order.map(status => {
    const value = count(status); const width = apps.length ? value / apps.length * 100 : 0;
    const extra = status === 'Failed' ? 'failed' : status === 'Selected' ? 'selected' : status === 'Interview' ? 'interview' : '';
    return `<div class="bar-row ${extra}"><span>${escapeHTML(tv('status', status))}</span><div class="bar-track"><div class="bar-fill" style="width:${width}%"></div></div><strong>${escapeHTML(num(value))}</strong></div>`;
  }).join('');
  $('#sector-breakdown').innerHTML = ['Government','Private'].map((sector, i) => `<div class="sector-row"><span class="sector-dot" style="background:${i === 0 ? 'var(--accent-2)' : 'var(--purple-2)'}"></span>${escapeHTML(tv('sector', sector))}<strong>${escapeHTML(num(apps.filter(a => a.sector === sector).length))}</strong></div>`).join('');
  const history = [...apps].sort((a,b) => (b.appliedOn || '').localeCompare(a.appliedOn || '')).slice(0, 10);
  $('#application-history').innerHTML = history.length ? history.map(app => `<div class="history-item"><span class="history-mark"></span><div><strong>${escapeHTML(app.title)} — ${escapeHTML(tv('status', app.status))}</strong><small>${escapeHTML(app.company)} · ${escapeHTML(fmtDate(app.appliedOn))}</small></div></div>`).join('') : `<div class="soft-empty" style="grid-column:1/-1">${escapeHTML(t('analytics.historyEmpty'))}</div>`;
}

function exportStats() {
  const rows = [[t('csv.post'), t('csv.organisation'), t('csv.sector'), t('csv.appliedOn'), t('csv.status'), t('csv.deadline'), t('csv.notes')],
    ...vault.applications.map(a => [a.title, a.company, tv('sector', a.sector), a.appliedOn, tv('status', a.status), a.deadline || '', a.notes || ''])];
  const csv = rows.map(row => row.map(cell => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
  // The BOM makes Excel read Bengali text as UTF-8.
  downloadBlob(new Blob(['\ufeff' + csv], {type:'text/csv;charset=utf-8'}), 'careerledger-applications.csv');
}
