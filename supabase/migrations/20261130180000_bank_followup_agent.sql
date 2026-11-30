-- SQL187 (30 Nov 2026, Ahmed «نعم» 6:18 PM on the gaps meeting; rulebook 6.6 and conflict ت3 for this case): a reserved buyer
-- waiting on the bank gets ONE WhatsApp a week from the agent (template financing_followup_ar_v1 «بخصوص التمويل من البنك /
-- طلعت الموافقة ؟»), and Maram calls only when he did not answer it in 2 days. If he wrote to us or we spoke to him that week,
-- nothing goes. Maram still never writes WhatsApp by hand.
--  * reserved_followups_raw = the SQL185 function unchanged (last real contact: his message, ours by hand, a done task, a call).
--  * bank_followup_tick (9:00-20:00 Muscat, not Friday, :17 and :47): for a bank-waiting deal with no real contact for 7 days and
--    no bank WhatsApp row in 7 days, queues one row (kind bank_followup, property_id NULL so the weekly rows never collide on
--    the queue's (kind, property_id, client_id) key) and calls whatsapp-outreach send_approved (it waits on a held chat, skips a
--    paused client, uses the 24-hour text or the approved template). No chat / muted / handoff chat / no approved template /
--    2 automatic messages of any kind unanswered since his last message or our last real contact (decision #43 «2 للكل»),
--    a paused / archived client or an ignored chat → the row is written as skipped, and Maram calls instead. Another automatic
--    message in the last 3 days → waits. A row still waiting after a day is marked stale.
--  * reserved_followups: for a bank-waiting deal `due` now means «Maram calls»: the agent's message went 2+ days ago and he did not
--    answer and no one spoke to him since, or the WhatsApp could not go (skipped / failed / waiting over a day), or he has no
--    chat at all. While the agent's message is still due, Maram gets nothing. last_contact_how = 'whatsapp_unanswered' with the
--    send time, so the 7:12 list writes «العقل أرسل له واتساب يوم .. وما رد». Other reserved deals: unchanged.
-- Rollback: 187-bank-followup-agent.rollback.sql
SET LOCAL lock_timeout = '10s';
DO $$ BEGIN
  IF md5(pg_get_functiondef('crm_repair_private.reserved_followups(uuid)'::regprocedure)) <> '72b0c7842ded2cd7e24114224c81c9b5' THEN
    RAISE EXCEPTION 'SQL187 refused: reserved_followups changed since SQL185, read it again first';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION crm_repair_private.reserved_followups_raw(p_company uuid)
 RETURNS TABLE (deal_id uuid, client_id uuid, client_name text, phone text, stage text, bank_wait boolean,
                every_days integer, last_contact_at timestamptz, last_contact_how text, due boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with d as (
    select d.id, d.client_id, d.stage, k.name, k.phone,
           -- 6.6 (Ahmed 30 Nov 2026): waiting on the bank = once a week
           (d.stage = 'awaiting_finance' or (d.stage = 'deposit' and coalesce(btrim(d.bank_financing), '') not in ('', 'cash', 'كاش', 'no', 'لا'))) as bank_wait,
           right(regexp_replace(coalesce(k.phone, ''), '\D', '', 'g'), 8) as p8
      from public.deals d join public.clients k on k.id = d.client_id
     where d.company_id = p_company and d.merged_into_deal_id is null and d.reservation_cancelled_at is null
       and (d.reservation_confirmed_at is not null or d.stage in ('deposit', 'awaiting_finance', 'finance_approved', 'awaiting_clearance', 'ownership_transfer'))
       and d.stage not in ('closed', 'commission_collected', 'lost')
  ), touch as (
    select d.id,
           (select max(m.message_timestamp) from public.whatsapp_messages m join public.whatsapp_conversations c on c.id = m.conversation_id
             where c.company_id = p_company and (c.client_id = d.client_id or (length(d.p8) = 8 and right(regexp_replace(coalesce(c.customer_phone, c.customer_wa_id, ''), '\D', '', 'g'), 8) = d.p8))
               and (m.direction = 'inbound' or m.actor_type = 'human')) as wa_at,
           -- Ahmed 30 Nov 2026: «اهم شيء ان رسلت له … خلاص هنا مهمتها انتهت»: for a buyer waiting on the bank Maram's weekly try
           -- counts even when he did not answer; for the others a «ما رد» comes back after 2 days
           (select max(t.done_at) from public.crm_day_tasks t
             where t.company_id = p_company and t.status = 'done' and coalesce(t.result_key, '') <> 'moved_to_brain'
               and (d.bank_wait or coalesce(t.result_key, '') <> 'no_answer')
               and (t.client_id = d.client_id or (length(d.p8) = 8 and right(regexp_replace(coalesce(t.phone, ''), '\D', '', 'g'), 8) = d.p8))) as task_at,
           (select max(a.occurred_at) from public.activities a
             where a.company_id = p_company and a.client_id = d.client_id and a.channel = 'call' and a.actor_type = 'human'
               and coalesce(a.after_data ->> 'call_result', '') <> 'no_answer') as call_at
      from d
  )
  select d.id, d.client_id, d.name, d.phone, d.stage, d.bank_wait, case when d.bank_wait then 7 else 2 end,
         greatest(t.wa_at, t.task_at, t.call_at),
         case greatest(t.wa_at, t.task_at, t.call_at) when t.wa_at then 'whatsapp' when t.task_at then 'day_task' when t.call_at then 'call' end,
         greatest(t.wa_at, t.task_at, t.call_at) is null
           or greatest(t.wa_at, t.task_at, t.call_at) < now() - make_interval(days => case when d.bank_wait then 7 else 2 end)
    from d join touch t on t.id = d.id
$function$;
REVOKE ALL ON FUNCTION crm_repair_private.reserved_followups_raw(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION crm_repair_private.reserved_followups(p_company uuid)
 RETURNS TABLE (deal_id uuid, client_id uuid, client_name text, phone text, stage text, bank_wait boolean,
                every_days integer, last_contact_at timestamptz, last_contact_how text, due boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select r.deal_id, r.client_id, r.client_name, r.phone, r.stage, r.bank_wait, r.every_days,
         case when r.bank_wait and b.status = 'sent' and b.sent_at > coalesce(r.last_contact_at, '-infinity') then b.sent_at else r.last_contact_at end,
         case when r.bank_wait and b.status = 'sent' and b.sent_at > coalesce(r.last_contact_at, '-infinity') then 'whatsapp_unanswered' else r.last_contact_how end,
         case when not r.bank_wait then r.due
              -- Maram's call or his message after the agent's WhatsApp: that week is done
              when b.id is not null and coalesce(r.last_contact_at, '-infinity') >= b.created_at then false
              when b.status = 'sent' then b.sent_at < now() - interval '2 days'
                   and coalesce(c.last_inbound_at, '-infinity') < b.sent_at
              when b.status in ('skipped', 'failed') then true
              when b.status in ('approved', 'pending') then b.created_at < now() - interval '1 day'
              -- no row this week yet: the agent writes first; only a buyer with no chat goes straight to Maram
              else r.due and c.id is null end
    from crm_repair_private.reserved_followups_raw(p_company) r
    left join lateral (select q.id, q.status, q.sent_at, q.created_at from public.whatsapp_outreach_queue q
                        where q.kind = 'bank_followup' and q.client_id = r.client_id and q.created_at > now() - interval '7 days'
                        order by q.created_at desc limit 1) b on r.bank_wait
    left join lateral (select x.id, x.last_inbound_at from public.whatsapp_conversations x where x.client_id = r.client_id
                        order by x.last_inbound_at desc nulls last limit 1) c on true
$function$;
REVOKE ALL ON FUNCTION crm_repair_private.reserved_followups(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION crm_repair_private.bank_followup_tick(p_dry boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  co record; r record; v_out jsonb := '[]'::jsonb; v_ids jsonb := '[]'::jsonb; v_secret text; v_qid uuid; v_skip text; v_n int := 0;
  v_hour int := extract(hour FROM now() AT TIME ZONE 'Asia/Muscat');
  v_dow int := extract(dow FROM now() AT TIME ZONE 'Asia/Muscat');
  v_tpl constant text := 'financing_followup_ar_v1';
  v_msgs constant jsonb := jsonb_build_array('بخصوص التمويل من البنك', 'طلعت الموافقة ؟');
BEGIN
  IF NOT p_dry AND (v_hour < 9 OR v_hour >= 20 OR v_dow = 5) THEN RETURN jsonb_build_object('skipped', 'hours', 'hour', v_hour); END IF;
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'crm_reply_agent';
  -- a row still waiting after a day (held chat): Maram is due by then, so it never goes later on its own
  IF NOT p_dry THEN
    UPDATE public.whatsapp_outreach_queue SET status = 'skipped', reason = 'stale'
     WHERE kind = 'bank_followup' AND status IN ('approved', 'pending') AND created_at < now() - interval '1 day';
  END IF;
  FOR co IN SELECT id FROM public.companies LOOP
    FOR r IN
      SELECT f.deal_id, f.client_id, f.client_name, f.last_contact_at,
             c.id AS conv, c.route_key, c.last_inbound_at, c.agent_muted, c.human_handoff_required, c.ignored_at,
             k.followup_suppressed, k.archived,
             -- decision #43 «2 للكل»: automatic messages of every kind since his last WhatsApp or our last real contact
             (SELECT count(*) FROM public.whatsapp_outreach_queue q WHERE q.client_id = f.client_id AND q.status = 'sent'
                AND q.sent_at > greatest(coalesce(c.last_inbound_at, '-infinity'), coalesce(f.last_contact_at, '-infinity'))) AS unanswered,
             EXISTS (SELECT 1 FROM public.whatsapp_outreach_queue q WHERE q.client_id = f.client_id AND q.kind <> 'bank_followup'
                      AND q.status IN ('pending', 'approved', 'sent') AND q.created_at > now() - interval '3 days') AS other_recent
        FROM crm_repair_private.reserved_followups_raw(co.id) f
        JOIN public.clients k ON k.id = f.client_id
        LEFT JOIN LATERAL (SELECT x.* FROM public.whatsapp_conversations x WHERE x.client_id = f.client_id
                            ORDER BY x.last_inbound_at DESC NULLS LAST LIMIT 1) c ON true
       WHERE f.bank_wait
         AND (f.last_contact_at IS NULL OR f.last_contact_at < now() - interval '7 days')
         AND NOT EXISTS (SELECT 1 FROM public.whatsapp_outreach_queue q WHERE q.kind = 'bank_followup' AND q.client_id = f.client_id
                          AND q.created_at > now() - interval '7 days')
    LOOP
      -- no chat: reserved_followups sends him to Maram. Another automatic message in the last 3 days (e.g. the request follow-up
      -- «بخصوص التمويل طلعت الموافقة ؟»): try again later, so he never gets two in a row
      CONTINUE WHEN r.conv IS NULL OR r.other_recent;
      CONTINUE WHEN v_n >= 10;
      -- every other «no WhatsApp» case still writes a skipped row, so Maram calls him as under SQL185
      v_skip := CASE WHEN coalesce(r.archived, false) OR coalesce(r.followup_suppressed, false) OR r.ignored_at IS NOT NULL THEN 'client_paused_or_ignored'
                     WHEN coalesce(r.agent_muted, false) OR coalesce(r.human_handoff_required, false) THEN 'chat_muted_or_handoff'
                     WHEN public.crm_chat_hold(r.conv) IS NOT NULL THEN 'chat_held'
                     WHEN r.unanswered >= 2 THEN 'two_unanswered'
                     WHEN NOT EXISTS (SELECT 1 FROM public.whatsapp_template_registry tr WHERE tr.route_key = r.route_key
                                       AND tr.template_name = v_tpl AND upper(tr.status) = 'APPROVED') THEN 'no_template'
                END;
      v_n := v_n + 1;
      v_out := v_out || jsonb_build_object('client', r.client_name, 'deal', r.deal_id, 'last_contact', r.last_contact_at, 'skip', v_skip);
      CONTINUE WHEN p_dry;
      INSERT INTO public.whatsapp_outreach_queue (company_id, kind, property_id, client_id, conversation_id, route_key, step, status,
                                                  approved_at, scheduled_for, template_name, template_params, messages, summary, auto_ok, dry_run, reason)
      VALUES (co.id, 'bank_followup', NULL, r.client_id, r.conv, r.route_key, 'weekly', CASE WHEN v_skip IS NULL THEN 'approved' ELSE 'skipped' END,
              now(), now(), v_tpl, jsonb_build_array('من البنك'), v_msgs, 'متابعة الحاجز عند البنك (مرة بالأسبوع)', true, false,
              coalesce(v_skip, 'bank_followup:' || r.deal_id))
      RETURNING id INTO v_qid;
      IF v_skip IS NULL THEN v_ids := v_ids || to_jsonb(v_qid); END IF;
    END LOOP;
  END LOOP;
  IF NOT p_dry AND jsonb_array_length(v_ids) > 0 THEN
    PERFORM net.http_post(url := 'https://dmsckqjkcnsfmnzfjczz.supabase.co/functions/v1/whatsapp-outreach',
      headers := jsonb_build_object('content-type', 'application/json', 'x-crm-agent', v_secret),
      body := jsonb_build_object('action', 'send_approved', 'ids', v_ids));
  END IF;
  RETURN jsonb_build_object('dry', p_dry, 'hour', v_hour, 'cases', v_out);
END $function$;
REVOKE ALL ON FUNCTION crm_repair_private.bank_followup_tick(boolean) FROM PUBLIC, anon, authenticated;

SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'bank_followup_tick';
-- :17 and :47, 9:17 AM to 7:47 PM Muscat (05:17-15:47 UTC)
SELECT cron.schedule('bank_followup_tick', '17,47 5-15 * * *', $c$ select crm_repair_private.bank_followup_tick(); $c$);
