-- SQL173 (29 Nov 2026, Ahmed: «مهام مرام أريدها من تفتح السي ار ام تشوف مهامها إيش اليوم … تتواصل مع من … إيش اللي تقول له …
--   واريد تبين حتى عندي انا … ايش اللي جالسة تنجز هي من المهام وايش اللي خلصته»). «مهامي اليوم».
--   One row = one person to contact today, written so a 10-year-old could do it: who (name + number), the exact topic, what happened
--   last, the goal, the words to say, «if he says … you say …», an optional WhatsApp text, and result buttons.
--   Filled each morning by the cloud task «مهام مرام اليوم» (8–15 rows, the deal closest to closing first), by hand when needed.
--   Read and written only through the functions below (no table grant to authenticated):
--     crm_day_tasks(p_date)                → agent: her own rows; owner/manager: everyone's rows + owner_note + progress per person.
--     crm_day_task_done(id, result, note)  → the assignee (or owner/manager) closes it with a result button. A call counts as a call
--                                             (activities channel call, so «أدائي» and the calls page count it). A «hot» result
--                                             (wants to meet Ahmed, ready to pay, wants to negotiate …) goes to Ahmed on WhatsApp at once.
--     crm_day_task_undo(id)                → back to «باقي» (a wrong tap).
--   owner_note never leaves the database for staff (the owner's floor price, budgets he judged, etc.). No net/commission column exists.
-- Rollback: 173-day-tasks.rollback.sql
SET LOCAL lock_timeout = '10s';

CREATE TABLE IF NOT EXISTS public.crm_day_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id),
  task_date date NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Muscat')::date),
  assignee uuid NOT NULL REFERENCES public.profiles(id),
  sort int NOT NULL DEFAULT 100,
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('close', 'hot', 'normal')),
  kind text NOT NULL DEFAULT 'call' CHECK (kind IN ('call', 'whatsapp', 'owner', 'booking', 'visit', 'other')),
  time_hint text,                 -- «أول شي الصبح»، «قبل 10»، «الساعة 3:30»
  person_name text NOT NULL,
  phone text,
  title text NOT NULL,            -- one line on the list: «زار الفيلا وعجبته ويسأل عن آخر سعر»
  topic text,                     -- موضوعه بالضبط
  last_happened text,             -- آخر شي صار معه
  goal text,                      -- هدفك من الاتصال
  say_text text,                  -- قولي له بالحرف
  if_then jsonb NOT NULL DEFAULT '[]'::jsonb,   -- [{"if":"لو قال …","then":"قولي …"}]
  wa_text text,                   -- رسالة واتساب جاهزة (اختياري)
  results jsonb NOT NULL DEFAULT '[]'::jsonb,   -- [{"key":"meet","label":"حدد موعد مع أحمد","hot":true}]
  property_label text,
  client_id uuid REFERENCES public.clients(id) ON DELETE SET NULL,
  conversation_id uuid REFERENCES public.whatsapp_conversations(id) ON DELETE SET NULL,
  owner_note text,                -- للمالك بس
  status text NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'done')),
  result_key text,
  result_label text,
  result_note text,
  done_at timestamptz,
  done_by uuid REFERENCES public.profiles(id),
  source text NOT NULL DEFAULT 'claude_morning',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_day_tasks_day ON public.crm_day_tasks (company_id, task_date, assignee, sort);
ALTER TABLE public.crm_day_tasks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.crm_day_tasks FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.crm_day_tasks(p_date date DEFAULT NULL)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE c uuid := public.my_company(); u uuid := auth.uid(); r text := coalesce(public.my_role(), '');
  d date := coalesce(p_date, (now() AT TIME ZONE 'Asia/Muscat')::date); boss boolean;
