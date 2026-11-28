-- SQL172 (28 Nov 2026, Ahmed: «أنا ما أريد هذه الأغلاط تصير، أريد لازم يكون في شيء يوقف هذه الأغلاط»). Reply guards, database side.
--   1. Missed-call receptionist (SQL167): no «شفنا اتصالك…» into a chat that is going on right now. 99685443 wrote at 10:39, the agent
--      was answering him, and at 10:41 he got «شفنا اتصالك وما نقدر نرد الحين / اكتب لنا موضوعك هنا». A caller who wrote to us, or got a
--      message from us, on any of our lines in the last 30 minutes is skipped (wa_reason chat_active).
--   2. crm_repair_private.reply_watch(p_send): every 15 minutes 8 AM - 10 PM Oman (cron reply_watch). Ahmed hears on WhatsApp, once per
--      chat and day (event_key in whatsapp_automation_events), when:
--        a. a client is waiting for us: his last message is 60+ minutes old (up to 12 h), nothing went to him after it, and his chat waits
--           for Ahmed (human_handoff_required: «سؤال ما عندي جوابه», «طلب اتصال», negotiation …). 9 of 11 «سؤال ما عندي جوابه» of the
--           last 7 days never got any answer; one waited 27 hours.
--        b. the agent promised the location («برسلك الموقع») 20+ minutes ago (up to 3 h) and no location went to that chat since.
--      Muted and ignored chats are left out. p_send = false returns the list and sends nothing (the check / dry run).
-- Rollback: 172-reply-guards.rollback.sql
SET LOCAL lock_timeout = '10s';

-- 1. missed call: skip a chat that is going on now
DO $do$
DECLARE d text; n text;
BEGIN
  d := pg_get_functiondef('public.crm_missed_call_plan(text,text,boolean)'::regprocedure);
  IF position('chat_active' IN d) > 0 THEN RETURN; END IF;
  n := replace(d,
    $a$  ELSIF v_hold IN ('negotiation', 'muted') THEN$a$,
    $b$  ELSIF EXISTS (SELECT 1 FROM public.whatsapp_conversations w2 WHERE w2.company_id = d.company_id AND w2.customer_wa_id = v_wa
                  AND greatest(coalesce(w2.last_inbound_at, '-infinity'), coalesce(w2.last_outbound_at, '-infinity')) > v_now - interval '30 minutes') THEN
    -- SQL172: he is writing with us right now (99685443, 28 Nov): the «اكتب لنا موضوعك» line would only interrupt
    v_status := 'skipped'; v_reason := 'chat_active';
  ELSIF v_hold IN ('negotiation', 'muted') THEN$b$);
  IF n = d THEN RAISE EXCEPTION 'SQL172: crm_missed_call_plan anchor not found'; END IF;
  EXECUTE n;
END $do$;

-- 2. reply watch
CREATE OR REPLACE FUNCTION crm_repair_private.reply_watch(p_send boolean DEFAULT true)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE r record; v_out jsonb := '[]'::jsonb; v_key text; v_text text; v_line text; v_hour int;
BEGIN
  v_hour := extract(hour FROM now() AT TIME ZONE 'Asia/Muscat');
  FOR r IN
    -- a. a client waiting for an answer that only Ahmed can give
    SELECT 'waiting' AS kind, w.id, w.company_id, w.route_key, coalesce(nullif(c.name, ''), nullif(w.customer_name, ''), 'عميل') AS who, w.customer_phone,
           round(extract(epoch FROM now() - w.last_inbound_at) / 60)::int AS mins, w.handoff_reason AS why,
           'waiting:' || w.id || ':' || to_char(now() AT TIME ZONE 'Asia/Muscat', 'YYYY-MM-DD HH24') AS ekey  -- Ahmed 28 Nov: remind every hour until answered
      FROM public.whatsapp_conversations w LEFT JOIN public.clients c ON c.id = w.client_id
     WHERE w.route_key IN ('barka', 'muscat') AND w.human_handoff_required
       AND w.last_inbound_at BETWEEN now() - interval '12 hours' AND now() - interval '60 minutes'
       AND (w.last_outbound_at IS NULL OR w.last_outbound_at < w.last_inbound_at)
       AND NOT coalesce(w.agent_muted, false) AND w.ignored_at IS NULL
    UNION ALL
    -- b. «برسلك الموقع» and no location after it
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
REVOKE ALL ON FUNCTION crm_repair_private.reply_watch(boolean) FROM PUBLIC, anon, authenticated;

SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'reply_watch';
SELECT cron.schedule('reply_watch', '7-59/15 4-17 * * *', $$ select crm_repair_private.reply_watch(true); $$);

-- 28 Nov (Ahmed: «انرسل لي مرتين»): the hour bucket sent two reminders 15 minutes apart (15:52 day key, 16:07 hour key). Now one an
-- hour per chat counted from the last one, and a chat can be snoozed (Ahmed calls the land buyer tomorrow). Applied live as a
-- replace on the function; table:
CREATE TABLE IF NOT EXISTS crm_repair_private.reply_watch_snooze (conversation_id uuid PRIMARY KEY, until timestamptz NOT NULL, reason text, created_at timestamptz NOT NULL DEFAULT now());
REVOKE ALL ON crm_repair_private.reply_watch_snooze FROM PUBLIC, anon, authenticated;
-- (reply_watch waiting branch: AND NOT EXISTS snooze until > now() AND NOT EXISTS owner_notify 'waiting:<conv>:%' in the last 55 minutes)

-- 28 Nov evening (Ahmed: «أكثر من مرة توصلني رسالة … ليش توصلني واجد»): at most 2 reminders per chat per day (after 1 h, then 3 h
-- later), and a chat waiting on something already in hand is snoozed (بوشهم waits for the Nasser specs Ahmed is approving).
DO $do$
DECLARE d text; n text;
BEGIN
  d := pg_get_functiondef('crm_repair_private.reply_watch(boolean)'::regprocedure);
  n := replace(d, $a$AND e.created_at > now() - interval '55 minutes')$a$,
    $b$AND (e.created_at > now() - interval '175 minutes' OR e.created_at > date_trunc('day', now() AT TIME ZONE 'Asia/Muscat') AT TIME ZONE 'Asia/Muscat'
                             AND (SELECT count(*) FROM public.whatsapp_automation_events e2 WHERE e2.company_id = w.company_id AND e2.action_type = 'owner_notify'
                                   AND e2.status = 'applied' AND e2.payload->>'event_key' LIKE 'waiting:' || w.id || ':%'
                                   AND e2.created_at > date_trunc('day', now() AT TIME ZONE 'Asia/Muscat') AT TIME ZONE 'Asia/Muscat') >= 2))$b$);
  IF n = d THEN RAISE EXCEPTION 'anchor'; END IF;
  EXECUTE n;
END $do$;
INSERT INTO crm_repair_private.reply_watch_snooze VALUES ('e95b52bc-748a-45c0-82f1-f43a7f29832e', '2026-11-30 20:00:00+00', 'ينتظر رسالة مواصفات فلل ناصر (موافقة أحمد)')
  ON CONFLICT (conversation_id) DO UPDATE SET until = excluded.until, reason = excluded.reason;
