'use strict';
// Application tracker: table, summary strip and the add/edit modal.

// Stored in English (the email function reads them); labels come from "status.<value>".
const APPLICATION_STATUSES = ['Pending','Applied','Admit card','Exam completed','Interview','Selected','Failed','Withdrawn','Draft'];
const SECTORS = ['Government','Private'];
// Document checklist and application fee, stored on each application as
// documents:{photo,signature,certificates,nid} and fee:{amount,method,paid,paidOn}.
// Method values stay in English; labels come from "feeMethod.<value>".
const DOC_ITEMS = ['photo','signature','certificates','nid'];
const FEE_METHODS = ['Teletalk','bKash','Nagad','Rocket','Bank','Card','Other'];
const money = (amount) => `৳${num(amount)}`;
const hasFee = (app) => typeof app.fee?.amount === 'number' && app.fee.amount > 0;
// Ready = every document ticked and the fee paid (or no fee).
function readiness(app) {
  const docs = DOC_ITEMS.filter(k => app.documents?.[k]).length;
  const feeDone = !!app.fee?.paid || app.fee?.amount === 0;
  return {done: docs + (feeDone ? 1 : 0), total: DOC_ITEMS.length + 1};
}
function readinessLine(app) {
  const parts = [];
  if (['Draft','Pending'].includes(app.status)) {
    const {done, total} = readiness(app);
    parts.push(`<span class="ready-meter ${done === total ? 'complete' : ''}" title="${escapeHTML(t('docs.readyTitle'))}"><span class="ready-bar"><i style="width:${Math.round(done / total * 100)}%"></i></span>${escapeHTML(t('docs.ready', {done:num(done), total:num(total)}))}</span>`);
  }
  if (hasFee(app)) parts.push(`<span class="fee-chip ${app.fee.paid ? 'paid' : 'unpaid'}">${escapeHTML(t(app.fee.paid ? 'fee.chipPaid' : 'fee.chipUnpaid', {amount: money(app.fee.amount)}))}</span>`);
  return parts.length ? `<span class="app-ready">${parts.join('')}</span>` : '';
}
// The usual next step for the one-tap "→ <status>" button. Outcomes (Selected,
// Failed, Withdrawn) and Interview have none: those go through the edit form.
// Private jobs rarely have an admit card, so Applied leads to Interview there.
function nextStatus(app) {
  if (app.status === 'Applied') return app.sector === 'Private' ? 'Interview' : 'Admit card';
  return {'Draft':'Applied', 'Pending':'Applied', 'Admit card':'Exam completed', 'Exam completed':'Interview'}[app.status] || null;
}
function advanceApplication(appId) {
  const app = vault.applications.find(a => a.id === appId); const next = app && nextStatus(app);
  if (!next) return;
  app.status = next; scheduleSave(); renderAll();
  pulse($(`[data-app-row="${CSS.escape(appId)}"] .status-pill`));
  showAppAlert(t('apps.advanced', {title: app.title, status: tv('status', next)}), 'info');
}