BEGIN
  IF u IS NULL OR c IS NULL OR r NOT IN ('owner', 'manager', 'agent')
     OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = u AND company_id = c AND is_active) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  boss := r IN ('owner', 'manager');
  RETURN jsonb_build_object(
    'date', d, 'today', (now() AT TIME ZONE 'Asia/Muscat')::date, 'role', r, 'me', u,
    'items', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id', t.id, 'assignee', t.assignee, 'assignee_name', p.full_name, 'sort', t.sort, 'priority', t.priority, 'kind', t.kind,
        'time_hint', t.time_hint, 'person_name', t.person_name, 'phone', t.phone, 'title', t.title, 'topic', t.topic,
        'last_happened', t.last_happened, 'goal', t.goal, 'say_text', t.say_text, 'if_then', t.if_then, 'wa_text', t.wa_text,
        'results', t.results, 'property_label', t.property_label, 'client_id', t.client_id, 'conversation_id', t.conversation_id,
        'status', t.status, 'result_key', t.result_key, 'result_label', t.result_label, 'result_note', t.result_note,
        'done_at', t.done_at, 'done_by_name', db.full_name)
        || CASE WHEN r = 'owner' THEN jsonb_build_object('owner_note', t.owner_note) ELSE '{}'::jsonb END  -- owner only (managers are staff too)
        ORDER BY (t.assignee <> u), p.full_name, t.sort, t.created_at)
      FROM public.crm_day_tasks t JOIN public.profiles p ON p.id = t.assignee LEFT JOIN public.profiles db ON db.id = t.done_by
      WHERE t.company_id = c AND t.task_date = d AND (boss OR t.assignee = u)), '[]'::jsonb),
    'people', coalesce((SELECT jsonb_agg(jsonb_build_object('id', x.assignee, 'name', x.full_name, 'total', x.total, 'done', x.done,
        'hot', x.hot, 'last_done_at', x.last_done_at) ORDER BY (x.assignee <> u), x.full_name)
      FROM (SELECT t.assignee, p.full_name, count(*) AS total, count(*) FILTER (WHERE t.status = 'done') AS done,
                   count(*) FILTER (WHERE t.status = 'done' AND EXISTS (SELECT 1 FROM jsonb_array_elements(t.results) e
                                     WHERE e->>'key' = t.result_key AND (e->>'hot')::boolean)) AS hot,
                   max(t.done_at) AS last_done_at
              FROM public.crm_day_tasks t JOIN public.profiles p ON p.id = t.assignee
             WHERE t.company_id = c AND t.task_date = d AND (boss OR t.assignee = u)
             GROUP BY t.assignee, p.full_name) x), '[]'::jsonb));
