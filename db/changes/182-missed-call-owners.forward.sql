-- SQL182 (30 Nov 2026, Ahmed: «إذا المالك اتصل … أفضل تخلي المالك من ضمن هذا … يرسل على الواتساب مرة واحدة … أو حتى يجيني أنا
-- تنبيه … ترسل لي حتى رقمه وتقول لي إن أتواصل مع المالك … والمالك لما يكون يتصل … ورجع اتصل مرة ثانية يكون يوصلني» and «الموظفة ما
-- مداومة اليوم … إيش الحل … عشان ما نخسرهم»). The missed-call receptionist (SQL167/SQL172), three gaps closed:
--  1. Owners. A caller whose number is the owner of a listed property (available / reserved) or of an open owner offer from the
--     last 60 days is an owner. Before: an owner whose chat is muted (the agent stays out of owner chats) or held got NOTHING (no
--     WhatsApp, no alert, only a call-back task for Maram). Now: he gets the same «شفنا اتصالك» WhatsApp whatever the hold (still
--     once per 12 h, and not while he is writing with us), Ahmed gets an alert with the owner's name, number and property, and
--     Maram gets no call-back task for him (owner talks are Ahmed's).
--  2. An owner who calls again: a second ring within 30 minutes (merged into one row) or a new call within 3 hours of the last one
--     sends Ahmed «🔁 المالك رجع اتصل مرة ثانية» at once, once per row.
--  3. A buyer in a chat Ahmed is negotiating in still gets no WhatsApp (as before), but Ahmed now gets the alert instead of silence.
--  4. Maram away: from 9:30 AM, when the line's employee has not opened the CRM today (no session refresh, no day task started),
--     each open call-back of today goes to Ahmed's WhatsApp once (also those made at 8 AM), so nobody waits for one that won't come.
--  5. An owner who writes after the missed-call WhatsApp (his chat is muted, the agent stays out): Ahmed gets his first words once
--     (cron missed_call_owner_replies every 10 min, 7 AM - 10 PM).
-- Not the reply agent. Nothing is deleted. Rollback: db/changes/182-missed-call-owners.rollback.sql
SET LOCAL lock_timeout = '10s';

ALTER TABLE public.crm_missed_calls ADD COLUMN IF NOT EXISTS owner_label text;
ALTER TABLE public.crm_missed_calls ADD COLUMN IF NOT EXISTS repeat_alert_at timestamptz;
ALTER TABLE public.crm_missed_calls ADD COLUMN IF NOT EXISTS away_alert_at timestamptz;
ALTER TABLE public.crm_missed_calls ADD COLUMN IF NOT EXISTS owner_reply_alert_at timestamptz;

-- «ناصر المشيفري · فيلا الرميس 64 ناصر (الصغيرة) / فيلا الرميس 72 ناصر (الكبيرة)» for an owner's number, else null
CREATE OR REPLACE FUNCTION crm_repair_private.missed_call_owner_label(p_company uuid, p_phone text)
 RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $f$
  WITH listed AS (
    SELECT coalesce(nullif(o.name, ''), nullif(oc.name, '')) AS who, coalesce(nullif(p.internal_name, ''), nullif(p.title, ''), nullif(p.area, '')) AS what, 1 AS rk, p.updated_at AS at
      FROM public.properties p
      LEFT JOIN public.owners o ON o.id = p.owner_id
      LEFT JOIN public.clients oc ON oc.id = p.owner_client_id
     WHERE p.company_id = p_company AND NOT coalesce(p.archived, false) AND p.status IN ('available', 'reserved')
       AND (public.normalize_crm_phone(o.phone) = p_phone OR oc.phone_normalized = p_phone)
  ), offers AS (
    SELECT nullif(c.name, '') AS who,
           CASE l.kind WHEN 'villa' THEN 'فيلا' WHEN 'land' THEN 'أرض' WHEN 'house' THEN 'بيت' WHEN 'building' THEN 'بناية'
                       WHEN 'apartment' THEN 'شقة' WHEN 'shop' THEN 'محل' WHEN 'resthouse' THEN 'استراحة' ELSE coalesce(l.kind, 'عقار') END
             || coalesce(' ' || nullif(l.area, ''), '') AS what, 2 AS rk, l.updated_at AS at
      FROM public.owner_leads l JOIN public.clients c ON c.id = l.client_id
     WHERE l.company_id = p_company AND c.phone_normalized = p_phone AND l.created_at > now() - interval '60 days'
       AND l.status IN ('open', 'studied')
       -- (offices and brokers post offers too: they stay ordinary callers)
       AND coalesce(c.name, '') !~ '(عقار|مكتب|تسويق|تطوير|للعقارات|Group|T&T)'
  ), x AS (SELECT * FROM listed UNION ALL SELECT * FROM offers)
  SELECT CASE WHEN count(*) = 0 THEN NULL ELSE
    coalesce((array_agg(who ORDER BY rk, at DESC) FILTER (WHERE who IS NOT NULL AND who ~ '[ء-يA-Za-z]{2}'))[1], 'مالك')
    || ' · ' || coalesce(array_to_string((array_agg(DISTINCT what) FILTER (WHERE what IS NOT NULL))[1:3], ' / '), 'عقار')
    || CASE WHEN bool_and(rk = 2) THEN ' (عرض جديد)' ELSE '' END END
    FROM x
$f$;
REVOKE ALL ON FUNCTION crm_repair_private.missed_call_owner_label(uuid, text) FROM PUBLIC, anon, authenticated;

-- one alert to Ahmed's WhatsApp from the line (the same path as the other owner alerts)
CREATE OR REPLACE FUNCTION crm_repair_private.missed_call_notify(p_company uuid, p_line text, p_text text, p_key text)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $f$
BEGIN
  PERFORM net.http_post(url := 'https://dmsckqjkcnsfmnzfjczz.supabase.co/functions/v1/whatsapp-owner-hot-alert',
    headers := jsonb_build_object('content-type', 'application/json', 'x-crm-agent', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'crm_reply_agent')),
    body := jsonb_build_object('action', 'notify_owner', 'company_id', p_company, 'route_key', CASE WHEN p_line IN ('barka', 'muscat') THEN p_line ELSE 'barka' END,
                               'text', p_text, 'event_key', p_key),
    timeout_milliseconds := 30000);
