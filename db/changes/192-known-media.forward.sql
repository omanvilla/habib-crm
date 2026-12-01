-- SQL192 (Ahmed 1 Dec 2026: «تضيفه في النظام عشان يتعرف عليه إذا أي شخص ثاني جاي يتواصل بخصوص هذه الفيلا»).
-- A forwarded video or picture is the same file, so WhatsApp gives it the same sha256. Once a media message is linked to a
-- property by hand, its sha256 is remembered, and the next client who forwards the same file gets the link on arrival.
-- The reply agent already knows what to do with a linked message (available: the ad; sold: R6; withdrawn: R24).
-- No agent code change. Service only: RLS on, no policies.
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
  SELECT nullif(CASE WHEN p_type IN ('video', 'image') THEN p_raw -> p_type ->> 'sha256' END, '')
$$;

-- arrival: a known file takes its property
CREATE OR REPLACE FUNCTION crm_repair_private.known_media_apply() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE v_sha text; v_prop uuid;
BEGIN
  IF NEW.direction <> 'inbound' OR NEW.message_type NOT IN ('video', 'image') OR NEW.matched_property_id IS NOT NULL THEN RETURN NEW; END IF;
  v_sha := crm_repair_private.wa_media_sha(NEW.message_type, NEW.raw_payload);
  IF v_sha IS NULL THEN RETURN NEW; END IF;
  SELECT k.property_id INTO v_prop FROM public.whatsapp_known_media k WHERE k.sha256 = v_sha AND k.company_id = NEW.company_id;
  IF v_prop IS NOT NULL THEN NEW.matched_property_id := v_prop; NEW.property_match_status := 'auto_matched'; END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;  -- never block a message
END $$;

-- a link made by hand teaches the file (a wrong link corrected by hand moves it)
CREATE OR REPLACE FUNCTION crm_repair_private.known_media_learn() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE v_sha text;
BEGIN
  IF NEW.direction <> 'inbound' OR NEW.message_type NOT IN ('video', 'image') OR NEW.matched_property_id IS NULL
     OR NEW.property_match_status IS DISTINCT FROM 'resolved_manual' THEN RETURN NULL; END IF;
  v_sha := crm_repair_private.wa_media_sha(NEW.message_type, NEW.raw_payload);
  IF v_sha IS NULL THEN RETURN NULL; END IF;
  INSERT INTO public.whatsapp_known_media (sha256, company_id, property_id, media_type, label, learned_from)
  VALUES (v_sha, NEW.company_id, NEW.matched_property_id, NEW.message_type, (SELECT p.title FROM public.properties p WHERE p.id = NEW.matched_property_id), NEW.id)
  ON CONFLICT (sha256) DO UPDATE SET property_id = EXCLUDED.property_id, label = EXCLUDED.label, learned_from = EXCLUDED.learned_from;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN RETURN NULL;
END $$;

CREATE OR REPLACE TRIGGER whatsapp_known_media_apply BEFORE INSERT ON public.whatsapp_messages
  FOR EACH ROW EXECUTE FUNCTION crm_repair_private.known_media_apply();
CREATE OR REPLACE TRIGGER whatsapp_known_media_learn AFTER INSERT OR UPDATE OF matched_property_id, property_match_status ON public.whatsapp_messages
  FOR EACH ROW EXECUTE FUNCTION crm_repair_private.known_media_learn();

-- what was already linked by hand in the last 90 days (newest link wins)
INSERT INTO public.whatsapp_known_media (sha256, company_id, property_id, media_type, label, learned_from)
SELECT DISTINCT ON (sha) sha, company_id, matched_property_id, message_type, (SELECT p.title FROM public.properties p WHERE p.id = m.matched_property_id), id
FROM (SELECT m.*, crm_repair_private.wa_media_sha(m.message_type, m.raw_payload) AS sha FROM public.whatsapp_messages m
      WHERE m.direction = 'inbound' AND m.message_type IN ('video', 'image') AND m.property_match_status = 'resolved_manual'
        AND m.matched_property_id IS NOT NULL AND m.message_timestamp > now() - interval '90 days') m
WHERE sha IS NOT NULL ORDER BY sha, message_timestamp DESC
ON CONFLICT (sha256) DO NOTHING;
