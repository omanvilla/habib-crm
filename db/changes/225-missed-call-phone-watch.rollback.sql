-- Rollback SQL225: removes the watch, the alert-line wrapper and consistency_check line p (the missed-call function falls back
-- to its old direct alert only if it is redeployed on the previous commit 7bca8e5).
SELECT cron.unschedule('missed_call_phone_watch');
DO $do$
DECLARE d text := pg_get_functiondef('crm_repair_private.consistency_check()'::regprocedure); i int;
BEGIN
  i := strpos(d, '  -- p. SQL225:');
  IF i = 0 THEN RETURN; END IF;
  d := left(d, i - 1) || E'END $function$\n';
  EXECUTE d;
END $do$;
DROP FUNCTION IF EXISTS public.crm_missed_call_alert_owner(uuid, text, text);
DROP FUNCTION IF EXISTS crm_repair_private.missed_call_watch();
DROP FUNCTION IF EXISTS crm_repair_private.missed_call_watch_status();
DROP TABLE IF EXISTS crm_repair_private.missed_call_watch_log;
ALTER TABLE crm_repair_private.missed_call_devices DROP COLUMN IF EXISTS retired_at;
