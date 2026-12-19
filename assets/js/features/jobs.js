'use strict';
// Public circular feed (data/jobs.json) plus the user's own private jobs.

const FEED_PAGE_SIZE = 30;
const feedLimit = {government:FEED_PAGE_SIZE, private:FEED_PAGE_SIZE};
// Stored in English; labels come from "category.<value>".
const PRIVATE_CATEGORIES = ['Company','Bank','NGO','Pharmaceutical','IT & Software','Education','Healthcare','Internship','Telecom','Manufacturing','Other'];
let publicJobs = [];
let feedState = {status:'loading', updated:null};

async function loadPublicJobs() {
  try {
    const response = await fetch(`data/jobs.json?v=${Date.now()}`, {cache:'no-store'});
    if (!response.ok) throw new Error(`Feed returned ${response.status}`);
    const payload = await response.json();
    publicJobs = Array.isArray(payload.jobs) ? payload.jobs : [];
    const updated = payload.lastUpdated ? new Date(payload.lastUpdated) : null;
    feedState = {status:'ok', updated: updated && !Number.isNaN(updated.getTime()) ? updated : null};
  } catch (error) {
    console.warn('Could not load circular feed:', error);
    publicJobs = [];
    feedState = {status:'error', updated:null};
  }
  renderFeedStatus();
}
function renderFeedStatus() {
  const el = $('#feed-updated'); if (!el) return;
  if (feedState.status === 'loading') el.textContent = t('feed.loading');
  else if (feedState.status === 'error') el.textContent = t('feed.unavailable');
  else el.textContent = feedState.updated ? t('feed.updated', {date: feedState.updated.toLocaleDateString(locale(), {day:'numeric', month:'short'})}) : t('feed.available');
}

function allJobs() { return [...publicJobs, ...(vault?.privateJobs || [])]; }
function findJob(jobId) { return allJobs().find(job => job.id === jobId); }
function isGovernment(job) { return (job.sector || 'Government') === 'Government'; }
function deadlineLabel(deadline) {
  const days = daysUntil(deadline);
  if (days === null) return t('deadline.notListed');
  if (days < 0) return t('deadline.passed');
  if (days === 0) return t('deadline.today');
  return tn('deadline.left', days);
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
  const category = tv('category', job.category || (job.sector === 'Government' ? 'Government' : 'Other'));
  const company = job.company || t(job.sector === 'Government' ? 'jobs.govOrg' : 'jobs.privateEmployer');
  const saved = isSaved(job.id);
  return `<article class="job-card">
    <div class="job-card-top"><span class="job-category ${job.sector === 'Private' ? 'private' : ''}">${escapeHTML(category)}</span><button class="saved-star ${saved ? 'saved' : ''}" data-save-job="${escapeHTML(job.id)}" title="${escapeHTML(t(saved ? 'jobs.unsave' : 'jobs.save'))}" aria-label="${escapeHTML(t(saved ? 'jobs.unsave' : 'jobs.save'))}" aria-pressed="${saved}">${saved ? '★' : '☆'}</button></div>
    <h3>${escapeHTML(job.title)}</h3><div class="job-company">${escapeHTML(company)}</div>
    <div class="job-meta"><span>◷ ${escapeHTML(fmtDate(job.publishedAt))}</span><span>▤ ${escapeHTML(positionsLabel(job.positions))}</span>${job.eventNote ? `<span>▣ ${escapeHTML(job.eventNote)}</span>` : ''}</div>
    <div class="job-card-bottom"><div><small>${escapeHTML(t('jobs.deadline'))}</small><div class="badge-status ${deadlineClass(job.deadline)}">${escapeHTML(deadlineLabel(job.deadline))}</div></div><div class="job-card-actions">${hasApplication(job.id) ? `<button data-view-app="${escapeHTML(job.id)}">${escapeHTML(t('jobs.viewTracker'))}</button>` : `<button data-apply-job="${escapeHTML(job.id)}">${escapeHTML(t('jobs.track'))}</button>`}<a href="${escapeHTML(job.sourceUrl || '#')}" target="_blank" rel="noopener">${escapeHTML(t('jobs.source'))}</a></div></div>
  </article>`;
}
function governmentJobRow(job) {
  const published = job.publishedAt ? fmtDate(job.publishedAt) : t('jobs.dateNotListed');
  const tracked = hasApplication(job.id);
  return `<article class="gov-circular-row">
    <div class="gov-circular-title"><a href="${escapeHTML(job.sourceUrl || '#')}" target="_blank" rel="noopener">${escapeHTML(job.title)}</a><small>${escapeHTML(positionsLabel(job.positions))}${job.company ? ` · ${escapeHTML(job.company)}` : ''}</small></div>
    <div class="gov-circular-date"><span>${escapeHTML(t('jobs.published'))}</span><strong>${escapeHTML(published)}</strong>${job.publishedAt && Math.abs(daysUntil(job.publishedAt)) <= 3 ? `<em>${escapeHTML(t('jobs.recent'))}</em>` : ''}</div>
    <div class="gov-circular-date gov-circular-deadline"><span>${escapeHTML(t('jobs.ends'))}</span><strong>${escapeHTML(job.deadline ? fmtDate(job.deadline) : t('jobs.notListed'))}</strong><small>${escapeHTML(deadlineLabel(job.deadline))}</small></div>
    <button class="gov-track-button ${tracked ? 'is-tracked' : ''}" ${tracked ? `data-view-app="${escapeHTML(job.id)}"` : `data-apply-job="${escapeHTML(job.id)}"`}>${escapeHTML(t(tracked ? 'jobs.tracked' : 'jobs.trackShort'))}</button>
  </article>`;
}
function resetJobFeed(kind) { feedLimit[kind] = FEED_PAGE_SIZE; renderJobFeed(kind); }
function renderJobFeed(kind) {
  if (!vault) return;
  const isGov = kind === 'government';
  const search = clean($(`#${isGov ? 'gov-search' : 'private-search'}`).value).toLowerCase();
  const sort = $(`#${isGov ? 'gov-sort' : 'private-sort'}`).value;
  const status = isGov ? $('#gov-status').value : $('#private-category').value;
  let jobs = allJobs().filter(job => isGovernment(job) === isGov);
  if (search) jobs = jobs.filter(job => `${job.title} ${job.company} ${job.category} ${tv('category', job.category)}`.toLowerCase().includes(search));
  if (isGov && status === 'open') jobs = jobs.filter(job => daysUntil(job.deadline) === null || daysUntil(job.deadline) >= 0);
  if (isGov && status === 'saved') jobs = jobs.filter(job => isSaved(job.id));
  if (!isGov && status !== 'all') jobs = jobs.filter(job => (job.category || 'Other') === status);
  jobs = sortedJobs(jobs, sort);
  const container = $(`#${isGov ? 'gov-jobs-grid' : 'private-jobs-grid'}`);
  container.classList.toggle('gov-circular-list', isGov);
  const shown = jobs.slice(0, feedLimit[kind]);
  const remaining = jobs.length - shown.length;
  const more = remaining > 0 ? `<div class="feed-more"><button class="btn btn-outline" data-show-more="${kind}">${escapeHTML(t('jobs.showMore', {n:num(Math.min(remaining, FEED_PAGE_SIZE))}))} <span class="muted">${escapeHTML(t('jobs.left', {n:num(remaining)}))}</span></button></div>` : '';
  container.innerHTML = jobs.length
    ? (isGov ? shown.map(governmentJobRow).join('') : shown.map(jobCard).join('')) + more
    : `<div class="panel empty-state" style="grid-column:1/-1"><div class="empty-icon">⌕</div><h3>${escapeHTML(t('jobs.noneTitle'))}</h3><p>${escapeHTML(t('jobs.noneText'))}</p></div>`;
}
function renderCategoryFilter() {
  const select = $('#private-category'); const value = select.value || 'all';
  select.innerHTML = `<option value="all">${escapeHTML(t('private.filterAll'))}</option>` + PRIVATE_CATEGORIES.map(c => `<option value="${escapeHTML(c)}">${escapeHTML(tv('category', c))}</option>`).join('');
  select.value = value;
}

