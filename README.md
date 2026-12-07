# Kesh: ticket booking system

| | |
|---|---|
| Lecture time | Monday 16:00-19:00 (INFT3107 Basics of Information Systems) |
| Group | 6, Ticket Booking System |
| Team number | 6 |
| Project name | Kesh |
| Live site | https://kesh-ruddy.vercel.app |

| Student ID | GitHub username | Main area | My contribution |
|---|---|---|---|
| 24B031603 | [ayozzzn](https://github.com/ayozzzn) | Data & Database | Database schema and migrations, DB tests, booking and cancellation with refunds, payments (card, Kaspi QR, Halyk QR), cinemas and sessions with ticket types, events calendar, reviews, three languages |
| 24B031746 | [Aiaulym-E](https://github.com/Aiaulym-E) | Application & Development | Registration, login, my tickets, movie trailers, feedback filters and admin feedback tab, app version display |
| 24B032122 | [ailmwxz](https://github.com/ailmwxz) | Systems Analysis & Requirements | Use-case, activity, sequence, ER and system architecture diagrams; Express backend integration; feedback system; 10% cashback |
| 24B032071 | [turarbekova-dinara](https://github.com/turarbekova-dinara) | Architecture & Security | Architecture and security documentation, security tests, secret scan and CI check, env-based config, seat selection, password reset by email, price filter on the home page |
| 24B032124 | [ElypMakpal ](https://github.com/ElypMakpal)| Testing, Analytics & Integration | Ticket transfer with email delivery, PDF ticket download, 2GIS location button, event detail page fixes

## What the system does

Kesh is a website for buying tickets to concerts, cinema, theatre and sport events in Kazakhstan.
A visitor finds an event (search, category, date strip on the home page), chooses tickets or exact seats
on a seat map, pays by card, Kaspi QR or Halyk QR (test mode, no real money) and gets a ticket with a code.
For movies the visitor picks a cinema in Almaty and a session, and each seat can be an Adult, Student or Child ticket.
Registered users see their tickets, cancel them (refund depends on how long before the event),
transfer them by email, write reviews with stars and emoji, and get 10% cashback.
When tickets are sold out, a visitor can press **Notify me** and gets an email when tickets come back.
Admins manage events, movie sessions, cinemas, ticket types, bookings and feedback.
The site works in Kazakh, Russian and English.

## Demo components

| Component | Status | Where |
|---|---|---|
| 5+ functions | Works | Event catalog with date strip, booking with seat map, payment (test mode), cancel with refund, movie sessions with ticket types, ticket transfer, reviews, cashback, password reset, waitlist (Notify me) |
| Multi-language (KK / RU / EN) | Works | `src/i18n/`, switch in the header: `src/components/LanguageSwitcher.tsx` |
| Search | Works | Search box, category, cinema and price filters (Free, up to 5 000 / 10 000 / 20 000 ₸) on the home page: `src/components/EventCatalog.tsx`, `src/lib/price.ts` |
| Admin panel | Works | `src/components/admin/`, the **Admin** link appears in the header for admin accounts |

## How to run

Tools: Node.js 20+, npm 10+, a Supabase project.

1. **Database.** In the Supabase SQL Editor run every file from `supabase/migrations/` in name order,
   then the demo data from `seed/` (see [seed/README.md](seed/README.md)).
2. **Backend and frontend:**

```bash
git clone https://github.com/ayozzzn/ticket-booking-system.git
cd ticket-booking-system

# Backend (terminal 1)
cd backend
npm install
cp .env.example .env     # fill in SUPABASE_URL, SUPABASE_ANON_KEY, PAYMENT_DB_SECRET (see backend/README.md)
npm run dev              # http://localhost:3001/api/health -> {"status":"ok"}

# Frontend (terminal 2, project root)
npm install
cp .env.example .env.local   # fill in VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
npm run dev                  # http://localhost:5173
```

`PAYMENT_DB_SECRET` comes from the database: `SELECT value FROM payment_settings WHERE key = 'backend_secret';`

Checks: `npm run build`, `npm run check:secrets`, `cd backend && npm test`, and the SQL files in `supabase/tests/` (run in the Supabase SQL Editor).

Deploy: frontend on Vercel (`VITE_API_BASE_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`),
backend on Render (the variables from `backend/.env.example`).

Never commit `.env`, `.env.local` or `backend/.env`. Only the public anon key is used in the frontend; never use the `service_role` key.

## Repository

| Folder / file | What is inside |
|---|---|
| `src/` | Frontend: React + TypeScript + Vite + Tailwind |
| `backend/` | Express API: bookings, payments, refunds, reviews, ticket transfer, waitlist ([backend/README.md](backend/README.md)) |
| `supabase/migrations/` | Database: tables, RLS rules, SQL functions |
| `supabase/tests/` | SQL checks for the database |
| `seed/` | Demo data |
| `docs/` | Documentation and diagrams (below) |
| `.env.example`, `backend/.env.example` | Settings without real values |
| `AI_USAGE.md` | How each of us used AI |

## Documentation

- Architecture: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), diagram [docs/architecture.png](docs/architecture.png)
- Security: [docs/security.md](docs/security.md)
- Database: [docs/DATABASE.md](docs/DATABASE.md)
- Use-case diagram: [docs/use-case-diagram.png](docs/use-case-diagram.png), [docs/IMG_8918.jpeg](docs/IMG_8918.jpeg)
- System architecture diagram: [docs/IMG_8920.jpeg](docs/IMG_8920.jpeg)
- ER diagram: [docs/IMG_8921.jpeg](docs/IMG_8921.jpeg)
- Activity diagram: [docs/activity-diagram.png](docs/activity-diagram.png)
- Sequence diagram: [docs/sequence-diagram.png](docs/sequence-diagram.png)

## Admin panel

Admins log in like normal users (Log in in the header). If the account is in the `admin_users` table,
an **Admin** link appears in the header. Tabs:

- **Overview**: totals and recent bookings.
- **Calendar**: events by day, add an event on a chosen date.
- **Events**: create, edit and delete events (age rating, duration, trailer).
- **Sessions**: movie sessions: movie, cinema, days, times, hall, format, seat map and Adult / Student / Child prices.
- **Cinemas**: Almaty cinemas (add, edit, hide).
- **Ticket types**: ticket types for concerts and other events (Standard, VIP...).
- **Bookings**: all bookings with status.
- **Feedback**: feedback from users about the site.

### Make an account an admin
1. Sign up on the site with the admin email.
2. In Supabase open Authentication → Users and copy that user's UUID.
3. Run in the SQL Editor (replace the placeholder):
   `INSERT INTO public.admin_users (user_id) VALUES ('PASTE_AUTH_USER_UUID_HERE');`
4. Log in again: the **Admin** link appears.

Access is not protected by hiding a link: RLS rules in the database let only users from `admin_users` change events, sessions and cinemas or read all bookings.

Payments run in test mode (`PAYMENT_MODE=sandbox`) with test cards and QR codes; no real money is charged.
An event that has bookings cannot be deleted.
