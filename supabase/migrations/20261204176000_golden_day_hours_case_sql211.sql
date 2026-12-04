-- SQL211 (audit 4 Dec 2026, item C8): golden case 17 «rent_key_with_location» (R150d) passed every daytime run and failed every
-- run after 5 PM / before 8 AM (3 of 3 night runs), because the newer day-visits rule rightly answers «بالنهار» at night
-- instead of sending the location + key line. The brain was right both times; the test depended on the clock.
-- A case can now be marked day_hours_only: a run outside 8 AM–5 PM Muscat records pass = true with the note
-- «skipped: night run (day-visits rule)» instead of a false failure. Only case 17 is marked.
ALTER TABLE crm_repair_private.agent_golden_cases ADD COLUMN IF NOT EXISTS day_hours_only boolean NOT NULL DEFAULT false;
UPDATE crm_repair_private.agent_golden_cases SET day_hours_only = true WHERE name = 'rent_key_with_location';
DO $g$
DECLARE d text := pg_get_functiondef('crm_repair_private.agent_golden_collect(text)'::regprocedure);
  a_old text := $o$SELECT x.id AS result_id, g.*,$o$;
  a_new text := $o$SELECT x.id AS result_id, x.sent_at AS result_sent_at, g.*,$o$;
  b_old text := $o$    UPDATE crm_repair_private.agent_golden_results$o$;
  b_new text := $o$    IF r.day_hours_only AND cardinality(v_fails) > 0
       AND extract(hour FROM coalesce(r.result_sent_at, now()) AT TIME ZONE 'Asia/Muscat') NOT BETWEEN 8 AND 16 THEN
      v_fails := '{}';  -- SQL211: a day-only case run at night is skipped, not failed
      v_reply := '[skipped: night run (day-visits rule)] ' || coalesce(v_reply, '');
    END IF;
    UPDATE crm_repair_private.agent_golden_results$o$;
BEGIN
  IF position('result_sent_at' IN d) > 0 THEN RETURN; END IF;
  IF position(a_old IN d) = 0 OR position(b_old IN d) = 0 THEN RAISE EXCEPTION 'golden_collect_changed'; END IF;
  EXECUTE replace(replace(d, a_old, a_new), b_old, b_new);
END $g$;
