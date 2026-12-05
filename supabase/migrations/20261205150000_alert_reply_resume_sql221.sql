-- SQL221 / R174 (5 Dec 2026). Ahmed answered an alert about Yousef Al-Nabhani on the Muscat alert line with a WhatsApp Reply:
-- «سوي انت كل هذا», then a voice note «هذا الرد المقترح اللي إنت قلت عنه هو اللي تسويه، لازم». Both were saved
-- (owner_alert_replies, SQL215) but nothing reached the client: the agent only reads Ahmed's reply when the client writes again,
-- and the voice note was never turned into text. Ahmed then asked for his reply to be understood and carried out at once.
--
-- 1) whatsapp-owner-hot-alert (owner_reply) now transcribes a voice reply into owner_alert_replies.body (no SQL here).
-- 2) alert_reply_resume_tick (every minute): once Ahmed has stopped writing on an alert for 90 seconds (a voice note is waited
--    for up to 4 minutes for its text), the reply agent is asked to carry out what he said on the client's last message
--    (whatsapp-reply-agent resume + alert_reply_id). Nothing is sent, and Ahmed is told why, when that would clash:
--    the client wrote again after the alert, or the chat got any message after the client's last one, or the client's last
--    message is older than 23 hours (free text is closed at 24), or the chat is muted. Photos or videos alone are only kept.
-- 3) The next minutes, Ahmed gets one line on the alert line: what the agent sent, or that it sent nothing and why.
--
-- The cron job is created by SQL221b at the reply agent publish (Ahmed's card), so the old agent is never called this way.
-- Rollback: select cron.unschedule('alert_reply_resume_tick'); the columns stay (nullable, unused).

ALTER TABLE public.owner_alert_replies
  ADD COLUMN IF NOT EXISTS resume_status text,
  ADD COLUMN IF NOT EXISTS resume_at timestamptz,
  ADD COLUMN IF NOT EXISTS resume_message_id uuid;

CREATE INDEX IF NOT EXISTS owner_alert_replies_resume_idx ON public.owner_alert_replies (created_at) WHERE resume_status IS NULL OR resume_status = 'called';

CREATE OR REPLACE FUNCTION crm_repair_private.alert_reply_resume_tick()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE g record; g_words boolean; g_audio boolean; r record; c record; li record; d record; v_secret text; v_ev timestamptz; v_lo timestamptz; v_mode text;
        v_status text; v_name text; v_text text; v_why text; n integer := 0;
BEGIN
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'crm_reply_agent';
  IF v_secret IS NULL THEN RETURN 0; END IF;

  -- (a) Ahmed finished answering an alert: carry it out, or say why not. A round = his rows on the alert not handled yet.
  -- (review 5 Dec) only a WhatsApp Reply on the alert (linked_by quote) starts a round; a message without Reply counts with
  -- it only within 3 minutes after it (a voice note right after the text). A message without Reply alone is only kept.
  FOR g IN
    SELECT x.alert_event_id, max(x.created_at) AS last_at,
           coalesce((array_agg(x.id ORDER BY x.created_at DESC) FILTER (WHERE x.linked_by = 'quote'))[1], (array_agg(x.id ORDER BY x.created_at DESC))[1]) AS last_id,
           (array_agg(x.conversation_id ORDER BY x.created_at DESC))[1] AS conv_id, (array_agg(x.company_id))[1] AS company_id,
           (array_agg(x.client_id ORDER BY x.created_at DESC))[1] AS client_id,
           max(x.created_at) FILTER (WHERE x.linked_by = 'quote') AS quote_at,
           array_agg(x.id) AS ids
      FROM public.owner_alert_replies x
     WHERE x.alert_event_id IS NOT NULL AND x.conversation_id IS NOT NULL AND x.resume_status IS NULL AND x.created_at > now() - interval '30 minutes'
     GROUP BY x.alert_event_id
    HAVING max(x.created_at) < now() - interval '90 seconds'
     LIMIT 5
  LOOP
    SELECT bool_or(x.message_type IN ('text', 'audio') AND coalesce(btrim(x.body), '') <> ''),
           bool_or(x.message_type = 'audio' AND coalesce(btrim(x.body), '') = '' AND x.created_at > now() - interval '4 minutes')
      INTO g_words, g_audio
      FROM public.owner_alert_replies x
     WHERE x.id = ANY (g.ids) AND g.quote_at IS NOT NULL AND (x.linked_by = 'quote' OR x.created_at <= g.quote_at + interval '3 minutes');
    IF coalesce(g_audio, false) THEN CONTINUE; END IF;
    SELECT e.created_at INTO v_ev FROM public.whatsapp_automation_events e WHERE e.id = g.alert_event_id;
    SELECT wc.id, wc.route_key, wc.agent_muted, wc.customer_name INTO c FROM public.whatsapp_conversations wc WHERE wc.id = g.conv_id;
    SELECT m.id, m.message_timestamp INTO li FROM public.whatsapp_messages m
     WHERE m.conversation_id = g.conv_id AND m.direction = 'inbound' ORDER BY m.message_timestamp DESC, m.created_at DESC LIMIT 1;
    SELECT max(m.message_timestamp) INTO v_lo FROM public.whatsapp_messages m WHERE m.conversation_id = g.conv_id AND m.direction = 'outbound';
    SELECT rt.reply_agent_mode INTO v_mode FROM public.whatsapp_automation_runtime rt WHERE rt.company_id = g.company_id;
    v_status := CASE
      WHEN NOT coalesce(g_words, false) THEN 'no_words'
      WHEN c.id IS NULL OR c.route_key = 'owner' THEN 'not_client'
      WHEN li.id IS NULL THEN 'nothing_to_answer'
      WHEN c.agent_muted THEN 'muted'
      WHEN v_lo IS NOT NULL AND v_lo >= li.message_timestamp THEN 'already_answered'
      WHEN v_ev IS NOT NULL AND li.message_timestamp > v_ev THEN 'client_wrote_after'
      WHEN li.message_timestamp < now() - interval '23 hours' THEN 'too_old'
      WHEN coalesce(v_mode, 'off') = 'off' THEN 'agent_off'
      ELSE 'called' END;
    IF v_status = 'called' THEN
      PERFORM net.http_post(
        url := 'https://dmsckqjkcnsfmnzfjczz.supabase.co/functions/v1/whatsapp-reply-agent',
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-crm-agent', v_secret),
        body := jsonb_build_object('resume', true, 'conversation_id', g.conv_id, 'alert_reply_id', g.last_id),
        timeout_milliseconds := 150000);
    END IF;
    UPDATE public.owner_alert_replies SET resume_status = v_status, resume_at = now(), resume_message_id = li.id
     WHERE id = ANY (g.ids) AND resume_status IS NULL;
    v_why := CASE v_status
      WHEN 'muted' THEN 'العقل موقوف في هذي المحادثة'
      WHEN 'already_answered' THEN 'المحادثة انرد عليها بعد آخر رسالة من العميل'
      WHEN 'client_wrote_after' THEN 'العميل كتب رسالة جديدة بعد التنبيه، فما رسلت شي حتى ما يتعارض مع كلامه الجديد'
      WHEN 'too_old' THEN 'آخر رسالة من العميل أقدم من 23 ساعة، والواتساب ما يسمح برسالة عادية'
      WHEN 'agent_off' THEN 'العقل مطفي'
      END;
    IF v_why IS NOT NULL THEN
      SELECT coalesce(nullif(btrim(cl.name), ''), c.customer_name, 'العميل') INTO v_name FROM public.clients cl WHERE cl.id = g.client_id;
      v_text := '⚠️ ردك على تنبيه ' || coalesce(v_name, c.customer_name, 'العميل') || ' انحفظ، بس ما رسلت له شي: ' || v_why || '.' || chr(10)
             || '👉 المطلوب: ' || CASE WHEN v_status = 'already_answered' THEN 'ولا شي، ردك انحفظ والعقل يقراه قبل رده الجاي' ELSE 'شوف محادثته ورد عليه' END;
      PERFORM net.http_post(
        url := 'https://dmsckqjkcnsfmnzfjczz.supabase.co/functions/v1/whatsapp-owner-hot-alert',
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-crm-agent', v_secret),
        body := jsonb_build_object('action', 'notify_owner', 'company_id', g.company_id, 'route_key', 'muscat', 'text', v_text,
                                   'event_key', 'alert_resume:' || g.alert_event_id, 'conversation_id', g.conv_id, 'client_id', g.client_id, 'story', false),
        timeout_milliseconds := 60000);
    END IF;
    n := n + 1;
  END LOOP;

  -- (b) the agent finished: one line to Ahmed with what it did
  FOR r IN
    SELECT DISTINCT ON (x.alert_event_id) x.alert_event_id, x.company_id, x.conversation_id, x.client_id, x.resume_at, x.resume_message_id
      FROM public.owner_alert_replies x
     WHERE x.resume_status = 'called' AND x.resume_at < now() - interval '50 seconds' AND x.resume_at > now() - interval '2 hours'
     ORDER BY x.alert_event_id, x.created_at DESC
     LIMIT 5
  LOOP
    -- the draft of the client's message: the agent reopens it (resume) and writes alert_reply_id when it finishes; a run that
    -- stopped early (client wrote after, muted, ...) only leaves its reason, so after 6 minutes whatever the draft says is told
    SELECT w.status, w.error, w.reply_messages, w.analysis INTO d FROM public.whatsapp_reply_drafts w WHERE w.message_id = r.resume_message_id;
    IF (d.analysis->>'alert_reply_id' IS NULL OR d.status IN ('sending', 'approved')) AND r.resume_at > now() - interval '6 minutes' THEN CONTINUE; END IF;
    SELECT coalesce(nullif(btrim(cl.name), ''), 'العميل') INTO v_name FROM public.clients cl WHERE cl.id = r.client_id;
    v_name := coalesce(v_name, 'العميل');
    IF d.status = 'sent' AND d.analysis->>'alert_reply_id' IS NOT NULL THEN
      v_text := '✅ نفّذت ردك على تنبيه ' || v_name || '. أرسلت له:' || chr(10) || '«' || left(array_to_string(d.reply_messages, chr(10)), 700) || '»'
             || chr(10) || '👉 المطلوب: ولا شي';
    ELSIF d.status = 'pending' AND d.analysis->>'alert_reply_id' IS NOT NULL THEN
      v_text := '🕐 جهزت الرد على ' || v_name || ' حسب كلامك، وينتظر موافقتك في «ردود تنتظر موافقتك»:' || chr(10) || '«' || left(array_to_string(d.reply_messages, chr(10)), 700) || '»'
             || chr(10) || '👉 المطلوب: وافق عليه في الـ CRM أو عدّله';
    ELSE
      v_text := '⚠️ ما رسلت شي لـ' || v_name || ' بعد ردك على التنبيه: '
             || CASE WHEN d.status IS NULL OR d.status IN ('sending', 'approved') THEN 'العقل ما خلص (تأخر)'
                     WHEN d.status = 'pending' THEN 'في رد ثاني على نفس العميل ينتظر موافقتك'
                     WHEN coalesce(d.error, '') = 'client_wrote_after' THEN 'العميل كتب رسالة جديدة بعد التنبيه'
                     WHEN coalesce(d.error, '') = 'agent_muted' THEN 'العقل موقوف في هذي المحادثة'
                     WHEN coalesce(d.error, '') IN ('staff_active', 'already_answered') THEN 'المحادثة انرد عليها من المكتب'
                     WHEN d.analysis->>'alert_precheck_stop' IS NOT NULL THEN 'الفاحص قبل الإرسال شك في: ' || (d.analysis->>'alert_precheck_stop')
                          || chr(10) || 'الرد اللي كنت بأرسله: «' || left(coalesce((SELECT string_agg(t, chr(10)) FROM jsonb_array_elements_text(d.analysis->'alert_held_reply') t), ''), 600) || '»'
                     WHEN coalesce(d.error, '') = 'no_reply_needed' THEN 'فهمت من كلامك إنه ما يحتاج رد مني الحين'
                     WHEN d.analysis->>'action' = 'handoff' THEN 'العقل ما عرف: ' || left(coalesce(d.analysis->>'handoff_reason', ''), 300)
                     ELSE 'السبب: ' || coalesce(d.error, d.status) END
             || chr(10) || '👉 المطلوب: لو تبي أرسل له شي، Reply على هذي الرسالة بالكلام اللي تبيه';
    END IF;
    PERFORM net.http_post(
      url := 'https://dmsckqjkcnsfmnzfjczz.supabase.co/functions/v1/whatsapp-owner-hot-alert',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-crm-agent', v_secret),
      body := jsonb_build_object('action', 'notify_owner', 'company_id', r.company_id, 'route_key', 'muscat', 'text', v_text,
                                 'event_key', 'alert_resume_done:' || r.alert_event_id, 'conversation_id', r.conversation_id, 'client_id', r.client_id, 'story', false),
      timeout_milliseconds := 60000);
    UPDATE public.owner_alert_replies SET resume_status = 'reported_' || coalesce(d.status, 'timeout') WHERE alert_event_id = r.alert_event_id AND resume_status = 'called';
    n := n + 1;
  END LOOP;
  RETURN n;
END $function$;

REVOKE ALL ON FUNCTION crm_repair_private.alert_reply_resume_tick() FROM PUBLIC, anon, authenticated;
