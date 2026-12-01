-- SQL194 rollback: reply_watch as it was before (handoff chats with the agent not muted, and location promises).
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
