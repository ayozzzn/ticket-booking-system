-- Checks for the waitlist ("Notify me"). Changes nothing: everything is rolled back at the end.
-- Run after 20261207120000_waitlist.sql. Every line of output should say "ok".
BEGIN;
DO $$
DECLARE
  v_secret text := (SELECT value FROM payment_settings WHERE key = 'backend_secret');
  v_tier uuid := (SELECT t.id FROM ticket_tiers t
                  WHERE t.seating <> 'reserved'
                    AND NOT EXISTS (SELECT 1 FROM tier_fares f WHERE f.tier_id = t.id)
                    AND tier_starts_at(t.id) > now() + interval '3 days'
                    AND t.capacity - t.sold >= 2 LIMIT 1);
  b jsonb; r jsonb; mails jsonb; m jsonb;
  v_code text; v_err text; v_id uuid;
BEGIN
  IF v_tier IS NULL THEN RAISE EXCEPTION 'No suitable ticket type to test with.'; END IF;
  -- leave exactly 2 tickets
  UPDATE ticket_tiers SET capacity = sold + 2 WHERE id = v_tier;

  -- 1. cannot wait while tickets are on sale; bad email and wrong secret are refused
  BEGIN
    PERFORM join_waitlist(v_tier, 'fan@example.com', 'ru', NULL, v_secret);
    RAISE EXCEPTION 'joined while tickets are available';
  EXCEPTION WHEN raise_exception THEN GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    ASSERT v_err = 'Tickets are available now. You can buy them right away.', v_err;
  END;
  b := create_booking(v_tier, 2, 'Last Buyer', 'last.buyer@example.com');   -- now sold out (pending hold)
  v_code := b->>'booking_code';
  BEGIN
    PERFORM join_waitlist(v_tier, 'not-an-email', 'ru', NULL, v_secret);
    RAISE EXCEPTION 'bad email accepted';
  EXCEPTION WHEN raise_exception THEN GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    ASSERT v_err = 'Please enter a valid email.', v_err;
  END;
  BEGIN
    PERFORM join_waitlist(v_tier, 'fan@example.com', 'ru', NULL, 'wrong-secret');
    RAISE EXCEPTION 'wrong secret accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RAISE NOTICE 'ok 1 available tickets, bad email and wrong secret are refused';

  -- 2. join a sold-out ticket type; the same email twice gives one entry
  r := join_waitlist(v_tier, ' Fan@Example.com ', 'kk', NULL, v_secret);
  ASSERT (r->>'joined')::boolean AND NOT (r->>'already_waiting')::boolean, r::text;
  r := join_waitlist(v_tier, 'fan@example.com', 'en', NULL, v_secret);
  ASSERT (r->>'already_waiting')::boolean, 'second join not detected';
  PERFORM join_waitlist(v_tier, 'second.fan@example.com', 'en', NULL, v_secret);
  ASSERT (SELECT count(*) FROM waitlist WHERE tier_id = v_tier) = 2, 'wrong number of entries';
  ASSERT (SELECT email_lang FROM waitlist WHERE tier_id = v_tier AND email = 'fan@example.com') = 'kk', 'email not normalised';
  RAISE NOTICE 'ok 2 sold out: joined, duplicate email ignored';

  -- 3. nothing is sent while nothing came back
  mails := claim_waitlist_emails(v_secret);
  ASSERT NOT EXISTS (SELECT 1 FROM jsonb_array_elements(mails) e WHERE (e->>'waitlist_id')::uuid IN
                     (SELECT id FROM waitlist WHERE tier_id = v_tier)), 'email before tickets came back';
  RAISE NOTICE 'ok 3 no email while still sold out';

  -- 4. the hold expires -> the trigger marks the entries -> both emails are claimed
  UPDATE bookings SET hold_expires_at = now() - interval '1 minute' WHERE booking_code = v_code;
  mails := claim_waitlist_emails(v_secret);   -- releases expired holds itself
  ASSERT (SELECT status FROM bookings WHERE booking_code = v_code) = 'expired', 'hold not expired';
  ASSERT (SELECT count(*) FROM jsonb_array_elements(mails) e
          JOIN waitlist w ON w.id = (e->>'waitlist_id')::uuid WHERE w.tier_id = v_tier) = 2, mails::text;
  SELECT e INTO m FROM jsonb_array_elements(mails) e WHERE e->>'to_email' = 'fan@example.com';
  ASSERT m->>'lang' = 'kk' AND (m->>'tickets_left')::int = 2 AND m->>'event_title' IS NOT NULL
         AND m->>'event_id' IS NOT NULL, m::text;
  RAISE NOTICE 'ok 4 expired hold: entries claimed with event data';

  -- 5. a claimed entry is not claimed twice; a failed send is retried later; a sent one is finished
  mails := claim_waitlist_emails(v_secret);
  ASSERT NOT EXISTS (SELECT 1 FROM jsonb_array_elements(mails) e WHERE e->>'waitlist_id' = m->>'waitlist_id'), 'claimed twice';
  v_id := (m->>'waitlist_id')::uuid;
  PERFORM record_waitlist_email(v_id, false, v_secret);
  ASSERT (SELECT email_attempts = 1 AND email_sent_at IS NULL AND email_next_try_at > now() FROM waitlist WHERE id = v_id), 'failure not recorded';
  PERFORM record_waitlist_email(v_id, true, v_secret);
  ASSERT (SELECT email_sent_at IS NOT NULL FROM waitlist WHERE id = v_id), 'sent not recorded';
  RAISE NOTICE 'ok 5 no double claim, retry after failure, finished after send';

  -- 6. tickets taken again before the email -> nothing is sent
  DELETE FROM waitlist WHERE tier_id = v_tier;
  b := create_booking(v_tier, 2, 'Another Buyer', 'another.buyer@example.com');
  PERFORM join_waitlist(v_tier, 'late.fan@example.com', 'ru', NULL, v_secret);
  PERFORM _waitlist_mark_tier(v_tier);                 -- as if something came back ...
  mails := claim_waitlist_emails(v_secret);            -- ... but the tier is still full
  ASSERT NOT EXISTS (SELECT 1 FROM jsonb_array_elements(mails) e WHERE e->>'to_email' = 'late.fan@example.com'), 'email for a full tier';
  RAISE NOTICE 'ok 6 no email when the tickets are gone again';

  -- 7. a cancelled booking and extra capacity both wake the waitlist
  UPDATE waitlist SET seats_back_at = NULL WHERE tier_id = v_tier;
  UPDATE ticket_tiers SET capacity = capacity + 1 WHERE id = v_tier;
  ASSERT (SELECT seats_back_at IS NOT NULL FROM waitlist WHERE tier_id = v_tier AND email = 'late.fan@example.com'), 'capacity trigger';
  r := create_payment(b->>'booking_code', 'another.buyer@example.com', 'card', v_secret);
  PERFORM confirm_payment((r->>'id')::uuid, 'waitlist-test', (r->>'amount_kzt')::int, v_secret);
  UPDATE waitlist SET seats_back_at = NULL WHERE tier_id = v_tier;
  PERFORM cancel_booking(b->>'booking_code', 'another.buyer@example.com');
  ASSERT (SELECT status FROM bookings WHERE booking_code = b->>'booking_code') = 'cancelled', 'not cancelled';
  ASSERT (SELECT seats_back_at IS NOT NULL FROM waitlist WHERE tier_id = v_tier AND email = 'late.fan@example.com'), 'cancel trigger';
  RAISE NOTICE 'ok 7 cancel and capacity triggers';
END $$;

-- 8. the browser cannot read the table or call the inner functions
SET LOCAL ROLE anon;
DO $$
DECLARE n integer;
BEGIN
  BEGIN
    SELECT count(*) INTO n FROM public.waitlist;
    RAISE EXCEPTION 'anon can read the waitlist';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public._waitlist_mark_tier(gen_random_uuid());
    RAISE EXCEPTION 'anon can call _waitlist_mark_tier';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RAISE NOTICE 'ok 8 anon cannot read the waitlist or call inner functions';
END $$;
RESET ROLE;
ROLLBACK;
