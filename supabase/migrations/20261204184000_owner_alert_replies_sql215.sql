-- SQL215 (Ahmed 4 Dec 2026, 10:22–10:26 PM: «لما اسوي الرد على الرسالة يبين عندك اني انا رديت على هذه الرسالة بالضبط، وحتى
-- العقل يبين عنده، والCRM نفس الشيء»; rulebook 1.23): Ahmed answers an alert with WhatsApp's Reply on the alert line (Muscat).
--   1. owner_alert_replies keeps what he said (text, voice, photos) on the client / property the quoted alert was about.
--      Owner-only (it may carry the owner's net price or commission talk, which staff never see).
--   2. The alert rows carry conversation_id / client_id / property_id (whatsapp-owner-hot-alert), and every client is now his
--      own WhatsApp message, so a quote names one client. A photo or voice note he sends within 10 minutes after a linked
--      reply (WhatsApp quotes only the first one) joins the same client.
--   3. reply_watch: the digest goes out as a header + one message per client (notify_owner_batch); single alerts and the
--      30-minute takeover carry conversation_id.
CREATE TABLE IF NOT EXISTS public.owner_alert_replies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id),
  alert_event_id uuid,
  alert_meta_id text,
  conversation_id uuid,
  client_id uuid,
  property_id uuid,
  source_conversation_id uuid NOT NULL,
  message_id uuid NOT NULL UNIQUE,
  whatsapp_message_id text,
  message_type text,
  body text,
  media_id text,
  media_path text,
  media_type text,
  linked_by text NOT NULL CHECK (linked_by IN ('quote', 'follow_on')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS owner_alert_replies_conv ON public.owner_alert_replies (conversation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS owner_alert_replies_client ON public.owner_alert_replies (client_id, created_at DESC);
CREATE INDEX IF NOT EXISTS owner_alert_replies_prop ON public.owner_alert_replies (property_id, created_at DESC);
ALTER TABLE public.owner_alert_replies ENABLE ROW LEVEL SECURITY;
DO $p$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'owner_alert_replies' AND policyname = 'owner reads alert replies') THEN
    CREATE POLICY "owner reads alert replies" ON public.owner_alert_replies FOR SELECT TO authenticated
      USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'owner' AND p.is_active IS NOT FALSE AND p.company_id = owner_alert_replies.company_id));
  END IF;
END $p$;
REVOKE ALL ON public.owner_alert_replies FROM anon;
GRANT SELECT ON public.owner_alert_replies TO authenticated;

CREATE INDEX IF NOT EXISTS whatsapp_automation_events_owner_meta ON public.whatsapp_automation_events ((payload->>'meta_message_id'))
  WHERE action_type IN ('owner_notify', 'owner_hot_alert');

-- photos he sends: private bucket, read by the owner only
INSERT INTO storage.buckets (id, name, public) VALUES ('owner-replies', 'owner-replies', false) ON CONFLICT (id) DO NOTHING;
DO $p$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'owner reads owner replies media') THEN
    CREATE POLICY "owner reads owner replies media" ON storage.objects FOR SELECT TO authenticated
      USING (bucket_id = 'owner-replies' AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'owner' AND p.is_active IS NOT FALSE
                                                      AND p.company_id::text = split_part(storage.objects.name, '/', 1)));
  END IF;
END $p$;

CREATE OR REPLACE FUNCTION crm_repair_private.owner_alert_reply_capture() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE v_route text; v_wa text; v_owner text; ev record; prev record; v_conv uuid; v_client uuid; v_prop uuid; v_event uuid; v_meta text;
        v_linked text; v_id uuid;
