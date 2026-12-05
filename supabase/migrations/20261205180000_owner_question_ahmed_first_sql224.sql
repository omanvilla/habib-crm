-- SQL224 (rulebook 3.7 changed, Ahmed 5 Dec 2026 5:34 PM): «اسألنا نحن قبل، وإذا نحن ما عرفنا الإجابة بخبرك ترسل حال المالك،
-- بس … ارسل له عن عقاره فقط». The Rumais resthouse owner got «في زبون يسأل عن يوجد دبل هايت في استراحة الرميس أو فلل الصومحان
-- الجنوبية / لو تجاوبنا (كتابة او فويس)»: the brain merged the client's second wish (Sohman) into the owner question and
-- owner_question_tick (SQL180) sent it as written.
-- 1. A buyer question only the owner can answer goes to Ahmed FIRST (one alert per batch, Reply with the answer or «اسأل المالك»).
--    The owner is asked only after Ahmed replies «اسأل المالك» / «ما اعرف». An answer from Ahmed closes the batch (reason
--    ahmed_answered) and puts the buyers in crm_repair_private.chats_waiting_us() (kind ahmed_answer) for us to answer
--    from Barka WhatsApp Web (rulebook 1.27). No answer from Ahmed = nothing goes to the owner.
-- 2. owner_q_clean(): a question that names another area is cut before «أو/او/ولا …»; if nothing is left it never reaches the owner.
-- 3. Owner wording: no «(كتابة او فويس)», no comma after السلام عليكم (1.25), «في زبون يسأل يوجد … ؟» instead of «عن يوجد».
-- Rollback: db/changes/224-owner-question-ahmed-first.rollback.sql (re-applies the SQL180 function body).

CREATE OR REPLACE FUNCTION crm_repair_private.owner_q_clean(p_q text, p_area text)
RETURNS text LANGUAGE plpgsql STABLE SET search_path TO '' AS $$
DECLARE a text; core text; pos int; head text; q text := btrim(coalesce(p_q, '')); own text := coalesce(p_area, '');
BEGIN
  FOR a IN SELECT DISTINCT btrim(pr.area) FROM public.properties pr WHERE coalesce(btrim(pr.area), '') <> '' AND pr.area !~* 'test' LOOP
    -- the area's telling word: longest word, «ال» dropped, generic words aside
    SELECT w INTO core FROM (SELECT regexp_replace(x, '^ال', '') AS w FROM regexp_split_to_table(a, '[\s\-–]+') x) s
     WHERE length(w) >= 3 AND w !~ '^(شمالي[ةه]|جنوبي[ةه]|شرقي[ةه]|غربي[ةه]|مدين[ةه]|تجاري|حي|بركاء|مسقط|سابع[ةه]|رابع[ةه]|مرتفعات|[0-9]+)$'
     ORDER BY length(w) DESC LIMIT 1;
    CONTINUE WHEN core IS NULL OR position(core IN own) > 0;
    pos := position(core IN q);
    CONTINUE WHEN pos = 0;
    head := left(q, pos - 1);
    IF head ~ '\s(أو|او|ولا|وإلا|والا)\s' THEN
      q := btrim(regexp_replace(head, '^(.*)\s(أو|او|ولا|وإلا|والا)\s.*$', '\1'));
    ELSE
      RETURN NULL;
    END IF;
  END LOOP;
  RETURN nullif(q, '');
END $$;
REVOKE ALL ON FUNCTION crm_repair_private.owner_q_clean(text, text) FROM PUBLIC, anon, authenticated;

