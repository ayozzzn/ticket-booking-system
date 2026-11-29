/*
# Ticket transfer: give a paid booking to another person

Run AFTER all previous migrations. Safe to run more than once.

Rules (enforced here, the website only mirrors them):
- Only a confirmed booking can be transferred, and only before the event / session starts.
- The whole booking moves (all its tickets and seats) to a new name and email.
- The booking gets a NEW code, so the old code stops working.
- One transfer per booking.
- A transferred booking cannot be cancelled: a refund would go to the original buyer's
  card, so neither side may trigger it.
- The new holder does not see how the original buyer paid.
- The new holder may have at most 10 tickets per event, the same limit as when buying.
- The new code goes ONLY to the new holder, by email. So the transfer functions need the
  backend secret (payment_settings 'backend_secret'): calling them from a browser is useless.

Who can transfer (through the backend):
- transfer_booking(code, email, new_name, new_email, lang, secret)   guests, same proof as cancellation
- transfer_my_booking(code, new_name, new_email, lang, secret)       the signed-in owner
Every transfer is recorded in booking_transfers (readable by admins only). It also remembers
whether the email went out; claim_transfer_emails() hands unsent ones to the backend again.
*/

BEGIN;

-- 1. Data ---------------------------------------------------------------------------------------
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS transferred_at timestamptz;

CREATE TABLE IF NOT EXISTS public.booking_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL UNIQUE REFERENCES public.bookings(id) ON DELETE CASCADE,
  old_code text NOT NULL,
  new_code text NOT NULL,
  from_name text NOT NULL,
  from_email text NOT NULL,
  from_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  to_name text NOT NULL,
  to_email text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.booking_transfers ADD COLUMN IF NOT EXISTS email_lang text NOT NULL DEFAULT 'ru';
ALTER TABLE public.booking_transfers ADD COLUMN IF NOT EXISTS email_sent_at timestamptz;
ALTER TABLE public.booking_transfers ADD COLUMN IF NOT EXISTS email_attempts integer NOT NULL DEFAULT 0;
-- The first send happens right after the transfer, so the retry job waits a little.
ALTER TABLE public.booking_transfers ADD COLUMN IF NOT EXISTS email_next_try_at timestamptz NOT NULL DEFAULT now() + interval '2 minutes';
ALTER TABLE public.booking_transfers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.booking_transfers FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.booking_transfers TO authenticated;
DROP POLICY IF EXISTS "admins_read_booking_transfers" ON public.booking_transfers;
CREATE POLICY "admins_read_booking_transfers" ON public.booking_transfers
  FOR SELECT TO authenticated USING (public.is_admin());

-- 2. Receipt: mark transferred bookings and hide the original buyer's payment --------------------
CREATE OR REPLACE FUNCTION public._booking_json(b public.bookings)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'booking_code', b.booking_code,
    'status', b.status,
    'cancelled_at', b.cancelled_at,
    'customer_name', b.customer_name,
    'customer_email', b.customer_email,
    'quantity', b.quantity,
    'total_cents', b.total_cents,
    'unit_price_cents', b.unit_price_cents,
    'total_kzt', b.total_kzt,
    'hold_expires_at', b.hold_expires_at,
    'created_at', b.created_at,
    'event_id', e.id,
    'event_title', e.title,
    'event_venue', coalesce(c.name, e.venue),
    'event_city', coalesce(c.city, e.city),
    'event_starts_at', coalesce(t.starts_at, e.starts_at),
    'tier_name', t.name,
    'hall', t.hall,
    'format', t.format,
    'cinema_address', c.address,
    'fares', b.fare_lines,
    'seating', t.seating,
    'seat_labels', to_jsonb(b.seat_labels),
    'transferred', b.transferred_at IS NOT NULL,
    'payment', CASE WHEN b.transferred_at IS NULL THEN (
      SELECT public._payment_json(p)
      FROM public.payments p
      WHERE p.booking_id = b.id
      ORDER BY (p.status = 'paid') DESC, p.created_at DESC
      LIMIT 1
    ) END,
    'refund_quote', CASE
      WHEN b.status = 'confirmed' AND b.transferred_at IS NULL AND pp.id IS NOT NULL THEN jsonb_build_object(
        'percent', public.refund_percent_for(coalesce(t.starts_at, e.starts_at)),
        'kzt', floor(pp.amount_kzt * public.refund_percent_for(coalesce(t.starts_at, e.starts_at)) / 100.0)::int)
      ELSE NULL END
  )
  FROM public.events e
  JOIN public.ticket_tiers t ON t.id = b.tier_id
  LEFT JOIN public.cinemas c ON c.id = t.cinema_id
  LEFT JOIN public.payments pp ON pp.booking_id = b.id AND pp.status = 'paid'
  WHERE e.id = b.event_id;
$$;

