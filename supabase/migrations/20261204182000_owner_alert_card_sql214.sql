-- SQL214 (Ahmed 4 Dec 2026, 10:03 PM: «الرسالة ما اعرف اذا كذا تكون مناسبة … دائما لما يوصلني موضوع يكون خلاص انا فاهم
-- ايش موضوعه بالضبط بطريقة مرتبة اكثر ومفهومة اكثر»; rulebook 1.22): every alert about a chat reaches Ahmed in ONE fixed shape:
--   <emoji> <who> <what happened>        (headline, one line)
--   📝 الموضوع: <handoff summary>          (only when there is one)
--   🏠 <the property he asked about>
--   💬 آخر رسالة منه: «<his last message>»
--   ⏱ ينتظر من <time> · <branch>
--   👉 المطلوب: <exactly what Ahmed should do>
--   https://wa.me/<number>
-- Internal markers such as «[أُغلق تلقائياً: رد الموظف]» never show. One function builds the card, and reply_watch (waiting,
-- owner_wait, audit_wait, loc_promise, the SQL208 digest), manual_hold_takeover_tick and whatsapp-owner-hot-alert (through the
-- service-only public wrapper) all use it, so the wording is the same everywhere.

CREATE OR REPLACE FUNCTION crm_repair_private.ar_duration(p_mins int) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path TO '' AS $f$
  SELECT CASE
    WHEN p_mins IS NULL THEN ''
    WHEN p_mins < 1 THEN 'أقل من دقيقة'
    WHEN p_mins = 1 THEN 'دقيقة'
    WHEN p_mins = 2 THEN 'دقيقتين'
    WHEN p_mins <= 10 THEN p_mins || ' دقايق'
    WHEN p_mins < 60 THEN p_mins || ' دقيقة'
    WHEN p_mins < 120 THEN 'ساعة'
    WHEN p_mins < 180 THEN 'ساعتين'
    WHEN p_mins / 60 <= 10 THEN (p_mins / 60) || ' ساعات'
    WHEN p_mins < 1440 THEN (p_mins / 60) || ' ساعة'
    WHEN p_mins < 2880 THEN 'يوم'
    WHEN p_mins < 4320 THEN 'يومين'
    WHEN p_mins / 1440 <= 10 THEN (p_mins / 1440) || ' أيام'
    ELSE (p_mins / 1440) || ' يوم' END
$f$;

-- cut a text at a word boundary and mark it with «…»
CREATE OR REPLACE FUNCTION crm_repair_private.ar_cut(p text, n int) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path TO '' AS $f$
  SELECT CASE WHEN length(x) <= n THEN x ELSE coalesce(nullif(substring(left(x, n) FROM '^(.*\S)\s'), ''), left(x, n)) || '…' END
    FROM (SELECT btrim(regexp_replace(coalesce(p, ''), '\s+', ' ', 'g')) AS x) t
$f$;

CREATE OR REPLACE FUNCTION crm_repair_private.owner_alert_card(p_conv uuid, p_kind text, p_mins int DEFAULT NULL, p_note text DEFAULT NULL)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE w record; v_name text; v_phone text; v_prop text; v_last text; v_mins int; v_branch text; v_clean text; v_pre text; v_topic text;
        v_head text; v_do text; v_wait text; v_said text;
