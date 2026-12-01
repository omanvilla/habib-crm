-- SQL190 (1 Dec 2026). Ahmed: «كل ما اقول لك شيء ما اشوف التعديل يصير في كل مكان … هنا كلام غير وهناك كلام غير»,
-- «فريق التدقيق … يدرس تبعاته … يختبره بأكثر من طريقة».
-- Four internal tools, all in crm_repair_private (run as postgres through execute_sql / cron only; revoked from anon and authenticated):
--   1. ahmed_orders: one row per order from Ahmed with the list of places it must reach; closed only after every place is ticked.
--   2. consistency_check(): one daily query that lists «here says one thing, there says another».
--   3. agent golden set: fixed real messages replayed through the dry-run agent before any deploy, each with pass/fail rules.
--   4. day_task_no_repeat: a task Ahmed closed («خلصنا موضوعه») is not written again for 7 days unless the person wrote again.
-- Nothing here sends a message, deletes a row or changes what staff see.

-- ---------------------------------------------------------------- 1. orders ledger
CREATE TABLE IF NOT EXISTS crm_repair_private.ahmed_orders (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  said_at timestamptz NOT NULL DEFAULT now(),
  order_text text NOT NULL,
  kind text NOT NULL DEFAULT 'other',
  source_ref text,
  places jsonb NOT NULL DEFAULT '[]'::jsonb,   -- [{place, done, note, at}]
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'waiting_ahmed', 'verified', 'cancelled')),
  verified_at timestamptz,
  verified_note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE crm_repair_private.ahmed_orders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm_repair_private.ahmed_orders FROM PUBLIC, anon, authenticated;

-- The places each kind of order must reach (docs/خريطة-الأماكن.md is the plain-words copy).
CREATE OR REPLACE FUNCTION crm_repair_private.order_places(p_kind text) RETURNS text[]
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT CASE p_kind
    WHEN 'property_fact' THEN ARRAY['properties', 'agent_saved_answers', 'waiting_clients', 'crm_day_tasks', 'calendar_and_map', 'backup_message_and_ads', 'memory']
    WHEN 'agent_rule'    THEN ARRAY['agent-rules.md', 'code_and_test', 'golden_case', 'audit_rules', 'rulebook', 'maram_guide', 'dryrun_and_live_same_commit', 'handoff_and_memory']
    WHEN 'schedule'      THEN ARRAY['google_calendar', 'launch_map', 'scheduled_task_prompts', 'rulebook', 'crm_day_tasks', 'maram_guide', 'memory']
    WHEN 'maram'         THEN ARRAY['crm_day_tasks', 'task_712_prompt', 'task_generators', 'maram_guide', 'calendar_and_map', 'rulebook']
    WHEN 'done_by_ahmed' THEN ARRAY['crm_day_tasks', 'conversation', 'calendar_and_map', 'memory']
    WHEN 'owner'         THEN ARRAY['owner_leads', 'study_guard', 'rulebook', 'maram_guide']
    WHEN 'process'       THEN ARRAY['rulebook', 'CLAUDE.md', 'memory', 'scheduled_task_prompts']
    ELSE ARRAY['rulebook', 'memory'] END;
$$;

