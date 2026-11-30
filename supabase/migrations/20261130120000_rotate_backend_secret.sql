/*
# Rotate the backend payment secret (Architecture & Security, Team 6)

## Why
The value of payment_settings.backend_secret was once committed to git (backend/.env.example in
commit f75cac0, removed later in d65f81e). A value that was pushed to a public repository stays in
the git history, so it must be treated as known to everybody. With it, anyone who has the public
anon key could call create_payment / confirm_payment / complete_refund directly and mark a booking
as paid without paying.

## What this file does
Creates a NEW random secret inside the database. The new value is never printed or written to git.
Old value stops working immediately.

## Run order (do all steps together, the payment backend is down between step 1 and 3)
1. Run this file in Supabase → SQL Editor.
2. Read the new value (only a project owner can do this):
     SELECT value FROM public.payment_settings WHERE key = 'backend_secret';
3. Put it into PAYMENT_DB_SECRET on the backend host (Render → Environment) and in your local
   backend/.env, then redeploy / restart the backend.
4. Check: GET /api/health is ok and a sandbox payment completes.
*/

UPDATE public.payment_settings
SET value = replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
WHERE key = 'backend_secret';

-- Make sure nobody except the owner (and SECURITY DEFINER functions) can read it.
REVOKE ALL ON public.payment_settings FROM PUBLIC, anon, authenticated;
