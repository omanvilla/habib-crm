-- SQL194 (1 Dec 2026): consistency_check() gets three more «here says one thing, there says another» lines.
-- Thread «صلّح نواقص النظام المفتوحة». Read-only function: nothing is sent, changed or deleted.
--   m. chat_muted_by_audit_waiting (fix): the reply auditor paused a chat on a critical finding (agent_muted, reason
--      «فحص الردود: …») more than 6 hours ago and nobody decided it, so the client gets nothing at all. Seen 1 Dec: two
--      warm buyers (bank amount question, 38k villa) silent since 30 Nov evening.
--   n. visit_on_property_not_available (fix): a visit still booked today or later on a property that is sold or
--      withdrawn (reserved is left out: the reserved buyer's own visits are normal).
--   o. open_task_on_sold_property (fix): an open day task (today or later) whose property_label is a sold or withdrawn
--      property's name, so Maram would call about a villa we no longer have.
-- Body a–l is SQL190 unchanged.
-- ---------------------------------------------------------------- 2. daily consistency check
-- One line per problem found. severity: fix (something says the wrong thing now) or look (worth a look today).
CREATE OR REPLACE FUNCTION crm_repair_private.consistency_check()
RETURNS TABLE (check_key text, severity text, n int, detail text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
#variable_conflict use_column
DECLARE v_today date := (now() AT TIME ZONE 'Asia/Muscat')::date;
BEGIN
  -- a. open tasks left on earlier days (they pile up and go stale)
  RETURN QUERY
  SELECT 'day_tasks_left_from_earlier_days', 'look', count(*)::int,
         string_agg(DISTINCT to_char(t.task_date, 'DD Mon'), ', ')
    FROM public.crm_day_tasks t WHERE t.status = 'todo' AND t.task_date < v_today HAVING count(*) > 0;

  -- b. today's open tasks that were written before today by hand or by a thread: the facts may have changed since
  RETURN QUERY
  SELECT 'day_task_written_before_its_day', 'look', count(*)::int, string_agg(left(t.title, 60), ' | ')
    FROM public.crm_day_tasks t
   WHERE t.status = 'todo' AND t.task_date = v_today AND (t.created_at AT TIME ZONE 'Asia/Muscat')::date < t.task_date
     AND t.created_at < now() - interval '20 hours'
  HAVING count(*) > 0;

  -- c. a person Ahmed closed still has (or again has) an open task, with no new message from him
  RETURN QUERY
  SELECT 'task_back_after_ahmed_closed_it', 'fix', count(*)::int, string_agg(left(t.person_name || ': ' || t.title, 70), ' | ')
    FROM public.crm_day_tasks t
   WHERE t.status = 'todo'
     AND EXISTS (SELECT 1 FROM public.crm_day_tasks d
                  WHERE d.status = 'done' AND d.result_key = 'closed_by_ahmed' AND d.done_at > now() - interval '7 days'
                    AND (d.done_at > t.created_at OR t.source LIKE 'claude%')
                    AND ((t.client_id IS NOT NULL AND d.client_id = t.client_id)
                      OR (length(regexp_replace(coalesce(t.phone, ''), '\D', '', 'g')) >= 8
                          AND right(regexp_replace(coalesce(d.phone, ''), '\D', '', 'g'), 8) = right(regexp_replace(t.phone, '\D', '', 'g'), 8)))
                    AND NOT EXISTS (SELECT 1 FROM public.whatsapp_conversations c
                                     WHERE c.last_inbound_at > d.done_at
                                       AND ((t.client_id IS NOT NULL AND c.client_id = t.client_id) OR c.id = t.conversation_id
                                         OR (length(regexp_replace(coalesce(t.phone, ''), '\D', '', 'g')) >= 8
                                             AND right(regexp_replace(coalesce(c.customer_phone, ''), '\D', '', 'g'), 8) = right(regexp_replace(t.phone, '\D', '', 'g'), 8)))))
  HAVING count(*) > 0;

  -- d. same person twice in one list today
  RETURN QUERY
  SELECT 'same_person_twice_today', 'look', count(*)::int, string_agg(x.who, ' | ')
    FROM (SELECT max(t.person_name) || ' ×' || count(*) AS who
            FROM public.crm_day_tasks t
           WHERE t.status = 'todo' AND t.task_date = v_today AND length(regexp_replace(coalesce(t.phone, ''), '\D', '', 'g')) >= 8
           GROUP BY right(regexp_replace(t.phone, '\D', '', 'g'), 8) HAVING count(*) > 1) x
  HAVING count(*) > 0;

  -- e. a property clients can ask about lacks something the agent needs
  RETURN QUERY
  SELECT 'property_missing_facts', 'fix', count(*)::int, string_agg(x.line, ' | ')
    FROM (SELECT left(coalesce(p.internal_name, p.title), 40) || ': ' || concat_ws('، ',
                   CASE WHEN p.price IS NULL THEN 'السعر' END,
                   CASE WHEN p.map_url IS NULL THEN 'اللوكيشن' END,
                   CASE WHEN p.visit_method IS NULL THEN 'طريقة الزيارة' END,
                   CASE WHEN p.listing_purpose = 'rent' AND coalesce(cardinality(p.rental_terms), 0) = 0 THEN 'مدة الإيجار' END,
                   CASE WHEN coalesce(length(p.public_details), 0) < 20 THEN 'نص الإعلان' END) AS line
            FROM public.properties p
           WHERE p.status = 'available' AND NOT coalesce(p.archived, false)
             AND (p.price IS NULL OR p.map_url IS NULL OR p.visit_method IS NULL
               OR (p.listing_purpose = 'rent' AND coalesce(cardinality(p.rental_terms), 0) = 0)
               OR coalesce(length(p.public_details), 0) < 20)) x
  HAVING count(*) > 0;

  -- f. a visit the agent wrote more than 30 minutes after its own time had passed (the «fake visit» shape of 30 Nov;
  --    a location sent now saves the visit at this minute, which is normal)
  RETURN QUERY
  SELECT 'visit_written_after_its_time', 'fix', count(*)::int, string_agg(to_char(v.viewing_date, 'DD Mon') || ' ' || coalesce(to_char(v.viewing_time, 'HH24:MI'), ''), ', ')
    FROM public.viewings v
   WHERE v.created_via = 'whatsapp_ai' AND v.status = 'scheduled' AND v.created_at > now() - interval '7 days'
     AND v.viewing_time IS NOT NULL
     AND (v.viewing_date + v.viewing_time) < (v.created_at AT TIME ZONE 'Asia/Muscat') - interval '30 minutes'
  HAVING count(*) > 0;

  -- g. a scheduled visit whose day passed with no result
  RETURN QUERY
  SELECT 'visit_day_passed_no_result', 'look', count(*)::int, string_agg(to_char(v.viewing_date, 'DD Mon'), ', ')
    FROM public.viewings v
   WHERE v.status IN ('scheduled', 'confirmed') AND NOT coalesce(v.archived, false) AND v.viewing_date < v_today AND v.viewing_date > v_today - 14
  HAVING count(*) > 0;

  -- h. a client wrote, the chat is handed to us, and nobody answered for 12 hours
  RETURN QUERY
  SELECT 'client_waiting_over_12h', 'look', count(*)::int,
         left(string_agg(coalesce(nullif(c.customer_name, ''), '؟') || ' (' || right(c.customer_phone, 8) || '): ' || left(coalesce(c.handoff_reason, ''), 50), ' | ' ORDER BY c.last_inbound_at DESC), 900)
    FROM public.whatsapp_conversations c
   WHERE c.human_handoff_required AND c.ignored_at IS NULL AND NOT coalesce(c.agent_muted, false)
     AND c.handoff_reason ~ '^(سؤال ما عندي جوابه|ما عرفنا|طلب اتصال)'
     AND c.last_inbound_at > coalesce(c.last_outbound_at, 'epoch') AND c.last_inbound_at > coalesce(c.direct_contact_at, 'epoch')
     AND c.last_inbound_at < now() - interval '12 hours' AND c.last_inbound_at > now() - interval '7 days'
  HAVING count(*) > 0;

  -- i. reply-audit findings nobody decided yet
  RETURN QUERY
  SELECT 'reply_audit_findings_open', 'look', count(*)::int, string_agg(DISTINCT f.error_type, ', ')
    FROM public.whatsapp_reply_audit_findings f WHERE f.status = 'open' AND f.created_at > now() - interval '14 days' HAVING count(*) > 0;

  -- j. an order from Ahmed not verified in every place after a day
  RETURN QUERY
  SELECT 'ahmed_order_not_closed_2_days', 'look', count(*)::int, string_agg('#' || o.id || ' ' || left(o.order_text, 50), ' | ')
    FROM crm_repair_private.ahmed_orders o WHERE o.status = 'open' AND o.said_at < now() - interval '48 hours' HAVING count(*) > 0;

  -- k. the last golden run of the agent has failing cases
  RETURN QUERY
  SELECT 'agent_golden_case_failing', 'fix', count(*)::int, string_agg(g.name, ', ')
    FROM crm_repair_private.agent_golden_results x JOIN crm_repair_private.agent_golden_cases g ON g.id = x.case_id
   WHERE (x.pass = false OR (x.pass IS NULL AND x.sent_at < now() - interval '15 minutes')) AND g.active
     AND x.run_tag = (SELECT y.run_tag FROM crm_repair_private.agent_golden_results y ORDER BY y.sent_at DESC LIMIT 1)
  HAVING count(*) > 0;

  -- l. generated tasks the repeat guard skipped in the last day (for information)
  RETURN QUERY
  SELECT 'tasks_skipped_by_repeat_guard', 'look', count(*)::int, string_agg(left(coalesce(b.task->>'person_name', '') || ': ' || coalesce(b.task->>'title', ''), 60), ' | ')
    FROM crm_repair_private.day_task_blocked b WHERE b.blocked_at > now() - interval '24 hours' HAVING count(*) > 0;

  -- m. a chat the reply auditor paused (critical finding) and nobody decided: the client hears nothing
  RETURN QUERY
  SELECT 'chat_muted_by_audit_waiting', 'fix', count(*)::int,
         left(string_agg(coalesce(nullif(c.customer_name, ''), '؟') || ' (' || right(c.customer_phone, 8) || ') من '
                         || to_char(f.created_at AT TIME ZONE 'Asia/Muscat', 'DD Mon HH24:MI'), ' | ' ORDER BY f.created_at), 900)
    FROM public.whatsapp_conversations c
    JOIN LATERAL (SELECT max(x.created_at) AS created_at FROM public.whatsapp_reply_audit_findings x
                   WHERE x.conversation_id = c.id AND x.status = 'open' AND x.paused) f ON f.created_at IS NOT NULL
   WHERE coalesce(c.agent_muted, false) AND c.agent_muted_reason LIKE 'فحص الردود%' AND c.ignored_at IS NULL
     AND f.created_at < now() - interval '6 hours' AND f.created_at > now() - interval '14 days'
  HAVING count(*) > 0;

  -- n. a visit still booked on a property we no longer have
  RETURN QUERY
  SELECT 'visit_on_property_not_available', 'fix', count(*)::int,
         string_agg(to_char(v.viewing_date, 'DD Mon') || ': ' || left(coalesce(p.internal_name, p.title), 40) || ' (' || p.status || ')', ' | ')
    FROM public.viewings v JOIN public.properties p ON p.id = v.property_id
   WHERE v.status IN ('scheduled', 'confirmed') AND NOT coalesce(v.archived, false) AND v.viewing_date >= v_today
     AND (p.status NOT IN ('available', 'reserved') OR coalesce(p.archived, false))
  HAVING count(*) > 0;

  -- o. an open task about a property that is sold or withdrawn
  RETURN QUERY
  SELECT 'open_task_on_sold_property', 'fix', count(*)::int,
         string_agg(left(coalesce(t.person_name, '') || ': ' || t.property_label, 70), ' | ')
    FROM public.crm_day_tasks t
   WHERE t.status = 'todo' AND t.task_date >= v_today AND length(coalesce(t.property_label, '')) >= 6
     AND EXISTS (SELECT 1 FROM public.properties p
                  WHERE (p.status NOT IN ('available', 'reserved') OR coalesce(p.archived, false))
                    AND t.property_label IN (p.internal_name, p.title))
     AND NOT EXISTS (SELECT 1 FROM public.properties a
                      WHERE a.status IN ('available', 'reserved') AND NOT coalesce(a.archived, false)
                        AND t.property_label IN (a.internal_name, a.title))
  HAVING count(*) > 0;
END $$;

REVOKE ALL ON FUNCTION crm_repair_private.consistency_check() FROM PUBLIC, anon, authenticated;
