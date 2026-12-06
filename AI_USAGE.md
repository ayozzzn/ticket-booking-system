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

## 24B032071: Architecture & Security (Dinara)

| Task | AI tool | What AI gave me | What I checked or changed |
|---|---|---|---|
| Password reset by email (PR #8) | Claude | First version of `ForgotPasswordPage.tsx`, `ResetPasswordPage.tsx`, the `PASSWORD_RECOVERY` listener in `src/lib/supabase.ts`, KK/RU translations | Worked on a separate branch, tested on localhost and on the live site. Found that the email link opened `localhost:3000`: the cause was the Supabase Site URL, I changed it to the Vercel domain and tested again. Checked that a too-short password is rejected. |
| Security audit of the repository | Claude | A list of risks: hard-coded Supabase key in `src/lib/supabase.ts`, the real `PAYMENT_DB_SECRET` in the git history of `backend/.env.example`, missing security headers | Checked the commits myself (`f75cac0`, `d65f81e`), decided what to fix now and what goes to "open items" in `docs/security.md`. |
| Secret scan and CI (`scripts/check-secrets.mjs`, `.github/workflows/security.yml`) | Claude | The scanner rules and the GitHub Action | Ran `npm run check:secrets` and watched the GitHub Action pass on PR #11. Claude also showed in its own test copy that the scan fails when the old key is put back. |
| SQL security checks (`supabase/tests/security_checks.sql`) and secret rotation migration | Claude | Queries S1-S7 and the rotation SQL | Checks were run on a local copy of all migrations: 0 problems, and they found 4 mistakes added on purpose. I run them in the Supabase SQL Editor before the defence. |
| Updated `seat_checks.sql` | Claude | Found why S11 failed after the payment system was merged | Confirmed the new behaviour: an unpaid booking becomes `expired` when cancelled. Changed the test, all 12 seat checks pass. |
| Architecture diagram and docs | Claude | Draft of `docs/ARCHITECTURE.md`, `docs/architecture.dot` and the new `docs/security.md` | Compared every statement with our code (routes, rate limits, tables, functions) and removed claims I could not confirm. |
| Price filter on the home page (`src/lib/price.ts`, `EventCatalog.tsx`) | Claude | Code for the lowest ticket price of an event in tenge (movies: lowest Adult / Student / Child price; other events: lowest ticket type converted from USD) and the filter buttons with KK/RU texts | Checked that the build and the secret scan pass, that the buttons work in all three languages, and that "Show all events" also resets the price. Tested the filter with real events on the site. |

What I learned: AI writes code fast, but it does not know our real settings (Supabase URLs, Vercel, Render). Each step had to be tested on the real site.
## 24B031746: Application & Development (Ayaulim)

| Task | AI tool | What AI gave me | What I checked or changed |
| :--- | :--- | :--- | :--- |
| **App Version Display & Footer Design** | Claude (Anthropic) | The initial idea and explanation of how to use `vite.config.ts` to 
read the version from `package.json` globally. Advice on styling the footer badge with Tailwind CSS. | I wrote the `VersionBadge.tsx` code myself. I manually configured `vite.config.ts` and added the declaration to `vite-env.d.ts`. I tested the build locally and on Vercel to ensure the version `v1.0.3` appeared correctly at the bottom right of the footer without manual updates. |
| **Admin Feedback Tab & Soft Delete** | Claude (Anthropic) | An explanation of how to implement a "soft delete" (moving items to a Deleted list instead of removing them permanently) using React and Supabase. | I built the frontend UI for the Admin Feedback tab. I wrote the logic to toggle between "Active" and "Deleted" views. I manually tested the Delete and Restore buttons to ensure only admin users could perform these actions. |
| **Feedback Filters & Russian Translation Bug** | Claude (Anthropic) | The cause of the bug (the form was sending the translated Russian category name instead of the English value) and a one-line fix using the `value` attribute. | I applied the `value={c}` fix in `FeedbackPage.tsx`. I also decided to make "This week" filter show the last 7 days instead of a calendar week. I tested this by sending a review in Russian, and verified it appeared correctly. |
| **Movie Trailers Integration** | DeepSeek | Guidance on how to embed YouTube iframes into a React component and how to store the trailer URL in the Supabase database. | I created the `TrailerPlayer.tsx` component and the database migration. I manually tested several movie events to ensure the correct trailer loaded and that the layout remained responsive on mobile screens. |
| **Git Merge Conflict Resolution** | DeepSeek | An explanation of Git conflict markers (`<<<<<<<`, `=======`) and how to safely merge changes in `App.tsx` and `SiteHeader.tsx`. | I manually reviewed the conflicted files in VS Code, kept the necessary code from both my branch and my teammate's branch, and successfully ran `git push`. I verified the site still worked after the merge. |

## 24B032122: Systems Analysis & Development (Altynai)

| Task | AI tool | What AI gave me | What I checked or changed |
|---|---|---|---|
| **Admin Panel & Access Control** | ChatGPT (OpenAI) | Implementation suggestions and code for the admin interface, administrator roles and Supabase RLS policies. | I integrated the admin panel into our project and checked the administrator dashboard and its management sections on the deployed website. |
| **Express Backend Integration (PR #5)** | ChatGPT (OpenAI) | Guidance and code for connecting the React frontend to the Express backend and Supabase. Help with environment configuration and API errors. | I configured the local environment, corrected connection errors, tested `/api/health` and `/api/events`, and verified that the API returned event data. |
| **Feedback System (PR #7)** | ChatGPT (OpenAI) | React component and SQL implementation suggestions for ratings, feedback categories, comments and average rating calculation. | I integrated the feedback feature, tested review submission, checked the displayed reviews and average rating, and merged the changes into the project. |
| **10% Cashback System (PR #9)** | ChatGPT (OpenAI) | SQL migration and React component code for cashback calculation, balance, transaction history and duplicate payment protection. | I selected the 10% cashback model, integrated the feature into the profile and payment flow, updated Russian and Kazakh translations, and tested cashback after a successful purchase. |
| **Use Case, ER & System Architecture Diagrams** | ChatGPT (OpenAI) | PlantUML code and explanations of system actors, database relationships and architecture components. | I generated the diagrams, prepared the final images and uploaded them to the GitHub repository. |

What I learned: AI helped me understand technical concepts, prepare code and solve integration problems. I learned how to connect the frontend, backend and database, test new features and manage changes through GitHub.
## 24B032124: Testing, Analytics & Integration (Makpal)

| Task | AI tool | What AI gave me | What I checked or changed |
|---|---|---|---|
| **Event Details and Content Updates** | ChatGPT (OpenAI) | Help with preparing event descriptions, additional event information, and improving event content. | Updated event descriptions and information, including age restrictions, duration, language, organizer details, rules, and programs. Checked how the information appeared on the website. |
| **Event Catalogue and Images** | ChatGPT (OpenAI) | Suggestions for improving event content and selecting relevant images. | Updated event information and images in the catalogue and checked their display on the website. |
| **Venue Addresses and 2GIS Integration** | ChatGPT (OpenAI) | Code suggestions and guidance for adding venue addresses and integrating 2GIS links. | Added venue address information and integrated the Open Map button. Checked that it opened the correct venue search in 2GIS. |
| **Ticket Pricing and Database Updates** | ChatGPT (OpenAI) | SQL suggestions and guidance for updating event and ticket information in Supabase. | Updated ticket prices and event data in the database and checked that the information was displayed correctly on the website. |
| **Ticket Transfer and Gmail Integration** | Claude (Anthropic) | Implementation guidance and code for transferring tickets, backend integration, and automatic Gmail notifications with a new booking code. | Integrated the ticket transfer functionality and checked the transfer process. Verified that the recipient received an email with the new booking code and could use it with their email address to access the transferred booking. |
| **Ticket PDF Download** | Claude (Anthropic) | `TicketPdfButton.tsx`: a "Download PDF" button and a print layout of the ticket (event, date, venue, seats, QR code, booking code), Kazakh and Russian translations. | Applied the change on a separate branch, ran `npm run typecheck` and `npm run build`, tested saving the ticket as a PDF on localhost, and merged the pull request (#15). |

What I learned: AI tools helped me understand technical requirements, prepare code, and solve development problems. I learned how to work with Supabase, integrate external services such as 2GIS and Gmail, update event information, and test ticket transfer and PDF ticket download functionality.
