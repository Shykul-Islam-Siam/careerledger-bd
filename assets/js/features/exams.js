'use strict';
// Exams and seat plans.

// Stored in English (the email function reads them); labels come from "status.<value>".
const EXAM_STATUSES = ['Scheduled','Admit card','Completed','Result pending','Passed','Failed'];

// Countdown on the next-exam banner: days and hours, or hours and minutes on the day.
// Without a time only whole days are shown. Updated every 30 seconds by main.js.
let countdownExam = null;
function countdownPart(key, n) {
  const text = escapeHTML(t(`${key}.${n === 1 ? 'one' : 'other'}`, {n:'\u0000'}));
  return `<span class="cd-part">${text.replace('\u0000', `<strong class="cd-num">${escapeHTML(num(n))}</strong>`)}</span>`;
}
function countdownHTML(exam) {
  if (!exam?.date) return '';
  const days = daysUntil(exam.date);
  if (!exam.time) return days > 0 ? `${escapeHTML(t('exams.cdIn'))} ${countdownPart('exams.cdDays', days)}` : escapeHTML(t('exams.cdToday'));
  const minutes = Math.floor((new Date(`${exam.date}T${exam.time}`) - Date.now()) / 60000);
  if (Number.isNaN(minutes)) return '';
  if (minutes <= 0) return escapeHTML(t('exams.cdStarted'));
  const d = Math.floor(minutes / 1440), h = Math.floor(minutes % 1440 / 60), m = minutes % 60;
  const parts = d ? [['exams.cdDays', d], ['exams.cdHours', h]] : h ? [['exams.cdHours', h], ['exams.cdMinutes', m]] : [['exams.cdMinutes', m]];
  return `${escapeHTML(t('exams.cdIn'))} ${parts.filter(([, n], i) => n || i === 0).map(([key, n]) => countdownPart(key, n)).join(' ')}`;
}
function updateCountdown() {
  const el = $('#exam-countdown'); if (!el || !countdownExam) return;
  el.innerHTML = countdownHTML(countdownExam);
}

function renderExams() {
  const exams = [...vault.exams].sort((a,b) => (a.date || '').localeCompare(b.date || ''));
  const next = exams.find(exam => exam.date && daysUntil(exam.date) >= 0);
  countdownExam = next || null;
  $('#next-exam-highlight').innerHTML = next
    ? `<div><div class="eyebrow">${escapeHTML(t('exams.nextEyebrow'))}</div><h2>${escapeHTML(next.title)}</h2><p>${escapeHTML(next.centre || t('exams.centreNotSet'))} · ${escapeHTML(t('exams.rollInline', {roll: next.roll || t('common.notSet')}))}</p><div class="exam-countdown" id="exam-countdown">${countdownHTML(next)}</div></div><div class="exam-date-large">${escapeHTML(fmtDate(next.date, {day:'numeric', month:'short'}))}<small>${escapeHTML(next.time || t('exams.timeNotSet'))}</small></div>`
    : `<div><div class="eyebrow">${escapeHTML(t('exams.noneEyebrow'))}</div><h2>${escapeHTML(t('exams.noneTitle'))}</h2><p>${escapeHTML(t('exams.noneText'))}</p></div><button class="btn btn-outline" id="highlight-add-exam">＋ ${escapeHTML(t('exams.add'))}</button>`;
  $('#exams-list').innerHTML = exams.length ? exams.map(exam => `<article class="exam-card"><div class="exam-card-head"><div><h3>${escapeHTML(exam.title)}</h3><p>${escapeHTML(exam.organisation || t('exams.orgNotSet'))}</p></div>${statusPill(exam.status || 'Scheduled')}</div><div class="exam-details"><div><span>${escapeHTML(t('exams.dateTime'))}</span><strong>${escapeHTML(fmtDate(exam.date))} · ${escapeHTML(exam.time || t('exams.tbc'))}</strong></div><div><span>${escapeHTML(t('exams.roll'))}</span><strong>${escapeHTML(exam.roll || t('common.notSet'))}</strong></div><div><span>${escapeHTML(t('exams.centre'))}</span><strong>${escapeHTML(exam.centre || t('common.notSet'))}</strong></div><div><span>${escapeHTML(t('exams.roomSeat'))}</span><strong>${escapeHTML(exam.room || '—')} / ${escapeHTML(exam.seat || '—')}</strong></div></div><div class="exam-card-foot">${exam.admitUrl ? `<a href="${escapeHTML(exam.admitUrl)}" target="_blank" rel="noopener">${escapeHTML(t('exams.openAdmit'))}</a>` : `<span class="muted tiny">${escapeHTML(t('exams.noAdmit'))}</span>`}<button data-edit-exam="${escapeHTML(exam.id)}">${escapeHTML(t('exams.editDetails'))}</button></div></article>`).join('')
    : `<div class="panel empty-state" style="grid-column:1/-1"><div class="empty-icon">▦</div><h3>${escapeHTML(t('exams.emptyTitle'))}</h3><p>${escapeHTML(t('exams.emptyText'))}</p><button class="btn btn-primary" id="empty-add-exam">${escapeHTML(t('exams.emptyBtn'))}</button></div>`;
}

