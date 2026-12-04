-- SQL208 (audit 4 Dec 2026, item B2; Ahmed 16:41 «مبدئيا أنا موافق على كل شيء»): Ahmed got 12–31 separate «⏰ ينتظر ردك»
-- WhatsApp alerts a day (one per chat, each chat up to twice). Now the reminders of one line go out together in ONE message,
-- at most every ~3 hours (8 AM–9 PM => about 4 a day at most), up to 8 chats listed, the longest waiting first.
-- Two kinds stay instant because a client is actively waiting on them: the brain's «سؤال ما عندي جوابه» and a promised location.
-- Per-chat limits are unchanged (175 min apart, max 2 a day): a chat inside a combined message gets an owner_notify row with
-- status 'skipped' and payload.digest_key, which the per-chat checks now count. Builds on SQL205 (audit-muted chats).
CREATE OR REPLACE FUNCTION crm_repair_private.reply_watch(p_send boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE r record; v_out jsonb := '[]'::jsonb; v_key text; v_text text; v_line text; v_hour int;
        v_digest jsonb := '[]'::jsonb; g record; v_dkey text; v_n int; v_sent_digests jsonb := '[]'::jsonb;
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
                        AND (e.status = 'applied' OR e.payload ? 'digest_key') AND e.payload->>'event_key' LIKE 'waiting:' || w.id || ':%' AND (e.created_at > now() - interval '175 minutes' OR e.created_at > date_trunc('day', now() AT TIME ZONE 'Asia/Muscat') AT TIME ZONE 'Asia/Muscat'
                             AND (SELECT count(*) FROM public.whatsapp_automation_events e2 WHERE e2.company_id = w.company_id AND e2.action_type = 'owner_notify'
                                   AND (e2.status = 'applied' OR e2.payload ? 'digest_key') AND e2.payload->>'event_key' LIKE 'waiting:' || w.id || ':%'
                                   AND e2.created_at > date_trunc('day', now() AT TIME ZONE 'Asia/Muscat') AT TIME ZONE 'Asia/Muscat') >= 2))
    UNION ALL
    -- SQL195: muted owner / office-call chats with a real unanswered message
    SELECT CASE WHEN w.direct_contact_kind IN ('owner', 'office_call') THEN 'owner_wait' ELSE 'audit_wait' END, w.id, w.company_id, w.route_key, coalesce(nullif(c.name, ''), nullif(w.customer_name, ''), 'مالك'), w.customer_phone,
           round(extract(epoch FROM now() - w.last_inbound_at) / 60)::int,
           CASE WHEN lm.message_type = 'audio' THEN '🎤 ' ELSE '' END || coalesce(nullif(lm.body, ''), nullif(lm.transcript, ''), '(' || lm.message_type || ')'),
           'waiting:' || w.id || ':' || to_char(now() AT TIME ZONE 'Asia/Muscat', 'YYYY-MM-DD HH24')
      FROM public.whatsapp_conversations w LEFT JOIN public.clients c ON c.id = w.client_id
      CROSS JOIN LATERAL (SELECT m.message_type, m.body, m.transcript FROM public.whatsapp_messages m
                           WHERE m.conversation_id = w.id AND m.direction = 'inbound' AND m.message_type NOT IN ('reaction', 'edit', 'revoke', 'system', 'unsupported')
                           ORDER BY m.created_at DESC LIMIT 1) lm
     WHERE w.route_key IN ('barka', 'muscat') AND coalesce(w.agent_muted, false)
       AND (w.direct_contact_kind IN ('owner', 'office_call') OR coalesce(w.agent_muted_reason, '') LIKE 'فحص الردود:%')
       AND w.ignored_at IS NULL AND coalesce(w.ignore_kind, '') = ''
       AND w.last_inbound_at BETWEEN now() - interval '12 hours' AND now() - interval '60 minutes'
       AND (w.last_outbound_at IS NULL OR w.last_outbound_at < w.last_inbound_at)
       AND NOT (lm.message_type = 'text' AND coalesce(lm.body, '') ~ '^\s*(شكرا|شكراً|مشكور|مشكورين|يعطيك العافي[هة]|الله يعطيك العافي[هة]|تمام|اوكي|أوكي|ok|okay|العفو|طيب|ان شاء الله|إن شاء الله|انشاءالله|حياك|وعليكم السلام|بنعم[هة]|بخير|الحمد ?لله)[\s!.،,🌹👍🙏❤️]*$')
       AND NOT EXISTS (SELECT 1 FROM crm_repair_private.reply_watch_snooze s WHERE s.conversation_id = w.id AND s.until > now())
       AND NOT EXISTS (SELECT 1 FROM public.whatsapp_automation_events e WHERE e.company_id = w.company_id AND e.action_type = 'owner_notify'
                        AND (e.status = 'applied' OR e.payload ? 'digest_key') AND e.payload->>'event_key' LIKE 'waiting:' || w.id || ':%' AND (e.created_at > now() - interval '175 minutes' OR e.created_at > date_trunc('day', now() AT TIME ZONE 'Asia/Muscat') AT TIME ZONE 'Asia/Muscat'
                             AND (SELECT count(*) FROM public.whatsapp_automation_events e2 WHERE e2.company_id = w.company_id AND e2.action_type = 'owner_notify'
                                   AND (e2.status = 'applied' OR e2.payload ? 'digest_key') AND e2.payload->>'event_key' LIKE 'waiting:' || w.id || ':%'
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
                AND (e.status = 'applied' OR e.payload ? 'digest_key') AND e.payload->>'event_key' = r.ekey) THEN CONTINUE; END IF;
    v_line := CASE r.route_key WHEN 'barka' THEN 'بركاء' WHEN 'muscat' THEN 'مسقط' ELSE '' END;
    v_text := CASE r.kind
      WHEN 'waiting' THEN '⏰ عميل ينتظر ردك من ' || CASE WHEN r.mins >= 120 THEN (r.mins / 60) || ' ساعة' ELSE r.mins || ' دقيقة' END || ' · ' || v_line
        || E'\nالاسم: ' || r.who || E'\nالرقم: ' || coalesce(r.customer_phone, '') || E'\nينتظر: ' || left(coalesce(r.why, ''), 300)
      WHEN 'owner_wait' THEN '⏰ مالك ينتظر ردك من ' || CASE WHEN r.mins >= 120 THEN (r.mins / 60) || ' ساعة' ELSE r.mins || ' دقيقة' END || ' · ' || v_line
        || E' (العقل موقوف عنده)\nالاسم: ' || r.who || E'\nالرقم: ' || coalesce(r.customer_phone, '') || E'\nآخر رسالة منه: ' || left(coalesce(r.why, ''), 300)
      WHEN 'audit_wait' THEN '⏰ ' || CASE WHEN r.who = 'مالك' THEN 'عميل' ELSE r.who END || ' ينتظر ردك من ' || CASE WHEN r.mins >= 120 THEN (r.mins / 60) || ' ساعة' ELSE r.mins || ' دقيقة' END || ' · ' || v_line
        || E' (العقل موقوف عنده من فحص الردود)\nالرقم: ' || coalesce(r.customer_phone, '') || E'\nآخر رسالة منه: ' || left(coalesce(r.why, ''), 300)
        || E'\nرد عليه أو اكتب «كمّل يا عقل»'
      ELSE '📍 العقل وعد العميل باللوكيشن من ' || r.mins || ' دقيقة وما انرسل · ' || v_line
        || E'\nالاسم: ' || r.who || E'\nالرقم: ' || coalesce(r.customer_phone, '') || E'\nأرسل له اللوكيشن أو قل له متى' END;
    v_out := v_out || jsonb_build_object('kind', r.kind, 'conversation_id', r.id, 'mins', r.mins, 'event_key', r.ekey, 'text', v_text);
    -- SQL208: only the brain's «a question I can't answer» (client is waiting on Ahmed's answer) and a promised
    -- location go out on their own; every other «ينتظر» reminder joins one combined message (see below).
    IF NOT (r.kind = 'loc_promise' OR (r.kind = 'waiting' AND coalesce(r.why, '') ~ '^\s*سؤال ما عندي جوابه')) THEN
      v_digest := v_digest || jsonb_build_object('company_id', r.company_id, 'route_key', r.route_key, 'conversation_id', r.id,
                                                 'event_key', r.ekey, 'mins', r.mins, 'text', v_text);
      CONTINUE;
    END IF;
    IF p_send AND v_hour BETWEEN 8 AND 21 THEN
      PERFORM net.http_post(url := 'https://dmsckqjkcnsfmnzfjczz.supabase.co/functions/v1/whatsapp-owner-hot-alert',
        headers := jsonb_build_object('content-type', 'application/json', 'x-crm-agent', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'crm_reply_agent')),
        body := jsonb_build_object('action', 'notify_owner', 'company_id', r.company_id, 'route_key', r.route_key, 'text', v_text, 'event_key', r.ekey),
        timeout_milliseconds := 30000);
    END IF;
  END LOOP;
  -- SQL208: one combined reminder per line, at most once every ~3 hours (8 AM–9 PM, so about 4 a day at most).
  -- Chats keep waiting (they still qualify) until the next combined message; each chat still at most 2 a day.
  FOR g IN SELECT (d->>'company_id')::uuid AS company_id, d->>'route_key' AS route_key, jsonb_agg(d ORDER BY (d->>'mins')::int DESC) AS items
             FROM jsonb_array_elements(v_digest) d GROUP BY 1, 2
  LOOP
    v_n := jsonb_array_length(g.items);
    IF NOT (p_send AND v_hour BETWEEN 8 AND 21) THEN CONTINUE; END IF;
    IF EXISTS (SELECT 1 FROM public.whatsapp_automation_events e WHERE e.company_id = g.company_id AND e.action_type = 'owner_notify'
                AND e.status = 'applied' AND e.payload->>'event_key' LIKE 'waiting_digest:' || g.route_key || ':%'
                AND e.created_at > now() - interval '175 minutes') THEN CONTINUE; END IF;
    v_dkey := 'waiting_digest:' || g.route_key || ':' || to_char(now() AT TIME ZONE 'Asia/Muscat', 'YYYY-MM-DD HH24');
    v_text := '⏰ ' || v_n || CASE WHEN v_n = 1 THEN ' محادثة تنتظر ردك' ELSE ' محادثات تنتظر ردك' END || ' · '
      || CASE g.route_key WHEN 'barka' THEN 'بركاء' WHEN 'muscat' THEN 'مسقط' ELSE '' END
      || E'\n\n' || coalesce((SELECT string_agg(left(regexp_replace(x->>'text', '^⏰ ', ''), 420), E'\n\n' ORDER BY o)
                                 FROM jsonb_array_elements(g.items) WITH ORDINALITY t(x, o) WHERE o <= 8), '')
      || CASE WHEN v_n > 8 THEN E'\n\n… و' || (v_n - 8) || ' غيرهم في صفحة واتساب' ELSE '' END;
    PERFORM net.http_post(url := 'https://dmsckqjkcnsfmnzfjczz.supabase.co/functions/v1/whatsapp-owner-hot-alert',
      headers := jsonb_build_object('content-type', 'application/json', 'x-crm-agent', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'crm_reply_agent')),
      body := jsonb_build_object('action', 'notify_owner', 'company_id', g.company_id, 'route_key', g.route_key, 'text', v_text, 'event_key', v_dkey),
      timeout_milliseconds := 30000);
    -- mark each chat as reminded (inside the combined message) so the per-chat limits keep working
    INSERT INTO public.whatsapp_automation_events (company_id, conversation_id, action_type, status, reason, payload)
    SELECT g.company_id, (x->>'conversation_id')::uuid, 'owner_notify', 'skipped', 'in ' || v_dkey,
           jsonb_build_object('event_key', x->>'event_key', 'digest_key', v_dkey, 'route_key', g.route_key)
      FROM jsonb_array_elements(g.items) x;
    v_sent_digests := v_sent_digests || jsonb_build_object('event_key', v_dkey, 'items', v_n, 'text', v_text);
  END LOOP;
  RETURN jsonb_build_object('at', now(), 'sent', p_send AND v_hour BETWEEN 8 AND 21, 'alerts', v_out, 'digests', v_sent_digests);
END $function$;
