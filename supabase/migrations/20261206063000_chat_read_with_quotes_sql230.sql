-- SQL230 (6 Dec 2026): read a chat WITH the quoted message of every reply.
-- Why: Ahmed 6 Dec 10:18 «سويت ريبلاي على الرسالة … سالتها المالك فهي كتبت لي ايوه … كيف ما قدرت تقراها».
--   Claude read the Ahmed–Maram chat in time order without reply_to_message_id, so Ahmed's «المالك ؟» (a reply on the
--   95112055 message) and Maram's «ايوا» looked like they were about the next message (99385584).
-- crm_repair_private.chat_read(phone8, minutes): every message in time order + the text it quotes (reply_to_message_id ->
--   whatsapp_message_id) + audio transcript. Any thread reading a chat for a report uses this, not a raw select.
-- Rollback: drop function crm_repair_private.chat_read(text, int).
create or replace function crm_repair_private.chat_read(p_phone8 text, p_minutes int default 180)
returns table(at_muscat timestamp, direction text, line text, msg_type text, body text, quoted text)
language sql stable security definer set search_path = public as $f$
  select (m.created_at at time zone 'Asia/Muscat')::timestamp, m.direction::text,
         case m.recipient_wa_id when '640498595822277' then 'barka' when '813221921874080' then 'muscat'
              else case m.sender_wa_id when '96892344273' then 'barka' when '96871770030' then 'muscat' else coalesce(m.sender_wa_id, '') end end,
         m.message_type::text,
         coalesce(nullif(m.body, ''), nullif(m.transcript, ''), '(' || m.message_type || ')'),
         case when m.reply_to_message_id is null then null
              else coalesce(left(coalesce(nullif(q.body, ''), q.transcript, '(' || q.message_type || ')'), 160), '(رد على رسالة مب موجودة عندنا)') end
    from public.whatsapp_messages m
    join public.clients c on c.id = m.client_id
    left join public.whatsapp_messages q on q.whatsapp_message_id = m.reply_to_message_id
   where right(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g'), 8) = right(regexp_replace(p_phone8, '\D', '', 'g'), 8)
     and m.created_at > now() - make_interval(mins => greatest(p_minutes, 1))
     and m.message_type not in ('reaction', 'edit', 'revoke', 'system')
   order by m.created_at
$f$;
revoke all on function crm_repair_private.chat_read(text, int) from public, anon, authenticated;
