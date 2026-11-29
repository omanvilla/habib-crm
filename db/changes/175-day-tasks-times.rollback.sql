-- Rollback SQL175: the function goes; the column stays (it holds Maram's start times) unless Ahmed approves dropping it.
DROP FUNCTION IF EXISTS public.crm_day_task_start(uuid);
-- crm_day_tasks(date) keeps returning started_at (harmless; NULL without the start function).
