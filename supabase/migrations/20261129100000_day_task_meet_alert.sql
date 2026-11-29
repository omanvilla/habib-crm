-- SQL176 (29 Nov 2026, Ahmed): «ليش تجيني هذه الرسالة مرتين … العقل يروح يشوف إيش اللي صاير هناك وبعدها عاد تجيني الرسالة، ما على طول كذا».
-- What happened: Maram picked «🏢 بيجي المكتب» for Hamza at 9:38 with no time (the buyer had chosen the villa, not the office), undid it,
-- and picked it again at 10:27 with the time. Each pick sent Ahmed a WhatsApp at once (the event_key was only logged, never deduplicated),
-- and both said «المكتب».
-- Root fix:
--   1) A hot result (a meeting) now needs WHERE (office / at the property) and WHEN; the RPC refuses it without them.
--   2) No WhatsApp at the moment of the tap. The alert waits 3 minutes (an undo inside that window cancels it; a re-pick resets the timer).
--      Then ONE message goes with the place, the time, the buyer's latest WhatsApp line from the real conversation, and a ⚠️ when that
--      line names a different place than the one picked.
--   3) Same place/time is never sent twice. A real change sends one «✏️ تغيّر الموعد»; an undo (or a non-meeting result) after a send
--      sends one «❌ انلغى الموعد».
--   4) A send that failed at the WhatsApp side is retried (twice at most). One bad row cannot block the others.
-- Owner-only fields and grants are unchanged. Staff still never see owner_note.
SET LOCAL lock_timeout = '10s';

ALTER TABLE public.crm_day_tasks ADD COLUMN IF NOT EXISTS meet_place text;
ALTER TABLE public.crm_day_tasks ADD COLUMN IF NOT EXISTS meet_when text;
ALTER TABLE public.crm_day_tasks ADD COLUMN IF NOT EXISTS alert_due_at timestamptz;
ALTER TABLE public.crm_day_tasks ADD COLUMN IF NOT EXISTS alert_sent_at timestamptz;
ALTER TABLE public.crm_day_tasks ADD COLUMN IF NOT EXISTS alert_sent_sig text;
ALTER TABLE public.crm_day_tasks ADD COLUMN IF NOT EXISTS alert_tries integer NOT NULL DEFAULT 0;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'crm_day_tasks_meet_place_chk') THEN
    ALTER TABLE public.crm_day_tasks ADD CONSTRAINT crm_day_tasks_meet_place_chk CHECK (meet_place IS NULL OR meet_place IN ('office', 'property'));
  END IF;
END $c$;
CREATE INDEX IF NOT EXISTS crm_day_tasks_alert_due_idx ON public.crm_day_tasks (alert_due_at) WHERE alert_due_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS crm_day_tasks_alert_sent_idx ON public.crm_day_tasks (alert_sent_at) WHERE alert_sent_at IS NOT NULL;

-- today's hot rows already alerted the old way count as sent, so a correction reads «تغيّر الموعد», never a third «موعد جديد»
UPDATE public.crm_day_tasks t SET alert_sent_at = t.done_at, alert_sent_sig = 'legacy'
 WHERE t.status = 'done' AND t.alert_sent_at IS NULL
   AND EXISTS (SELECT 1 FROM jsonb_array_elements(t.results) e WHERE e->>'key' = t.result_key AND (e->>'hot')::boolean);

