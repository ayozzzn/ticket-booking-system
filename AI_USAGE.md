# AI usage

Every team member adds their own section: which AI tool, for what, and what they checked or changed.
Using AI is allowed; each of us must be able to explain the code we submit.

## 24B031603: Data & Database

| Task | AI tool | What AI gave me | What I checked or changed |
|---|---|---|---|
| Payments, booking and cancellation with refunds | Claude | SQL migration, payment routes in Express, payment and cancel screens, SQL and backend tests | Ran the migrations in Supabase, set `PAYMENT_DB_SECRET` and `PAYMENT_MODE` on Render, tested the full path: book, pay with a test card, cancel before the deadline (refund appears), cancel after the deadline (no refund). Fixed a merge conflict in `CheckoutModal.tsx` that broke the Vercel build (`ee362f3`). |
| Cinemas, sessions, ticket types | Claude | Tables and functions for sessions and fares, movie page with filters, admin tabs | The first admin page was hard to use: rows and seats had to be typed, and the add form was at the bottom of a long list. I found this while adding sessions and asked for a fix: +/- buttons, hall size presets, form at the top (`3f5bd51`). |
| Three languages (KK / RU / EN) | Claude | Translation system (`t()`, `tp()`) and Kazakh / Russian texts | Checked the pages in each language and that the choice stays after reload. Kazakh dates showed "M11", so month and weekday names are written in our own code. Kazakh texts still need a check by a native speaker. |
| Reviews and the CORS bug | Claude | Reviews feature; explanation of the console error | Saving a review failed with "Cannot reach the Kesh backend". I found "Method PUT is not allowed" in the browser console and pushed the fix (`bfceb92`). |
| Events calendar and design | Claude | Date strip on the home page, font and theme changes | Rejected the first version (a separate calendar page) and asked for a date strip on the home page like kino.kz. Asked to keep the dark red theme. |

What I learned: AI gives a working first version fast, but I had to run every part on our real Supabase, Vercel and Render to find what did not work.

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

## 24B031746: Application & Development

| Task | AI tool | What AI gave me | What I checked or changed |
| :--- | :--- | :--- | :--- |
| App version display | Claude (Anthropic) | An explanation of how `vite.config.ts` can read data from `package.json`, and advice on how to style the footer badge using Tailwind CSS. | I wrote the `VersionBadge.tsx` code myself based on the explanation. I manually updated the `vite-env.d.ts` file and tested the site to ensure the version number (v1.0.3) appeared correctly at the bottom right. |
| Feedback filters and Russian bug | Claude (Anthropic) | The cause of the bug (the form was sending the translated Russian category name instead of the English value) and a one-line fix. | I added the `value={c}` attribute in `FeedbackPage.tsx` (line 80). I tested this by sending a review in Russian on the live site, and it appeared in the list successfully. |
| Git merge conflict | DeepSeek | An explanation of the conflict markers and how to merge the code for `App.tsx`, `useRoute.ts` and `SiteHeader.tsx`. | I manually kept both parts in the code editor, replaced the files, ran `git add` and `git push`, and checked that both the Admin and Sign-up links work on the site. |
