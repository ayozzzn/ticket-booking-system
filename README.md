# Kesh: ticket booking system

| | |
|---|---|
| Lecture | Monday 16:00-19:00, INFT3107 Basics of Information Systems |
| Group | TODO: group number and name |
| Team number | 6 |
| Project name | Ticket Booking System (Kesh / Stagepass) |
| Live site | https://kesh-ruddy.vercel.app |

| Student ID | GitHub username | Main area | My contribution |
|---|---|---|---|
| 24B032122 | [ailmwxz](https://github.com/ailmwxz) | Systems Analysis & Requirements | Use-case, activity, sequence, ER and system architecture diagrams; Express backend integration; feedback system; 10% cashback |
| 24B031603 | [ayozzzn](https://github.com/ayozzzn) | Data & Database | Database schema and migrations, DB tests, admin panel setup, payments, cinemas and sessions, events calendar, reviews, languages |
| 24B031746 | [Aiaulym-E](https://github.com/Aiaulym-E) | Application & Development | Registration, login, my tickets, movie trailers, feedback filters and admin feedback tab, app version display |
| 24B032124 | TODO: GitHub username | Testing, Analytics & Integration | Ticket transfer with email delivery, 2GIS location button, event detail page fixes |
| 24B032071 | [turarbekova-dinara](https://github.com/turarbekova-dinara) | Architecture & Security | Architecture and security documentation, security tests, secret scan and CI check, env-based config, seat selection, password reset by email |

## What the system does

Kesh is a website for buying tickets to concerts, cinema, theatre and sport events in Kazakhstan.
A visitor finds an event (search, category, date), chooses tickets or exact seats on a seat map,
pays by card or QR (sandbox) and gets a ticket with a code. Registered users see their tickets,
cancel or transfer them, write reviews and get cashback. Admins manage events, sessions and cinemas.
The site works in Kazakh, Russian and English.

Architecture: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Security: [docs/security.md](docs/security.md).

## Demo components

| Component | Status | Where |
|---|---|---|
| 5+ functions | Works | Event catalog and calendar, booking with seat map, payment (sandbox), cancel, ticket transfer, reviews, cashback, password reset |
| Multi-language (KK / RU / EN) | Works | `src/i18n/`, `src/components/LanguageSwitcher.tsx` |
| Search | Works | `src/components/EventCatalog.tsx` |
| Admin panel | Works | `src/components/admin/` (open `#/admin`) |

## How to run

Tools: Node.js 20+, npm 10+, a Supabase project with all files from `supabase/migrations` run in order.

```bash
git clone https://github.com/ayozzzn/ticket-booking-system.git
cd ticket-booking-system

# 1. Backend (terminal 1)
cd backend
npm install
cp .env.example .env     # fill in SUPABASE_URL, SUPABASE_ANON_KEY, PAYMENT_DB_SECRET (see backend/README.md)
npm run dev              # http://localhost:3001/api/health -> {"status":"ok"}

# 2. Frontend (terminal 2, project root)
npm install
cp .env.example .env.local   # fill in VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
npm run dev                  # http://localhost:5173
```

Checks: `npm run build`, `npm run check:secrets`, `cd backend && npm test`, and the SQL files in `supabase/tests/` (run in Supabase SQL Editor).

Never commit `.env`, `.env.local` or `backend/.env`. Only the public anon key is used in the frontend; never use the `service_role` key.

## Admin Panel

Open `#/admin` (or click **Admin** in the site navigation). The admin UI supports:
- Admin sign-in through Supabase Auth and an `admin_users` allow-list.
- Dashboard totals and recent bookings.
- Create, edit and delete events.
- View ticket inventory and create ticket tiers.
- View recent booking records.

### Enable administrator access
1. Run `supabase/migrations/20261102180000_admin_panel.sql` in the Supabase SQL Editor after the other migrations.
2. In Supabase Dashboard, open Authentication → Users and create an administrator account.
3. Copy that user's UUID and run this SQL (replace the placeholder with the real UUID):
   `INSERT INTO public.admin_users (user_id) VALUES ('PASTE_AUTH_USER_UUID_HERE');`
4. Sign in at `#/admin` using that email and password.

The admin UI is not authorized by hiding a route: the database migration adds RLS policies so only users listed in `admin_users` can write events/ticket tiers or read bookings. Do not expose a Supabase `service_role` key in frontend code.

Note: event deletion is blocked by the database when bookings reference that event. Payment processing is not implemented; dashboard revenue is the sum of confirmed booking values, not verified payments.
