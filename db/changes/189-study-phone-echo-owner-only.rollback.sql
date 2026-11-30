-- Rollback SQL189: the echo trigger stops marking, the policy goes back to SQL188, the marks are removed.
SET LOCAL lock_timeout = '10s';
DO $$ DECLARE d text := pg_get_functiondef('crm_repair_private.price_study_on_echo()'::regprocedure);
  a1 text := '    -- SQL189: a text echo'; z1 text := '    -- end SQL189 text' || chr(10);
  a2 text := '        IF NEW.message_type = ''document'' THEN  -- SQL189'; z2 text := '        END IF;  -- end SQL189 pdf' || chr(10);
  i int; j int;
BEGIN
  i := position(a1 in d); j := position(z1 in d);
  IF i > 0 AND j > i THEN d := left(d, i - 1) || substr(d, j + length(z1)); END IF;
  i := position(a2 in d); j := position(z2 in d);
  IF i > 0 AND j > i THEN d := left(d, i - 1) || substr(d, j + length(z2)); END IF;
  EXECUTE d;
END $$;
DROP POLICY IF EXISTS whatsapp_messages_price_study_owner_only ON public.whatsapp_messages;
CREATE POLICY whatsapp_messages_price_study_owner_only ON public.whatsapp_messages AS RESTRICTIVE FOR SELECT TO authenticated
  USING (channel_source IS DISTINCT FROM 'crm_price_study' OR (SELECT public.my_role()) = 'owner');
UPDATE public.whatsapp_messages SET raw_payload = raw_payload - 'price_study_echo' WHERE raw_payload ? 'price_study_echo';
