-- SQL183 (30 Nov 2026, Ahmed on the gaps meeting: «اللي عجبهم العقار مفترض هنا العقل هو اللي يتابع معاهم … يرتب معاهم انه يجيوا
-- المكتب … وطبعا تجيني رسالة على الواتساب … واذا ما رد هو على الواتساب … كذا ولا كذا لازم مرام تتصل فيهم بعدين … بس اهم شيء يكون
-- موجود الموضوع كامل … عشان مرام تعرف وش تقول لما تتصل»).
-- A buyer whose last visit (last 30 days, status done) was liked / hesitant / wanted to negotiate / left on «followup", and who has
-- no office meeting and no reservation, gets:
--  1. WhatsApp (once per client and property, kind liked_followup), when the chat has been quiet 2 days:
--     property still available → «السلام عليكم، بخصوص {الفيلا في الرميس} اللي شفتها، لين الحين في بالك ؟ / لو ناسبتك نرتب لك جلسة
--     في المكتب نكمل فيها التفاصيل، متى يناسبك ؟» (outside 24 h: template visit_followup_3_ar_v2 «بخصوص زيارتك الاخيرة للعقار هل
--     وصلت لقرار ؟»); property gone → «بخصوص الفيلا اللي سألت عنها في الرميس انحجزت / تحب تشوف خيارات ثانية ؟»
--     (property_booked_options_ar_v1). The reply agent answers what comes back (R136/R137: office invite → «اجتماع:» → Ahmed's
--     WhatsApp alert; «اتصلوا فيني» → «طلب اتصال:» → Ahmed's WhatsApp alert; both already live).
--  2. Maram's call (crm_day_tasks, once per client and visit), with the buyer's whole story: 2 days after step 1 with no answer, or
--     4 days after step 1 with no office meeting even if he answered. Only after the morning list is written (Maram has rows today,
--     or 10 AM), Sat–Thu, at most 6 a day from here. No number other than the listed price in her fields (owner_note has the rest).
-- Never: a chat on hold (Ahmed / negotiation / muted / manual), an open handoff, a client who said no or bought, owners,
-- followup_suppressed, archived, a reservation or lost deal for him, a later visit booked, a «book_meeting» after the visit.
-- p_dry = true returns the list only. Rollback: db/changes/183-liked-visitor-followup.rollback.sql
SET LOCAL lock_timeout = '10s';

CREATE OR REPLACE FUNCTION crm_repair_private.liked_visitor_tick(p_dry boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  r record; v_out jsonb := '[]'::jsonb; v_ids jsonb := '[]'::jsonb; v_secret text;
  v_now_m timestamp := now() AT TIME ZONE 'Asia/Muscat';
  v_today date := (now() AT TIME ZONE 'Asia/Muscat')::date;
  v_hour int := extract(hour FROM now() AT TIME ZONE 'Asia/Muscat');
  v_dow int := extract(dow FROM now() AT TIME ZONE 'Asia/Muscat');
  v_maram uuid := 'cffb3a2a-8412-4505-a2d2-a289c690a644';
  v_maram_ok boolean; v_maram_n int; v_wa_n int := 0;
  v_noun text; v_label text; v_avail boolean; v_service boolean; v_msgs jsonb; v_tpl text; v_params jsonb; v_qid uuid;
  v_story text; v_say text; v_ifthen jsonb; v_results jsonb; v_opinion text; v_sort int;
BEGIN
  IF NOT p_dry AND (v_hour < 9 OR v_hour >= 20 OR v_dow = 5) THEN RETURN jsonb_build_object('skipped', 'hours', 'hour', v_hour); END IF;
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'crm_reply_agent';
  -- Maram's rows go only after the 7:12 list is written (it skips a day that already has her rows) and never on her day off
  v_maram_ok := EXISTS (SELECT 1 FROM public.crm_day_tasks t WHERE t.task_date = v_today AND t.assignee = v_maram AND t.source <> 'liked_followup')
                OR v_hour >= 10;
  SELECT count(*) INTO v_maram_n FROM public.crm_day_tasks t WHERE t.task_date = v_today AND t.source = 'liked_followup';

  FOR r IN
    WITH lastv AS (
      SELECT DISTINCT ON (v.client_id) v.*
        FROM public.viewings v
       WHERE NOT coalesce(v.archived, false) AND v.viewing_date >= v_today - 30
         AND v.status IN ('done', 'completed', 'scheduled', 'confirmed')
       ORDER BY v.client_id, v.viewing_date DESC, v.created_at DESC)
    SELECT v.id AS vid, v.client_id, v.viewing_date, v.liked, v.client_feedback, v.outcome_note, v.pipeline_outcome, v.owner_visit_notes,
           p.id AS pid, p.type, p.area, p.price, p.status AS pst, p.visit_method, coalesce(nullif(p.internal_name, ''), nullif(p.title, ''), p.area) AS pname,
           cl.name AS cname, cl.phone, cl.company_id, cl.payment_method,
           c.id AS conv, c.route_key, c.last_inbound_at, c.last_outbound_at,
           (SELECT max(m.message_timestamp) FROM public.whatsapp_messages m WHERE m.conversation_id = c.id) AS last_msg_at,
           (SELECT coalesce(m.transcript, m.body, '') FROM public.whatsapp_messages m WHERE m.conversation_id = c.id AND m.direction = 'inbound'
             ORDER BY m.message_timestamp DESC LIMIT 1) AS last_in,
           (SELECT coalesce(m.body, '') FROM public.whatsapp_messages m WHERE m.conversation_id = c.id AND m.direction = 'outbound'
             ORDER BY m.message_timestamp DESC LIMIT 1) AS last_ours,
           -- step 1 is done when we sent it, or when the sold notice of this property («انحجزت، تحب تشوف خيارات ثانية ؟») reached him
           (SELECT max(x.at) FROM (
              SELECT e.created_at AS at FROM public.whatsapp_automation_events e WHERE e.client_id = v.client_id AND e.action_type = 'liked_followup'
                 AND e.reason = 'wa' AND e.payload->>'property_id' = p.id::text
              UNION ALL
              SELECT w.sent_at FROM public.whatsapp_outreach_queue w WHERE w.client_id = v.client_id AND w.property_id = p.id
                 AND w.kind = 'property_sold' AND w.status = 'sent' AND w.sent_at > v.viewing_date::timestamp) x) AS wa_at,
           EXISTS (SELECT 1 FROM public.whatsapp_automation_events e WHERE e.client_id = v.client_id AND e.action_type = 'liked_followup'
             AND e.reason = 'maram' AND e.payload->>'viewing_id' = v.id::text) AS maram_done
      FROM lastv v
      JOIN public.properties p ON p.id = v.property_id
      JOIN public.clients cl ON cl.id = v.client_id AND NOT coalesce(cl.archived, false) AND NOT coalesce(cl.followup_suppressed, false)
      LEFT JOIN LATERAL (SELECT c.* FROM public.whatsapp_conversations c WHERE c.client_id = v.client_id AND c.ignored_at IS NULL
                          ORDER BY c.last_inbound_at DESC NULLS LAST LIMIT 1) c ON true
     WHERE v.status IN ('done', 'completed')
       AND (v.liked OR v.client_feedback IN ('liked', 'hesitant', 'wants_negotiate') OR v.pipeline_outcome IN ('followup', 'negotiation'))
       AND coalesce(v.client_feedback, '') <> 'disliked' AND v.liked IS DISTINCT FROM false
       AND coalesce(cl.name, '') !~ 'مطاعني'
       AND NOT EXISTS (SELECT 1 FROM public.properties x WHERE x.owner_client_id = v.client_id)
       -- a reservation / purchase of his own stops it; a deal «lost» stops it only when the client dropped it on this property (the
       -- automatic «تلقائي: العقار انباع / انسحب…» closes the deal of every other visitor, and those are the buyers we want back)
       AND NOT EXISTS (SELECT 1 FROM public.deals d WHERE d.client_id = v.client_id AND d.merged_into_deal_id IS NULL AND d.reservation_cancelled_at IS NULL
                        AND (d.reservation_confirmed_at IS NOT NULL OR d.stage IN ('deposit', 'awaiting_finance', 'finance_approved', 'awaiting_clearance',
                             'ownership_transfer', 'closed', 'commission_collected')
                             OR (d.stage = 'lost' AND d.property_id = v.property_id AND coalesce(d.lost_reason_note, '') !~ '^\s*تلقائي')))
       AND (c.id IS NULL OR (public.crm_chat_hold(c.id) IS NULL AND NOT coalesce(c.agent_muted, false) AND NOT coalesce(c.human_handoff_required, false)))
       AND NOT EXISTS (SELECT 1 FROM public.whatsapp_reply_drafts d WHERE d.conversation_id = c.id AND d.analysis->>'action' = 'book_meeting'
                        AND d.created_at > v.viewing_date::timestamp)
     ORDER BY v.liked DESC NULLS LAST, v.viewing_date DESC
  LOOP
    -- said no / bought / not interested in his last words
    CONTINUE WHEN coalesce(r.last_in, '') ~ '(لا\s*شكر|ما\s*(ابي|أبي|ابغى|ابغي|اريد|أريد)|(مب|مو|غير|ما\s*نيب)\s*مهتم|اشتريت|حصلت\s*(بيت|فيل|شي)|ما\s*(يناسبني|تناسبني|ناسبني|ناسبتني|عجبني|عجبتني)|ميزانيتي\s*ما|خلاص\s*(لقيت|حصلت))';
    v_noun := CASE WHEN r.type IN ('villa', 'twin_villa', 'townhouse') THEN 'الفيلا' WHEN r.type = 'house' THEN 'البيت' WHEN r.type = 'apartment' THEN 'الشقة'
                   WHEN r.type = 'chalet' THEN 'الشاليه' WHEN r.type = 'resthouse' THEN 'الاستراحة' WHEN r.type = 'farm' THEN 'المزرعة' ELSE 'العقار' END;
    v_avail := r.pst = 'available';
    v_label := v_noun || ' في ' || coalesce(nullif(r.area, ''), 'المنطقة') || CASE WHEN v_avail AND r.price >= 1000 THEN ' بـ ' || round(r.price / 1000.0)::int || ' الف' ELSE '' END;

    -- 1. WhatsApp, once per client and property; chat quiet 2 days (nothing from either side)
    IF r.conv IS NOT NULL AND r.wa_at IS NULL AND coalesce(r.last_msg_at, '-infinity') < now() - interval '2 days'
       AND v_wa_n < 8
       AND NOT EXISTS (SELECT 1 FROM public.whatsapp_outreach_queue w WHERE w.kind = 'liked_followup' AND w.client_id = r.client_id AND w.property_id = r.pid)
       AND NOT EXISTS (SELECT 1 FROM public.whatsapp_outreach_queue w WHERE w.conversation_id = r.conv AND w.status IN ('approved', 'pending', 'sent')
                        AND w.created_at > now() - interval '48 hours') THEN
      v_service := r.last_inbound_at > now() - interval '20 hours';
      IF v_avail THEN
        v_msgs := jsonb_build_array('السلام عليكم، بخصوص ' || v_label || ' اللي شفتها، لين الحين في بالك ؟' || E'\n'
                    || 'لو ' || CASE WHEN v_noun IN ('البيت', 'الشاليه', 'العقار') THEN 'ناسبك' ELSE 'ناسبتك' END
                    || ' نرتب لك جلسة في المكتب نكمل فيها التفاصيل، متى يناسبك ؟');
        v_tpl := 'visit_followup_3_ar_v2'; v_params := '[]'::jsonb;
        IF NOT v_service THEN v_msgs := jsonb_build_array('بخصوص زيارتك الاخيرة للعقار هل وصلت لقرار ؟'); END IF;
      ELSE
        -- reserved / sold → «انحجزت»; withdrawn or archived → «ما عادت متوفرة»
        v_params := jsonb_build_array(v_noun, 'في ' || coalesce(nullif(r.area, ''), 'المنطقة') || CASE
                      WHEN r.pst IN ('reserved', 'sold', 'rented') THEN CASE WHEN v_noun IN ('البيت', 'الشاليه', 'العقار') THEN ' انحجز' ELSE ' انحجزت' END
                      ELSE CASE WHEN v_noun IN ('البيت', 'الشاليه', 'العقار') THEN ' ما عاد متوفر' ELSE ' ما عادت متوفرة' END END);
        v_msgs := jsonb_build_array('بخصوص ' || v_noun || ' اللي سألت عنها ' || (v_params->>1), 'تحب تشوف خيارات ثانية ؟');
        v_tpl := 'property_booked_options_ar_v1';
      END IF;
      v_out := v_out || jsonb_build_object('step', 'wa', 'client', r.cname, 'phone', r.phone, 'property', r.pname, 'visit', r.viewing_date, 'service', v_service, 'messages', v_msgs);
      v_wa_n := v_wa_n + 1;
      IF NOT p_dry THEN
        INSERT INTO public.whatsapp_automation_events (company_id, conversation_id, client_id, action_type, status, applied_at, reason, payload)
        VALUES (r.company_id, r.conv, r.client_id, 'liked_followup', 'applied', now(), 'wa', jsonb_build_object('property_id', r.pid, 'viewing_id', r.vid));
        INSERT INTO public.whatsapp_outreach_queue (company_id, kind, property_id, client_id, conversation_id, route_key, step, status,
                                                    approved_at, scheduled_for, template_name, template_params, messages, summary, auto_ok, dry_run, reason)
        VALUES (r.company_id, 'liked_followup', r.pid, r.client_id, r.conv, r.route_key, 'a', 'approved', now(), now(), v_tpl, v_params, v_msgs,
                'متابعة زائر عجبه العقار: ' || v_label, true, false, 'liked_followup:' || r.vid)
        RETURNING id INTO v_qid;
        v_ids := v_ids || to_jsonb(v_qid);
      END IF;
      CONTINUE;
    END IF;

    -- 2. Maram's call with the story: no WhatsApp at all, or 2 days after step 1 unanswered, or 4 days after step 1 with no meeting
    CONTINUE WHEN r.maram_done OR NOT v_maram_ok OR v_maram_n >= 6;
    CONTINUE WHEN NOT (r.conv IS NULL
                       OR (r.wa_at IS NOT NULL AND r.wa_at < now() - interval '2 days' AND coalesce(r.last_inbound_at, '-infinity') < r.wa_at)
                       OR (r.wa_at IS NOT NULL AND r.wa_at < now() - interval '4 days'));
    CONTINUE WHEN r.phone IS NULL;
    -- the client is not already on today's list (by client or by number)
    CONTINUE WHEN EXISTS (SELECT 1 FROM public.crm_day_tasks t WHERE t.task_date = v_today
                           AND (t.client_id = r.client_id OR right(regexp_replace(coalesce(t.phone, ''), '\D', '', 'g'), 8) = right(regexp_replace(r.phone, '\D', '', 'g'), 8)));
    -- the visit opinion without figures (numbers go to owner_note only)
    v_opinion := nullif(rtrim(regexp_replace(coalesce(nullif(r.outcome_note, ''), CASE r.client_feedback WHEN 'liked' THEN 'قال إنه عجبه' WHEN 'hesitant' THEN 'متردد'
                   WHEN 'wants_negotiate' THEN 'يبي يتفاوض على السعر' ELSE r.client_feedback END, ''), '[0-9٠-٩][0-9٠-٩,.]*', '…', 'g'), ' .،'), '');
    v_story := 'زار ' || r.pname || ' يوم ' || to_char(r.viewing_date, 'DD/MM') || '.'
      || coalesce(' رأيه بعد الزيارة: ' || v_opinion || '.', '')
      || CASE WHEN r.pst IN ('reserved', 'sold', 'rented') THEN ' العقار انحجز بعدها.' WHEN NOT v_avail THEN ' العقار ما عاد متوفر.' ELSE '' END
      || CASE WHEN r.wa_at IS NOT NULL THEN ' العقل كتب له واتساب ' || to_char(r.wa_at AT TIME ZONE 'Asia/Muscat', 'DD/MM')
              || CASE WHEN coalesce(r.last_inbound_at, '-infinity') < r.wa_at THEN ' وما رد.' ELSE ' ورد، بس ما انحجز له موعد في المكتب.' END
              ELSE ' ما عنده محادثة واتساب.' END
      || CASE WHEN r.last_in IS NOT NULL AND r.last_in <> '' THEN ' آخر كلامه (' || to_char(r.last_inbound_at AT TIME ZONE 'Asia/Muscat', 'DD/MM')
              || '): «' || left(regexp_replace(regexp_replace(r.last_in, '\s+', ' ', 'g'), '[0-9٠-٩]{3,}', '…', 'g'), 140) || '».' ELSE '' END
      || CASE WHEN r.payment_method IS NOT NULL THEN ' طريقة الدفع: ' || CASE r.payment_method WHEN 'cash' THEN 'كاش' WHEN 'bank' THEN 'بنك' WHEN 'finance' THEN 'تمويل' ELSE r.payment_method END || '.' ELSE '' END;
    IF v_avail THEN
      v_say := 'السلام عليكم، معك مرام من أبناء حبيب للعقارات. بخصوص ' || v_label || ' اللي شفتها يوم ' || to_char(r.viewing_date, 'DD/MM') || '، حبينا نطمّن: لين الحين في بالك؟';
      v_ifthen := jsonb_build_array(
        jsonb_build_object('if', 'لو قال ناسبته ويبي يكمل', 'then', 'اسأليه كاش ولا بنك، وقولي: أحسن شي نجلس في المكتب ونكمل التفاصيل، متى يناسبك تمر علينا ؟ وثبتي الموعد بزر الموعد'),
        jsonb_build_object('if', 'لو سأل آخر سعر', 'then', 'قولي: بالنسبة للسعر نتكلم فيه في المكتب، متى يناسبك تمر علينا ؟'),
        jsonb_build_object('if', 'لو يبي يشوفها مرة ثانية', 'then', 'قولي حياك أي يوم على راحتك، والعقل يرسل لك اللوكيشن على الواتساب'),
        jsonb_build_object('if', 'لو قال ما ناسبته', 'then', 'اسأليه ليش بالضبط (السعر، المنطقة، الغرف…) وإيش اللي يدور عليه، واكتبيه'));
    ELSE
      v_say := 'السلام عليكم، معك مرام من أبناء حبيب للعقارات. ' || v_noun || ' اللي شفتها في ' || coalesce(nullif(r.area, ''), 'المنطقة')
        || CASE WHEN r.pst IN ('reserved', 'sold', 'rented') THEN ' انحجزت' ELSE ' ما عادت متوفرة' END || '، بس حبينا نسألك: لين الحين تدور على ' || CASE WHEN v_noun = 'الفيلا' THEN 'فيلا' WHEN v_noun = 'البيت' THEN 'بيت' WHEN v_noun = 'الشقة' THEN 'شقة' ELSE 'عقار' END || '؟';
      v_ifthen := jsonb_build_array(
        jsonb_build_object('if', 'لو قال لين الحين يدور', 'then', 'اسأليه المنطقة وعدد الغرف وكم الميزانية، وكاش ولا بنك، واكتبيها. العقل يرسل له أول ما ينزل عقار يناسبه'),
        jsonb_build_object('if', 'لو قال يبي يشوف المتوفر الحين', 'then', 'قولي بنرسل لك المتوفر على الواتساب، واكتبي إيش يبي بالضبط'),
        jsonb_build_object('if', 'لو قال حصل أو ما يبي', 'then', 'اشكريه واكتبي النتيجة'));
    END IF;
    v_results := jsonb_build_array(
      jsonb_build_object('key', 'office', 'label', '📅 حددنا موعد (وين ومتى)', 'hot', true),
      jsonb_build_object('key', 'info', 'label', '📝 رأيه أو طلبه (اكتبيه)'),
      jsonb_build_object('key', 'later', 'label', '⏳ يفكر أو يتصل بعدين'),
      jsonb_build_object('key', 'no', 'label', '❌ ما يبي'),
      jsonb_build_object('key', 'no_answer', 'label', '📵 ما رد'));
    v_out := v_out || jsonb_build_object('step', 'maram', 'client', r.cname, 'phone', r.phone, 'property', r.pname, 'visit', r.viewing_date, 'story', v_story);
    v_maram_n := v_maram_n + 1;
    IF NOT p_dry THEN
      SELECT coalesce(max(t.sort), 0) + 10 INTO v_sort FROM public.crm_day_tasks t WHERE t.task_date = v_today AND t.assignee = v_maram;
      INSERT INTO public.crm_day_tasks (company_id, task_date, assignee, sort, priority, kind, time_hint, person_name, phone, title, topic,
                                        last_happened, goal, say_text, if_then, wa_text, results, property_label, client_id, conversation_id,
                                        owner_note, status, source)
      VALUES (r.company_id, v_today, v_maram, v_sort, CASE WHEN v_avail THEN 'hot' ELSE 'normal' END, 'call', 'اليوم (لو ما رد: بعد العصر)',
              coalesce(nullif(r.cname, ''), 'زائر') , right(regexp_replace(r.phone, '\D', '', 'g'), 8),
              CASE WHEN v_avail THEN 'عجبه العقار وما كمل: اتصلي فيه وعزميه المكتب' ELSE 'عجبه العقار وراح: اسأليه لين الحين يدور؟' END,
              v_label, v_story,
              CASE WHEN v_avail THEN 'تعرفين وين وصل قراره، ولو ناسبته تثبتين له موعد في المكتب (وتكونين موجودة).' ELSE 'تعرفين إذا لين الحين يدور وإيش يبي بالضبط (المنطقة والغرف والميزانية وكاش ولا بنك).' END,
              v_say, v_ifthen, NULL, v_results, r.pname, r.client_id, r.conv,
              nullif(concat_ws(' · ', 'السعر المعروض ' || r.price, 'ملاحظة الزيارة: ' || nullif(r.outcome_note, ''), 'ملاحظاتك: ' || nullif(r.owner_visit_notes, '')), ''),
              'todo', 'liked_followup');
      INSERT INTO public.whatsapp_automation_events (company_id, conversation_id, client_id, action_type, status, applied_at, reason, payload)
      VALUES (r.company_id, r.conv, r.client_id, 'liked_followup', 'applied', now(), 'maram', jsonb_build_object('property_id', r.pid, 'viewing_id', r.vid));
    END IF;
  END LOOP;
  IF NOT p_dry AND jsonb_array_length(v_ids) > 0 THEN
    PERFORM net.http_post(url := 'https://dmsckqjkcnsfmnzfjczz.supabase.co/functions/v1/whatsapp-outreach',
      headers := jsonb_build_object('content-type', 'application/json', 'x-crm-agent', v_secret),
      body := jsonb_build_object('action', 'send_approved', 'ids', v_ids));
  END IF;
  RETURN jsonb_build_object('dry', p_dry, 'hour', v_hour, 'maram_ok', v_maram_ok, 'cases', v_out);
END $function$;
REVOKE ALL ON FUNCTION crm_repair_private.liked_visitor_tick(boolean) FROM PUBLIC, anon, authenticated;

SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'liked_visitor_tick';
-- :23 and :53, 9:23 AM to 7:53 PM Muscat (05:23–15:53 UTC)
SELECT cron.schedule('liked_visitor_tick', '23,53 5-15 * * *', $c$ select crm_repair_private.liked_visitor_tick(); $c$);
