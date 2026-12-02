# STASH security checklist

Checked on 1 December 2026 by reading the code. The live Supabase and Vercel settings were not inspected.

| # | Risk | In the code | Still to do by hand |
|---|------|-------------|---------------------|
| 1 | Secret keys in code | None found in files or git history. The only key present is the publishable one, which is meant to be public. | Nothing. |
| 2 | Open database | Row security on every table. | Run `supabase/security-check.sql`. |
| 3 | Any password works | Supabase Auth checks passwords. | Keep "Confirm email" on. |
| 4 | No limit on tries | Relies on Supabase Auth rate limits. | Review Authentication > Rate Limits. Consider CAPTCHA (needs app changes too). |
| 5 | Seeing each other's data | Row security by user; linked records must belong to the same user. | Run the new migration. |
| 6 | Open admin page | The app has no admin page. | Nothing. |
| 7 | Trusting input | Database limits on length, currency and links. | Run the new migration. |
| 8 | File uploads | The app accepts no uploads. | Nothing. |
| 9 | No two-step login | Authenticator app codes, enforced by database rules and server functions. | Run the new migration; deploy functions. Check TOTP is enabled in Authentication. |
| 10 | Test account live | Test accounts exist in your Supabase project. | Delete test accounts in Authentication > Users. |
| 11 | Errors reveal detail | App and functions show plain messages and log detail. | Nothing. |
| 12 | Copied code | Function imports pinned to an exact version. | Nothing. |
| 13 | Old pages online | No old app routes. | Delete unused Vercel projects and old preview deployments. |
| 14 | Payments skipped | No payments are taken. Plan level comes from server-only `app_metadata`. | Verify payments on a server before ever selling plans. |
| 15 | AI chatbot | None. | Nothing. |
| 16 | Plain-text passwords | Supabase stores password hashes; the app never saves passwords. | Nothing. |
| 17 | Signing up as admin | No roles that sign-up can set. | Nothing. |
| 18 | Never updating | Dependabot config and an `npm audit` build step. | Turn on Dependabot alerts in GitHub. Commit a `package-lock.json`. |
| 19 | No backup | `scripts/backup.sh`. | The Supabase Free plan has no automatic backups: run the script regularly or upgrade. |
| 20 | No idea what happened | `stash_activity_log` records changes; functions write logs. | Run the new migration. |

## Switching it on

1. Supabase SQL Editor: run `supabase/migrations/20261201000000_security_hardening.sql`.
2. Run `supabase/security-check.sql` and read the results.
3. Deploy the functions:

       supabase functions deploy delete-account --project-ref jbtfmvyjcwwhqavspgwy
       supabase functions deploy send-reminders --no-verify-jwt --project-ref jbtfmvyjcwwhqavspgwy

4. Optionally set the `APP_ORIGIN` function secret to your site address, so only your site can call the functions from a browser.
5. In the app: Profile > Settings > Set up two-step login.

Do step 1 before relying on two-step login: without it the code is asked for on screen but the database does not require it.

## If someone loses their authenticator

Confirm who they are, then remove their factor in the Supabase dashboard or with the admin API (`auth.admin.mfa.deleteFactor`).
