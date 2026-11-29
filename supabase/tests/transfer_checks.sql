-- Checks for ticket transfer. Changes nothing: everything is rolled back at the end.
-- Run after 20261130100000_ticket_transfer.sql. Every line of output should say "ok".
BEGIN;
DO $$
DECLARE
  v_secret text := (SELECT value FROM payment_settings WHERE key = 'backend_secret');
  v_tier uuid := (SELECT t.id FROM ticket_tiers t
                  WHERE t.seating <> 'reserved' AND t.price_cents > 0
                    AND NOT EXISTS (SELECT 1 FROM tier_fares f WHERE f.tier_id = t.id)
                    AND tier_starts_at(t.id) > now() + interval '3 days'
                    AND t.capacity - t.sold >= 25 LIMIT 1);
  v_sold0 integer;
  b jsonb; p jsonb; r jsonb; x jsonb;
  v_old text; v_new text; v_err text;
  v_event uuid;
BEGIN
  IF v_tier IS NULL THEN RAISE EXCEPTION 'No suitable ticket type to test with.'; END IF;
  SELECT sold, event_id INTO v_sold0, v_event FROM ticket_tiers WHERE id = v_tier;

  b := create_booking(v_tier, 2, 'First Owner', 'first.owner@example.com');
  v_old := b->>'booking_code';

  -- 1. an unpaid booking cannot be transferred
  BEGIN
    PERFORM transfer_booking(v_old, 'first.owner@example.com', 'Friend', 'friend@example.com', 'ru', v_secret);
    RAISE EXCEPTION 'pending booking was transferred';
  EXCEPTION WHEN raise_exception THEN GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    ASSERT v_err = 'Only a confirmed booking can be transferred.', v_err;
  END;
  RAISE NOTICE 'ok 1 unpaid booking cannot be transferred';

  p := create_payment(v_old, 'first.owner@example.com', 'card', v_secret);
  PERFORM confirm_payment((p->>'id')::uuid, 'transfer-test', (p->>'amount_kzt')::int, v_secret);

  -- 2. wrong email, own email, empty name, bad email are refused
  FOR x IN SELECT * FROM jsonb_array_elements(
    '[{"e":"stranger@example.com","n":"Friend","to":"friend@example.com","m":"No booking matches that code and email."},
      {"e":"first.owner@example.com","n":"Friend","to":"FIRST.OWNER@example.com","m":"Enter the email of another person."},
      {"e":"first.owner@example.com","n":"  ","to":"friend@example.com","m":"Enter the name of the new ticket holder."},
      {"e":"first.owner@example.com","n":"Friend","to":"not-an-email","m":"Please enter a valid email address."}]'::jsonb)
  LOOP
    BEGIN
      PERFORM transfer_booking(v_old, x->>'e', x->>'n', x->>'to', 'ru', v_secret);
      RAISE EXCEPTION 'bad input accepted: %', x;
    EXCEPTION WHEN raise_exception THEN GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
      ASSERT v_err = x->>'m', v_err;
    END;
  END LOOP;
  RAISE NOTICE 'ok 2 wrong owner and bad recipient are refused';

  -- 3. transfer: new code, new holder, old code dead, ticket count unchanged
  r := transfer_booking(lower(v_old), ' First.Owner@example.com ', '  Friend Name ', ' Friend@Example.com ', 'ru', v_secret);
  v_new := r->>'booking_code';
  ASSERT v_new <> v_old AND r->>'old_code' = v_old, 'code not changed';
  ASSERT r->>'to_email' = 'friend@example.com' AND r->>'to_name' = 'Friend Name', 'recipient not normalised';
  ASSERT r->'receipt'->>'booking_code' = v_new AND r->'receipt'->>'payment' IS NULL, 'email data wrong';
  ASSERT get_booking(v_old, 'first.owner@example.com') IS NULL, 'old code still works';
  ASSERT get_booking(v_new, 'first.owner@example.com') IS NULL, 'old owner can still open it';
  b := get_booking(v_new, 'friend@example.com');
  ASSERT b->>'status' = 'confirmed' AND (b->>'quantity')::int = 2, 'booking changed';
  ASSERT (SELECT sold FROM ticket_tiers WHERE id = v_tier) = v_sold0 + 2, 'sold counter changed';
  ASSERT (SELECT count(*) FROM booking_transfers WHERE old_code = v_old AND new_code = v_new
          AND from_email = 'first.owner@example.com' AND to_email = 'friend@example.com') = 1, 'history missing';
  RAISE NOTICE 'ok 3 transfer moves the booking and kills the old code';

  -- 4. the new holder does not see the buyer's payment
  ASSERT (b->>'transferred')::boolean, 'transferred flag missing';
  ASSERT b->>'payment' IS NULL AND b->>'refund_quote' IS NULL, 'payment details leaked';
  RAISE NOTICE 'ok 4 payment details are hidden';

  -- 5. no second transfer, no cancellation, no refund
  BEGIN
    PERFORM transfer_booking(v_new, 'friend@example.com', 'Third', 'third@example.com', 'ru', v_secret);
    RAISE EXCEPTION 'second transfer allowed';
  EXCEPTION WHEN raise_exception THEN GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    ASSERT v_err = 'This ticket has already been transferred once.', v_err;
  END;
  BEGIN
    PERFORM cancel_booking(v_new, 'friend@example.com');
    RAISE EXCEPTION 'cancel allowed';
  EXCEPTION WHEN raise_exception THEN GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    ASSERT v_err = 'A transferred ticket cannot be cancelled.', v_err;
  END;
  ASSERT (SELECT refund_status FROM payments WHERE id = (p->>'id')::uuid) = 'none', 'refund created';
  RAISE NOTICE 'ok 5 one transfer only, cancellation closed';

  -- 6. the recipient limit of 10 tickets per event
  b := create_booking(v_tier, 9, 'Busy Person', 'busy@example.com');
  b := create_booking(v_tier, 2, 'Second Owner', 'second.owner@example.com');
  p := create_payment(b->>'booking_code', 'second.owner@example.com', 'card', v_secret);
  PERFORM confirm_payment((p->>'id')::uuid, 'transfer-test-2', (p->>'amount_kzt')::int, v_secret);
  BEGIN
    PERFORM transfer_booking(b->>'booking_code', 'second.owner@example.com', 'Busy Person', 'busy@example.com', 'ru', v_secret);
    RAISE EXCEPTION 'limit ignored';
  EXCEPTION WHEN raise_exception THEN GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    ASSERT v_err = 'This person would have more than 10 tickets for this event.', v_err;
  END;
  RAISE NOTICE 'ok 6 recipient limit is enforced';

  -- 7. nothing can be transferred after the start
  UPDATE ticket_tiers SET starts_at = now() - interval '1 minute' WHERE id = v_tier;
  BEGIN
    PERFORM transfer_booking(b->>'booking_code', 'second.owner@example.com', 'Late', 'late@example.com', 'ru', v_secret);
    RAISE EXCEPTION 'transfer after start allowed';
  EXCEPTION WHEN raise_exception THEN GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    ASSERT v_err = 'This event has already started, so the ticket cannot be transferred.', v_err;
  END;
  RAISE NOTICE 'ok 7 closed after the start';

  -- 8. permissions
  ASSERT NOT has_function_privilege('anon', 'public.transfer_my_booking(text,text,text,text,text)', 'EXECUTE'), 'anon can use account transfer';
  ASSERT has_function_privilege('authenticated', 'public.transfer_my_booking(text,text,text,text,text)', 'EXECUTE'), 'user cannot transfer';
  ASSERT NOT has_function_privilege('anon', 'public._transfer_booking_row(public.bookings,text,text,text)', 'EXECUTE')
     AND NOT has_function_privilege('authenticated', 'public._transfer_booking_row(public.bookings,text,text,text)', 'EXECUTE'), 'internal function exposed';
  ASSERT NOT has_function_privilege('anon', 'public._transfer_mail(public.booking_transfers)', 'EXECUTE'), 'email data exposed';
  ASSERT to_regprocedure('public.transfer_booking(text,text,text,text)') IS NULL, 'old version without secret exists';
  ASSERT NOT has_function_privilege('anon', 'public._booking_json(public.bookings)', 'EXECUTE'), 'receipt helper exposed';
  ASSERT NOT has_table_privilege('anon', 'public.booking_transfers', 'SELECT'), 'anon reads history';
  ASSERT NOT has_table_privilege('authenticated', 'public.booking_transfers', 'INSERT'), 'user writes history';
  RAISE NOTICE 'ok 8 permissions';

  -- 9. without the backend secret nothing works
  BEGIN
    PERFORM transfer_booking(b->>'booking_code', 'second.owner@example.com', 'X', 'x@example.com', 'ru', 'wrong');
    RAISE EXCEPTION 'transfer without secret';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM claim_transfer_emails('wrong');
    RAISE EXCEPTION 'emails readable without secret';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RAISE NOTICE 'ok 9 backend secret required';

  -- 10. unsent emails are retried, sent ones are not
  UPDATE ticket_tiers SET starts_at = now() + interval '5 days' WHERE id = v_tier;
  ASSERT claim_transfer_emails(v_secret) = '[]'::jsonb OR NOT claim_transfer_emails(v_secret) @> jsonb_build_array(jsonb_build_object('booking_code', v_new)), 'claimed too early';
  UPDATE booking_transfers SET email_next_try_at = now() WHERE new_code = v_new;
  r := claim_transfer_emails(v_secret);
  ASSERT r @> jsonb_build_array(jsonb_build_object('booking_code', v_new)), 'unsent email not claimed';
  ASSERT NOT claim_transfer_emails(v_secret) @> jsonb_build_array(jsonb_build_object('booking_code', v_new)), 'claimed twice';
  PERFORM record_transfer_email((SELECT id FROM booking_transfers WHERE new_code = v_new), true, v_secret);
  UPDATE booking_transfers SET email_next_try_at = now() WHERE new_code = v_new;
  ASSERT NOT claim_transfer_emails(v_secret) @> jsonb_build_array(jsonb_build_object('booking_code', v_new)), 'sent email claimed again';
  RAISE NOTICE 'ok 10 email retry queue';
END $$;
ROLLBACK;
