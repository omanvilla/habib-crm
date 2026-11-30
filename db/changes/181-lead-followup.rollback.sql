-- Rollback of SQL181: the job and the function. Queue rows (kind lead_followup) and automation events stay as a record;
-- unsent rows are skipped.
SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'lead_followup_tick';
UPDATE public.whatsapp_outreach_queue SET status = 'skipped', reason = coalesce(reason, '') || ' | sql181_rolled_back' WHERE kind = 'lead_followup' AND status = 'approved';
DROP FUNCTION IF EXISTS crm_repair_private.lead_followup_tick(boolean);
