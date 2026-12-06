-- SQL229 (6 Dec 2026, live via execute_sql; written as 227 before main took 227/228): reply_precheck as live now. On top of SQL226:
--  * unglue_numbers (rulebook 1.33): «99385584و99797400» -> «99385584 و 99797400» so phone numbers stay tappable
--  * bare_refusal (Rania, rulebook 1.31): a «ما ينفع / ما يصير / مب ممكن / ما نقدر» of 7 words or less with no reason or alternative
--  * ask_known (Al-Shaer, rulebook 1.32): a known owner asked his net/price or where the key is while his property row has it = block;
--    when only his own old messages say it = warning with his words
-- Rollback: db/changes/226-reply-mistakes-guard.forward.sql (its reply_precheck), or the 226 rollback for everything.
CREATE OR REPLACE FUNCTION crm_repair_private.reply_precheck(p_phone text, p_text text, p_question text DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE
  ctx jsonb := crm_repair_private.reply_chat_context(p_phone);
  t text := coalesce(p_text, ''); orig text := coalesce(p_text, '');
  urls text[]; u text; i int := 0;
  blocks jsonb := '[]'; fixes jsonb := '[]'; warns jsonb := '[]';
  v_owner boolean := coalesce((ctx->>'is_owner_side')::boolean, false);
  v_rent boolean; v_open boolean; v_nums int[]; v_mine_prices int[]; v_other text; v_lastin text; v_dow int; v_hr int;
  v_saved jsonb;
BEGIN
  -- links stay as they are
  SELECT array_agg(m[1]) INTO urls FROM regexp_matches(t, '(https?://\S+)', 'g') m;
  IF urls IS NOT NULL THEN FOREACH u IN ARRAY urls LOOP i := i + 1; t := replace(t, u, '§' || i || '§'); END LOOP; END IF;

  -- auto fixes -------------------------------------------------------------------------------------------------------------
  IF t ~ '(العفو|نعتذر)(\s*منك(م)?)?\s*(على|عن|ع)\s*(ال)?تا?[أا]?خير' THEN
    t := regexp_replace(t, '(العفو|نعتذر)(\s*منك(م)?)?\s*(على|عن|ع)\s*(ال)?تا?[أا]?خير', 'السموحة على التأخير', 'g');
    fixes := fixes || jsonb_build_object('code', 'afw_delay', 'msg', 'صار «السموحة على التأخير»');
  END IF;
  IF t ~ 'نعتذر' THEN
    t := regexp_replace(t, 'نعتذر(\s*منك(م)?)?', 'السموحة', 'g');
    fixes := fixes || jsonb_build_object('code', 'natazir', 'msg', '«نعتذر» صارت «السموحة»');
  END IF;
  IF t ~ 'مكتب(نا)?\s*(في\s*|ف\s*)?بركاء' THEN
    t := regexp_replace(t, 'مكتب(نا)?\s*(في\s*|ف\s*)?بركاء', 'مكتبنا في الخوض', 'g');
    fixes := fixes || jsonb_build_object('code', 'office_barka', 'msg', 'المكتب في الخوض بس (1.26)');
  END IF;
  IF t ~ 'حياك|حياكم' THEN
    t := regexp_replace(regexp_replace(t, '(^|\s)حياك(م)?(\s*الله)?\s*', '\1', 'g'), '\s{2,}', ' ', 'g');
    fixes := fixes || jsonb_build_object('code', 'haya', 'msg', '«حياك» انشالت (R107)');
  END IF;
  IF t ~ '[،,؛;](?![0-9])' OR t ~ '(^|[^0-9])\.(\s|$)' OR t ~ '[()\[\]{}«»"!]' THEN
    t := regexp_replace(t, '\s*[،,؛;]\s*(?![0-9])', ' ', 'g');
    t := regexp_replace(t, '([^0-9])\.+(\s|$)', '\1\2', 'g');
    t := regexp_replace(t, '[()\[\]{}«»"!]', '', 'g');
    t := regexp_replace(t, '[ \t]{2,}', ' ', 'g');
    fixes := fixes || jsonb_build_object('code', 'punct', 'msg', 'انشالت الفواصل والنقاط والأقواس (1.25)');
  END IF;
  IF t ~ '[0-9٠-٩]{4,}و|(^|[\s(])و[0-9٠-٩]{4,}' THEN
    t := regexp_replace(t, '([0-9٠-٩]{4,})و(?=\s|[0-9٠-٩]|$)', '\1 و', 'g');
    t := regexp_replace(t, '(^|[\s(])و(?=[0-9٠-٩]{4,})', '\1و ', 'g');
    fixes := fixes || jsonb_build_object('code', 'unglue_numbers', 'msg', 'فراغ بين «و» والرقم عشان الاتصال يشتغل (1.33)');
  END IF;
  t := regexp_replace(t, '\s*[؟?]', ' ؟', 'g');
  t := regexp_replace(t, '[ \t]+\n', E'\n', 'g');
  IF urls IS NOT NULL THEN i := 0; FOREACH u IN ARRAY urls LOOP i := i + 1; t := replace(t, '§' || i || '§', u); END LOOP; END IF;
  t := btrim(t);

  -- blocks: do not send, the text needs a person -----------------------------------------------------------------------------
  IF t ~ 'حق(ك|كم)\s*محفوظ|(لك|لكم)\s*نصيب|نعطي(ك|كم)\s*(نسب|حص)' THEN
    blocks := blocks || jsonb_build_object('code', 'broker_promise', 'msg', 'ما نوعد الوسيط بشي في الواتساب: بس «تعال المكتب وبنتفاهم على كل شي» (4.2هـ)');
  END IF;
  IF t ~ '(ن|ب|ن?قدر\s*ن)نزل\s*(لك|لكم|السعر)|(آخر|اخر)\s*سعر\s*[0-9٠-٩]|(^|\s)(ال)?(خصم|تخفيض)|السعر\s*النهائي|(ممكن|نقدر)\s*(نتفاوض|نتفاهم\s*في\s*السعر\s*[0-9])' THEN
    blocks := blocks || jsonb_build_object('code', 'negotiation', 'msg', 'التفاوض والسعر النهائي ما ينذكرون في الواتساب: «شوف العقار اول واذا ناسبك نتكلم في السعر في المكتب» (3.4)');
  END IF;
  IF t ~ 'عمول[ةه][^\n]{0,25}([0-9٠-٩]|%|بالمي[ةه]|نسب[ةه])' THEN
    blocks := blocks || jsonb_build_object('code', 'commission_number', 'msg', 'العمولة بدون رقم ولا نسبة: نتفق عليها في المكتب (3.10، 4.17)');
  END IF;
  IF v_owner AND t ~ '(انباع(ت)?|بعنا|بيع[ةه]|صفق[ةه])[^\n]{0,30}([0-9٠-٩]|الف|ألف)' THEN
    blocks := blocks || jsonb_build_object('code', 'owner_other_deals', 'msg', 'ما نذكر لمالك أي بيعة أو صفقة ثانية (5.13)');
  END IF;
  IF (t ~ '(بن|ب|ن)رسل(ها|ه|هم)?\s*(لك|لكم)[^\n]{0,20}(خرائط|خريط[ةه]|كروكي|ملكي[ةه]|مخطط|مستندات)'
      OR t ~ '(خرائط|خريط[ةه]|كروكي|ملكي[ةه]|مخطط|مستندات)[^\n]{0,25}(بن|ب|ن)رسل(ها|ه|هم)?\s*(لك|لكم)')
     AND t !~ 'ما\s*(بن|ن|ب)رسل' THEN
    blocks := blocks || jsonb_build_object('code', 'docs_whatsapp', 'msg', 'الخرائط والكروكي والملكية ما تنرسل بالواتساب: تنعطى في المكتب لما يحجز (R170)');
  END IF;
  IF t ~ '(ب|بن|ن)سأل\s*(ال)?(مالك|صاحب)[^\n]{0,30}(ون|و|ب|بن)?رد|سألنا\s*(ال)?(مالك|صاحب)?[^\n]{0,15}ونرد' THEN
    blocks := blocks || jsonb_build_object('code', 'ask_owner_promise', 'msg', 'ما نقول للعميل «بنسأل المالك ونرد عليك»: نسأل احنا أول وبعدها نرد بالجواب (أحمد 6 ديسمبر)');
  END IF;
  IF t ~ '(برسل|بنرسل|ارسل|أرسل)(لك|ك)?\s*(ال)?(موقع|لوكيشن)' AND t !~ 'https?://' AND t !~ 'متى' THEN
    blocks := blocks || jsonb_build_object('code', 'loc_promise', 'msg', 'وعد باللوكيشن بدون ما يكون الرابط في الرسالة: حط الرابط أو اسأله «متى بتروح ؟» (R130)');
  END IF;

  -- a bare refusal («لا اخت رانيا ما ينفع», 6 Dec): Ahmed's rule goes with its full meaning and what IS possible (rulebook 1.31)
  IF t ~ '(ما|مب|مو|غير)\s*(ينفع|يصير|ممكن|نقدر|يمدي|مسموح)|مستحيل'
     AND array_length(regexp_split_to_array(btrim(regexp_replace(t, '[^ء-يa-zA-Z0-9٠-٩\s]', ' ', 'g')), '\s+'), 1) <= 7
     AND t !~ '(لان|لأن|عشان|بس\s|لكن|واذا|اذا|إذا|يكون|نقدر\s|تقدر|ممكن\s+ن|في\s*المكتب|بدال|بدل|البديل|شيك|https?://)' THEN
    blocks := blocks || jsonb_build_object('code', 'bare_refusal', 'msg', 'رفض بدون شرح ولا بديل: اكتب قاعدة أحمد كاملة وإيش اللي ينفع (1.31، رانيا 6 ديسمبر)');
  END IF;

  -- a known owner is never asked what we already have (Al-Shaer 6 Dec: «كم الصافي» and «وين المفتاح» to an owner whose net and key
  -- are recorded): read his properties and his last messages first
  IF v_owner AND coalesce((ctx->>'found')::boolean, false) THEN
    IF t ~ '(كم|ايش|وش|شو)\s*(ال)?(صافي|سعر|تبي\s*فيه|تطلب)|السعر\s*اللي\s*في\s*بالك|صافي(ك|ه)?\s*كم' THEN
      SELECT string_agg(DISTINCT (e->>'title') || ' ' || round((e->>'price')::numeric)::text, ' | ') INTO v_other
        FROM jsonb_array_elements(ctx->'properties') e WHERE coalesce((e->>'mine')::boolean, false) AND (e->>'price') IS NOT NULL;
      IF v_other IS NOT NULL THEN
        blocks := blocks || jsonb_build_object('code', 'ask_known', 'msg', 'المالك معروف وسعره مكتوب عندنا: ' || v_other || '. ما نسأله عن شي نعرفه (أحمد 6 ديسمبر)');
      ELSE
        SELECT left(string_agg(m.body, ' / '), 160) INTO v_other FROM public.whatsapp_messages m
         WHERE m.conversation_id = (ctx->>'conversation_id')::uuid AND m.direction = 'inbound' AND m.created_at > now() - interval '120 days'
           AND m.body ~ '(صافي|السعر|ابي|أبي|ابغى)[^\n]{0,20}[0-9٠-٩]{2,3}';
        IF v_other IS NOT NULL THEN
          warns := warns || jsonb_build_object('code', 'ask_known', 'msg', 'شيك قبل ما تسأله عن السعر: كتب قبل «' || v_other || '»');
        END IF;
      END IF;
    END IF;
    IF t ~ '(وين|مع\s*من|عند\s*من|منو\s*عنده)\s*(ال)?مفتاح|(ال)?مفتاح\s*(وين|مع\s*من|عند\s*من|موجود\s*؟)' THEN
      SELECT string_agg(DISTINCT (e->>'title') || ' ' || (e->>'visit_method'), ' | ') INTO v_other
        FROM jsonb_array_elements(ctx->'properties') e WHERE coalesce((e->>'mine')::boolean, false) AND (e->>'visit_method') IS NOT NULL;
      IF v_other IS NOT NULL THEN
        blocks := blocks || jsonb_build_object('code', 'ask_known', 'msg', 'المفتاح مكتوب عندنا: ' || v_other || '. ما نسأل المالك عن شي نعرفه (أحمد 6 ديسمبر)');
      ELSE
        SELECT left(string_agg(m.body, ' / '), 160) INTO v_other FROM public.whatsapp_messages m
         WHERE m.conversation_id = (ctx->>'conversation_id')::uuid AND m.direction = 'inbound' AND m.created_at > now() - interval '120 days'
           AND m.body ~ 'مفتاح|المفاتيح';
        IF v_other IS NOT NULL THEN
          warns := warns || jsonb_build_object('code', 'ask_known', 'msg', 'شيك قبل ما تسأله عن المفتاح: كتب قبل «' || v_other || '»');
        END IF;
      END IF;
    END IF;
  END IF;

  -- context checks ------------------------------------------------------------------------------------------------------------
  IF coalesce((ctx->>'found')::boolean, false) THEN
    SELECT bool_or(e->>'purpose' = 'rent'), bool_or(coalesce(e->>'visit_method', '') IN ('open', 'lockbox'))
      INTO v_rent, v_open FROM (SELECT e FROM jsonb_array_elements(ctx->'properties') e LIMIT 1) x;
    IF coalesce(v_rent, false) AND t ~ 'كاش' AND t !~ 'شيك' THEN
      blocks := blocks || jsonb_build_object('code', 'rent_cash', 'msg', 'الإيجار دايماً شيكات: 12 شيك وشيك ضمان (3.42)');
    END IF;
    IF coalesce(v_open, false) AND t ~ '(اللوكيشن|الموقع)\s*(ن|ب|بن)?رسل(ه|ك)?\s*(لك\s*)?(قبل|لما|بعد\s*ما\s*تحدد)' THEN
      warns := warns || jsonb_build_object('code', 'loc_withhold', 'msg', 'العقار مفتوح: اللوكيشن ينرسل على طول عشان يشوف المنطقة (7.3، R173)');
    END IF;
    -- numbers that are another property's price (thousands): mixing two properties, or asking an owner about another one
    SELECT coalesce(array_agg(DISTINCT n), '{}') INTO v_nums FROM (
      SELECT (m[1])::int AS n FROM regexp_matches(translate(t, '٠١٢٣٤٥٦٧٨٩', '0123456789'), '(?:^|[^0-9])([0-9]{2,3})(?:\s*(?:الف|ألف|,000|٬000)|\s*$)', 'g') m) z
     WHERE n BETWEEN 15 AND 500;
    SELECT coalesce(array_agg(DISTINCT round((e->>'price')::numeric / 1000)::int), '{}') INTO v_mine_prices
      FROM jsonb_array_elements(ctx->'properties') e WHERE (e->>'price') IS NOT NULL AND (e->>'price')::numeric >= 10000;
    IF cardinality(v_nums) > 0 AND cardinality(v_mine_prices) > 0 THEN
      SELECT string_agg(DISTINCT p.title, ' | ') INTO v_other
        FROM public.properties p
       WHERE p.company_id = (ctx->>'company_id')::uuid AND p.status IN ('available', 'reserved') AND NOT coalesce(p.archived, false)
         AND round(p.price / 1000)::int = ANY (v_nums) AND NOT (round(p.price / 1000)::int = ANY (v_mine_prices));
      IF v_other IS NOT NULL THEN
        IF v_owner AND t ~ '[؟?]' AND t !~ 'للبيع|للإيجار|للايجار' THEN
          blocks := blocks || jsonb_build_object('code', 'owner_other_property', 'msg', 'المالك ينسأل عن عقاره بس، والرسالة فيها سعر عقار ثاني: ' || v_other || ' (3.41)');
        END IF;
      END IF;
    END IF;
    -- language: he writes English, we answer English (and the other way)
    SELECT string_agg(x, ' ') INTO v_lastin FROM jsonb_array_elements_text(ctx->'last_inbound') x;
    -- typed text only (a voice transcript is Arabic even when he types English)
    v_lastin := regexp_replace(coalesce(ctx->>'last_typed', ''), 'https?://\S+', ' ', 'g');
    IF v_lastin ~ '([A-Za-z]{2,}\s+){2}[A-Za-z]{2,}' AND v_lastin !~ '[ء-ي]' AND t ~ '[ء-ي]' AND t !~ '([A-Za-z]{2,}\s+){3}' THEN
      blocks := blocks || jsonb_build_object('code', 'language', 'msg', 'العميل يكتب إنجليزي: الرد لازم بالإنجليزي (أحمد 5 و6 ديسمبر)');
    ELSIF v_lastin ~ '[ء-ي]{3,}' AND t !~ '[ء-ي]' AND t ~ '([A-Za-z]{2,}\s+){3}' THEN
      blocks := blocks || jsonb_build_object('code', 'language', 'msg', 'العميل يكتب عربي: الرد لازم بالعربي');
    END IF;
    IF (ctx->>'hours_since_inbound')::numeric > 24 THEN
      warns := warns || jsonb_build_object('code', 'window_24h', 'msg', 'فات 24 ساعة على آخر رسالة منه: ينرسل من واتساب ويب بركاء بس (1.25)');
    END IF;
  END IF;
  IF t ~ '(العفو|هلا|مرحبا|اهلا|أهلا|تشرفنا|شكرا|مشكور|السموحة|حياك|تمام)\s+يا\s+(?!اخوي|اختي|الغالي|الله)[ء-ي]{3,}' THEN
    warns := warns || jsonb_build_object('code', 'ya_name', 'msg', 'نكتب «اخ فلان» أو «اخوي» مب «يا فلان»');
  END IF;
  v_dow := extract(dow FROM now() AT TIME ZONE 'Asia/Muscat'); v_hr := extract(hour FROM now() AT TIME ZONE 'Asia/Muscat');
  IF t ~ '(بتصل|بنتصل|نتصل|بكلمك|بنكلمك|اتصل\s*فيك)' AND (v_dow IN (5, 6) OR v_hr < 8 OR v_hr >= 16) THEN
    warns := warns || jsonb_build_object('code', 'call_off_hours', 'msg', 'الاتصال الأحد للخميس 8 لين 4 بس (1.28)');
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object('scope', a.scope, 'property', a.property, 'question', a.question, 'answer', a.answer, 'status', a.status)), '[]')
    INTO v_saved FROM crm_repair_private.answer_lookup(p_phone, coalesce(p_question, (SELECT string_agg(x, ' ') FROM jsonb_array_elements_text(ctx->'last_inbound') x), orig), 3) a WHERE a.score > 0;

  RETURN jsonb_build_object('ok', jsonb_array_length(blocks) = 0, 'fixed_text', t, 'changed', t <> orig,
    'blocks', blocks, 'fixes', fixes, 'warnings', warns, 'saved_answers', v_saved,
    'chat', ctx - 'company_id');
