BEGIN;
ALTER TABLE public.payments ADD COLUMN cashback_kzt integer NOT NULL DEFAULT 0 CHECK (cashback_kzt >= 0), ADD COLUMN cashback_user_id uuid REFERENCES auth.users(id);
ALTER TABLE public.cashback_history DROP CONSTRAINT IF EXISTS cashback_history_kind_check, DROP CONSTRAINT IF EXISTS cashback_history_check;
ALTER TABLE public.cashback_history ADD CHECK (kind IN ('earned','reversed','spent','restored')), ADD CHECK ((kind IN ('earned','restored') AND amount_kzt > 0) OR (kind IN ('spent','reversed') AND amount_kzt < 0));
CREATE OR REPLACE FUNCTION public._payment_json(p public.payments)
RETURNS jsonb
LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE WHEN p.id IS NULL THEN NULL ELSE jsonb_build_object(
    'id', p.id,
    'method', p.method,
    'status', p.status,
    'amount_kzt', p.amount_kzt,
    'cashback_kzt', p.cashback_kzt,
    'card_brand', p.card_brand,
    'card_last4', p.card_last4,
    'failure_reason', p.failure_reason,
    'paid_at', p.paid_at,
    'refund_percent', p.refund_percent,
    'refund_kzt', p.refund_kzt,
    'refund_status', p.refund_status,
    'refunded_at', p.refunded_at
  ) END;
$$;

CREATE OR REPLACE FUNCTION public.confirm_payment(
  p_payment_id uuid,
  p_provider_ref text,
  p_amount_kzt integer,
  p_secret text
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_pay public.payments;
  v_booking public.bookings;
  v_tier public.ticket_tiers;
  v_starts timestamptz;
  v_refund_all boolean := false;
  v_seat_ids uuid[];
  v_seats_ok boolean := true;
BEGIN
  PERFORM public._require_backend(p_secret);

  SELECT * INTO v_pay FROM public.payments WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment not found.';
  END IF;

  SELECT * INTO v_booking FROM public.bookings WHERE id = v_pay.booking_id FOR UPDATE;

  IF v_pay.status = 'paid' THEN
    RETURN public._booking_json(v_booking);
  END IF;
  IF p_amount_kzt IS DISTINCT FROM v_pay.amount_kzt THEN
    RAISE EXCEPTION 'Paid amount does not match the order.';
  END IF;

  IF v_pay.cashback_kzt > 0 AND v_pay.status NOT IN ('awaiting','requires_action') THEN
    RAISE EXCEPTION 'Cashback payment is no longer active.';
  END IF;
  IF v_pay.cashback_kzt > 0 THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(v_pay.cashback_user_id::text,0));
  END IF;
  IF v_booking.status = 'pending' THEN
    UPDATE public.bookings SET status = 'confirmed', hold_expires_at = NULL WHERE id = v_booking.id;

  ELSIF v_booking.status = 'expired' THEN
    -- The money arrived after the hold was released: take the tickets back if they are still free.
    SELECT * INTO v_tier FROM public.ticket_tiers WHERE id = v_booking.tier_id FOR UPDATE;
    v_starts := public.tier_starts_at(v_booking.tier_id);
    IF cardinality(v_booking.seat_labels) > 0 THEN
      -- Seat booking: the same seats must still be free, otherwise the money goes back.
      SELECT array_agg(s.id) INTO v_seat_ids
      FROM public.seats s
      WHERE s.tier_id = v_booking.tier_id
        AND (s.row_label || s.seat_no::text) = ANY (v_booking.seat_labels)
        AND NOT s.blocked
        AND NOT EXISTS (SELECT 1 FROM public.booking_seats bs WHERE bs.seat_id = s.id);
      v_seats_ok := coalesce(cardinality(v_seat_ids), 0) = v_booking.quantity;
    END IF;

    IF v_starts > now() AND v_tier.capacity - v_tier.sold >= v_booking.quantity AND v_seats_ok THEN
      IF v_seat_ids IS NOT NULL THEN
        INSERT INTO public.booking_seats (seat_id, booking_id)
        SELECT x, v_booking.id FROM unnest(v_seat_ids) AS x;
      END IF;
      UPDATE public.ticket_tiers SET sold = sold + v_booking.quantity WHERE id = v_tier.id;
      UPDATE public.bookings SET status = 'confirmed', hold_expires_at = NULL WHERE id = v_booking.id;
    ELSE
      v_refund_all := true;
    END IF;

  ELSE
    -- already confirmed by another payment, or cancelled: give the money back
    v_refund_all := true;
  END IF;

  UPDATE public.payments
  SET status = 'paid',
      paid_at = now(),
      updated_at = now(),
      failure_reason = NULL,
      provider_ref = coalesce(p_provider_ref, provider_ref),
      refund_percent = CASE WHEN v_refund_all THEN 100 ELSE refund_percent END,
      refund_kzt = CASE WHEN v_refund_all THEN amount_kzt ELSE refund_kzt END,
      refund_status = CASE WHEN v_refund_all AND amount_kzt > 0 THEN 'pending' ELSE refund_status END
  WHERE id = v_pay.id;

  SELECT * INTO v_booking FROM public.bookings WHERE id = v_booking.id;
  RETURN public._booking_json(v_booking);