-- new 5-argument version (no defaults, so a 3-argument call still resolves uniquely to the old name below)
CREATE OR REPLACE FUNCTION public.crm_day_task_done(p_id uuid, p_result text, p_note text, p_place text, p_when text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE c uuid := public.my_company(); u uuid := auth.uid(); r text := coalesce(public.my_role(), '');
  t public.crm_day_tasks%rowtype; res jsonb; hot boolean := false; lbl text; d text; txt text;
  plc text := nullif(btrim(coalesce(p_place, '')), ''); whn text := nullif(left(btrim(coalesce(p_when, '')), 120), ''); sig text; alert boolean := false;
BEGIN
  IF u IS NULL OR c IS NULL OR r NOT IN ('owner', 'manager', 'agent') THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  SELECT * INTO t FROM public.crm_day_tasks WHERE id = p_id AND company_id = c FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'day_task_not_found' USING ERRCODE = 'P0002'; END IF;
  IF t.assignee <> u AND r NOT IN ('owner', 'manager') THEN RAISE EXCEPTION 'not_your_task' USING ERRCODE = '42501'; END IF;
  SELECT e INTO res FROM jsonb_array_elements(t.results) e WHERE e->>'key' = p_result LIMIT 1;
  IF res IS NULL AND p_result <> 'done' THEN RAISE EXCEPTION 'result_required' USING ERRCODE = '22023'; END IF;
  lbl := coalesce(res->>'label', 'خلصت');
  hot := coalesce((res->>'hot')::boolean, false);
  -- a meeting on a staff member's task alerts the owner; the owner's own rows never do
  alert := hot AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = t.assignee AND p.role = 'owner');
  IF alert THEN
    IF plc IS NULL OR plc NOT IN ('office', 'property') OR whn IS NULL OR length(whn) < 2 THEN
      RAISE EXCEPTION 'meet_details_required' USING ERRCODE = '22023';
    END IF;
    sig := plc || '|' || whn;
  ELSE
    plc := NULL; whn := NULL;
  END IF;
  UPDATE public.crm_day_tasks SET status = 'done', result_key = p_result, result_label = lbl,
         result_note = nullif(left(btrim(coalesce(p_note, '')), 1000), ''), done_at = clock_timestamp(), done_by = u,
         meet_place = plc, meet_when = whn, alert_tries = 0,
         -- 3-minute wait: an undo inside it cancels, a re-pick restarts it; after a send only a real change (or a cancel) goes out again
         alert_due_at = CASE WHEN alert AND t.alert_sent_sig IS NOT DISTINCT FROM sig THEN NULL
                             WHEN alert THEN clock_timestamp() + interval '3 minutes'
                             WHEN t.alert_sent_sig IS NOT NULL THEN clock_timestamp() + interval '3 minutes'
                             ELSE NULL END
   WHERE id = t.id;
  d := regexp_replace(coalesce(t.phone, ''), '\D', '', 'g');
  IF length(d) = 8 THEN d := '968' || d; END IF;
  IF t.kind IN ('call', 'owner', 'booking', 'visit') AND length(d) >= 8 THEN
    txt := 'مهمة اليوم · ' || t.person_name || ' ' || d || ' · ' || lbl
        || CASE WHEN alert THEN ' · ' || CASE plc WHEN 'office' THEN 'في المكتب' ELSE 'عند العقار' END || ' ' || whn ELSE '' END
        || coalesce(' · ' || nullif(btrim(p_note), ''), '');
    -- one activity per task; a later pick corrects it instead of leaving the first (maybe wrong) place on the calls page
    UPDATE public.activities a SET description = left(txt, 1000), activity_text = left(txt, 1000), outcome = lbl,
           after_data = a.after_data || jsonb_build_object('call_result', p_result)
     WHERE a.company_id = c AND a.after_data->>'day_task_id' = t.id::text;
    IF NOT FOUND THEN
      INSERT INTO public.activities (company_id, user_id, client_id, type, activity_type, description, activity_text, channel, direction,
                                     actor_type, outcome, occurred_at, recorded_at, after_data)
      VALUES (c, u, t.client_id, 'call', 'call', left(txt, 1000), left(txt, 1000), 'call', 'outbound', 'human', lbl, clock_timestamp(), clock_timestamp(),
              jsonb_build_object('call_kind', CASE t.kind WHEN 'owner' THEN 'owner' WHEN 'visit' THEN 'after_visit' ELSE 'client' END,
                                 'call_result', p_result, 'call_phone', d, 'call_name', t.person_name, 'source', 'crm_day_task', 'day_task_id', t.id));
    END IF;
    IF t.client_id IS NOT NULL THEN UPDATE public.clients SET last_contact_at = clock_timestamp() WHERE id = t.client_id AND company_id = c; END IF;
  END IF;
  RETURN jsonb_build_object('ok', true, 'id', t.id, 'result', p_result, 'label', lbl, 'hot', hot, 'alert_in_minutes', CASE WHEN alert THEN 3 END);
