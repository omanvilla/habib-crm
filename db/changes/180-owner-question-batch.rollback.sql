-- Rollback of SQL180: the job and the function; the SQL179 trigger back to owner_key only. Queue rows and automation events
-- stay as a record; unsent asks are skipped.
SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'owner_question_tick';
UPDATE public.whatsapp_outreach_queue SET status = 'skipped', reason = coalesce(reason, '') || ' | sql180_rolled_back' WHERE kind = 'owner_question' AND status = 'approved';
DROP FUNCTION IF EXISTS crm_repair_private.owner_question_tick(boolean);
DROP TRIGGER IF EXISTS crm_owner_key_mute ON public.whatsapp_outreach_queue;
CREATE TRIGGER crm_owner_key_mute AFTER UPDATE OF status ON public.whatsapp_outreach_queue
  FOR EACH ROW WHEN (NEW.kind = 'owner_key' AND NEW.status = 'sent' AND OLD.status IS DISTINCT FROM 'sent' AND NOT coalesce(NEW.dry_run, false)) EXECUTE FUNCTION crm_repair_private.owner_key_mute();