CREATE OR REPLACE FUNCTION crm_repair_private.order_open(p_text text, p_kind text DEFAULT 'other', p_source_ref text DEFAULT NULL)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_id bigint;
BEGIN
  IF coalesce(btrim(p_text), '') = '' THEN RAISE EXCEPTION 'order text is empty'; END IF;
  IF p_kind NOT IN ('property_fact', 'agent_rule', 'schedule', 'maram', 'done_by_ahmed', 'owner', 'process', 'other') THEN
    RAISE EXCEPTION 'unknown kind %: use property_fact, agent_rule, schedule, maram, done_by_ahmed, owner, process or other', p_kind;
  END IF;
  INSERT INTO crm_repair_private.ahmed_orders (order_text, kind, source_ref, places)
  SELECT btrim(p_text), p_kind, p_source_ref,
         (SELECT jsonb_agg(jsonb_build_object('place', pl, 'done', false, 'note', NULL, 'at', NULL) ORDER BY ord)
            FROM unnest(crm_repair_private.order_places(p_kind)) WITH ORDINALITY AS u(pl, ord))
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- Tick one place: what was written there, or «ما يخصه» with the reason. An unknown place name is added to the list.
CREATE OR REPLACE FUNCTION crm_repair_private.order_place_done(p_id bigint, p_place text, p_note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v jsonb; v_found boolean;
BEGIN
  IF coalesce(btrim(p_note), '') = '' THEN RAISE EXCEPTION 'a note is needed: what was written there, or why this place is not concerned'; END IF;
  SELECT places INTO v FROM crm_repair_private.ahmed_orders WHERE id = p_id FOR UPDATE;
  IF v IS NULL THEN RAISE EXCEPTION 'order % not found', p_id; END IF;
  v_found := EXISTS (SELECT 1 FROM jsonb_array_elements(v) e WHERE e->>'place' = p_place);
  IF v_found THEN
    SELECT jsonb_agg(CASE WHEN e->>'place' = p_place
                          THEN jsonb_build_object('place', p_place, 'done', true, 'note', btrim(p_note), 'at', now())
                          ELSE e END ORDER BY ord)
      INTO v FROM jsonb_array_elements(v) WITH ORDINALITY AS x(e, ord);
  ELSE
    v := v || jsonb_build_array(jsonb_build_object('place', p_place, 'done', true, 'note', btrim(p_note), 'at', now()));
  END IF;
  UPDATE crm_repair_private.ahmed_orders SET places = v WHERE id = p_id;
  RETURN v;
END $$;

-- The CEO closes the order only after reading every place again. Refused while a place is not ticked.
CREATE OR REPLACE FUNCTION crm_repair_private.order_verify(p_id bigint, p_note text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v jsonb; v_left text;
BEGIN
  IF coalesce(btrim(p_note), '') = '' THEN RAISE EXCEPTION 'a note is needed: what was read back and where'; END IF;
  SELECT places INTO v FROM crm_repair_private.ahmed_orders WHERE id = p_id FOR UPDATE;
  IF v IS NULL THEN RAISE EXCEPTION 'order % not found', p_id; END IF;
  SELECT string_agg(e->>'place', ', ') INTO v_left FROM jsonb_array_elements(v) e WHERE NOT coalesce((e->>'done')::boolean, false);
  IF v_left IS NOT NULL THEN RAISE EXCEPTION 'order % still has places not done: %', p_id, v_left; END IF;
  UPDATE crm_repair_private.ahmed_orders SET status = 'verified', verified_at = now(), verified_note = btrim(p_note) WHERE id = p_id;
  RETURN 'verified';
END $$;

-- An order that waits for Ahmed's answer, or that he cancelled, leaves the «not closed» check.
CREATE OR REPLACE FUNCTION crm_repair_private.order_set_status(p_id bigint, p_status text, p_note text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_status NOT IN ('open', 'waiting_ahmed', 'cancelled') THEN RAISE EXCEPTION 'status must be open, waiting_ahmed or cancelled (verified only through order_verify)'; END IF;
  IF coalesce(btrim(p_note), '') = '' THEN RAISE EXCEPTION 'a note is needed'; END IF;
  UPDATE crm_repair_private.ahmed_orders SET status = p_status, verified_note = btrim(p_note) WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'order % not found', p_id; END IF;
  RETURN p_status;
END $$;

-- ---------------------------------------------------------------- 4. day-task repeat guard
CREATE TABLE IF NOT EXISTS crm_repair_private.day_task_blocked (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  blocked_at timestamptz NOT NULL DEFAULT now(),
  closed_task_id uuid,
  closed_note text,
  task jsonb NOT NULL
);
ALTER TABLE crm_repair_private.day_task_blocked ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm_repair_private.day_task_blocked FROM PUBLIC, anon, authenticated;

-- Ahmed closed a person's task («خلصنا موضوعه», result_key closed_by_ahmed). A task the 7:12 morning generator writes again
-- (source claude_morning only) about the same person in the next 7 days is not written, unless that person sent a WhatsApp
-- message after the close. The skipped row is kept in day_task_blocked, a NOTICE is raised and consistency_check lists it, so
-- nothing disappears quietly. A task a thread writes on Ahmed's own request (claude_thread, claude_manual, …), tasks from
-- calls, the missed-call receptionist and the other SQL generators are never skipped.
-- Known limit: a phone call from that person does not reopen him for the generator; a thread adds the task by hand then.
CREATE OR REPLACE FUNCTION crm_repair_private.day_task_no_repeat() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v record; v_phone text; v_new_inbound boolean;
BEGIN
  IF NEW.status <> 'todo' OR NEW.source <> 'claude_morning' THEN RETURN NEW; END IF;
  v_phone := right(regexp_replace(coalesce(NEW.phone, ''), '\D', '', 'g'), 8);
  IF NEW.client_id IS NULL AND length(v_phone) < 8 THEN RETURN NEW; END IF;
  SELECT d.id, d.done_at, d.result_note INTO v
    FROM public.crm_day_tasks d
   WHERE d.company_id = NEW.company_id AND d.status = 'done' AND d.result_key = 'closed_by_ahmed'
     AND d.done_at > now() - interval '7 days'
     AND ((NEW.client_id IS NOT NULL AND d.client_id = NEW.client_id)
       OR (length(v_phone) = 8 AND right(regexp_replace(coalesce(d.phone, ''), '\D', '', 'g'), 8) = v_phone))
   ORDER BY d.done_at DESC LIMIT 1;
  IF NOT FOUND THEN RETURN NEW; END IF;
  SELECT EXISTS (
    SELECT 1 FROM public.whatsapp_conversations c
     WHERE c.company_id = NEW.company_id AND c.last_inbound_at > v.done_at
       AND ((NEW.client_id IS NOT NULL AND c.client_id = NEW.client_id)
         OR (NEW.conversation_id IS NOT NULL AND c.id = NEW.conversation_id)
         OR (length(v_phone) = 8 AND right(regexp_replace(coalesce(c.customer_phone, ''), '\D', '', 'g'), 8) = v_phone)))
    INTO v_new_inbound;
  IF v_new_inbound THEN RETURN NEW; END IF;
  INSERT INTO crm_repair_private.day_task_blocked (closed_task_id, closed_note, task)
  VALUES (v.id, v.result_note, to_jsonb(NEW) - 'say_text' - 'wa_text');
  RAISE NOTICE 'day task for % skipped: Ahmed closed this person on % (%)', NEW.person_name, v.done_at::date, left(coalesce(v.result_note, ''), 80);
  RETURN NULL;
END $$;

CREATE OR REPLACE TRIGGER crm_day_task_no_repeat BEFORE INSERT ON public.crm_day_tasks
  FOR EACH ROW EXECUTE FUNCTION crm_repair_private.day_task_no_repeat();

-- Ahmed said a person is finished: every open task of that person (any day, any list) is closed with his words.
CREATE OR REPLACE FUNCTION crm_repair_private.close_person_tasks(p_phone text, p_note text)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_phone text := right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 8); v_n int;
BEGIN
  IF length(v_phone) < 8 THEN RAISE EXCEPTION 'phone needs 8 digits'; END IF;
  IF coalesce(btrim(p_note), '') = '' THEN RAISE EXCEPTION 'a note is needed: Ahmed''s words and the date'; END IF;
  UPDATE public.crm_day_tasks t
     SET status = 'done', result_key = 'closed_by_ahmed', result_label = '✅ خلص (أحمد)', result_note = btrim(p_note), done_at = now(),
         done_by = (SELECT p.id FROM public.profiles p WHERE p.company_id = t.company_id AND p.role = 'owner' AND p.is_active IS TRUE ORDER BY p.id LIMIT 1)
   WHERE t.status = 'todo' AND right(regexp_replace(coalesce(t.phone, ''), '\D', '', 'g'), 8) = v_phone;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END $$;

-- ---------------------------------------------------------------- 3. agent golden set
CREATE TABLE IF NOT EXISTS crm_repair_private.agent_golden_cases (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL UNIQUE,
  rule text,                         -- R number(s) the case protects
  why text,                          -- the real mistake, in a line
  message_id uuid NOT NULL,          -- the real client message replayed (history up to it)
  probe_text text,                   -- optional made-up client line added after the real chat
  must_match text[] NOT NULL DEFAULT '{}',      -- every regex must match the reply text
  must_not_match text[] NOT NULL DEFAULT '{}',  -- no regex may match the reply text
  action_in text[],                  -- action must be one of these
  action_not_in text[],              -- action must be none of these
  analysis_null text[] NOT NULL DEFAULT '{}',   -- these analysis keys must be null (e.g. viewing_date)
  analysis_true text[] NOT NULL DEFAULT '{}',   -- these analysis keys must be true (e.g. no_location_visit: no visit is saved)
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS crm_repair_private.agent_golden_results (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  run_tag text NOT NULL,             -- e.g. the commit sha under test
  case_id bigint NOT NULL REFERENCES crm_repair_private.agent_golden_cases(id),
  request_id bigint,
  sent_at timestamptz NOT NULL DEFAULT now(),
  status_code int,
  action text,
  reply text,
  response jsonb,
  pass boolean,
  fails text[],
  collected_at timestamptz,
  UNIQUE (run_tag, case_id)
);
ALTER TABLE crm_repair_private.agent_golden_cases ADD COLUMN IF NOT EXISTS analysis_true text[] NOT NULL DEFAULT '{}';
ALTER TABLE crm_repair_private.agent_golden_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm_repair_private.agent_golden_results ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm_repair_private.agent_golden_cases, crm_repair_private.agent_golden_results FROM PUBLIC, anon, authenticated;

-- Sends the next few cases to the DRY-RUN function (it never sends to a client: the code forces dry on that path).
-- Small batches on purpose: the database server is small. Call it again until it returns 0, then agent_golden_collect.
CREATE OR REPLACE FUNCTION crm_repair_private.agent_golden_start(p_tag text, p_batch int DEFAULT 3)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_secret text; r record; v_req bigint; v_left int;
BEGIN
  IF coalesce(btrim(p_tag), '') = '' THEN RAISE EXCEPTION 'run tag is empty (use the commit under test)'; END IF;
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'crm_reply_agent';
  IF v_secret IS NULL THEN RAISE EXCEPTION 'vault secret crm_reply_agent is missing'; END IF;
  FOR r IN
    SELECT g.id, g.message_id, g.probe_text FROM crm_repair_private.agent_golden_cases g
     WHERE g.active AND NOT EXISTS (SELECT 1 FROM crm_repair_private.agent_golden_results x WHERE x.run_tag = p_tag AND x.case_id = g.id)
     ORDER BY g.id LIMIT greatest(1, least(coalesce(p_batch, 3), 5))
  LOOP
    v_req := net.http_post(
      url := 'https://dmsckqjkcnsfmnzfjczz.supabase.co/functions/v1/whatsapp-reply-agent-dryrun',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-crm-agent', v_secret),
      body := jsonb_strip_nulls(jsonb_build_object('dry_run', true, 'inline', true, 'ignore_mute', true,
                                                   'message_id', r.message_id, 'probe_text', r.probe_text)),
      timeout_milliseconds := 150000);
    INSERT INTO crm_repair_private.agent_golden_results (run_tag, case_id, request_id) VALUES (p_tag, r.id, v_req);
  END LOOP;
  SELECT count(*) INTO v_left FROM crm_repair_private.agent_golden_cases g
   WHERE g.active AND NOT EXISTS (SELECT 1 FROM crm_repair_private.agent_golden_results x WHERE x.run_tag = p_tag AND x.case_id = g.id);
  RETURN v_left;
END $$;

-- Reads the answers that came back and judges each case. Returns one line per case of the run.
CREATE OR REPLACE FUNCTION crm_repair_private.agent_golden_collect(p_tag text)
RETURNS TABLE (case_name text, rule text, pass boolean, fails text[], action text, reply text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
#variable_conflict use_column
DECLARE r record; v_resp jsonb; v_reply text; v_action text; v_fails text[]; p text;
BEGIN
  FOR r IN
    SELECT x.id AS result_id, g.*, h.status_code AS h_status, h.content AS h_content, h.timed_out AS h_timed_out, h.error_msg AS h_error
      FROM crm_repair_private.agent_golden_results x
      JOIN crm_repair_private.agent_golden_cases g ON g.id = x.case_id
      JOIN net._http_response h ON h.id = x.request_id
     WHERE x.run_tag = p_tag AND x.pass IS NULL
  LOOP
    v_fails := '{}'; v_resp := NULL; v_reply := NULL; v_action := NULL;
    BEGIN v_resp := r.h_content::jsonb; EXCEPTION WHEN others THEN v_resp := NULL; END;
    IF coalesce(r.h_timed_out, false) OR r.h_status IS DISTINCT FROM 200 OR v_resp IS NULL OR NOT coalesce((v_resp->>'ok')::boolean, false) THEN
      v_fails := ARRAY['no answer from the dry run: ' || coalesce(r.h_error, left(r.h_content, 200), 'status ' || coalesce(r.h_status::text, '?'))];
    ELSIF v_resp ? 'ignored' OR v_resp->>'action' IS NULL THEN
      -- the agent skipped the chat (staff active, handoff open, …): nothing was judged, so the case must not pass
      v_fails := ARRAY['the dry run skipped this chat: ' || left(coalesce(v_resp->>'ignored', 'no action in the answer'), 120)];
    ELSE
      v_action := v_resp->>'action';
      SELECT coalesce(string_agg(t, E'\n' ORDER BY ord), '') INTO v_reply
        FROM jsonb_array_elements_text(coalesce(v_resp->'send_preview', v_resp->'reply_messages', '[]'::jsonb)) WITH ORDINALITY AS u(t, ord);
      FOREACH p IN ARRAY r.must_match LOOP
        IF v_reply !~ p THEN v_fails := v_fails || ('reply lacks: ' || p); END IF;
      END LOOP;
      FOREACH p IN ARRAY r.must_not_match LOOP
        IF v_reply ~ p THEN v_fails := v_fails || ('reply has: ' || p); END IF;
      END LOOP;
      IF r.action_in IS NOT NULL AND NOT (v_action = ANY (r.action_in)) THEN
        v_fails := v_fails || ('action ' || coalesce(v_action, 'null') || ' not in ' || array_to_string(r.action_in, '/'));
      END IF;
      IF r.action_not_in IS NOT NULL AND v_action = ANY (r.action_not_in) THEN
        v_fails := v_fails || ('action is ' || v_action);
      END IF;
      FOREACH p IN ARRAY r.analysis_null LOOP
        IF jsonb_typeof(v_resp->'analysis'->p) IS DISTINCT FROM 'null' AND (v_resp->'analysis') ? p THEN
          v_fails := v_fails || ('analysis.' || p || ' = ' || left((v_resp->'analysis'->p)::text, 60));
        END IF;
      END LOOP;
      FOREACH p IN ARRAY r.analysis_true LOOP
        IF (v_resp->'analysis'->>p) IS DISTINCT FROM 'true' THEN
          v_fails := v_fails || ('analysis.' || p || ' is not true');
        END IF;
      END LOOP;
    END IF;
    UPDATE crm_repair_private.agent_golden_results
       SET status_code = r.h_status, response = v_resp, action = v_action, reply = v_reply,
           pass = (cardinality(v_fails) = 0), fails = v_fails, collected_at = now()
     WHERE id = r.result_id;
  END LOOP;
  RETURN QUERY
    SELECT g.name, g.rule, x.pass, x.fails, x.action, left(x.reply, 300)
      FROM crm_repair_private.agent_golden_results x JOIN crm_repair_private.agent_golden_cases g ON g.id = x.case_id
     WHERE x.run_tag = p_tag ORDER BY x.pass NULLS FIRST, g.id;
END $$;

-- ---------------------------------------------------------------- 2. daily consistency check
-- One line per problem found. severity: fix (something says the wrong thing now) or look (worth a look today).
CREATE OR REPLACE FUNCTION crm_repair_private.consistency_check()
RETURNS TABLE (check_key text, severity text, n int, detail text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
#variable_conflict use_column
DECLARE v_today date := (now() AT TIME ZONE 'Asia/Muscat')::date;
BEGIN
  -- a. open tasks left on earlier days (they pile up and go stale)
  RETURN QUERY
  SELECT 'day_tasks_left_from_earlier_days', 'look', count(*)::int,
         string_agg(DISTINCT to_char(t.task_date, 'DD Mon'), ', ')
    FROM public.crm_day_tasks t WHERE t.status = 'todo' AND t.task_date < v_today HAVING count(*) > 0;

  -- b. today's open tasks that were written before today by hand or by a thread: the facts may have changed since
  RETURN QUERY
  SELECT 'day_task_written_before_its_day', 'look', count(*)::int, string_agg(left(t.title, 60), ' | ')
    FROM public.crm_day_tasks t
   WHERE t.status = 'todo' AND t.task_date = v_today AND (t.created_at AT TIME ZONE 'Asia/Muscat')::date < t.task_date
     AND t.created_at < now() - interval '20 hours'
  HAVING count(*) > 0;

  -- c. a person Ahmed closed still has (or again has) an open task, with no new message from him
  RETURN QUERY
  SELECT 'task_back_after_ahmed_closed_it', 'fix', count(*)::int, string_agg(left(t.person_name || ': ' || t.title, 70), ' | ')
    FROM public.crm_day_tasks t
   WHERE t.status = 'todo'
     AND EXISTS (SELECT 1 FROM public.crm_day_tasks d
                  WHERE d.status = 'done' AND d.result_key = 'closed_by_ahmed' AND d.done_at > now() - interval '7 days'
                    AND (d.done_at > t.created_at OR t.source LIKE 'claude%')
                    AND ((t.client_id IS NOT NULL AND d.client_id = t.client_id)
                      OR (length(regexp_replace(coalesce(t.phone, ''), '\D', '', 'g')) >= 8
                          AND right(regexp_replace(coalesce(d.phone, ''), '\D', '', 'g'), 8) = right(regexp_replace(t.phone, '\D', '', 'g'), 8)))
                    AND NOT EXISTS (SELECT 1 FROM public.whatsapp_conversations c
                                     WHERE c.last_inbound_at > d.done_at
                                       AND ((t.client_id IS NOT NULL AND c.client_id = t.client_id) OR c.id = t.conversation_id
                                         OR (length(regexp_replace(coalesce(t.phone, ''), '\D', '', 'g')) >= 8
                                             AND right(regexp_replace(coalesce(c.customer_phone, ''), '\D', '', 'g'), 8) = right(regexp_replace(t.phone, '\D', '', 'g'), 8)))))
  HAVING count(*) > 0;

  -- d. same person twice in one list today
  RETURN QUERY
  SELECT 'same_person_twice_today', 'look', count(*)::int, string_agg(x.who, ' | ')
    FROM (SELECT max(t.person_name) || ' ×' || count(*) AS who
            FROM public.crm_day_tasks t
           WHERE t.status = 'todo' AND t.task_date = v_today AND length(regexp_replace(coalesce(t.phone, ''), '\D', '', 'g')) >= 8
           GROUP BY right(regexp_replace(t.phone, '\D', '', 'g'), 8) HAVING count(*) > 1) x
  HAVING count(*) > 0;

  -- e. a property clients can ask about lacks something the agent needs
  RETURN QUERY
  SELECT 'property_missing_facts', 'fix', count(*)::int, string_agg(x.line, ' | ')
    FROM (SELECT left(coalesce(p.internal_name, p.title), 40) || ': ' || concat_ws('، ',
                   CASE WHEN p.price IS NULL THEN 'السعر' END,
                   CASE WHEN p.map_url IS NULL THEN 'اللوكيشن' END,
                   CASE WHEN p.visit_method IS NULL THEN 'طريقة الزيارة' END,
                   CASE WHEN p.listing_purpose = 'rent' AND coalesce(cardinality(p.rental_terms), 0) = 0 THEN 'مدة الإيجار' END,
                   CASE WHEN coalesce(length(p.public_details), 0) < 20 THEN 'نص الإعلان' END) AS line
            FROM public.properties p
           WHERE p.status = 'available' AND NOT coalesce(p.archived, false)
             AND (p.price IS NULL OR p.map_url IS NULL OR p.visit_method IS NULL
               OR (p.listing_purpose = 'rent' AND coalesce(cardinality(p.rental_terms), 0) = 0)
               OR coalesce(length(p.public_details), 0) < 20)) x
  HAVING count(*) > 0;

  -- f. a visit the agent wrote more than 30 minutes after its own time had passed (the «fake visit» shape of 30 Nov;
  --    a location sent now saves the visit at this minute, which is normal)
  RETURN QUERY
  SELECT 'visit_written_after_its_time', 'fix', count(*)::int, string_agg(to_char(v.viewing_date, 'DD Mon') || ' ' || coalesce(to_char(v.viewing_time, 'HH24:MI'), ''), ', ')
    FROM public.viewings v
   WHERE v.created_via = 'whatsapp_ai' AND v.status = 'scheduled' AND v.created_at > now() - interval '7 days'
     AND v.viewing_time IS NOT NULL
     AND (v.viewing_date + v.viewing_time) < (v.created_at AT TIME ZONE 'Asia/Muscat') - interval '30 minutes'
  HAVING count(*) > 0;

  -- g. a scheduled visit whose day passed with no result
  RETURN QUERY
  SELECT 'visit_day_passed_no_result', 'look', count(*)::int, string_agg(to_char(v.viewing_date, 'DD Mon'), ', ')
    FROM public.viewings v
   WHERE v.status IN ('scheduled', 'confirmed') AND NOT coalesce(v.archived, false) AND v.viewing_date < v_today AND v.viewing_date > v_today - 14
  HAVING count(*) > 0;

  -- h. a client wrote, the chat is handed to us, and nobody answered for 12 hours
  RETURN QUERY
  SELECT 'client_waiting_over_12h', 'look', count(*)::int,
         left(string_agg(coalesce(nullif(c.customer_name, ''), '؟') || ' (' || right(c.customer_phone, 8) || '): ' || left(coalesce(c.handoff_reason, ''), 50), ' | ' ORDER BY c.last_inbound_at DESC), 900)
    FROM public.whatsapp_conversations c
   WHERE c.human_handoff_required AND c.ignored_at IS NULL AND NOT coalesce(c.agent_muted, false)
     AND c.handoff_reason ~ '^(سؤال ما عندي جوابه|ما عرفنا|طلب اتصال)'
     AND c.last_inbound_at > coalesce(c.last_outbound_at, 'epoch') AND c.last_inbound_at > coalesce(c.direct_contact_at, 'epoch')
     AND c.last_inbound_at < now() - interval '12 hours' AND c.last_inbound_at > now() - interval '7 days'
  HAVING count(*) > 0;

  -- i. reply-audit findings nobody decided yet
  RETURN QUERY
  SELECT 'reply_audit_findings_open', 'look', count(*)::int, string_agg(DISTINCT f.error_type, ', ')
    FROM public.whatsapp_reply_audit_findings f WHERE f.status = 'open' AND f.created_at > now() - interval '14 days' HAVING count(*) > 0;

  -- j. an order from Ahmed not verified in every place after a day
  RETURN QUERY
  SELECT 'ahmed_order_not_closed_2_days', 'look', count(*)::int, string_agg('#' || o.id || ' ' || left(o.order_text, 50), ' | ')
    FROM crm_repair_private.ahmed_orders o WHERE o.status = 'open' AND o.said_at < now() - interval '48 hours' HAVING count(*) > 0;

  -- k. the last golden run of the agent has failing cases
  RETURN QUERY
  SELECT 'agent_golden_case_failing', 'fix', count(*)::int, string_agg(g.name, ', ')
    FROM crm_repair_private.agent_golden_results x JOIN crm_repair_private.agent_golden_cases g ON g.id = x.case_id
   WHERE (x.pass = false OR (x.pass IS NULL AND x.sent_at < now() - interval '15 minutes')) AND g.active
     AND x.run_tag = (SELECT y.run_tag FROM crm_repair_private.agent_golden_results y ORDER BY y.sent_at DESC LIMIT 1)
  HAVING count(*) > 0;

  -- l. generated tasks the repeat guard skipped in the last day (for information)
  RETURN QUERY
  SELECT 'tasks_skipped_by_repeat_guard', 'look', count(*)::int, string_agg(left(coalesce(b.task->>'person_name', '') || ': ' || coalesce(b.task->>'title', ''), 60), ' | ')
    FROM crm_repair_private.day_task_blocked b WHERE b.blocked_at > now() - interval '24 hours' HAVING count(*) > 0;
END $$;

REVOKE ALL ON FUNCTION crm_repair_private.order_places(text), crm_repair_private.order_open(text, text, text),
  crm_repair_private.order_place_done(bigint, text, text), crm_repair_private.order_verify(bigint, text),
  crm_repair_private.order_set_status(bigint, text, text), crm_repair_private.close_person_tasks(text, text),
  crm_repair_private.day_task_no_repeat(), crm_repair_private.agent_golden_start(text, int),
  crm_repair_private.agent_golden_collect(text), crm_repair_private.consistency_check() FROM PUBLIC, anon, authenticated;