END $$;

INSERT INTO crm_repair_private.reply_mistakes (code, title_ar, rule_ref, example, audit_r, guard, guarded_in, note) VALUES
 ('bare_refusal', 'رفض بدون شرح ولا بديل («لا ما ينفع»)', '1.31 / أحمد 6 ديسمبر', 'لا اخت رانيا ما ينفع (الإيجار كاش، 6 ديسمبر 5:08)', '{}', 'block', '{sql_precheck,finalSendGuard}', 'أحمد قال 12 شيك وشيك ضمان والشهر الأول كاش عادي وتحجز بعربون، والرسالة طلعت «ما ينفع» بس'),
 ('ask_known_owner', 'نسأل مالك معروف عن شي مكتوب عندنا (الصافي، المفتاح)', '1.32 / أحمد 6 ديسمبر', 'الشاعر 6 ديسمبر 8:31 و9:19: «كم الصافي» و«وين المفتاح» لمالك صافيه ومفتاحه عندنا', '{}', 'block', '{sql_precheck,golden}', 'السبب كان رقم غلط والعميل مب مربوط بعقاراته؛ الفاحص يقرا عقاراته ورسائله 120 يوم قبل الإرسال'),
 ('unglue_numbers', '«و» لازقة في رقم التلفون فالاتصال ما يشتغل', '1.33 / أحمد 6 ديسمبر', 'لوحات فلل الهرم 95112055 و99385584 و99797400 (تنبيه مرام 9:54)', '{}', 'auto_fix', '{sql_precheck,finalSendGuard,hot_alert}', 'فراغ بين «و» والرقم')
ON CONFLICT DO NOTHING;
-- check (6 Dec): reply_precheck('96892200083','وين المفتاح ؟') → ask_known block; ('96892519737','لا اخت رانيا ما ينفع') → bare_refusal block;
-- over 14 days of real sends: bare_refusal 1 (Rania), ask_known blocks only on Al-Shaer, the rest are warnings.
