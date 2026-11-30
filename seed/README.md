# Demo data

Sample data so the site is not empty on a new database. The events, venues, times and prices are made up for the demo.

Run these files in the Supabase SQL Editor **after** all files in `supabase/migrations/`, in this order:

| File | What it adds |
|---|---|
| `01_calendar_demo_events.sql` | 18 events from November 2026 to January 2027 (concerts, cinema, theatre, sport) with ticket types, so the date strip on the home page has something on most days |
| `02_cinema_demo_sessions.sql` | For every Cinema event: sessions for the next 7 days in Almaty cinemas, 3 per day, with an 8 × 12 seat map and Adult / Student / Child tickets |

Both files are safe to run more than once: fixed IDs with `ON CONFLICT DO NOTHING`, and a movie that already has sessions is skipped.

The first migration (`supabase/migrations/20261101171058_create_ticket_booking_system.sql`) also adds a few starter events, and `20261123120000_cinema_sessions.sql` adds 9 Almaty cinemas, because other tables refer to them.

Real events, sessions and cinemas are added in the admin panel. Demo data can be edited or deleted there too.
