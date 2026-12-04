-- Permission check with the two test accounts (owner + staff), CLAUDE.md «فحص التعديلات بنفسك».
-- The accounts stay inactive, outside the company and banned from login in the live data,
-- so no listing, report, alert or "pick the owner" lookup can ever see them.
-- This block switches them on ONLY inside its own transaction, reads as each one through
-- RLS (role authenticated + JWT claims), adds one temporary client as the staff account,
-- then raises an exception on purpose so everything rolls back. Nothing is kept.
-- Account details live in tests/test-accounts.local.json (git-ignored). Run the DO block with execute_sql;
-- the "error" TEST_ACCOUNTS_RESULT {...} is the result. Expected: owner sees every count of "all" and
-- owner_line_client_visible=1; staff sees owner_line_client_visible=0, own_temp_client_visible=1 and 0 in
-- owner_price_studies, crm_owner_notes, instagram_media_catalog (both branches are shared by Ahmed's SQL79), 0 in
-- agent_saved_answers and saved_answer_rpc=owner_only (SQL160).
-- SQL161 office: owner office_workers=14 (SQL162 added the hunter and referrals, SQL209 the reminders and the day-tasks planner), office_money=false; staff office_staff=1,
-- office_workers=0, office_other_people=0, office_money=false.
-- SQL162: both read crm_hunt_leads (public market ads) and call_next works for both (call_next=ok).
-- SQL167: both read crm_missed_calls (Maram calls them back); missed_call_rpc=denied for both (only the phones' function writes).
-- SQL170: price_queue_rpc=denied for both (the cloud pricing reads it as the service role).
-- SQL185: internal_reason_rpc=denied and reserved_followups=denied for both.
-- SQL188: staff study_owner_message=0, study_owner_pdf_path=0, study_chat_rows=0, owner_pdf_files=0; the owner sees them all.
-- SQL189: staff study_phone_echo_rows=0 (studies sent by hand from the branch phone); the owner sees them.
DO $chk$
DECLARE
  co   uuid := (SELECT id FROM public.companies ORDER BY created_at LIMIT 1);
  own  uuid := (SELECT id FROM public.profiles WHERE email = 'owner-check@habib-crm.test');
  stf  uuid := (SELECT id FROM public.profiles WHERE email = 'staff-check@habib-crm.test');
  tbls text[] := ARRAY['clients','properties','deals','viewings','client_requests','activities',
    'whatsapp_conversations','notifications','profiles','expenses','owners','owner_leads',
    'owner_price_studies','investment_projects','instagram_media_catalog','crm_owner_notes','agent_saved_answers','crm_hunt_leads','crm_missed_calls'];
  -- SQL159: also checks properties.owner_net (denied to both directly) and the view's money rows (owner only)
  t text; n bigint; res jsonb := '{}'; one jsonb; who record; tmp uuid; priv uuid; ph text;
BEGIN
  UPDATE public.profiles SET company_id = co, is_active = true,
         role = CASE id WHEN own THEN 'owner' ELSE 'agent' END
   WHERE id IN (own, stf);
  -- a phone no real client has, for the temporary rows
  SELECT '+9680000' || lpad(g::text, 4, '0') INTO ph FROM generate_series(1, 9999) g
   WHERE NOT EXISTS (SELECT 1 FROM public.clients c WHERE c.company_id = co
                     AND right(regexp_replace(coalesce(c.phone,''), '\D', '', 'g'), 8) = '0000' || lpad(g::text, 4, '0'))
   LIMIT 1;
  -- temporary client on the owner's private line: the owner must see it, staff must not
  INSERT INTO public.clients (company_id, name, phone, source, lead_route)
  VALUES (co, 'فحص خط المالك الخاص', ph, 'manual', 'owner') RETURNING id INTO priv;

  -- totals as superuser, for comparison
  one := '{}';
  FOREACH t IN ARRAY tbls LOOP
    IF to_regclass('public.'||t) IS NOT NULL THEN
      EXECUTE format('SELECT count(*) FROM public.%I', t) INTO n; one := one || jsonb_build_object(t, n);
    END IF;
  END LOOP;
  res := res || jsonb_build_object('all', one);

  FOR who IN SELECT * FROM (VALUES ('owner', own), ('staff', stf)) v(k, id) LOOP
    PERFORM set_config('request.jwt.claims', json_build_object('sub', who.id, 'role', 'authenticated')::text, true);
    SET LOCAL ROLE authenticated;
    one := jsonb_build_object('my_role', public.my_role());
    SELECT count(*) INTO n FROM public.clients WHERE id = priv;
    one := one || jsonb_build_object('owner_line_client_visible', n);
    FOREACH t IN ARRAY tbls LOOP
      IF to_regclass('public.'||t) IS NOT NULL THEN
        BEGIN
          EXECUTE format('SELECT count(*) FROM public.%I', t) INTO n; one := one || jsonb_build_object(t, n);
        EXCEPTION WHEN insufficient_privilege THEN one := one || jsonb_build_object(t, 'denied');
        END;
      END IF;
    END LOOP;
    -- SQL160: only the owner decides on a saved answer
    IF to_regproc('public.crm_saved_answer_decide') IS NOT NULL THEN
      BEGIN
        PERFORM public.crm_saved_answer_decide((SELECT id FROM public.agent_saved_answers LIMIT 1), 'pause');
        one := one || jsonb_build_object('saved_answer_rpc', 'allowed');
      EXCEPTION WHEN OTHERS THEN one := one || jsonb_build_object('saved_answer_rpc', SQLERRM);
      END;
    END IF;
    -- SQL161: the office page. Staff get only their own card and no automatic workers; no money key for anyone
    IF to_regproc('public.crm_office_snapshot') IS NOT NULL THEN
      DECLARE o jsonb;
      BEGIN
        o := public.crm_office_snapshot();
        one := one || jsonb_build_object('office_staff', jsonb_array_length(o->'staff'), 'office_workers', jsonb_array_length(o->'workers'),
          'office_other_people', (SELECT count(*) FROM jsonb_array_elements(o->'staff') x WHERE x->>'id' <> who.id::text),
          'office_money', o::text ~ '(commission|owner_net|deal_value)');
      EXCEPTION WHEN OTHERS THEN one := one || jsonb_build_object('office_error', SQLERRM);
      END;
    END IF;
    -- SQL162: «اتصل بعدهم» with the hunter's sellers
    BEGIN PERFORM public.crm_call_next(30); one := one || '{"call_next":"ok"}';
    EXCEPTION WHEN OTHERS THEN one := one || jsonb_build_object('call_next', SQLERRM); END;
    -- SQL167: the missed-call writer is the service role's only
    IF to_regproc('public.crm_missed_call_plan') IS NOT NULL THEN
      BEGIN PERFORM public.crm_missed_call_plan('x', '+96899999999', false); one := one || '{"missed_call_rpc":"allowed"}';
      EXCEPTION WHEN insufficient_privilege THEN one := one || '{"missed_call_rpc":"denied"}'; END;
    END IF;
    -- SQL170: the pricing queue (owner names, prices, waiting_docs) is the service role's only
    BEGIN PERFORM * FROM public.crm_price_study_queue(); one := one || '{"price_queue_rpc":"allowed"}';
    EXCEPTION WHEN insufficient_privilege THEN one := one || '{"price_queue_rpc":"denied"}'; END;
    -- SQL185: the internal-study check and the reserved follow-ups are the service role's only (denied for both)
    BEGIN PERFORM public.crm_price_study_internal_reason(gen_random_uuid()); one := one || '{"internal_reason_rpc":"allowed"}';
    EXCEPTION WHEN insufficient_privilege THEN one := one || '{"internal_reason_rpc":"denied"}';
              WHEN OTHERS THEN one := one || jsonb_build_object('internal_reason_rpc', SQLERRM); END;
    BEGIN PERFORM * FROM crm_repair_private.reserved_followups(co); one := one || '{"reserved_followups":"allowed"}';
    EXCEPTION WHEN insufficient_privilege THEN one := one || '{"reserved_followups":"denied"}';
              WHEN OTHERS THEN one := one || jsonb_build_object('reserved_followups', SQLERRM); END;
    -- SQL188: the owner message, the owner PDF and the study chat rows are the owner's only
    DECLARE p jsonb;
    BEGIN
      p := to_jsonb(public.crm_price_studies_pending());
      one := one || jsonb_build_object(
        'study_owner_message', (SELECT count(*) FROM jsonb_path_query(p, 'strict $.**.owner_message ? (@ != null)')),
        'study_owner_pdf_path', (SELECT count(*) FROM jsonb_path_query(p, 'strict $.**.owner_report_path ? (@ != null)')),
        'study_chat_rows', (SELECT count(*) FROM public.whatsapp_messages WHERE channel_source = 'crm_price_study'),
        'owner_pdf_files', (SELECT count(*) FROM storage.objects WHERE bucket_id = 'price-studies' AND name ILIKE '%owner%.pdf'),
        'study_phone_echo_rows', (SELECT count(*) FROM public.whatsapp_messages WHERE raw_payload ? 'price_study_echo'));
    EXCEPTION WHEN OTHERS THEN one := one || jsonb_build_object('sql188_error', SQLERRM);
    END;
    -- temporary data for the staff account, written through RLS as that account
    IF who.k = 'staff' THEN
      BEGIN
        INSERT INTO public.clients (company_id, name, phone, assigned_to, source)
        VALUES (co, 'عميل فحص مؤقت', '+96800001' || right(ph, 3), stf, 'manual') RETURNING id INTO tmp;
        SELECT count(*) INTO n FROM public.clients WHERE id = tmp;
        one := one || jsonb_build_object('own_temp_client_visible', n);
      EXCEPTION WHEN OTHERS THEN one := one || jsonb_build_object('own_temp_client_error', SQLERRM);
      END;
    END IF;
    BEGIN PERFORM owner_net FROM public.properties LIMIT 1; one := one || '{"properties_owner_net":"readable"}';
    EXCEPTION WHEN insufficient_privilege THEN one := one || '{"properties_owner_net":"denied"}'; END;
    SELECT count(*) INTO n FROM public.crm_properties_access WHERE owner_net IS NOT NULL OR expected_commission IS NOT NULL;
    one := one || jsonb_build_object('view_money_rows', n);
    RESET ROLE;
    res := res || jsonb_build_object(who.k, one);
  END LOOP;

  RAISE EXCEPTION 'TEST_ACCOUNTS_RESULT %', res;  -- rolls everything back
END $chk$;
