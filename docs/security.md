# Security documentation: Kesh (Stagepass) ticket booking system

Author: Turarbekova Dinara (24B032071), Architecture & Security, Team 6
Version 2, 2026-11-30 (version 1: 2026-11-09)

## 1. Purpose

This document describes how the system protects its data: who can access what, which threats we considered, how each threat is controlled, how we test it, and what is still open. Architecture overview: [`ARCHITECTURE.md`](ARCHITECTURE.md).

## 2. Architecture and trust boundaries

![Architecture](architecture.png)

- **Untrusted:** the browser and everything in the React app. Anything in the frontend (including `VITE_*` variables) is public.
- **Trusted:** the Express backend on Render (holds the secrets), Supabase Auth and the PostgreSQL database.
- The real protection is in the database (RLS policies, checked SQL functions, constraints). The backend adds rate limits, validation and the payment secret. Hiding a button in the website is never treated as protection.

## 3. Roles and access

| Role | Can do | Cannot do | Enforced in |
|---|---|---|---|
| Guest (anon) | Read events, ticket types, seat maps, reviews. Create a booking (held until paid). Pay. Look up or cancel a booking with code + email. | Read the `bookings`, `payments` or `admin_users` tables. Mark a payment as paid. Change events. | RLS on all tables; SQL functions; `backend/server.js` validation and rate limits |
| Registered customer | Same as guest. See and cancel own tickets, transfer a ticket, write reviews, see cashback, reset own password by email. | See other customers' tickets. Open admin data. | `get_my_bookings` filters by the login token; `20261109120000_user_accounts.sql`; Supabase Auth |
| Admin | Create, edit, delete events, sessions, cinemas, ticket types. Read all bookings. Moderate feedback. | Edit bookings or the `sold` counter by hand. Read `payment_settings`. | `admin_users` allow-list + RLS (`20261102180000_admin_panel.sql`, `..._hardening.sql`) |
| Backend server | Call money functions (`create_payment`, `confirm_payment`, `complete_refund`, transfer emails). | Anything without the correct `PAYMENT_DB_SECRET`. | `_require_backend()` in `20261116120000_kz_payments.sql` |

## 4. Threats and controls

