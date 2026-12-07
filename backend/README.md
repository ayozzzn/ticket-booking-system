# Kesh Backend (Node.js + Express)

An optional **separate REST API server** for the existing Kesh React/Vite + Supabase project. It uses the existing Supabase PostgreSQL schema and SQL RPC functions; **no new database** is needed.

## Requirements
- Node.js 20+
- An existing Supabase project with all SQL migrations from `supabase/migrations` applied
- A public Supabase anon/publishable key. **Never use the service_role/secret key here.**

## Run locally (PowerShell)
1. Extract this folder beside your `ticket-booking-system` project (or copy it into the repo as `backend/`).
2. Open a VS Code terminal in the `kesh-backend` folder.
3. Run `npm install`.
4. Run `Copy-Item .env.example .env`.
5. Edit `.env`: set `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `FRONTEND_ORIGIN` (usually `http://localhost:5173` for local Vite).
6. Run `npm run dev`.
7. Open `http://localhost:3001/api/health`. Expected: `{"status":"ok","service":"kesh-backend"}`.
8. Open `http://localhost:3001/api/events` to test database access.

If PowerShell blocks npm scripts, use `npm.cmd install` and `npm.cmd run dev`.

## API
| Method | Path | Body / Auth |
|---|---|---|
| GET | `/api/health` | none |
| GET | `/api/events` | none |
| GET | `/api/events/:id` | UUID |
| GET | `/api/tiers/:id/seats` | none (seat map of a reserved-seating ticket type) |
| POST | `/api/bookings/seats` | `{ "tierId": "UUID", "seatIds": ["UUID"], "customerName": "...", "customerEmail": "..." }` (pending, then pay) |
| POST | `/api/bookings/fares` | `{ "tierId": "UUID", "seatIds": ["UUID"] or null, "fares": [{ "fareId": "UUID", "quantity": 2 }], "customerName": "...", "customerEmail": "..." }` (movie session with ticket types, pending, then pay) |
| POST | `/api/bookings` | `{ "tierId": "UUID", "quantity": 1, "customerName": "Test User", "customerEmail": "test@example.com" }` |
| POST | `/api/bookings/lookup` | `{ "code": "BOOKING_CODE", "email": "test@example.com" }` |
| POST | `/api/bookings/cancel` | `{ "code": "BOOKING_CODE", "email": "test@example.com" }` |
| GET | `/api/bookings/my` | `Authorization: Bearer <Supabase user access token>` |
| POST | `/api/bookings/transfer` | `{ "code": "BOOKING_CODE", "email": "...", "newName": "...", "newEmail": "...", "lang": "ru" }` |
| POST | `/api/bookings/my/transfer` | Bearer token, `{ "code": "BOOKING_CODE", "newName": "...", "newEmail": "...", "lang": "ru" }` |
| POST | `/api/waitlist` | `{ "tierId": "uuid", "email": "...", "lang": "ru" }`, optional Bearer token. Only for a sold-out ticket type or session |

**Warning:** Booking POST endpoints modify live data. Test on a test Supabase project or with designated test bookings. Cancellation uses the existing project's code+email RPC; evaluate that security model before real production use.

## Payments (Kazakhstan: card, Kaspi QR, Halyk QR, refunds)
1. Run `supabase/migrations/20261116120000_kz_payments.sql` (after all older migrations), then `supabase/tests/payment_checks.sql`.
2. `SELECT value FROM payment_settings WHERE key = 'backend_secret';` and put the value in `.env` as `PAYMENT_DB_SECRET`.
3. Exchange rate (prices are USD in the catalogue): `UPDATE payment_settings SET value = '510' WHERE key = 'kzt_per_usd';`
4. `PAYMENT_MODE=sandbox` (default) uses a fake bank with test cards (see the card screen), no real money.
   `PAYMENT_MODE=live` needs a real provider: implement `payments/providers/live.js` (merchant contract with Kaspi/Halyk/Freedom etc. required).
   The signed webhook `POST /api/payments/webhook/live` and refund retry already exist.
5. Flow: booking is `pending` and holds tickets 10 min -> pay -> `confirmed`. Unpaid -> `expired`. Cancelling a paid booking refunds 100% (48h+), 75% (24-48h), 50% (less) by `refund_percent_for()` in SQL.
6. Tests: `PG_TEST_CONN="host=... dbname=..." PG_TEST_SECRET=... npm test` (needs `psql`; card helper tests run without it).