function statusPill(status) {
  const classes = {'Applied':'pill-applied','Pending':'pill-pending','Failed':'pill-failed','Selected':'pill-selected','Interview':'pill-interview','Draft':'pill-draft','Withdrawn':'pill-withdrawn','Admit card':'pill-exam','Exam completed':'pill-exam','Passed':'pill-selected','Completed':'pill-applied','Result pending':'pill-pending','Scheduled':'pill-draft'};
  return `<span class="status-pill ${classes[status] || 'pill-draft'}">${status === 'Pending' ? '<span class="pending-glow" aria-hidden="true"></span>' : ''}${escapeHTML(tv('status', status))}</span>`;
}
function renderStatusFilter() {
  const select = $('#application-filter'); const value = select.value || 'all';
  select.innerHTML = `<option value="all">${escapeHTML(t('apps.filterAll'))}</option>` + APPLICATION_STATUSES.map(s => `<option value="${escapeHTML(s)}">${escapeHTML(tv('status', s))}</option>`).join('');
  select.value = value;
}
function renderApplications() {
  const query = clean($('#application-search').value).toLowerCase();
  const status = $('#application-filter').value;
  let apps = [...vault.applications];
  if (query) apps = apps.filter(a => `${a.title} ${a.company}`.toLowerCase().includes(query));
  if (status !== 'all') apps = apps.filter(a => a.status === status);
  apps.sort((a,b) => (b.appliedOn || '').localeCompare(a.appliedOn || ''));
  const all = vault.applications;
  const count = s => num(all.filter(a => a.status === s).length);
  $('#application-summary').innerHTML = [
    [t('apps.sumTotal'), num(all.length)], [tv('status','Pending'), count('Pending')], [tv('status','Applied'), count('Applied')],
    [tv('status','Selected'), count('Selected')], [tv('status','Failed'), count('Failed')], [t('stats.successRate'), successRate(all)],
  ].map(([label, value]) => `<div class="strip-item"><strong>${escapeHTML(value)}</strong><small>${escapeHTML(label)}</small></div>`).join('');
  $('#applications-table').innerHTML = apps.map(app => {
    const circularUrl = app.sourceUrl || findJob(app.jobId)?.sourceUrl;
    const title = circularUrl ? `<a class="application-circular-link" href="${escapeHTML(circularUrl)}" target="_blank" rel="noopener"><strong>${escapeHTML(app.title)}</strong></a>` : `<strong>${escapeHTML(app.title)}</strong>`;
    const next = nextStatus(app);
    const advance = next ? `<button class="table-action next-status" data-advance-app="${escapeHTML(app.id)}" title="${escapeHTML(t('apps.advanceTitle', {status: tv('status', next)}))}">→ ${escapeHTML(tv('status', next))}</button>` : '';
    return `<tr data-app-row="${escapeHTML(app.id)}"><td>${title}<small>${escapeHTML(app.company)}</small>${readinessLine(app)}</td><td>${escapeHTML(tv('sector', app.sector))}</td><td>${statusPill(app.status)}</td><td>${escapeHTML(fmtDate(app.deadline))}</td><td class="row-actions">${advance}<button class="table-action" data-edit-app="${escapeHTML(app.id)}">${escapeHTML(t('common.edit'))}</button></td></tr>`;
  }).join('');
  $('#applications-empty').classList.toggle('hidden', apps.length > 0);
  $('.table-wrap').classList.toggle('hidden', apps.length === 0);
}

