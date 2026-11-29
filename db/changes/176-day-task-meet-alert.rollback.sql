-- Rollback SQL176: back to the instant alert of SQL173 (Ahmed gets a WhatsApp at the tap again).
-- The new columns stay (they hold today's meeting details) unless Ahmed approves dropping them.
SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'crm_day_task_alerts';
DROP FUNCTION IF EXISTS crm_repair_private.day_task_alerts_tick();
DROP FUNCTION IF EXISTS crm_repair_private.day_task_alert_send(uuid, text, uuid, text, text, text);
DROP FUNCTION IF EXISTS public.crm_day_task_done(uuid, text, text, text, text);
-- (the 3-argument wrapper is replaced below by the original SQL173 body)

CREATE OR REPLACE FUNCTION public.crm_day_task_done(p_id uuid, p_result text, p_note text DEFAULT NULL::text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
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
