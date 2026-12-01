-- SQL195 (Ahmed 1 Dec 2026, 6:05 PM: «المحادثات اللي العقل فيها موقوف … ولو ما رد عليها أحد اقترح نضيف لها تذكير … أيوة أفضل»).
-- reply_watch reminded only handoff chats where the agent is NOT muted. Owner chats and office-call chats (agent muted on
-- purpose, a human answers) got nothing, e.g. Khalil Alrawahi sent his location 4:52 PM and the Al Sawadi land owner asked
-- «كم العمولة» 5:17 PM with no reply and no reminder. New branch 'owner_wait': agent muted, direct_contact_kind owner or
-- office_call, not ignored, last inbound is a real message (not a reaction/edit/revoke or a closing word like «شكرا»), no
-- reply for 60 minutes, within 12 hours. Same event_key prefix 'waiting:' so the same cap applies: one reminder, then
-- another after ~3 hours, max 2 a day per chat, 8 AM–9 PM only, snooze table respected.
CREATE OR REPLACE FUNCTION crm_repair_private.reply_watch(p_send boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE r record; v_out jsonb := '[]'::jsonb; v_key text; v_text text; v_line text; v_hour int;
BEGIN
  v_hour := extract(hour FROM now() AT TIME ZONE 'Asia/Muscat');
  FOR r IN
    SELECT 'waiting' AS kind, w.id, w.company_id, w.route_key, coalesce(nullif(c.name, ''), nullif(w.customer_name, ''), 'عميل') AS who, w.customer_phone,
           round(extract(epoch FROM now() - w.last_inbound_at) / 60)::int AS mins, w.handoff_reason AS why,
           'waiting:' || w.id || ':' || to_char(now() AT TIME ZONE 'Asia/Muscat', 'YYYY-MM-DD HH24') AS ekey
      FROM public.whatsapp_conversations w LEFT JOIN public.clients c ON c.id = w.client_id
     WHERE w.route_key IN ('barka', 'muscat') AND w.human_handoff_required
       AND w.last_inbound_at BETWEEN now() - interval '12 hours' AND now() - CASE WHEN coalesce(w.handoff_reason, '') ~ '^\s*سؤال ما عندي جوابه' THEN interval '20 minutes' ELSE interval '60 minutes' END
       AND (w.last_outbound_at IS NULL OR w.last_outbound_at < w.last_inbound_at)
       AND NOT coalesce(w.agent_muted, false) AND w.ignored_at IS NULL
       -- 28 Nov: Ahmed said he calls him tomorrow; a snoozed chat is not reminded until then
       AND NOT EXISTS (SELECT 1 FROM crm_repair_private.reply_watch_snooze s WHERE s.conversation_id = w.id AND s.until > now())
       -- 28 Nov: one reminder an hour per chat, counted from the last one (an hour bucket sent two 15 minutes apart)
       AND NOT EXISTS (SELECT 1 FROM public.whatsapp_automation_events e WHERE e.company_id = w.company_id AND e.action_type = 'owner_notify'
                        AND e.status = 'applied' AND e.payload->>'event_key' LIKE 'waiting:' || w.id || ':%' AND (e.created_at > now() - interval '175 minutes' OR e.created_at > date_trunc('day', now() AT TIME ZONE 'Asia/Muscat') AT TIME ZONE 'Asia/Muscat'
                             AND (SELECT count(*) FROM public.whatsapp_automation_events e2 WHERE e2.company_id = w.company_id AND e2.action_type = 'owner_notify'
                                   AND e2.status = 'applied' AND e2.payload->>'event_key' LIKE 'waiting:' || w.id || ':%'
                                   AND e2.created_at > date_trunc('day', now() AT TIME ZONE 'Asia/Muscat') AT TIME ZONE 'Asia/Muscat') >= 2))
    UNION ALL
    -- SQL195: muted owner / office-call chats with a real unanswered message
    SELECT 'owner_wait', w.id, w.company_id, w.route_key, coalesce(nullif(c.name, ''), nullif(w.customer_name, ''), 'مالك'), w.customer_phone,
           round(extract(epoch FROM now() - w.last_inbound_at) / 60)::int,
           CASE WHEN lm.message_type = 'audio' THEN '🎤 ' ELSE '' END || coalesce(nullif(lm.body, ''), nullif(lm.transcript, ''), '(' || lm.message_type || ')'),
           'waiting:' || w.id || ':' || to_char(now() AT TIME ZONE 'Asia/Muscat', 'YYYY-MM-DD HH24')
      FROM public.whatsapp_conversations w LEFT JOIN public.clients c ON c.id = w.client_id
      CROSS JOIN LATERAL (SELECT m.message_type, m.body, m.transcript FROM public.whatsapp_messages m
                           WHERE m.conversation_id = w.id AND m.direction = 'inbound' AND m.message_type NOT IN ('reaction', 'edit', 'revoke', 'system', 'unsupported')
                           ORDER BY m.created_at DESC LIMIT 1) lm
     WHERE w.route_key IN ('barka', 'muscat') AND coalesce(w.agent_muted, false)
       AND w.direct_contact_kind IN ('owner', 'office_call')
       AND w.ignored_at IS NULL AND coalesce(w.ignore_kind, '') = ''
       AND w.last_inbound_at BETWEEN now() - interval '12 hours' AND now() - interval '60 minutes'
       AND (w.last_outbound_at IS NULL OR w.last_outbound_at < w.last_inbound_at)
       AND NOT (lm.message_type = 'text' AND coalesce(lm.body, '') ~ '^\s*(شكرا|شكراً|مشكور|مشكورين|يعطيك العافي[هة]|الله يعطيك العافي[هة]|تمام|اوكي|أوكي|ok|okay|العفو|طيب|ان شاء الله|إن شاء الله|انشاءالله|حياك|وعليكم السلام|بنعم[هة]|بخير|الحمد ?لله)[\s!.،,🌹👍🙏❤️]*$')
       AND NOT EXISTS (SELECT 1 FROM crm_repair_private.reply_watch_snooze s WHERE s.conversation_id = w.id AND s.until > now())
       AND NOT EXISTS (SELECT 1 FROM public.whatsapp_automation_events e WHERE e.company_id = w.company_id AND e.action_type = 'owner_notify'
                        AND e.status = 'applied' AND e.payload->>'event_key' LIKE 'waiting:' || w.id || ':%' AND (e.created_at > now() - interval '175 minutes' OR e.created_at > date_trunc('day', now() AT TIME ZONE 'Asia/Muscat') AT TIME ZONE 'Asia/Muscat'
                             AND (SELECT count(*) FROM public.whatsapp_automation_events e2 WHERE e2.company_id = w.company_id AND e2.action_type = 'owner_notify'
                                   AND e2.status = 'applied' AND e2.payload->>'event_key' LIKE 'waiting:' || w.id || ':%'
                                   AND e2.created_at > date_trunc('day', now() AT TIME ZONE 'Asia/Muscat') AT TIME ZONE 'Asia/Muscat') >= 2))
    UNION ALL
    SELECT * FROM (SELECT DISTINCT ON (w.id) 'loc_promise' AS kind, w.id, w.company_id, w.route_key, coalesce(nullif(c.name, ''), nullif(w.customer_name, ''), 'عميل'), w.customer_phone,
           round(extract(epoch FROM now() - m.created_at) / 60)::int, left(m.body, 200),
           'loc_promise:' || w.id || ':' || to_char(now() AT TIME ZONE 'Asia/Muscat', 'YYYY-MM-DD')
      FROM public.whatsapp_messages m JOIN public.whatsapp_conversations w ON w.id = m.conversation_id LEFT JOIN public.clients c ON c.id = w.client_id
     WHERE m.direction = 'outbound' AND m.actor_type = 'automated' AND m.created_at BETWEEN now() - interval '3 hours' AND now() - interval '20 minutes'
       AND m.body ~ '(برسل|ارسل|أرسل|نرسل|بنرسل|برسلك|ارسلك)\s*(لك|لك)?\s*(ال)?(موقع|لوكيشن|اللوكيشن)'
       AND m.body !~ '(متى|يوم)\s*بت?روح'
       AND NOT EXISTS (SELECT 1 FROM public.whatsapp_messages x WHERE x.conversation_id = m.conversation_id AND x.direction = 'outbound'
                        AND x.created_at >= m.created_at AND x.body ~ '(maps\.google|goo\.gl|maps\.app)')
       AND NOT coalesce(w.agent_muted, false) AND w.ignored_at IS NULL AND w.route_key IN ('barka', 'muscat')
     ORDER BY w.id, m.created_at DESC) lp
  LOOP
    IF EXISTS (SELECT 1 FROM public.whatsapp_automation_events e WHERE e.company_id = r.company_id AND e.action_type = 'owner_notify'
                AND e.status = 'applied' AND e.payload->>'event_key' = r.ekey) THEN CONTINUE; END IF;
    v_line := CASE r.route_key WHEN 'barka' THEN 'بركاء' WHEN 'muscat' THEN 'مسقط' ELSE '' END;
    v_text := CASE r.kind
      WHEN 'waiting' THEN '⏰ عميل ينتظر ردك من ' || CASE WHEN r.mins >= 120 THEN (r.mins / 60) || ' ساعة' ELSE r.mins || ' دقيقة' END || ' · ' || v_line
        || E'\nالاسم: ' || r.who || E'\nالرقم: ' || coalesce(r.customer_phone, '') || E'\nينتظر: ' || left(coalesce(r.why, ''), 300)
      WHEN 'owner_wait' THEN '⏰ مالك ينتظر ردك من ' || CASE WHEN r.mins >= 120 THEN (r.mins / 60) || ' ساعة' ELSE r.mins || ' دقيقة' END || ' · ' || v_line
        || E' (العقل موقوف عنده)\nالاسم: ' || r.who || E'\nالرقم: ' || coalesce(r.customer_phone, '') || E'\nآخر رسالة منه: ' || left(coalesce(r.why, ''), 300)
      ELSE '📍 العقل وعد العميل باللوكيشن من ' || r.mins || ' دقيقة وما انرسل · ' || v_line
        || E'\nالاسم: ' || r.who || E'\nالرقم: ' || coalesce(r.customer_phone, '') || E'\nأرسل له اللوكيشن أو قل له متى' END;
    v_out := v_out || jsonb_build_object('kind', r.kind, 'conversation_id', r.id, 'mins', r.mins, 'event_key', r.ekey, 'text', v_text);
    IF p_send AND v_hour BETWEEN 8 AND 21 THEN
      PERFORM net.http_post(url := 'https://dmsckqjkcnsfmnzfjczz.supabase.co/functions/v1/whatsapp-owner-hot-alert',
        headers := jsonb_build_object('content-type', 'application/json', 'x-crm-agent', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'crm_reply_agent')),
        body := jsonb_build_object('action', 'notify_owner', 'company_id', r.company_id, 'route_key', r.route_key, 'text', v_text, 'event_key', r.ekey),
        timeout_milliseconds := 30000);
    END IF;
  END LOOP;
  RETURN jsonb_build_object('at', now(), 'sent', p_send AND v_hour BETWEEN 8 AND 21, 'alerts', v_out);
END $function$;
