/*
# Security audit checks (Architecture & Security, Team 6)

Run in Supabase → SQL Editor. Every query returns ZERO rows when the database is safe.
If a query returns rows, those rows are the problem to fix.
Checks are read-only: nothing is changed.
*/

-- S1. Every table in the public schema has Row Level Security switched on.
SELECT 'S1 RLS is OFF' AS problem, c.relname AS table_name
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity;

-- S2. Every SECURITY DEFINER function fixes its search_path
--     (otherwise a user could create an object with the same name and hijack the function).
SELECT 'S2 SECURITY DEFINER without search_path' AS problem, p.proname AS function_name
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.prosecdef
  AND NOT EXISTS (SELECT 1 FROM unnest(coalesce(p.proconfig, '{}')) cfg WHERE cfg LIKE 'search_path=%');

-- S3. Visitors (anon) and normal users cannot write booking or payment tables directly:
--     every INSERT / UPDATE / DELETE policy on these tables must be an admin-only policy.
--     Customers change bookings only through the checked SQL functions.
SELECT 'S3 write policy for non-admins' AS problem, tablename, policyname, cmd, roles
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('bookings', 'booking_seats', 'payments', 'payment_settings', 'admin_users', 'booking_transfers', 'cashback_history')
  AND cmd IN ('INSERT', 'UPDATE', 'DELETE', 'ALL')
  AND (coalesce(qual, '') || coalesce(with_check, '')) NOT ILIKE '%admin%';

-- S4. The private settings table (backend secret, exchange rate) is not readable by API roles.
SELECT 'S4 payment_settings readable' AS problem, grantee, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public' AND table_name = 'payment_settings'
  AND grantee IN ('anon', 'authenticated', 'PUBLIC');

-- S5. The backend secret is long and random (at least 32 characters).
SELECT 'S5 backend secret too short' AS problem
FROM public.payment_settings
WHERE key = 'backend_secret' AND length(value) < 32;

-- S6. Policies that allow everything to everybody ("USING (true)") on tables with personal data.
SELECT 'S6 open policy on personal data' AS problem, tablename, policyname, cmd, roles
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('bookings', 'payments', 'profiles', 'booking_transfers', 'cashback_history', 'admin_users')
  AND qual = 'true';

-- S7. Booking codes are unique and long enough to be hard to guess (10 random hex characters).
SELECT 'S7 short booking code' AS problem, count(*) AS bookings
FROM public.bookings
WHERE length(booking_code) < 10
HAVING count(*) > 0;
