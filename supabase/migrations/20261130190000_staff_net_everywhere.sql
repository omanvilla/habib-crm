-- SQL188 (30 Nov 2026, Ahmed «نعم» to locking owner net from staff in the remaining places, after SQL186):
--  1. crm_price_studies_pending: owner_message (it says «يوصلك صافي X») and owner_report_path go to the owner only.
--  2. Storage: staff no longer read owner.pdf either (it carries the same net). Inspection photos and other files stay readable.
--     Consequence: sending a study by hand from the phone is the owner's only (the system still sends it by template).
--  3. owner_leads.notes: our study lines with the net («صافي المالك X», «والسعر العادل عندنا X صافي», «دراسة … مبدئية بسعر/بصافي
--     متوقع/بتوقع X») lose the number. Each note is copied first to crm_repair_private.owner_leads_notes_sql188 (owner/service
--     only), so nothing is lost. The owner's own asking price in his words («ابي 61 صافي») stays: staff need it to talk to him.
--  4. tasks.notes: the same copy-then-strip (managers read every task).
--  5. whatsapp_messages sent by the price study (channel_source crm_price_study: text, template, owner.pdf) are owner-only (RLS).
--  price-study (code) stops writing the net into notes; the WhatsApp screen also hides figures in other outbound «يوصلك / صافي»
--  messages typed on the phone (screen only). Changes SQL146: staff no longer send a study from the phone.
-- Rollback: 188-staff-net-everywhere.rollback.sql (restores the notes from the copy, the function and the policy).
SET LOCAL lock_timeout = '10s';
DO $$ DECLARE d text := pg_get_functiondef('public.crm_price_studies_pending()'::regprocedure); BEGIN
  IF md5(d) <> 'b0dd66d66f2ecdf3eb7d935efaba2701'
     OR position('then s.commission end as commission, s.owner_message,' in d) = 0
     OR position('           s.owner_report_path, case when' in d) = 0 THEN
    RAISE EXCEPTION 'SQL188 refused: crm_price_studies_pending changed since SQL186, read it again first';
  END IF;
  d := replace(d, 'then s.commission end as commission, s.owner_message,',
    'then s.commission end as commission, case when public.my_role() = ''owner'' then s.owner_message end as owner_message,');
  d := replace(d, '           s.owner_report_path, case when',
    '           case when public.my_role() = ''owner'' then s.owner_report_path end as owner_report_path, case when');
  EXECUTE d;
END $$;

DROP POLICY IF EXISTS crm_price_studies_staff_read ON storage.objects;
CREATE POLICY crm_price_studies_staff_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'price-studies'
         AND ((SELECT public.my_role()) = 'owner'
              OR ((SELECT public.my_role()) IN ('manager', 'agent') AND name NOT ILIKE '%internal%.pdf' AND name NOT ILIKE '%owner%.pdf')));

CREATE TABLE IF NOT EXISTS crm_repair_private.owner_leads_notes_sql188 (
  owner_lead_id uuid PRIMARY KEY, notes text NOT NULL, saved_at timestamptz NOT NULL DEFAULT now());
REVOKE ALL ON crm_repair_private.owner_leads_notes_sql188 FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION crm_repair_private.strip_study_net(t text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO '' AS $f$
  select regexp_replace(regexp_replace(regexp_replace(coalesce(t, ''),
    'صافي\s+المالك(\s+المتوقع)?\s*:?\s*([0-9٠-٩][0-9٠-٩,.٬٫]*[0-9٠-٩]|[0-9٠-٩])', 'صافي المالك (عند أحمد)', 'g'),
    'والسعر\s+العادل\s+عندنا\s+([0-9٠-٩][0-9٠-٩,.٬٫]*[0-9٠-٩]|[0-9٠-٩])\s+صافي', 'والسعر العادل عند أحمد', 'g'),
    '(دراسة (سوق|سعر) مبدئية) (بسعر|بصافي متوقع|بتوقع) ([0-9٠-٩][0-9٠-٩,.٬٫]*[0-9٠-٩]|[0-9٠-٩])( الف)?( ريال)?( صافي)?', '\1 (الرقم عند أحمد)', 'g')
$f$;
REVOKE ALL ON FUNCTION crm_repair_private.strip_study_net(text) FROM PUBLIC, anon, authenticated;

INSERT INTO crm_repair_private.owner_leads_notes_sql188 (owner_lead_id, notes)
SELECT id, notes FROM public.owner_leads WHERE notes IS NOT NULL AND notes <> crm_repair_private.strip_study_net(notes)
ON CONFLICT (owner_lead_id) DO NOTHING;
UPDATE public.owner_leads l SET notes = crm_repair_private.strip_study_net(l.notes)
 WHERE l.id IN (SELECT owner_lead_id FROM crm_repair_private.owner_leads_notes_sql188) AND l.notes <> crm_repair_private.strip_study_net(l.notes);

-- 4. task notes (managers read every task; these «زيارة وتوقيع» / «قرار» rows carried «صافي المالك X»): same copy-then-strip
CREATE TABLE IF NOT EXISTS crm_repair_private.tasks_notes_sql188 (
  task_id uuid PRIMARY KEY, notes text NOT NULL, saved_at timestamptz NOT NULL DEFAULT now());
REVOKE ALL ON crm_repair_private.tasks_notes_sql188 FROM PUBLIC, anon, authenticated;
INSERT INTO crm_repair_private.tasks_notes_sql188 (task_id, notes)
SELECT id, notes FROM public.tasks WHERE notes IS NOT NULL AND notes <> crm_repair_private.strip_study_net(notes)
ON CONFLICT (task_id) DO NOTHING;
UPDATE public.tasks t SET notes = crm_repair_private.strip_study_net(t.notes)
 WHERE t.id IN (SELECT task_id FROM crm_repair_private.tasks_notes_sql188) AND t.notes <> crm_repair_private.strip_study_net(t.notes);

-- 5. WhatsApp: the messages the price study sends (its text, template and owner.pdf, channel_source crm_price_study) are not
--    readable by staff at all, in the chat, the inbox preview, search or over REST. The owner sees them as before.
DROP POLICY IF EXISTS whatsapp_messages_price_study_owner_only ON public.whatsapp_messages;
CREATE POLICY whatsapp_messages_price_study_owner_only ON public.whatsapp_messages AS RESTRICTIVE FOR SELECT TO authenticated
  USING (channel_source IS DISTINCT FROM 'crm_price_study' OR (SELECT public.my_role()) = 'owner');