END $f$;
REVOKE ALL ON FUNCTION crm_repair_private.missed_call_notify(uuid, text, text, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.crm_missed_call_plan(p_key text, p_number text, p_ping boolean DEFAULT false)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  d record; v_phone text; v_wa text; v_now timestamptz := now(); v_row public.crm_missed_calls%ROWTYPE;
  v_client record; v_conv record; v_line text; v_hot text; v_hold text; v_auto boolean; v_status text; v_reason text;
  v_service boolean; v_tpl boolean; v_tplname text; v_route record; v_vis record; v_owner text; v_prev timestamptz;
BEGIN
  SELECT * INTO d FROM crm_repair_private.missed_call_devices WHERE key_hash = encode(sha256(convert_to(coalesce(p_key, ''), 'UTF8')), 'hex');
  IF d.device IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'bad_key'); END IF;
  UPDATE crm_repair_private.missed_call_devices SET last_seen_at = v_now, last_ping_at = CASE WHEN p_ping THEN v_now ELSE last_ping_at END WHERE device = d.device;
  IF p_ping THEN RETURN jsonb_build_object('ok', true, 'ping', true, 'device', d.device); END IF;

  v_phone := public.normalize_crm_phone(p_number);
  IF v_phone IS NULL THEN RETURN jsonb_build_object('ok', true, 'ignored', 'hidden_or_bad_number'); END IF;
  v_wa := ltrim(v_phone, '+');
  -- our own lines and our own people are not customers
  IF EXISTS (SELECT 1 FROM public.company_lead_routes r WHERE r.company_id = d.company_id AND public.normalize_crm_phone(r.whatsapp_number) = v_phone)
     OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.company_id = d.company_id AND public.normalize_crm_phone(p.phone) = v_phone)
     OR EXISTS (SELECT 1 FROM public.whatsapp_automation_runtime r WHERE r.company_id = d.company_id AND public.normalize_crm_phone(r.approver_phone) = v_phone) THEN
    RETURN jsonb_build_object('ok', true, 'ignored', 'our_number');
  END IF;

  -- several rings of one number within 30 minutes are one missed call; an owner ringing again tells Ahmed at once (SQL182)
  SELECT * INTO v_row FROM public.crm_missed_calls m
   WHERE m.company_id = d.company_id AND m.caller_phone = v_phone AND m.last_call_at > v_now - interval '30 minutes'
   ORDER BY m.last_call_at DESC LIMIT 1 FOR UPDATE;
  IF v_row.id IS NOT NULL THEN
    UPDATE public.crm_missed_calls SET calls = calls + 1, last_call_at = v_now,
           repeat_alert_at = CASE WHEN owner_label IS NOT NULL AND repeat_alert_at IS NULL THEN v_now ELSE repeat_alert_at END
     WHERE id = v_row.id;
    IF v_row.owner_label IS NOT NULL AND v_row.repeat_alert_at IS NULL THEN
      PERFORM crm_repair_private.missed_call_notify(d.company_id, v_row.line,
        '🔁 المالك رجع اتصل مرة ثانية الحين (رقم ' || CASE v_row.line WHEN 'barka' THEN 'بركاء' ELSE 'مسقط' END || ')'
        || E'\n' || v_row.owner_label || E'\nالرقم: ' || v_phone || E'\nاتصل فيه من تلفونك\nhttps://wa.me/' || v_wa,
        'missed_call_repeat:' || v_row.id);
    END IF;
    RETURN jsonb_build_object('ok', true, 'merged', true, 'id', v_row.id, 'owner', v_row.owner_label IS NOT NULL);
  END IF;

  SELECT c.id, c.name INTO v_client FROM public.clients c
   WHERE c.company_id = d.company_id AND c.phone_normalized = v_phone AND NOT coalesce(c.archived, false)
   ORDER BY c.last_contact_at DESC NULLS LAST LIMIT 1;
  v_owner := crm_repair_private.missed_call_owner_label(d.company_id, v_phone);

  -- the line the message goes from: the office phone that rang; for Ahmed's own phone (forwarded calls) the line of the caller's
  -- latest chat, else Barka
  v_line := d.line;
  IF d.device = 'ahmed' THEN
    SELECT w.route_key INTO v_line FROM public.whatsapp_conversations w
     WHERE w.company_id = d.company_id AND w.customer_wa_id = v_wa AND w.route_key IN ('barka', 'muscat')
     ORDER BY w.last_message_at DESC NULLS LAST LIMIT 1;
    v_line := coalesce(v_line, 'barka');
  END IF;
  SELECT r.meta_phone_number_id, r.assigned_to, r.whatsapp_number INTO v_route FROM public.company_lead_routes r
   WHERE r.company_id = d.company_id AND r.route_key = v_line AND r.is_active;
  SELECT w.id, w.last_inbound_at, w.client_id INTO v_conv FROM public.whatsapp_conversations w
   WHERE w.company_id = d.company_id AND w.meta_phone_number_id = v_route.meta_phone_number_id AND w.customer_wa_id = v_wa;

  -- why Ahmed must hear about it now, even after 8 PM
  SELECT v.viewing_time, coalesce(p.title, p.area, '') AS what INTO v_vis
    FROM public.viewings v LEFT JOIN public.properties p ON p.id = v.property_id
   WHERE v.company_id = d.company_id AND v.client_id = coalesce(v_client.id, v_conv.client_id)
     AND v.viewing_date = (v_now AT TIME ZONE 'Asia/Muscat')::date AND v.status = 'scheduled' AND NOT coalesce(v.archived, false)
     AND (v.viewing_time IS NULL OR v.viewing_time BETWEEN ((v_now AT TIME ZONE 'Asia/Muscat') - interval '3 hours')::time AND ((v_now AT TIME ZONE 'Asia/Muscat') + interval '3 hours')::time
          OR (v_now AT TIME ZONE 'Asia/Muscat')::time < '03:00' OR (v_now AT TIME ZONE 'Asia/Muscat')::time > '21:00')
   ORDER BY v.viewing_time NULLS LAST LIMIT 1;
  IF FOUND THEN
    v_hot := 'عنده معاينة اليوم' || coalesce(' الساعة ' || to_char(v_vis.viewing_time, 'HH12:MI'), '') || CASE WHEN v_vis.what <> '' THEN ' (' || v_vis.what || ')' ELSE '' END;
  ELSIF EXISTS (SELECT 1 FROM public.whatsapp_messages m JOIN public.whatsapp_conversations w ON w.id = m.conversation_id
                 WHERE w.company_id = d.company_id AND w.customer_wa_id = v_wa AND m.direction = 'inbound'
                   AND m.message_timestamp > v_now - interval '3 hours'
                   AND crm_repair_private.missed_call_at_property(coalesce(m.body, '') || ' ' || coalesce(m.transcript, ''))) THEN
    v_hot := 'كتب إنه عند العقار';
  END IF;

  -- SQL182: an owner always reaches Ahmed, with his name and property, and «again» when he called in the last 3 hours
  IF v_owner IS NOT NULL THEN
    SELECT max(m.last_call_at) INTO v_prev FROM public.crm_missed_calls m
     WHERE m.company_id = d.company_id AND m.caller_phone = v_phone AND m.last_call_at > v_now - interval '3 hours';
    v_hot := CASE WHEN v_prev IS NOT NULL THEN '🔁 رجع اتصل مرة ثانية (قبل ' || greatest(1, round(extract(epoch FROM v_now - v_prev) / 60))::int || ' دقيقة) · ' ELSE '' END
      || 'مالك: ' || v_owner || coalesce(' · ' || v_hot, '')
      || CASE WHEN crm_repair_private.missed_call_period(v_now) = 'evening' THEN E'\nالاتصال تحول لك، إذا ما رديت عليه اتصل فيه من تلفونك' ELSE E'\nاتصل فيه من تلفونك' END;
  END IF;

  -- the WhatsApp to the caller
  SELECT coalesce(bool_or(r.missed_call_auto), false) INTO v_auto FROM public.whatsapp_automation_runtime r WHERE r.company_id = d.company_id;
  v_hold := CASE WHEN v_conv.id IS NOT NULL THEN public.crm_chat_hold(v_conv.id) END;
  v_service := v_conv.last_inbound_at IS NOT NULL AND v_conv.last_inbound_at > v_now - interval '23 hours';
  -- 4-8 PM the office phone rings 10 seconds and then goes to Ahmed (iPhone: it cannot tell us which calls he missed), so every
  -- evening caller gets the wording that fits whether Ahmed answered or not
  v_tplname := CASE WHEN crm_repair_private.missed_call_period(v_now) = 'evening' THEN 'missed_call_evening_ar_v1' ELSE 'missed_call_ar_v1' END;
  v_tpl := EXISTS (SELECT 1 FROM public.whatsapp_template_registry t WHERE t.company_id = d.company_id AND t.route_key = v_line
                    AND t.template_name = v_tplname AND upper(t.status) = 'APPROVED');
  IF EXISTS (SELECT 1 FROM public.crm_missed_calls m WHERE m.company_id = d.company_id AND m.caller_phone = v_phone
              AND m.wa_status IN ('sent', 'dry_run') AND m.wa_at > v_now - interval '12 hours') THEN
    v_status := 'skipped'; v_reason := 'got_one_in_12h';
  ELSIF EXISTS (SELECT 1 FROM public.whatsapp_conversations w2 WHERE w2.company_id = d.company_id AND w2.customer_wa_id = v_wa
                  AND greatest(coalesce(w2.last_inbound_at, '-infinity'), coalesce(w2.last_outbound_at, '-infinity')) > v_now - interval '30 minutes') THEN
    -- SQL172: he is writing with us right now (99685443, 28 Nov): the «اكتب لنا موضوعك» line would only interrupt
    v_status := 'skipped'; v_reason := 'chat_active';
  ELSIF v_hold IN ('negotiation', 'muted') AND v_owner IS NULL THEN
    -- SQL182: a buyer Ahmed is negotiating with gets no automatic line, but Ahmed hears about the call
    v_status := 'skipped'; v_reason := 'chat_held_' || v_hold;
    IF v_hold = 'negotiation' AND v_hot IS NULL THEN v_hot := 'محادثته موقوفة عندك (تفاوض)، فما وصلته رسالة'; END IF;
  ELSIF v_route.meta_phone_number_id IS NULL THEN
    v_status := 'failed'; v_reason := 'line_not_ready';
  ELSIF NOT v_auto THEN
    v_status := 'dry_run'; v_reason := CASE WHEN v_service THEN 'would_send_text' WHEN v_tpl THEN 'would_send_template' ELSE 'template_not_approved_yet' END;
  ELSIF NOT v_service AND NOT v_tpl THEN
    v_status := 'failed'; v_reason := 'template_not_approved_yet';
  ELSE
    v_status := 'pending';
  END IF;

  INSERT INTO public.crm_missed_calls (company_id, device, line, caller_phone, called_at, last_call_at, period, client_id, conversation_id,
                                       wa_status, wa_reason, wa_mode, wa_at, hot_reason, owner_label, repeat_alert_at)
  VALUES (d.company_id, d.device, v_line, v_phone, v_now, v_now, crm_repair_private.missed_call_period(v_now), coalesce(v_client.id, v_conv.client_id), v_conv.id,
          v_status, v_reason, CASE WHEN v_service THEN 'text' ELSE 'template' END, CASE WHEN v_status = 'dry_run' THEN v_now END, v_hot, v_owner,
          CASE WHEN v_owner IS NOT NULL AND v_prev IS NOT NULL THEN v_now END)
  RETURNING * INTO v_row;

  RETURN jsonb_build_object('ok', true, 'id', v_row.id, 'company_id', d.company_id, 'device', d.device, 'line', v_line, 'phone', v_phone, 'wa', v_wa,
    'client_id', v_row.client_id, 'client_name', CASE WHEN v_owner IS NOT NULL THEN 'مالك' ELSE v_client.name END, 'conversation_id', v_conv.id, 'assigned_to', v_route.assigned_to,
    'meta_phone_number_id', v_route.meta_phone_number_id, 'inbound_number', v_route.whatsapp_number, 'period', v_row.period,
    'send', v_status = 'pending', 'mode', v_row.wa_mode, 'template', v_tplname, 'wa_status', v_status, 'wa_reason', v_reason, 'hot', v_hot,
    'owner', v_owner IS NOT NULL);
