-- Rollback SQL185. FIRST redeploy price-study pinned to 773c9390240995b0f9919a2030c390b3a0faec98 (the SQL185 code asks
-- crm_price_study_internal_reason before every send and skips the send when it is missing).
-- Rollback SQL185: puts back the functions as they were on 30 Nov 2026 (SQL150/SQL110/SQL173 bodies) and removes the guard.
-- The new columns stay (dropping them would delete what Ahmed and Maram recorded: who is a broker, the sign, the estimates);
-- drop them by hand only with Ahmed's OK.
SET LOCAL lock_timeout = '10s';
-- the screen first (it reads price_study_internal_reason)
CREATE OR REPLACE FUNCTION public.crm_price_studies_pending()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_company uuid := public.my_company(); res jsonb; v_mode text;
begin
  if public.my_role() is null or public.my_role() not in ('owner', 'manager', 'agent') then raise exception 'owner_only' using errcode = '42501'; end if;
  select r.price_study_send_mode into v_mode from public.whatsapp_automation_runtime r where r.company_id = v_company;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.waiting desc, x.submitted_at desc), '[]'::jsonb) into res from (
    select s.id, s.task_id, s.version, s.status, s.route_key, s.conversation_id, s.client_id,
           (s.status = 'awaiting_approval') as waiting,
           coalesce(nullif(cl.name, ''), c.customer_name, 'مالك') as owner_name, c.customer_phone as phone,
           t.title as task_title,
           crm_repair_private.price_study_kind(l.kind, l.built_size) as property_kind, l.kind as kind_raw, l.area, l.wilayat,
           coalesce(s.owner_price, l.price) as owner_price, l.land_size, l.built_size, l.plot_no,
           s.market_value, s.asking_price, s.negotiation_margin, s.owner_net, s.commission, s.owner_message,
           s.owner_report_path, s.internal_report_path, s.submitted_at, s.decided_at, s.reject_note, s.template_sent_at, s.sent_at,
           s.send_error, s.owner_reaction, s.owner_reaction_note, c.last_inbound_at, s.office_outreach, l.doc_grade, l.doc_checklist, l.doc_grade_note,
           case when s.send_error like 'sent_by_phone%' then coalesce(nullif(pr.full_name, ''), case when s.send_error = 'sent_by_phone:echo' then 'من واتساب الفرع' end) end as sent_by_name
      from public.owner_price_studies s
      left join public.whatsapp_conversations c on c.id = s.conversation_id
      left join public.clients cl on cl.id = s.client_id
      left join public.tasks t on t.id = s.task_id
      left join public.owner_leads l on l.id = s.owner_lead_id
      left join public.profiles pr on pr.id = (case when s.send_error ~ '^sent_by_phone:[0-9a-f-]{36}$' then substr(s.send_error, 15)::uuid end)
     where s.company_id = v_company
       and (s.status in ('awaiting_approval', 'approved', 'sending', 'waiting_owner', 'send_failed')
            or (s.status in ('sent', 'kept_internal') and coalesce(s.sent_at, s.decided_at) > now() - interval '7 days')
            or (s.status = 'rejected' and s.decided_at > now() - interval '3 days'))
  ) x;
  return jsonb_build_object('items', res, 'send_mode', coalesce(v_mode, 'test'));
end $function$;

DROP TRIGGER IF EXISTS crm_price_study_internal_guard ON public.owner_price_studies;
DROP FUNCTION IF EXISTS crm_repair_private.price_study_internal_guard();
DROP TRIGGER IF EXISTS crm_owner_lead_party_guard ON public.owner_leads;
DROP FUNCTION IF EXISTS crm_repair_private.owner_lead_party_guard();
DO $$ DECLARE d text := pg_get_functiondef('public.crm_calls_today()'::regprocedure); BEGIN
  IF position('''daily_target'', null, ''target_rule'', ''day_list'',' in d) > 0 THEN
    EXECUTE replace(d, '''daily_target'', null, ''target_rule'', ''day_list'',', '''daily_target'', 10,');
  END IF;
END $$;
DROP TRIGGER IF EXISTS crm_day_task_mark_broker ON public.crm_day_tasks;
DROP FUNCTION IF EXISTS crm_repair_private.day_task_mark_broker();
DROP FUNCTION IF EXISTS public.crm_price_study_internal_reason(uuid);
DROP FUNCTION IF EXISTS crm_repair_private.price_study_internal_reason(boolean, uuid, uuid);
DROP FUNCTION IF EXISTS crm_repair_private.reserved_followups(uuid);

CREATE OR REPLACE FUNCTION crm_repair_private.price_study_office_outreach(p_conversation_id uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  select coalesce((select c.handoff_reason ilike 'اتصال المكتب%' or c.owner_alert_done_reason ilike 'اتصال المكتب%'
                     from public.whatsapp_conversations c where c.id = p_conversation_id), false)
$function$;

CREATE OR REPLACE FUNCTION crm_repair_private.call_day_target(p_company uuid, p_user uuid, p_day date)
 RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT CASE WHEN extract(isodow FROM p_day) IN (5, 6) THEN 0
              WHEN EXISTS (SELECT 1 FROM public.crm_call_day_notes n WHERE n.company_id = p_company AND n.day = p_day
                             AND n.kind IN ('holiday', 'leave') AND (n.user_id IS NULL OR n.user_id = p_user)) THEN 0
              ELSE 10 END;
$function$;
CREATE OR REPLACE FUNCTION public.crm_price_study_sent_by_phone(p_study_id uuid)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE u uuid := auth.uid(); c uuid := public.my_company(); st text;
BEGIN
  IF u IS NULL OR c IS NULL OR coalesce(public.my_role(), '') NOT IN ('owner', 'manager', 'agent') THEN
    RAISE EXCEPTION 'owner_only' USING ERRCODE = '42501';
  END IF;
  SELECT s.status INTO st FROM public.owner_price_studies s WHERE s.id = p_study_id AND s.company_id = c;
  IF st IS NULL THEN RAISE EXCEPTION 'study_not_found' USING ERRCODE = '22023'; END IF;
  IF st NOT IN ('awaiting_approval', 'waiting_owner', 'approved', 'send_failed') THEN RAISE EXCEPTION 'study_not_waiting' USING ERRCODE = '22023'; END IF;
  PERFORM crm_repair_private.price_study_call(jsonb_build_object('action', 'sent_by_phone', 'study_id', p_study_id, 'by', u));
  RETURN jsonb_build_object('ok', true, 'study_id', p_study_id);
END $function$;
-- crm_calls_log and crm_day_tasks only gained fields (target_rule, est_minutes); the screens read them as optional, so they can stay after a rollback.
