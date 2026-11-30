-- SQL183 (30 Nov 2026, Ahmed: «رسائل المتابعة تكلم الحريم بصيغة المذكر … لازم تعديل»): step A of SQL181 spoke to Um Muadh as
-- a man («تقدر تشوفها», «قول لي»). A woman (a kunya «ام …» in her name, or our own replies in the chat already feminine) now
-- gets «تقدرين تشوفينها» and «قولي لي». Step B («بخصوص سؤالك … يناسبك هالأسبوع») reads the same for both.
-- Also (Ahmed: «المفروض ما يسكت»): reply_watch reminds Ahmed of an unanswered property question («سؤال ما عندي جوابه») after
-- 20 minutes instead of 60 (حمد الفارسي waited from 5:27 PM). Rollback: re-run 20261130100000_lead_followup.sql and
-- 20261128* reply_watch (SQL172) definitions.
SET LOCAL lock_timeout = '10s';

CREATE OR REPLACE FUNCTION crm_repair_private.lead_followup_tick(p_dry boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  r record; v_out jsonb := '[]'::jsonb; v_secret text; v_hour int := extract(hour FROM now() AT TIME ZONE 'Asia/Muscat');
  v_noun text; v_open text; v_when text; v_msgs jsonb; v_ad_sent boolean; v_label text; v_qid uuid; v_ids jsonb := '[]'::jsonb;
  v_service boolean; v_tpl_ok boolean; v_fem boolean;
BEGIN
  IF v_hour < 9 OR v_hour >= 21 THEN RETURN jsonb_build_object('skipped', 'hours', 'hour', v_hour); END IF;
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'crm_reply_agent';
  FOR r IN
    WITH c AS (
      SELECT c.id, c.company_id, c.client_id, c.route_key, c.last_inbound_at, c.last_outbound_at, c.customer_name,
             (SELECT d.analysis FROM public.whatsapp_reply_drafts d
               WHERE d.conversation_id = c.id AND d.analysis ? 'category' AND NOT coalesce((d.analysis->>'dry_run')::boolean, false)
               ORDER BY d.created_at DESC LIMIT 1) AS a
        FROM public.whatsapp_conversations c
       WHERE c.route_key IN ('barka', 'muscat') AND c.ignored_at IS NULL AND NOT coalesce(c.agent_muted, false)
         AND NOT coalesce(c.human_handoff_required, false) AND c.client_id IS NOT NULL
         AND c.last_inbound_at > now() - interval '6 days')
    SELECT c.*, cl.name AS cl_name, p.id AS pid, p.type, p.area, p.price, p.visit_method, p.public_details, p.internal_name,
           (SELECT coalesce(m.body, '') FROM public.whatsapp_messages m WHERE m.conversation_id = c.id AND m.direction = 'outbound'
             ORDER BY m.message_timestamp DESC LIMIT 1) AS last_ours,
           (SELECT coalesce(m.transcript, m.body, '') FROM public.whatsapp_messages m WHERE m.conversation_id = c.id AND m.direction = 'inbound'
             ORDER BY m.message_timestamp DESC LIMIT 1) AS last_in
      FROM c
      JOIN public.properties p ON p.id = nullif(c.a->>'property_id', '')::uuid AND p.status = 'available' AND NOT coalesce(p.archived, false)
      JOIN public.clients cl ON cl.id = c.client_id AND NOT coalesce(cl.followup_suppressed, false)
     WHERE c.a->>'category' = 'buyer'
       AND public.crm_chat_hold(c.id) IS NULL
       AND NOT EXISTS (SELECT 1 FROM public.properties x WHERE x.owner_client_id = c.client_id)
       AND NOT EXISTS (SELECT 1 FROM public.viewings v WHERE v.client_id = c.client_id AND NOT coalesce(v.archived, false)
                        AND (v.viewing_date >= (now() AT TIME ZONE 'Asia/Muscat')::date - 1 OR v.created_at > now() - interval '7 days'))
       AND NOT EXISTS (SELECT 1 FROM public.whatsapp_outreach_queue w WHERE w.conversation_id = c.id
                        AND w.status IN ('approved', 'sent', 'pending') AND w.created_at > now() - interval '48 hours')
  LOOP
    CONTINUE WHEN r.last_in ~ '(لا\s*شكر|ما\s*(ابي|أبي|ابغى|ابغي)|(مب|مو|غير|ما\s*نيب)\s*مهتم|اشتريت|حصلت\s*(بيت|فيل|شي)|ما\s*(يناسبني|تناسبني|ناسبني|ناسبتني)|بعيد[ةه]?\s*علي|غالي[ةه]?\s*علي|ميزانيتي\s*ما)';
    v_noun := CASE WHEN r.type IN ('villa', 'twin_villa', 'townhouse') THEN 'الفيلا' WHEN r.type = 'house' THEN 'البيت' WHEN r.type = 'apartment' THEN 'الشقة'
                   WHEN r.type = 'chalet' THEN 'الشاليه' WHEN r.type = 'resthouse' THEN 'الاستراحة' ELSE 'العقار' END;
    v_label := v_noun || ' في ' || coalesce(nullif(r.area, ''), 'المنطقة') || CASE WHEN r.price >= 1000 THEN ' بـ ' || round(r.price / 1000.0)::int || ' الف' ELSE '' END;
    v_service := r.last_inbound_at > now() - interval '20 hours';
    -- SQL183: a woman (a kunya «ام …», or our own replies in this chat already spoke to her as a woman) gets the feminine words
    v_fem := coalesce(nullif(r.cl_name, ''), r.customer_name, '') ~ '^\s*(ام|أم)\s+\S'
             OR EXISTS (SELECT 1 FROM public.whatsapp_messages m WHERE m.conversation_id = r.id AND m.direction = 'outbound'
                         AND m.message_timestamp > now() - interval '6 days'
                         AND length(coalesce(m.body, '')) < 200
                         AND coalesce(m.body, '') ~ '(^|\s)(تزورين|تبغين|تقدرين|تحبين|تشوفينها|تشوفينه|ترسلين|ارسلي|أرسلي|خبريني|قولي\s*لي|تفضلي|حياكِ|يناسبكِ)([\s.!،,؟?]|$)');

    -- A. same day, once in 7 days for the chat
    IF v_service AND r.last_outbound_at > r.last_inbound_at AND r.last_outbound_at BETWEEN now() - interval '6 hours' AND now() - interval '3 hours'
       AND r.last_ours ~ '(تزور|تزورين|تزورون|تمر|يناسبك)[^\n]{0,30}[؟?]'
       AND r.last_ours !~ 'سألنا\s*صاحب'   -- his question waits on the owner (R138 / SQL180)
       AND r.last_in !~ '(بتواصل|بخبرك|ببلغك|برجع\s*لك|ارجع\s*لك|لما\s*(افضى|أفضى|اكون|أكون|ارجع|أرجع)|من\s*يكون\s*وقت)'
       AND NOT EXISTS (SELECT 1 FROM public.whatsapp_automation_events e WHERE e.conversation_id = r.id AND e.action_type = 'lead_followup'
                        AND e.created_at > now() - interval '7 days')
       -- (a follow-up the office already sent by hand, e.g. the nine ad leads of 30 Nov, counts as step A)
       AND NOT EXISTS (SELECT 1 FROM public.whatsapp_messages m WHERE m.conversation_id = r.id AND m.direction = 'outbound'
                        AND m.message_timestamp > now() - interval '7 days' AND coalesce(m.body, '') ~ '(ونرتب لك|لين الحين تبحث)') THEN
      -- the ad went already: any long message of ours (the ad text, a caption or a summary) or the property's reel
      v_ad_sent := r.public_details IS NULL OR EXISTS (SELECT 1 FROM public.whatsapp_messages m WHERE m.conversation_id = r.id AND m.direction = 'outbound'
                     AND (length(coalesce(m.body, '')) > 200 OR coalesce(m.body, '') ~ 'instagram\.com/(reel|p)/'));
      v_open := CASE WHEN r.visit_method = 'open' THEN CASE WHEN v_noun IN ('البيت', 'الشاليه', 'العقار')
                       THEN v_noun || CASE WHEN v_fem THEN ' مفتوح تقدرين تشوفينه على راحتك' ELSE ' مفتوح تقدر تشوفه على راحتك' END
                       ELSE v_noun || CASE WHEN v_fem THEN ' مفتوحة تقدرين تشوفينها على راحتك' ELSE ' مفتوحة تقدر تشوفها على راحتك' END END END;
      v_when := CASE WHEN v_hour < 14 THEN 'يناسبك اليوم العصر ولا باكر ؟' ELSE 'يناسبك باكر ولا بعده ؟' END;
      v_msgs := CASE WHEN v_ad_sent THEN '[]'::jsonb ELSE jsonb_build_array(r.public_details) END
                || jsonb_build_array(concat_ws(E'\n', v_open, v_when, CASE WHEN v_fem THEN 'ولو هالأيام ما تناسبك قولي لي أي يوم يناسبك ونرتب لك' ELSE 'ولو هالأيام ما تناسبك قول لي أي يوم يناسبك ونرتب لك' END));
      v_out := v_out || jsonb_build_object('step', 'A', 'conv', r.id, 'property', r.internal_name, 'fem', v_fem, 'messages', v_msgs);
      IF NOT p_dry THEN
        INSERT INTO public.whatsapp_automation_events (company_id, conversation_id, client_id, action_type, status, applied_at, reason, payload)
        VALUES (r.company_id, r.id, r.client_id, 'lead_followup', 'applied', now(), 'step_a', jsonb_build_object('property_id', r.pid));
        -- property_id NULL on the queue (unique (kind, property_id, client_id)); the property is in reason
        INSERT INTO public.whatsapp_outreach_queue (company_id, kind, client_id, conversation_id, route_key, step, status,
                                                    approved_at, scheduled_for, messages, summary, auto_ok, dry_run, reason)
        VALUES (r.company_id, 'lead_followup', r.client_id, r.id, r.route_key, 'a', 'approved', now(), now(), v_msgs,
                'متابعة نفس اليوم: ' || v_label, true, false, 'lead_followup:a:' || r.pid)
        RETURNING id INTO v_qid;
        v_ids := v_ids || to_jsonb(v_qid);
      END IF;
      CONTINUE;
    END IF;

    -- B. «I will come back to you»: 3 to 5 days later, once in 14 days for the chat
    IF r.last_in ~ '(بتواصل|بخبرك|ببلغك|برجع\s*لك|ارجع\s*لك|لما\s*(افضى|أفضى|اكون|أكون|ارجع|أرجع)|من\s*يكون\s*وقت|اذا\s*رجعت|إذا\s*رجعت)'
       AND r.last_inbound_at BETWEEN now() - interval '5 days' AND now() - interval '3 days'
       AND NOT EXISTS (SELECT 1 FROM public.whatsapp_automation_events e WHERE e.conversation_id = r.id AND e.action_type = 'lead_followup'
                        AND e.reason = 'step_b' AND e.created_at > now() - interval '14 days')
       -- not right after the request follow-up («لين الحين تبحث ؟») or any other message of ours in the last 3 days
       AND NOT EXISTS (SELECT 1 FROM public.whatsapp_messages m WHERE m.conversation_id = r.id AND m.direction = 'outbound'
                        AND m.message_timestamp > now() - interval '3 days') THEN
      -- outside the 24 hours (always, 3 days on) it goes as template lead_visit_week_ar_v1 (whatsapp-visit-templates); until Meta
      -- approves it nothing is sent
      v_tpl_ok := EXISTS (SELECT 1 FROM public.whatsapp_template_registry tr WHERE tr.route_key = r.route_key
                           AND tr.template_name = 'lead_visit_week_ar_v1' AND upper(tr.status) = 'APPROVED');
      CONTINUE WHEN NOT v_service AND NOT v_tpl_ok;
      v_msgs := jsonb_build_array('السلام عليكم، بخصوص سؤالك عن ' || v_label || E'\n' || 'يناسبك هالأسبوع نرتب لك زيارة ؟');
      v_out := v_out || jsonb_build_object('step', 'B', 'conv', r.id, 'property', r.internal_name, 'service', v_service, 'messages', v_msgs);
      IF NOT p_dry THEN
        INSERT INTO public.whatsapp_automation_events (company_id, conversation_id, client_id, action_type, status, applied_at, reason, payload)
        VALUES (r.company_id, r.id, r.client_id, 'lead_followup', 'applied', now(), 'step_b', jsonb_build_object('property_id', r.pid));
        INSERT INTO public.whatsapp_outreach_queue (company_id, kind, client_id, conversation_id, route_key, step, status,
                                                    approved_at, scheduled_for, template_name, template_params, messages, summary, auto_ok, dry_run, reason)
        VALUES (r.company_id, 'lead_followup', r.client_id, r.id, r.route_key, 'b', 'approved', now(), now(),
                'lead_visit_week_ar_v1', jsonb_build_array(v_label), v_msgs, 'متابعة بعد «بتواصل معك»: ' || v_label, true, false, 'lead_followup:b:' || r.pid)
        RETURNING id INTO v_qid;
        v_ids := v_ids || to_jsonb(v_qid);
      END IF;
    END IF;
  END LOOP;
  IF NOT p_dry AND jsonb_array_length(v_ids) > 0 THEN
    PERFORM net.http_post(url := 'https://dmsckqjkcnsfmnzfjczz.supabase.co/functions/v1/whatsapp-outreach',
      headers := jsonb_build_object('content-type', 'application/json', 'x-crm-agent', v_secret),
      body := jsonb_build_object('action', 'send_approved', 'ids', v_ids));
  END IF;
  RETURN jsonb_build_object('dry', p_dry, 'hour', v_hour, 'cases', v_out);
END $function$;
REVOKE ALL ON FUNCTION crm_repair_private.lead_followup_tick(boolean) FROM PUBLIC, anon, authenticated;

-- reply_watch: a property question waits 20 minutes, any other handoff 60 as before (only this one condition changes)
DO $do$
DECLARE d text := pg_get_functiondef('crm_repair_private.reply_watch(boolean)'::regprocedure);
BEGIN
  IF position('w.last_inbound_at BETWEEN now() - interval ''12 hours'' AND now() - interval ''60 minutes''' IN d) > 0 THEN
    d := replace(d, 'w.last_inbound_at BETWEEN now() - interval ''12 hours'' AND now() - interval ''60 minutes''',
      'w.last_inbound_at BETWEEN now() - interval ''12 hours'' AND now() - CASE WHEN coalesce(w.handoff_reason, '''') ~ ''^\s*سؤال ما عندي جوابه'' THEN interval ''20 minutes'' ELSE interval ''60 minutes'' END');
    EXECUTE d;
  ELSIF position('interval ''20 minutes''' IN d) = 0 THEN
    RAISE EXCEPTION 'SQL183: reply_watch anchor not found, nothing changed';
  END IF;
END $do$;
