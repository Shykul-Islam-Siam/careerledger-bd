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
  $('#recent-gov-jobs').innerHTML = recentGov.length ? recentGov.map(jobRow).join('') : feedLoading() ? skeletonRowsSmall() : `<div class="soft-empty">${escapeHTML(t('overview.govEmpty'))}</div>`;
  $('#recent-private-jobs').innerHTML = recentPrivate.length ? recentPrivate.map(jobRow).join('') : feedLoading() ? skeletonRowsSmall() : `<div class="soft-empty">${escapeHTML(t('overview.privateEmpty'))}</div>`;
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
  renderFeeSummary(apps);
  const history = [...apps].sort((a,b) => (b.appliedOn || '').localeCompare(a.appliedOn || '')).slice(0, 10);
  $('#application-history').innerHTML = history.length ? history.map(app => `<div class="history-item"><span class="history-mark"></span><div><strong>${escapeHTML(app.title)} — ${escapeHTML(tv('status', app.status))}</strong><small>${escapeHTML(app.company)} · ${escapeHTML(fmtDate(app.appliedOn))}</small></div></div>`).join('') : `<div class="soft-empty" style="grid-column:1/-1">${escapeHTML(t('analytics.historyEmpty'))}</div>`;
}

// Application fees: paid, still to pay (open applications only) and by payment method.
function renderFeeSummary(apps) {
  const el = $('#fee-summary'); if (!el) return;
  const withFee = apps.filter(hasFee);
  const paid = withFee.filter(a => a.fee.paid), unpaid = withFee.filter(a => !a.fee.paid && !CLOSED_STATUSES.includes(a.status));
  const sum = list => list.reduce((total, a) => total + a.fee.amount, 0);
  if (!withFee.length) { el.innerHTML = `<div class="soft-empty">${escapeHTML(t('fee.empty'))}</div>`; return; }
  const methods = FEE_METHODS.map(m => [m, sum(paid.filter(a => a.fee.method === m))]).filter(([, v]) => v > 0);
  el.innerHTML = `<div class="fee-totals"><div><span>${escapeHTML(t('fee.totalPaid'))}</span><strong class="fee-amount">${escapeHTML(money(sum(paid)))}</strong><small>${escapeHTML(tn('fee.countApps', paid.length))}</small></div><div class="${unpaid.length ? 'due' : ''}"><span>${escapeHTML(t('fee.totalDue'))}</span><strong class="fee-amount">${escapeHTML(money(sum(unpaid)))}</strong><small>${escapeHTML(tn('fee.countApps', unpaid.length))}</small></div></div>`
    + (methods.length ? `<div class="fee-methods">${methods.map(([m, v]) => `<div class="sector-row"><span class="sector-dot" style="background:var(--accent-2)"></span>${escapeHTML(tv('feeMethod', m))}<strong>${escapeHTML(money(v))}</strong></div>`).join('')}</div>` : '');
}

// CSV of all applications. Headings, sectors and statuses follow `lang`; what the
// user typed is exported as typed, and dates stay ISO (YYYY-MM-DD) so they sort.
const CSV_COLUMNS = ['csv.post','csv.organisation','csv.sector','csv.appliedOn','csv.status','csv.deadline','csv.fee','csv.feePaid','csv.notes'];
function exportStats(lang = currentLang) {
  const rows = [CSV_COLUMNS.map(key => t(key, {}, lang)),
    ...vault.applications.map(a => [a.title, a.company, tv('sector', a.sector, lang), a.appliedOn, tv('status', a.status, lang), a.deadline || '', a.fee?.amount ?? '', hasFee(a) ? t(a.fee.paid ? 'csv.yes' : 'csv.no', {}, lang) : '', a.notes || ''])];
  const csv = rows.map(row => row.map(cell => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
  // The BOM makes Excel read Bengali text as UTF-8.
  downloadBlob(new Blob(['\ufeff' + csv], {type:'text/csv;charset=utf-8'}), `careerledger-applications-${lang}.csv`);
}
function exportModal() {
  const langs = [currentLang, ...Object.keys(LANGUAGES).filter(l => l !== currentLang)];
  modal(`<div class="modal-head"><div><h2>${escapeHTML(t('export.title'))}</h2><p>${escapeHTML(t('export.sub'))}</p></div><button class="modal-close" type="button" data-close-modal aria-label="${escapeHTML(t('common.close'))}">×</button></div>
    <div class="export-langs">${langs.map(lang => `<button class="export-lang" type="button" data-export-lang="${lang}" lang="${lang}"><strong>${escapeHTML(LANGUAGES[lang].label)}</strong><small>${escapeHTML(CSV_COLUMNS.slice(0, 3).map(key => t(key, {}, lang)).join(' · '))} …</small></button>`).join('')}</div>
    <p class="muted tiny export-note">${escapeHTML(tn('export.note', vault.applications.length))}</p>`);
  $$('[data-export-lang]').forEach(button => button.addEventListener('click', () => { exportStats(button.dataset.exportLang); closeModal(); }));
  $('[data-export-lang]')?.focus();
}
