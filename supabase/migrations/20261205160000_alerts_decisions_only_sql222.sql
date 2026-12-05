-- SQL222 (5 Dec 2026, rulebook 1.27). Ahmed 5 Dec 4:21 PM: «أنا معطينك الحين صلاحية أنت تقدر تدخل واتساب وترد عليهم … إذا
-- العقل موقف وفي رد عاد أنت تروح ترد عليهم، ما يحتاج أنا أرد عليهم», and «فلا تستعجل وتسوي الرد. أول شيء خلينا نتناقش في الردود».
--
-- 1) R174's automatic run on his alert Reply stops (cron alert_reply_resume_tick inactive since 12:3x UTC): his Reply is still
--    saved and transcribed, then we read it with the chat and send him one list (what we understood, the reply we propose,
--    what is unclear) and send to the clients only after he confirms, all at once.
-- 2) reply_watch no longer asks Ahmed to answer routine chats (a handed-off or muted chat waiting for a reply, a location we
--    promised). Those go to crm_repair_private.chats_waiting_us(), which Claude works through from Barka WhatsApp Web
--    (rulebook 1.25 style). Ahmed keeps the alerts that need his decision: negotiation / serious buyer / price study /
--    meeting / call request, and anything about commission, final price, discount, fees, legal or inheritance.
--    Safety net: a routine chat still unanswered after 4 hours alerts Ahmed as before (so nobody is forgotten if we are down).
-- Rollback: select cron.alter_job((select jobid from cron.job where jobname='alert_reply_resume_tick'), active := true);
--           and remove the «SQL222 routine» block from reply_watch (db/changes/222-alerts-decisions-only.rollback.sql).

DO $$ BEGIN
  PERFORM cron.alter_job(j.jobid, active := false) FROM cron.job j WHERE j.jobname = 'alert_reply_resume_tick';
END $$;

-- what only Ahmed decides (rulebook 1.27): money, commission, final price, legal; the hard handoffs; a call he must make
CREATE OR REPLACE FUNCTION crm_repair_private.needs_ahmed_decision(p_reason text, p_last text DEFAULT NULL)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT coalesce(p_reason, '') ~ '^\s*(تفاوض|مشتري جاد|دراسة سعر|اجتماع|طلب اتصال)\s*:'
      OR (coalesce(p_reason, '') || ' ' || coalesce(p_last, '')) ~ '(عمول|آخر سعر|اخر سعر|أقل سعر|اقل سعر|السعر النهائي|خصم|ينزل|تنزل|تفاوض|قانون|محامي|ورث|تركة|رسوم|ضريب|الملكية باسم|تحويل.{0,12}ملكي|عربون|كم يعطي البنك|سقف البنك|commission|discount|final price|lawyer|legal)'
$$;

-- the chats Claude answers from Barka WhatsApp Web: handed off or muted, the client's last message unanswered (7 days)
CREATE OR REPLACE FUNCTION crm_repair_private.chats_waiting_us(p_days integer DEFAULT 7)
RETURNS TABLE (conversation_id uuid, route_key text, who text, phone text, kind text, waiting_min integer, reason text, last_msg text, needs_ahmed boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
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
   ORDER BY w.last_inbound_at
$$;
REVOKE ALL ON FUNCTION crm_repair_private.chats_waiting_us(integer) FROM PUBLIC, anon, authenticated;

-- reply_watch: routine chats are ours for 4 hours (no «رد عليه» to Ahmed), decisions still reach him
DO $mig$
DECLARE f text; v_old text; v_new text;
BEGIN
  f := pg_get_functiondef('crm_repair_private.reply_watch(boolean)'::regprocedure);
  IF position('SQL222 routine' IN f) > 0 THEN RETURN; END IF;
  v_old := $x$  LOOP
    IF EXISTS (SELECT 1 FROM public.whatsapp_automation_events e WHERE e.company_id = r.company_id AND e.action_type = 'owner_notify'
                AND (e.status = 'applied' OR e.payload ? 'digest_key') AND e.payload->>'event_key' = r.ekey) THEN CONTINUE; END IF;$x$;
  v_new := $x$  LOOP
    -- SQL222 routine (rulebook 1.27): not a decision for Ahmed → Claude answers it from Barka WhatsApp Web
    -- (crm_repair_private.chats_waiting_us); only after 4 hours unanswered does it reach Ahmed, as a safety net
    IF r.mins < 240 AND NOT crm_repair_private.needs_ahmed_decision(CASE WHEN r.kind = 'waiting' THEN r.why END, CASE WHEN r.kind <> 'waiting' THEN r.why END) THEN
      v_out := v_out || jsonb_build_object('kind', r.kind, 'conversation_id', r.id, 'mins', r.mins, 'queued_for_claude', true);
      CONTINUE;
    END IF;
    IF EXISTS (SELECT 1 FROM public.whatsapp_automation_events e WHERE e.company_id = r.company_id AND e.action_type = 'owner_notify'
                AND (e.status = 'applied' OR e.payload ? 'digest_key') AND e.payload->>'event_key' = r.ekey) THEN CONTINUE; END IF;$x$;
  IF position(v_old IN f) = 0 THEN RAISE EXCEPTION 'SQL222: reply_watch loop head not found'; END IF;
  EXECUTE replace(f, v_old, v_new);
END $mig$;
