-- SQL192 (Ahmed 1 Dec 2026: «تضيفه في النظام عشان يتعرف عليه إذا أي شخص ثاني جاي يتواصل بخصوص هذه الفيلا»).
-- A forwarded video or picture is the same file, so WhatsApp gives it the same sha256. Once a media message is linked to a
-- property by hand, its sha256 is remembered, and the next client who forwards the same file gets the link on arrival.
-- The reply agent already knows what to do with a linked message (available: the ad; sold: R6; withdrawn: R24).
-- No agent code change. Service only: RLS on, no policies.
-- VIDEOS only (review 1 Dec): pictures go through the vision queue, whose trigger resets their link, and a whole chat's
-- pictures can be resolved at once (SQL42), which would teach an ID card or a map screenshot. A video is the ad itself.
CREATE TABLE IF NOT EXISTS public.whatsapp_known_media (
  sha256 text PRIMARY KEY,
  company_id uuid NOT NULL,
  property_id uuid NOT NULL REFERENCES public.properties(id),
  media_type text NOT NULL,
  label text,
  learned_from uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.whatsapp_known_media ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.whatsapp_known_media FROM anon, authenticated;

CREATE OR REPLACE FUNCTION crm_repair_private.wa_media_sha(p_type text, p_raw jsonb) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT nullif(CASE WHEN p_type = 'video' AND jsonb_typeof(p_raw) = 'object' THEN p_raw -> 'video' ->> 'sha256' END, '')
$$;

-- arrival: a known file takes its property. AFTER the row is in (and after trg_process_property_links_from_whatsapp, which
-- fires first by name and may reset the link), and also when the webhook fills a placeholder row later.
CREATE OR REPLACE FUNCTION crm_repair_private.known_media_apply() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE v_sha text; v_prop uuid;
BEGIN
  v_sha := crm_repair_private.wa_media_sha(NEW.message_type, NEW.raw_payload);
  IF v_sha IS NULL THEN RETURN NULL; END IF;
  SELECT k.property_id INTO v_prop FROM public.whatsapp_known_media k WHERE k.sha256 = v_sha AND k.company_id = NEW.company_id;
  IF v_prop IS NOT NULL THEN
    UPDATE public.whatsapp_messages SET matched_property_id = v_prop, property_match_status = 'auto_matched'
     WHERE id = NEW.id AND matched_property_id IS NULL;
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'known_media_apply %: %', NEW.id, SQLERRM;  -- never block a message
  RETURN NULL;
END $$;

-- a link made by hand teaches the file (a wrong link corrected by hand moves it)
CREATE OR REPLACE FUNCTION crm_repair_private.known_media_learn() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE v_sha text;
BEGIN
  v_sha := crm_repair_private.wa_media_sha(NEW.message_type, NEW.raw_payload);
  IF v_sha IS NULL THEN RETURN NULL; END IF;
  INSERT INTO public.whatsapp_known_media (sha256, company_id, property_id, media_type, label, learned_from)
  VALUES (v_sha, NEW.company_id, NEW.matched_property_id, NEW.message_type, (SELECT p.title FROM public.properties p WHERE p.id = NEW.matched_property_id), NEW.id)
  ON CONFLICT (sha256) DO UPDATE SET property_id = EXCLUDED.property_id, label = EXCLUDED.label, learned_from = EXCLUDED.learned_from
    WHERE whatsapp_known_media.company_id = EXCLUDED.company_id;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'known_media_learn %: %', NEW.id, SQLERRM;
  RETURN NULL;
END $$;

-- the WHEN clauses keep every other message (text, outbound, pictures) out of the functions altogether
CREATE OR REPLACE TRIGGER whatsapp_known_media_apply AFTER INSERT OR UPDATE OF raw_payload ON public.whatsapp_messages
  FOR EACH ROW WHEN (NEW.direction = 'inbound' AND NEW.message_type = 'video' AND NEW.matched_property_id IS NULL)
  EXECUTE FUNCTION crm_repair_private.known_media_apply();
CREATE OR REPLACE TRIGGER whatsapp_known_media_learn AFTER INSERT OR UPDATE OF matched_property_id, property_match_status ON public.whatsapp_messages
  FOR EACH ROW WHEN (NEW.direction = 'inbound' AND NEW.message_type = 'video' AND NEW.matched_property_id IS NOT NULL AND NEW.property_match_status = 'resolved_manual')
  EXECUTE FUNCTION crm_repair_private.known_media_learn();

-- videos already linked by hand in the last 90 days (newest link wins)
INSERT INTO public.whatsapp_known_media (sha256, company_id, property_id, media_type, label, learned_from)
SELECT DISTINCT ON (sha) sha, company_id, matched_property_id, message_type, (SELECT p.title FROM public.properties p WHERE p.id = m.matched_property_id), id
FROM (SELECT m.*, crm_repair_private.wa_media_sha(m.message_type, m.raw_payload) AS sha FROM public.whatsapp_messages m
      WHERE m.direction = 'inbound' AND m.message_type = 'video' AND m.property_match_status = 'resolved_manual'
        AND m.matched_property_id IS NOT NULL AND m.message_timestamp > now() - interval '90 days') m
WHERE sha IS NOT NULL ORDER BY sha, message_timestamp DESC
ON CONFLICT (sha256) DO NOTHING;
