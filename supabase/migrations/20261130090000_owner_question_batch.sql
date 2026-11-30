-- SQL180 (30 Nov 2026, Ahmed: «الماي بس نحتاج نتأكد من المالك … جهزوها ونسأله مرة واحدة … ودائما لما ترسلوا للمالك قولوا
-- في زبون يسأل بخصوص هذا كيف، فهو يتشجع»). The reply agent (R138) no longer silences a buyer whose question only the owner can
-- answer: it says «سألنا صاحب الفيلا ونرد عليك» and writes analysis.owner_question on the sent draft. This job:
--  1. batches those questions per property (waits 15 minutes after the newest one, at most 60 after the oldest), drops a
--     question already asked to that owner in the last 14 days, and asks the owner ONCE from the branch number through
--     whatsapp-outreach kind owner_question: «السلام عليكم، بخصوص الفيلا اللي في الرميس / في زبون يسأل عن … / لو تجاوبنا
--     (كتابة او فويس) عشان نرد عليه». Outside the 24 hours it uses template owner_buyer_question_ar_v1. The agent stays muted
--     on the owner chat once it is sent (SQL179 trigger, now for owner_question too).
--  2. the owner cannot be reached (no chat, paused, negotiation, no template): Ahmed gets the questions and the buyers, once.
--  3. an ask that did not go out within 15 minutes: Ahmed is told, once.
--  4. the owner answers: Ahmed gets the answer, the questions and the buyers waiting, once (he saves it as an agent saved
--     answer and the buyers are answered). A question already asked in 14 days adds its buyer to that ask.
--  5. no answer within 4 hours: Ahmed is told once, with the buyers waiting.
-- The queue row keeps property_id NULL (unique (kind, property_id, client_id)); the property is in reason «owner_question:<id>».
-- Runs every 10 minutes, 8:00 to 20:50 Muscat. p_dry = true writes and sends nothing and returns what it would do.
-- Rollback: 180-owner-question-batch.rollback.sql
SET LOCAL lock_timeout = '10s';

