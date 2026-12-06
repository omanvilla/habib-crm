-- SQL227 (6 Dec 2026): an owner who wanted to list is never dropped again.
-- Why: Ahmed 6 Dec 8:07 AM: an Indian owner (94026584) offered villas at 60–66k by voice notes on 18 Nov
-- («الفيلا رقم واحد، الفيلا رقم اثنين، موجود») and nobody answered for 18 days. He was saved with no type (cold), so he
-- was never in owner_leads, and owner_waiting_over_24h only looks at muted owner chats for 14 days.
-- Ahmed: «أنا مستغرب أنتوا كيف ما قاسين تطلعوا بهذه النقاط أبدا».
-- 1) crm_repair_private.owner_leads_dropped(days default 30): every open/studied owner_lead OR any client whose messages
--    look like a seller (inbound «للبيع/عندي فيلا/تاوزند/my villa…», or we wrote «regarding your villas/بخصوص عقارك»)
--    whose LAST real message is theirs and waits > 24 hours. Skips buyers/tenants, polite closers, clear «ما يناسبني»,
--    and the office's own numbers.
-- 2) consistency_check: new 'owner_lead_dropped' (severity fix) with the names, so the daily check and the morning report
--    show it until someone answers.
-- Rollback: drop function crm_repair_private.owner_leads_dropped(int); re-run consistency_check from SQL217 era
--    (remove the h3 block).
create or replace function crm_repair_private.owner_leads_dropped(p_days int default 30)
returns table(phone8 text, name text, source text, area text, price text, last_inbound_muscat timestamp, waiting_days int, last_text text)
language sql stable security definer set search_path = public, crm_repair_private as $f$
  with msgs as (
    select m.client_id, m.direction, m.created_at, m.message_type,
           coalesce(nullif(m.body, ''), m.transcript, '') txt
      from public.whatsapp_messages m
     where m.client_id is not null
       and m.created_at > now() - make_interval(days => greatest(p_days, 1) + 30)
       and m.message_type not in ('reaction', 'edit', 'revoke', 'system', 'unsupported', 'sticker')),
  last_m as (select distinct on (client_id) client_id, direction, created_at, txt, message_type
               from msgs order by client_id, created_at desc),
  signal as (
    select client_id from msgs
     where (direction = 'inbound' and txt ~* '(للبيع|ابيع|أبيع|نبيع|عندي فيل|عندي بيت|عندي ارض|عندي أرض|فيلتين|فلتين|ابي اعرض|أبي أعرض|اريد اعرض|أريد أعرض|تاوزند|thousand|for sale|sell my|my villa|selling)')
        or (direction = 'outbound' and txt ~* '(regarding your villas|بخصوص عقارك|حاب تعرضها|دراسة سعر عقارك)')
     group by client_id),
  cand as (
    select ol.client_id, 'owner_lead'::text src, ol.area, ol.price::text price
      from public.owner_leads ol where ol.status in ('open', 'studied') and ol.client_id is not null
    union all
    select s.client_id, 'seller_words', null, null from signal s
     where not exists (select 1 from public.owner_leads ol where ol.client_id = s.client_id))
  select right(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g'), 8), c.name,
         string_agg(distinct cand.src, ','), max(cand.area), max(cand.price),
         (lm.created_at at time zone 'Asia/Muscat')::timestamp,
         extract(day from now() - lm.created_at)::int,
         left(case when lm.txt = '' then '(' || lm.message_type || ')' else lm.txt end, 80)
    from cand
    join public.clients c on c.id = cand.client_id
    join last_m lm on lm.client_id = c.id
   where lm.direction = 'inbound'
     and lm.created_at < now() - interval '24 hours'
     and lm.created_at > now() - make_interval(days => greatest(p_days, 1))
     and coalesce(c.client_type::text, '') not in ('buyer', 'tenant')
     -- polite closers and clear "no" are not a dropped owner
     and not (lm.message_type = 'text' and lm.txt ~ '^\s*(شكرا|شكراً|مشكور|مشكورين|يعطيك العافي[هة]|الله يعطيك العافي[هة]|تمام|اوكي|أوكي|ok|okay|العفو|طيب|ان شاء الله|إن شاء الله|انشاءالله|ان شاءالله|حياك|وعليكم السلام|بنعم[هة]|بخير|الحمد ?لله|ايوا شكرا|تم)[\s!.،,🌹👍🙏❤️]*$')
     and lm.txt !~ '(ما يناسبني|ما ناسب|ما مناسب|ما يناسبنا|مب مناسب|سعركم ما)'
     -- the office's own numbers are not owners
     and not exists (select 1 from public.profiles op where op.company_id = c.company_id and op.is_active
                      and right(regexp_replace(coalesce(op.phone, ''), '\D', '', 'g'), 8) <> ''
                      and right(regexp_replace(coalesce(op.phone, ''), '\D', '', 'g'), 8) = right(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g'), 8))
   group by c.id, c.phone, c.name, lm.created_at, lm.txt, lm.message_type
   order by lm.created_at desc
$f$;
revoke all on function crm_repair_private.owner_leads_dropped(int) from public, anon, authenticated;

DO $mig$
DECLARE f text; v_anchor text; v_add text;
BEGIN
  f := pg_get_functiondef('crm_repair_private.consistency_check()'::regprocedure);
  IF position('owner_lead_dropped' IN f) > 0 THEN RETURN; END IF;
  v_anchor := $x$  -- i. reply-audit findings nobody decided yet$x$;
  v_add := $x$  -- h3. SQL227: an owner who wanted to list (owner_lead or seller words) and whose last message waits > 24h
  RETURN QUERY
  SELECT 'owner_lead_dropped', 'fix', count(*)::int,
         left(string_agg(coalesce(nullif(d.name, ''), '؟') || ' (' || d.phone8 || ') ' || d.waiting_days || ' يوم: ' || left(d.last_text, 40),
                         ' | ' ORDER BY d.last_inbound_muscat DESC), 1200)
    FROM crm_repair_private.owner_leads_dropped(30) d
  HAVING count(*) > 0;

$x$;
  IF position(v_anchor IN f) = 0 THEN RAISE EXCEPTION 'SQL227: consistency_check anchor not found'; END IF;
  EXECUTE replace(f, v_anchor, v_add || v_anchor);
END $mig$;
