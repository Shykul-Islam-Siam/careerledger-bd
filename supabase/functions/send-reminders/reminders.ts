// Pure reminder logic for the send-reminders function (no Deno or network APIs,
// so it can be tested anywhere).

export type Reminder = {
  key: string;            // stored in reminder_log so each reminder is emailed once
  kind: 'deadline' | 'exam';
  title: string;
  detail: string;
  date: string;           // YYYY-MM-DD
  days: number;           // days from today
};

const CLOSED_APPLICATION = new Set(['Failed', 'Withdrawn', 'Selected']);
const FINISHED_EXAM = new Set(['Completed', 'Passed', 'Failed']);
export const DEADLINE_WINDOW_DAYS = 3;
export const EXAM_WINDOW_DAYS = 1;

/** Today's date in Bangladesh (UTC+6, no daylight saving). */
export function dhakaToday(now: Date = new Date()): string {
  return new Date(now.getTime() + 6 * 3600 * 1000).toISOString().slice(0, 10);
}

export function daysBetween(today: string, target: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}/.test(String(target || ''))) return null;
  const a = Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10));
  const b = Date.UTC(+target.slice(0, 4), +target.slice(5, 7) - 1, +target.slice(8, 10));
  return Number.isNaN(b) ? null : Math.round((b - a) / 86400000);
}

// deno-lint-ignore no-explicit-any
export function dueReminders(vault: any, today: string): Reminder[] {
  const out: Reminder[] = [];
  for (const app of Array.isArray(vault?.applications) ? vault.applications : []) {
    if (!app?.id || !app.deadline || CLOSED_APPLICATION.has(app.status)) continue;
    const days = daysBetween(today, app.deadline);
    if (days === null || days < 0 || days > DEADLINE_WINDOW_DAYS) continue;
    out.push({
      key: `email-deadline:${app.id}:${app.deadline}`, kind: 'deadline',
      title: String(app.title || 'Application'), detail: String(app.company || ''),
      date: app.deadline, days,
    });
  }
  for (const exam of Array.isArray(vault?.exams) ? vault.exams : []) {
    if (!exam?.id || !exam.date || FINISHED_EXAM.has(exam.status)) continue;
    const days = daysBetween(today, exam.date);
    if (days === null || days < 0 || days > EXAM_WINDOW_DAYS) continue;
    const where = [exam.centre, exam.room && `room ${exam.room}`, exam.seat && `seat ${exam.seat}`, exam.roll && `roll ${exam.roll}`].filter(Boolean).join(', ');
    out.push({
      key: `email-exam:${exam.id}:${exam.date}`, kind: 'exam',
      title: String(exam.title || 'Exam'), detail: [exam.time, where].filter(Boolean).join(' · '),
      date: exam.date, days,
    });
  }
  return out.sort((a, b) => a.days - b.days || a.kind.localeCompare(b.kind));
}

const escapeHTML = (value: string) => value.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c] as string));
const when = (r: Reminder) => r.kind === 'exam'
  ? (r.days === 0 ? 'Exam today' : 'Exam tomorrow')
  : (r.days === 0 ? 'Deadline today' : r.days === 1 ? 'Deadline tomorrow' : `Deadline in ${r.days} days`);

export function renderEmail(name: string, reminders: Reminder[], appUrl = '') {
  const subject = reminders.length === 1
    ? `${when(reminders[0])}: ${reminders[0].title}`
    : `${reminders.length} CareerLedger reminders`;
  const lines = reminders.map(r => `- ${when(r)} (${r.date}): ${r.title}${r.detail ? ` — ${r.detail}` : ''}`);
  const text = [`Hi ${name || 'there'},`, '', ...lines, '', appUrl ? `Open CareerLedger: ${appUrl}` : '', 'You can turn these emails off in Settings & backup.'].join('\n');
  const items = reminders.map(r => `<li style="margin:0 0 10px"><strong>${escapeHTML(when(r))}</strong> (${escapeHTML(r.date)})<br>${escapeHTML(r.title)}${r.detail ? `<br><span style="color:#6b7b85">${escapeHTML(r.detail)}</span>` : ''}</li>`).join('');
  const html = `<div style="font-family:system-ui,Segoe UI,sans-serif;font-size:14px;color:#14232f;line-height:1.5"><p>Hi ${escapeHTML(name || 'there')},</p><ul style="padding-left:18px">${items}</ul>${appUrl ? `<p><a href="${escapeHTML(appUrl)}" style="color:#2d766b;font-weight:700">Open CareerLedger</a></p>` : ''}<p style="color:#8b98a0;font-size:12px">You can turn these emails off in Settings &amp; backup.</p></div>`;
  return {subject, text, html};
}