DO $mig$
DECLARE f text; v_old text; v_new text;
BEGIN
  f := pg_get_functiondef('crm_repair_private.owner_question_tick(boolean)'::regprocedure);
  IF position('SQL224' IN f) > 0 THEN RETURN; END IF;

  -- variables
  v_old := $x$v_lines text[]; v_new jsonb; v_buyers text; v_reply text; v_route text; v_many boolean;$x$;
  IF position(v_old IN f) = 0 THEN RAISE EXCEPTION 'SQL224: declare not found'; END IF;
  f := replace(f, v_old, v_old || ' v_ask record; v_ans record; v_draft_ids jsonb; v_conv_ids jsonb;');

  -- Ahmed first
  v_old := $x$v_many := (SELECT count(DISTINCT x->>'client_id') FROM jsonb_array_elements(v_new) x) > 1;$x$;
  IF position(v_old IN f) = 0 THEN RAISE EXCEPTION 'SQL224: v_many not found'; END IF;
  v_new := v_old || $x$
    -- SQL224 (rulebook 3.7, Ahmed 5 Dec): the question reaches US first; the owner only after Ahmed says «اسأل المالك»
    v_draft_ids := (SELECT jsonb_agg(x->>'draft_id') FROM jsonb_array_elements(g.qs) x);
    v_conv_ids := (SELECT jsonb_agg(DISTINCT x->>'conv_id') FROM jsonb_array_elements(g.qs) x);
    v_ask := NULL; v_ans := NULL;
    SELECT e.id, e.payload->>'event_key' AS ek INTO v_ask FROM public.whatsapp_automation_events e
     WHERE e.action_type = 'owner_question' AND e.reason = 'ask_ahmed' AND e.payload->>'property_id' = g.property_id::text
       AND e.created_at > now() - interval '3 days' AND e.payload->'ahmed_draft_ids' @> v_draft_ids
     ORDER BY e.created_at DESC LIMIT 1;
    IF v_ask.id IS NULL THEN
      v_text := concat_ws(E'\n',
        '❓ ' || CASE WHEN v_many THEN 'زباين يسألون' ELSE 'زبون يسأل' END || ' عن ' || v_label || ' وجوابه مب مكتوب عندنا',
        'السؤال: ' || array_to_string(v_lines, ' / '),
        'الزبون: ' || coalesce(v_buyers, '-'),
        'تعرف الجواب؟ سوّ Reply على هذي الرسالة بالجواب (كتابة أو صوت) ونرد على الزبون',
        'ولو ما تعرف اكتب «اسأل المالك» ونسأل المالك عن عقاره بس');
      v_out := v_out || jsonb_build_object('case', 'ask_ahmed', 'property', v_label, 'text', v_text);
      IF NOT p_dry THEN
        INSERT INTO public.whatsapp_automation_events (company_id, action_type, status, applied_at, reason, payload)
        VALUES (g.company_id, 'owner_question', 'applied', now(), 'ask_ahmed',
                jsonb_build_object('property_id', g.property_id, 'questions', to_jsonb(v_lines), 'buyers', v_buyers,
                                   'ahmed_draft_ids', v_draft_ids, 'conv_ids', v_conv_ids,
                                   'event_key', 'owner_question_ask:' || g.property_id || ':' || extract(epoch FROM g.last_at)::bigint));
        PERFORM net.http_post(url := 'https://dmsckqjkcnsfmnzfjczz.supabase.co/functions/v1/whatsapp-owner-hot-alert',
          headers := jsonb_build_object('content-type', 'application/json', 'x-crm-agent', v_secret),
          body := jsonb_build_object('action', 'notify_owner', 'company_id', g.company_id, 'route_key', coalesce(p.branch_key, g.buyer_route, 'barka'),
                                     'text', v_text, 'property_id', g.property_id, 'story', false,
                                     'event_key', 'owner_question_ask:' || g.property_id || ':' || extract(epoch FROM g.last_at)::bigint));
      END IF;
      CONTINUE;
    END IF;
    SELECT r.body INTO v_ans FROM public.owner_alert_replies r JOIN public.whatsapp_automation_events n ON n.id = r.alert_event_id
     WHERE n.action_type = 'owner_notify' AND n.payload->>'event_key' = v_ask.ek AND coalesce(btrim(r.body), '') <> ''
     ORDER BY r.created_at DESC LIMIT 1;
    IF v_ans.body IS NULL THEN
      v_out := v_out || jsonb_build_object('case', 'waiting_ahmed', 'property', v_label);
      CONTINUE;
    END IF;
    IF v_ans.body !~ '((اسأل|اسال|إسأل|سأل|سال)\s*(ه|المالك|صاحب)|ما ?(ا|أ)عرف|ما ?(ا|أ)دري|لا (ا|أ)عرف|ما عندي (جواب|فكر|علم))' THEN
      -- Ahmed answered: the buyers are ours to answer (chats_waiting_us kind ahmed_answer); nothing goes to the owner
      v_out := v_out || jsonb_build_object('case', 'ahmed_answered', 'property', v_label, 'answer', v_ans.body);
      IF NOT p_dry THEN
        INSERT INTO public.whatsapp_automation_events (company_id, action_type, status, applied_at, reason, payload)
        VALUES (g.company_id, 'owner_question', 'applied', now(), 'ahmed_answered',
                jsonb_build_object('property_id', g.property_id, 'property', v_label, 'questions', to_jsonb(v_lines), 'buyers', v_buyers,
                                   'answer', left(v_ans.body, 1500), 'draft_ids', v_draft_ids, 'conv_ids', v_conv_ids));
      END IF;
      CONTINUE;
    END IF;$x$;
  f := replace(f, v_old, v_new);

  -- only this property's own question reaches the owner
  v_old := $x$    v_noun := CASE WHEN $x$;
  IF position(v_old IN f) = 0 THEN RAISE EXCEPTION 'SQL224: v_noun not found'; END IF;
  v_new := $x$    -- SQL224: a question naming another area is cut; nothing left = the owner is not asked, Ahmed is told
    SELECT array_agg(c) INTO v_lines FROM (SELECT crm_repair_private.owner_q_clean(l, p.area) AS c FROM unnest(v_lines) l) z WHERE c IS NOT NULL;
    IF coalesce(array_length(v_lines, 1), 0) = 0 THEN
      v_out := v_out || jsonb_build_object('case', 'not_own_property', 'property', v_label);
      IF NOT p_dry THEN
        INSERT INTO public.whatsapp_automation_events (company_id, action_type, status, applied_at, reason, payload)
        VALUES (g.company_id, 'owner_question', 'applied', now(), 'not_own_property',
                jsonb_build_object('property_id', g.property_id, 'draft_ids', v_draft_ids));
        PERFORM net.http_post(url := 'https://dmsckqjkcnsfmnzfjczz.supabase.co/functions/v1/whatsapp-owner-hot-alert',
          headers := jsonb_build_object('content-type', 'application/json', 'x-crm-agent', v_secret),
          body := jsonb_build_object('action', 'notify_owner', 'company_id', g.company_id, 'route_key', v_route, 'story', false,
                                     'text', 'ما سألنا مالك ' || v_label || ': السؤال عن مكان أو عقار ثاني مب عن عقاره',
                                     'event_key', 'owner_question_not_own:' || g.property_id || ':' || extract(epoch FROM g.last_at)::bigint));
      END IF;
      CONTINUE;
    END IF;
    v_noun := CASE WHEN $x$;
  f := replace(f, v_old, v_new);

  -- wording (rulebook 1.25 + Ahmed: no «كتابة او فويس»)
  f := replace(f, $x$'السلام عليكم، بخصوص '$x$, $x$'السلام عليكم بخصوص '$x$);
  f := replace(f, $x$'لو تجاوبنا (كتابة او فويس) عشان نرد '$x$, $x$'لو تجاوبنا عشان نرد '$x$);
  f := replace(f, $x$'^(كم|متى|وين|كيف|ايش|إيش|شو|منو|من)\s'$x$, $x$'^(كم|متى|وين|كيف|ايش|إيش|شو|منو|من|يوجد|فيه|في|هل)\s'$x$);
  IF position('كتابة او فويس' IN f) > 0 THEN RAISE EXCEPTION 'SQL224: wording not replaced'; END IF;
  EXECUTE f;
