-- SQL220 one-off (5 Dec 2026): automatic messages Meta refused in the last 31 days, for people who still matter
-- (open buyer request or owner lead), become tasks for Maram to send by hand from the Barka phone.
-- Same guards as the live path (crm_repair_private.wa_manual_task): nothing for someone who wrote since, was reached
-- since, already got the same offer, has an open task, or is archived/paused. One task per person (latest refused message).
-- Text: the refused text, except
--   * the person's last messages say it did not suit → ask the reason (rulebook 3, Hamza case)
--   * a «sold/booked» notice from November → «ما عاد متوفر، لين الحين تبحث؟» (the old options list is stale)
--   * a «كيف شفت العقار» from November → «لين الحين تدور على عقار؟»
--   * an offer of a property that is no longer available → no task
-- Spread: refused since 26 Nov → Sunday 6 Dec; the older ones (131042 payment problem, 8–14 Nov) 12 a day from Monday.
-- Run: select crm_repair_private.wa_undelivered_backlog(true);  -- dry
--      select crm_repair_private.wa_undelivered_backlog(false);
CREATE OR REPLACE FUNCTION crm_repair_private.wa_undelivered_backlog(p_dry boolean DEFAULT true)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r record; v_out jsonb := '[]'::jsonb; v_res jsonb; v_text text; v_date date; v_old_n int := 0; v_refused boolean;
BEGIN
  FOR r IN
    SELECT DISTINCT ON (m.client_id) m.id, m.client_id, m.conversation_id, m.company_id, m.body, m.message_timestamp,
           m.delivery_error->>'code' AS code, q.kind, coalesce(m.matched_property_id, q.property_id) AS pid,
           p.status AS pstatus, coalesce(p.archived, false) AS parchived
      FROM public.whatsapp_messages m
      LEFT JOIN public.whatsapp_outreach_queue q ON q.meta_message_id = m.whatsapp_message_id
      LEFT JOIN public.properties p ON p.id = coalesce(m.matched_property_id, q.property_id)
     WHERE m.direction = 'outbound' AND m.delivery_status = 'failed' AND m.created_at > now() - interval '31 days'
       AND m.delivery_error->>'code' IN ('131049', '130472', '131042')
       AND coalesce(m.channel_source, '') NOT IN ('crm_reply_agent', 'whatsapp_business_app', 'crm')
       AND m.client_id IS NOT NULL
       AND (EXISTS (SELECT 1 FROM public.client_requests cr WHERE cr.client_id = m.client_id AND cr.status = 'active')
            OR EXISTS (SELECT 1 FROM public.owner_leads ol WHERE ol.client_id = m.client_id))
     ORDER BY m.client_id, m.message_timestamp DESC
  LOOP
    SELECT EXISTS (SELECT 1 FROM (SELECT i.body FROM public.whatsapp_messages i WHERE i.client_id = r.client_id AND i.direction = 'inbound'
                                   ORDER BY i.message_timestamp DESC LIMIT 3) x
                    WHERE x.body ~ '(ما|مب|مو|مش|غير)\s*(تناسب|يناسب|ناسب|مناسب)|قررنا\s+\S*\s*ما\s') INTO v_refused;
    IF r.kind IN ('new_listing', 'new_listing_details') AND (r.pstatus IS DISTINCT FROM 'available' OR r.parchived) THEN
      v_out := v_out || jsonb_build_object('skip', 'property_gone', 'msg', r.id); CONTINUE;
    END IF;
    v_text := CASE
      WHEN v_refused THEN 'بخصوص العقار اللي ما ناسبكم، ممكن نعرف إيش اللي ما ناسبكم بالضبط؟ (السعر، الموقع، المساحة، التصميم) عشان ندوّر لكم اللي يناسبكم'
      WHEN r.kind = 'property_sold' THEN 'بخصوص العقار اللي سألتوا عنه، ما عاد متوفر. لين الحين تبحثون؟ خبرونا وش المطلوب بالضبط ونرسل لكم المتوفر'
      WHEN r.body ~ 'كيف شفت العقار|بخصوص زيارتك' THEN 'بخصوص العقار اللي زرتوه، لين الحين تدورون على عقار؟ خبرونا وش يناسبكم ونرسل لكم المتوفر'
      ELSE r.body END;
    IF r.message_timestamp >= timestamptz '2026-11-26 00:00+04' THEN
      v_date := date '2026-12-06';
    ELSE
      v_date := date '2026-12-07' + (v_old_n / 12);
    END IF;
    v_res := crm_repair_private.wa_manual_task(
      r.company_id, r.client_id, r.conversation_id, v_text,
      CASE WHEN v_refused THEN 'قال إن العقار ما ناسبه: نعرف السبب' ELSE crm_repair_private.wa_topic(r.kind) END,
      'النظام أرسل له رسالة آلية ' || to_char(r.message_timestamp AT TIME ZONE 'Asia/Muscat', 'DD/MM') || ' وواتساب ما وصّلها، فهو ما شافها.',
      'واتساب رفض الرسالة الآلية (Meta ' || r.code || ') · من مراجعة 5 ديسمبر',
      CASE WHEN r.kind IN ('new_listing', 'new_listing_details') THEN r.pid END,
      jsonb_build_object('why', 'backlog_meta_' || r.code, 'message_id', r.id, 'kind', r.kind)
        || CASE WHEN v_refused THEN jsonb_build_object('title', 'قال ما ناسبه: اسأليه عن السبب برسالة من تلفون بركاء') ELSE '{}'::jsonb END,
      v_date, p_dry, r.message_timestamp);
    IF (v_res ? 'task' OR v_res ? 'dry') AND r.message_timestamp < timestamptz '2026-11-26 00:00+04' THEN v_old_n := v_old_n + 1; END IF;
    v_out := v_out || (v_res || jsonb_build_object('msg', r.id, 'code', r.code, 'kind', r.kind));
  END LOOP;
  RETURN v_out;
END $$;
REVOKE ALL ON FUNCTION crm_repair_private.wa_undelivered_backlog(boolean) FROM PUBLIC, anon, authenticated;
