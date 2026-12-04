-- SQL212 (4 Dec 2026, R168). Ahmed: «ما يهمني سرعة الرد … حتى لو يتأخر عليه شوية 3-4 دقائق … كأنه إنسان حقيقي … ياخذ وقته
-- بس يجيب له المعلومات الحقيقية». The reply agent no longer answers on the message trigger while the customer's last message is
-- younger than REPLY_DELAY_S (180 s): it returns «deferred». This tick, every minute, calls the agent once (due:true) for each
-- conversation's newest inbound message that is 3 to 20 minutes old and has no draft yet. Each message is called once
-- (crm_repair_private.reply_due_calls). With the old agent (which answers on the trigger) the tick finds no such messages
-- except the ones the agent skipped on purpose, and calls those once, harmlessly.
CREATE TABLE IF NOT EXISTS crm_repair_private.reply_due_calls (
  message_id uuid PRIMARY KEY,
  called_at timestamptz NOT NULL DEFAULT now(),
  request_id bigint
);
ALTER TABLE crm_repair_private.reply_due_calls ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION crm_repair_private.reply_due_tick()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE r record; v_secret text; n integer := 0;
BEGIN
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'crm_reply_agent';
  IF v_secret IS NULL THEN RETURN 0; END IF;
  DELETE FROM crm_repair_private.reply_due_calls WHERE called_at < now() - interval '3 days';
  FOR r IN
    SELECT m.id
      FROM public.whatsapp_messages m
      JOIN public.whatsapp_automation_runtime rt ON rt.company_id = m.company_id AND rt.reply_agent_mode <> 'off'
      JOIN public.clients c ON c.id = m.client_id
     WHERE m.direction = 'inbound' AND m.client_id IS NOT NULL AND m.conversation_id IS NOT NULL
       AND m.message_timestamp BETWEEN now() - interval '20 minutes' AND now() - interval '180 seconds'
       -- the conversation's newest inbound message
       AND NOT EXISTS (SELECT 1 FROM public.whatsapp_messages m2 WHERE m2.conversation_id = m.conversation_id AND m2.direction = 'inbound'
                        AND (m2.message_timestamp > m.message_timestamp OR (m2.message_timestamp = m.message_timestamp AND m2.created_at > m.created_at)))
       AND NOT EXISTS (SELECT 1 FROM public.whatsapp_reply_drafts d WHERE d.message_id = m.id)
       AND NOT EXISTS (SELECT 1 FROM crm_repair_private.reply_due_calls x WHERE x.message_id = m.id)
       -- same filters as wake_reply_agent: never the company's own numbers, test mode only for allowed phones
       AND NOT EXISTS (SELECT 1 FROM public.company_lead_routes lr
                        WHERE regexp_replace(coalesce(lr.whatsapp_number, ''), '\D', '', 'g') = regexp_replace(coalesce(c.phone_normalized, c.phone, ''), '\D', '', 'g')
                          AND coalesce(c.phone_normalized, c.phone, '') <> '')
       AND (rt.mode <> 'test' OR regexp_replace(coalesce(c.phone_normalized, c.phone, ''), '\D', '', 'g') = ANY (
             SELECT regexp_replace(x, '\D', '', 'g') FROM unnest(coalesce(rt.allowed_customer_phones, '{}')) x))
     ORDER BY m.message_timestamp
     LIMIT 8
  LOOP
    INSERT INTO crm_repair_private.reply_due_calls (message_id, request_id)
    VALUES (r.id, net.http_post(
      url := 'https://dmsckqjkcnsfmnzfjczz.supabase.co/functions/v1/whatsapp-reply-agent',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-crm-agent', v_secret),
      body := jsonb_build_object('message_id', r.id, 'due', true),
      timeout_milliseconds := 150000))
    ON CONFLICT (message_id) DO NOTHING;
    n := n + 1;
  END LOOP;
  RETURN n;
END $function$;

REVOKE ALL ON FUNCTION crm_repair_private.reply_due_tick() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE crm_repair_private.reply_due_calls FROM PUBLIC, anon, authenticated;

SELECT cron.unschedule('reply_due_tick') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'reply_due_tick');
SELECT cron.schedule('reply_due_tick', '* * * * *', $$ select crm_repair_private.reply_due_tick(); $$);