## Movies: cinemas, sessions, ticket types
1. Run `supabase/migrations/20261123120000_cinema_sessions.sql` (after the payments and seats migrations), then `supabase/tests/session_checks.sql`.
2. Optional demo data: `seed/02_cinema_demo_sessions.sql` (in the repo root) adds sessions for the next 7 days to every Cinema event.
3. Admin > Cinemas: list of Almaty cinemas (add, edit, hide).
4. Admin > Sessions: pick a movie, a cinema, a day (repeat for N days), times like `11:00, 19:00`, hall, format,
   seat map and the price of each ticket type in tenge (Adult, Student, Child, add more if needed).
5. Customers pick a session on the movie page (filter by cinema, time of day, format; sort by cinema or time),
   choose seats, set the ticket type of each seat and pay. Concert ticket types (VIP, Standard...) work as before.

## Ticket transfer
1. Run `supabase/migrations/20261130100000_ticket_transfer.sql` (after all older migrations), then `supabase/tests/transfer_checks.sql`.
2. A confirmed booking can be given to another person once, before the event starts, from "My tickets" or "Find my booking".
3. The booking gets a new code and the old one stops working. A transferred booking cannot be cancelled or transferred again.
4. The new code is emailed to the new holder only; the sender never sees it. A failed email is retried (up to 20 times).

## Waitlist ("Notify me")
1. Run `supabase/migrations/20261207120000_waitlist.sql` (after all older migrations), then `supabase/tests/waitlist_checks.sql`.
2. A sold-out ticket type or movie session shows **Notify me** instead of the buy button. The visitor leaves an email (filled in when logged in).
3. When a booking of that ticket type is cancelled or its 10-minute hold expires (or an admin adds capacity), a database trigger marks everyone waiting.
4. Every minute the server checks the marked entries. If tickets are really free at that moment, each person gets one email with a link to the event; then the entry is finished. A failed email is retried (up to 10 times).
5. It uses the same email setup as ticket transfer (below). Without email the button answers "We cannot send email right now".

### Gmail setup
1. Use a separate Gmail account for the site. Turn on 2-Step Verification, then create an app password (Google Account > Security > App passwords).
2. Set `GMAIL_USER` and `GMAIL_APP_PASSWORD` in `.env` (or in the hosting settings) and restart. Without them transfer and waitlist emails are switched off.
3. The server needs outgoing port 465. Render free web services block SMTP ports: use Apps Script (below).
4. Gmail limits how many emails an account may send per day; for real traffic use an email service.

### Google Apps Script setup (for hosts that block SMTP)
1. Open https://script.google.com with the sender Gmail account, create a project and replace its code with `mail/google-apps-script.gs`.
2. Put a random secret (20+ characters) into the `SECRET` line and save. Do not commit that value.
3. Run the `authorize` function once and allow sending email.
4. Deploy > New deployment > Web app. Execute as: **Me**. Who has access: **Anyone**. Copy the URL ending in `/exec`.
5. Set `MAIL_SCRIPT_URL` and `MAIL_SCRIPT_SECRET` on the server and restart. The log shows `Email: ready (Google Apps Script)`.
6. After changing the script, publish it again: Deploy > Manage deployments > Edit > New version.

A gmail.com account may send to about 100 recipients per day this way.

## Important: integration and deployment are still separate tasks
- The existing React frontend **still calls Supabase directly**. Adding this server alone does not make frontend requests use Express. To integrate, change the relevant functions in `src/lib/bookingApi.ts` and `src/lib/myBookingsApi.ts` to use `fetch` against the backend base URL (and pass Supabase access tokens for authenticated routes).
- This backend runs **locally only** until deployed to a Node-compatible hosting service. The existing Vercel frontend deployment does not automatically host this separate long-running Express process.
- Configure `FRONTEND_ORIGIN` to the actual Vercel domain in production. Deploying behind a reverse proxy may require additional trusted proxy/rate-limit configuration.
- Do not commit `.env`, API secrets or private keys. The public anon key is not a privileged credential; keep RLS and SQL permissions enforced in Supabase.
- This is a **starter backend**, not a tested production release. Add integration tests, monitoring, stricter abuse protection, and security review before production use.
