-- SQL212 (Ahmed 4 Dec 2026: decision card «رقم مسقط + زر صباحي» and «اول ما ارسل بتجيني الرسائل عادي حتى لو دفعة واحدة»;
-- rulebook 1.21): Ahmed's alerts leave from the old Muscat number 71770030 (whatsapp-owner-hot-alert ALERT_ROUTE = muscat),
-- and an alert that can't reach him because his 24-hour window is closed waits (status pending_review, reason window_closed)
-- instead of being dropped by WhatsApp (17 of 17 failed with 131047 on 4 Dec).
--   1. When Ahmed writes anything to the alert number, this trigger asks the function to release the waiting alerts at once.
--   2. reply_watch never reminds Ahmed about his own chats (they are marked owner and muted, so the owner_wait branch could
--      otherwise send «مالك ينتظر ردك» about Ahmed's own messages now that he writes to the Muscat number every day).
CREATE OR REPLACE FUNCTION crm_repair_private.owner_alert_line_flush() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE v_route text; v_wa text; v_owner text;
BEGIN
  SELECT route_key, right(regexp_replace(coalesce(customer_wa_id, customer_phone, ''), '\D', '', 'g'), 8) INTO v_route, v_wa
    FROM public.whatsapp_conversations WHERE id = NEW.conversation_id;
  IF v_route IS DISTINCT FROM 'muscat' THEN RETURN NULL; END IF;
  SELECT right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 8) INTO v_owner FROM public.profiles
   WHERE company_id = NEW.company_id AND role = 'owner' AND is_active ORDER BY created_at LIMIT 1;
  IF v_owner IS NULL OR v_owner = '' OR v_wa IS DISTINCT FROM v_owner THEN RETURN NULL; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.whatsapp_automation_events e WHERE e.company_id = NEW.company_id
                  AND ((e.action_type IN ('owner_notify', 'owner_hot_alert') AND e.status = 'pending_review' AND e.reason = 'window_closed')
                       OR (e.action_type = 'owner_price_study' AND e.status = 'detected' AND e.reason = 'queued'))
                  AND e.created_at > now() - interval '3 days') THEN RETURN NULL; END IF;
  PERFORM net.http_post(url := 'https://dmsckqjkcnsfmnzfjczz.supabase.co/functions/v1/whatsapp-owner-hot-alert',
    headers := jsonb_build_object('content-type', 'application/json', 'x-crm-agent', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'crm_reply_agent')),
    body := jsonb_build_object('action', 'flush_owner_queue', 'company_id', NEW.company_id), timeout_milliseconds := 60000);
  RETURN NULL;
END $f$;
REVOKE ALL ON FUNCTION crm_repair_private.owner_alert_line_flush() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS owner_alert_line_flush ON public.whatsapp_messages;
CREATE TRIGGER owner_alert_line_flush AFTER INSERT ON public.whatsapp_messages
  FOR EACH ROW WHEN (NEW.direction = 'inbound') EXECUTE FUNCTION crm_repair_private.owner_alert_line_flush();

DO $rw$
DECLARE d text := pg_get_functiondef('crm_repair_private.reply_watch(boolean)'::regprocedure);
  a_old text := $o$       AND (w.direct_contact_kind IN ('owner', 'office_call') OR coalesce(w.agent_muted_reason, '') LIKE 'فحص الردود:%')$o$;
  a_new text := $o$       AND (w.direct_contact_kind IN ('owner', 'office_call') OR coalesce(w.agent_muted_reason, '') LIKE 'فحص الردود:%')
       AND NOT EXISTS (SELECT 1 FROM public.profiles op WHERE op.company_id = w.company_id AND op.role = 'owner' AND op.is_active
                        AND right(regexp_replace(coalesce(op.phone, ''), '\D', '', 'g'), 8) <> ''
                        AND right(regexp_replace(coalesce(op.phone, ''), '\D', '', 'g'), 8) = right(regexp_replace(coalesce(w.customer_wa_id, w.customer_phone, ''), '\D', '', 'g'), 8))$o$;
BEGIN
  IF position('op.role = ''owner''' IN d) > 0 THEN RETURN; END IF;
  IF position(a_old IN d) = 0 THEN RAISE EXCEPTION 'reply_watch_changed'; END IF;
  EXECUTE replace(d, a_old, a_new);
END $rw$;