END $function$;
REVOKE ALL ON FUNCTION public.crm_day_tasks(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_day_tasks(date) TO authenticated;

CREATE OR REPLACE FUNCTION public.crm_day_task_done(p_id uuid, p_result text, p_note text DEFAULT NULL)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE c uuid := public.my_company(); u uuid := auth.uid(); r text := coalesce(public.my_role(), '');
  t public.crm_day_tasks%rowtype; res jsonb; hot boolean := false; lbl text; d text; who text; txt text; route text; first_time boolean;
BEGIN
  IF u IS NULL OR c IS NULL OR r NOT IN ('owner', 'manager', 'agent') THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  SELECT * INTO t FROM public.crm_day_tasks WHERE id = p_id AND company_id = c FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'day_task_not_found' USING ERRCODE = 'P0002'; END IF;
  IF t.assignee <> u AND r NOT IN ('owner', 'manager') THEN RAISE EXCEPTION 'not_your_task' USING ERRCODE = '42501'; END IF;
  SELECT e INTO res FROM jsonb_array_elements(t.results) e WHERE e->>'key' = p_result LIMIT 1;
  IF res IS NULL AND p_result <> 'done' THEN RAISE EXCEPTION 'result_required' USING ERRCODE = '22023'; END IF;
  lbl := coalesce(res->>'label', 'خلصت');
  hot := coalesce((res->>'hot')::boolean, false);
  first_time := t.status <> 'done' OR t.result_key IS DISTINCT FROM p_result;
  UPDATE public.crm_day_tasks SET status = 'done', result_key = p_result, result_label = lbl,
         result_note = nullif(left(btrim(coalesce(p_note, '')), 1000), ''), done_at = clock_timestamp(), done_by = u
   WHERE id = t.id;
  -- a call counts as a call (calls page, «أدائي»), once per task
  d := regexp_replace(coalesce(t.phone, ''), '\D', '', 'g');
  IF length(d) = 8 THEN d := '968' || d; END IF;
  IF t.kind IN ('call', 'owner', 'booking', 'visit') AND length(d) >= 8
     AND NOT EXISTS (SELECT 1 FROM public.activities a WHERE a.company_id = c AND a.after_data->>'day_task_id' = t.id::text) THEN
    txt := 'مهمة اليوم · ' || t.person_name || ' ' || d || ' · ' || lbl || coalesce(' · ' || nullif(btrim(p_note), ''), '');
    INSERT INTO public.activities (company_id, user_id, client_id, type, activity_type, description, activity_text, channel, direction,
                                   actor_type, outcome, occurred_at, recorded_at, after_data)
    VALUES (c, u, t.client_id, 'call', 'call', left(txt, 1000), left(txt, 1000), 'call', 'outbound', 'human', lbl, clock_timestamp(), clock_timestamp(),
            jsonb_build_object('call_kind', CASE t.kind WHEN 'owner' THEN 'owner' WHEN 'visit' THEN 'after_visit' ELSE 'client' END,
                               'call_result', p_result, 'call_phone', d, 'call_name', t.person_name, 'source', 'crm_day_task', 'day_task_id', t.id));
    IF t.client_id IS NOT NULL THEN UPDATE public.clients SET last_contact_at = clock_timestamp() WHERE id = t.client_id AND company_id = c; END IF;
  END IF;
  -- a hot result reaches Ahmed on WhatsApp right away (the same channel as the reply watch), and as a CRM notification
  IF hot AND first_time AND t.assignee <> (SELECT id FROM public.profiles WHERE company_id = c AND role = 'owner' AND is_active ORDER BY created_at LIMIT 1) THEN
    SELECT full_name INTO who FROM public.profiles WHERE id = u;
    txt := '🔥 ' || coalesce(who, 'الموظفة') || ': ' || lbl || E'\nالاسم: ' || t.person_name || E'\nالرقم: ' || coalesce(t.phone, '')
        || coalesce(E'\nالعقار: ' || t.property_label, '') || coalesce(E'\nملاحظتها: ' || nullif(btrim(p_note), ''), '');
    INSERT INTO public.notifications (user_id, title, body, type, link, client_id)
    SELECT p.id, '🔥 ' || lbl || ': ' || t.person_name, txt, 'day_task', 'mytasks', t.client_id
      FROM public.profiles p WHERE p.company_id = c AND p.role = 'owner' AND p.is_active;
    route := coalesce((SELECT w.route_key FROM public.whatsapp_conversations w WHERE w.id = t.conversation_id), 'barka');
    IF route NOT IN ('barka', 'muscat') THEN route := 'barka'; END IF;
    PERFORM net.http_post(url := 'https://dmsckqjkcnsfmnzfjczz.supabase.co/functions/v1/whatsapp-owner-hot-alert',
      headers := jsonb_build_object('content-type', 'application/json', 'x-crm-agent', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'crm_reply_agent')),
      body := jsonb_build_object('action', 'notify_owner', 'company_id', c, 'route_key', route, 'text', txt, 'event_key', 'day_task:' || t.id || ':' || p_result),
      timeout_milliseconds := 30000);
  END IF;
  RETURN jsonb_build_object('ok', true, 'id', t.id, 'result', p_result, 'label', lbl, 'hot', hot);
END $function$;
REVOKE ALL ON FUNCTION public.crm_day_task_done(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_day_task_done(uuid, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.crm_day_task_undo(p_id uuid)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE c uuid := public.my_company(); u uuid := auth.uid(); r text := coalesce(public.my_role(), ''); t public.crm_day_tasks%rowtype;
BEGIN
  IF u IS NULL OR c IS NULL OR r NOT IN ('owner', 'manager', 'agent') THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  SELECT * INTO t FROM public.crm_day_tasks WHERE id = p_id AND company_id = c FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'day_task_not_found' USING ERRCODE = 'P0002'; END IF;
  IF t.assignee <> u AND r NOT IN ('owner', 'manager') THEN RAISE EXCEPTION 'not_your_task' USING ERRCODE = '42501'; END IF;
  UPDATE public.crm_day_tasks SET status = 'todo', result_key = NULL, result_label = NULL, done_at = NULL, done_by = NULL WHERE id = t.id;
  RETURN jsonb_build_object('ok', true, 'id', t.id);
END $function$;
REVOKE ALL ON FUNCTION public.crm_day_task_undo(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_day_task_undo(uuid) TO authenticated;
