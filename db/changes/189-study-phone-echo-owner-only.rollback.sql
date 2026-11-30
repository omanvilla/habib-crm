-- Rollback SQL189: the echo trigger stops marking, the policy goes back to SQL188, the marks are removed.
SET LOCAL lock_timeout = '10s';
DO $$ DECLARE d text := pg_get_functiondef('crm_repair_private.price_study_on_echo()'::regprocedure);
  a text := '    -- SQL189: mark the echo'; z text := '     WHERE public.whatsapp_messages.id = NEW.id;' || chr(10);
  i int := position(a in d); j int := position(z in d);
BEGIN
  IF i > 0 AND j > i THEN EXECUTE left(d, i - 1) || substr(d, j + length(z)); END IF;
END $$;
DROP POLICY IF EXISTS whatsapp_messages_price_study_owner_only ON public.whatsapp_messages;
CREATE POLICY whatsapp_messages_price_study_owner_only ON public.whatsapp_messages AS RESTRICTIVE FOR SELECT TO authenticated
  USING (channel_source IS DISTINCT FROM 'crm_price_study' OR (SELECT public.my_role()) = 'owner');
UPDATE public.whatsapp_messages SET raw_payload = raw_payload - 'price_study_echo' WHERE raw_payload ? 'price_study_echo';