END $function$;
REVOKE ALL ON FUNCTION public.crm_day_task_done(uuid, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_day_task_done(uuid, text, text, text, text) TO authenticated;
-- the 3-argument version (pages cached from before) now goes through the same rules: a meeting without where/when is refused
CREATE OR REPLACE FUNCTION public.crm_day_task_done(p_id uuid, p_result text, p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path TO '' AS $function$
  SELECT public.crm_day_task_done(p_id, p_result, p_note, NULL::text, NULL::text);
$function$;
REVOKE ALL ON FUNCTION public.crm_day_task_done(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_day_task_done(uuid, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.crm_day_task_undo(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE c uuid := public.my_company(); u uuid := auth.uid(); r text := coalesce(public.my_role(), ''); t public.crm_day_tasks%rowtype;
BEGIN
  IF u IS NULL OR c IS NULL OR r NOT IN ('owner', 'manager', 'agent') THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  SELECT * INTO t FROM public.crm_day_tasks WHERE id = p_id AND company_id = c FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'day_task_not_found' USING ERRCODE = 'P0002'; END IF;
  IF t.assignee <> u AND r NOT IN ('owner', 'manager') THEN RAISE EXCEPTION 'not_your_task' USING ERRCODE = '42501'; END IF;
  -- a waiting alert is cancelled; if one already went, a «انلغى الموعد» follows in 3 minutes unless she re-picks the same meeting
  UPDATE public.crm_day_tasks SET status = 'todo', result_key = NULL, result_label = NULL, done_at = NULL, done_by = NULL,
         meet_place = NULL, meet_when = NULL,
         alert_due_at = CASE WHEN t.alert_sent_sig IS NOT NULL AND t.alert_sent_sig <> 'legacy' THEN clock_timestamp() + interval '3 minutes' END
   WHERE id = t.id;
  RETURN jsonb_build_object('ok', true, 'id', t.id);
END $function$;
REVOKE ALL ON FUNCTION public.crm_day_task_undo(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_day_task_undo(uuid) TO authenticated;

-- one owner WhatsApp + CRM notification (internal helper)
CREATE OR REPLACE FUNCTION crm_repair_private.day_task_alert_send(p_company uuid, p_route text, p_client uuid, p_title text, p_text text, p_event text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
BEGIN
  -- a WhatsApp retry must not add a second CRM notification with the same text (Codex P2 on #124)
  INSERT INTO public.notifications (user_id, title, body, type, link, client_id)
  SELECT p.id, p_title, p_text, 'day_task', 'mytasks', p_client FROM public.profiles p
   WHERE p.company_id = p_company AND p.role = 'owner' AND p.is_active
     AND NOT EXISTS (SELECT 1 FROM public.notifications n WHERE n.user_id = p.id AND n.type = 'day_task' AND n.title = p_title AND n.body = p_text
                       AND n.created_at > clock_timestamp() - interval '2 hours');
  PERFORM net.http_post(url := 'https://dmsckqjkcnsfmnzfjczz.supabase.co/functions/v1/whatsapp-owner-hot-alert',
    headers := jsonb_build_object('content-type', 'application/json', 'x-crm-agent', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'crm_reply_agent')),
    body := jsonb_build_object('action', 'notify_owner', 'company_id', p_company, 'route_key', CASE WHEN p_route IN ('barka', 'muscat') THEN p_route ELSE 'barka' END,
                               'text', p_text, 'event_key', p_event),
    timeout_milliseconds := 30000);
END $function$;
REVOKE ALL ON FUNCTION crm_repair_private.day_task_alert_send(uuid, text, uuid, text, text, text) FROM PUBLIC, anon, authenticated;

-- the sender: runs every 2 minutes, does nothing when no alert is due
CREATE OR REPLACE FUNCTION crm_repair_private.day_task_alerts_tick()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE t record; who text; txt text; lb text; lt timestamptz; route text; sig text; changed boolean; n integer := 0; convs uuid[]; warn text; hh text;
BEGIN
  -- a WhatsApp the edge function could not deliver (logged failed) is re-armed, twice at most; the CRM notification already exists
  UPDATE public.crm_day_tasks dt SET alert_due_at = clock_timestamp(), alert_tries = dt.alert_tries + 1,
         alert_sent_sig = NULL, alert_sent_at = NULL
   WHERE dt.alert_sent_at > clock_timestamp() - interval '30 minutes' AND dt.alert_due_at IS NULL AND dt.alert_tries < 2
     AND dt.alert_sent_sig IS NOT NULL AND dt.alert_sent_sig <> 'legacy'
     AND EXISTS (SELECT 1 FROM public.whatsapp_automation_events e
                  WHERE e.company_id = dt.company_id AND e.status = 'failed' AND e.created_at >= dt.alert_sent_at
                    AND e.action_type = 'owner_notify' AND e.payload->>'event_key' LIKE 'day_task:' || dt.id || ':%');

  FOR t IN SELECT * FROM public.crm_day_tasks WHERE alert_due_at IS NOT NULL AND alert_due_at <= clock_timestamp() ORDER BY alert_due_at LIMIT 20 FOR UPDATE SKIP LOCKED LOOP
    BEGIN
      SELECT full_name INTO who FROM public.profiles WHERE id = coalesce(t.done_by, t.assignee);
      convs := ARRAY(SELECT w.id FROM public.whatsapp_conversations w
                      WHERE w.company_id = t.company_id AND (w.id = t.conversation_id OR (t.client_id IS NOT NULL AND w.client_id = t.client_id)));
      route := coalesce((SELECT w.route_key FROM public.whatsapp_conversations w WHERE w.id = t.conversation_id), 'barka');

      IF t.status <> 'done' OR t.meet_place IS NULL OR t.meet_when IS NULL THEN
        -- nothing to say, unless a meeting already reached Ahmed: then tell him it is off
        IF t.alert_sent_sig IS NOT NULL AND t.alert_sent_sig <> 'legacy' THEN
          txt := '❌ انلغى الموعد (' || coalesce(who, 'الموظفة') || ')' || E'\n👤 ' || t.person_name || coalesce(' · ' || nullif(t.phone, ''), '')
              || coalesce(E'\n🏠 ' || t.property_label, '')
              || CASE WHEN t.status = 'done' THEN E'\nالنتيجة الحين: ' || coalesce(t.result_label, '') || coalesce(' · ' || nullif(btrim(t.result_note), ''), '')
                      ELSE E'\nرجّعت المهمة «باقي».' END;
          PERFORM crm_repair_private.day_task_alert_send(t.company_id, route, t.client_id, '❌ انلغى موعد ' || t.person_name, txt, 'day_task:' || t.id || ':cancel:' || t.alert_sent_sig);
          n := n + 1;
        END IF;
        UPDATE public.crm_day_tasks SET alert_due_at = NULL, alert_sent_sig = NULL WHERE id = t.id;
        CONTINUE;
      END IF;

      sig := t.meet_place || '|' || t.meet_when;
      IF t.alert_sent_sig IS NOT DISTINCT FROM sig THEN UPDATE public.crm_day_tasks SET alert_due_at = NULL WHERE id = t.id; CONTINUE; END IF;
      changed := t.alert_sent_sig IS NOT NULL;
      -- the buyer's latest WhatsApp line (the real conversation, not the button)
      lb := NULL; lt := NULL;
      IF cardinality(convs) > 0 THEN
        SELECT m.created_at, left(coalesce(nullif(btrim(m.transcript), ''), nullif(btrim(m.body), ''), ''), 220) INTO lt, lb
          FROM public.whatsapp_messages m
         WHERE m.conversation_id = ANY (convs) AND m.direction = 'inbound' AND m.message_timestamp > clock_timestamp() - interval '2 days'
         ORDER BY m.message_timestamp DESC LIMIT 1;
      END IF;
      warn := CASE
        WHEN coalesce(lb, '') = '' THEN ''
        WHEN t.meet_place = 'office' AND lb ~ '(ف[يى]لا|ڤيلا|البيت|العقار|عند المنزل|المنزل)' AND lb !~ 'مكتب'
          THEN E'\n⚠️ العميل في المحادثة ذكر الفيلا/البيت، وهي اختارت المكتب. تأكد.'
        WHEN t.meet_place = 'property' AND lb ~ 'مكتب' AND lb !~ '(ف[يى]لا|ڤيلا|البيت|العقار)'
          THEN E'\n⚠️ العميل في المحادثة ذكر المكتب، وهي اختارت عند العقار. تأكد.'
        ELSE '' END;
      hh := CASE WHEN lt IS NULL THEN '' ELSE to_char(lt AT TIME ZONE 'Asia/Muscat', 'FMHH12:MI')
              || CASE WHEN extract(hour FROM lt AT TIME ZONE 'Asia/Muscat') < 12 THEN ' ص' ELSE ' م' END END;
      txt := CASE WHEN changed THEN '✏️ تغيّر الموعد' ELSE '📅 موعد جديد' END || ' (رتبته ' || coalesce(who, 'الموظفة') || ')'
          || E'\n👤 ' || t.person_name || coalesce(' · ' || nullif(t.phone, ''), '')
          || coalesce(E'\n🏠 ' || t.property_label, '')
          || E'\n📍 ' || CASE t.meet_place WHEN 'office' THEN 'في المكتب' ELSE 'عند العقار' END
          || E'\n🕓 ' || t.meet_when
          || coalesce(E'\n📝 ملاحظتها: ' || nullif(btrim(t.result_note), ''), '')
          || CASE WHEN coalesce(lb, '') <> '' THEN E'\n💬 آخر شي كتبه العميل (' || hh || E'): «' || lb || '»' ELSE '' END
          || warn;
      PERFORM crm_repair_private.day_task_alert_send(t.company_id, route, t.client_id,
        CASE WHEN changed THEN '✏️ تغيّر موعد ' ELSE '📅 موعد ' END || t.person_name || ' · ' || t.meet_when, txt, 'day_task:' || t.id || ':' || sig);
      UPDATE public.crm_day_tasks SET alert_due_at = NULL, alert_sent_at = clock_timestamp(), alert_sent_sig = sig WHERE id = t.id;
      n := n + 1;
    EXCEPTION WHEN others THEN
      -- one bad row never blocks the others: push it back 10 minutes, and give up after 3 tries
      UPDATE public.crm_day_tasks SET alert_tries = alert_tries + 1,
             alert_due_at = CASE WHEN alert_tries + 1 >= 3 THEN NULL ELSE clock_timestamp() + interval '10 minutes' END
       WHERE id = t.id;
      RAISE WARNING 'day_task_alerts_tick % failed: %', t.id, SQLERRM;
    END;
  END LOOP;
  RETURN n;
END $function$;
REVOKE ALL ON FUNCTION crm_repair_private.day_task_alerts_tick() FROM PUBLIC, anon, authenticated;

SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'crm_day_task_alerts';
SELECT cron.schedule('crm_day_task_alerts', '*/2 * * * *',
  $$ select crm_repair_private.day_task_alerts_tick()
      where exists (select 1 from public.crm_day_tasks where alert_due_at is not null and alert_due_at <= now())
         or exists (select 1 from public.crm_day_tasks where alert_sent_at > now() - interval '30 minutes'); $$);

-- crm_day_tasks(p_date) also returns where/when of a meeting
DO $do$
DECLARE d text; n text;
BEGIN
  d := pg_get_functiondef('public.crm_day_tasks(date)'::regprocedure);
  IF position('''meet_place'', t.meet_place' IN d) > 0 THEN RETURN; END IF;
  n := replace(d, $a$'started_at', t.started_at)$a$, $b$'started_at', t.started_at, 'meet_place', t.meet_place, 'meet_when', t.meet_when)$b$);
  IF n = d THEN RAISE EXCEPTION 'SQL176: crm_day_tasks anchor not found'; END IF;
  EXECUTE n;
END $do$;