END $function$;
REVOKE ALL ON FUNCTION public.crm_missed_call_plan(text, text, boolean) FROM PUBLIC, anon, authenticated;

-- is the line's employee at work today: opened the CRM today (session refreshed) or started a day task today
CREATE OR REPLACE FUNCTION crm_repair_private.staff_at_work_today(p_user uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $f$
  SELECT p_user IS NULL
      OR EXISTS (SELECT 1 FROM auth.sessions s WHERE s.user_id = p_user
                  AND ((coalesce(s.refreshed_at AT TIME ZONE 'UTC', s.updated_at, s.created_at)) AT TIME ZONE 'Asia/Muscat')::date = (now() AT TIME ZONE 'Asia/Muscat')::date)
      OR EXISTS (SELECT 1 FROM public.crm_day_tasks t WHERE t.assignee = p_user AND t.task_date = (now() AT TIME ZONE 'Asia/Muscat')::date AND t.started_at IS NOT NULL)
$f$;
REVOKE ALL ON FUNCTION crm_repair_private.staff_at_work_today(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION crm_repair_private.missed_call_tasks()
 RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE x record; n integer := 0; v_task uuid; v_who uuid; v_name text; v_when text; v_staff text;
BEGIN
  -- who wrote after the call is the WhatsApp's job, not a call-back
  UPDATE public.crm_missed_calls m SET wrote_back_at = (
      SELECT min(g.message_timestamp) FROM public.whatsapp_messages g JOIN public.whatsapp_conversations w ON w.id = g.conversation_id
       WHERE w.company_id = m.company_id AND w.customer_wa_id = ltrim(m.caller_phone, '+') AND g.direction = 'inbound' AND g.message_timestamp > m.called_at)
   WHERE m.task_id IS NULL AND m.wrote_back_at IS NULL AND m.called_at > now() - interval '4 days'
     AND EXISTS (SELECT 1 FROM public.whatsapp_messages g JOIN public.whatsapp_conversations w ON w.id = g.conversation_id
                  WHERE w.company_id = m.company_id AND w.customer_wa_id = ltrim(m.caller_phone, '+') AND g.direction = 'inbound' AND g.message_timestamp > m.called_at);

  FOR x IN
    SELECT m.company_id, m.caller_phone, max(m.line) FILTER (WHERE m.last_call_at = mx.last_at) AS line, sum(m.calls)::int AS calls,
           mx.last_at, (array_agg(m.client_id ORDER BY m.last_call_at DESC) FILTER (WHERE m.client_id IS NOT NULL))[1] AS client_id,
           array_agg(m.id) AS ids
      FROM public.crm_missed_calls m
      JOIN (SELECT company_id, caller_phone, max(last_call_at) AS last_at FROM public.crm_missed_calls
             WHERE task_id IS NULL AND wrote_back_at IS NULL AND called_at > now() - interval '4 days' AND period <> 'evening'
               AND owner_label IS NULL GROUP BY 1, 2) mx
        ON mx.company_id = m.company_id AND mx.caller_phone = m.caller_phone
     WHERE m.task_id IS NULL AND m.wrote_back_at IS NULL AND m.called_at > now() - interval '4 days' AND m.period <> 'evening'
       AND m.owner_label IS NULL   -- SQL182: owners went to Ahmed at the moment of the call
     GROUP BY m.company_id, m.caller_phone, mx.last_at
    HAVING mx.last_at < now() - interval '45 minutes'
  LOOP
    SELECT r.assigned_to INTO v_who FROM public.company_lead_routes r WHERE r.company_id = x.company_id AND r.route_key = x.line;
    v_name := coalesce((SELECT nullif(c.name, '') FROM public.clients c WHERE c.id = x.client_id), 'رقم جديد') || ' ' || right(x.caller_phone, 8);
    v_when := to_char(x.last_at AT TIME ZONE 'Asia/Muscat', 'YYYY-MM-DD HH12:MI') || CASE WHEN extract(hour FROM x.last_at AT TIME ZONE 'Asia/Muscat') < 12 THEN ' ص' ELSE ' م' END;
    INSERT INTO public.tasks (company_id, user_id, client_id, title, notes, due_date, priority, done)
    VALUES (x.company_id, v_who, x.client_id, '📞 رجّع اتصال: ' || v_name,
            'اتصل على رقم ' || CASE x.line WHEN 'barka' THEN 'بركاء' ELSE 'مسقط' END || ' ' || v_when
              || CASE WHEN x.calls > 1 THEN ' (' || x.calls || ' مرات)' ELSE '' END
              || E' وما رد عليه أحد وما كتب لنا في الواتساب.\nاتصل فيه وشوف وش يبي، وسجّل الاتصال.',
            (now() AT TIME ZONE 'Asia/Muscat')::date, 'high', false)
    RETURNING id INTO v_task;
    UPDATE public.crm_missed_calls SET task_id = v_task WHERE id = ANY (x.ids);
    n := n + 1;
  END LOOP;

  -- SQL182: from 9:30 AM, when the line's employee is not at work today (no CRM session today, no day task started), every open
  -- call-back of today not yet sent to Ahmed goes to his WhatsApp once (also the ones made at 8 AM)
  IF (now() AT TIME ZONE 'Asia/Muscat')::time >= '09:30' THEN
    FOR x IN
      SELECT m.company_id, m.task_id, m.caller_phone, t.user_id AS who, max(m.line) AS line, sum(m.calls)::int AS calls, max(m.last_call_at) AS last_at,
             bool_or(m.wa_status = 'sent' OR m.wa_reason = 'got_one_in_12h') AS wa_sent,
             (array_agg(m.client_id) FILTER (WHERE m.client_id IS NOT NULL))[1] AS client_id
        FROM public.crm_missed_calls m JOIN public.tasks t ON t.id = m.task_id
       WHERE m.away_alert_at IS NULL AND m.owner_label IS NULL AND m.wrote_back_at IS NULL AND NOT coalesce(t.done, false)
         AND t.due_date = (now() AT TIME ZONE 'Asia/Muscat')::date
       GROUP BY m.company_id, m.task_id, m.caller_phone, t.user_id
    LOOP
      IF crm_repair_private.staff_at_work_today(x.who) THEN CONTINUE; END IF;
      v_staff := coalesce((SELECT nullif(p.full_name, '') FROM public.profiles p WHERE p.id = x.who), 'الموظفة');
      v_name := coalesce((SELECT nullif(c.name, '') FROM public.clients c WHERE c.id = x.client_id), 'رقم جديد') || ' ' || right(x.caller_phone, 8);
      v_when := to_char(x.last_at AT TIME ZONE 'Asia/Muscat', 'HH12:MI') || CASE WHEN extract(hour FROM x.last_at AT TIME ZONE 'Asia/Muscat') < 12 THEN ' ص' ELSE ' م' END;
      PERFORM crm_repair_private.missed_call_notify(x.company_id, x.line,
        '📞 رجّع اتصال (' || v_staff || ' مب موجودة اليوم)' || E'\n' || v_name
          || E'\nاتصل على رقم ' || CASE x.line WHEN 'barka' THEN 'بركاء' ELSE 'مسقط' END || ' الساعة ' || v_when
          || CASE WHEN x.calls > 1 THEN ' (' || x.calls || ' مرات)' ELSE '' END
          || CASE WHEN x.wa_sent THEN E'\nوصلته رسالة واتساب وما كتب لين الحين' ELSE E'\nما وصلته رسالة واتساب' END
          || E'\nhttps://wa.me/' || ltrim(x.caller_phone, '+'),
        'missed_call_away:' || x.task_id);
      UPDATE public.crm_missed_calls SET away_alert_at = now() WHERE task_id = x.task_id;
    END LOOP;
  END IF;
  RETURN n;
END $function$;
REVOKE ALL ON FUNCTION crm_repair_private.missed_call_tasks() FROM PUBLIC, anon, authenticated;

-- SQL182: an owner who got «اكتب لنا موضوعك هنا» and then writes: his chat is muted (the agent stays out of owner chats), so Ahmed
-- gets his first words once
CREATE OR REPLACE FUNCTION crm_repair_private.missed_call_owner_replies()
 RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE x record; n integer := 0;
BEGIN
  FOR x IN
    SELECT m.id, m.company_id, m.line, m.caller_phone, m.owner_label, g.message_timestamp AS at, left(coalesce(nullif(g.transcript, ''), nullif(g.body, ''), '[' || g.message_type || ']'), 300) AS said
      FROM public.crm_missed_calls m
      JOIN LATERAL (SELECT g.* FROM public.whatsapp_messages g JOIN public.whatsapp_conversations w ON w.id = g.conversation_id
                     WHERE w.company_id = m.company_id AND w.customer_wa_id = ltrim(m.caller_phone, '+') AND g.direction = 'inbound' AND g.message_timestamp > m.called_at
                     ORDER BY g.message_timestamp LIMIT 1) g ON true
     WHERE m.owner_label IS NOT NULL AND m.owner_reply_alert_at IS NULL AND m.called_at > now() - interval '2 days'
  LOOP
    PERFORM crm_repair_private.missed_call_notify(x.company_id, x.line,
      '✉️ المالك كتب بعد ما اتصل' || E'\n' || x.owner_label || E'\nالرقم: ' || x.caller_phone || E'\nكتب: ' || x.said || E'\nhttps://wa.me/' || ltrim(x.caller_phone, '+'),
      'missed_call_owner_reply:' || x.id);
    UPDATE public.crm_missed_calls SET owner_reply_alert_at = now(), wrote_back_at = coalesce(wrote_back_at, x.at) WHERE id = x.id;
    n := n + 1;
  END LOOP;
  RETURN n;
END $function$;
REVOKE ALL ON FUNCTION crm_repair_private.missed_call_owner_replies() FROM PUBLIC, anon, authenticated;

SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'missed_call_owner_replies';
-- every 10 minutes, 7 AM - 10 PM Oman (03-17 UTC)
SELECT cron.schedule('missed_call_owner_replies', '4-59/10 3-17 * * *', $$ select crm_repair_private.missed_call_owner_replies(); $$);

-- today's two call-backs (97784477, 99843022) go on Maram's list tomorrow (Ahmed 30 Nov: «باكر حتى مرام تتواصل معاهم»): not re-sent to him
UPDATE public.crm_missed_calls SET away_alert_at = now()
 WHERE away_alert_at IS NULL AND called_at < now() AND called_at > now() - interval '2 days' AND owner_label IS NULL;


