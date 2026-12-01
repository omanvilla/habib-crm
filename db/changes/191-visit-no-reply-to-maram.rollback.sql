-- Rollback of SQL191: the morning job stops and the trigger does nothing. Tasks already written and the viewing_id column stay
-- (data is never deleted).
SELECT cron.unschedule('visit_no_reply_tick');
ALTER TABLE public.crm_day_tasks DISABLE TRIGGER crm_day_task_visit_result;
