-- Rollback of SQL187: back to SQL185 (Maram's weekly call from the 7:12 list, no agent WhatsApp). Queue rows stay as history.
SET LOCAL lock_timeout = '10s';
SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'bank_followup_tick';
DROP FUNCTION IF EXISTS crm_repair_private.bank_followup_tick(boolean);
UPDATE public.whatsapp_outreach_queue SET status = 'skipped', reason = 'rolled_back' WHERE kind = 'bank_followup' AND status IN ('approved', 'pending');
CREATE OR REPLACE FUNCTION crm_repair_private.reserved_followups(p_company uuid)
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
REVOKE ALL ON FUNCTION crm_repair_private.reserved_followups(uuid) FROM PUBLIC, anon, authenticated;
DROP FUNCTION IF EXISTS crm_repair_private.reserved_followups_raw(uuid);
