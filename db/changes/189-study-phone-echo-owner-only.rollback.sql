-- Rollback SQL189: the echo trigger stops marking, the policy goes back to SQL188, the marks are removed.
SET LOCAL lock_timeout = '10s';
DO $$ DECLARE d text := pg_get_functiondef('crm_repair_private.price_study_on_echo()'::regprocedure);
  k text := '        UPDATE public.whatsapp_messages SET raw_payload = coalesce(raw_payload, ''{}''::jsonb) || jsonb_build_object(''price_study_echo'', s.id)
         WHERE id = NEW.id;  -- SQL189: owner-only from now on (the text and owner.pdf carry the net)
';
BEGIN
  IF position(k in d) > 0 THEN EXECUTE replace(d, k, ''); END IF;
END $$;
DROP POLICY IF EXISTS whatsapp_messages_price_study_owner_only ON public.whatsapp_messages;
CREATE POLICY whatsapp_messages_price_study_owner_only ON public.whatsapp_messages AS RESTRICTIVE FOR SELECT TO authenticated
  USING (channel_source IS DISTINCT FROM 'crm_price_study' OR (SELECT public.my_role()) = 'owner');
UPDATE public.whatsapp_messages SET raw_payload = raw_payload - 'price_study_echo' WHERE raw_payload ? 'price_study_echo';
