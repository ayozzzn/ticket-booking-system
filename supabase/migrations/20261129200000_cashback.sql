BEGIN;
CREATE TABLE IF NOT EXISTS public.cashback_history (
  payment_id uuid NOT NULL REFERENCES public.payments(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  booking_code text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('earned','reversed')),
  amount_kzt integer NOT NULL CHECK ((kind = 'earned' AND amount_kzt > 0) OR (kind = 'reversed' AND amount_kzt < 0)),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (payment_id, kind)
);
CREATE INDEX IF NOT EXISTS cashback_history_user_idx ON public.cashback_history(user_id, created_at DESC);
ALTER TABLE public.cashback_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cashback_history FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.cashback_history TO authenticated;
DROP POLICY IF EXISTS cashback_own_history ON public.cashback_history;
CREATE POLICY cashback_own_history ON public.cashback_history FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

CREATE OR REPLACE FUNCTION public.record_payment_cashback() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_user uuid;
  v_code text;
  v_earned integer;
  v_reversal integer;
BEGIN
  IF NEW.status = 'paid' AND OLD.status IS DISTINCT FROM 'paid' AND NEW.amount_kzt >= 10 THEN
    SELECT b.user_id, b.booking_code INTO v_user, v_code FROM public.bookings b WHERE b.id = NEW.booking_id;
    IF v_user IS NOT NULL THEN
      INSERT INTO public.cashback_history(payment_id,user_id,booking_code,kind,amount_kzt)
      VALUES (NEW.id,v_user,v_code,'earned',NEW.amount_kzt / 10)
      ON CONFLICT (payment_id,kind) DO NOTHING;
    END IF;
  END IF;
  IF NEW.refund_status = 'refunded' AND OLD.refund_status IS DISTINCT FROM 'refunded' THEN
    SELECT h.user_id,h.booking_code,h.amount_kzt INTO v_user,v_code,v_earned
      FROM public.cashback_history h WHERE h.payment_id = NEW.id AND h.kind = 'earned';
    IF FOUND THEN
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
REVOKE ALL ON FUNCTION public.record_payment_cashback() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS payment_cashback ON public.payments;
CREATE TRIGGER payment_cashback AFTER UPDATE OF status, refund_status ON public.payments
FOR EACH ROW EXECUTE FUNCTION public.record_payment_cashback();

-- One snapshot: full balance, latest 50 entries. RLS and explicit owner filter.
CREATE OR REPLACE FUNCTION public.get_my_cashback() RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
 SELECT jsonb_build_object(
   'balance', (SELECT coalesce(sum(h.amount_kzt),0) FROM public.cashback_history h WHERE h.user_id = auth.uid()),
   'history', (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC, x.payment_id, x.kind),'[]'::jsonb)
      FROM (SELECT payment_id, booking_code, kind, amount_kzt, created_at FROM public.cashback_history
            WHERE user_id = auth.uid() ORDER BY created_at DESC, payment_id, kind LIMIT 50) x)
 );
$$;
REVOKE ALL ON FUNCTION public.get_my_cashback() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_cashback() TO authenticated;
COMMIT;
