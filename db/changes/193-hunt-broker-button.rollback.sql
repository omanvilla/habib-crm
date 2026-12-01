-- SQL193 rollback: back to the SQL185 version (owner_leads only). Hunt rows already marked broker stay.
CREATE OR REPLACE FUNCTION crm_repair_private.day_task_mark_broker()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare p8 text := right(regexp_replace(coalesce(new.phone, ''), '\D', '', 'g'), 8);
begin
  if new.kind = 'owner' and new.result_key = 'broker' and new.status = 'done' and old.result_key is distinct from 'broker' and length(p8) = 8 then
    update public.owner_leads l
       set party_kind = 'broker', party_note = left(coalesce(nullif(new.result_note, ''), 'مرام: طلع وسيط'), 300), updated_at = now()
     where l.company_id = new.company_id and l.party_kind <> 'broker' and l.status in ('open', 'studied')
       and (l.client_id = new.client_id
            or exists (select 1 from public.whatsapp_conversations c where c.id = l.conversation_id
                        and right(regexp_replace(coalesce(c.customer_phone, c.customer_wa_id, ''), '\D', '', 'g'), 8) = p8)
            or exists (select 1 from public.clients k where k.id = l.client_id
                        and right(regexp_replace(coalesce(k.phone, ''), '\D', '', 'g'), 8) = p8));
  end if;
  return new;
end $function$;
REVOKE ALL ON FUNCTION crm_repair_private.day_task_mark_broker() FROM PUBLIC, anon, authenticated;
