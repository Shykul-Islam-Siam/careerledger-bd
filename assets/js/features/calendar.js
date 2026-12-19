'use strict';
// Calendar page (one month of deadlines and exams) and the .ics calendar export.
// Reads the vault and the feed only; it stores nothing.

const CLOSED_STATUSES = ['Selected','Failed','Withdrawn'];
let calMonth = (() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); })();

const isoDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// Everything with a date: exams, open application deadlines, and deadlines of
// saved circulars that are not tracked yet. Sorted by date, then time.
function calendarEvents() {
  const events = [];
  for (const exam of vault.exams) if (exam.date) events.push({kind:'exam', id:exam.id, date:exam.date, time:exam.time || '', title:exam.title, sub:[exam.centre, exam.roll && t('exams.rollInline', {roll:exam.roll})].filter(Boolean).join(' · ')});
  for (const app of vault.applications) if (app.deadline && !CLOSED_STATUSES.includes(app.status)) events.push({kind:'deadline', id:app.id, date:app.deadline, time:'', title:app.title, sub:[app.company, tv('status', app.status)].filter(Boolean).join(' · ')});
  for (const jobId of vault.savedJobs) {
    const job = findJob(jobId);
    if (job?.deadline && !hasApplication(job.id)) events.push({kind:'saved', id:job.id, date:job.deadline, time:'', title:job.title, sub:job.company || ''});
  }
  return events.sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
}

function calendarChip(event, compact = false) {
  const label = `${event.time ? `${event.time} ` : ''}${event.title}`;
  return `<button class="cal-event cal-${event.kind}" data-cal-event="${event.kind}:${escapeHTML(event.id)}" title="${escapeHTML(`${t(`calendar.kind.${event.kind}`)}: ${label}`)}">${compact ? '' : escapeHTML(label)}</button>`;
}

function renderCalendar() {
  if (!vault || !$('#cal-grid')) return;
  const year = calMonth.getFullYear(), month = calMonth.getMonth();
  $('#cal-title').textContent = calMonth.toLocaleDateString(locale(), {month:'long', year:'numeric'});
  // Weeks start on Sunday, the first working day in Bangladesh; Friday and Saturday are shaded.
  $('#cal-weekdays').innerHTML = Array.from({length:7}, (_, i) => `<div>${escapeHTML(new Date(2024, 0, 7 + i).toLocaleDateString(locale(), {weekday:'short'}))}</div>`).join('');
  const events = calendarEvents();
  const byDate = new Map();
  for (const event of events) { if (!byDate.has(event.date)) byDate.set(event.date, []); byDate.get(event.date).push(event); }
  const start = new Date(year, month, 1 - new Date(year, month, 1).getDay());
  const weeks = Math.ceil((new Date(year, month, 1).getDay() + new Date(year, month + 1, 0).getDate()) / 7);
  const today = todayISO();
  let cells = '';
  for (let i = 0; i < weeks * 7; i++) {
    const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const iso = isoDate(day), list = byDate.get(iso) || [];
    const classes = ['cal-day', day.getMonth() !== month && 'other-month', iso === today && 'today', [5, 6].includes(day.getDay()) && 'weekend', list.length && 'has-events'].filter(Boolean).join(' ');
    const shown = list.slice(0, 3), extra = list.length - shown.length;
    cells += `<div class="${classes}"><span class="cal-date">${escapeHTML(num(day.getDate()))}</span><div class="cal-events">${shown.map(e => calendarChip(e)).join('')}${extra > 0 ? `<span class="cal-more">${escapeHTML(t('calendar.more', {n:num(extra)}))}</span>` : ''}</div><div class="cal-dots">${list.slice(0, 4).map(e => `<i class="cal-dot cal-${e.kind}"></i>`).join('')}</div></div>`;
  }
  $('#cal-grid').innerHTML = cells;
  // The month's list: the main view on phones, where the grid only shows dots.
  const prefix = `${year}-${String(month + 1).padStart(2, '0')}-`;
  const inMonth = events.filter(e => e.date.startsWith(prefix));
  $('#cal-agenda').innerHTML = inMonth.length ? inMonth.map(e => `<button class="agenda-item cal-${e.kind}" data-cal-event="${e.kind}:${escapeHTML(e.id)}"><span class="agenda-date"><strong>${escapeHTML(fmtDate(e.date, {day:'numeric'}))}</strong><small>${escapeHTML(fmtDate(e.date, {weekday:'short'}))}</small></span><span class="agenda-main"><span class="agenda-kind">${escapeHTML(t(`calendar.kind.${e.kind}`))}${e.time ? ` · ${escapeHTML(e.time)}` : ''}</span><strong>${escapeHTML(e.title)}</strong>${e.sub ? `<small>${escapeHTML(e.sub)}</small>` : ''}</span><span class="agenda-when">${escapeHTML(e.kind === 'exam' ? (daysUntil(e.date) < 0 ? t('deadline.passed') : daysUntil(e.date) === 0 ? t('exams.cdToday') : tn('deadline.left', daysUntil(e.date))) : deadlineLabel(e.date))}</span></button>`).join('')
    : `<div class="soft-empty with-art">${emptyArt('calendar', 'small')}${escapeHTML(t('calendar.empty'))}</div>`;
}
function shiftMonth(delta) { calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() + delta, 1); renderCalendar(); popIn($('#cal-grid'), {from:`translateX(${delta * 14}px)`, duration:220}); }
function calendarToday() { const d = new Date(); calMonth = new Date(d.getFullYear(), d.getMonth(), 1); renderCalendar(); }
function openCalendarEvent(value) {
  const [kind, ...rest] = value.split(':'); const itemId = rest.join(':');
  if (kind === 'exam') { const exam = vault.exams.find(x => x.id === itemId); if (exam) examModal(exam); }
  else if (kind === 'deadline') { const app = vault.applications.find(a => a.id === itemId); if (app) applicationModal(null, app); }
  else if (kind === 'saved') { const job = findJob(itemId); if (job) applicationModal(job); }
}

