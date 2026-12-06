-- SQL228 (6 Dec 2026): appointments agreed by hand in WhatsApp but never saved in the CRM.
-- Why: Ahmed 6 Dec 9:37 «حلمي بيجي الساعة 11 … ما ذكرت اللي في الجدول. ليش؟». Maram agreed «الاحد؟ / ١١ / ايوا زين»
--   with Helmi on 2 Dec in the chat; no appointments/viewings row was created, so the day schedule (built from CRM rows)
--   did not show it. Same gap found for Saud 4:30 and the Areej broker 3:00 today.
-- 1) crm_repair_private.chat_appointments_unlogged(p_days): an outbound invitation/time (day name, بكره, الساعة N,
--    office invite, bare hour) answered within 3h by the client with an hour or an OK, and the client has no
--    appointment (from 12h ago) and no viewing today or later.
-- 2) consistency_check: 'chat_appointment_unlogged' (severity fix) so the daily check / day schedule list them.
-- Rollback: drop function crm_repair_private.chat_appointments_unlogged(int); remove the h4 block from consistency_check.
create or replace function crm_repair_private.chat_appointments_unlogged(p_days int default 7)
returns table(phone8 text, name text, client_type text, agreed_at_muscat timestamp, our_text text, their_text text)
language sql stable security definer set search_path = public, crm_repair_private as $f$
  with m as (
    select m.client_id, m.direction, m.created_at, coalesce(nullif(m.body, ''), m.transcript, '') b
      from public.whatsapp_messages m
     where m.client_id is not null
       and m.created_at > now() - make_interval(days => greatest(p_days, 1))
       and m.message_type in ('text', 'audio')),
  inv as (
    select o.client_id, o.created_at, o.b ob, i.b ib, i.created_at it
      from m o
      join lateral (select * from m i
                     where i.client_id = o.client_id and i.direction = 'inbound'
                       and i.created_at between o.created_at and o.created_at + interval '3 hours'
                     order by i.created_at limit 1) i on true
     where o.direction = 'outbound'
       and o.b ~ '(الاحد|الأحد|الاثنين|الإثنين|الثلاثاء|الاربعاء|الأربعاء|الخميس|بكره|بكرة|باجر|نترياك|نتريّاك|تمرنا المكتب|تجي المكتب|تزورنا|موقع المكتب|الساعه [0-9٠-٩]|الساعة [0-9٠-٩]|^ *[0-9٠-٩]{1,2}( *(ونص|وربع|الصبح|العصر|المغرب))? *$)'
       and i.b ~ '(^ *[0-9٠-٩]{1,2}|مناسب|تمام|زين|اوكي|أوكي|ان شاء ?الله|إن شاء ?الله|ايوا|أيوه|ايوه|اكيد|أكيد|ساعة كم|الساعه كم|الساعة كم)'
       and i.b !~ '(ما يناسب|ما أقدر|ما اقدر|ما بيصير|مشغول|برد عليك|بشوف الأهل)')
  select right(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g'), 8), c.name, c.client_type::text,
         (max(inv.it) at time zone 'Asia/Muscat')::timestamp,
         (array_agg(left(inv.ob, 80) order by inv.created_at desc))[1],
         (array_agg(left(inv.ib, 60) order by inv.created_at desc))[1]
    from inv join public.clients c on c.id = inv.client_id
   where not exists (select 1 from public.appointments a where a.client_id = c.id and a.appointment_at > now() - interval '12 hours')
     and not exists (select 1 from public.viewings v where v.client_id = c.id and v.viewing_date >= (now() at time zone 'Asia/Muscat')::date
                       and not coalesce(v.archived, false))
     and right(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g'), 8) not in ('92344273', '71770030', '90944469')
   group by c.id
$f$;
revoke all on function crm_repair_private.chat_appointments_unlogged(int) from public, anon, authenticated;

DO $mig$
DECLARE f text; v_anchor text; v_add text;
BEGIN
  f := pg_get_functiondef('crm_repair_private.consistency_check()'::regprocedure);
  IF position('chat_appointment_unlogged' IN f) > 0 THEN RETURN; END IF;
  v_anchor := $x$  -- i. reply-audit findings nobody decided yet$x$;
  v_add := $x$  -- h4. SQL228: a time agreed in WhatsApp (last 3 days) with no appointment/viewing row
  RETURN QUERY
  SELECT 'chat_appointment_unlogged', 'fix', count(*)::int,
         left(string_agg(coalesce(nullif(u.name, ''), '؟') || ' (' || u.phone8 || ') ' || to_char(u.agreed_at_muscat, 'DD/MM HH24:MI') || ': ' || left(u.our_text, 40) || ' ← ' || left(u.their_text, 20),
                         ' | ' ORDER BY u.agreed_at_muscat DESC), 1200)
    FROM crm_repair_private.chat_appointments_unlogged(3) u
  HAVING count(*) > 0;

$x$;
  IF position(v_anchor IN f) = 0 THEN RAISE EXCEPTION 'SQL228: consistency_check anchor not found'; END IF;
  EXECUTE replace(f, v_anchor, v_add || v_anchor);
END $mig$;
