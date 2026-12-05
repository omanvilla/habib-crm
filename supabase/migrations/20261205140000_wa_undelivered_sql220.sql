-- SQL220 (5 Dec 2026): WhatsApp messages Meta refused no longer count as sent, and the person still gets the message.
-- Found 5 Dec: the Somhan offer to two buyers came back «failed» (Meta 131049, «healthy ecosystem»: marketing templates to
-- people who have not written for a while are held back), while whatsapp_outreach_queue still said «sent» and nobody knew.
-- 30 days: 101 automatic messages failed. 85 + 50 agent texts were Meta 131042 (payment problem on the WhatsApp account,
-- 8–14 Nov, fixed since); 7 were 131049 and 9 were 130472 (Meta holds marketing back for test users), 28 Nov – 5 Dec.
-- What this does:
-- 1) whatsapp_messages.delivery_error keeps Meta's error (code, title) for a failed message. The webhook already writes
--    delivery_status; a BEFORE trigger reads the error from the webhook ledger (whatsapp_webhook_events), so the webhook
--    code (pinned and frozen in CI) is not touched. Last 35 days are filled in once.
-- 2) A failed message marks its whatsapp_outreach_queue row «failed» (it was left «sent», so «didn't answer two follow-ups»
--    paused buyers who never got them) and writes the error on whatsapp_visit_followups (status kept: step logic).
--    whatsapp_followup_events was already synced (sync_followup_delivery_status).
-- 3) 131049 / 130472 on an automatic message → a task for Maram on her next working day (Sun–Thu, today before 3 PM) to
--    send the same text from the Barka phone (a hand-sent message is not limited). Deduped: one open task per person;
--    nothing if the person wrote since, was reached since, is archived/paused, or already has an open task.
--    liked_followup and the bank follow-up (financing_followup_ar_v1) are left out: their own ticks already move a
--    failed row to Maram (liked_visitor_tick, reserved_followups).
--    131042 (payment) → one alert to Ahmed every 6 hours (money is his), no tasks.
-- 4) A MARKETING template is not sent again to someone whose marketing template failed (131049/130472) in the last
--    30 days and who has not written since: the row is «skipped» (template_blocked_manual) and becomes Maram's task.
--    Templates still go to everyone else: since 15 Nov 36 of 48 templates to people silent > 30 days arrived (8 failed),
--    so blocking all of them would move ~40 easy sends to Maram to save 8.
-- 5) Hamza (98272287) got «لين الحين تبحث ؟» on 4 Dec two days after «خلاص قررنا انها ما تناسبنا»: a hand-queued
--    lead_followup (no brain) used request_followup_ar_v2 because no template asks the reason. Now a follow-up template
--    to someone whose last messages (30 days) say it did not suit is «skipped» (refused_ask_reason) and Maram gets a
--    task with the reason question (rulebook 3: a client who refuses is asked why, not «still looking?»).
-- How Maram sends it: crm_repair_private.wa_undelivered_mode() ('whatsapp' = send by hand, 'call_then_wa', 'call').
-- Ahmed's card 5 Dec 2026 11:48 «مرام ترسلها بيدها» (exception to rulebook 6.1 for refused messages only), and «اهم شي
-- ما يصير تضارب وخاصة اذا هو رسل قبل»: no task when the person wrote since, was reached since, has an open task, or
-- already got the same offer/text delivered once.
-- Rollback: db/changes/220-wa-undelivered.rollback.sql.

ALTER TABLE public.whatsapp_messages ADD COLUMN IF NOT EXISTS delivery_error jsonb;
COMMENT ON COLUMN public.whatsapp_messages.delivery_error IS 'SQL220: Meta error of a failed outbound message ({code,title,message,error_data}), from the webhook ledger';
CREATE INDEX IF NOT EXISTS whatsapp_webhook_events_created_idx ON public.whatsapp_webhook_events (created_at);

