-- Rollback of SQL178: the job and the function. Rows already in whatsapp_outreach_queue (kind owner_key) and the
-- whatsapp_automation_events (locked_visit, locked_visit_reply) stay as a record; unsent asks are skipped.
SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'locked_visit_tick';
UPDATE public.whatsapp_outreach_queue SET status = 'skipped', reason = coalesce(reason, '') || ' | sql178_rolled_back' WHERE kind = 'owner_key' AND status = 'approved';
DROP FUNCTION IF EXISTS crm_repair_private.locked_visit_tick(boolean, interval);