function toggleSaved(jobId) {
  if (isSaved(jobId)) vault.savedJobs = vault.savedJobs.filter(x => x !== jobId); else vault.savedJobs.push(jobId);
  scheduleSave(); renderJobFeed('government'); renderJobFeed('private'); checkReminders().catch(console.error);
}
function handleJobAction(button) {
  const job = findJob(button.dataset.applyJob);
  if (job) applicationModal(job);
}

function privateJobModal() {
  modal(`<div class="modal-head"><div><h2>${escapeHTML(t('private.modalTitle'))}</h2><p>${escapeHTML(t('private.modalSub'))}</p></div><button class="modal-close" type="button" data-close-modal aria-label="${escapeHTML(t('common.close'))}">×</button></div>
    <form id="private-job-form" class="modal-form">
      <label class="full">${escapeHTML(t('private.fieldTitle'))}<input name="title" required></label>
      <label>${escapeHTML(t('private.fieldCompany'))}<input name="company" required></label>
      <label>${escapeHTML(t('private.fieldCategory'))}<select name="category">${PRIVATE_CATEGORIES.map(c => `<option value="${escapeHTML(c)}">${escapeHTML(tv('category', c))}</option>`).join('')}</select></label>
      <label>${escapeHTML(t('private.fieldPublished'))}<input type="date" name="publishedAt" value="${todayISO()}"></label>
      <label>${escapeHTML(t('field.deadline'))}<input type="date" name="deadline"></label>
      <label class="full">${escapeHTML(t('private.fieldUrl'))}<input name="sourceUrl" type="url" placeholder="https://..."></label>
      <label class="full">${escapeHTML(t('private.fieldNote'))}<textarea name="description" placeholder="${escapeHTML(t('private.fieldNotePh'))}"></textarea></label>
      <div class="modal-submit"><button class="btn btn-primary btn-full" type="submit">${escapeHTML(t('private.save'))}</button></div>
    </form>`);
  $('#private-job-form').addEventListener('submit', async e => {
    e.preventDefault(); const fd = new FormData(e.currentTarget);
    const job = {id:`local-${id()}`, sector:'Private', title:clean(fd.get('title')), company:clean(fd.get('company')), category:clean(fd.get('category')), publishedAt:clean(fd.get('publishedAt')) || todayISO(), deadline:clean(fd.get('deadline')) || null, sourceUrl:clean(fd.get('sourceUrl')), description:clean(fd.get('description')), positions:'Not specified', personal:true};
    vault.privateJobs.push(job);
    await forceSave(); closeModal(); renderAll(); showAppAlert(t('private.saved'));
  });
}
