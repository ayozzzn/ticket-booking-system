# Architecture: Kesh ticket booking system

Author: Turarbekova Dinara (24B032071), Architecture & Security, Team 6
Last update: 2026-11-30

![Architecture](architecture.png)

Diagram source: [`architecture.dot`](architecture.dot) (Graphviz). Rebuild with
`dot -Tpng -Gdpi=130 docs/architecture.dot -o docs/architecture.png`.

## 1. Parts of the system

| Part | Technology | Where it runs | What it does |
|---|---|---|---|
| Frontend | React 18, TypeScript, Vite, Tailwind | Vercel (static files, HTTPS) | Pages: events, calendar, event details, seat map, checkout and payment, my tickets, reviews, feedback, admin panel. Three languages (KK / RU / EN). |
| Backend API | Node.js 20, Express 4 | Render | `/api/*` REST API: events, bookings (quantity, seats, cinema fares), lookup and cancel, payments, ticket transfer, reviews, feedback. |
| Auth | Supabase Auth | Supabase | Sign up with email confirmation, login (JWT), password reset by email. |
| Database | PostgreSQL (Supabase) | Supabase | 16 tables, SQL functions for every money or booking change, Row Level Security. |
| Payments | Sandbox provider (card, Kaspi QR, Halyk QR) | called by the backend | Payment start, confirmation, refunds. Webhooks are checked with HMAC. |
| Email | Google Apps Script or Gmail SMTP | called by the backend | Sends the new ticket code when a ticket is transferred. |

## 2. Main data flows

1. **Browse events.** SPA → `GET /api/events` → Express → Supabase (`events`, `ticket_tiers`, read-only for everyone).
2. **Book seats.** SPA → `POST /api/bookings/seats` (rate limited, input checked) → SQL `create_booking_with_seats`. The function locks the seats, checks they are free and creates a `pending` booking that holds the seats for 10 minutes.
3. **Pay.** SPA → `POST /api/payments` and `/card` or `/sandbox/qr` → Express calls `create_payment` / `confirm_payment` with `PAYMENT_DB_SECRET`. Only then the booking becomes `confirmed`. An unpaid hold becomes `expired` and the seats are free again.
4. **Cancel.** Guest: booking code + email (`/api/bookings/cancel`). Signed-in user: `/api/bookings/my/cancel` with the login token. Events that already started cannot be cancelled (checked in SQL).
5. **Account.** Register, login and password reset go straight from the SPA to Supabase Auth. The reset link returns to the site; `src/lib/supabase.ts` catches the `PASSWORD_RECOVERY` event and opens `#/reset-password`.
6. **Admin.** The admin logs in with Supabase Auth. Admin reads and writes go to Supabase directly; RLS policies allow them only for users listed in `admin_users`.

## 3. Why this design

- **Business rules live in the database.** Overselling, seat conflicts, price totals and cancellation time are checked inside SQL functions with row locks. Even if someone skips our website and calls the API directly, the rules still apply.
- **A small backend in front of the database** adds what the database cannot do well: rate limiting, input validation, payment provider calls, webhooks and sending emails. It also keeps the payment secret off the browser.
- **Managed services** (Vercel, Render, Supabase) give HTTPS, hosting and logins without running our own servers. This fits a student team.
- **Hash routing** (`#/login`, `#/admin`) works on any static host without server rewrites.

## 4. Configuration and secrets

| Where | Variable | Secret? | Stored in |
|---|---|---|---|
| Frontend | `VITE_API_BASE_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | No (public, sent to every browser) | `.env.local` locally, Vercel env vars in production |
| Backend | `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `FRONTEND_ORIGIN` | No | `backend/.env`, Render env vars |
| Backend | `PAYMENT_DB_SECRET`, `PAYMENT_WEBHOOK_SECRET`, `MAIL_SCRIPT_SECRET`, `GMAIL_APP_PASSWORD` | **Yes** | `backend/.env` and Render env vars only |

Templates with empty values: [`.env.example`](../.env.example), [`backend/.env.example`](../backend/.env.example).
`npm run check:secrets` fails if a key or password is committed (also runs on every pull request).

Security details, threats and tests: [`security.md`](security.md).