BEGIN
  IF NEW.message_type IN ('reaction', 'edit', 'revoke', 'system', 'unsupported') THEN RETURN NULL; END IF;
  SELECT route_key, right(regexp_replace(coalesce(customer_wa_id, customer_phone, ''), '\D', '', 'g'), 8) INTO v_route, v_wa
    FROM public.whatsapp_conversations WHERE id = NEW.conversation_id;
  IF v_route IS DISTINCT FROM 'muscat' THEN RETURN NULL; END IF;
  SELECT right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 8) INTO v_owner FROM public.profiles
   WHERE company_id = NEW.company_id AND role = 'owner' AND is_active ORDER BY created_at LIMIT 1;
  IF v_owner IS NULL OR v_owner = '' OR v_wa IS DISTINCT FROM v_owner THEN RETURN NULL; END IF;
  IF NEW.reply_to_message_id IS NOT NULL THEN
    SELECT e.id, e.conversation_id, e.client_id, e.property_id INTO ev FROM public.whatsapp_automation_events e
     WHERE e.company_id = NEW.company_id AND e.action_type IN ('owner_notify', 'owner_hot_alert')
       AND e.payload->>'meta_message_id' = NEW.reply_to_message_id ORDER BY e.created_at DESC LIMIT 1;
    IF NOT FOUND THEN RETURN NULL; END IF;  -- he quoted something that is not an alert
    v_event := ev.id; v_meta := NEW.reply_to_message_id; v_conv := ev.conversation_id; v_client := ev.client_id; v_prop := ev.property_id; v_linked := 'quote';
  ELSE
    SELECT r.* INTO prev FROM public.owner_alert_replies r
     WHERE r.source_conversation_id = NEW.conversation_id AND r.created_at > now() - interval '10 minutes'
       AND (r.conversation_id IS NOT NULL OR r.property_id IS NOT NULL) ORDER BY r.created_at DESC LIMIT 1;
    IF NOT FOUND THEN RETURN NULL; END IF;
    v_event := prev.alert_event_id; v_meta := prev.alert_meta_id; v_conv := prev.conversation_id; v_client := prev.client_id; v_prop := prev.property_id; v_linked := 'follow_on';
  END IF;
  IF v_conv IS NOT NULL AND v_client IS NULL THEN SELECT client_id INTO v_client FROM public.whatsapp_conversations WHERE id = v_conv; END IF;
  -- photos of a visit belong to the property he last asked about
  IF v_prop IS NULL AND v_client IS NOT NULL THEN
    SELECT i.property_id INTO v_prop FROM public.property_inquiries i WHERE i.client_id = v_client ORDER BY i.last_inquiry_at DESC NULLS LAST LIMIT 1;
  END IF;
  INSERT INTO public.owner_alert_replies (company_id, alert_event_id, alert_meta_id, conversation_id, client_id, property_id, source_conversation_id,
                                          message_id, whatsapp_message_id, message_type, body, media_id, linked_by)
  VALUES (NEW.company_id, v_event, v_meta, v_conv, v_client, v_prop, NEW.conversation_id, NEW.id, NEW.whatsapp_message_id, NEW.message_type,
          coalesce(NEW.body, NEW.raw_payload->'image'->>'caption', NEW.raw_payload->'video'->>'caption'),
          CASE WHEN NEW.message_type IN ('image', 'video', 'audio', 'document') THEN NEW.media_id END, v_linked)
  ON CONFLICT (message_id) DO NOTHING RETURNING id INTO v_id;
  IF v_id IS NULL THEN RETURN NULL; END IF;
  PERFORM net.http_post(url := 'https://dmsckqjkcnsfmnzfjczz.supabase.co/functions/v1/whatsapp-owner-hot-alert',
    headers := jsonb_build_object('content-type', 'application/json', 'x-crm-agent', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'crm_reply_agent')),
    body := jsonb_build_object('action', 'owner_reply', 'reply_id', v_id), timeout_milliseconds := 60000);
  RETURN NULL;
EXCEPTION WHEN others THEN
  RAISE WARNING 'owner_alert_reply_capture: %', SQLERRM;
  RETURN NULL;