-- how Maram gets the refused message (rulebook 6.1 decision): 'whatsapp' | 'call_then_wa' | 'call'
CREATE OR REPLACE FUNCTION crm_repair_private.wa_undelivered_mode() RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT 'whatsapp'::text $$;

CREATE OR REPLACE FUNCTION crm_repair_private.wa_status_error(p_wamid text, p_days int DEFAULT 3) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT s->'errors'->0
    FROM public.whatsapp_webhook_events e,
         jsonb_array_elements(coalesce(e.payload->'entry', '[]'::jsonb)) en,
         jsonb_array_elements(coalesce(en->'changes', '[]'::jsonb)) ch,
         jsonb_array_elements(coalesce(ch->'value'->'statuses', '[]'::jsonb)) s
   WHERE e.created_at > now() - make_interval(days => p_days)
     AND strpos(e.payload::text, p_wamid) > 0
     AND s->>'id' = p_wamid AND s->>'status' = 'failed'
   ORDER BY e.created_at DESC LIMIT 1
$$;

CREATE OR REPLACE FUNCTION crm_repair_private.delivery_error_capture() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.delivery_status = 'failed' AND OLD.delivery_status IS DISTINCT FROM 'failed' AND NEW.direction = 'outbound'
     AND NEW.whatsapp_message_id IS NOT NULL AND NEW.delivery_error IS NULL THEN
    NEW.delivery_error := coalesce(crm_repair_private.wa_status_error(NEW.whatsapp_message_id, 3), '{"code":null}'::jsonb);
  END IF;
  RETURN NEW;
EXCEPTION WHEN others THEN RETURN NEW;
END $$;

-- Next working day of Maram (Sun–Thu); today if it is one and before 3 PM Muscat
CREATE OR REPLACE FUNCTION crm_repair_private.maram_next_workday() RETURNS date LANGUAGE plpgsql STABLE AS $$
DECLARE v_now timestamp := now() AT TIME ZONE 'Asia/Muscat'; v_d date;
BEGIN
  v_d := v_now::date + CASE WHEN extract(hour FROM v_now) >= 15 THEN 1 ELSE 0 END;
  WHILE extract(dow FROM v_d) IN (5, 6) LOOP v_d := v_d + 1; END LOOP;
  RETURN v_d;
END $$;

