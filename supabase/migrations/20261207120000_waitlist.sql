/*
  # Waitlist: "Notify me" when sold-out tickets come back

  A ticket type (or a movie session) can be sold out, but tickets often come back:
  a booking is cancelled, or a hold is not paid within 10 minutes and expires.

  1. Table `waitlist`: email (and the user, if logged in) waiting for one ticket type / session.
     One active entry per email and ticket type. Nobody reads it from the browser; admins can read it.
  2. `join_waitlist(...)`: adds an entry. Only while the ticket type is sold out and the event is in the future.
  3. Triggers: when a booking becomes cancelled / expired, or an admin adds capacity,
     all waiting entries of that ticket type are marked `seats_back_at`.
  4. `claim_waitlist_emails` / `record_waitlist_email`: the backend takes the marked entries
     (only if tickets are really free at that moment) and sends one email per entry, with retries.
     Same pattern as the ticket transfer emails.

  The functions with p_secret check the backend secret (payment_settings 'backend_secret'),
  so calling them from a browser is useless.
*/

BEGIN;

-- 1. Table ---------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.waitlist (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tier_id           uuid NOT NULL REFERENCES public.ticket_tiers(id) ON DELETE CASCADE,
  email             text NOT NULL CHECK (char_length(email) BETWEEN 3 AND 254),
  user_id           uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  email_lang        text NOT NULL DEFAULT 'ru' CHECK (email_lang IN ('ru', 'kk', 'en')),
  created_at        timestamptz NOT NULL DEFAULT now(),
  seats_back_at     timestamptz,                      -- set by the triggers below
  email_sent_at     timestamptz,                      -- the entry is finished once the email went out
  email_attempts    integer NOT NULL DEFAULT 0,
  email_next_try_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS waitlist_one_active_entry
  ON public.waitlist (tier_id, lower(email)) WHERE email_sent_at IS NULL;
CREATE INDEX IF NOT EXISTS waitlist_ready
  ON public.waitlist (tier_id) WHERE email_sent_at IS NULL AND seats_back_at IS NOT NULL;

ALTER TABLE public.waitlist ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.waitlist FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.waitlist TO authenticated;
DROP POLICY IF EXISTS "admins_read_waitlist" ON public.waitlist;
CREATE POLICY "admins_read_waitlist" ON public.waitlist
  FOR SELECT TO authenticated USING (public.is_admin());

-- 2. Join ----------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.join_waitlist(
  p_tier_id uuid, p_email text, p_lang text, p_user_id uuid, p_secret text
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_tier  public.ticket_tiers;
  v_id    uuid;
BEGIN
  PERFORM public._require_backend(p_secret);

  IF v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' OR char_length(v_email) > 254 THEN
    RAISE EXCEPTION 'Please enter a valid email.';
  END IF;

  PERFORM public.release_expired_holds();   -- so "sold out" is up to date

  SELECT * INTO v_tier FROM public.ticket_tiers WHERE id = p_tier_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ticket type not found.';
  END IF;
  IF public.tier_starts_at(v_tier.id) <= now() THEN
    RAISE EXCEPTION 'This event has already started.';
  END IF;
  IF v_tier.capacity - v_tier.sold > 0 THEN
    RAISE EXCEPTION 'Tickets are available now. You can buy them right away.';
  END IF;
  IF (SELECT count(*) FROM public.waitlist WHERE lower(email) = v_email AND email_sent_at IS NULL) >= 20 THEN
    RAISE EXCEPTION 'You are already waiting for too many events.';
  END IF;

  INSERT INTO public.waitlist (tier_id, email, user_id, email_lang)
  VALUES (v_tier.id, v_email, p_user_id, CASE WHEN p_lang IN ('ru', 'kk', 'en') THEN p_lang ELSE 'ru' END)
  ON CONFLICT (tier_id, lower(email)) WHERE email_sent_at IS NULL DO NOTHING
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('joined', true, 'already_waiting', v_id IS NULL);
END;
$$;

-- 3. Triggers: tickets came back -----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._waitlist_mark_tier(p_tier_id uuid)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public
AS $$
  UPDATE public.waitlist
  SET seats_back_at = coalesce(seats_back_at, now()),
      email_next_try_at = least(email_next_try_at, now())
  WHERE tier_id = p_tier_id AND email_sent_at IS NULL;
$$;

CREATE OR REPLACE FUNCTION public._waitlist_on_booking_released()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  PERFORM public._waitlist_mark_tier(NEW.tier_id);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS waitlist_on_booking_released ON public.bookings;
CREATE TRIGGER waitlist_on_booking_released
  AFTER UPDATE OF status ON public.bookings
  FOR EACH ROW
  WHEN (OLD.status IN ('pending', 'confirmed') AND NEW.status IN ('cancelled', 'expired'))
  EXECUTE FUNCTION public._waitlist_on_booking_released();

CREATE OR REPLACE FUNCTION public._waitlist_on_capacity_added()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  PERFORM public._waitlist_mark_tier(NEW.id);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS waitlist_on_capacity_added ON public.ticket_tiers;
CREATE TRIGGER waitlist_on_capacity_added
  AFTER UPDATE OF capacity ON public.ticket_tiers
  FOR EACH ROW
  WHEN (NEW.capacity > OLD.capacity)
  EXECUTE FUNCTION public._waitlist_on_capacity_added();

-- 4. Emails for the backend ----------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._waitlist_mail(w public.waitlist)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'waitlist_id', w.id,
    'lang', w.email_lang,
    'to_email', w.email,
    'event_id', e.id,
    'event_title', e.title,
    'event_starts_at', public.tier_starts_at(t.id),
    'event_venue', coalesce(c.name, e.venue),
    'event_address', coalesce(c.address, e.venue_address),
    'event_city', coalesce(c.city, e.city),
    'tier_name', t.name,
    'hall', t.hall,
    'format', t.format,
    'is_session', t.starts_at IS NOT NULL,
    'tickets_left', greatest(t.capacity - t.sold, 0)
  )
  FROM public.ticket_tiers t
  JOIN public.events e ON e.id = t.event_id
  LEFT JOIN public.cinemas c ON c.id = t.cinema_id
  WHERE t.id = w.tier_id;
$$;

CREATE OR REPLACE FUNCTION public.claim_waitlist_emails(p_secret text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_result jsonb;
BEGIN
  PERFORM public._require_backend(p_secret);
  PERFORM public.release_expired_holds();
  WITH due AS (
    SELECT w.id FROM public.waitlist w
    JOIN public.ticket_tiers t ON t.id = w.tier_id
    WHERE w.email_sent_at IS NULL
      AND w.seats_back_at IS NOT NULL
      AND w.email_attempts < 10
      AND w.email_next_try_at <= now()
      AND t.capacity - t.sold > 0                 -- tickets are really free right now
      AND public.tier_starts_at(t.id) > now()
    ORDER BY w.created_at
    LIMIT 20
    FOR UPDATE OF w SKIP LOCKED
  ), claimed AS (
    UPDATE public.waitlist w SET email_next_try_at = now() + interval '5 minutes'
    FROM due WHERE w.id = due.id
    RETURNING w.*
  )
  SELECT coalesce(jsonb_agg(public._waitlist_mail(c::public.waitlist)), '[]'::jsonb)
  INTO v_result FROM claimed c;
  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_waitlist_email(p_waitlist_id uuid, p_sent boolean, p_secret text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  PERFORM public._require_backend(p_secret);
  UPDATE public.waitlist
  SET email_sent_at = CASE WHEN p_sent THEN now() ELSE email_sent_at END,
      email_attempts = email_attempts + 1,
      -- wait longer after every failure: 1, 4, 9, 16 ... at most 60 minutes
      email_next_try_at = now() + make_interval(mins => least((email_attempts + 1) * (email_attempts + 1), 60))
  WHERE id = p_waitlist_id;
END;
$$;

-- 5. Permissions ---------------------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION
  public._waitlist_mark_tier(uuid),
  public._waitlist_on_booking_released(),
  public._waitlist_on_capacity_added(),
  public._waitlist_mail(public.waitlist)
FROM PUBLIC, anon, authenticated;
-- The backend calls these with the anon key; each one checks the secret inside.
REVOKE EXECUTE ON FUNCTION
  public.join_waitlist(uuid, text, text, uuid, text),
  public.claim_waitlist_emails(text),
  public.record_waitlist_email(uuid, boolean, text)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  public.join_waitlist(uuid, text, text, uuid, text),
  public.claim_waitlist_emails(text),
  public.record_waitlist_email(uuid, boolean, text)
TO anon, authenticated;

COMMIT;
