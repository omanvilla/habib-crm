-- SQL174 (29 Nov 2026, Ahmed: «هي لما كل مهمة الساعة كم سكرتها بالضبط … اشتغلت عليه كم خذت وقت تقريبا ومتى سكرتها»).
--   crm_day_tasks gets started_at: set once, the first time the assignee opens the task (crm_day_task_start). With done_at the owner
--   sees when she started, roughly how long it took and when she closed it. The owner opening her task does not start it.
--   crm_day_tasks(p_date) also returns started_at. Nothing else changes (same rows, same grants, owner_note still owner only).
-- Rollback: 174-day-tasks-times.rollback.sql
SET LOCAL lock_timeout = '10s';
ALTER TABLE public.crm_day_tasks ADD COLUMN IF NOT EXISTS started_at timestamptz;

CREATE OR REPLACE FUNCTION public.crm_day_task_start(p_id uuid)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE c uuid := public.my_company(); u uuid := auth.uid(); t public.crm_day_tasks%rowtype;
BEGIN
  IF u IS NULL OR c IS NULL OR coalesce(public.my_role(), '') NOT IN ('owner', 'manager', 'agent') THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  SELECT * INTO t FROM public.crm_day_tasks WHERE id = p_id AND company_id = c FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'day_task_not_found' USING ERRCODE = 'P0002'; END IF;
  -- only the person doing the task starts the clock; opening someone else's task (the owner checking) changes nothing
  IF t.assignee = u AND t.started_at IS NULL AND t.status = 'todo' THEN
    UPDATE public.crm_day_tasks SET started_at = clock_timestamp() WHERE id = t.id RETURNING * INTO t;
  END IF;
  RETURN jsonb_build_object('ok', true, 'id', t.id, 'started_at', t.started_at);
END $function$;
REVOKE ALL ON FUNCTION public.crm_day_task_start(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_day_task_start(uuid) TO authenticated;

DO $do$
DECLARE d text; n text;
BEGIN
  d := pg_get_functiondef('public.crm_day_tasks(date)'::regprocedure);
  IF position('''started_at'', t.started_at' IN d) > 0 THEN RETURN; END IF;
  n := replace(d, $a$'done_at', t.done_at, 'done_by_name', db.full_name)$a$, $b$'done_at', t.done_at, 'done_by_name', db.full_name, 'started_at', t.started_at)$b$);
  IF n = d THEN RAISE EXCEPTION 'SQL174: crm_day_tasks anchor not found'; END IF;
  EXECUTE n;
END $do$;