END $mig$;

-- our list (rulebook 1.27) also holds the buyers whose question Ahmed answered
CREATE OR REPLACE FUNCTION crm_repair_private.chats_waiting_us(p_days integer DEFAULT 7)
RETURNS TABLE (conversation_id uuid, route_key text, who text, phone text, kind text, waiting_min integer, reason text, last_msg text, needs_ahmed boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT * FROM (
  SELECT w.id, w.route_key, coalesce(nullif(c.name, ''), nullif(w.customer_name, ''), 'عميل'), coalesce(w.customer_wa_id, w.customer_phone),
         CASE WHEN coalesce(w.agent_muted, false) THEN 'muted' ELSE 'handoff' END,
         round(extract(epoch FROM now() - w.last_inbound_at) / 60)::int,
         coalesce(w.handoff_reason, w.agent_muted_reason),
         CASE WHEN lm.message_type = 'audio' THEN '🎤 ' ELSE '' END || coalesce(nullif(lm.transcript, ''), nullif(lm.body, ''), '(' || lm.message_type || ')'),
         crm_repair_private.needs_ahmed_decision(CASE WHEN NOT coalesce(w.agent_muted, false) THEN w.handoff_reason END,
                                                 coalesce(nullif(lm.transcript, ''), lm.body))
    FROM public.whatsapp_conversations w LEFT JOIN public.clients c ON c.id = w.client_id
    CROSS JOIN LATERAL (SELECT m.message_type, m.body, m.transcript FROM public.whatsapp_messages m
                         WHERE m.conversation_id = w.id AND m.direction = 'inbound' AND m.message_type NOT IN ('reaction', 'edit', 'revoke', 'system', 'unsupported')
                         ORDER BY m.created_at DESC LIMIT 1) lm
   WHERE w.route_key IN ('barka', 'muscat') AND (w.human_handoff_required OR coalesce(w.agent_muted, false))
     AND w.ignored_at IS NULL AND coalesce(w.ignore_kind, '') = ''
     AND w.last_inbound_at > now() - make_interval(days => p_days)
     AND (w.last_outbound_at IS NULL OR w.last_outbound_at < w.last_inbound_at)
     AND NOT (lm.message_type = 'text' AND coalesce(lm.body, '') ~ '^\s*(شكرا|شكراً|مشكور|مشكورين|يعطيك العافي[هة]|الله يعطيك العافي[هة]|تمام|اوكي|أوكي|ok|okay|العفو|طيب|ان شاء الله|إن شاء الله|انشاءالله|حياك|وعليكم السلام|بنعم[هة]|بخير|الحمد ?لله)[\s!.،,🌹👍🙏❤️]*$')
     AND NOT EXISTS (SELECT 1 FROM public.profiles op WHERE op.company_id = w.company_id AND op.is_active
                      AND right(regexp_replace(coalesce(op.phone, ''), '\D', '', 'g'), 8) <> ''
                      AND right(regexp_replace(coalesce(op.phone, ''), '\D', '', 'g'), 8) = right(regexp_replace(coalesce(w.customer_wa_id, w.customer_phone, ''), '\D', '', 'g'), 8))
  UNION ALL
  -- SQL224: Ahmed answered a buyer's property question → we answer the buyer with it
  SELECT w.id, w.route_key, coalesce(nullif(c.name, ''), nullif(w.customer_name, ''), 'عميل'), coalesce(w.customer_wa_id, w.customer_phone),
         'ahmed_answer', round(extract(epoch FROM now() - e.created_at) / 60)::int,
         'جواب أحمد عن ' || coalesce(e.payload->>'property', 'العقار') || ': ' || coalesce(e.payload->>'answer', ''),
         'السؤال: ' || coalesce((SELECT string_agg(q, ' / ') FROM jsonb_array_elements_text(e.payload->'questions') q), ''),
         false
    FROM public.whatsapp_automation_events e
    CROSS JOIN LATERAL jsonb_array_elements_text(coalesce(e.payload->'conv_ids', '[]'::jsonb)) cid
    JOIN public.whatsapp_conversations w ON w.id = cid::uuid
    LEFT JOIN public.clients c ON c.id = w.client_id
   WHERE e.action_type = 'owner_question' AND e.reason = 'ahmed_answered'
     AND e.created_at > now() - make_interval(days => p_days)
     AND (w.last_outbound_at IS NULL OR w.last_outbound_at < e.created_at)
  ) z ORDER BY 6 DESC
$$;
REVOKE ALL ON FUNCTION crm_repair_private.chats_waiting_us(integer) FROM PUBLIC, anon, authenticated;

-- template without «كتابة او فويس» (owner_buyer_question_ar_v2, submitted 5 Dec from whatsapp-visit-templates); until Meta
-- approves it an owner outside the 24 hours is not messaged (Ahmed is told, as for any unreachable owner)
DO $mig2$
DECLARE f text;
BEGIN
  f := pg_get_functiondef('crm_repair_private.owner_question_tick(boolean)'::regprocedure);
  IF position('owner_buyer_question_ar_v1' IN f) = 0 THEN RETURN; END IF;
  EXECUTE replace(f, 'owner_buyer_question_ar_v1', 'owner_buyer_question_ar_v2');
END $mig2$;
