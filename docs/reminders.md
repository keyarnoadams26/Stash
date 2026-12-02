# Turning on daily email reminders

Reminders stay off until all of these are done.

1. **Database**: in the Supabase SQL Editor, run any of these that you have not run yet:
   `supabase/migrations/20261125000001_integrations_foundation.sql`, `supabase/migrations/20261125000002_personal_features.sql`
   and `supabase/free-trial-migration.sql`.
2. **Email provider**: create a [Resend](https://resend.com) account, verify a sending domain and create an API key.
3. **Secret**: make up a long random password. This is your cron secret.
4. **Supabase secrets** (Edge Functions > Secrets): add `RESEND_API_KEY`, `STASH_FROM_EMAIL` and `STASH_CRON_SECRET`. Optionally add `STASH_TIMEZONE` (for example `Africa/Johannesburg`, which is the default) so reminder dates follow your users' local date.
5. **Deploy the function** with JWT verification off (the function checks the caller itself):
   `supabase functions deploy send-reminders --no-verify-jwt --project-ref jbtfmvyjcwwhqavspgwy`
6. **GitHub secrets** (Settings > Secrets and variables > Actions): add
   `STASH_REMINDER_URL` = `https://jbtfmvyjcwwhqavspgwy.supabase.co/functions/v1/send-reminders`
   and `STASH_CRON_SECRET` = the same secret as above.
7. **Test**: in GitHub, open Actions > STASH daily reminders > Run workflow.
8. In the app, open Profile > Manage, tick **Email me payment reminders** and save.