-- One task for Maram to send a text by hand. Returns {skip: reason} or {task: id}. Never two open ones per person:
-- a second text for someone with an open task of this kind is added to it.
CREATE OR REPLACE FUNCTION crm_repair_private.wa_manual_task(
  p_company uuid, p_client uuid, p_conv uuid, p_text text, p_topic text, p_happened text, p_note text,
  p_property uuid, p_ref jsonb, p_date date DEFAULT NULL, p_dry boolean DEFAULT false, p_since timestamptz DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_maram uuid := 'cffb3a2a-8412-4505-a2d2-a289c690a644';
  v_mode text := crm_repair_private.wa_undelivered_mode();
  c record; v_open record; v_date date; v_sort int; v_id uuid; v_text text; v_prop text; v_results jsonb;
BEGIN
  IF p_client IS NULL OR nullif(btrim(coalesce(p_text, '')), '') IS NULL THEN RETURN jsonb_build_object('skip', 'no_client_or_text'); END IF;
  SELECT cl.id, cl.name, coalesce(cl.phone_normalized, cl.phone) AS phone, coalesce(cl.archived, false) AS archived,
         coalesce(cl.followup_suppressed, false) AS paused
    INTO c FROM public.clients cl WHERE cl.id = p_client;
  IF NOT FOUND THEN RETURN jsonb_build_object('skip', 'no_client'); END IF;
  IF c.archived OR c.paused THEN RETURN jsonb_build_object('skip', 'archived_or_paused'); END IF;
  IF nullif(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g'), '') IS NULL THEN RETURN jsonb_build_object('skip', 'no_phone'); END IF;
  -- the person wrote, or something reached them, after the refused message: the live chat / brain carries on
  IF p_since IS NOT NULL AND EXISTS (SELECT 1 FROM public.whatsapp_messages i WHERE i.client_id = p_client AND i.direction = 'inbound' AND i.message_timestamp > p_since) THEN
    RETURN jsonb_build_object('skip', 'client_wrote_after');
  END IF;
  IF p_since IS NOT NULL AND EXISTS (SELECT 1 FROM public.whatsapp_messages o WHERE o.client_id = p_client AND o.direction = 'outbound'
                                       AND o.delivery_status IN ('delivered', 'read', 'played') AND o.message_timestamp > p_since) THEN
    RETURN jsonb_build_object('skip', 'reached_after');
  END IF;
  -- Ahmed 5 Dec «اهم شي ما يصير تضارب وخاصة اذا هو رسل قبل»: the same offer / text already reached them once → nothing
  IF EXISTS (SELECT 1 FROM public.whatsapp_messages o WHERE o.client_id = p_client AND o.direction = 'outbound'
               AND o.delivery_status IN ('delivered', 'read', 'played')
               AND ((p_property IS NOT NULL AND o.matched_property_id = p_property) OR btrim(coalesce(o.body, '')) = btrim(p_text))) THEN
    RETURN jsonb_build_object('skip', 'already_had_it');
  END IF;
  -- maps and links are given in the office, never by WhatsApp (rulebook 3): lines with a link are dropped
  v_text := btrim(regexp_replace(p_text, '[^\n]*https?://[^\n]*(\n|$)', '', 'g'));
  IF v_text = '' THEN RETURN jsonb_build_object('skip', 'only_links'); END IF;
  IF v_text !~ '^\s*(السلام|مرحب|هلا)' THEN v_text := 'السلام عليكم، معك مكتب أبناء حبيب للعقارات' || chr(10) || v_text; END IF;
  -- an open task of ours for this person: add the text to it
  SELECT t.id, t.wa_text, t.say_text INTO v_open FROM public.crm_day_tasks t
   WHERE t.client_id = p_client AND t.status = 'todo' AND t.source = 'wa_undelivered' ORDER BY t.task_date DESC LIMIT 1;
  IF FOUND THEN
    IF position(btrim(p_text) IN coalesce(v_open.wa_text, '') || coalesce(v_open.say_text, '')) > 0 THEN RETURN jsonb_build_object('skip', 'same_text_open', 'task', v_open.id); END IF;
    IF NOT p_dry THEN
      UPDATE public.crm_day_tasks SET
        wa_text = CASE WHEN wa_text IS NOT NULL THEN wa_text || chr(10) || chr(10) || btrim(p_text) END,
        say_text = CASE WHEN wa_text IS NULL AND say_text IS NOT NULL THEN say_text || chr(10) || chr(10) || btrim(p_text) ELSE say_text END
       WHERE id = v_open.id;
    END IF;
    RETURN jsonb_build_object('added_to', v_open.id);
  END IF;
  -- any other open task for this person (today or later, or yesterday's left over): Maram is already on them
  IF EXISTS (SELECT 1 FROM public.crm_day_tasks t WHERE t.client_id = p_client AND t.status = 'todo' AND t.task_date >= current_date - 1) THEN
    RETURN jsonb_build_object('skip', 'open_task');
  END IF;
  v_date := coalesce(p_date, crm_repair_private.maram_next_workday());
  SELECT p.title INTO v_prop FROM public.properties p WHERE p.id = p_property;
  v_results := CASE WHEN v_mode = 'whatsapp' THEN jsonb_build_array(
      jsonb_build_object('key', 'sent_manual', 'label', '✅ أرسلتها'),
      jsonb_build_object('key', 'no_whatsapp', 'label', '📵 ما عنده واتساب'),
      jsonb_build_object('key', 'not_needed', 'label', '↩️ ما تحتاج (تواصلنا معه)'))
    ELSE jsonb_build_array(
      jsonb_build_object('key', 'answered', 'label', '✅ رد وكلمته'),
      jsonb_build_object('key', 'no_answer', 'label', '📵 ما رد'),
      jsonb_build_object('key', 'not_needed', 'label', '↩️ ما تحتاج (تواصلنا معه)')) END;
  IF p_dry THEN
    RETURN jsonb_build_object('dry', true, 'date', v_date, 'person', c.name, 'text', v_text, 'topic', p_topic);
  END IF;
  SELECT coalesce(max(t.sort), 0) + 10 INTO v_sort FROM public.crm_day_tasks t WHERE t.task_date = v_date AND t.assignee = v_maram;
  INSERT INTO public.crm_day_tasks (company_id, task_date, assignee, sort, priority, kind, time_hint, person_name, phone, title, topic,
                                    last_happened, goal, say_text, wa_text, results, property_label, client_id, conversation_id,
                                    owner_note, status, source, est_minutes)
  VALUES (p_company, v_date, v_maram, v_sort, 'normal', CASE WHEN v_mode = 'whatsapp' THEN 'whatsapp' ELSE 'call' END,
          'أي وقت في الدوام',
          coalesce(nullif(regexp_replace(coalesce(c.name, ''), '\s+', ' ', 'g'), ''), 'زبون'),
          right(regexp_replace(c.phone, '\D', '', 'g'), 8),
          CASE WHEN p_ref ? 'title' THEN p_ref->>'title' WHEN v_mode = 'whatsapp' THEN 'رسالة ما وصلته: أرسليها له من تلفون بركاء'
                      WHEN v_mode = 'call_then_wa' THEN 'رسالة ما وصلته: اتصلي فيه، ولو ما رد أرسليها من تلفون بركاء'
                      ELSE 'رسالة ما وصلته: اتصلي فيه وقولي له' END,
          p_topic, p_happened,
          'توصله الرسالة اللي تحت. اقري آخر المحادثة في تلفون بركاء أول: لو كتب لنا أو أحد رد عليه، لا ترسلين واختاري «ما تحتاج». واتساب يوقف بعض الرسائل الآلية للي ما راسلونا من فترة، بس الرسالة اللي ترسلينها بيدك توصل عادي.',
          CASE WHEN v_mode = 'whatsapp' THEN NULL ELSE v_text END,
          CASE WHEN v_mode = 'call' THEN NULL ELSE v_text END,
          v_results, v_prop, p_client, p_conv, p_note, 'todo', 'wa_undelivered',
          CASE WHEN v_mode = 'whatsapp' THEN 2 ELSE 5 END)
  RETURNING id INTO v_id;
  INSERT INTO public.whatsapp_automation_events (company_id, conversation_id, client_id, action_type, status, applied_at, reason, payload)
  VALUES (p_company, p_conv, p_client, 'wa_undelivered', 'applied', now(), left(coalesce(p_ref->>'why', ''), 200), coalesce(p_ref, '{}'::jsonb) || jsonb_build_object('task_id', v_id));
  RETURN jsonb_build_object('task', v_id, 'date', v_date);
END $$;

CREATE OR REPLACE FUNCTION crm_repair_private.wa_topic(p_kind text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE p_kind
    WHEN 'new_listing' THEN 'عقار جديد نزل عندنا يناسب طلبه'
    WHEN 'new_listing_details' THEN 'تفاصيل العقار الجديد اللي عرضناه عليه'
    WHEN 'owner_docs' THEN 'نذكّر المالك يرسل الكروكي والملكية عشان دراسة السعر'
    WHEN 'property_sold' THEN 'العقار اللي سأل عنه ما عاد متوفر، ونعرض عليه غيره'
    WHEN 'request_followup' THEN 'متابعة طلبه: لين الحين يدور؟'
    WHEN 'lead_followup' THEN 'متابعة طلبه'
    ELSE 'رسالة من المكتب' END
$$;

-- a refused message → Maram task (called by the trigger, and once for the last 30 days)
CREATE OR REPLACE FUNCTION crm_repair_private.wa_undelivered_task(p_message uuid, p_dry boolean DEFAULT false, p_date date DEFAULT NULL, p_text text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE m record; q record; v_code text;
BEGIN
  SELECT * INTO m FROM public.whatsapp_messages WHERE id = p_message;
  IF NOT FOUND OR m.direction <> 'outbound' OR m.delivery_status <> 'failed' THEN RETURN jsonb_build_object('skip', 'not_failed'); END IF;
  SELECT * INTO q FROM public.whatsapp_outreach_queue WHERE meta_message_id = m.whatsapp_message_id LIMIT 1;
  IF q.kind = 'liked_followup' OR q.template_name = 'financing_followup_ar_v1' THEN RETURN jsonb_build_object('skip', 'own_maram_path'); END IF;
  IF EXISTS (SELECT 1 FROM public.whatsapp_automation_events e WHERE e.action_type = 'wa_undelivered' AND e.payload->>'message_id' = p_message::text) THEN
    RETURN jsonb_build_object('skip', 'done_before');
  END IF;
  v_code := m.delivery_error->>'code';
  RETURN crm_repair_private.wa_manual_task(
    m.company_id, m.client_id, m.conversation_id, coalesce(p_text, m.body),
    crm_repair_private.wa_topic(q.kind),
    'النظام أرسل له رسالة آلية ' || to_char(m.message_timestamp AT TIME ZONE 'Asia/Muscat', 'DD/MM') || ' وواتساب ما وصّلها، فهو ما شافها.',
    'واتساب رفض الرسالة الآلية (Meta ' || coalesce(v_code, '?') || ')',
    coalesce(m.matched_property_id, q.property_id),
    jsonb_build_object('why', 'meta_' || coalesce(v_code, 'unknown'), 'message_id', p_message, 'queue_id', q.id, 'kind', q.kind),
    p_date, p_dry, m.message_timestamp);
END $$;

CREATE OR REPLACE FUNCTION crm_repair_private.wa_billing_alert(p_company uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_secret text; v_text text;
BEGIN
  IF EXISTS (SELECT 1 FROM public.whatsapp_automation_events e WHERE e.action_type = 'wa_billing_alert' AND e.created_at > now() - interval '6 hours') THEN RETURN; END IF;
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'crm_reply_agent';
  v_text := '⚠️ واتساب وقف يوصّل رسايل النظام: مشكلة دفع في حساب واتساب للأعمال (Meta 131042)' || chr(10)
         || '💬 الرسايل الآلية وردود العقل ما توصل الزباين لين تتصلح' || chr(10)
         || '👉 المطلوب: business.facebook.com ← الفوترة والمدفوعات ← واتساب: تأكد من البطاقة ودفع المستحق';
  INSERT INTO public.whatsapp_automation_events (company_id, action_type, status, applied_at, reason, payload)
  VALUES (p_company, 'wa_billing_alert', 'applied', now(), 'meta_131042', '{}'::jsonb);
  IF v_secret IS NOT NULL THEN
    PERFORM net.http_post(url := 'https://dmsckqjkcnsfmnzfjczz.supabase.co/functions/v1/whatsapp-owner-hot-alert',
      headers := jsonb_build_object('content-type', 'application/json', 'x-crm-agent', v_secret),
      body := jsonb_build_object('action', 'notify_owner', 'company_id', p_company, 'route_key', 'barka', 'text', v_text,
                                 'event_key', 'wa_billing:' || to_char(now(), 'YYYYMMDDHH24')));
  END IF;
END $$;

CREATE OR REPLACE FUNCTION crm_repair_private.outbound_failed_followup() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_code text := NEW.delivery_error->>'code'; v_err text;
BEGIN
  IF NEW.delivery_status IS DISTINCT FROM 'failed' OR OLD.delivery_status = 'failed' OR NEW.direction <> 'outbound' OR NEW.whatsapp_message_id IS NULL THEN RETURN NULL; END IF;
  v_err := left('meta ' || coalesce(v_code, '?') || coalesce(': ' || (NEW.delivery_error->>'title'), ''), 300);
  UPDATE public.whatsapp_outreach_queue SET status = 'failed', error = v_err WHERE meta_message_id = NEW.whatsapp_message_id AND status = 'sent';
  UPDATE public.whatsapp_visit_followups SET error = v_err, updated_at = now() WHERE meta_message_id = NEW.whatsapp_message_id;
  IF v_code = '131042' THEN PERFORM crm_repair_private.wa_billing_alert(NEW.company_id); END IF;
  IF v_code IN ('131049', '130472') AND coalesce(NEW.channel_source, '') NOT IN ('crm_reply_agent', 'whatsapp_business_app', 'crm')
     AND coalesce(NEW.actor_type, '') = 'automated' THEN
    PERFORM crm_repair_private.wa_undelivered_task(NEW.id);
  END IF;
  RETURN NULL;
EXCEPTION WHEN others THEN
  RAISE WARNING 'SQL220 outbound_failed_followup %: %', NEW.id, SQLERRM;
  RETURN NULL;
END $$;

-- 4) + 5): checked when a row becomes «approved» (the sender only takes approved rows)
CREATE OR REPLACE FUNCTION crm_repair_private.queue_template_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_last_in timestamptz; v_cat text; v_text text; v_r jsonb; v_refused boolean;
BEGIN
  IF NEW.status IS DISTINCT FROM 'approved' OR coalesce(NEW.dry_run, false) OR NEW.client_id IS NULL OR NEW.conversation_id IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'approved' THEN RETURN NEW; END IF;
  IF NEW.kind IN ('branch_transfer', 'owner_key', 'owner_question', 'liked_followup') OR NEW.route_key = 'muscat'
     OR NEW.template_name IS NULL OR NEW.template_name = 'financing_followup_ar_v1' THEN RETURN NEW; END IF;
  SELECT c.last_inbound_at INTO v_last_in FROM public.whatsapp_conversations c WHERE c.id = NEW.conversation_id;
  IF v_last_in > now() - interval '23 hours' THEN RETURN NEW; END IF; -- free text inside the 24 h window, no template
  SELECT upper(r.category) INTO v_cat FROM public.whatsapp_template_registry r WHERE r.route_key = NEW.route_key AND r.template_name = NEW.template_name;
  SELECT string_agg(x, chr(10)) INTO v_text FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(NEW.messages) = 'array' THEN NEW.messages ELSE '[]'::jsonb END) x;

  -- 5) said it did not suit → ask the reason, not «still looking?»
  IF NEW.kind IN ('request_followup', 'lead_followup') AND coalesce(v_text, '') ~ 'لين الحين' THEN
    SELECT EXISTS (SELECT 1 FROM (SELECT i.body FROM public.whatsapp_messages i
                                   WHERE i.conversation_id = NEW.conversation_id AND i.direction = 'inbound' AND i.message_timestamp > now() - interval '30 days'
                                   ORDER BY i.message_timestamp DESC LIMIT 3) x
                    WHERE x.body ~ '(ما|مب|مو|مش|غير)\s*(تناسب|يناسب|ناسب|مناسب)|قررنا\s+\S*\s*ما\s')
      INTO v_refused;
    IF v_refused THEN
      v_r := crm_repair_private.wa_manual_task(NEW.company_id, NEW.client_id, NEW.conversation_id,
        'بخصوص العقار اللي ما ناسبكم، ممكن نعرف إيش اللي ما ناسبكم بالضبط؟ (السعر، الموقع، المساحة، التصميم) عشان ندوّر لكم اللي يناسبكم',
        'قال إن العقار ما ناسبه: نعرف السبب',
        'آخر رسالة منه قال فيها إن العقار ما ناسبه. النظام كان بيرسل له «لين الحين تبحث؟» وانوقف، لأن القاعدة نسأله عن السبب.',
        'متابعة انوقفت: الزبون قال ما ناسبه (SQL220)', NEW.property_id,
        jsonb_build_object('why', 'refused_ask_reason', 'queue_id', NEW.id, 'kind', NEW.kind,
                           'title', 'قال ما ناسبه: اسأليه عن السبب برسالة من تلفون بركاء'));
      NEW.status := 'skipped'; NEW.reason := 'refused_ask_reason'; NEW.error := left(v_r::text, 300);
      RETURN NEW;
    END IF;
  END IF;

  -- 4) a marketing template already refused for this person, no word from them since
  IF v_cat = 'MARKETING' AND EXISTS (
       SELECT 1 FROM public.whatsapp_messages f
        WHERE f.client_id = NEW.client_id AND f.direction = 'outbound' AND f.delivery_status = 'failed'
          AND f.delivery_error->>'code' IN ('131049', '130472') AND f.message_timestamp > now() - interval '30 days'
          AND (v_last_in IS NULL OR v_last_in < f.message_timestamp)) THEN
    v_r := crm_repair_private.wa_manual_task(NEW.company_id, NEW.client_id, NEW.conversation_id, v_text,
      crm_repair_private.wa_topic(NEW.kind),
      'واتساب رفض رسالة آلية قبل لنفس الشخص، فالنظام ما أرسلها وحطها لك.',
      'قالب انوقف: سبق انرفض له قالب (SQL220)', NEW.property_id,
      jsonb_build_object('why', 'template_blocked_manual', 'queue_id', NEW.id, 'kind', NEW.kind));
    NEW.status := 'skipped'; NEW.reason := 'template_blocked_manual'; NEW.error := left(v_r::text, 300);
  END IF;
  RETURN NEW;
EXCEPTION WHEN others THEN
  RAISE WARNING 'SQL220 queue_template_guard %: %', NEW.id, SQLERRM;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION crm_repair_private.wa_status_error(text, int), crm_repair_private.delivery_error_capture(),
  crm_repair_private.wa_manual_task(uuid, uuid, uuid, text, text, text, text, uuid, jsonb, date, boolean, timestamptz),
  crm_repair_private.wa_undelivered_task(uuid, boolean, date, text), crm_repair_private.wa_billing_alert(uuid),
  crm_repair_private.outbound_failed_followup(), crm_repair_private.queue_template_guard() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE TRIGGER a10_delivery_error_capture BEFORE UPDATE OF delivery_status ON public.whatsapp_messages
  FOR EACH ROW WHEN (NEW.delivery_status = 'failed') EXECUTE FUNCTION crm_repair_private.delivery_error_capture();
CREATE OR REPLACE TRIGGER crm_outbound_failed_followup AFTER UPDATE OF delivery_status ON public.whatsapp_messages
  FOR EACH ROW WHEN (NEW.delivery_status = 'failed' AND OLD.delivery_status IS DISTINCT FROM 'failed')
  EXECUTE FUNCTION crm_repair_private.outbound_failed_followup();
CREATE OR REPLACE TRIGGER zz_template_guard BEFORE INSERT OR UPDATE OF status ON public.whatsapp_outreach_queue
  FOR EACH ROW WHEN (NEW.status = 'approved') EXECUTE FUNCTION crm_repair_private.queue_template_guard();

-- Fill in the last 35 days: the error on each failed message, and «failed» on its queue row (no tasks here; the one-off
-- list of who still matters is in db/changes/220-wa-undelivered-oneoff.sql)
UPDATE public.whatsapp_messages m SET delivery_error = coalesce(crm_repair_private.wa_status_error(m.whatsapp_message_id, 35), '{"code":null}'::jsonb)
 WHERE m.direction = 'outbound' AND m.delivery_status = 'failed' AND m.delivery_error IS NULL AND m.whatsapp_message_id IS NOT NULL
   AND m.created_at > now() - interval '35 days';
UPDATE public.whatsapp_outreach_queue q SET status = 'failed',
       error = left('meta ' || coalesce(m.delivery_error->>'code', '?') || coalesce(': ' || (m.delivery_error->>'title'), ''), 300)
  FROM public.whatsapp_messages m
 WHERE m.whatsapp_message_id = q.meta_message_id AND m.delivery_status = 'failed' AND q.status = 'sent';