// --- .ics export (RFC 5545) ------------------------------------------------
// Upcoming exams (timed, Asia/Dhaka, two hours long) and open deadlines (all day).
// UIDs are stable, so importing the file again updates events instead of doubling them.
function icsText(value) { return String(value ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n'); }
// Lines longer than 75 bytes are folded; never split inside a UTF-8 character (Bengali titles).
function icsFold(line) {
  const encoder = new TextEncoder(); const parts = []; let current = '', bytes = 0;
  for (const ch of line) {
    const size = encoder.encode(ch).length;
    if (bytes + size > (parts.length ? 74 : 75)) { parts.push(current); current = ''; bytes = 0; }
    current += ch; bytes += size;
  }
  parts.push(current);
  return parts.join('\r\n ');
}
const icsDate = (iso) => iso.replace(/-/g, '');
const icsNextDay = (iso) => { const d = new Date(`${iso}T00:00:00`); d.setDate(d.getDate() + 1); return icsDate(isoDate(d)); };
function icsLocalTime(iso, time, addHours = 0) {
  const [h, m] = time.split(':').map(Number);
  const d = new Date(`${iso}T00:00:00`); d.setHours(h + addHours, m || 0, 0, 0);
  return `${icsDate(isoDate(d))}T${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}00`;
}
function buildICS() {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const today = todayISO();
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//CareerLedger BD//Calendar//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${icsText(t('calendar.icsName'))}`,
    'BEGIN:VTIMEZONE', 'TZID:Asia/Dhaka', 'BEGIN:STANDARD', 'DTSTART:19700101T000000', 'TZOFFSETFROM:+0600', 'TZOFFSETTO:+0600', 'TZNAME:+06', 'END:STANDARD', 'END:VTIMEZONE'];
  let count = 0;
  for (const event of calendarEvents()) {
    if (event.date < today) continue;
    const item = event.kind === 'exam' ? vault.exams.find(x => x.id === event.id) : event.kind === 'deadline' ? vault.applications.find(a => a.id === event.id) : findJob(event.id);
    if (!item) continue;
    const details = event.kind === 'exam'
      ? [item.organisation, item.centre && `${t('exams.centre')}: ${item.centre}`, (item.room || item.seat) && `${t('exams.roomSeat')}: ${item.room || '—'} / ${item.seat || '—'}`, item.roll && `${t('exams.roll')}: ${item.roll}`, item.admitUrl && `${t('exams.openAdmit')}: ${item.admitUrl}`]
      : [item.company, event.kind === 'deadline' && `${t('apps.colStatus')}: ${tv('status', item.status)}`, item.sourceUrl];
    const url = event.kind === 'exam' ? item.admitUrl : item.sourceUrl;
    lines.push('BEGIN:VEVENT', `UID:${event.kind}-${String(event.id).replace(/[^\w.-]/g, '_')}@careerledger-bd`, `DTSTAMP:${stamp}`,
      `SUMMARY:${icsText(`${t(`calendar.icsPrefix.${event.kind}`)}: ${event.title}`)}`);
    if (event.kind === 'exam' && /^\d{1,2}:\d{2}/.test(event.time)) lines.push(`DTSTART;TZID=Asia/Dhaka:${icsLocalTime(event.date, event.time)}`, `DTEND;TZID=Asia/Dhaka:${icsLocalTime(event.date, event.time, 2)}`);
    else lines.push(`DTSTART;VALUE=DATE:${icsDate(event.date)}`, `DTEND;VALUE=DATE:${icsNextDay(event.date)}`, 'TRANSP:TRANSPARENT');
    if (event.kind === 'exam' && item.centre) lines.push(`LOCATION:${icsText(item.centre)}`);
    const description = details.filter(Boolean).join('\n');
    if (description) lines.push(`DESCRIPTION:${icsText(description)}`);
    if (url && /^https?:\/\//.test(url)) lines.push(`URL:${url.replace(/[\r\n]/g, '')}`);
    // A reminder the day before (two days before a deadline, so there is time to finish the form).
    lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(event.title)}`, `TRIGGER:${event.kind === 'exam' ? '-P1D' : '-P2D'}`, 'END:VALARM', 'END:VEVENT');
    count++;
  }
  lines.push('END:VCALENDAR');
  return {text: lines.map(icsFold).join('\r\n') + '\r\n', count};
}
function exportICS() {
  const {text, count} = buildICS();
  if (!count) { showAppAlert(t('calendar.icsNone'), 'info'); return; }
  downloadBlob(new Blob([text], {type:'text/calendar;charset=utf-8'}), 'careerledger-calendar.ics');
  showAppAlert(tn('calendar.icsDone', count), 'info');
}
