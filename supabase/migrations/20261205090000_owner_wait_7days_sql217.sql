-- SQL217 (5 Dec 2026): an owner who wrote and got no answer is never forgotten after 12 hours.
-- Why: owner 96117505 answered Maram on Wed 2 Dec 15:46 («نعم ممكن، بس أبي أفهم نظام العمل»). reply_watch sent Ahmed ONE
-- reminder at 16:52, then the chat left the 12-hour window and no list, reminder or check showed it again for 3 days.
-- Ahmed 5 Dec: «حاول ما تغلط هذه الاغلاط مرة ثانية … وفريق التدقيق وينهم؟».
-- 1) reply_watch owner_wait: window 12 hours -> 7 days. After the first 12 hours it reminds only at 8 AM and 2 PM Muscat
--    (not Friday), still max 2 a day per chat and folded into the hourly digest (SQL208).
-- 2) consistency_check: new 'owner_waiting_over_24h' (severity fix) lists every owner/office-call chat whose real last
--    message waits more than 24 hours (14 days back), so the daily check and every report shows it by name.
-- Rollback: rerun the function bodies from SQL208 (reply_watch) and the previous consistency_check (SQL205 era).

DO $mig$
DECLARE f text; v_old text; v_new text;
BEGIN
  f := pg_get_functiondef('crm_repair_private.reply_watch(boolean)'::regprocedure);
  v_old := $x$AND w.last_inbound_at BETWEEN now() - interval '12 hours' AND now() - interval '60 minutes'$x$;
  v_new := $x$AND w.last_inbound_at BETWEEN now() - interval '7 days' AND now() - interval '60 minutes'
       AND (w.last_inbound_at > now() - interval '12 hours'
            OR (v_hour IN (8, 14) AND extract(dow FROM now() AT TIME ZONE 'Asia/Muscat') <> 5))$x$;
  IF (length(f) - length(replace(f, v_old, ''))) / length(v_old) <> 1 THEN
    RAISE EXCEPTION 'SQL217: reply_watch owner window line not found exactly once';
  END IF;
  EXECUTE replace(f, v_old, v_new);
END $mig$;

DO $mig$
DECLARE f text; v_anchor text; v_add text;
BEGIN
  f := pg_get_functiondef('crm_repair_private.consistency_check()'::regprocedure);
  IF position('owner_waiting_over_24h' IN f) > 0 THEN RETURN; END IF;
  v_anchor := $x$  -- i. reply-audit findings nobody decided yet$x$;
  v_add := $x$  -- h2. SQL217: an owner / office-call chat (agent muted) whose real last message waits over 24 hours
  RETURN QUERY
  SELECT 'owner_waiting_over_24h', 'fix', count(*)::int,
         left(string_agg(coalesce(nullif(c.customer_name, ''), '؟') || ' (' || right(c.customer_phone, 8) || ') من '
                         || to_char(c.last_inbound_at AT TIME ZONE 'Asia/Muscat', 'DD Mon HH24:MI') || ': ' || left(coalesce(nullif(lm.body, ''), nullif(lm.transcript, ''), '(' || lm.message_type || ')'), 50),
                         ' | ' ORDER BY c.last_inbound_at DESC), 1200)
    FROM public.whatsapp_conversations c
    CROSS JOIN LATERAL (SELECT m.message_type, m.body, m.transcript FROM public.whatsapp_messages m
                         WHERE m.conversation_id = c.id AND m.direction = 'inbound' AND m.message_type NOT IN ('reaction', 'edit', 'revoke', 'system', 'unsupported', 'sticker')
                         ORDER BY m.created_at DESC LIMIT 1) lm
   WHERE coalesce(c.agent_muted, false) AND c.direct_contact_kind IN ('owner', 'office_call')
     AND c.ignored_at IS NULL AND coalesce(c.ignore_kind, '') = ''
     AND c.last_inbound_at > coalesce(c.last_outbound_at, 'epoch')
     AND c.last_inbound_at < now() - interval '24 hours' AND c.last_inbound_at > now() - interval '14 days'
     AND NOT EXISTS (SELECT 1 FROM public.profiles op WHERE op.company_id = c.company_id AND op.role = 'owner' AND op.is_active
                      AND right(regexp_replace(coalesce(op.phone, ''), '\D', '', 'g'), 8) <> ''
                      AND right(regexp_replace(coalesce(op.phone, ''), '\D', '', 'g'), 8) = right(regexp_replace(coalesce(c.customer_wa_id, c.customer_phone, ''), '\D', '', 'g'), 8))
     AND NOT EXISTS (SELECT 1 FROM crm_repair_private.reply_watch_snooze s WHERE s.conversation_id = c.id AND s.until > now())
     AND NOT (lm.message_type = 'text' AND coalesce(lm.body, '') ~ '^\s*(شكرا|شكراً|مشكور|مشكورين|يعطيك العافي[هة]|الله يعطيك العافي[هة]|تمام|اوكي|أوكي|ok|okay|العفو|طيب|ان شاء الله|إن شاء الله|انشاءالله|حياك|وعليكم السلام|بنعم[هة]|بخير|الحمد ?لله)[\s!.،,🌹👍🙏❤️]*$')
  HAVING count(*) > 0;

$x$;
  IF position(v_anchor IN f) = 0 THEN RAISE EXCEPTION 'SQL217: consistency_check anchor not found'; END IF;
  EXECUTE replace(f, v_anchor, v_add || v_anchor);
END $mig$;
