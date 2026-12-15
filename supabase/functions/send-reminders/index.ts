// Supabase Edge Function: emails each opted-in user their upcoming deadlines
// (within 3 days) and exams (today or tomorrow). Called once a day by pg_cron
// (see supabase/reminders.sql). Sends through Resend (https://resend.com).
//
// Secrets (Dashboard -> Edge Functions -> Secrets, or `supabase secrets set`):
//   RESEND_API_KEY  Resend API key
//   CRON_SECRET     any long random string; the cron job sends it in x-cron-secret
//   REMINDER_FROM   optional sender, e.g. "CareerLedger BD <reminders@your-domain.com>"
//   APP_URL         optional link to your site, put in the email
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
//
// Add ?dry=1 to see what would be sent without sending or logging anything.
import { createClient } from 'npm:@supabase/supabase-js@2.120.1';
import { dhakaToday, dueReminders, renderEmail } from './reminders.ts';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body, null, 2), { status, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  const cronSecret = Deno.env.get('CRON_SECRET');
  if (!cronSecret || req.headers.get('x-cron-secret') !== cronSecret) return json({ error: 'Forbidden' }, 403);

  const dryRun = new URL(req.url).searchParams.get('dry') === '1';
  const resendKey = Deno.env.get('RESEND_API_KEY');
  if (!resendKey && !dryRun) return json({ error: 'RESEND_API_KEY is not set' }, 500);
  const from = Deno.env.get('REMINDER_FROM') || 'CareerLedger BD <onboarding@resend.dev>';
  const appUrl = Deno.env.get('APP_URL') || '';

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const today = dhakaToday();
  const { data: rows, error } = await db
    .from('workspaces')
    .select('user_id, data')
    .eq('data->settings->>emailReminders', 'true');
  if (error) return json({ error: error.message }, 500);

  const results: unknown[] = [];
  for (const row of rows ?? []) {
    try {
      const due = dueReminders(row.data, today);
      if (!due.length) continue;

      const { data: sent, error: logError } = await db
        .from('reminder_log').select('key').eq('user_id', row.user_id).in('key', due.map(r => r.key));
      if (logError) throw logError;
      const already = new Set((sent ?? []).map(s => s.key));
      const fresh = due.filter(r => !already.has(r.key));
      if (!fresh.length) continue;

      // Send to the address the user signed up and confirmed with.
      const { data: userData, error: userError } = await db.auth.admin.getUserById(row.user_id);
      if (userError) throw userError;
      const user = userData.user;
      if (!user?.email || !user.email_confirmed_at) { results.push({ user: row.user_id, skipped: 'email not confirmed' }); continue; }

      const email = renderEmail(String(row.data?.profile?.name || ''), fresh, appUrl);
      if (dryRun) { results.push({ to: user.email, subject: email.subject, reminders: fresh.map(r => r.key) }); continue; }

      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to: [user.email], subject: email.subject, html: email.html, text: email.text }),
      });
      if (!response.ok) throw new Error(`Resend ${response.status}: ${await response.text()}`);

      const { error: insertError } = await db.from('reminder_log')
        .upsert(fresh.map(r => ({ user_id: row.user_id, key: r.key })), { onConflict: 'user_id,key', ignoreDuplicates: true });
      if (insertError) throw insertError;
      results.push({ user: row.user_id, sent: fresh.length });
    } catch (err) {
      console.error(row.user_id, err);
      results.push({ user: row.user_id, error: String((err as Error)?.message ?? err) });
    }
  }
  return json({ today, dryRun, optedIn: rows?.length ?? 0, results });
});
