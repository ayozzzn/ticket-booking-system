# AI usage

Every team member adds their own section: which AI tool, for what, and what they checked or changed.
Using AI is allowed; each of us must be able to explain the code we submit.

## 24B032071: Architecture & Security

| Task | AI tool | What AI gave me | What I checked or changed |
|---|---|---|---|
| Password reset by email (PR #8) | Claude | First version of `ForgotPasswordPage.tsx`, `ResetPasswordPage.tsx`, the `PASSWORD_RECOVERY` listener in `src/lib/supabase.ts`, KK/RU translations | Worked on a separate branch, tested on localhost and on the live site. Found that the email link opened `localhost:3000`: the cause was the Supabase Site URL, I changed it to the Vercel domain and tested again. Checked that a too-short password is rejected. |
| Security audit of the repository | Claude | A list of risks: hard-coded Supabase key in `src/lib/supabase.ts`, the real `PAYMENT_DB_SECRET` in the git history of `backend/.env.example`, missing security headers | Checked the commits myself (`f75cac0`, `d65f81e`), decided what to fix now and what goes to "open items" in `docs/security.md`. |
| Secret scan and CI (`scripts/check-secrets.mjs`, `.github/workflows/security.yml`) | Claude | The scanner rules and the GitHub Action | Ran `npm run check:secrets`; put the old hard-coded key back in a test file to see that the scan fails, then removed it. |
| SQL security checks (`supabase/tests/security_checks.sql`) and secret rotation migration | Claude | Queries S1-S7 and the rotation SQL | Checks were run on a local copy of all migrations: 0 problems, and they found 4 mistakes added on purpose. I run them in the Supabase SQL Editor before the defence. |
| Updated `seat_checks.sql` | Claude | Found why S11 failed after the payment system was merged | Confirmed the new behaviour: an unpaid booking becomes `expired` when cancelled. Changed the test, all 12 seat checks pass. |
| Architecture diagram and docs | Claude | Draft of `docs/ARCHITECTURE.md`, `docs/architecture.dot` and the new `docs/security.md` | Compared every statement with our code (routes, rate limits, tables, functions) and removed claims I could not confirm. |

What I learned: AI writes code fast, but it does not know our real settings (Supabase URLs, Vercel, Render). Each step had to be tested on the real site.