BEGIN
  SELECT cv.*, cl.name AS client_name INTO w FROM public.whatsapp_conversations cv LEFT JOIN public.clients cl ON cl.id = cv.client_id WHERE cv.id = p_conv;
  IF NOT FOUND THEN RETURN NULL; END IF;
  -- a real name, not a WhatsApp profile such as «.» or «الحمدللّه»-only noise: at least two letters
  v_name := coalesce(nullif(btrim(w.client_name), ''), nullif(btrim(w.customer_name), ''));
  IF v_name IS NULL OR v_name !~ '[ء-يA-Za-z].*[ء-يA-Za-z]' THEN v_name := CASE WHEN p_kind = 'owner_wait' THEN 'مالك' ELSE 'عميل' END; END IF;
  v_phone := regexp_replace(coalesce(nullif(w.customer_wa_id, ''), w.customer_phone, ''), '\D', '', 'g');
  IF length(v_phone) = 8 THEN v_phone := '968' || v_phone; END IF;
  v_branch := CASE w.route_key WHEN 'barka' THEN 'بركاء' WHEN 'muscat' THEN 'مسقط' ELSE '' END;
  -- property: the one he asked about last; for an owner, the property he owns
  SELECT p.title || CASE WHEN p.listing_purpose = 'rent' AND p.title !~ 'إيجار' THEN ' (إيجار)' ELSE '' END INTO v_prop
    FROM public.property_inquiries i JOIN public.properties p ON p.id = i.property_id
   WHERE w.client_id IS NOT NULL AND i.client_id = w.client_id ORDER BY i.last_inquiry_at DESC NULLS LAST LIMIT 1;
  IF v_prop IS NULL AND w.client_id IS NOT NULL THEN
    SELECT p.title INTO v_prop FROM public.properties p WHERE p.owner_client_id = w.client_id AND NOT coalesce(p.archived, false)
     ORDER BY p.updated_at DESC NULLS LAST LIMIT 1;
  END IF;
  SELECT CASE WHEN m.message_type = 'audio' THEN '🎤 ' || coalesce(nullif(crm_repair_private.ar_cut(m.transcript, 200), ''), 'رسالة صوتية')
              WHEN coalesce(m.body, '') <> '' THEN crm_repair_private.ar_cut(m.body, 200)
              WHEN m.message_type = 'image' THEN '(أرسل صورة)'
              WHEN m.message_type = 'location' THEN '(أرسل لوكيشن)'
              ELSE '(' || m.message_type || ')' END
    INTO v_last FROM public.whatsapp_messages m
   WHERE m.conversation_id = p_conv AND m.direction = 'inbound' AND m.message_type NOT IN ('reaction', 'edit', 'revoke', 'system', 'unsupported')
   ORDER BY m.created_at DESC LIMIT 1;
  v_mins := coalesce(p_mins, round(extract(epoch FROM now() - w.last_inbound_at) / 60)::int);
  v_wait := crm_repair_private.ar_duration(v_mins);
  -- the handoff summary without internal markers «[...]» and without its «نوع:» prefix
  v_clean := btrim(regexp_replace(regexp_replace(coalesce(CASE WHEN p_kind IN ('waiting', 'hot') THEN coalesce(p_note, w.handoff_reason) END, ''), '\[[^]]*\]|\(R\d+\)|«\s*»', '', 'g'), '\s+', ' ', 'g'));
  v_pre := btrim(substring(v_clean FROM '^\s*([^:]{1,25}):'));
  v_topic := btrim(CASE WHEN v_pre IS NULL THEN v_clean ELSE regexp_replace(v_clean, '^\s*[^:]{1,25}:\s*', '') END);
  IF p_kind IN ('waiting', 'hot') THEN
    IF v_pre ~ '^طلب اتصال' THEN v_head := '📞 ' || v_name || ' يبيك تتصل فيه'; v_do := 'اتصل فيه أو رد عليه';
    ELSIF v_pre ~ '^مشتري جاد' THEN v_head := '🔥 ' || v_name || ' مشتري جاد'; v_do := 'اتصل فيه واعزمه المكتب';
    ELSIF v_pre ~ '^تفاوض' THEN v_head := '🔥 ' || v_name || ' يبي يتفاوض على السعر'; v_do := 'اتصل فيه، والتفاوض في المكتب مب بالواتساب';
    ELSIF v_pre ~ '^اجتماع' THEN v_head := '📅 ' || v_name || ' يطلب موعد اجتماع'; v_do := 'رد عليه بالموعد، والتأكيد من زر «أكّد الموعد» في مهمة الاجتماع';
    ELSIF v_pre ~ '^سؤال ما عندي جوابه' AND v_topic ~ '^أي عقار يقصد' THEN
      v_head := '❓ ' || v_name || ': العقل مب متأكد أي عقار يقصد'; v_do := 'رد عليه وأكّد له أي عقار';
      v_topic := regexp_replace(regexp_replace(v_topic, '^أي عقار يقصد بالضبط؟\s*', ''), '[.،]?\s*(وانسأل قبل|أكّد له|أرسل له اللوكيشن أو أكّد).*$', '');
    ELSIF v_pre ~ '^ما عرفنا' THEN v_head := '🔎 ' || v_name || ': العقل ما عرف وش يقصد'; v_do := 'رد عليه';
    ELSIF v_pre ~ '^سؤال ما عندي جوابه' THEN v_head := '❓ ' || v_name || ' سأل سؤال العقل ما يعرف جوابه'; v_do := 'رد عليه بالجواب';
    ELSIF v_pre ~ '^صفقة' THEN v_head := '🤝 ' || v_name || ': صفقة شغالة تنتظر ردك'; v_do := 'رد عليه وكمّل الخطوة الجاية';
    ELSIF v_pre ~ 'دراسة' THEN v_head := '📊 ' || v_name || ' ينتظر دراسة السعر'; v_do := 'رد عليه';
    ELSE v_head := '⏰ ' || v_name || ' ينتظر ردك'; v_do := 'رد عليه'; END IF;
    v_do := v_do || ' (العقل ساكت في محادثته لين ترد)';
  ELSIF p_kind = 'owner_wait' THEN
    v_head := '🏡 المالك ' || v_name || ' ينتظر ردك'; v_do := 'رد عليه (العقل ما يرد على الملاك)';
  ELSIF p_kind = 'audit_wait' THEN
    v_head := '⏸ ' || v_name || ' ينتظر ردك، والعقل موقوف عنده من فحص الردود'; v_do := 'رد عليه، أو اكتب «كمّل يا عقل» في المحادثة';
  ELSIF p_kind = 'takeover' THEN
    v_head := '🤖 ' || v_name || ': المحادثة كانت يدوية وما انرد عليه، فرجعت للعقل'; v_do := 'ما يحتاج منك شي الحين. العقل بيرد عليه، ولو حوّلها لك يجيك تنبيه';
  ELSIF p_kind = 'loc_promise' THEN
    v_head := '📍 العقل وعد ' || v_name || ' باللوكيشن وما أرسله'; v_do := 'أرسل له اللوكيشن أو قل له متى';
    v_said := crm_repair_private.ar_cut(p_note, 200);
  ELSE
    v_head := '⏰ ' || v_name || ' ينتظر ردك'; v_do := 'رد عليه';
  END IF;
  RETURN concat_ws(E'\n',
    v_head,
    CASE WHEN coalesce(v_topic, '') <> '' THEN '📝 الموضوع: ' || crm_repair_private.ar_cut(v_topic, 260) END,
    '🏠 ' || coalesce(v_prop, 'ما حدد عقار'),
    CASE WHEN p_kind = 'loc_promise' THEN '💬 العقل قال له: «' || v_said || '»'
         WHEN v_last IS NOT NULL THEN '💬 آخر رسالة منه: «' || v_last || '»' END,
    '⏱ ' || CASE WHEN p_kind = 'loc_promise' THEN 'من ' WHEN p_kind = 'takeover' THEN 'ما انرد عليه من ' ELSE 'ينتظر من ' END || v_wait || ' · ' || v_branch,
    '👉 المطلوب: ' || v_do,
    CASE WHEN v_phone <> '' THEN 'https://wa.me/' || v_phone END);
