-- Rollback of SQL190. Removes the repeat guard and the functions. The tables (orders ledger, golden cases and results, skipped
-- tasks) hold records and are NOT dropped here: dropping data needs Ahmed's explicit OK.
DROP TRIGGER IF EXISTS crm_day_task_no_repeat ON public.crm_day_tasks;
DROP FUNCTION IF EXISTS crm_repair_private.day_task_no_repeat();
DROP FUNCTION IF EXISTS crm_repair_private.consistency_check();
DROP FUNCTION IF EXISTS crm_repair_private.agent_golden_collect(text);
DROP FUNCTION IF EXISTS crm_repair_private.agent_golden_start(text, int);
DROP FUNCTION IF EXISTS crm_repair_private.order_verify(bigint, text);
DROP FUNCTION IF EXISTS crm_repair_private.order_place_done(bigint, text, text);
DROP FUNCTION IF EXISTS crm_repair_private.order_open(text, text, text);
DROP FUNCTION IF EXISTS crm_repair_private.order_places(text);