function applicationModal(job = null, existing = null) {
  const app = existing || {};
  const title = app.title || job?.title || '';
  const company = app.company || job?.company || '';
  const sector = app.sector || job?.sector || 'Government';
  const jobId = app.jobId || job?.id || '';
  const current = app.status || 'Pending';
  modal(`<div class="modal-head"><div><h2>${escapeHTML(t(existing ? 'apps.modalEdit' : 'apps.modalAdd'))}</h2><p>${escapeHTML(t('apps.modalSub'))}</p></div><button class="modal-close" type="button" data-close-modal aria-label="${escapeHTML(t('common.close'))}">×</button></div>
    <form id="application-form" class="modal-form">
      <input type="hidden" name="id" value="${escapeHTML(app.id || '')}"><input type="hidden" name="jobId" value="${escapeHTML(jobId)}">
      <label class="full">${escapeHTML(t('apps.fieldTitle'))}<input name="title" value="${escapeHTML(title)}" required></label>
      <label>${escapeHTML(t('field.organisation'))}<input name="company" value="${escapeHTML(company)}" required></label>
      <label>${escapeHTML(t('apps.colSector'))}<select name="sector">${SECTORS.map(s => `<option value="${s}" ${sector === s ? 'selected' : ''}>${escapeHTML(tv('sector', s))}</option>`).join('')}</select></label>
      <label>${escapeHTML(t('apps.fieldApplied'))}<input type="date" name="appliedOn" value="${escapeHTML(app.appliedOn || todayISO())}"></label>
      <label>${escapeHTML(t('field.deadline'))}<input type="date" name="deadline" value="${escapeHTML(app.deadline || job?.deadline || '')}"></label>
      <label>${escapeHTML(t('apps.colStatus'))}<select name="status">${APPLICATION_STATUSES.map(s => `<option value="${escapeHTML(s)}" ${current === s ? 'selected' : ''}>${escapeHTML(tv('status', s))}</option>`).join('')}</select></label>
      <label>${escapeHTML(t('apps.fieldUrl'))}<input type="url" name="sourceUrl" value="${escapeHTML(app.sourceUrl || job?.sourceUrl || '')}" placeholder="https://..."></label>
      <fieldset class="form-section"><legend>${escapeHTML(t('docs.title'))}</legend><div class="check-grid">${DOC_ITEMS.map(k => `<label class="check-item"><input type="checkbox" name="doc-${k}" ${app.documents?.[k] ? 'checked' : ''}><span>${escapeHTML(t(`docs.${k}`))}</span></label>`).join('')}</div></fieldset>
      <fieldset class="form-section"><legend>${escapeHTML(t('fee.title'))}</legend><div class="fee-grid">
        <label>${escapeHTML(t('fee.amount'))}<input type="number" name="feeAmount" min="0" step="1" inputmode="numeric" value="${escapeHTML(app.fee?.amount ?? '')}" placeholder="${escapeHTML(t('fee.amountPh'))}"></label>
        <label>${escapeHTML(t('fee.method'))}<select name="feeMethod"><option value="">${escapeHTML(t('common.notSet'))}</option>${FEE_METHODS.map(m => `<option value="${m}" ${app.fee?.method === m ? 'selected' : ''}>${escapeHTML(tv('feeMethod', m))}</option>`).join('')}</select></label>
        <label>${escapeHTML(t('fee.paidOn'))}<input type="date" name="feePaidOn" value="${escapeHTML(app.fee?.paidOn || '')}"></label>
        <label class="check-item fee-paid"><input type="checkbox" name="feePaid" ${app.fee?.paid ? 'checked' : ''}><span>${escapeHTML(t('fee.paid'))}</span></label>
      </div><p class="form-hint">${escapeHTML(t('fee.hint'))}</p></fieldset>
      <label class="full">${escapeHTML(t('field.notes'))}<textarea name="notes" placeholder="${escapeHTML(t('apps.fieldNotesPh'))}">${escapeHTML(app.notes || '')}</textarea></label>
      <div class="modal-submit"><button class="btn btn-primary btn-full" type="submit">${escapeHTML(t(existing ? 'common.saveChanges' : 'apps.save'))}</button></div>
    </form>`);
  $('#application-form').addEventListener('submit', async e => {
    e.preventDefault(); const fd = new FormData(e.currentTarget);
    const item = {id:clean(fd.get('id')) || id(), jobId:clean(fd.get('jobId')) || null, title:clean(fd.get('title')), company:clean(fd.get('company')), sector:clean(fd.get('sector')), appliedOn:clean(fd.get('appliedOn')) || todayISO(), deadline:clean(fd.get('deadline')) || null, status:clean(fd.get('status')), sourceUrl:clean(fd.get('sourceUrl')), notes:clean(fd.get('notes'))};
    item.documents = Object.fromEntries(DOC_ITEMS.map(k => [k, fd.get(`doc-${k}`) === 'on']));
    const amountText = clean(fd.get('feeAmount')); const amount = amountText === '' ? null : Math.max(0, Math.round(Number(amountText)));
    const paid = fd.get('feePaid') === 'on';
    item.fee = {amount: Number.isFinite(amount) ? amount : null, method:clean(fd.get('feeMethod')), paid, paidOn: clean(fd.get('feePaidOn')) || (paid ? todayISO() : null)};
    const index = vault.applications.findIndex(a => a.id === item.id);
    if (index >= 0) vault.applications[index] = item; else vault.applications.push(item);
    await forceSave(); closeModal(); renderAll(); checkReminders().catch(console.error);
    showAppAlert(t(existing ? 'apps.updated' : 'apps.added'), 'info');
  });
}
