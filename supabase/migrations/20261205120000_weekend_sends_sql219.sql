-- SQL219 (5 Dec 2026): the system works seven days. Ahmed 5 Dec: «العقل عادي مسموح له 24 ساعة يرد … اللي ما يحتاج تدخل منا
-- عادي خليه يرسلهم» and «ما يحتاج ينتظرنا لين يوم الأحد … إذا ما ردينا في الويكند … يخليها مهمة يوم الأحد».
-- 1) liked_visitor_tick (SQL183, one WhatsApp to a visitor who liked the property) and bank_followup_tick (SQL186, the
--    agent asks a reserved buyer about the bank) no longer skip Friday. Maram's part of liked_visitor_tick stays off on her
--    days off (v_maram_ok unchanged).
-- 2) reply_watch: owner-wait reminders older than 12 hours also go out on Friday (SQL217 skipped Friday).
-- Whatever still waits on us after the weekend becomes a Sunday task (scheduled task «مهام اليوم», rulebook 1.24).
-- Rollback: put back «OR v_dow = 5» in both ticks and «AND extract(dow …) <> 5» in reply_watch.

DO $mig$
DECLARE f text; v_old text; v_new text; fn text;
BEGIN
  FOREACH fn IN ARRAY ARRAY['crm_repair_private.liked_visitor_tick', 'crm_repair_private.bank_followup_tick'] LOOP
    SELECT pg_get_functiondef(p.oid) INTO f FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname || '.' || p.proname = fn;
    v_old := $x$(v_hour < 9 OR v_hour >= 20 OR v_dow = 5)$x$;
    v_new := $x$(v_hour < 9 OR v_hour >= 20)$x$;
    IF position(v_old IN f) = 0 THEN RAISE EXCEPTION 'SQL219: % Friday skip not found', fn; END IF;
    EXECUTE replace(f, v_old, v_new);
  END LOOP;

  f := pg_get_functiondef('crm_repair_private.reply_watch(boolean)'::regprocedure);
  v_old := $x$OR (v_hour IN (8, 14) AND extract(dow FROM now() AT TIME ZONE 'Asia/Muscat') <> 5))$x$;
  v_new := $x$OR v_hour IN (8, 14))$x$;
  IF position(v_old IN f) = 0 THEN RAISE EXCEPTION 'SQL219: reply_watch Friday skip not found'; END IF;
  EXECUTE replace(f, v_old, v_new);
END $mig$;