-- 3. Cancellation: same as before, plus "transferred bookings cannot be cancelled" ---------------
CREATE OR REPLACE FUNCTION public._cancel_booking_row(b public.bookings)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_starts timestamptz;
  v_pay public.payments;
  v_pct integer;
  v_refund integer;
BEGIN
  IF b.status = 'cancelled' THEN
    RAISE EXCEPTION 'This booking is already cancelled.';
  END IF;
  IF b.status = 'expired' THEN
    RAISE EXCEPTION 'This booking has already expired.';
  END IF;
  IF b.transferred_at IS NOT NULL THEN
    RAISE EXCEPTION 'A transferred ticket cannot be cancelled.';
  END IF;

  v_starts := public.tier_starts_at(b.tier_id);

  IF b.status = 'pending' THEN
    UPDATE public.ticket_tiers SET sold = sold - b.quantity WHERE id = b.tier_id;
    UPDATE public.bookings SET status = 'expired' WHERE id = b.id;
    UPDATE public.payments SET status = 'cancelled', updated_at = now()
      WHERE booking_id = b.id AND status IN ('awaiting', 'requires_action');
    RETURN;
  END IF;

  IF v_starts <= now() THEN
    RAISE EXCEPTION 'Bookings for events that already started cannot be cancelled.';
  END IF;

  UPDATE public.ticket_tiers SET sold = sold - b.quantity WHERE id = b.tier_id;
  UPDATE public.bookings SET status = 'cancelled', cancelled_at = now() WHERE id = b.id;

  SELECT * INTO v_pay FROM public.payments
  WHERE booking_id = b.id AND status = 'paid' FOR UPDATE;
  IF FOUND THEN
    v_pct := public.refund_percent_for(v_starts);
    v_refund := floor(v_pay.amount_kzt * v_pct / 100.0)::integer;
    UPDATE public.payments
    SET refund_percent = v_pct,
        refund_kzt = v_refund,
        refund_status = CASE WHEN v_refund > 0 THEN 'pending' ELSE 'none' END,
        updated_at = now()
    WHERE id = v_pay.id;
  END IF;
END;
$$;

-- 4. Transfer -------------------------------------------------------------------------------------
-- Earlier drafts of this file had versions without the secret: remove them.
DROP FUNCTION IF EXISTS public.transfer_booking(text, text, text, text);
DROP FUNCTION IF EXISTS public.transfer_my_booking(text, text, text);
DROP FUNCTION IF EXISTS public._transfer_booking_row(public.bookings, text, text);

-- What the backend needs to write the email. Contains the new code: never give it to a browser.
CREATE OR REPLACE FUNCTION public._transfer_mail(x public.booking_transfers)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'transfer_id', x.id,
    'lang', x.email_lang,
    'old_code', x.old_code,
    'booking_code', b.booking_code,
    'from_name', x.from_name,
    'to_name', x.to_name,
    'to_email', x.to_email,
    'receipt', public._booking_json(b)
  )
  FROM public.bookings b
  WHERE b.id = x.booking_id;
$$;

-- The caller must have locked the booking row (FOR UPDATE) and checked ownership.
CREATE OR REPLACE FUNCTION public._transfer_booking_row(b public.bookings, p_new_name text, p_new_email text, p_lang text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_name text := trim(coalesce(p_new_name, ''));
  v_email text := lower(trim(coalesce(p_new_email, '')));
  v_starts timestamptz;
  v_already integer;
  v_code text;
  v_transfer public.booking_transfers;
BEGIN
  IF b.status <> 'confirmed' THEN
    RAISE EXCEPTION 'Only a confirmed booking can be transferred.';
  END IF;
  IF b.transferred_at IS NOT NULL THEN
    RAISE EXCEPTION 'This ticket has already been transferred once.';
  END IF;
  v_starts := public.tier_starts_at(b.tier_id);
  IF v_starts <= now() THEN
    RAISE EXCEPTION 'This event has already started, so the ticket cannot be transferred.';
  END IF;
  IF length(v_name) = 0 OR length(v_name) > 120 THEN
    RAISE EXCEPTION 'Enter the name of the new ticket holder.';
  END IF;
  IF length(v_email) > 254 OR v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Please enter a valid email address.';
  END IF;
  IF v_email = lower(b.customer_email) THEN
    RAISE EXCEPTION 'Enter the email of another person.';
  END IF;

  -- Two transfers to the same person at the same moment must not both pass the limit check.
  PERFORM pg_advisory_xact_lock(hashtextextended(b.event_id::text || v_email, 0));
  SELECT coalesce(sum(quantity), 0) INTO v_already
  FROM public.bookings
  WHERE event_id = b.event_id AND customer_email = v_email AND status IN ('confirmed', 'pending');
  IF v_already + b.quantity > 10 THEN
    RAISE EXCEPTION 'This person would have more than 10 tickets for this event.';
  END IF;

  LOOP
    v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.bookings WHERE booking_code = v_code);
  END LOOP;

  INSERT INTO public.booking_transfers (
    booking_id, old_code, new_code, from_name, from_email, from_user_id, to_name, to_email, email_lang
  ) VALUES (
    b.id, b.booking_code, v_code, b.customer_name, b.customer_email, b.user_id, v_name, v_email,
    CASE WHEN p_lang IN ('ru', 'kk', 'en') THEN p_lang ELSE 'ru' END
  ) RETURNING * INTO v_transfer;

  -- user_id is cleared: the new holder sees the ticket in "My tickets" when signed in with this email.
  UPDATE public.bookings
  SET booking_code = v_code,
      customer_name = v_name,
      customer_email = v_email,
      user_id = NULL,
      transferred_at = now()
  WHERE id = b.id;

  RETURN public._transfer_mail(v_transfer);
