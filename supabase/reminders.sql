-- CareerLedger BD: daily email reminders.
-- Run this AFTER supabase/setup.sql and after deploying the send-reminders
-- function (see README "Email reminders"). Safe to run again.
--
-- Before running, replace the two values marked CHANGE ME below.

-- 1. Which reminders were already emailed, so each one is sent once.
--    No policies: only the server-side function (service role) can use it.
create table if not exists public.reminder_log (
  user_id uuid not null references auth.users (id) on delete cascade,
  key text not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, key)
);
alter table public.reminder_log enable row level security;

-- 2. Scheduler and HTTP extensions.
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- 3. Keep the project URL and cron secret in Supabase Vault, not in the job text.
do $$
declare
  project_url text := 'https://YOUR-PROJECT.supabase.co';   -- CHANGE ME: your Project URL
  cron_secret text := 'YOUR-CRON-SECRET';                     -- CHANGE ME: same value as the CRON_SECRET function secret
  existing uuid;
begin
  select id into existing from vault.secrets where name = 'careerledger_project_url';
  if existing is null then perform vault.create_secret(project_url, 'careerledger_project_url');
  else perform vault.update_secret(existing, project_url); end if;

  select id into existing from vault.secrets where name = 'careerledger_cron_secret';
  if existing is null then perform vault.create_secret(cron_secret, 'careerledger_cron_secret');
  else perform vault.update_secret(existing, cron_secret); end if;
end;
$$;

-- 4. Every day at 02:00 UTC = 08:00 Bangladesh time.
select cron.schedule(
  'careerledger-email-reminders',
  '0 2 * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'careerledger_project_url') || '/functions/v1/send-reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'careerledger_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
  $$
);

-- To check runs later:
--   select * from cron.job_run_details order by start_time desc limit 5;
--   select * from net._http_response order by created desc limit 5;
-- To stop the reminders:
--   select cron.unschedule('careerledger-email-reminders');
