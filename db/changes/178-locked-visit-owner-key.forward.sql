-- SQL178 (29 Nov 2026, Ahmed): a visitor finds the property locked.
--  * The key place is not known (visit_instructions say nothing about a key, method open or unset): the owner is asked at once
--    from the branch number, through whatsapp-outreach kind owner_key («وين يخلون العمال المفتاح لما يطلعون ؟ لأن زياراتنا
--    للعقار ما تتوقف»), even when the owner chat is muted (the reply agent stays muted there). Not again when the office or a
--    previous ask already wrote about the key to that owner in the last 24 hours (then Ahmed gets the alert instead).
--  * The key place is known: the owner is NOT messaged. When the visitor was already told where the key is and still says it
--    is locked / he did not find it, or nobody told him within 10 minutes, Ahmed gets a WhatsApp alert to call the owner.
--  * The owner answers after our ask: Ahmed gets the answer and the visitor's name and number, once.
-- One case per visitor chat per 20 hours (whatsapp_automation_events action_type locked_visit). The visitor is a client with
-- a viewing of that property yesterday or today (not cancelled, no-show or postponed); owners and other chats never match.
-- Runs every 5 minutes, 7:00 to 21:55 Muscat. p_dry = true writes and sends nothing and returns what it would do.
-- Rollback: 178-locked-visit-owner-key.rollback.sql
SET LOCAL lock_timeout = '10s';

CREATE OR REPLACE FUNCTION crm_repair_private.locked_visit_tick(p_dry boolean DEFAULT false, p_window interval DEFAULT '3 hours')
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  r record; p record; o record; q record;
  v_out jsonb := '[]'::jsonb; v_secret text; v_hour int := extract(hour FROM now() AT TIME ZONE 'Asia/Muscat');
  v_noun text; v_unit text; v_label text; v_known boolean; v_told timestamptz; v_asked boolean; v_text text; v_qid uuid; v_msgs jsonb;
  v_reply text; v_vis record;
