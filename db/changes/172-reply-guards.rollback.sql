-- SQL172 rollback: stop the reply watch and take the chat_active skip out of the missed-call plan.
SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'reply_watch';
DROP FUNCTION IF EXISTS crm_repair_private.reply_watch(boolean);
DO $do$
DECLARE d text; n text;
BEGIN
  d := pg_get_functiondef('public.crm_missed_call_plan(text,text,boolean)'::regprocedure);
  n := regexp_replace(d, '  ELSIF EXISTS \(SELECT 1 FROM public\.whatsapp_conversations w2 .*?v_reason := ''chat_active'';\s*\n', '', 's');
  IF n <> d THEN EXECUTE n; END IF;
END $do$;