END;
$$;

CREATE OR REPLACE FUNCTION public.transfer_booking(
  p_code text, p_email text, p_new_name text, p_new_email text, p_lang text, p_secret text
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_booking public.bookings;
BEGIN
  PERFORM public._require_backend(p_secret);
  SELECT * INTO v_booking FROM public.bookings
  WHERE booking_code = upper(trim(p_code))
    AND lower(customer_email) = lower(trim(p_email))
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No booking matches that code and email.';
  END IF;
  RETURN public._transfer_booking_row(v_booking, p_new_name, p_new_email, p_lang);
END;
$$;

CREATE OR REPLACE FUNCTION public.transfer_my_booking(
  p_code text, p_new_name text, p_new_email text, p_lang text, p_secret text
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_booking public.bookings;
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
BEGIN
  PERFORM public._require_backend(p_secret);
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Please log in to manage your bookings.';
  END IF;
  SELECT * INTO v_booking FROM public.bookings
  WHERE booking_code = upper(trim(p_code))
    AND (user_id = auth.uid() OR (user_id IS NULL AND customer_email = v_email))
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No booking with that code was found in your account.';
  END IF;
  RETURN public._transfer_booking_row(v_booking, p_new_name, p_new_email, p_lang);
END;
$$;

-- Emails that still have to go out. Claiming moves the next try 5 minutes ahead, so two
-- servers never send the same email at once. After 20 failures we stop.
CREATE OR REPLACE FUNCTION public.claim_transfer_emails(p_secret text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_result jsonb;
BEGIN
  PERFORM public._require_backend(p_secret);
  WITH due AS (
    SELECT x.id FROM public.booking_transfers x
    JOIN public.bookings b ON b.id = x.booking_id
    WHERE x.email_sent_at IS NULL AND x.email_attempts < 20 AND x.email_next_try_at <= now()
      AND b.status = 'confirmed' AND public.tier_starts_at(b.tier_id) > now()
    ORDER BY x.created_at
    LIMIT 10
    FOR UPDATE OF x SKIP LOCKED
  ), claimed AS (
    UPDATE public.booking_transfers x SET email_next_try_at = now() + interval '5 minutes'
    FROM due WHERE x.id = due.id
    RETURNING x.*
  )
  SELECT coalesce(jsonb_agg(public._transfer_mail(c::public.booking_transfers)), '[]'::jsonb)
  INTO v_result FROM claimed c;
  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_transfer_email(p_transfer_id uuid, p_sent boolean, p_secret text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  PERFORM public._require_backend(p_secret);
  UPDATE public.booking_transfers
  SET email_sent_at = CASE WHEN p_sent THEN now() ELSE email_sent_at END,
      email_attempts = email_attempts + 1,
      -- wait longer after every failure: 1, 4, 9, 16 ... at most 60 minutes
      email_next_try_at = now() + make_interval(mins => least((email_attempts + 1) * (email_attempts + 1), 60))
  WHERE id = p_transfer_id;
END;
$$;

-- 5. Permissions ----------------------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION
  public._booking_json(public.bookings),
  public._cancel_booking_row(public.bookings),
  public._transfer_mail(public.booking_transfers),
  public._transfer_booking_row(public.bookings, text, text, text)
FROM PUBLIC, anon, authenticated;
-- The backend calls these with the anon key (or the user's token); each one checks the secret inside.
REVOKE EXECUTE ON FUNCTION
  public.transfer_booking(text, text, text, text, text, text),
  public.claim_transfer_emails(text),
  public.record_transfer_email(uuid, boolean, text)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  public.transfer_booking(text, text, text, text, text, text),
  public.claim_transfer_emails(text),
  public.record_transfer_email(uuid, boolean, text)
TO anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.transfer_my_booking(text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.transfer_my_booking(text, text, text, text, text) TO authenticated;

COMMIT;
