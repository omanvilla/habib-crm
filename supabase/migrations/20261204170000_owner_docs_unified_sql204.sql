-- SQL204 (4 Dec 2026): the owner documents reminder (R119, SQL155/171) went out EVERY HOUR to Kareem 91963262 (16 times,
-- 3 Dec 15:30 to 4 Dec 19:30 Muscat, and after he wrote «الارض تم بيعها»). His offer came in on the Muscat chat; SQL201's
-- trigger moves every queued row to the same customer's Barka chat, but owner_docs_queue counted the reminders already sent,
-- our last ask and his last message by the Muscat chat id only: it always saw «0 sent» and queued again at :27 each hour.
-- Now everything is counted across all the customer's chats (client_id), and the reminder's own text is not «our ask».
-- Also: an offer whose owner said it is sold / gone / not for sale any more is never reminded (the reply agent closes it, R160).
CREATE OR REPLACE FUNCTION crm_repair_private.owner_docs_queue()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE r record; v_ref timestamptz; v_text text := 'ننتظر منك الكروكي والملكية عشان نبدأ دراسة السعر اذا ما عليك امر'; n integer := 0;
BEGIN
  UPDATE public.whatsapp_outreach_queue SET status = 'skipped', reason = 'template_not_approved'
   WHERE kind = 'owner_docs' AND status = 'approved' AND created_at < now() - interval '7 days';
  FOR r IN
    SELECT DISTINCT ON (c.client_id) l.id AS lead_id, l.company_id, l.doc_grade, l.doc_graded_at, c.id AS conv_id, c.client_id, c.route_key,
           (SELECT max(c3.last_inbound_at) FROM public.whatsapp_conversations c3 WHERE c3.client_id = c.client_id) AS last_inbound_at,
           (SELECT max(m.message_timestamp) FROM public.whatsapp_messages m
             WHERE m.client_id = c.client_id AND m.direction = 'outbound'
               AND coalesce(m.raw_payload->>'source', '') <> 'outreach_owner_docs'
               AND coalesce(m.body, '') ~ '(الكروكي|الملكية|الملكيات|المستندات)') AS ask_at,
           (SELECT max(q.sent_at) FROM public.whatsapp_outreach_queue q WHERE q.client_id = c.client_id AND q.kind = 'owner_docs' AND q.status = 'sent') AS last_sent,
           (SELECT count(*) FROM public.whatsapp_outreach_queue q WHERE q.client_id = c.client_id AND q.kind = 'owner_docs' AND q.status = 'sent') AS sent_n
      FROM public.owner_leads l
      JOIN public.whatsapp_conversations c ON c.id = l.conversation_id
      JOIN public.clients cl ON cl.id = c.client_id
     WHERE l.status = 'open' AND l.created_at > now() - interval '21 days'
       AND (l.doc_grade IS NULL
            OR (l.doc_grade = 'C' AND l.doc_graded_at IS NOT NULL
                AND coalesce(l.doc_grade_note, '') !~ '(تأجير|ايجار|إيجار)'
                AND NOT EXISTS (SELECT 1 FROM public.whatsapp_messages m2
                                 WHERE m2.client_id = c.client_id AND m2.direction = 'inbound'
                                   AND m2.message_type IN ('image', 'document', 'video')
                                   AND m2.message_timestamp > l.doc_graded_at)))
       AND l.source_request_id IS NULL
       AND c.route_key IN ('barka', 'muscat')
       -- every chat of this customer: none muted, held by a handoff or ignored
       AND NOT EXISTS (SELECT 1 FROM public.whatsapp_conversations c2 WHERE c2.client_id = c.client_id
                        AND (coalesce(c2.agent_muted, false) OR coalesce(c2.human_handoff_required, false) OR c2.ignored_at IS NOT NULL))
       AND NOT coalesce(cl.followup_suppressed, false) AND NOT coalesce(cl.archived, false)
       AND NOT EXISTS (SELECT 1 FROM public.whatsapp_outreach_queue q WHERE q.client_id = c.client_id AND q.status IN ('pending', 'approved') AND NOT coalesce(q.dry_run, false))
       -- R160: the owner said it is sold / gone / no longer for sale (any of his chats, after the offer)
       AND NOT EXISTS (SELECT 1 FROM public.whatsapp_messages m3 WHERE m3.client_id = c.client_id AND m3.direction = 'inbound'
                        AND m3.message_timestamp > l.created_at
                        AND coalesce(m3.transcript, m3.body, '') ~ '(انباع|ابتاع|تم\s*بيع|تم\s*البيع|اتباع|بعناه|بعناها|بعتها|بعته|ما\s*عاد\s*(للبيع|معروض)|الغيت\s*البيع|ألغيت\s*البيع|خلاص\s*ما\s*(ابي|أبي|ابغى|نبي)\s*(ابيع|أبيع|نبيع))')
     ORDER BY c.client_id, l.created_at DESC
  LOOP
    v_ref := CASE WHEN r.doc_grade = 'C' THEN greatest(coalesce(r.ask_at, '-infinity'), r.doc_graded_at) ELSE r.ask_at END;
    CONTINUE WHEN v_ref IS NULL OR coalesce(r.last_inbound_at, '-infinity') > v_ref;
    CONTINUE WHEN public.crm_chat_hold(r.conv_id) IS NOT NULL;
    IF r.sent_n = 0 AND v_ref < now() - interval '20 hours' THEN
      NULL;
    ELSIF r.sent_n = 1 AND r.last_sent < now() - interval '3 days' AND coalesce(r.last_inbound_at, '-infinity') < r.last_sent THEN
      NULL;
    ELSE
      CONTINUE;
    END IF;
    INSERT INTO public.whatsapp_outreach_queue (company_id, kind, client_id, conversation_id, route_key, step, status, approved_at, scheduled_for,
                                                template_name, template_params, messages, summary, auto_ok, dry_run, reason)
    VALUES (r.company_id, 'owner_docs', r.client_id, r.conv_id, r.route_key, 'owner_docs_' || (r.sent_n + 1)::text, 'approved', now(), now(),
            'owner_docs_reminder_ar_v1', '[]'::jsonb, jsonb_build_array(v_text), 'متابعة مالك: ما أرسل الكروكي والمستندات (R119)', true, false,
            'owner_lead:' || r.lead_id::text);
    n := n + 1;
  END LOOP;
  RETURN n;
END $function$;
REVOKE ALL ON FUNCTION crm_repair_private.owner_docs_queue() FROM PUBLIC, anon, authenticated;