function examModal(existing = null) {
  const exam = existing || {};
  const current = exam.status || 'Scheduled';
  modal(`<div class="modal-head"><div><h2>${escapeHTML(t(existing ? 'exams.modalEdit' : 'exams.modalAdd'))}</h2><p>${escapeHTML(t('exams.modalSub'))}</p></div><button class="modal-close" type="button" data-close-modal aria-label="${escapeHTML(t('common.close'))}">×</button></div>
  <form id="exam-form" class="modal-form"><input type="hidden" name="id" value="${escapeHTML(exam.id || '')}">
    <label class="full">${escapeHTML(t('exams.fieldTitle'))}<input name="title" value="${escapeHTML(exam.title || '')}" required placeholder="${escapeHTML(t('exams.fieldTitlePh'))}"></label>
    <label class="full">${escapeHTML(t('field.organisation'))}<input name="organisation" value="${escapeHTML(exam.organisation || '')}" required></label>
    <label>${escapeHTML(t('exams.fieldDate'))}<input type="date" name="date" value="${escapeHTML(exam.date || '')}" required></label>
    <label>${escapeHTML(t('exams.fieldTime'))}<input type="time" name="time" value="${escapeHTML(exam.time || '')}"></label>
    <label class="full">${escapeHTML(t('exams.centre'))}<input name="centre" value="${escapeHTML(exam.centre || '')}"></label>
    <label>${escapeHTML(t('exams.fieldRoom'))}<input name="room" value="${escapeHTML(exam.room || '')}"></label>
    <label>${escapeHTML(t('exams.fieldSeat'))}<input name="seat" value="${escapeHTML(exam.seat || '')}"></label>
    <label>${escapeHTML(t('exams.roll'))}<input name="roll" value="${escapeHTML(exam.roll || '')}"></label>
    <label>${escapeHTML(t('apps.colStatus'))}<select name="status">${EXAM_STATUSES.map(s => `<option value="${escapeHTML(s)}" ${current === s ? 'selected' : ''}>${escapeHTML(tv('status', s))}</option>`).join('')}</select></label>
    <label class="full">${escapeHTML(t('exams.fieldAdmit'))}<input type="url" name="admitUrl" value="${escapeHTML(exam.admitUrl || '')}" placeholder="https://..."></label>
    <label class="full">${escapeHTML(t('field.notes'))}<textarea name="notes">${escapeHTML(exam.notes || '')}</textarea></label>
    <div class="modal-submit"><button class="btn btn-primary btn-full" type="submit">${escapeHTML(t('exams.save'))}</button></div>
  </form>`);
  $('#exam-form').addEventListener('submit', async e => {
    e.preventDefault(); const fd = new FormData(e.currentTarget);
    const item = {id:clean(fd.get('id')) || id(), title:clean(fd.get('title')), organisation:clean(fd.get('organisation')), date:clean(fd.get('date')), time:clean(fd.get('time')), centre:clean(fd.get('centre')), room:clean(fd.get('room')), seat:clean(fd.get('seat')), roll:clean(fd.get('roll')), status:clean(fd.get('status')), admitUrl:clean(fd.get('admitUrl')), notes:clean(fd.get('notes'))};
    const index = vault.exams.findIndex(x => x.id === item.id);
    if (index >= 0) vault.exams[index] = item; else vault.exams.push(item);
    await forceSave(); closeModal(); renderAll(); showAppAlert(t('exams.saved'), 'info');
  });
}
