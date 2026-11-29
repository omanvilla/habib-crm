-- SQL177 (29 Nov 2026, Ahmed: «حتى العقل نحن لازم نخليه حاله مهام يعني يسويها يوميا ونشوف ونتابع النتيجة معه … ويمشي مع
-- أهدافنا … أول شيء هو يحاول العقل وحده … واللي محتاج تدخل عاد ذاك شيء ثاني»).
-- «مهام العقل»: the reply agent's daily tasks, each tied to the money goal, read from what really happened that day.
-- No new table, nothing written, nothing sent. Owner only (it names the commission goal and handoff reasons).
CREATE OR REPLACE FUNCTION public.crm_brain_day(p_date date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  c uuid := public.my_company(); u uuid := auth.uid(); r text := coalesce(public.my_role(), '');
  today date := (now() AT TIME ZONE 'Asia/Muscat')::date; d date; t0 timestamptz; t1 timestamptz;
  tasks jsonb := '[]'::jsonb; j jsonb;
BEGIN
  IF c IS NULL OR u IS NULL OR r <> 'owner'
     OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = u AND company_id = c AND is_active) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  d := coalesce(p_date, today);
  t0 := (d::timestamp AT TIME ZONE 'Asia/Muscat'); t1 := t0 + interval '1 day';

  -- 1) answer every client who wrote (barka / muscat lines, chats the agent is allowed in)
  WITH ins AS (
    SELECT m.conversation_id, max(coalesce(m.message_timestamp, m.created_at)) last_in
    FROM public.whatsapp_messages m JOIN public.whatsapp_conversations cv ON cv.id = m.conversation_id AND cv.company_id = c
    WHERE m.company_id = c AND m.direction = 'inbound' AND m.created_at >= t0 - interval '1 hour' AND m.created_at < t1 + interval '1 hour'
      AND coalesce(m.message_timestamp, m.created_at) >= t0 AND coalesce(m.message_timestamp, m.created_at) < t1
      AND cv.route_key IN ('barka', 'muscat') AND cv.ignored_at IS NULL
      AND coalesce(m.message_type, 'text') NOT IN ('reaction', 'revoke', 'edit', 'unsupported', 'system')
      AND right(regexp_replace(coalesce(cv.customer_phone, ''), '\D', '', 'g'), 8) NOT IN (
        SELECT right(regexp_replace(coalesce(p.phone, ''), '\D', '', 'g'), 8) FROM public.profiles p WHERE p.company_id = c AND coalesce(p.phone, '') <> '')
    GROUP BY 1
  ), st AS (
    SELECT i.conversation_id, i.last_in,
      EXISTS (SELECT 1 FROM public.whatsapp_messages o WHERE o.conversation_id = i.conversation_id AND o.direction = 'outbound'
              AND coalesce(o.message_timestamp, o.created_at) >= i.last_in)
      OR EXISTS (SELECT 1 FROM public.whatsapp_reply_drafts dr WHERE dr.conversation_id = i.conversation_id AND dr.created_at >= i.last_in
              AND dr.status IN ('sent', 'skipped') AND coalesce(dr.analysis ->> 'action', 'none') NOT IN ('handoff', 'book_meeting')
              AND NOT coalesce((dr.analysis ->> 'dry_run')::boolean, false)) answered,
      (SELECT dr.analysis ->> 'handoff_reason' FROM public.whatsapp_reply_drafts dr WHERE dr.conversation_id = i.conversation_id
         AND dr.created_at >= t0 AND dr.created_at < t1 AND dr.analysis ->> 'action' IN ('handoff', 'book_meeting')
         AND NOT coalesce((dr.analysis ->> 'dry_run')::boolean, false)
         AND coalesce(dr.analysis ->> 'handoff_reason', '') <> '' ORDER BY dr.created_at DESC LIMIT 1) handed
    FROM ins i
  )
  SELECT jsonb_build_object('key', 'reply', 'icon', '💬', 'title', 'يرد على كل عميل كتب',
    'why', 'كل عميل ما انرد عليه = مشتري ممكن يروح لمكتب ثاني',
    'target', count(*), 'done', count(*) FILTER (WHERE answered),
    'escalated', count(*) FILTER (WHERE handed IS NOT NULL OR (NOT answered AND (coalesce(cv.agent_muted, false) OR coalesce(cv.human_handoff_required, false)))),
    'items', coalesce(jsonb_agg(jsonb_build_object('name', coalesce(cl.name, cv.customer_name, 'عميل'), 'phone', right(cv.customer_phone, 8),
        'state', CASE WHEN s.handed IS NOT NULL THEN 'escalated' WHEN s.answered THEN 'done'
                      WHEN coalesce(cv.agent_muted, false) OR coalesce(cv.human_handoff_required, false) THEN 'human' ELSE 'waiting' END,
        'note', CASE WHEN s.handed IS NOT NULL THEN left(s.handed, 140)
                     WHEN coalesce(cv.agent_muted, false) OR coalesce(cv.human_handoff_required, false) THEN 'المحادثة عند إنسان (العقل ساكت فيها)، كتب ' || to_char(s.last_in AT TIME ZONE 'Asia/Muscat', 'HH24:MI')
                     ELSE 'ينتظر رد من ' || to_char(s.last_in AT TIME ZONE 'Asia/Muscat', 'HH24:MI') END)
        ORDER BY s.last_in DESC) FILTER (WHERE s.handed IS NOT NULL OR NOT s.answered), '[]'::jsonb))
  INTO j FROM st s JOIN public.whatsapp_conversations cv ON cv.id = s.conversation_id LEFT JOIN public.clients cl ON cl.id = cv.client_id;
  tasks := tasks || jsonb_build_array(j);

  -- 2) ask every visitor how it went (visits of the day before and of the day)
  WITH v AS (
    SELECT v.id, v.client_id, v.viewing_date, v.status,
      (SELECT f.status FROM public.whatsapp_visit_followups f WHERE f.viewing_id = v.id AND f.step = 1 ORDER BY f.created_at DESC LIMIT 1) fst,
      (SELECT f.sent_at FROM public.whatsapp_visit_followups f WHERE f.viewing_id = v.id AND f.step = 1 AND f.status = 'sent' ORDER BY f.sent_at DESC LIMIT 1) fsent,
      (SELECT f.conversation_id FROM public.whatsapp_visit_followups f WHERE f.viewing_id = v.id ORDER BY f.created_at DESC LIMIT 1) fconv
    FROM public.viewings v
    WHERE v.company_id = c AND NOT coalesce(v.archived, false) AND v.viewing_date BETWEEN d - 1 AND d
      AND coalesce(v.status, '') NOT IN ('cancelled', 'canceled', 'postponed') AND v.viewing_date < today + (CASE WHEN d < today THEN 1 ELSE 0 END)
  ), s AS (
    SELECT v.*, (v.fsent IS NOT NULL AND EXISTS (SELECT 1 FROM public.whatsapp_messages m WHERE m.conversation_id = v.fconv AND m.direction = 'inbound'
                 AND m.created_at > v.fsent)) replied FROM v
  )
  SELECT jsonb_build_object('key', 'visit_ask', 'icon', '❓', 'title', 'يسأل كل زائر «كيف شفت العقار؟»',
    'why', 'من رده نعرف مين جاد ونرتب له موعد = أقرب طريق للعمولة',
    'target', count(*), 'done', count(*) FILTER (WHERE fsent IS NOT NULL), 'escalated', count(*) FILTER (WHERE fst = 'stopped'),
    'items', coalesce(jsonb_agg(jsonb_build_object('name', coalesce(cl.name, 'عميل'), 'phone', right(cl.phone, 8),
        'state', CASE WHEN s.replied THEN 'done' WHEN s.fsent IS NOT NULL THEN 'asked' WHEN s.fst = 'stopped' THEN 'escalated' ELSE 'waiting' END,
        'note', CASE WHEN s.replied THEN 'سأله ورد' WHEN s.fsent IS NOT NULL THEN 'سأله ' || to_char(s.fsent AT TIME ZONE 'Asia/Muscat', 'HH24:MI') || '، ما رد لين الحين'
                     WHEN s.fst = 'stopped' THEN 'العقل وقّف (المحادثة تحتاج إنسان) ← مرام تتصل' ELSE 'زيارة ' || to_char(s.viewing_date, 'DD/MM') || '، ما انسأل لين الحين' END)
        ORDER BY s.viewing_date DESC), '[]'::jsonb))
  INTO j FROM s LEFT JOIN public.clients cl ON cl.id = s.client_id;
  tasks := tasks || jsonb_build_array(j);

  -- 3) the serious buyer (visited, liked, asks the last price): invited to meet (R136) / meeting booked; silent handoff = escalated
  WITH dr AS (
    SELECT DISTINCT ON (dr.conversation_id) dr.conversation_id, dr.created_at, dr.analysis
    FROM public.whatsapp_reply_drafts dr
    WHERE dr.company_id = c AND dr.created_at >= t0 AND dr.created_at < t1 AND dr.status IN ('sent', 'skipped', 'pending', 'approved')
      AND NOT coalesce((dr.analysis ->> 'dry_run')::boolean, false)
      AND (coalesce((dr.analysis ->> 'serious_invite')::boolean, false) OR dr.analysis ->> 'handoff_reason' ~ '^\s*(مشتري جاد|تفاوض)\s*:'
           OR (dr.analysis ->> 'action' = 'book_meeting' AND coalesce(dr.analysis -> 'meeting' ->> 'place', 'office') = 'office' AND coalesce(dr.analysis ->> 'category', 'buyer') = 'buyer'))
    ORDER BY dr.conversation_id, dr.created_at DESC
  )
  SELECT jsonb_build_object('key', 'serious', 'icon', '🔥', 'title', 'المشتري الجاد: يعزمه يلتقي عشان السعر ويثبت الموعد',
    'why', 'السعر النهائي بس وجهاً لوجه، والموعد = فرصة عربون',
    'target', count(*), 'done', count(*) FILTER (WHERE dr.analysis ->> 'action' = 'book_meeting'),
    'escalated', count(*) FILTER (WHERE dr.analysis ->> 'handoff_reason' ~ '^\s*(مشتري جاد|تفاوض)\s*:'),
    'items', coalesce(jsonb_agg(jsonb_build_object('name', coalesce(cl.name, cv.customer_name, 'عميل'), 'phone', right(cv.customer_phone, 8),
        'state', CASE WHEN dr.analysis ->> 'action' = 'book_meeting' THEN 'done' WHEN coalesce((dr.analysis ->> 'serious_invite')::boolean, false) THEN 'asked' ELSE 'escalated' END,
        'note', CASE WHEN dr.analysis ->> 'action' = 'book_meeting' THEN 'طلب موعد ' || coalesce(dr.analysis -> 'meeting' ->> 'date', '') || ' ' || coalesce(dr.analysis -> 'meeting' ->> 'time', '')
                     WHEN coalesce((dr.analysis ->> 'serious_invite')::boolean, false) THEN 'عزمه يلتقي، ينتظر رده'
                     ELSE left(dr.analysis ->> 'handoff_reason', 140) END)
        ORDER BY dr.created_at DESC), '[]'::jsonb))
  INTO j FROM dr JOIN public.whatsapp_conversations cv ON cv.id = dr.conversation_id LEFT JOIN public.clients cl ON cl.id = cv.client_id;
  tasks := tasks || jsonb_build_array(j);

  -- 4) book viewings from the chats (goal: at least one a day; the week goal is 5)
  SELECT jsonb_build_object('key', 'book', 'icon', '📅', 'title', 'يحجز زيارات من المحادثات',
    'why', 'ما في بيعة بدون زيارة (هدف الأسبوع 5 زيارات وفوق)',
    'target', 1, 'done', count(*), 'escalated', 0,
    'items', coalesce(jsonb_agg(jsonb_build_object('name', coalesce(cl.name, 'عميل'), 'phone', right(cl.phone, 8), 'state', 'done',
        'note', 'زيارة ' || to_char(v.viewing_date, 'DD/MM') || coalesce(' ' || to_char(v.viewing_time, 'HH24:MI'), '') || coalesce(' · ' || left(p.title, 50), ''))
        ORDER BY v.created_at), '[]'::jsonb))
  INTO j FROM public.viewings v LEFT JOIN public.clients cl ON cl.id = v.client_id LEFT JOIN public.properties p ON p.id::text = v.property_id::text
  WHERE v.company_id = c AND v.created_via = 'whatsapp_ai' AND v.created_at >= t0 AND v.created_at < t1;
  tasks := tasks || jsonb_build_array(j);

  -- 5) missed calls get a WhatsApp; who did not write back goes to Maram as a call
  SELECT jsonb_build_object('key', 'missed', 'icon', '📞', 'title', 'يرسل واتساب لكل مكالمة فايتة',
    'why', 'المتصل اللي ما انرد عليه يمكن مشتري أو مالك',
    'target', count(*), 'done', count(*) FILTER (WHERE mc.wa_status = 'sent' OR mc.wrote_back_at IS NOT NULL), 'escalated', count(*) FILTER (WHERE mc.task_id IS NOT NULL),
    'items', coalesce(jsonb_agg(jsonb_build_object('name', coalesce(cl.name, 'متصل'), 'phone', right(mc.caller_phone, 8),
        'state', CASE WHEN mc.wrote_back_at IS NOT NULL THEN 'done' WHEN mc.task_id IS NOT NULL THEN 'escalated' WHEN mc.wa_status = 'sent' THEN 'asked' ELSE 'waiting' END,
        'note', CASE WHEN mc.wrote_back_at IS NOT NULL THEN 'رد على الواتساب' WHEN mc.task_id IS NOT NULL THEN 'ما رد ← مرام تتصل' WHEN mc.wa_status = 'sent' THEN 'انرسل له واتساب' ELSE coalesce(mc.wa_reason, 'ما انرسل') END)
        ORDER BY mc.called_at DESC) FILTER (WHERE mc.wrote_back_at IS NULL), '[]'::jsonb))
  INTO j FROM public.crm_missed_calls mc LEFT JOIN public.clients cl ON cl.id = mc.client_id
  WHERE mc.company_id = c AND mc.called_at >= t0 AND mc.called_at < t1;
  tasks := tasks || jsonb_build_array(j);

  -- 6) tell old buyers about new listings / follow requests
  SELECT jsonb_build_object('key', 'outreach', 'icon', '📣', 'title', 'يراسل المشترين القدامى (عقار جديد يناسبهم أو انباع اللي سألوا عنه)',
    'why', 'مشتري قديم يعرف العقار الجديد = زيارة بدون إعلان', 'target', NULL,
    'done', (SELECT count(*) FROM public.whatsapp_messages m WHERE m.company_id = c AND m.channel_source = 'crm_outreach' AND m.created_at >= t0 AND m.created_at < t1),
    'escalated', 0, 'items', '[]'::jsonb) INTO j;
  tasks := tasks || jsonb_build_array(j);

  RETURN jsonb_build_object('date', d, 'today', today, 'tasks', tasks,
    'goal', jsonb_build_object('title', 'عمولة 3,000 ر.ع على الأقل لين 20 ديسمبر', 'days_left', greatest(0, date '2026-12-20' - today),
      'visits_week', (SELECT count(*) FROM public.viewings v WHERE v.company_id = c AND NOT coalesce(v.archived, false)
                        AND v.viewing_date BETWEEN d - ((extract(dow FROM d)::int + 1) % 7) AND d AND coalesce(v.status, '') NOT IN ('cancelled', 'canceled')),
      'visits_week_goal', 5));
END $$;
REVOKE ALL ON FUNCTION public.crm_brain_day(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_brain_day(date) TO authenticated;
-- review 29 Nov: the only company index on drafts is partial (pending), so the day's drafts were a full scan
CREATE INDEX IF NOT EXISTS whatsapp_reply_drafts_company_created_idx ON public.whatsapp_reply_drafts (company_id, created_at);