BEGIN
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'crm_reply_agent';
  IF NOT p_dry THEN
    UPDATE public.whatsapp_outreach_queue SET status = 'skipped', reason = coalesce(reason, '') || ' | owner_key_stale'
     WHERE kind = 'owner_key' AND status = 'approved' AND created_at < now() - interval '12 hours';
  END IF;

  -- 1. visitors who say it is locked
  FOR r IN
    SELECT DISTINCT ON (c.id) m.id AS msg_id, m.message_timestamp AS at_, coalesce(m.transcript, m.body) AS said,
           c.id AS conv_id, c.company_id, c.client_id, c.route_key,
           coalesce(nullif(cl.name, ''), c.customer_name, 'زبون') AS vname,
           right(regexp_replace(coalesce(cl.phone_normalized, cl.phone, c.customer_wa_id, ''), '\D', '', 'g'), 8) AS vphone
      FROM public.whatsapp_messages m
      JOIN public.whatsapp_conversations c ON c.id = m.conversation_id
      LEFT JOIN public.clients cl ON cl.id = c.client_id
     WHERE m.direction = 'inbound' AND m.message_timestamp > now() - least(p_window, interval '3 days')
       AND c.route_key IN ('barka', 'muscat') AND c.ignored_at IS NULL AND c.client_id IS NOT NULL
       AND coalesce(m.transcript, m.body, '') ~ '(مقفول|مقفل|مسكر|مسكّر|مغلق|قافل|ما\s*(ي)?نفتح|ما\s*انفتح|وين\s*(ال)?مفتاح|(ما|مب)\s*(حصلت|لقيت|شفت|حصلنا|لقينا|شفنا)\s*(ال)?مفتاح)'
       AND coalesce(m.transcript, m.body, '') !~ '((^|\s)(ما|مب|مو|مش|غير)\s*(كان(ت)?\s*)?(هي\s*|هو\s*)?(مقفول|مقفل|مسكر|مسكّر|مغلق|قافل)|مطبخ\s*(مغلق|مقفل|مسكر)|(اذا|إذا|لو)\s*(لقيت|حصلت|لقيناه|حصلناه|لقيته|حصلته)\S*\s*(مقفول|مسكر|مغلق))'
       AND NOT EXISTS (SELECT 1 FROM public.whatsapp_automation_events e
                        WHERE e.conversation_id = c.id AND e.action_type = 'locked_visit' AND e.created_at > now() - interval '20 hours')
     ORDER BY c.id, m.message_timestamp DESC
  LOOP
    p := NULL; o := NULL;
    -- the owner: properties.owner_client_id (a client) or properties.owner_id (public.owners, found by phone)
    SELECT pr.id, pr.type, pr.area, pr.visit_method, pr.visit_instructions, pr.internal_name, pr.title, pr.branch_key,
           pr.owner_client_id, pr.owner_id, right(regexp_replace(coalesce(ow.phone, ''), '\D', '', 'g'), 8) AS owner_phone
      INTO p
      FROM public.viewings v JOIN public.properties pr ON pr.id = v.property_id
      LEFT JOIN public.owners ow ON ow.id = pr.owner_id
     WHERE v.client_id = r.client_id AND NOT coalesce(v.archived, false) AND NOT coalesce(pr.archived, false)
       AND coalesce(v.status, 'scheduled') NOT IN ('cancelled', 'no_show', 'postponed')
       AND v.viewing_date BETWEEN (r.at_ AT TIME ZONE 'Asia/Muscat')::date - 1 AND (r.at_ AT TIME ZONE 'Asia/Muscat')::date
     ORDER BY abs(extract(epoch FROM ((v.viewing_date + coalesce(v.viewing_time, time '12:00')) - (r.at_ AT TIME ZONE 'Asia/Muscat'))))
     LIMIT 1;
    CONTINUE WHEN p.id IS NULL OR p.owner_client_id = r.client_id OR (length(p.owner_phone) = 8 AND p.owner_phone = r.vphone);

    SELECT oc.id, oc.client_id AS ocid, oc.route_key, coalesce(nullif(ocl.name, ''), oc.customer_name, 'المالك') AS oname,
           coalesce(ocl.followup_suppressed, false) AS paused,
           (oc.last_inbound_at > now() - interval '23 hours'
            OR EXISTS (SELECT 1 FROM public.whatsapp_template_registry tr WHERE tr.route_key = oc.route_key
                        AND tr.template_name = 'owner_key_ask_ar_v1' AND upper(tr.status) = 'APPROVED')) AS can_send
      INTO o
      FROM public.whatsapp_conversations oc JOIN public.clients ocl ON ocl.id = oc.client_id
     WHERE (oc.client_id = p.owner_client_id
            OR (length(p.owner_phone) = 8
                AND right(regexp_replace(coalesce(ocl.phone_normalized, ocl.phone, oc.customer_wa_id, ''), '\D', '', 'g'), 8) = p.owner_phone))
       AND oc.client_id <> r.client_id AND oc.route_key IN ('barka', 'muscat') AND oc.ignored_at IS NULL
     ORDER BY (oc.route_key = coalesce(p.branch_key, r.route_key)) DESC, oc.last_message_at DESC NULLS LAST
     LIMIT 1;

    v_known := (coalesce(p.visit_instructions, '') ~ 'مفتاح'
                AND coalesce(p.visit_instructions, '') !~ '((ما|مب|مو)\s*(عندنا|فيه|في|معنا)\s*(ال)?مفتاح|ضايع|ضاع)') OR coalesce(p.visit_method, '') IN ('lockbox', 'office', 'owner_lives');
    v_label := coalesce(nullif(p.internal_name, ''), p.title, 'العقار');

    IF v_known THEN
      -- told already ? an outbound about the key in the visitor chat in the 6 hours before his message
      SELECT max(m2.message_timestamp) INTO v_told FROM public.whatsapp_messages m2
       WHERE m2.conversation_id = r.conv_id AND m2.direction = 'outbound' AND coalesce(m2.body, '') ~ 'مفتاح'
         AND m2.message_timestamp BETWEEN r.at_ - interval '6 hours' AND r.at_ + interval '30 minutes';
      IF v_told IS NOT NULL AND v_told > r.at_ THEN CONTINUE; END IF;          -- told right after he wrote: wait for his next word
      IF v_told IS NULL AND r.at_ > now() - interval '10 minutes' THEN CONTINUE; END IF; -- give the reply agent 10 minutes
      v_text := concat_ws(E'\n',
        '🔒 زبون لقى العقار مقفول ' || CASE WHEN v_told IS NOT NULL THEN 'وما حصل المفتاح' ELSE 'وما أحد عطاه مكان المفتاح' END,
        'العقار: ' || v_label,
        'الزبون: ' || r.vname || ' · ' || r.vphone,
        'قال: «' || left(regexp_replace(r.said, '\s+', ' ', 'g'), 160) || '»',
        'مكان المفتاح عندنا: ' || left(coalesce(nullif(p.visit_instructions, ''), p.visit_method), 160),
        CASE WHEN o.id IS NOT NULL THEN 'كلّم المالك ' || o.oname || ' تتأكد منه' ELSE 'ما عندنا محادثة مع المالك' END);
      v_out := v_out || jsonb_build_object('case', 'alert_key_known', 'visitor', r.vname, 'property', v_label, 'text', v_text);
      IF NOT p_dry THEN
        INSERT INTO public.whatsapp_automation_events (company_id, conversation_id, client_id, action_type, status, applied_at, reason, payload)
        VALUES (r.company_id, r.conv_id, r.client_id, 'locked_visit', 'applied', now(), 'alert_key_known',
                jsonb_build_object('message_id', r.msg_id, 'property_id', p.id, 'told_at', v_told));
        PERFORM net.http_post(url := 'https://dmsckqjkcnsfmnzfjczz.supabase.co/functions/v1/whatsapp-owner-hot-alert',
          headers := jsonb_build_object('content-type', 'application/json', 'x-crm-agent', v_secret),
          body := jsonb_build_object('action', 'notify_owner', 'company_id', r.company_id, 'route_key', r.route_key, 'text', v_text,
                                     'event_key', 'locked_visit:' || r.msg_id));
      END IF;
      CONTINUE;
    END IF;

    -- key place not known: ask the owner, unless someone already wrote to him about the key in the last 24 hours
    v_asked := o.id IS NOT NULL AND EXISTS (SELECT 1 FROM public.whatsapp_messages m3
                 WHERE m3.conversation_id = o.id AND m3.direction = 'outbound' AND coalesce(m3.body, '') ~ '(مفتاح|مقفول|مفتوح)'
                   AND m3.message_timestamp > now() - interval '24 hours')
               OR EXISTS (SELECT 1 FROM public.whatsapp_outreach_queue w2 WHERE w2.kind = 'owner_key' AND w2.client_id = o.ocid
                           AND w2.status IN ('approved', 'sent') AND w2.created_at > now() - interval '24 hours');
    IF o.id IS NULL OR v_asked OR o.paused OR NOT o.can_send OR EXISTS (SELECT 1 FROM public.whatsapp_conversations oc2 WHERE oc2.id = o.id
                                            AND oc2.human_handoff_required AND crm_repair_private.is_hard_handoff(oc2.handoff_reason)) THEN
      v_text := concat_ws(E'\n',
        '🔒 زبون لقى العقار مقفول',
        'العقار: ' || v_label,
        'الزبون: ' || r.vname || ' · ' || r.vphone,
        'قال: «' || left(regexp_replace(r.said, '\s+', ' ', 'g'), 160) || '»',
        CASE WHEN o.id IS NULL THEN 'ما عندنا محادثة واتساب مع المالك، كلّمه'
             WHEN v_asked THEN 'انسأل المالك ' || o.oname || ' عن المفتاح وما وصلنا جواب، كلّمه'
             WHEN o.paused THEN 'المالك ' || o.oname || ' موقوفة رسايله عندنا، كلّمه'
             WHEN NOT o.can_send THEN 'واتساب ما يسمح نراسل المالك ' || o.oname || ' الحين (له أكثر من يوم ما كتب لنا)، كلّمه'
             ELSE 'محادثة المالك ' || o.oname || ' فيها تفاوض، كلّمه أنت' END);
      v_out := v_out || jsonb_build_object('case', 'alert_owner_unreachable', 'visitor', r.vname, 'property', v_label, 'text', v_text);
      IF NOT p_dry THEN
        INSERT INTO public.whatsapp_automation_events (company_id, conversation_id, client_id, action_type, status, applied_at, reason, payload)
        VALUES (r.company_id, r.conv_id, r.client_id, 'locked_visit', 'applied', now(), 'alert_owner_unreachable',
                jsonb_build_object('message_id', r.msg_id, 'property_id', p.id, 'owner_conversation_id', o.id));
        PERFORM net.http_post(url := 'https://dmsckqjkcnsfmnzfjczz.supabase.co/functions/v1/whatsapp-owner-hot-alert',
          headers := jsonb_build_object('content-type', 'application/json', 'x-crm-agent', v_secret),
          body := jsonb_build_object('action', 'notify_owner', 'company_id', r.company_id, 'route_key', r.route_key, 'text', v_text,
                                     'event_key', 'locked_visit:' || r.msg_id));
      END IF;
      CONTINUE;
    END IF;

    v_noun := CASE WHEN p.type IN ('villa', 'twin_villa') THEN 'الفيلا' WHEN p.type = 'house' THEN 'البيت' WHEN p.type = 'apartment' THEN 'الشقة'
                   WHEN p.type = 'chalet' THEN 'الشاليه' WHEN p.type = 'resthouse' THEN 'الاستراحة' ELSE 'العقار' END;
    -- «الصغيرة» / «الكبيرة» from the internal name, only when the owner has more than one active property
    v_unit := NULL;
    IF (SELECT count(*) FROM public.properties x WHERE (x.owner_id = p.owner_id OR x.owner_client_id = p.owner_client_id)
          AND NOT coalesce(x.archived, false)) > 1 THEN
      v_unit := substring(coalesce(p.internal_name, '') FROM '\((الكبيرة|الصغيرة|الكبيره|الصغيره|الأولى|الاولى|الثانية|الثالثة|اليمين|اليسار|الشرقية|الغربية)\)');
    END IF;
    v_msgs := jsonb_build_array(
      'السلام عليكم، بخصوص ' || v_noun || coalesce(' ' || v_unit, '') || ' اللي في ' || coalesce(nullif(p.area, ''), 'المنطقة') || '، زبون راح يشوف' || CASE WHEN v_noun IN ('البيت', 'الشاليه', 'العقار') THEN 'ه الحين ولقاه مقفول' ELSE 'ها الحين ولقاها مقفولة' END,
      'وين يخلون العمال المفتاح لما يطلعون ؟ لأن زياراتنا ما تتوقف');
    v_out := v_out || jsonb_build_object('case', 'ask_owner', 'visitor', r.vname, 'property', v_label, 'owner', o.oname, 'messages', v_msgs);
    IF NOT p_dry THEN
      INSERT INTO public.whatsapp_automation_events (company_id, conversation_id, client_id, action_type, status, applied_at, reason, payload)
      VALUES (r.company_id, r.conv_id, r.client_id, 'locked_visit', 'applied', now(), 'ask_owner',
              jsonb_build_object('message_id', r.msg_id, 'property_id', p.id, 'owner_conversation_id', o.id));
      INSERT INTO public.whatsapp_outreach_queue (company_id, kind, client_id, conversation_id, source_conversation_id, route_key, step, status,
                                                  approved_at, scheduled_for, template_name, template_params, messages, summary, auto_ok, dry_run, reason)
      VALUES (r.company_id, 'owner_key', o.ocid, o.id, r.conv_id, o.route_key, 'owner_key', 'approved', now(), now(),
              'owner_key_ask_ar_v1', jsonb_build_array(coalesce(nullif(p.area, ''), 'المنطقة')), v_msgs,
              'المفتاح: زبون لقى ' || v_label || ' مقفول', true, false, 'locked_visit:' || p.id || ':' || r.msg_id)
      RETURNING id INTO v_qid;
      PERFORM net.http_post(url := 'https://dmsckqjkcnsfmnzfjczz.supabase.co/functions/v1/whatsapp-outreach',
        headers := jsonb_build_object('content-type', 'application/json', 'x-crm-agent', v_secret),
        body := jsonb_build_object('action', 'send_approved', 'ids', jsonb_build_array(v_qid)));
    END IF;
  END LOOP;

  -- 1b. an ask that did not go out within 10 minutes (template not approved, held, failed, stale): Ahmed is told, once
  FOR q IN
    SELECT w.id, w.company_id, w.route_key, w.summary, w.status, coalesce(w.error, w.reason) AS why, w.source_conversation_id
      FROM public.whatsapp_outreach_queue w
     WHERE w.kind = 'owner_key' AND w.status <> 'sent' AND w.created_at < now() - interval '10 minutes' AND w.created_at > now() - interval '24 hours'
       AND NOT EXISTS (SELECT 1 FROM public.whatsapp_automation_events e WHERE e.action_type = 'locked_visit_unsent' AND e.payload->>'queue_id' = w.id::text)
  LOOP
    SELECT coalesce(nullif(cl.name, ''), c.customer_name, 'زبون') AS vname,
           right(regexp_replace(coalesce(cl.phone_normalized, cl.phone, c.customer_wa_id, ''), '\D', '', 'g'), 8) AS vphone
      INTO v_vis FROM public.whatsapp_conversations c LEFT JOIN public.clients cl ON cl.id = c.client_id WHERE c.id = q.source_conversation_id;
    v_text := concat_ws(E'\n', '🔒 ما قدرنا نسأل المالك عن المفتاح', q.summary,
                        'الزبون: ' || coalesce(v_vis.vname, 'زبون') || ' · ' || coalesce(v_vis.vphone, ''), 'كلّم المالك أنت');
    v_out := v_out || jsonb_build_object('case', 'ask_unsent', 'status', q.status, 'why', q.why, 'text', v_text);
    IF NOT p_dry THEN
      INSERT INTO public.whatsapp_automation_events (company_id, action_type, status, applied_at, reason, payload)
      VALUES (q.company_id, 'locked_visit_unsent', 'applied', now(), left(coalesce(q.why, q.status), 200), jsonb_build_object('queue_id', q.id));
      PERFORM net.http_post(url := 'https://dmsckqjkcnsfmnzfjczz.supabase.co/functions/v1/whatsapp-owner-hot-alert',
        headers := jsonb_build_object('content-type', 'application/json', 'x-crm-agent', v_secret),
        body := jsonb_build_object('action', 'notify_owner', 'company_id', q.company_id, 'route_key', q.route_key, 'text', v_text,
                                   'event_key', 'locked_visit_unsent:' || q.id));
    END IF;
  END LOOP;

  -- 2. the owner answered our ask: Ahmed gets the answer and the visitor, once
  FOR q IN
    SELECT w.id, w.company_id, w.conversation_id, w.source_conversation_id, w.route_key, w.sent_at, w.summary
      FROM public.whatsapp_outreach_queue w
     WHERE w.kind = 'owner_key' AND w.status = 'sent' AND w.sent_at > now() - interval '12 hours'
       AND NOT EXISTS (SELECT 1 FROM public.whatsapp_automation_events e WHERE e.action_type = 'locked_visit_reply' AND e.payload->>'queue_id' = w.id::text)
  LOOP
    SELECT string_agg(coalesce(m.transcript, m.body, '[' || m.message_type || ']'), ' / ' ORDER BY m.message_timestamp) INTO v_reply
      FROM public.whatsapp_messages m
     WHERE m.conversation_id = q.conversation_id AND m.direction = 'inbound' AND m.message_timestamp > q.sent_at;
    CONTINUE WHEN v_reply IS NULL;
    -- give him two minutes to finish (a voice note then a line)
    CONTINUE WHEN (SELECT max(m.message_timestamp) FROM public.whatsapp_messages m WHERE m.conversation_id = q.conversation_id AND m.direction = 'inbound') > now() - interval '2 minutes';
    SELECT coalesce(nullif(cl.name, ''), c.customer_name, 'زبون') AS vname,
           right(regexp_replace(coalesce(cl.phone_normalized, cl.phone, c.customer_wa_id, ''), '\D', '', 'g'), 8) AS vphone
      INTO v_vis FROM public.whatsapp_conversations c LEFT JOIN public.clients cl ON cl.id = c.client_id WHERE c.id = q.source_conversation_id;
    v_text := concat_ws(E'\n', '🔑 المالك رد عن المفتاح', q.summary,
                        'رده: «' || left(regexp_replace(v_reply, '\s+', ' ', 'g'), 300) || '»',
                        'الزبون اللي ينتظر: ' || coalesce(v_vis.vname, 'زبون') || ' · ' || coalesce(v_vis.vphone, ''),
                        'بلّغه، واحفظ مكان المفتاح في العقار');
    v_out := v_out || jsonb_build_object('case', 'owner_replied', 'text', v_text);
    IF NOT p_dry THEN
      INSERT INTO public.whatsapp_automation_events (company_id, conversation_id, action_type, status, applied_at, reason, payload)
      VALUES (q.company_id, q.conversation_id, 'locked_visit_reply', 'applied', now(), 'owner_replied', jsonb_build_object('queue_id', q.id));
      PERFORM net.http_post(url := 'https://dmsckqjkcnsfmnzfjczz.supabase.co/functions/v1/whatsapp-owner-hot-alert',
        headers := jsonb_build_object('content-type', 'application/json', 'x-crm-agent', v_secret),
        body := jsonb_build_object('action', 'notify_owner', 'company_id', q.company_id, 'route_key', q.route_key, 'text', v_text,
                                   'event_key', 'locked_visit_reply:' || q.id));
    END IF;
  END LOOP;
  RETURN jsonb_build_object('hour', v_hour, 'dry', p_dry, 'cases', v_out);
END $function$;
REVOKE ALL ON FUNCTION crm_repair_private.locked_visit_tick(boolean, interval) FROM PUBLIC, anon, authenticated;

SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'locked_visit_tick';
SELECT cron.schedule('locked_visit_tick', '1-56/5 3-17 * * *', $c$ select crm_repair_private.locked_visit_tick(); $c$);