END $f$;
REVOKE ALL ON FUNCTION crm_repair_private.owner_alert_reply_capture() FROM PUBLIC, anon, authenticated;
DO $t$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'owner_alert_reply_capture' AND tgrelid = 'public.whatsapp_messages'::regclass) THEN
    CREATE TRIGGER owner_alert_reply_capture AFTER INSERT ON public.whatsapp_messages
      FOR EACH ROW WHEN (NEW.direction = 'inbound') EXECUTE FUNCTION crm_repair_private.owner_alert_reply_capture();
  END IF;
END $t$;

-- reply_watch: single alerts carry the chat; the digest becomes header + one message per client
DO $rw$
DECLARE d text := pg_get_functiondef('crm_repair_private.reply_watch(boolean)'::regprocedure);
  a1 text := $o$body := jsonb_build_object('action', 'notify_owner', 'company_id', r.company_id, 'route_key', r.route_key, 'text', v_text, 'event_key', r.ekey),$o$;
  b1 text := $o$body := jsonb_build_object('action', 'notify_owner', 'company_id', r.company_id, 'route_key', r.route_key, 'text', v_text, 'event_key', r.ekey, 'conversation_id', r.id),$o$;
  ds int; de int; dtail text := $o$'event_key', v_dkey),
      timeout_milliseconds := 30000);$o$;
BEGIN
  IF position('notify_owner_batch' IN d) > 0 THEN RETURN; END IF;
  IF position(a1 IN d) = 0 THEN RAISE EXCEPTION 'reply_watch_changed (single)'; END IF;
  d := replace(d, a1, b1);
  ds := position($o$    v_text := CASE WHEN v_n = 1 THEN g.items->0->>'text' ELSE$o$ IN d); de := position(dtail IN d);
  IF ds = 0 OR de = 0 OR de < ds THEN RAISE EXCEPTION 'reply_watch_changed (digest)'; END IF;
  d := left(d, ds - 1) || $n$    v_text := '📋 ' || v_n || ' ناس ينتظرون ردك · ' || CASE g.route_key WHEN 'barka' THEN 'بركاء' WHEN 'muscat' THEN 'مسقط' ELSE '' END
      || '. كل واحد في رسالة لحاله (الأقدم أول)، ولو عندك كلام عن أحد سوّ Reply على رسالته.';
    PERFORM net.http_post(url := 'https://dmsckqjkcnsfmnzfjczz.supabase.co/functions/v1/whatsapp-owner-hot-alert',
      headers := jsonb_build_object('content-type', 'application/json', 'x-crm-agent', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'crm_reply_agent')),
      body := jsonb_build_object('action', 'notify_owner_batch', 'company_id', g.company_id, 'header', v_text, 'event_key', v_dkey,
        'items', (SELECT jsonb_agg(jsonb_build_object('text', x->>'text', 'conversation_id', x->>'conversation_id', 'event_key', x->>'event_key') ORDER BY o)
                    FROM jsonb_array_elements(g.items) WITH ORDINALITY t(x, o) WHERE o <= 8)),
      timeout_milliseconds := 150000);$n$
    || substr(d, de + length(dtail));
  EXECUTE d;
END $rw$;

DO $mt$
DECLARE d text := pg_get_functiondef('crm_repair_private.manual_hold_takeover_tick(boolean)'::regprocedure);
  a1 text := $o$'event_key', 'takeover:' || r.id || ':' || to_char(now() AT TIME ZONE 'Asia/Muscat', 'YYYY-MM-DD HH24')),$o$;
BEGIN
  IF position($o$'conversation_id', r.id$o$ IN d) > 0 THEN RETURN; END IF;
  IF position(a1 IN d) = 0 THEN RAISE EXCEPTION 'manual_hold_takeover_tick_changed'; END IF;
  EXECUTE replace(d, a1, $o$'event_key', 'takeover:' || r.id || ':' || to_char(now() AT TIME ZONE 'Asia/Muscat', 'YYYY-MM-DD HH24'), 'conversation_id', r.id),$o$);
END $mt$;
