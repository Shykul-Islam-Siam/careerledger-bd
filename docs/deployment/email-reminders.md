# Setting up email reminders (optional)

When this is set up, each user who turns on **Settings & backup → Email reminders** gets one email at 08:00 Bangladesh time. The email lists tracked applications closing within three days and exams that are today or tomorrow. Each reminder is sent once. How it works is described in [Reminders](../architecture/reminders.md).

You need [Supabase set up](supabase.md) first.

## 1. Get a Resend API key

1. Sign up at <https://resend.com>. The free tier allows 3,000 emails a month.
2. Create an **API key**.
3. Without a verified domain, Resend delivers only to the address you signed up with. That's fine if you are the only user. To email other people, add and verify a domain under **Domains**.

## 2. Deploy the edge function

**With the Supabase CLI** (needs Node.js), from the project folder:

```powershell
npx supabase login
npx supabase link --project-ref <your-project-ref>
npx supabase functions deploy send-reminders --no-verify-jwt
```

`--no-verify-jwt` is required, because the daily job calls the function with a shared secret, not a user login. [supabase/config.toml](../../supabase/config.toml) sets the same option.

**Or in the dashboard**:

1. Open **Edge Functions → Deploy a new function → Via editor** and name it `send-reminders`.
2. Paste in the contents of `index.ts`.
3. Add a second file called `reminders.ts` with that file's contents.
4. Turn **off** "Verify JWT".

## 3. Add the secrets

Under **Edge Functions → Secrets**, or with `npx supabase secrets set NAME=value`:

| Name | Required | Value |
|---|---|---|
| `RESEND_API_KEY` | Yes | Your Resend key |
| `CRON_SECRET` | Yes | A long random string you make up |
| `REMINDER_FROM` | No | Sender, e.g. `CareerLedger BD <reminders@your-domain.com>`. Defaults to Resend's test sender. |
| `APP_URL` | No | Your site address, linked from the email |

Supabase provides `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` automatically.

## 4. Schedule it

Open [supabase/reminders.sql](../../supabase/reminders.sql) and replace the two `CHANGE ME` values: your Project URL, and the same `CRON_SECRET` you set above. Then run the file in **SQL Editor**. It:

- creates the `reminder_log` table;
- turns on the `pg_cron` and `pg_net` extensions;
- stores the URL and secret in Supabase Vault;
- schedules `careerledger-email-reminders` daily at 02:00 UTC.

Don't commit the file with your real secret filled in.

## 5. Test without waiting

1. In the app, turn on **Email reminders**, and track an application with a deadline in the next three days.
2. Run a dry run in **SQL Editor**. It shows what would be sent, without sending anything:
   ```sql
   select net.http_post(
     url := (select decrypted_secret from vault.decrypted_secrets where name = 'careerledger_project_url') || '/functions/v1/send-reminders?dry=1',
     headers := jsonb_build_object('x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'careerledger_cron_secret'))
   );
   -- wait a few seconds, then:
   select status_code, content from net._http_response order by created desc limit 1;
   ```
3. To send for real, run the same query without `?dry=1`.

## Troubleshooting

| Check | Query or place |
|---|---|
| Did the schedule run? | `select * from cron.job_run_details order by start_time desc limit 5;` |
| What did the function return? | `select * from net._http_response order by created desc limit 5;` |
| Function logs | **Edge Functions → send-reminders → Logs** |
| What was already sent? | `select * from reminder_log order by sent_at desc;` |

| Response | Meaning |
|---|---|
| `403 Forbidden` | The `x-cron-secret` doesn't match the `CRON_SECRET` secret |
| `RESEND_API_KEY is not set` | The secret is missing |
| `skipped: email not confirmed` | That user never confirmed their email |
| `Resend 403 …` | Sending to an address Resend won't accept. Verify a domain. |
| `optedIn: 0` | Nobody has turned on email reminders |

To stop the reminders: `select cron.unschedule('careerledger-email-reminders');`
