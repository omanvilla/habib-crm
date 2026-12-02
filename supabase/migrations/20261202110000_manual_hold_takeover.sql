-- SQL197 (2 Dec 2026, Ahmed's card «رجّعها + قاعدة 30 دقيقة»): a chat someone in the office wrote in by hand stayed silent for good
-- (crm_chat_hold = 'manual_reply' until the «return» button); 99564443 asked the price at 8:32 PM and nobody answered.
-- Now: a client's real message (not a sticker / reaction) in such a chat that nobody answered for 30 minutes (7 AM to 10 PM Muscat, up to 6 hours old) hands the
-- chat back to the brain, which answers his last message, and Ahmed gets a WhatsApp note. Rulebook 3.2 changed with this.
-- Chats with any handoff open, muted chats, owners, brokers, live deals, developers,
-- office-call lines, ignored chats and chats the brain never classified are left alone. Once per chat in 6 hours. A message after about 9:30 PM is not taken over the next morning (over 6 hours old).
-- Rollback: db/changes/197-manual-hold-takeover.rollback.sql (unschedule the job, drop the function).
SET LOCAL lock_timeout = '10s';

CREATE OR REPLACE FUNCTION crm_repair_private.manual_hold_takeover_tick(p_dry boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  r record; v_out jsonb := '[]'::jsonb; v_secret text; v_text text; v_line text;
  v_hour int := extract(hour FROM now() AT TIME ZONE 'Asia/Muscat');
BEGIN
  IF v_hour < 7 OR v_hour >= 22 THEN RETURN jsonb_build_object('skipped', 'hours', 'hour', v_hour); END IF;
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'crm_reply_agent';
  IF v_secret IS NULL THEN RETURN jsonb_build_object('skipped', 'no_secret'); END IF;
  FOR r IN
    SELECT w.id, w.company_id, w.client_id, w.route_key, w.customer_phone,
           coalesce(nullif(c.name, ''), nullif(w.customer_name, ''), 'عميل') AS who,
           round(extract(epoch FROM now() - lm.message_timestamp) / 60)::int AS mins,
           CASE WHEN lm.message_type = 'audio' THEN '🎤 ' ELSE '' END
             || coalesce(nullif(lm.transcript, ''), nullif(lm.body, ''), '(' || lm.message_type || ')') AS said
      FROM public.whatsapp_conversations w
      LEFT JOIN public.clients c ON c.id = w.client_id
      -- his newest message of any kind: a sticker / reaction / revoke after our answer needs no reply (review: the agent's resume
      -- answers the newest inbound, so a takeover must only start on a real message)
      CROSS JOIN LATERAL (SELECT m.message_type, m.body, m.transcript, m.message_timestamp FROM public.whatsapp_messages m
                           WHERE m.conversation_id = w.id AND m.direction = 'inbound'
                           ORDER BY m.message_timestamp DESC LIMIT 1) lm
     WHERE w.route_key IN ('barka', 'muscat') AND w.ignored_at IS NULL AND coalesce(w.ignore_kind, '') = ''
       AND NOT coalesce(w.agent_muted, false) AND w.direct_contact_kind IS NULL
       -- any handoff (meeting, office call, ...) stays with the office; reply_watch already alerts on those
       AND NOT coalesce(w.human_handoff_required, false)
       AND lm.message_type NOT IN ('reaction', 'edit', 'revoke', 'system', 'unsupported', 'sticker')
       AND lm.message_timestamp BETWEEN now() - interval '6 hours' AND now() - interval '30 minutes'
       AND NOT EXISTS (SELECT 1 FROM public.whatsapp_messages o WHERE o.conversation_id = w.id AND o.direction = 'outbound'
                        AND o.message_timestamp >= lm.message_timestamp)
       AND public.crm_chat_hold(w.id) = 'manual_reply'
       AND coalesce(c.client_type, '') NOT IN ('seller', 'landlord')
       AND NOT EXISTS (SELECT 1 FROM public.properties x WHERE x.owner_client_id = w.client_id)
       -- a live deal (negotiation / bank) stays with Ahmed
       AND NOT EXISTS (SELECT 1 FROM public.deals d WHERE d.client_id = w.client_id AND d.stage IN ('negotiation', 'awaiting_finance'))
       -- only chats the brain treated as a client in the last 30 days (owners, brokers, live deals and chats it never saw stay with
       -- the office; 37954c3b, a building owner Ahmed talks to, has no category)
       AND (SELECT d.analysis->>'category' FROM public.whatsapp_reply_drafts d WHERE d.conversation_id = w.id AND d.analysis ? 'category'
             AND NOT coalesce((d.analysis->>'dry_run')::boolean, false) AND d.created_at > now() - interval '30 days'
             ORDER BY d.created_at DESC LIMIT 1) IN ('buyer', 'tenant', 'investor', 'general', 'unclear')
       -- a bare «thanks / ok» needs no answer
       AND NOT (lm.message_type = 'text' AND coalesce(lm.body, '') ~ '^\s*(شكرا|شكراً|مشكور|مشكورين|يعطيك العافي[هة]|الله يعطيك العافي[هة]|تمام|اوكي|أوكي|ok|okay|العفو|طيب|ان شاء الله|إن شاء الله|انشاءالله|حياك|بنعم[هة]|الحمد ?لله)[\s!.،,🌹👍🙏❤️]*$')
       AND NOT EXISTS (SELECT 1 FROM public.whatsapp_automation_events e WHERE e.conversation_id = w.id
                        AND e.action_type = 'manual_takeover' AND e.created_at > now() - interval '6 hours')
  LOOP
    v_line := CASE r.route_key WHEN 'barka' THEN 'بركاء' WHEN 'muscat' THEN 'مسقط' ELSE '' END;
    v_text := '🤖 محادثة كانت يدوية وما انرد على العميل من ' || CASE WHEN r.mins >= 120 THEN (r.mins / 60) || ' ساعة' ELSE r.mins || ' دقيقة' END
      || '، فرجعت للعقل عشان يرد عليه (لو العقل حوّلها لك يجيك تنبيه ثاني) · ' || v_line
      || E'\nالاسم: ' || r.who || E'\nالرقم: ' || coalesce(r.customer_phone, '') || E'\nآخر رسالة منه: ' || left(coalesce(r.said, ''), 300);
    v_out := v_out || jsonb_build_object('conversation_id', r.id, 'mins', r.mins, 'text', v_text);
    IF NOT p_dry THEN
      INSERT INTO public.whatsapp_automation_events (company_id, conversation_id, client_id, action_type, status, applied_at, reason, payload)
      VALUES (r.company_id, r.id, r.client_id, 'manual_takeover', 'applied', now(), 'no_reply_30m', jsonb_build_object('mins', r.mins));
      -- same as the inbox «return to the brain» button
      UPDATE public.whatsapp_conversations SET agent_returned_at = now() WHERE id = r.id;
      PERFORM net.http_post(url := 'https://dmsckqjkcnsfmnzfjczz.supabase.co/functions/v1/whatsapp-reply-agent',
        headers := jsonb_build_object('content-type', 'application/json', 'x-crm-agent', v_secret),
        body := jsonb_build_object('resume', true, 'conversation_id', r.id), timeout_milliseconds := 120000);
      PERFORM net.http_post(url := 'https://dmsckqjkcnsfmnzfjczz.supabase.co/functions/v1/whatsapp-owner-hot-alert',
        headers := jsonb_build_object('content-type', 'application/json', 'x-crm-agent', v_secret),
        body := jsonb_build_object('action', 'notify_owner', 'company_id', r.company_id, 'route_key', r.route_key, 'text', v_text,
                                   'event_key', 'takeover:' || r.id || ':' || to_char(now() AT TIME ZONE 'Asia/Muscat', 'YYYY-MM-DD HH24')),
        timeout_milliseconds := 30000);
    END IF;
  END LOOP;
  RETURN jsonb_build_object('dry', p_dry, 'hour', v_hour, 'cases', v_out);
END $function$;
REVOKE ALL ON FUNCTION crm_repair_private.manual_hold_takeover_tick(boolean) FROM PUBLIC, anon, authenticated;

SELECT cron.schedule('manual_hold_takeover', '*/5 3-17 * * *', $$ select crm_repair_private.manual_hold_takeover_tick(); $$);