-- 3) Sunday 3:25 Muscat (before the 3:37 task builder): every chat that wrote after Thursday 4 PM and still waits on us
--    (owner chats as in owner_waiting_over_24h, or a client chat handed to a person) becomes one task for Ahmed today.
CREATE OR REPLACE FUNCTION crm_repair_private.weekend_leftover_tasks(p_dry boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE v_today date := (now() AT TIME ZONE 'Asia/Muscat')::date; v_from timestamptz; v_rows jsonb; v_n int := 0;
BEGIN
  IF extract(dow FROM v_today) <> 0 AND NOT p_dry THEN RETURN jsonb_build_object('skipped', 'not_sunday'); END IF;
  v_from := ((v_today - ((extract(dow FROM v_today)::int + 3) % 7)) + time '16:00') AT TIME ZONE 'Asia/Muscat'; -- last Thursday 4 PM
  WITH ahmed AS (
    SELECT p.id, p.company_id, right(regexp_replace(coalesce(p.phone, ''), '\D', '', 'g'), 8) AS ph
      FROM public.profiles p WHERE p.role = 'owner' AND p.is_active ORDER BY p.created_at LIMIT 1),
  c AS (
    SELECT w.id, w.company_id, w.customer_phone, coalesce(nullif(cl.name, ''), nullif(w.customer_name, ''), 'بدون اسم') AS who,
           w.last_inbound_at, w.handoff_reason,
           (coalesce(w.direct_contact_kind IN ('owner', 'office_call'), false)
            OR EXISTS (SELECT 1 FROM public.whatsapp_messages om WHERE om.conversation_id = w.id AND om.direction = 'outbound'
                        AND om.created_at > now() - interval '30 days' AND om.body ~ '(شفنا إعلانك|العقار باسمك ولا تعرضه)')) AS is_owner,
           lm.message_type, lm.body, lm.transcript
      FROM public.whatsapp_conversations w
      LEFT JOIN public.clients cl ON cl.id = w.client_id
      CROSS JOIN LATERAL (SELECT m.message_type, m.body, m.transcript FROM public.whatsapp_messages m
                           WHERE m.conversation_id = w.id AND m.direction = 'inbound'
                             AND m.message_type NOT IN ('reaction', 'edit', 'revoke', 'system', 'unsupported', 'sticker')
                           ORDER BY m.created_at DESC LIMIT 1) lm
     WHERE w.route_key IN ('barka', 'muscat') AND w.ignored_at IS NULL AND coalesce(w.ignore_kind, '') = ''
       AND w.last_inbound_at > v_from AND w.last_inbound_at > coalesce(w.last_outbound_at, 'epoch')
       AND NOT EXISTS (SELECT 1 FROM crm_repair_private.reply_watch_snooze s WHERE s.conversation_id = w.id AND s.until > now())
       AND right(regexp_replace(coalesce(w.customer_wa_id, w.customer_phone, ''), '\D', '', 'g'), 8) <> coalesce((SELECT ph FROM ahmed), '-')
       AND NOT (lm.message_type = 'text' AND coalesce(lm.body, '') ~ '^\s*(شكرا|شكراً|مشكور|مشكورين|يعطيك العافي[هة]|الله يعطيك العافي[هة]|تمام|اوكي|أوكي|ok|okay|العفو|طيب|ان شاء الله|إن شاء الله|انشاءالله|حياك|وعليكم السلام|بنعم[هة]|بخير|الحمد ?لله)[\s!.،,🌹👍🙏❤️]*$')
       AND ((coalesce(w.agent_muted, false) AND w.direct_contact_kind IN ('owner', 'office_call'))
            OR (NOT coalesce(w.agent_muted, false) AND w.human_handoff_required AND coalesce(w.handoff_reason, '') !~ '^\s*متجاهل')
            OR EXISTS (SELECT 1 FROM public.whatsapp_messages om WHERE om.conversation_id = w.id AND om.direction = 'outbound'
                        AND om.created_at > now() - interval '30 days' AND om.body ~ '(شفنا إعلانك|العقار باسمك ولا تعرضه)'))
       AND NOT EXISTS (SELECT 1 FROM public.crm_day_tasks t WHERE t.task_date = v_today AND t.status = 'todo'
                        AND (t.conversation_id = w.id OR right(regexp_replace(coalesce(t.phone, ''), '\D', '', 'g'), 8) = right(regexp_replace(coalesce(w.customer_phone, ''), '\D', '', 'g'), 8))))
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'company_id', c.company_id, 'assignee', (SELECT id FROM ahmed), 'conversation_id', c.id,
           'person_name', c.who || CASE WHEN c.is_owner THEN ' (مالك)' ELSE '' END,
           'phone', right(regexp_replace(coalesce(c.customer_phone, ''), '\D', '', 'g'), 8),
           'title', 'كتب في الويكند وما انرد عليه: رد عليه اليوم',
           'last_happened', 'آخر رسالة منه ' || to_char(c.last_inbound_at AT TIME ZONE 'Asia/Muscat', 'Dy HH24:MI') || ': «'
                            || left(coalesce(nullif(c.body, ''), nullif(c.transcript, ''), '(' || c.message_type || ')'), 160) || '»'
                            || CASE WHEN c.handoff_reason IS NOT NULL AND NOT c.is_owner THEN ' · ' || left(c.handoff_reason, 80) ELSE '' END,
           'is_owner', c.is_owner) ORDER BY c.is_owner DESC, c.last_inbound_at), '[]'::jsonb)
    INTO v_rows FROM c;
  IF p_dry THEN RETURN jsonb_build_object('dry', true, 'from', v_from, 'rows', v_rows); END IF;
  INSERT INTO public.crm_day_tasks (company_id, task_date, assignee, sort, priority, kind, person_name, phone, title, last_happened,
                                    goal, results, conversation_id, source)
  SELECT (x->>'company_id')::uuid, v_today, (x->>'assignee')::uuid, 5 + row_number() OVER (), 'hot',
         CASE WHEN (x->>'is_owner')::boolean THEN 'owner' ELSE 'other' END, x->>'person_name', x->>'phone', x->>'title', x->>'last_happened',
         'ترد عليه أو تقرر إيش نسوي معه، عشان ما يضيع.',
         '[{"key":"done","label":"✅ رديت عليه"},{"key":"later","label":"⏳ بكره"}]'::jsonb,
         (x->>'conversation_id')::uuid, 'weekend_leftover'
    FROM jsonb_array_elements(v_rows) x WHERE x->>'assignee' IS NOT NULL;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN jsonb_build_object('inserted', v_n, 'from', v_from);
END $function$;
REVOKE ALL ON FUNCTION crm_repair_private.weekend_leftover_tasks(boolean) FROM PUBLIC;

SELECT cron.unschedule('weekend_leftover_tasks') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'weekend_leftover_tasks');
SELECT cron.schedule('weekend_leftover_tasks', '25 23 * * 6', $c$ select crm_repair_private.weekend_leftover_tasks(); $c$);
