-- SQL185 (30 Nov 2026, Ahmed's decisions on the rulebook conflicts, docs/كتاب-التعليمات.md 5.1ب, 4.2, 4.2ب, 6.3ب-د, 6.6, 6.10)
--   1. An owner WE went to (Maram called him, open market, Oman Real, market scan, Ahmed brought him) gets nothing sent from his
--      price study, not even «السعر أعلى من السوق» (5.1ب). A broker's property is studied like any other, and the study stays
--      inside the office too (4.2ب). The hold now lives in the database, so no button and no new code can get round it:
--        * crm_repair_private.price_study_office_outreach(conv) also reads the chat itself: our own first message
--          (Maram's «معاك مرام تواصلت…», or any human message before the owner wrote), or an owner/advertiser call logged before
--          the owner's first message. 99599705, 96660015 and 92586868 were missed by the old rule (handoff reason only).
--        * crm_repair_private.price_study_internal_reason(study) = 'broker' | 'office' | null.
--        * trigger crm_price_study_internal_guard: a study with a reason can never move to sent / waiting_owner, and can move to
--          «sending» only with the marker send_error = 'internal_check' that price-study sets when it keeps the study inside.
--        * crm_price_study_sent_by_phone refuses it («تم الإرسال» from the phone), crm_price_studies_pending returns
--          internal_reason so the screen hides the phone buttons and the owner message.
--   2. owner_leads gets «من هو» (party_kind: owner / broker / unknown), «كيف وصلنا» (reach_source) and broker_sign_down_at
--      (4.2: we work a broker's property only once he took his sign down, every broker, Helmi too). Maram's result «🏢 طلع وسيط»
--      on an owner call marks the offer broker; Ahmed sets it on the owners screen.
--   3. Calls target (6.10): no fixed «10 a day» from 1 Dec 2026. The day's target is the number of calls in that person's
--      «مهامي اليوم» list (kinds call / owner / booking: it follows the day's plan, 6.3ب). Days before 1 Dec keep 10 so old
--      weeks read the same. crm_calls_today no longer says daily_target 10.
--   4. crm_day_tasks.est_minutes (6.3ج): the estimated time of each task, shown on the list with the planned clock time from 8:00.
--   5. crm_repair_private.reserved_followups(company) (6.6): the reserved deals and whether Maram's follow-up is due today. Waiting
--      on the bank = ONE follow-up a week, none if the buyer wrote to us or we spoke to him in the last 7 days. The 7:12 list reads it.
-- Rollback: 185-rulebook-decisions.rollback.sql
SET LOCAL lock_timeout = '10s';

DO $$ BEGIN
  IF md5(pg_get_functiondef('public.crm_price_studies_pending()'::regprocedure)) <> 'b87bb6833c0910426bf6601d9ef822f3'
     OR md5(pg_get_functiondef('public.crm_price_study_sent_by_phone(uuid)'::regprocedure)) <> '5bb7680cfc93ba813aa70e8dca3f862b'
     OR md5(pg_get_functiondef('crm_repair_private.call_day_target(uuid,uuid,date)'::regprocedure)) <> '7b5bdf99a4a9489165e6615f983bf5da'
     OR md5(pg_get_functiondef('public.crm_day_tasks(date)'::regprocedure)) <> '8d7386f886a219eaaf40da1ddc089987'
     OR md5(pg_get_functiondef('public.crm_calls_log(integer)'::regprocedure)) <> '373f916e50e85ccf2eeb683005a1ff61'
     OR md5(pg_get_functiondef('crm_repair_private.price_study_office_outreach(uuid)'::regprocedure)) <> 'e9293a5df5456ba0aa8bf59f3baef289' THEN
    RAISE EXCEPTION 'SQL185 refused: a function changed since 30 Nov 2026 15:30Z, read it again first';
  END IF;
END $$;

-- ---------- 2. owner_leads: who he is, how we reached him, the broker's sign ----------
ALTER TABLE public.owner_leads ADD COLUMN IF NOT EXISTS party_kind text NOT NULL DEFAULT 'unknown';
ALTER TABLE public.owner_leads ADD COLUMN IF NOT EXISTS party_note text;
ALTER TABLE public.owner_leads ADD COLUMN IF NOT EXISTS reach_source text NOT NULL DEFAULT 'unknown';
ALTER TABLE public.owner_leads ADD COLUMN IF NOT EXISTS broker_sign_down_at timestamptz;
ALTER TABLE public.owner_leads DROP CONSTRAINT IF EXISTS owner_leads_party_kind_check;
ALTER TABLE public.owner_leads ADD CONSTRAINT owner_leads_party_kind_check CHECK (party_kind IN ('owner', 'broker', 'unknown'));
ALTER TABLE public.owner_leads DROP CONSTRAINT IF EXISTS owner_leads_reach_source_check;
ALTER TABLE public.owner_leads ADD CONSTRAINT owner_leads_reach_source_check
  CHECK (reach_source IN ('came_himself', 'office_call', 'market_scan', 'omanreal', 'open_market', 'ahmed', 'unknown'));
ALTER TABLE public.owner_leads DROP CONSTRAINT IF EXISTS owner_leads_party_note_len;
ALTER TABLE public.owner_leads ADD CONSTRAINT owner_leads_party_note_len CHECK (party_note IS NULL OR length(party_note) <= 300);

-- ---------- 1. «we went to him»: read from the chat itself, not only from the handoff reason ----------
CREATE OR REPLACE FUNCTION crm_repair_private.price_study_office_outreach(p_conversation_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce((
    select c.handoff_reason ilike 'اتصال المكتب%' or c.owner_alert_done_reason ilike 'اتصال المكتب%'
        -- Maram's opening line, wherever it sits in the chat
        or exists (select 1 from public.whatsapp_messages m where m.conversation_id = c.id and m.direction = 'outbound'
                    and m.body ilike '%معاك مرام تواصلت%')
        -- the chat starts with a message typed by someone in the office (we wrote first)
        or coalesce((select m.direction = 'outbound' and m.actor_type = 'human' from public.whatsapp_messages m
                      where m.conversation_id = c.id order by m.message_timestamp, m.id limit 1), false)
        -- an owner / advertiser call logged by the office BEFORE the owner's first message (strictly: a call-back after he
        -- wrote to us does not count, review 30 Nov: 93357070 wrote first and was called back 3 hours later)
        or exists (select 1 from public.activities a
                    where a.company_id = c.company_id and a.channel = 'call' and a.actor_type = 'human'
                      and a.after_data ->> 'call_kind' in ('owner', 'advertiser')
                      and length(regexp_replace(coalesce(c.customer_phone, c.customer_wa_id, ''), '\D', '', 'g')) >= 8
                      and right(regexp_replace(coalesce(a.after_data ->> 'call_phone', ''), '\D', '', 'g'), 8)
                          = right(regexp_replace(coalesce(c.customer_phone, c.customer_wa_id, ''), '\D', '', 'g'), 8)
                      and a.occurred_at < (select min(m.message_timestamp) from public.whatsapp_messages m
                                            where m.conversation_id = c.id and m.direction = 'inbound'))
      from public.whatsapp_conversations c where c.id = p_conversation_id), false)
$function$;
REVOKE ALL ON FUNCTION crm_repair_private.price_study_office_outreach(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION crm_repair_private.price_study_internal_reason(p_office boolean, p_conversation_id uuid, p_lead_id uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case
    when exists (select 1 from public.owner_leads l where l.id = p_lead_id and l.party_kind = 'broker') then 'broker'
    when coalesce(p_office, false)
      or exists (select 1 from public.owner_leads l where l.id = p_lead_id
                  and l.reach_source in ('office_call', 'market_scan', 'omanreal', 'open_market', 'ahmed'))
      or (p_conversation_id is not null and crm_repair_private.price_study_office_outreach(p_conversation_id)) then 'office'
  end
$function$;
REVOKE ALL ON FUNCTION crm_repair_private.price_study_internal_reason(boolean, uuid, uuid) FROM PUBLIC, anon, authenticated;

-- price-study (service role) asks before it claims a study for sending
CREATE OR REPLACE FUNCTION public.crm_price_study_internal_reason(p_study_id uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select crm_repair_private.price_study_internal_reason(s.office_outreach, s.conversation_id, s.owner_lead_id)
    from public.owner_price_studies s where s.id = p_study_id
$function$;
REVOKE ALL ON FUNCTION public.crm_price_study_internal_reason(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crm_price_study_internal_reason(uuid) TO service_role;

-- the hold itself
CREATE OR REPLACE FUNCTION crm_repair_private.price_study_internal_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare why text;
begin
  -- the marker belongs to the claim only: any other status carrying it is refused
  if new.send_error is not distinct from 'internal_check' and new.status <> 'sending' then
    raise exception 'price_study_internal_marker_misused' using errcode = 'P0001';
  end if;
  if new.status is not distinct from old.status or new.status not in ('sending', 'sent', 'waiting_owner') then return new; end if;
  why := crm_repair_private.price_study_internal_reason(new.office_outreach, new.conversation_id, new.owner_lead_id);
  if why is null then return new; end if;
  if why = 'office' and not new.office_outreach then new.office_outreach := true; end if;
  if new.status = 'sending' and new.send_error is not distinct from 'internal_check' then return new; end if;
  raise exception 'price_study_internal_only:%', why using errcode = 'P0001',
    hint = 'SQL185: studies of owners we went to, and of brokers, stay inside the office (rulebook 5.1, 5.1ب, 4.2ب)';
end $function$;
REVOKE ALL ON FUNCTION crm_repair_private.price_study_internal_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS crm_price_study_internal_guard ON public.owner_price_studies;
CREATE TRIGGER crm_price_study_internal_guard BEFORE UPDATE OF status ON public.owner_price_studies
  FOR EACH ROW EXECUTE FUNCTION crm_repair_private.price_study_internal_guard();

-- the studies not sent yet get the corrected flag
UPDATE public.owner_price_studies s SET office_outreach = true
 WHERE s.status in ('submitted', 'files_failed', 'awaiting_approval', 'rejected', 'approved', 'send_failed', 'waiting_owner')
   AND NOT s.office_outreach AND crm_repair_private.price_study_office_outreach(s.conversation_id);

-- «تم الإرسال» from the phone: refused for these studies
CREATE OR REPLACE FUNCTION public.crm_price_study_sent_by_phone(p_study_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE u uuid := auth.uid(); c uuid := public.my_company(); st text; why text;
BEGIN
  IF u IS NULL OR c IS NULL OR coalesce(public.my_role(), '') NOT IN ('owner', 'manager', 'agent') THEN
    RAISE EXCEPTION 'owner_only' USING ERRCODE = '42501';
  END IF;
  SELECT s.status, crm_repair_private.price_study_internal_reason(s.office_outreach, s.conversation_id, s.owner_lead_id)
    INTO st, why FROM public.owner_price_studies s WHERE s.id = p_study_id AND s.company_id = c;
  IF st IS NULL THEN RAISE EXCEPTION 'study_not_found' USING ERRCODE = '22023'; END IF;
  IF why IS NOT NULL THEN RAISE EXCEPTION 'internal_only_study' USING ERRCODE = '22023'; END IF;
  IF st NOT IN ('awaiting_approval', 'waiting_owner', 'approved', 'send_failed') THEN RAISE EXCEPTION 'study_not_waiting' USING ERRCODE = '22023'; END IF;
  PERFORM crm_repair_private.price_study_call(jsonb_build_object('action', 'sent_by_phone', 'study_id', p_study_id, 'by', u));
  RETURN jsonb_build_object('ok', true, 'study_id', p_study_id);
END $function$;

-- the screen: internal_reason + who he is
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
           case when s.status in ('submitted', 'files_failed', 'awaiting_approval', 'rejected', 'approved', 'send_failed', 'waiting_owner')
                then crm_repair_private.price_study_internal_reason(s.office_outreach, s.conversation_id, s.owner_lead_id) end as internal_reason,
           coalesce(l.party_kind, 'unknown') as party_kind, l.broker_sign_down_at,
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

-- only the owner (Ahmed) or the system may loosen «من هو» / «كيف وصلنا» or tick the broker's sign (review 30 Nov: the staff
-- update policy covers every column)
CREATE OR REPLACE FUNCTION crm_repair_private.owner_lead_party_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if auth.uid() is null or coalesce(public.my_role(), '') = 'owner' then return new; end if;   -- service role / Ahmed
  if (old.party_kind = 'broker' and new.party_kind <> 'broker')
     or (old.reach_source in ('office_call', 'market_scan', 'omanreal', 'open_market', 'ahmed') and new.reach_source is distinct from old.reach_source)
     or new.broker_sign_down_at is distinct from old.broker_sign_down_at then
    raise exception 'owner_only_party_fields' using errcode = '42501';
  end if;
  return new;
end $function$;
REVOKE ALL ON FUNCTION crm_repair_private.owner_lead_party_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS crm_owner_lead_party_guard ON public.owner_leads;
CREATE TRIGGER crm_owner_lead_party_guard BEFORE UPDATE OF party_kind, reach_source, broker_sign_down_at ON public.owner_leads
  FOR EACH ROW EXECUTE FUNCTION crm_repair_private.owner_lead_party_guard();

-- «كيف وصلنا» for the offers already in: an office call / our first message = office_call, else the owner wrote first
UPDATE public.owner_leads l
   SET reach_source = CASE WHEN crm_repair_private.price_study_office_outreach(l.conversation_id) THEN 'office_call' ELSE 'came_himself' END
 WHERE l.reach_source = 'unknown' AND l.conversation_id IS NOT NULL;

-- Maram's owner call says «🏢 طلع وسيط»: the offer on that number is a broker's (never the other way round by itself)
CREATE OR REPLACE FUNCTION crm_repair_private.day_task_mark_broker()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare p8 text := right(regexp_replace(coalesce(new.phone, ''), '\D', '', 'g'), 8);
begin
  if new.kind = 'owner' and new.result_key = 'broker' and new.status = 'done' and old.result_key is distinct from 'broker' and length(p8) = 8 then
    update public.owner_leads l
       set party_kind = 'broker', party_note = left(coalesce(nullif(new.result_note, ''), 'مرام: طلع وسيط'), 300), updated_at = now()
     where l.company_id = new.company_id and l.party_kind <> 'broker' and l.status in ('open', 'studied')
       and (l.client_id = new.client_id
            or exists (select 1 from public.whatsapp_conversations c where c.id = l.conversation_id
                        and right(regexp_replace(coalesce(c.customer_phone, c.customer_wa_id, ''), '\D', '', 'g'), 8) = p8)
            or exists (select 1 from public.clients k where k.id = l.client_id
                        and right(regexp_replace(coalesce(k.phone, ''), '\D', '', 'g'), 8) = p8));
  end if;
  return new;
end $function$;
REVOKE ALL ON FUNCTION crm_repair_private.day_task_mark_broker() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS crm_day_task_mark_broker ON public.crm_day_tasks;
CREATE TRIGGER crm_day_task_mark_broker AFTER UPDATE OF result_key, status ON public.crm_day_tasks
  FOR EACH ROW EXECUTE FUNCTION crm_repair_private.day_task_mark_broker();

-- ---------- 3. calls target: the day's plan, not a fixed 10 ----------
CREATE OR REPLACE FUNCTION crm_repair_private.call_day_target(p_company uuid, p_user uuid, p_day date)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT CASE WHEN extract(isodow FROM p_day) = 5 THEN 0
              WHEN p_day < date '2026-12-01' AND extract(isodow FROM p_day) = 6 THEN 0
              WHEN EXISTS (SELECT 1 FROM public.crm_call_day_notes n WHERE n.company_id = p_company AND n.day = p_day
                             AND n.kind IN ('holiday', 'leave') AND (n.user_id IS NULL OR n.user_id = p_user)) THEN 0
              WHEN p_day < date '2026-12-01' THEN 10
              -- 6.3ب (Ahmed 30 Nov 2026): the calls the day's list gave this person (buyers, reserved, owners), whatever they are
              ELSE (SELECT count(*)::int FROM public.crm_day_tasks t WHERE t.company_id = p_company AND t.assignee = p_user
                       AND t.task_date = p_day AND t.kind IN ('call', 'owner', 'booking') AND coalesce(t.result_key, '') <> 'moved_to_brain') END;
$function$;

CREATE OR REPLACE FUNCTION public.crm_calls_log(p_days integer DEFAULT 31)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE u uuid := auth.uid(); c uuid := public.my_company(); r text := coalesce(public.my_role(), '');
  d date := (now() AT TIME ZONE 'Asia/Muscat')::date; f date;
BEGIN
  IF u IS NULL OR c IS NULL OR r NOT IN ('owner', 'manager', 'agent') THEN RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501'; END IF;
  f := d - (least(greatest(coalesce(p_days, 31), 1), 92) - 1);
  RETURN jsonb_build_object('today', d, 'from', f, 'daily_target', null, 'target_rule', 'day_list', 'people', (
    SELECT coalesce(jsonb_agg(jsonb_build_object('user_id', p.user_id, 'name', p.name, 'days', (
      SELECT jsonb_agg(jsonb_build_object(
               'day', g::date,
               'target', crm_repair_private.call_day_target(c, p.user_id, g::date),
               'calls', (SELECT count(*) FROM public.activities a WHERE a.company_id = c AND a.user_id = p.user_id AND a.channel = 'call'
                           AND a.actor_type = 'human' AND (a.occurred_at AT TIME ZONE 'Asia/Muscat')::date = g::date),
               'note', (SELECT jsonb_build_object('kind', n.kind, 'note', n.note, 'all', n.user_id IS NULL)
                          FROM public.crm_call_day_notes n WHERE n.company_id = c AND n.day = g::date
                           AND (n.user_id = p.user_id OR n.user_id IS NULL) ORDER BY n.user_id NULLS LAST LIMIT 1),
               'list', (SELECT coalesce(jsonb_agg(jsonb_build_object('at', a.occurred_at, 'text', a.activity_text, 'result', a.after_data ->> 'call_result',
                                 'next', a.next_action, 'phone', coalesce(a.after_data ->> 'call_phone', k.phone), 'client_id', a.client_id)
                                 ORDER BY a.occurred_at), '[]'::jsonb)
                          FROM public.activities a LEFT JOIN public.clients k ON k.id = a.client_id
                         WHERE a.company_id = c AND a.user_id = p.user_id AND a.channel = 'call' AND a.actor_type = 'human'
                           AND (a.occurred_at AT TIME ZONE 'Asia/Muscat')::date = g::date))
             ORDER BY g DESC)
        FROM generate_series(f, d, interval '1 day') g)) ORDER BY p.name), '[]'::jsonb)
      FROM crm_repair_private.call_people(c, f) p
     WHERE r IN ('owner', 'manager') OR p.user_id = u));
END $function$;

DO $$ DECLARE d text := pg_get_functiondef('public.crm_calls_today()'::regprocedure); BEGIN
  IF md5(d) <> '0f2fc558c77df2cea3e9f07092250e47' OR position('''daily_target'', 10,' in d) = 0 THEN
    RAISE EXCEPTION 'SQL185 refused: crm_calls_today changed, read it again first';
  END IF;
  EXECUTE replace(d, '''daily_target'', 10,', '''daily_target'', null, ''target_rule'', ''day_list'',');
END $$;

-- ---------- 4. estimated minutes per task ----------
ALTER TABLE public.crm_day_tasks ADD COLUMN IF NOT EXISTS est_minutes integer;
ALTER TABLE public.crm_day_tasks DROP CONSTRAINT IF EXISTS crm_day_tasks_est_minutes_check;
ALTER TABLE public.crm_day_tasks ADD CONSTRAINT crm_day_tasks_est_minutes_check CHECK (est_minutes IS NULL OR est_minutes BETWEEN 1 AND 240);

CREATE OR REPLACE FUNCTION public.crm_day_tasks(p_date date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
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
        'done_at', t.done_at, 'done_by_name', db.full_name, 'started_at', t.started_at, 'meet_place', t.meet_place, 'meet_when', t.meet_when,
        'est_minutes', coalesce(t.est_minutes, CASE WHEN t.kind IN ('call', 'owner', 'booking') THEN 5 END))
        || CASE WHEN r = 'owner' THEN jsonb_build_object('owner_note', t.owner_note) ELSE '{}'::jsonb END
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

-- ---------- 5. reserved buyers: is a follow-up due today? ----------
CREATE OR REPLACE FUNCTION crm_repair_private.reserved_followups(p_company uuid)
 RETURNS TABLE (deal_id uuid, client_id uuid, client_name text, phone text, stage text, bank_wait boolean,
                every_days integer, last_contact_at timestamptz, last_contact_how text, due boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with d as (
    select d.id, d.client_id, d.stage, k.name, k.phone,
           -- 6.6 (Ahmed 30 Nov 2026): waiting on the bank = once a week
           (d.stage = 'awaiting_finance' or (d.stage = 'deposit' and coalesce(btrim(d.bank_financing), '') not in ('', 'cash', 'كاش', 'no', 'لا'))) as bank_wait,
           right(regexp_replace(coalesce(k.phone, ''), '\D', '', 'g'), 8) as p8
      from public.deals d join public.clients k on k.id = d.client_id
     where d.company_id = p_company and d.merged_into_deal_id is null and d.reservation_cancelled_at is null
       and (d.reservation_confirmed_at is not null or d.stage in ('deposit', 'awaiting_finance', 'finance_approved', 'awaiting_clearance', 'ownership_transfer'))
       and d.stage not in ('closed', 'commission_collected', 'lost')
  ), touch as (
    select d.id,
           (select max(m.message_timestamp) from public.whatsapp_messages m join public.whatsapp_conversations c on c.id = m.conversation_id
             where c.company_id = p_company and (c.client_id = d.client_id or (length(d.p8) = 8 and right(regexp_replace(coalesce(c.customer_phone, c.customer_wa_id, ''), '\D', '', 'g'), 8) = d.p8))
               and (m.direction = 'inbound' or m.actor_type = 'human')) as wa_at,
           -- Ahmed 30 Nov 2026: «اهم شيء ان رسلت له … خلاص هنا مهمتها انتهت»: for a buyer waiting on the bank Maram's weekly try
           -- counts even when he did not answer; for the others a «ما رد» comes back after 2 days
           (select max(t.done_at) from public.crm_day_tasks t
             where t.company_id = p_company and t.status = 'done' and coalesce(t.result_key, '') <> 'moved_to_brain'
               and (d.bank_wait or coalesce(t.result_key, '') <> 'no_answer')
               and (t.client_id = d.client_id or (length(d.p8) = 8 and right(regexp_replace(coalesce(t.phone, ''), '\D', '', 'g'), 8) = d.p8))) as task_at,
           (select max(a.occurred_at) from public.activities a
             where a.company_id = p_company and a.client_id = d.client_id and a.channel = 'call' and a.actor_type = 'human'
               and coalesce(a.after_data ->> 'call_result', '') <> 'no_answer') as call_at
      from d
  )
  select d.id, d.client_id, d.name, d.phone, d.stage, d.bank_wait, case when d.bank_wait then 7 else 2 end,
         greatest(t.wa_at, t.task_at, t.call_at),
         case greatest(t.wa_at, t.task_at, t.call_at) when t.wa_at then 'whatsapp' when t.task_at then 'day_task' when t.call_at then 'call' end,
         greatest(t.wa_at, t.task_at, t.call_at) is null
           or greatest(t.wa_at, t.task_at, t.call_at) < now() - make_interval(days => case when d.bank_wait then 7 else 2 end)
    from d join touch t on t.id = d.id
$function$;
REVOKE ALL ON FUNCTION crm_repair_private.reserved_followups(uuid) FROM PUBLIC, anon, authenticated;