CREATE OR REPLACE FUNCTION crm_repair_private.owner_question_tick(p_dry boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  g record; p record; o record; q record;
  v_out jsonb := '[]'::jsonb; v_secret text; v_noun text; v_unit text; v_label text; v_text text; v_qid uuid; v_msgs jsonb;
  v_lines text[]; v_new jsonb; v_buyers text; v_reply text; v_route text; v_many boolean;
BEGIN
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'crm_reply_agent';
  IF NOT p_dry THEN
    UPDATE public.whatsapp_outreach_queue SET status = 'skipped', reason = coalesce(reason, '') || ' | owner_question_stale'
     WHERE kind = 'owner_question' AND status = 'approved' AND created_at < now() - interval '12 hours';
  END IF;

  -- 1. questions waiting, per property
  FOR g IN
    SELECT d.company_id, (d.analysis->'owner_question'->>'property_id')::uuid AS property_id,
           jsonb_agg(jsonb_build_object('draft_id', d.id, 'conv_id', d.conversation_id, 'client_id', d.client_id,
                     'q', left(btrim(d.analysis->'owner_question'->>'question'), 160),
                     'words', left(coalesce(d.analysis->'owner_question'->>'client_words', ''), 200)) ORDER BY d.created_at) AS qs,
           min(d.created_at) AS first_at, max(d.created_at) AS last_at,
           (array_agg(c.route_key ORDER BY d.created_at DESC))[1] AS buyer_route
      FROM public.whatsapp_reply_drafts d
      JOIN public.whatsapp_conversations c ON c.id = d.conversation_id
     WHERE d.status = 'sent' AND d.created_at > now() - interval '3 days'
       AND d.analysis ? 'owner_question' AND NOT coalesce((d.analysis->>'dry_run')::boolean, false)
       AND coalesce(d.analysis->'owner_question'->>'property_id', '') ~ '^[0-9a-f-]{36}$'
       AND NOT EXISTS (SELECT 1 FROM public.whatsapp_automation_events e
                        WHERE e.action_type = 'owner_question' AND e.payload->'draft_ids' ? d.id::text)
     GROUP BY d.company_id, (d.analysis->'owner_question'->>'property_id')::uuid
  LOOP
    CONTINUE WHEN g.last_at > now() - interval '15 minutes' AND g.first_at > now() - interval '60 minutes'; -- let them gather
    p := NULL; o := NULL;
    SELECT pr.id, pr.type, pr.area, pr.internal_name, pr.title, pr.branch_key, pr.owner_client_id, pr.owner_id,
           right(regexp_replace(coalesce(ow.phone, ''), '\D', '', 'g'), 8) AS owner_phone
      INTO p
      FROM public.properties pr LEFT JOIN public.owners ow ON ow.id = pr.owner_id
     WHERE pr.id = g.property_id;
    v_label := coalesce(nullif(p.internal_name, ''), p.title, 'العقار');

    -- the questions not already asked to this owner in 14 days (same words, spaces and «هل» aside)
    SELECT coalesce(jsonb_agg(x), '[]'::jsonb) INTO v_new FROM jsonb_array_elements(g.qs) x
     WHERE coalesce(x->>'q', '') <> ''
       AND NOT EXISTS (SELECT 1 FROM public.whatsapp_automation_events e
                        WHERE e.action_type = 'owner_question' AND e.payload->>'property_id' = g.property_id::text
                          AND e.created_at > now() - interval '14 days' AND e.reason IN ('ask_owner', 'alert_owner_unreachable')
                          AND e.payload->'questions' ? regexp_replace(regexp_replace(x->>'q', '^\s*هل\s+', ''), '\s+', ' ', 'g'));
    SELECT string_agg(DISTINCT coalesce(nullif(cl.name, ''), c.customer_name, 'زبون') || ' · ' ||
                      right(regexp_replace(coalesce(cl.phone_normalized, cl.phone, c.customer_wa_id, ''), '\D', '', 'g'), 8), '، ')
      INTO v_buyers
      FROM jsonb_array_elements(g.qs) x
      JOIN public.whatsapp_conversations c ON c.id = (x->>'conv_id')::uuid
      LEFT JOIN public.clients cl ON cl.id = c.client_id;

    IF jsonb_array_length(v_new) = 0 THEN
      v_out := v_out || jsonb_build_object('case', 'already_asked', 'property', v_label, 'questions', g.qs);
      IF NOT p_dry THEN
        UPDATE public.whatsapp_automation_events e
           SET payload = jsonb_set(e.payload, '{buyers}', to_jsonb(concat_ws('، ', nullif(e.payload->>'buyers', ''), v_buyers)))
         WHERE e.id = (SELECT e2.id FROM public.whatsapp_automation_events e2 WHERE e2.action_type = 'owner_question'
                        AND e2.reason IN ('ask_owner', 'alert_owner_unreachable') AND e2.payload->>'property_id' = g.property_id::text
                        AND e2.created_at > now() - interval '14 days' ORDER BY e2.created_at DESC LIMIT 1);
        INSERT INTO public.whatsapp_automation_events (company_id, action_type, status, applied_at, reason, payload)
        VALUES (g.company_id, 'owner_question', 'applied', now(), 'already_asked',
                jsonb_build_object('property_id', g.property_id, 'draft_ids', (SELECT jsonb_agg(x->>'draft_id') FROM jsonb_array_elements(g.qs) x)));
      END IF;
      CONTINUE;
    END IF;

    SELECT array_agg(DISTINCT regexp_replace(regexp_replace(x->>'q', '^\s*هل\s+', ''), '\s+', ' ', 'g')) INTO v_lines FROM jsonb_array_elements(v_new) x;
    v_lines := v_lines[1:5];
    v_many := (SELECT count(DISTINCT x->>'client_id') FROM jsonb_array_elements(v_new) x) > 1;

    SELECT oc.id, oc.client_id AS ocid, oc.route_key, coalesce(nullif(ocl.name, ''), oc.customer_name, 'المالك') AS oname,
           coalesce(ocl.followup_suppressed, false) AS paused,
           (oc.last_inbound_at > now() - interval '23 hours'
            OR EXISTS (SELECT 1 FROM public.whatsapp_template_registry tr WHERE tr.route_key = oc.route_key
                        AND tr.template_name = 'owner_buyer_question_ar_v1' AND upper(tr.status) = 'APPROVED')) AS can_send,
           (oc.human_handoff_required AND crm_repair_private.is_hard_handoff(oc.handoff_reason)
            AND oc.handoff_reason ~ '^\s*(تفاوض|دراسة سعر)') AS negotiating
      INTO o
      FROM public.whatsapp_conversations oc JOIN public.clients ocl ON ocl.id = oc.client_id
     WHERE (oc.client_id = p.owner_client_id
            OR (length(p.owner_phone) = 8
                AND right(regexp_replace(coalesce(ocl.phone_normalized, ocl.phone, oc.customer_wa_id, ''), '\D', '', 'g'), 8) = p.owner_phone))
       AND oc.route_key IN ('barka', 'muscat') AND oc.ignored_at IS NULL
     ORDER BY (oc.route_key = coalesce(p.branch_key, g.buyer_route)) DESC, oc.last_message_at DESC NULLS LAST
     LIMIT 1;
    v_route := coalesce(o.route_key, p.branch_key, g.buyer_route, 'barka');

    IF p.id IS NULL OR o.id IS NULL OR o.paused OR NOT o.can_send OR coalesce(o.negotiating, false) THEN
      v_text := concat_ws(E'\n',
        '❓ زباين يسألون عن ' || v_label || ' وما قدرنا نسأل المالك',
        'الأسئلة: ' || array_to_string(v_lines, ' / '),
        'الزباين: ' || coalesce(v_buyers, '-'),
        CASE WHEN o.id IS NULL THEN 'ما عندنا محادثة واتساب مع المالك'
             WHEN o.paused THEN 'المالك ' || o.oname || ' موقوفة رسايله عندنا'
             WHEN coalesce(o.negotiating, false) THEN 'محادثة المالك ' || o.oname || ' فيها تفاوض'
             ELSE 'واتساب ما يسمح نراسل المالك ' || o.oname || ' الحين (له أكثر من يوم ما كتب لنا)' END,
        'اسأله أنت، وقلنا للزباين «سألنا صاحب العقار ونرد عليك»');
      v_out := v_out || jsonb_build_object('case', 'alert_owner_unreachable', 'property', v_label, 'text', v_text);
      IF NOT p_dry THEN
        INSERT INTO public.whatsapp_automation_events (company_id, action_type, status, applied_at, reason, payload)
        VALUES (g.company_id, 'owner_question', 'applied', now(), 'alert_owner_unreachable',
                jsonb_build_object('property_id', g.property_id, 'questions', to_jsonb(v_lines),
                                   'draft_ids', (SELECT jsonb_agg(x->>'draft_id') FROM jsonb_array_elements(g.qs) x)));
        PERFORM net.http_post(url := 'https://dmsckqjkcnsfmnzfjczz.supabase.co/functions/v1/whatsapp-owner-hot-alert',
          headers := jsonb_build_object('content-type', 'application/json', 'x-crm-agent', v_secret),
          body := jsonb_build_object('action', 'notify_owner', 'company_id', g.company_id, 'route_key', v_route, 'text', v_text,
                                     'event_key', 'owner_question:' || g.property_id || ':' || extract(epoch FROM g.last_at)::bigint));
      END IF;
      CONTINUE;
    END IF;

    v_noun := CASE WHEN p.type IN ('villa', 'twin_villa', 'townhouse') THEN 'الفيلا' WHEN p.type = 'house' THEN 'البيت' WHEN p.type = 'apartment' THEN 'الشقة'
                   WHEN p.type = 'chalet' THEN 'الشاليه' WHEN p.type = 'resthouse' THEN 'الاستراحة' ELSE 'العقار' END;
    v_unit := NULL;
    IF (SELECT count(*) FROM public.properties x WHERE (x.owner_id = p.owner_id OR x.owner_client_id = p.owner_client_id)
          AND NOT coalesce(x.archived, false)) > 1 THEN
      v_unit := substring(coalesce(p.internal_name, '') FROM '\((الكبيرة|الصغيرة|الكبيره|الصغيره|الأولى|الاولى|الثانية|الثالثة|اليمين|اليسار|الشرقية|الغربية)\)');
    END IF;
    v_msgs := jsonb_build_array(concat_ws(E'\n',
      'السلام عليكم، بخصوص ' || v_noun || coalesce(' ' || v_unit, '') || ' اللي في ' || coalesce(nullif(p.area, ''), 'المنطقة'),
      CASE WHEN array_length(v_lines, 1) = 1 THEN
             CASE WHEN v_many THEN 'في زباين يسألون' ELSE 'في زبون يسأل' END
             || CASE WHEN v_lines[1] ~ '^(كم|متى|وين|كيف|ايش|إيش|شو|منو|من)\s' THEN ' ' || v_lines[1] || ' ؟' ELSE ' عن ' || v_lines[1] END
           ELSE (CASE WHEN v_many THEN 'في زباين يسألون عن:' ELSE 'في زبون يسأل عن:' END) || E'\n- ' || array_to_string(v_lines, E'\n- ') END,
      'لو تجاوبنا (كتابة او فويس) عشان نرد ' || CASE WHEN v_many THEN 'عليهم' ELSE 'عليه' END));
    v_out := v_out || jsonb_build_object('case', 'ask_owner', 'property', v_label, 'owner', o.oname, 'messages', v_msgs, 'buyers', v_buyers);
    IF NOT p_dry THEN
      INSERT INTO public.whatsapp_automation_events (company_id, conversation_id, client_id, action_type, status, applied_at, reason, payload)
      VALUES (g.company_id, o.id, o.ocid, 'owner_question', 'applied', now(), 'ask_owner',
              jsonb_build_object('property_id', g.property_id, 'questions', to_jsonb(v_lines), 'buyers', v_buyers,
                                 'draft_ids', (SELECT jsonb_agg(x->>'draft_id') FROM jsonb_array_elements(g.qs) x)));
      -- property_id stays NULL (unique (kind, property_id, client_id) on the queue); the property is in reason
      INSERT INTO public.whatsapp_outreach_queue (company_id, kind, client_id, conversation_id, route_key, step, status,
                                                  approved_at, scheduled_for, template_name, template_params, messages, summary, auto_ok, dry_run, reason)
      VALUES (g.company_id, 'owner_question', o.ocid, o.id, o.route_key, 'owner_question', 'approved', now(), now(),
              'owner_buyer_question_ar_v1',
              jsonb_build_array(coalesce(nullif(p.area, ''), 'المنطقة'),
                                CASE WHEN array_length(v_lines, 1) = 1 THEN v_lines[1] ELSE array_to_string(v_lines[1:3], ' و') END),
              v_msgs, 'سؤال زبون: ' || v_label || ': ' || array_to_string(v_lines, ' / '), true, false,
              'owner_question:' || g.property_id)
      RETURNING id INTO v_qid;
      PERFORM net.http_post(url := 'https://dmsckqjkcnsfmnzfjczz.supabase.co/functions/v1/whatsapp-outreach',
        headers := jsonb_build_object('content-type', 'application/json', 'x-crm-agent', v_secret),
        body := jsonb_build_object('action', 'send_approved', 'ids', jsonb_build_array(v_qid)));
    END IF;
  END LOOP;

  -- 3. an ask that did not go out within 15 minutes: Ahmed is told, once
  FOR q IN
    SELECT w.id, w.company_id, w.route_key, w.summary, w.status, coalesce(w.error, w.reason) AS why
      FROM public.whatsapp_outreach_queue w
     WHERE w.kind = 'owner_question' AND w.status <> 'sent' AND NOT coalesce(w.dry_run, false)
       AND w.created_at < now() - interval '15 minutes' AND w.created_at > now() - interval '24 hours'
       AND NOT EXISTS (SELECT 1 FROM public.whatsapp_automation_events e WHERE e.action_type = 'owner_question_unsent' AND e.payload->>'queue_id' = w.id::text)
  LOOP
    v_text := concat_ws(E'\n', '❓ ما قدرنا نرسل أسئلة الزباين للمالك', q.summary, 'السبب: ' || coalesce(q.why, q.status), 'اسأله أنت');
    v_out := v_out || jsonb_build_object('case', 'ask_unsent', 'status', q.status, 'why', q.why, 'text', v_text);
    IF NOT p_dry THEN
      INSERT INTO public.whatsapp_automation_events (company_id, action_type, status, applied_at, reason, payload)
      VALUES (q.company_id, 'owner_question_unsent', 'applied', now(), left(coalesce(q.why, q.status), 200), jsonb_build_object('queue_id', q.id));
      PERFORM net.http_post(url := 'https://dmsckqjkcnsfmnzfjczz.supabase.co/functions/v1/whatsapp-owner-hot-alert',
        headers := jsonb_build_object('content-type', 'application/json', 'x-crm-agent', v_secret),
        body := jsonb_build_object('action', 'notify_owner', 'company_id', q.company_id, 'route_key', q.route_key, 'text', v_text,
                                   'event_key', 'owner_question_unsent:' || q.id));
    END IF;
  END LOOP;

  -- 4. the owner answered: Ahmed gets the answer and the buyers waiting, once
  FOR q IN
    SELECT w.id, w.company_id, w.conversation_id, w.route_key, w.sent_at, w.summary,
           substring(w.reason FROM 'owner_question:([0-9a-f-]{36})') AS property_id,
           (SELECT e.payload->>'buyers' FROM public.whatsapp_automation_events e WHERE e.action_type = 'owner_question' AND e.reason = 'ask_owner'
             AND e.conversation_id = w.conversation_id AND e.payload->>'property_id' = substring(w.reason FROM 'owner_question:([0-9a-f-]{36})')
             AND e.created_at <= w.created_at + interval '1 minute'
             ORDER BY e.created_at DESC LIMIT 1) AS buyers
      FROM public.whatsapp_outreach_queue w
     WHERE w.kind = 'owner_question' AND w.status = 'sent' AND w.sent_at > now() - interval '3 days'
       AND NOT EXISTS (SELECT 1 FROM public.whatsapp_automation_events e WHERE e.action_type = 'owner_question_reply' AND e.payload->>'queue_id' = w.id::text)
  LOOP
    SELECT string_agg(coalesce(m.transcript, m.body, '[' || m.message_type || ']'), ' / ' ORDER BY m.message_timestamp) INTO v_reply
      FROM public.whatsapp_messages m
     WHERE m.conversation_id = q.conversation_id AND m.direction = 'inbound' AND m.message_timestamp > q.sent_at;
    CONTINUE WHEN v_reply IS NULL;
    CONTINUE WHEN (SELECT max(m.message_timestamp) FROM public.whatsapp_messages m WHERE m.conversation_id = q.conversation_id AND m.direction = 'inbound') > now() - interval '3 minutes';
    v_text := concat_ws(E'\n', '🏠 المالك رد على أسئلة الزباين', q.summary,
                        'رده: «' || left(regexp_replace(v_reply, '\s+', ' ', 'g'), 400) || '»',
                        'الزباين اللي ينتظرون: ' || coalesce(q.buyers, '-'),
                        'نحفظ الجواب للعقل ونرد عليهم');
    v_out := v_out || jsonb_build_object('case', 'owner_replied', 'text', v_text);
    IF NOT p_dry THEN
      INSERT INTO public.whatsapp_automation_events (company_id, conversation_id, action_type, status, applied_at, reason, payload)
      VALUES (q.company_id, q.conversation_id, 'owner_question_reply', 'applied', now(), 'owner_replied',
              jsonb_build_object('queue_id', q.id, 'property_id', q.property_id, 'reply', left(v_reply, 1000)));
      PERFORM net.http_post(url := 'https://dmsckqjkcnsfmnzfjczz.supabase.co/functions/v1/whatsapp-owner-hot-alert',
        headers := jsonb_build_object('content-type', 'application/json', 'x-crm-agent', v_secret),
        body := jsonb_build_object('action', 'notify_owner', 'company_id', q.company_id, 'route_key', q.route_key, 'text', v_text,
                                   'event_key', 'owner_question_reply:' || q.id));
    END IF;
  END LOOP;
  -- 5. the owner did not answer within 4 hours (counted 8:00-21:00): Ahmed gets the questions and the buyers waiting, once
  FOR q IN
    SELECT w.id, w.company_id, w.conversation_id, w.route_key, w.sent_at, w.summary,
           (SELECT e.payload->>'buyers' FROM public.whatsapp_automation_events e WHERE e.action_type = 'owner_question' AND e.reason = 'ask_owner'
             AND e.conversation_id = w.conversation_id AND e.payload->>'property_id' = substring(w.reason FROM 'owner_question:([0-9a-f-]{36})')
             AND e.created_at <= w.created_at + interval '1 minute' ORDER BY e.created_at DESC LIMIT 1) AS buyers
      FROM public.whatsapp_outreach_queue w
     WHERE w.kind = 'owner_question' AND w.status = 'sent' AND w.sent_at < now() - interval '4 hours' AND w.sent_at > now() - interval '3 days'
       AND NOT EXISTS (SELECT 1 FROM public.whatsapp_messages m WHERE m.conversation_id = w.conversation_id AND m.direction = 'inbound' AND m.message_timestamp > w.sent_at)
       AND NOT EXISTS (SELECT 1 FROM public.whatsapp_automation_events e WHERE e.action_type IN ('owner_question_noreply', 'owner_question_reply') AND e.payload->>'queue_id' = w.id::text)
  LOOP
    v_text := concat_ws(E'\n', '⏳ المالك ما رد على أسئلة الزباين من ' || round(extract(epoch FROM now() - q.sent_at) / 3600) || ' ساعات', q.summary,
                        'الزباين اللي ينتظرون: ' || coalesce(q.buyers, '-'), 'كلّمه أو قل لي وش نرد عليهم');
    v_out := v_out || jsonb_build_object('case', 'owner_no_reply', 'text', v_text);
    IF NOT p_dry THEN
      INSERT INTO public.whatsapp_automation_events (company_id, conversation_id, action_type, status, applied_at, reason, payload)
      VALUES (q.company_id, q.conversation_id, 'owner_question_noreply', 'applied', now(), 'owner_no_reply', jsonb_build_object('queue_id', q.id));
      PERFORM net.http_post(url := 'https://dmsckqjkcnsfmnzfjczz.supabase.co/functions/v1/whatsapp-owner-hot-alert',
        headers := jsonb_build_object('content-type', 'application/json', 'x-crm-agent', v_secret),
        body := jsonb_build_object('action', 'notify_owner', 'company_id', q.company_id, 'route_key', q.route_key, 'text', v_text,
                                   'event_key', 'owner_question_noreply:' || q.id));
    END IF;
  END LOOP;
  RETURN jsonb_build_object('dry', p_dry, 'cases', v_out);
END $function$;
REVOKE ALL ON FUNCTION crm_repair_private.owner_question_tick(boolean) FROM PUBLIC, anon, authenticated;

-- SQL179 trigger: the agent is muted on the owner chat once the owner question is sent too (its own reason text)
CREATE OR REPLACE FUNCTION crm_repair_private.owner_key_mute()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  UPDATE public.whatsapp_conversations
     SET agent_muted = true,
         agent_muted_reason = CASE WHEN NEW.kind = 'owner_question' THEN 'أسئلة الزباين: سألنا المالك، العقل ما يكمل معه (SQL180)'
                                   ELSE 'المفتاح: سألنا المالك عن المفتاح، العقل ما يكمل معه (SQL179)' END,
         updated_at = now()
   WHERE id = NEW.conversation_id AND NOT coalesce(agent_muted, false);
  RETURN NEW;
END $function$;
REVOKE ALL ON FUNCTION crm_repair_private.owner_key_mute() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS crm_owner_key_mute ON public.whatsapp_outreach_queue;
CREATE TRIGGER crm_owner_key_mute AFTER UPDATE OF status ON public.whatsapp_outreach_queue
  FOR EACH ROW WHEN (NEW.kind IN ('owner_key', 'owner_question') AND NEW.status = 'sent' AND OLD.status IS DISTINCT FROM 'sent' AND NOT coalesce(NEW.dry_run, false))
  EXECUTE FUNCTION crm_repair_private.owner_key_mute();

SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'owner_question_tick';
SELECT cron.schedule('owner_question_tick', '3-53/10 4-16 * * *', $c$ select crm_repair_private.owner_question_tick(); $c$);
