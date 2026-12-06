-- Rollback of SQL231: the function body as it was right before SQL231 is kept in crm_repair_private._sql231_backup
-- (md5 71e85faeed8eb84f3fcf16fc7912a878 = SQL224 live body), then the cron goes back to every 10 minutes.
-- The brain side is rolled back by pinning whatsapp-reply-agent to the previous commit (8ece51e).
DO $rb$ BEGIN EXECUTE (SELECT def FROM crm_repair_private._sql231_backup ORDER BY at DESC LIMIT 1); END $rb$;
SELECT cron.alter_job(j.jobid, schedule := '3-53/10 4-16 * * *') FROM cron.job j WHERE j.command ILIKE '%owner_question_tick%';
