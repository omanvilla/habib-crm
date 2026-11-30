-- SQL189 (30 Nov 2026, follow-up to SQL188, Ahmed «اقفل صافي المالك عن الموظف»; review finding on PR #151):
-- a study sent by hand from a branch phone comes back as an echo with channel_source whatsapp_business_app, so the SQL188
-- policy (crm_price_study only) let staff read it (the text says «يوصلك صافي X»; the PDF is owner.pdf).
--  1. price_study_on_echo (SQL146) also marks a matching echo raw_payload.price_study_echo = study id, for a study in any status
--     (the PDF often closes the study before the text echo arrives; the sent_by_phone call still runs only on pending studies).
--     channel_source stays whatsapp_business_app, so every other trigger and the reply agent see the message as before.
--  2. The RESTRICTIVE policy also hides marked rows from everyone but the owner.
--  3. Past echoes matched by the same rule (3 PDFs, 24 Nov and earlier) are marked.
-- Rollback: 189-study-phone-echo-owner-only.rollback.sql.
SET LOCAL lock_timeout = '10s';
DO $$ DECLARE d text := pg_get_functiondef('crm_repair_private.price_study_on_echo()'::regprocedure);
  k text := $k$    norm := regexp_replace(coalesce(NEW.body, ''), '\s+', ' ', 'g');
$k$;
BEGIN
  IF md5(d) <> 'bda88c0a6f17bf197db6a5e8c37464f1' OR position(k in d) = 0 THEN
    RAISE EXCEPTION 'SQL189 refused: price_study_on_echo changed since SQL146, read it again first';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'whatsapp_messages'
                 AND policyname = 'whatsapp_messages_price_study_owner_only') THEN
    RAISE EXCEPTION 'SQL189 refused: SQL188 is not applied';
  END IF;
  -- the mark has its own lookup with no status filter
  d := replace(d, k, k || $m$    -- SQL189: mark the echo of a study (any status) owner-only; the text and owner.pdf carry the net
    UPDATE public.whatsapp_messages SET raw_payload = coalesce(raw_payload, '{}'::jsonb) || jsonb_build_object('price_study_echo', x.id)
      FROM (SELECT p.id FROM public.owner_price_studies p
             WHERE p.conversation_id = NEW.conversation_id AND p.submitted_at < coalesce(NEW.message_timestamp, now())
               AND ((NEW.message_type = 'document' AND lower(coalesce(NEW.raw_payload #>> '{document,mime_type}', '')) = 'application/pdf')
                    OR (NEW.message_type = 'text' AND length(trim(coalesce(p.owner_message, ''))) >= 30
                        AND position(left(regexp_replace(trim(p.owner_message), '\s+', ' ', 'g'), 40) in norm) > 0))
             ORDER BY p.submitted_at DESC LIMIT 1) x
     WHERE public.whatsapp_messages.id = NEW.id;
$m$);
  EXECUTE d;
END $$;

DROP POLICY IF EXISTS whatsapp_messages_price_study_owner_only ON public.whatsapp_messages;
CREATE POLICY whatsapp_messages_price_study_owner_only ON public.whatsapp_messages AS RESTRICTIVE FOR SELECT TO authenticated
  USING ((channel_source IS DISTINCT FROM 'crm_price_study' AND NOT coalesce(raw_payload ? 'price_study_echo', false))
         OR (SELECT public.my_role()) = 'owner');

UPDATE public.whatsapp_messages m
   SET raw_payload = coalesce(m.raw_payload, '{}'::jsonb) || jsonb_build_object('price_study_echo', x.study_id)
  FROM (SELECT DISTINCT ON (m2.id) m2.id, p.id AS study_id
          FROM public.owner_price_studies p
          JOIN public.whatsapp_messages m2 ON m2.conversation_id = p.conversation_id AND m2.direction = 'outbound'
           AND m2.channel_source = 'whatsapp_business_app' AND m2.message_timestamp > p.submitted_at
         WHERE (m2.message_type = 'document' AND lower(coalesce(m2.raw_payload #>> '{document,mime_type}', '')) = 'application/pdf')
            OR (m2.message_type = 'text' AND length(trim(coalesce(p.owner_message, ''))) >= 30
                AND position(left(regexp_replace(trim(p.owner_message), '\s+', ' ', 'g'), 40)
                             in regexp_replace(coalesce(m2.body, ''), '\s+', ' ', 'g')) > 0)
         ORDER BY m2.id, p.submitted_at DESC) x
 WHERE m.id = x.id AND NOT coalesce(m.raw_payload ? 'price_study_echo', false);
