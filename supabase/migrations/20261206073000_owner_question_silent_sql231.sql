-- SQL231 (rulebook 3.41 changed, conflict ت7 closed, brain R179; Ahmed 6 Dec 2026 10:34 Muscat):
-- «نلغيها ويسأل بصمت وما يرد على العميل الا لما يوصل الجواب … بس اهم شيء ما يطول على العميل كثير، لازم نحاول نجيب الجواب في اقرب وقت».
-- The brain no longer tells the buyer «سألنا صاحب الفيلا ونرد عليك». When it has nothing known to say, it sends nothing
-- (draft status skipped, analysis.owner_q_silent = true) and owner_question_tick must still pick the question up:
--  1. drafts that are skipped with owner_q_silent count like sent ones
--  2. a group with a silent buyer waits 3 minutes (not 15/60) before Ahmed is asked
--  3. Ahmed has not answered the ask within 30 minutes → one reminder (event_key <ask>:r); a Reply to the reminder counts
--  4. the unreachable-owner alert no longer says we told the buyers «سألنا صاحب العقار ونرد عليك»
--  5. the tick runs every 5 minutes (was 10), same hours
-- Rollback: db/changes/231-owner-question-silent.rollback.sql (re-applies the SQL224 function body and the 10-minute cron).

DO $mig$
DECLARE f text; v_old text; v_new text;
BEGIN
  f := pg_get_functiondef('crm_repair_private.owner_question_tick(boolean)'::regprocedure);
  IF position('SQL231' IN f) > 0 THEN RETURN; END IF;

  -- 1. silent drafts count
  v_old := $x$WHERE d.status = 'sent' AND d.created_at > now() - interval '3 days'$x$;
  IF position(v_old IN f) = 0 THEN RAISE EXCEPTION 'SQL231: draft filter not found'; END IF;
  f := replace(f, v_old, $x$WHERE (d.status = 'sent' OR (d.status = 'skipped' AND coalesce((d.analysis->>'owner_q_silent')::boolean, false))) AND d.created_at > now() - interval '3 days'$x$);

  v_old := $x$min(d.created_at) AS first_at, max(d.created_at) AS last_at,$x$;
  IF position(v_old IN f) = 0 THEN RAISE EXCEPTION 'SQL231: first_at not found'; END IF;
  f := replace(f, v_old, v_old || $x$ bool_or(coalesce((d.analysis->>'owner_q_silent')::boolean, false)) AS silent,$x$);

  -- 2. a buyer waiting with no reply: 3 minutes
  v_old := $x$CONTINUE WHEN g.last_at > now() - interval '15 minutes' AND g.first_at > now() - interval '60 minutes';$x$;
  IF position(v_old IN f) = 0 THEN RAISE EXCEPTION 'SQL231: gather not found'; END IF;
  f := replace(f, v_old, $x$-- SQL231: a buyer who got no reply (R179) waits 3 minutes, not 15
    CONTINUE WHEN (g.silent AND g.last_at > now() - interval '3 minutes')
               OR (NOT g.silent AND g.last_at > now() - interval '15 minutes' AND g.first_at > now() - interval '60 minutes');$x$);

  -- 3. reminder to Ahmed after 30 minutes; his Reply to it counts
  v_old := $x$SELECT e.id, e.payload->>'event_key' AS ek INTO v_ask$x$;
  IF position(v_old IN f) = 0 THEN RAISE EXCEPTION 'SQL231: v_ask select not found'; END IF;
  f := replace(f, v_old, $x$SELECT e.id, e.payload->>'event_key' AS ek, e.created_at AS at INTO v_ask$x$);

  v_old := $x$n.payload->>'event_key' = v_ask.ek$x$;
  IF position(v_old IN f) = 0 THEN RAISE EXCEPTION 'SQL231: answer match not found'; END IF;
  f := replace(f, v_old, $x$n.payload->>'event_key' IN (v_ask.ek, v_ask.ek || ':r')$x$);

  v_old := $x$v_out := v_out || jsonb_build_object('case', 'waiting_ahmed', 'property', v_label);$x$;
  IF position(v_old IN f) = 0 THEN RAISE EXCEPTION 'SQL231: waiting_ahmed not found'; END IF;
  f := replace(f, v_old, v_old || $x$
      -- SQL231 (Ahmed 6 Dec «ما يطول على العميل»): one reminder after 30 minutes
      IF v_ask.at < now() - interval '30 minutes'
         AND NOT EXISTS (SELECT 1 FROM public.whatsapp_automation_events e WHERE e.action_type = 'owner_question'
                          AND e.reason = 'remind_ahmed' AND e.payload->>'ask_id' = v_ask.id::text) THEN
        v_text := concat_ws(E'\n',
          '⏰ الزبون ينتظر جوابك من ' || (extract(epoch FROM now() - v_ask.at) / 60)::int || ' دقيقة عن ' || v_label,
          'السؤال: ' || array_to_string(v_lines, ' / '),
          'الزبون: ' || coalesce(v_buyers, '-'),
          'ما رديت عليه لين يوصل الجواب. سوّ Reply على هذي الرسالة بالجواب، أو اكتب «اسأل المالك»');
        v_out := v_out || jsonb_build_object('case', 'remind_ahmed', 'property', v_label, 'text', v_text);
        IF NOT p_dry THEN
          INSERT INTO public.whatsapp_automation_events (company_id, action_type, status, applied_at, reason, payload)
          VALUES (g.company_id, 'owner_question', 'applied', now(), 'remind_ahmed',
                  jsonb_build_object('property_id', g.property_id, 'ask_id', v_ask.id, 'event_key', v_ask.ek || ':r'));
          PERFORM net.http_post(url := 'https://dmsckqjkcnsfmnzfjczz.supabase.co/functions/v1/whatsapp-owner-hot-alert',
            headers := jsonb_build_object('content-type', 'application/json', 'x-crm-agent', v_secret),
            body := jsonb_build_object('action', 'notify_owner', 'company_id', g.company_id, 'route_key', coalesce(p.branch_key, g.buyer_route, 'barka'),
                                       'text', v_text, 'property_id', g.property_id, 'story', false, 'event_key', v_ask.ek || ':r'));
        END IF;
      END IF;$x$);

  -- 4. wording
  v_old := $x$'اسأله أنت، وقلنا للزباين «سألنا صاحب العقار ونرد عليك»'$x$;
  IF position(v_old IN f) > 0 THEN
    f := replace(f, v_old, $x$'اسأله أنت، والزباين ما رديت عليهم لين يوصل الجواب'$x$);
  END IF;

  f := replace(f, $x$DECLARE$x$, $x$DECLARE
  -- SQL231$x$);
  EXECUTE f;
END $mig$;

-- 5. every 5 minutes
SELECT cron.alter_job(j.jobid, schedule := '*/5 4-16 * * *')
  FROM cron.job j WHERE j.command ILIKE '%owner_question_tick%';

-- registry: the brain is guarded too now
UPDATE crm_repair_private.reply_mistakes SET guarded_in = '{sql_precheck,finalSendGuard,ownerQuestionReply}',
       note = coalesce(note, '') || ' | 6 Dec 10:34 أحمد ألغاها للعقل كمان (ت7، R179، SQL231)'
 WHERE code = 'ask_owner_promise' AND NOT ('ownerQuestionReply' = ANY (guarded_in));