END $f$;
REVOKE ALL ON FUNCTION crm_repair_private.owner_alert_card(uuid, text, int, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION crm_repair_private.ar_duration(int) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION crm_repair_private.ar_cut(text, int) FROM PUBLIC, anon, authenticated;

-- service-only wrapper so whatsapp-owner-hot-alert builds the hot alert with the same card
CREATE OR REPLACE FUNCTION public.owner_alert_card_service(p_conv uuid, p_kind text, p_mins int DEFAULT NULL, p_note text DEFAULT NULL)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $f$
  SELECT crm_repair_private.owner_alert_card(p_conv, p_kind, p_mins, p_note)
$f$;
REVOKE ALL ON FUNCTION public.owner_alert_card_service(uuid, text, int, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owner_alert_card_service(uuid, text, int, text) TO service_role;

-- reply_watch: the per-chat text and the digest use the card
DO $rw$
DECLARE d text := pg_get_functiondef('crm_repair_private.reply_watch(boolean)'::regprocedure);
  s int; e int; tail text := $o$أرسل له اللوكيشن أو قل له متى' END;$o$;
  ds int; de int; dtail text := $o$غيرهم في صفحة واتساب' ELSE '' END;$o$;
BEGIN
  IF position('owner_alert_card' IN d) > 0 THEN RETURN; END IF;
  s := position('    v_text := CASE r.kind' IN d); e := position(tail IN d);
  IF s = 0 OR e = 0 OR e < s THEN RAISE EXCEPTION 'reply_watch_changed (card)'; END IF;
  d := left(d, s - 1) || '    v_text := crm_repair_private.owner_alert_card(r.id, r.kind, r.mins, r.why);' || substr(d, e + length(tail));
  ds := position($o$    v_text := '⏰ ' || v_n$o$ IN d); de := position(dtail IN d);
  IF ds = 0 OR de = 0 OR de < ds THEN RAISE EXCEPTION 'reply_watch_changed (digest)'; END IF;
  d := left(d, ds - 1) || $n$    v_text := CASE WHEN v_n = 1 THEN g.items->0->>'text' ELSE
      '📋 ' || v_n || ' ناس ينتظرون ردك · ' || CASE g.route_key WHEN 'barka' THEN 'بركاء' WHEN 'muscat' THEN 'مسقط' ELSE '' END
      || ' (الأقدم أول)' || E'\n\n' || coalesce((SELECT string_agg(o || ') ' || (x->>'text'), E'\n\n━━━━━━━━\n\n' ORDER BY o)
                                 FROM jsonb_array_elements(g.items) WITH ORDINALITY t(x, o) WHERE o <= 6), '')
      || CASE WHEN v_n > 6 THEN E'\n\n━━━━━━━━\n\n… و' || (v_n - 6) || ' غيرهم في صفحة واتساب في الـ CRM' ELSE '' END END;$n$
    || substr(d, de + length(dtail));
  EXECUTE d;
END $rw$;

-- manual_hold_takeover_tick: same card
DO $mt$
DECLARE d text := pg_get_functiondef('crm_repair_private.manual_hold_takeover_tick(boolean)'::regprocedure);
  s int; e int; tail text := $o$|| E'\nآخر رسالة منه: ' || left(coalesce(r.said, ''), 300);$o$;
BEGIN
  IF position('owner_alert_card' IN d) > 0 THEN RETURN; END IF;
  s := position($o$    v_text := '🤖$o$ IN d); e := position(tail IN d);
  IF s = 0 OR e = 0 OR e < s THEN RAISE EXCEPTION 'manual_hold_takeover_tick_changed'; END IF;
  d := left(d, s - 1) || $n$    v_text := crm_repair_private.owner_alert_card(r.id, 'takeover', r.mins, NULL);$n$ || substr(d, e + length(tail));
  EXECUTE d;
END $mt$;