END;
$$;

CREATE OR REPLACE FUNCTION public.create_payment_with_cashback(p_code text, p_email text, p_method text, p_secret text, p_user uuid, p_cashback integer)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_booking public.bookings;
  v_pay public.payments;
BEGIN
  PERFORM public._require_backend(p_secret);
  IF p_method IS NULL OR p_method NOT IN ('card', 'kaspi_qr', 'halyk_qr') THEN
    RAISE EXCEPTION 'Unknown payment method.';
  END IF;

  PERFORM public.release_expired_holds();

  SELECT * INTO v_booking FROM public.bookings
  WHERE booking_code = upper(trim(p_code)) AND lower(customer_email) = lower(trim(p_email))
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No booking matches that code and email.';
  END IF;
  IF v_booking.status = 'confirmed' THEN
    RAISE EXCEPTION 'This booking is already paid.';
  END IF;
  IF v_booking.status <> 'pending' THEN
    RAISE EXCEPTION 'Your reservation expired. Please choose your tickets again.';
  END IF;

  -- A new attempt replaces the one in progress (for example when the customer switches method).
  UPDATE public.payments SET status = 'cancelled', updated_at = now()
  WHERE booking_id = v_booking.id AND status IN ('awaiting', 'requires_action');

  IF p_cashback IS NULL OR p_cashback < 0 OR p_cashback > v_booking.total_kzt THEN
    RAISE EXCEPTION 'Invalid cashback amount.';
  END IF;
  IF p_cashback > 0 THEN
    IF p_user IS NULL OR v_booking.user_id IS DISTINCT FROM p_user THEN RAISE EXCEPTION 'Not allowed.'; END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(p_user::text, 0));
    IF p_cashback > (SELECT coalesce(sum(amount_kzt),0) FROM public.cashback_history WHERE user_id=p_user)
      - (SELECT coalesce(sum(cashback_kzt),0) FROM public.payments WHERE cashback_user_id=p_user AND status IN ('awaiting','requires_action')) THEN
      RAISE EXCEPTION 'Insufficient cashback balance.';
    END IF;
  END IF;
  -- Give the customer a little time to finish, but never hold tickets longer than 20 minutes.
  UPDATE public.bookings
  SET hold_expires_at = LEAST(created_at + interval '20 minutes',
                              GREATEST(hold_expires_at, now() + interval '5 minutes'))
  WHERE id = v_booking.id
  RETURNING * INTO v_booking;

  INSERT INTO public.payments (booking_id, method, amount_kzt, cashback_kzt, cashback_user_id)
  VALUES (v_booking.id, p_method, v_booking.total_kzt - p_cashback, p_cashback, CASE WHEN p_cashback > 0 THEN p_user END)
  RETURNING * INTO v_pay;

  IF v_pay.amount_kzt = 0 AND p_cashback > 0 THEN
    PERFORM public.confirm_payment(v_pay.id, 'cashback', 0, p_secret);
    SELECT * INTO v_pay FROM public.payments WHERE id=v_pay.id;
  END IF;
  RETURN public._payment_json(v_pay)
         || jsonb_build_object('hold_expires_at', v_booking.hold_expires_at);
END;
$$;

