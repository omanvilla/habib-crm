-- Rollback SQL173 «مهامي اليوم». Drops the functions; the table is kept (it holds Maram's results) unless Ahmed approves dropping it:
--   DROP TABLE public.crm_day_tasks;
DROP FUNCTION IF EXISTS public.crm_day_task_undo(uuid);
DROP FUNCTION IF EXISTS public.crm_day_task_done(uuid, text, text);
DROP FUNCTION IF EXISTS public.crm_day_tasks(date);
