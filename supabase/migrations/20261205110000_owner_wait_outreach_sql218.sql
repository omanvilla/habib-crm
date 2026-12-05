-- SQL218 (5 Dec 2026): the owner-wait reminder and the daily check also cover owners Maram reached through ads
-- (OmanReal etc.) whose chat is not marked owner/office_call or not muted (buyer/null). Ahmed 5 Dec, via the shoot thread:
-- replies to Maram's 1 Dec OmanReal openers were lost this way (e.g. 96270588 «كل اللي معي رسلتله ليكم» since 2 Dec).
-- A chat counts as an owner chat when, in the last 30 days, we sent the owner opener («شفنا إعلانك» or
-- «العقار باسمك ولا تعرضه»). Unmuted chats already handed to a person stay in the first («waiting») branch only.
-- Builds on SQL217. Rollback: rerun SQL217 bodies (reply_watch from SQL208 + SQL217 replace, consistency_check SQL217).

DO $mig$
DECLARE f text; v_old1 text; v_new1 text; v_old2 text; v_new2 text;
BEGIN
  f := pg_get_functiondef('crm_repair_private.reply_watch(boolean)'::regprocedure);
  v_old1 := $x$SELECT CASE WHEN w.direct_contact_kind IN ('owner', 'office_call') THEN 'owner_wait' ELSE 'audit_wait' END$x$;
  v_new1 := $x$SELECT CASE WHEN coalesce(w.agent_muted, false) AND coalesce(w.agent_muted_reason, '') LIKE 'فحص الردود:%' AND coalesce(w.direct_contact_kind, '') NOT IN ('owner', 'office_call') THEN 'audit_wait' ELSE 'owner_wait' END$x$;
  v_old2 := $x$WHERE w.route_key IN ('barka', 'muscat') AND coalesce(w.agent_muted, false)
       AND (w.direct_contact_kind IN ('owner', 'office_call') OR coalesce(w.agent_muted_reason, '') LIKE 'فحص الردود:%')$x$;
  v_new2 := $x$WHERE w.route_key IN ('barka', 'muscat')
       AND ((coalesce(w.agent_muted, false) AND (w.direct_contact_kind IN ('owner', 'office_call') OR coalesce(w.agent_muted_reason, '') LIKE 'فحص الردود:%'))
            OR (NOT (NOT coalesce(w.agent_muted, false) AND w.human_handoff_required)
                AND EXISTS (SELECT 1 FROM public.whatsapp_messages om WHERE om.conversation_id = w.id AND om.direction = 'outbound'
                             AND om.created_at > now() - interval '30 days' AND om.body ~ '(شفنا إعلانك|العقار باسمك ولا تعرضه)')))$x$;
  IF position(v_old1 IN f) = 0 OR position(v_old2 IN f) = 0 THEN RAISE EXCEPTION 'SQL218: reply_watch anchors not found'; END IF;
  EXECUTE replace(replace(f, v_old1, v_new1), v_old2, v_new2);

  f := pg_get_functiondef('crm_repair_private.consistency_check()'::regprocedure);
  v_old1 := $x$WHERE coalesce(c.agent_muted, false) AND c.direct_contact_kind IN ('owner', 'office_call')$x$;
  v_new1 := $x$WHERE ((coalesce(c.agent_muted, false) AND c.direct_contact_kind IN ('owner', 'office_call'))
            OR EXISTS (SELECT 1 FROM public.whatsapp_messages om WHERE om.conversation_id = c.id AND om.direction = 'outbound'
                        AND om.created_at > now() - interval '30 days' AND om.body ~ '(شفنا إعلانك|العقار باسمك ولا تعرضه)'))$x$;
  IF position(v_old1 IN f) = 0 THEN RAISE EXCEPTION 'SQL218: consistency_check anchor not found'; END IF;
  EXECUTE replace(f, v_old1, v_new1);
END $mig$;