| # | Threat | Control | Evidence | Remaining risk |
|---|---|---|---|---|
| 1 | Tickets or seats are sold twice | Row locks (`FOR UPDATE`) in booking functions, `CHECK (sold <= capacity)`, unique seat per booking. | `supabase/tests/seat_checks.sql` (S7), `db_checks.sql` | None found in tests. |
| 2 | Someone reads or changes bookings / payments directly | RLS is on for all 16 tables. No write policy for non-admins on booking and payment tables. | `supabase/tests/security_checks.sql` S1, S3, S6 | None found. |
| 3 | Someone guesses a booking code | Code = 10 random hex characters (16^10 ≈ 1.1 × 10^12 values) **and** the matching email are both required. Backend limit: 20 booking requests per 15 minutes per IP. | `get_booking`, `cancel_booking`; `backend/server.js` | The anon key lets someone call the SQL function directly and skip the backend limit. With code + email this is still not practical. |
| 4 | Unauthorized admin access | Supabase Auth login + `admin_users` allow-list + RLS admin policies. | `admin_panel_checks.sql` (passed) | One admin, password only, no second factor. |
| 5 | Invalid or malicious input | `CHECK` constraints, checks inside SQL functions, backend validation (UUID format, email, text length, 20 kB body limit). | migration files, `backend/server.js` | Free-text fields can contain typos. |
| 6 | A secret or key is committed to git | Frontend config moved to env vars (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`). `.env.example` files with empty values. `.gitignore` blocks `.env.*`, `*.pem`, `*.key`. `npm run check:secrets` + GitHub Action on every pull request. | `scripts/check-secrets.mjs`, `.github/workflows/security.yml` | Old values stay in git history, see threat 7. |
| 7 | **Leaked payment secret (found 2026-11-30)** | The real `PAYMENT_DB_SECRET` was committed in `backend/.env.example` (commit `f75cac0`) and later removed (`d65f81e`). It is still in the history, so with it anyone could call `confirm_payment` and mark a booking as paid. Fix: migration `20261130120000_rotate_backend_secret.sql` creates a new random secret inside the database (never printed to git); the new value goes only into Render env vars. | migration file, secret scan | **Closed on 30.11**: a new secret is set in Supabase and Render, the leaked value no longer works (check A8). |
| 8 | Fake payment confirmation from outside | Money functions need the backend secret; provider webhooks are checked with HMAC. | `payments/routes.js`, `payment_checks.sql` (passed) | Threat 7 is closed (30.11). |
| 9 | Password reset abuse | Reset link is a one-time, short-lived Supabase token. The "Forgot password" page shows the same message for existing and unknown emails (no account enumeration). The new password follows the sign-up rules. Redirect URLs are limited in Supabase URL Configuration. | `ForgotPasswordPage.tsx`, `ResetPasswordPage.tsx`, Supabase settings | Supabase's built-in email sender has a low hourly limit. |
| 10 | Clickjacking, MIME sniffing, data leaks in headers | Frontend: `vercel.json` headers (X-Frame-Options DENY, nosniff, HSTS, Referrer-Policy, Permissions-Policy). Backend: `helmet`, CORS allow-list, `x-powered-by` off. | `vercel.json`, `backend/server.js` | No Content-Security-Policy yet (trailers and fonts load from other sites, needs careful testing). |
| 11 | SQL function hijacking via `search_path` | All 43 `SECURITY DEFINER` functions set `search_path = public`. | `security_checks.sql` S2 | None found. |
| 12 | A customer reads another customer's tickets | `get_my_bookings` filters by the login token. | Test T6 | None found. |

## 5. Security tests

### Manual tests (Dinara Turarbekova)

| ID | Test | Expected | Actual | Date | Result |
|---|---|---|---|---|---|
| T1 | Open `#/admin` without logging in | Only the login form | Login form shown | 09.11 | Pass |
| T2 | Find booking with correct code, wrong email | Not found | Not found | 09.11 | Pass |
| T3 | Find booking with correct code and email | Booking shown | Shown | 09.11 | Pass |
| T4 | Admin login with a non-admin account | "No administrator access" | Access denied | 09.11 | Pass |
| T5 | Admin login with the admin account | Admin panel loads | Loaded | 09.11 | Pass |
| T6 | Account B opens "My tickets" after A booked | B does not see A's tickets | Not visible | 09.11 | Pass |
| T7 | Forgot password → email → link → new password (production site) | Link opens `kesh-ruddy.vercel.app/#/reset-password`, password changes | Worked after Site URL fix | 29.11 | Pass |
| T8 | New password shorter than 8 characters (localhost) | Rejected with a message | Rejected | 29.11 | Pass |

### Automated checks

| ID | Check | Result | Date |
|---|---|---|---|
| A1 | `security_checks.sql` (S1-S7) on a local PostgreSQL 16 copy with all 19 migrations | 0 problems | 30.11 |
| A2 | Same checks after adding 4 deliberate mistakes (RLS off, function without search_path, open write policy, readable settings) | All 4 found | 30.11 |
| A3 | `npm run check:secrets` | Passed; finds the old hard-coded key when it is added back | 30.11 |
| A4 | Team SQL tests on the local copy: admin panel, payments, seats + payments, sessions, reviews, transfer, seats | 7 of 8 pass | 30.11 |
| A5 | `db_checks.sql` | Fails: its test event date is already in the past (test data problem, not a security problem). Passed to the Data & Database owner. | 30.11 |
| A6 | Backend unit tests (`cd backend && npm test`) | 6 passed, 0 failed, 3 skipped (need a test database) | 30.11 |
| A7 | `security_checks.sql` on the real Supabase project | 0 problems: 16/16 tables with RLS, 46/46 SECURITY DEFINER functions with a fixed search_path | 30.11 |
| A8 | Payment secret rotation: compare `md5(value)` of the current secret with the leaked one | `false`: the leaked secret is no longer valid | 30.11 |

To repeat A1 on the real project: run `supabase/tests/security_checks.sql` in Supabase → SQL Editor; every query must return 0 rows.

## 6. Status of the version 1 limitations

| Limitation (09.11) | Status (30.11) |
|---|---|
| `get_my_bookings` access rule not reviewed | Done: T6 passed |
| Cancellation time rule only in the website | Done: checked in SQL (`Bookings for events that already started cannot be cancelled.`) |
| No protection against booking code guessing | Done: backend rate limits + code length review (threat 3) |
| Supabase URL and anon key written in `src/lib/supabase.ts` | Done: moved to env vars |
| `docs/DATABASE.md` says "No admin role yet" | Passed to the Data & Database owner |
| Customer name and email stored as plain text | Open: only visible to the customer (code + email) and admins |
| Payments not connected | Done: sandbox payments with backend secret and HMAC webhooks |
| Admin has no second factor | Open: plan Supabase MFA (TOTP) for admin accounts |

## 7. Open items before the final

1. Done (30.11): payment secret rotated in Supabase and Render (threat 7, check A8).
2. Done: `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are set in Vercel; the env change is merged (PR #11).
3. Done (30.11): `security_checks.sql` passed on the real Supabase project (check A7).
4. Open: admin MFA (TOTP) and a Content-Security-Policy header.
5. Open: 3 functions exist in the real database but not in `supabase/migrations/`; add them as a migration so a new setup gets the same database.
