-- SQL233: owner map links / location pins in WhatsApp go onto the owner's open lead.
-- Cause (6 Dec, Sharifa 97202112): Meta never delivered her two location bubbles to the
-- webhook (no event at all, not even "unsupported"); her later text had a maps link but
-- nothing copied owner links to owner_leads, so the lead had no location.
create or replace function crm_repair_private.owner_location_to_lead()
returns trigger language plpgsql security definer set search_path = public, crm_repair_private as $$
declare v_url text; v_lead uuid;
begin
  if new.direction <> 'inbound' or new.conversation_id is null then return new; end if;
  if new.message_type = 'location' and (new.raw_payload->'location'->>'latitude') is not null then
    v_url := 'https://maps.google.com/?q=' || (new.raw_payload->'location'->>'latitude') || ',' || (new.raw_payload->'location'->>'longitude');
  else
    v_url := substring(coalesce(new.body,'') from '(https?://(maps\.app\.goo\.gl|goo\.gl/maps|(www\.)?google\.[a-z.]+/maps|maps\.google\.[a-z.]+)[^\s]*)');
  end if;
  if v_url is null then return new; end if;
  select id into v_lead from owner_leads
   where conversation_id = new.conversation_id and status in ('open','studied','new')
   order by updated_at desc nulls last limit 1;
  if v_lead is null then return new; end if;
  update owner_leads
     set visit_instructions = concat_ws(chr(10), nullif(visit_instructions,''), '📍 لوكيشن من المالك ' || to_char(new.created_at at time zone 'Asia/Muscat','DD/MM') || ': ' || v_url),
         updated_at = now()
   where id = v_lead and position(v_url in coalesce(visit_instructions,'')) = 0;
  return new;
exception when others then
  return new; -- never block message storage
end $$;

drop trigger if exists crm_owner_location_to_lead on public.whatsapp_messages;
create trigger crm_owner_location_to_lead after insert on public.whatsapp_messages
  for each row execute function crm_repair_private.owner_location_to_lead();

-- Backfill last 3 days (today's Sharifa link included).
do $$ declare r record; begin
  for r in select m.* from whatsapp_messages m
            where m.direction='inbound' and m.created_at > now() - interval '3 days'
              and (m.message_type='location' or m.body ~ '(maps\.app\.goo\.gl|goo\.gl/maps|google\.[a-z.]+/maps|maps\.google\.)')
            order by m.created_at loop
    declare v_url text; v_lead uuid; begin
      if r.message_type='location' and (r.raw_payload->'location'->>'latitude') is not null then
        v_url := 'https://maps.google.com/?q=' || (r.raw_payload->'location'->>'latitude') || ',' || (r.raw_payload->'location'->>'longitude');
      else
        v_url := substring(coalesce(r.body,'') from '(https?://(maps\.app\.goo\.gl|goo\.gl/maps|(www\.)?google\.[a-z.]+/maps|maps\.google\.[a-z.]+)[^\s]*)');
      end if;
      continue when v_url is null;
      select id into v_lead from owner_leads where conversation_id=r.conversation_id and status in ('open','studied','new') order by updated_at desc nulls last limit 1;
      continue when v_lead is null;
      update owner_leads set visit_instructions = concat_ws(chr(10), nullif(visit_instructions,''), '📍 لوكيشن من المالك ' || to_char(r.created_at at time zone 'Asia/Muscat','DD/MM') || ': ' || v_url), updated_at=now()
       where id=v_lead and position(v_url in coalesce(visit_instructions,''))=0;
    end;
  end loop;
end $$;
