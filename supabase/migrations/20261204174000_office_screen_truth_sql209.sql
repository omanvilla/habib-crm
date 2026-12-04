-- SQL209 (audit 4 Dec 2026, items B3 + C5 + 3.1; Ahmed 16:41 «مبدئيا أنا موافق على كل شيء»): the office screen tells the truth.
--   1. «ردود واتساب» and «سرعة الرد» on a person's card counted EVERY human message from the branch phone (1,195 in 30 days,
--      sent from the WhatsApp Business app, mostly Ahmed) as Maram's, though Maram only calls (rulebook: she never sends
--      WhatsApp by hand). A person's card now counts only messages that person sent from the CRM (sent_by_user_id), and the
--      branch phone gets its own line for the boss: office_phone {replies_30d, clients_30d, reply_minutes}.
--   2. Follow-ups (rulebook 6.3ب amended 4 Dec: priority first, at least 10 a working day): each card gets
--      followups {done, per_day, workdays, days_hit} from «مهامي اليوم» this month (Sun–Thu working days so far).
--      per_day comes from branch_monthly_targets (SQL207), the one place for targets.
--   3. Automatic workers: + «منبّه ينتظر ردك» (reply_watch, SQL208) and «مخطط مهامي اليوم» (the dawn routine, judged by
--      the rows it wrote). The reply audit and the coach are yellow when they produced nothing for longer than usual,
--      even if their cron job "ran" (green = it produced output).
-- Staff still see only their own card; no money key is added (RLS fixture: office_money=false; owner office_workers=14).
DO $office$
DECLARE d text := pg_get_functiondef('public.crm_office_snapshot()'::regprocedure);
  pairs text[][] := ARRAY[
    -- 1. sent_by in msgs, per-person replies
    [$o$SELECT cv.route_key, m.conversation_id, m.direction, coalesce(m.message_timestamp, m.created_at) ts$o$,
     $o$SELECT cv.route_key, m.conversation_id, m.direction, coalesce(m.message_timestamp, m.created_at) ts, m.sent_by_user_id sent_by$o$],
    [$o$SELECT conversation_id, grp - 1 g, ts FROM runs WHERE direction = 'outbound'$o$,
     $o$SELECT conversation_id, grp - 1 g, ts, sent_by FROM runs WHERE direction = 'outbound'$o$],
    [$o$SELECT w.route_key, extract(epoch FROM rp.ts - w.first_in) / 60 mins$o$,
     $o$SELECT w.route_key, rp.sent_by, extract(epoch FROM rp.ts - w.first_in) / 60 mins$o$],
    [$o$'wa_replies_30d', (SELECT count(*) FROM msgs x WHERE x.direction = 'outbound' AND x.route_key = ANY (pp.routes)),$o$,
     $o$'wa_replies_30d', (SELECT count(*) FROM msgs x WHERE x.direction = 'outbound' AND x.sent_by = pp.id),$o$],
    [$o$'wa_clients_30d', (SELECT count(DISTINCT x.conversation_id) FROM msgs x WHERE x.direction = 'outbound' AND x.route_key = ANY (pp.routes)),$o$,
     $o$'wa_clients_30d', (SELECT count(DISTINCT x.conversation_id) FROM msgs x WHERE x.direction = 'outbound' AND x.sent_by = pp.id),$o$],
    [$o$'reply_minutes', (SELECT round((percentile_cont(0.5) WITHIN GROUP (ORDER BY s.mins))::numeric) FROM speed s WHERE s.route_key = ANY (pp.routes)),$o$,
     $o$'reply_minutes', (SELECT round((percentile_cont(0.5) WITHIN GROUP (ORDER BY s.mins))::numeric) FROM speed s WHERE s.sent_by = pp.id),
      'followups', (SELECT jsonb_build_object('done', count(*) FILTER (WHERE t.status = 'done'),
          'per_day', (SELECT bt.daily_followups_target FROM crm_repair_private.branch_monthly_targets bt WHERE bt.company_id = c AND bt.month_start = m0 AND bt.branch_key = 'barka'),
          'workdays', (SELECT count(*) FROM generate_series(m0, today, interval '1 day') gd WHERE extract(dow FROM gd) BETWEEN 0 AND 4),
          'days_hit', (SELECT count(*) FROM (SELECT t2.task_date FROM public.crm_day_tasks t2 WHERE t2.company_id = c AND t2.assignee = pp.id
                         AND t2.task_date BETWEEN m0 AND today AND t2.status = 'done' GROUP BY 1
                         HAVING count(*) >= coalesce((SELECT bt.daily_followups_target FROM crm_repair_private.branch_monthly_targets bt WHERE bt.company_id = c AND bt.month_start = m0 AND bt.branch_key = 'barka'), 10)) hd))
        FROM public.crm_day_tasks t WHERE t.company_id = c AND t.assignee = pp.id AND t.task_date BETWEEN m0 AND today),$o$],
    -- 3. two more workers
    [$o$(12, 'referrals', 'مسؤول الإحالات', '🤝', ARRAY['crm_referral_tasks_daily'], interval '4 days')$o$,
     $o$(12, 'referrals', 'مسؤول الإحالات', '🤝', ARRAY['crm_referral_tasks_daily'], interval '4 days'),
      (13, 'reminders', 'منبّه «ينتظر ردك»', '⏰', ARRAY['reply_watch'], interval '14 hours'),
      (14, 'day_tasks', 'مخطط «مهامي اليوم»', '🗓️', ARRAY[]::text[], interval '50 hours')$o$],
    [$o$UNION ALL SELECT 'referrals',$o$,
     $o$UNION ALL SELECT 'reminders', (SELECT max(e.created_at) FROM public.whatsapp_automation_events e WHERE e.company_id = c AND e.action_type = 'owner_notify'
                                   AND e.payload->>'event_key' LIKE 'waiting%' AND e.created_at > now() - interval '30 days'),
        (SELECT count(DISTINCT e.payload->>'event_key') FROM public.whatsapp_automation_events e WHERE e.company_id = c AND e.action_type = 'owner_notify'
           AND e.status = 'applied' AND e.payload->>'event_key' LIKE 'waiting%' AND (e.created_at AT TIME ZONE 'Asia/Muscat')::date = today)::text || ' تنبيه اليوم'
      UNION ALL SELECT 'day_tasks', (SELECT max(t.created_at) FROM public.crm_day_tasks t WHERE t.company_id = c AND t.task_date > today - 7),
        (SELECT count(*) FROM public.crm_day_tasks t WHERE t.company_id = c AND t.task_date = today)::text || ' مهمة اليوم'
      UNION ALL SELECT 'referrals',$o$],
    [$o$WHEN d.key = 'hunter' THEN CASE WHEN f.last_out IS NULL THEN 'soon' WHEN$o$,
     $o$WHEN d.key = 'day_tasks' THEN CASE WHEN f.last_out IS NULL THEN 'soon' WHEN f.last_out < now() - d.max_age THEN 'yellow' ELSE 'green' END
          WHEN d.key = 'hunter' THEN CASE WHEN f.last_out IS NULL THEN 'soon' WHEN$o$],
    [$o$WHEN rn.last_run < now() - d.max_age THEN 'yellow'$o$,
     $o$WHEN rn.last_run < now() - d.max_age THEN 'yellow'
          WHEN d.key IN ('audit', 'coach') AND f.last_out < now() - d.max_age THEN 'yellow'$o$],
    [$o$CASE WHEN d.key = 'hunter' THEN f.last_out ELSE rn.last_run END$o$,
     $o$CASE WHEN d.key IN ('hunter', 'day_tasks') THEN f.last_out ELSE rn.last_run END$o$],
    -- 1b. the branch phone line for the boss
    [$o$'workers', workers, 'staff', staff,$o$,
     $o$'workers', workers, 'staff', staff,
    'office_phone', CASE WHEN r IN ('owner', 'manager') THEN (SELECT jsonb_build_object(
        'replies_30d', count(*) FILTER (WHERE m.direction = 'outbound'),
        'clients_30d', count(DISTINCT m.conversation_id) FILTER (WHERE m.direction = 'outbound'),
        'reply_minutes', (SELECT round((percentile_cont(0.5) WITHIN GROUP (ORDER BY s.mins))::numeric) FROM (
           WITH mm AS (SELECT m2.conversation_id, m2.direction, coalesce(m2.message_timestamp, m2.created_at) ts
                         FROM public.whatsapp_messages m2 JOIN public.whatsapp_conversations c2 ON c2.id = m2.conversation_id AND c2.company_id = m2.company_id
                        WHERE m2.company_id = c AND m2.created_at > now() - interval '30 days' AND c2.route_key IN ('barka', 'muscat')
                          AND (m2.direction = 'inbound' OR (m2.direction = 'outbound' AND m2.actor_type = 'human'))),
                rr AS (SELECT *, count(*) FILTER (WHERE direction = 'outbound') OVER (PARTITION BY conversation_id ORDER BY ts ROWS UNBOUNDED PRECEDING) grp FROM mm),
                ww AS (SELECT conversation_id, grp, min(ts) first_in FROM rr WHERE direction = 'inbound' GROUP BY 1, 2),
                pl AS (SELECT conversation_id, grp - 1 g, ts FROM rr WHERE direction = 'outbound')
           SELECT extract(epoch FROM pl.ts - ww.first_in) / 60 mins FROM ww JOIN pl ON pl.conversation_id = ww.conversation_id AND pl.g = ww.grp
            WHERE extract(hour FROM ww.first_in AT TIME ZONE 'Asia/Muscat') BETWEEN 7 AND 21) s))
      FROM public.whatsapp_messages m JOIN public.whatsapp_conversations cv ON cv.id = m.conversation_id AND cv.company_id = m.company_id
     WHERE m.company_id = c AND m.created_at > now() - interval '30 days' AND cv.route_key IN ('barka', 'muscat')
       AND m.direction = 'outbound' AND m.actor_type = 'human') END,$o$]
  ];
  i int;
BEGIN
  IF position('''office_phone''' IN d) > 0 THEN RETURN; END IF;  -- already applied
  FOR i IN 1 .. array_length(pairs, 1) LOOP
    IF position(pairs[i][1] IN d) = 0 THEN RAISE EXCEPTION 'office_snapshot_changed: piece % not found', i; END IF;
    d := replace(d, pairs[i][1], pairs[i][2]);
  END LOOP;
  EXECUTE d;
END $office$;