CREATE OR REPLACE FUNCTION public.record_payment_cashback() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_user uuid;
  v_code text;
  v_earned integer;
  v_reversal integer;
BEGIN
  IF NEW.cashback_user_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.cashback_user_id::text,0));
  END IF;
  IF NEW.status = 'paid' AND OLD.status IS DISTINCT FROM 'paid' AND NEW.cashback_kzt > 0 THEN
    INSERT INTO public.cashback_history(payment_id,user_id,booking_code,kind,amount_kzt)
    SELECT NEW.id,NEW.cashback_user_id,b.booking_code,'spent',-NEW.cashback_kzt FROM public.bookings b WHERE b.id=NEW.booking_id
    ON CONFLICT DO NOTHING;
  END IF;
  IF NEW.cashback_kzt > 0 AND NEW.refund_percent > 0 AND NEW.status='paid' AND
     (NEW.refund_status='refunded' OR NEW.refund_kzt=0) THEN
    INSERT INTO public.cashback_history(payment_id,user_id,booking_code,kind,amount_kzt)
    SELECT NEW.id,NEW.cashback_user_id,b.booking_code,'restored',floor(NEW.cashback_kzt * NEW.refund_percent / 100.0)::int
    FROM public.bookings b WHERE b.id=NEW.booking_id AND floor(NEW.cashback_kzt * NEW.refund_percent / 100.0)>0
    ON CONFLICT DO NOTHING;
  END IF;
  IF NEW.status = 'paid' AND OLD.status IS DISTINCT FROM 'paid' AND NEW.amount_kzt >= 10 THEN
    SELECT b.user_id, b.booking_code INTO v_user, v_code FROM public.bookings b WHERE b.id = NEW.booking_id;
    IF v_user IS NOT NULL THEN
      PERFORM pg_advisory_xact_lock(hashtextextended(v_user::text,0));
      INSERT INTO public.cashback_history(payment_id,user_id,booking_code,kind,amount_kzt)
      VALUES (NEW.id,v_user,v_code,'earned',NEW.amount_kzt / 10)
      ON CONFLICT (payment_id,kind) DO NOTHING;
    END IF;
  END IF;
  IF NEW.refund_status = 'refunded' AND OLD.refund_status IS DISTINCT FROM 'refunded' THEN
    SELECT h.user_id,h.booking_code,h.amount_kzt INTO v_user,v_code,v_earned
      FROM public.cashback_history h WHERE h.payment_id = NEW.id AND h.kind = 'earned';
    IF FOUND THEN
      PERFORM pg_advisory_xact_lock(hashtextextended(v_user::text,0));
      v_reversal := v_earned - (NEW.amount_kzt - NEW.refund_kzt) / 10;
      IF v_reversal > 0 THEN
        INSERT INTO public.cashback_history(payment_id,user_id,booking_code,kind,amount_kzt)
        VALUES (NEW.id,v_user,v_code,'reversed',-v_reversal)
        ON CONFLICT (payment_id,kind) DO NOTHING;
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_my_cashback() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT jsonb_build_object(
   'balance', (SELECT coalesce(sum(h.amount_kzt),0) FROM public.cashback_history h WHERE h.user_id = auth.uid()),
   'available', greatest(0,(SELECT coalesce(sum(h.amount_kzt),0) FROM public.cashback_history h WHERE h.user_id=auth.uid()) - (SELECT coalesce(sum(cashback_kzt),0) FROM public.payments WHERE cashback_user_id=auth.uid() AND status IN ('awaiting','requires_action'))),
   'history', (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC, x.payment_id, x.kind),'[]'::jsonb)
      FROM (SELECT payment_id, booking_code, kind, amount_kzt, created_at FROM public.cashback_history
            WHERE user_id = auth.uid() ORDER BY created_at DESC, payment_id, kind LIMIT 50) x)
 );
$$;
DROP TRIGGER payment_cashback ON public.payments;
CREATE TRIGGER payment_cashback AFTER UPDATE OF status, refund_status, refund_percent ON public.payments FOR EACH ROW EXECUTE FUNCTION public.record_payment_cashback();
REVOKE ALL ON FUNCTION public.create_payment_with_cashback(text,text,text,text,uuid,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_payment_with_cashback(text,text,text,text,uuid,integer) TO anon, authenticated;
COMMIT;
