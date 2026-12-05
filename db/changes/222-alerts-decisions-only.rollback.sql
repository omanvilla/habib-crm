-- Rollback SQL222 (rulebook 1.27): routine «رد عليه» alerts back to Ahmed, R174 auto-run back on.
DO $$ BEGIN PERFORM cron.alter_job(j.jobid, active := true) FROM cron.job j WHERE j.jobname = 'alert_reply_resume_tick'; END $$;
DO $rb$
DECLARE f text; s int; e int;
BEGIN
  f := pg_get_functiondef('crm_repair_private.reply_watch(boolean)'::regprocedure);
  s := position('    -- SQL222 routine' IN f);
  IF s = 0 THEN RETURN; END IF;
  e := position('      CONTINUE;
    END IF;
' IN substr(f, s));
  f := substr(f, 1, s - 1) || substr(f, s + e - 1 + length('      CONTINUE;
    END IF;
'));
  EXECUTE f;
END $rb$;
-- chats_waiting_us() and needs_ahmed_decision() are read-only helpers; leaving them is harmless.
