-- SQL226 (6 Dec 2026, Ahmed: «واجد اخطاء في الردود الآلية … سواء في العقل ولا معاكم ايضا … اريد طريقة نتجنب هذه الاخطاء
-- بالكامل … بالاخص الاخطاء اللي تتكرر دائما … اذا كان نفس الموضوع بالضبط … انت عارف الرد والعقل يكون نفس الشيء عارف الرد»)
-- Measured before the change (7 days to 6 Dec): reply audit flagged ~9% of the brain's replies, 87% of the flags were a rule
-- we already had (repeat); replies Claude threads sent by hand (manual drafts) had commas in 40 of 51 (78%), brain 9 of 618.
-- 1. crm_repair_private.reply_mistakes: one row per recurring mistake, the rule it breaks, where it is now stopped.
-- 2. crm_repair_private.reply_precheck(phone, text): the same deterministic checks for ANY reply before it goes out (threads
--    sending from Barka WhatsApp Web call it; the brain carries the same checks in finalSendGuard, R178). Returns the fixed
--    text, blocks (do not send), warnings, the chat's context and the saved answers that fit.
-- 3. crm_repair_private.answer_lookup(phone, question): Ahmed's saved answers for the chat's properties + general ones.
-- 4. crm_repair_private.save_answer(...): a reply Ahmed approved becomes an ACTIVE saved answer at once (no tap for him);
--    the brain reads agent_saved_answers (SQL160), so the brain and the threads give the same answer next time.
-- 5. crm_repair_private.manual_sends + manual_send_record(...): every reply a thread sends by hand is logged with its check.
-- 6. crm_repair_private.reply_quality(days): error rate and repeat rate, brain vs by hand, for before/after.
-- 7. consistency_check line q: a reply sent by hand over a block, or a registered mistake the audit found again (guard leak).

CREATE TABLE IF NOT EXISTS crm_repair_private.reply_mistakes (
  code text PRIMARY KEY,
  title_ar text NOT NULL,
  rule_ref text,
  example text,
  audit_r text[] NOT NULL DEFAULT '{}',          -- repeat_of_r values the reply audit uses for it
  guard text NOT NULL,                             -- auto_fix | block | warn | model (no deterministic check: golden + audit)
  guarded_in text[] NOT NULL DEFAULT '{}',         -- sql_precheck, agent_final_guard, agent_prompt, golden, audit
  since date NOT NULL DEFAULT current_date,
  note text
);
ALTER TABLE crm_repair_private.reply_mistakes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm_repair_private.reply_mistakes FROM PUBLIC, anon, authenticated;

INSERT INTO crm_repair_private.reply_mistakes (code, title_ar, rule_ref, example, audit_r, guard, guarded_in, note) VALUES
 ('punct', 'فواصل ونقاط وأقواس في الرسالة', '1.25، 3.15، R107', 'هلا اخت رانيا، العفو على التأخير', '{}', 'auto_fix', '{sql_precheck,agent_final_guard}', 'اليدوي 78% قبل SQL226'),
 ('afw_delay', '«العفو/نعتذر على التأخير» بدل «السموحة على التأخير»', '3.15ب، R176', 'العفو على التأخير', '{}', 'auto_fix', '{sql_precheck,agent_final_guard}', NULL),
 ('natazir', '«نعتذر» بدل «السموحة»', '3.15ب', 'نعتذر منك كان في خلل', '{}', 'auto_fix', '{sql_precheck,agent_final_guard}', NULL),
 ('office_barka', '«مكتب بركاء» (المكتب في الخوض بس)', '1.26', 'حياكم بكره في مكتب بركاء', '{}', 'auto_fix', '{sql_precheck,agent_final_guard}', 'رانيا أصرت تجي بركاء 5 ديسمبر'),
 ('haya', '«حياك» ممنوعة', 'R107', 'حياكم بكره', '{}', 'auto_fix', '{sql_precheck,agent_final_guard}', NULL),
 ('ya_name', '«يا خالد» بدل «أخ خالد / اخوي»', 'أحمد 5 ديسمبر (خالد الهادي)', 'العفو يا خالد', '{}', 'warn', '{sql_precheck}', NULL),
 ('broker_promise', 'وعد للوسيط «حقك محفوظ / لك نصيب»', '4.2هـ', 'حقك محفوظ وبيكون لك نصيب', '{}', 'block', '{sql_precheck,agent_final_guard}', 'انرسلت 5 ديسمبر 12:35'),
 ('negotiation', 'تفاوض أو آخر سعر أو خصم في الواتساب', '3.4، R2، R135', 'نقدر ننزل لك', '{R2,R16}', 'block', '{sql_precheck,agent_prompt,audit}', NULL),
 ('commission_number', 'رقم أو نسبة عمولة في الواتساب', '3.10، R80', 'العمولة 2000', '{R80}', 'block', '{sql_precheck,agent_prompt}', NULL),
 ('owner_other_deals', 'نذكر لمالك بيعة أو صفقة ثانية', '5.13، SQL203', 'فيلا جنبك انباعت بـ59', '{}', 'block', '{sql_precheck}', 'سعود 4 ديسمبر'),
 ('owner_other_property', 'نسأل المالك عن عقار مب عقاره', '3.41، SQL224', NULL, '{}', 'block', '{sql_precheck}', NULL),
 ('rent_cash', 'الإيجار كاش (الإيجار دايماً شيكات)', '3.42', 'تقدر تدفع كاش', '{}', 'block', '{sql_precheck}', NULL),
 ('mix_properties', 'خلط عقارين (سعر أو منطقة عقار ثاني)', '3.25، 3.26، R4', 'سأل عن الرميس 64 والرد عن الصومحان 69', '{R4,R6}', 'model', '{agent_prompt,golden,audit}', 'R4: 10 مرات في 30 يوم'),
 ('loc_promise', 'وعد «برسلك الموقع» بدون ما ينرسل', 'R130، R131', 'برسلك اللوكيشن', '{}', 'block', '{sql_precheck,agent_final_guard}', NULL),
 ('loc_withhold', 'نمنع لوكيشن عقار مفتوح/فاضي لين يحدد موعد', '7.3، R173', 'اللوكيشن نرسله قبل الزيارة', '{R74,R11}', 'warn', '{sql_precheck,audit}', 'الاجتماع الطارئ 6 ديسمبر: 23 محادثة'),
 ('docs_whatsapp', 'نوعد نرسل الخرائط/الكروكي/الملكية بالواتساب', 'R170', 'الملكية والخرائط بنرسلها لك', '{}', 'block', '{sql_precheck,agent_prompt}', 'انرسلت 4 ديسمبر'),
 ('call_off_hours', 'وعد اتصال برا الدوام', '1.28، R177', 'بتصل فيك الحين (الجمعة)', '{R12}', 'warn', '{sql_precheck,agent_final_guard}', NULL),
 ('language', 'نرد بلغة غير لغة العميل', 'brain.ts اللغة', 'Arshad كتب إنجليزي', '{}', 'block', '{sql_precheck,agent_prompt}', 'أحمد صحّحها مرتين (Arshad 5 ديسمبر، رضوان 6 ديسمبر)'),
 ('bare_refusal', 'رفض بدون شرح ولا بديل («لا ما ينفع»)', '1.31 / أحمد 6 ديسمبر', 'لا اخت رانيا ما ينفع (الإيجار كاش، 6 ديسمبر 5:08)', '{}', 'block', '{sql_precheck,finalSendGuard}', 'أحمد قال 12 شيك وشيك ضمان والشهر الأول كاش عادي وتحجز بعربون، والرسالة طلعت «ما ينفع» بس'),
 ('ask_owner_promise', '«بنسأل المالك ونرد عليك» للعميل', 'أحمد 6 ديسمبر 5:00 الصبح (يتعارض مع 3.41 للعقل: ينتظر قرار)', 'السموحة على التأخير بنسأل المالك ونرد لك', '{}', 'block', '{sql_precheck}', 'في قائمة 5 ديسمبر 3 مرات'),
 ('bank_question', 'سؤال البنك (كم يخصم، كم يعطي) نجاوبه بدل «هذا عند البنك»', 'أحمد 6 ديسمبر، 3.35', 'أفراح: البنك يخصم 8000؟', '{}', 'model', '{agent_prompt}', NULL),
 ('broker_no_sign_check', 'نعزم وسيط المكتب قبل ما نتأكد من موضوع اللوحة', '4.2، أحمد 6 ديسمبر', 'طلال والديوانية', '{}', 'model', '{}', 'شيك ملاحظات الوسيط قبل أي رسالة (4.19)'),
 ('ask_again_known', 'نسأل شي قاله العميل قبل (السعر، الميزانية)', 'R14، أحمد 6 ديسمبر', 'كم السعر اللي في بالك وهو قايله', '{R14}', 'model', '{agent_prompt,audit}', NULL),
 ('repeat_question', 'نعيد سؤال جاوبه أو نكرر نفس الكلام', 'R14', 'سؤال الاسم مرتين', '{R14}', 'model', '{agent_final_guard,golden,audit}', 'R14: 11 مرة في 30 يوم'),
 ('budget_alt_no_ask', 'نعرض بديل فوق الميزانية بدون «تقدر تزيد شوي؟»', 'R22، R122', 'ميزانيتها 40 وعرض 64', '{R22,R122}', 'model', '{agent_prompt,golden,audit}', 'R22: 11 مرة'),
 ('ignored_question', 'سؤال من العميل ما انجاوب', 'R4، R47', NULL, '{R23,R44,R5}', 'model', '{agent_prompt,audit}', '28 مرة'),
 ('owner_poa_demand', 'نطلب وكالة من مالك/قريب قبل ما نزور', '4.2د، R146', 'هيثم البلوشي راح لشركة ثانية', '{R146,R20}', 'model', '{agent_prompt,golden,audit}', NULL),
 ('meeting_not_handed', 'طلب اجتماع وكمّل بأسئلة', 'R45', NULL, '{R45}', 'model', '{agent_prompt,audit}', NULL),
 ('invented_info', 'معلومة من عنده (مسافة، تسليم، اسم، سعر)', '3.6، R134', 'كيف عرفت إنه أبو عدنان', '{R84,R19}', 'model', '{agent_final_guard,audit}', 'fact-guard R134')
ON CONFLICT (code) DO UPDATE SET title_ar = EXCLUDED.title_ar, rule_ref = EXCLUDED.rule_ref, example = EXCLUDED.example,
  audit_r = EXCLUDED.audit_r, guard = EXCLUDED.guard, guarded_in = EXCLUDED.guarded_in, note = EXCLUDED.note;

CREATE TABLE IF NOT EXISTS crm_repair_private.manual_sends (
  id bigserial PRIMARY KEY,
  sent_at timestamptz NOT NULL DEFAULT now(),
  phone text NOT NULL,
  conversation_id uuid,
  text_sent text NOT NULL,
  precheck jsonb,
  blocked_codes text[] NOT NULL DEFAULT '{}',
  question text,
  property_id uuid,
  approved_by text,                                -- 'ahmed' when it was in a list Ahmed approved
  saved_answer_id uuid,
  thread text
);
ALTER TABLE crm_repair_private.manual_sends ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm_repair_private.manual_sends FROM PUBLIC, anon, authenticated;

-- the chat behind a phone (Barka first), the client and the properties this chat is about
CREATE OR REPLACE FUNCTION crm_repair_private.reply_chat_context(p_phone text)
 RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE
  v_tail text := right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 8);
  c record; v_props jsonb; v_in jsonb; v_owner boolean;
BEGIN
  IF length(v_tail) < 8 THEN RETURN jsonb_build_object('found', false); END IF;
  SELECT w.id, w.company_id, w.client_id, w.customer_name, w.inquiry_classification, w.agent_muted, w.last_inbound_at, w.last_outbound_at,
         w.meta_phone_number_id, cl.name AS client_name, cl.client_type, coalesce(cl.is_seller, false) AS is_seller
    INTO c
    FROM public.whatsapp_conversations w LEFT JOIN public.clients cl ON cl.id = w.client_id
   WHERE right(regexp_replace(coalesce(w.customer_wa_id, w.customer_phone, ''), '\D', '', 'g'), 8) = v_tail
   ORDER BY (w.meta_phone_number_id = '640498595822277') DESC, w.last_message_at DESC NULLS LAST
   LIMIT 1;
  IF NOT FOUND THEN RETURN jsonb_build_object('found', false); END IF;
  v_owner := coalesce(c.inquiry_classification, '') IN ('seller', 'landlord', 'owner', 'broker')
             OR (coalesce(c.inquiry_classification, '') NOT IN ('buyer', 'tenant', 'investor')
                 AND (coalesce(c.client_type, '') IN ('seller', 'owner', 'landlord')
                      OR EXISTS (SELECT 1 FROM public.owner_leads o WHERE o.conversation_id = c.id)
                      OR EXISTS (SELECT 1 FROM public.properties p3 WHERE c.client_id IS NOT NULL AND p3.owner_client_id = c.client_id)));
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'title', p.title, 'area', p.area, 'price', p.price, 'status', p.status,
           'purpose', p.listing_purpose, 'visit_method', p.visit_method, 'mine', (p.owner_client_id = c.client_id)) ORDER BY x.last DESC), '[]'::jsonb)
    INTO v_props
    FROM (SELECT pid, max(at) AS last FROM (
            SELECT m.matched_property_id AS pid, m.message_timestamp AS at FROM public.whatsapp_messages m
             WHERE m.conversation_id = c.id AND m.matched_property_id IS NOT NULL
            UNION ALL SELECT v.property_id, v.created_at FROM public.viewings v WHERE c.client_id IS NOT NULL AND v.client_id = c.client_id AND v.property_id IS NOT NULL
            UNION ALL SELECT d.property_id, d.created_at FROM public.deals d WHERE c.client_id IS NOT NULL AND d.client_id = c.client_id AND d.property_id IS NOT NULL
            UNION ALL SELECT p2.id, p2.updated_at FROM public.properties p2 WHERE c.client_id IS NOT NULL AND p2.owner_client_id = c.client_id
          ) u GROUP BY pid ORDER BY max(at) DESC LIMIT 6) x
    JOIN public.properties p ON p.id = x.pid;
  SELECT coalesce(jsonb_agg(t.b ORDER BY t.ts), '[]'::jsonb) INTO v_in FROM (
    SELECT left(coalesce(m.transcript, m.body, '[' || m.message_type || ']'), 300) AS b, m.message_timestamp AS ts
      FROM public.whatsapp_messages m WHERE m.conversation_id = c.id AND m.direction = 'inbound'
     ORDER BY m.message_timestamp DESC LIMIT 4) t;
  RETURN jsonb_build_object('found', true, 'conversation_id', c.id, 'company_id', c.company_id, 'client_id', c.client_id,
    'name', coalesce(c.client_name, c.customer_name), 'category', c.inquiry_classification, 'is_owner_side', v_owner,
    'agent_muted', c.agent_muted, 'barka', c.meta_phone_number_id = '640498595822277',
    'hours_since_inbound', round(extract(epoch FROM (now() - c.last_inbound_at)) / 3600.0, 1),
    'properties', v_props, 'last_inbound', v_in,
    'last_typed', (SELECT string_agg(z.b, E'\n') FROM (SELECT left(m.body, 300) AS b FROM public.whatsapp_messages m
                    WHERE m.conversation_id = c.id AND m.direction = 'inbound' AND m.message_type = 'text'
                      AND m.body ~ '([A-Za-z]{2,}|[ء-ي]{2,})\s+([A-Za-z]{2,}|[ء-ي]{2,})'
                    ORDER BY m.message_timestamp DESC LIMIT 3) z));
END $$;
REVOKE ALL ON FUNCTION crm_repair_private.reply_chat_context(text) FROM PUBLIC, anon, authenticated;

-- Ahmed's saved answers that fit a question: the chat's properties first, then general ones; simple word overlap
CREATE OR REPLACE FUNCTION crm_repair_private.answer_lookup(p_phone text, p_question text, p_limit int DEFAULT 5)
 RETURNS TABLE(id uuid, scope text, property text, question text, answer text, status text, score int)
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE ctx jsonb := crm_repair_private.reply_chat_context(p_phone); v_pids uuid[];
  v_words text[];
BEGIN
  SELECT coalesce(array_agg((e->>'id')::uuid), '{}') INTO v_pids FROM jsonb_array_elements(coalesce(ctx->'properties', '[]'::jsonb)) e;
  SELECT coalesce(array_agg(DISTINCT w), '{}') INTO v_words
    FROM regexp_split_to_table(translate(lower(coalesce(p_question, '')), 'أإآةى', 'اااهي'), '[^[:alnum:]ء-ي]+') w
   WHERE length(w) >= 3 AND w NOT IN ('السلام','عليكم','اخوي','الله','هل','في','عن','على','من','كم','ايش','وش','عندكم','ممكن','يعني','الفيلا','فيلا','البيت');
  RETURN QUERY
  SELECT s.id, CASE WHEN s.property_id IS NULL THEN 'عام' WHEN s.property_id = ANY (v_pids) THEN 'عقار المحادثة' ELSE 'عقار ثاني' END,
         p.title, s.question, s.answer, s.status,
         ((SELECT count(*)::int FROM unnest(v_words) w WHERE translate(lower(s.question || ' ' || s.answer), 'أإآةى', 'اااهي') LIKE '%' || w || '%')
           + CASE WHEN s.property_id = ANY (v_pids) THEN 2 ELSE 0 END)::int AS score
    FROM public.agent_saved_answers s LEFT JOIN public.properties p ON p.id = s.property_id
   WHERE s.status IN ('active', 'pending') AND (s.property_id IS NULL OR s.property_id = ANY (v_pids))
     AND (ctx->>'company_id' IS NULL OR s.company_id = (ctx->>'company_id')::uuid)
   ORDER BY (s.status = 'active') DESC, 7 DESC, s.created_at DESC
   LIMIT p_limit;
END $$;
REVOKE ALL ON FUNCTION crm_repair_private.answer_lookup(text, text, int) FROM PUBLIC, anon, authenticated;

-- the deterministic checks. Same list as finalSendGuard R178 in the brain (keep both in step: reply_mistakes.guarded_in)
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
REVOKE ALL ON FUNCTION crm_repair_private.reply_precheck(text, text, text) FROM PUBLIC, anon, authenticated;

-- a reply Ahmed approved (his list, his words) becomes an active saved answer for the brain and every thread
CREATE OR REPLACE FUNCTION crm_repair_private.save_answer(p_property_id uuid, p_question text, p_answer text, p_source text DEFAULT 'ahmed_list', p_company_id uuid DEFAULT NULL)
 RETURNS uuid
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE v_id uuid; v_co uuid := p_company_id;
  v_q text := btrim(coalesce(p_question, '')); v_a text := btrim(coalesce(p_answer, ''));
BEGIN
  IF length(v_q) < 5 OR length(v_a) < 2 THEN RAISE EXCEPTION 'save_answer: question and answer are needed'; END IF;
  IF v_co IS NULL THEN SELECT p.company_id INTO v_co FROM public.properties p WHERE p.id = p_property_id; END IF;
  IF v_co IS NULL THEN SELECT s.company_id INTO v_co FROM public.agent_saved_answers s ORDER BY s.created_at DESC LIMIT 1; END IF;
  SELECT s.id INTO v_id FROM public.agent_saved_answers s
   WHERE s.company_id = v_co AND s.property_id IS NOT DISTINCT FROM p_property_id AND lower(btrim(s.question)) = lower(v_q) LIMIT 1;
  IF v_id IS NOT NULL THEN
    UPDATE public.agent_saved_answers SET answer = v_a, status = 'active', decided_at = now(), updated_at = now() WHERE id = v_id;
  ELSE
    INSERT INTO public.agent_saved_answers (company_id, property_id, question, answer, status, decided_at, created_at, updated_at)
    VALUES (v_co, p_property_id, v_q, v_a, 'active', now(), now(), now()) RETURNING id INTO v_id;
  END IF;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION crm_repair_private.save_answer(uuid, text, text, text, uuid) FROM PUBLIC, anon, authenticated;

-- every reply a thread sends by hand: the check it passed, and (if Ahmed approved it) the saved answer
CREATE OR REPLACE FUNCTION crm_repair_private.manual_send_record(p_phone text, p_text text, p_question text DEFAULT NULL,
  p_property_id uuid DEFAULT NULL, p_approved_by text DEFAULT NULL, p_thread text DEFAULT NULL, p_answer_to_save text DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE pc jsonb := crm_repair_private.reply_precheck(p_phone, p_text, p_question); v_ans uuid; v_codes text[];
BEGIN
  SELECT coalesce(array_agg(b->>'code'), '{}') INTO v_codes FROM jsonb_array_elements(pc->'blocks') b;
  IF p_approved_by = 'ahmed' AND p_question IS NOT NULL AND cardinality(v_codes) = 0 THEN
    v_ans := crm_repair_private.save_answer(p_property_id, p_question, coalesce(p_answer_to_save, pc->>'fixed_text'), 'ahmed_list',
               nullif(pc->'chat'->>'company_id', '')::uuid);
  END IF;
  INSERT INTO crm_repair_private.manual_sends (phone, conversation_id, text_sent, precheck, blocked_codes, question, property_id, approved_by, saved_answer_id, thread)
  VALUES (p_phone, nullif(pc->'chat'->>'conversation_id', '')::uuid, p_text, pc, v_codes, p_question, p_property_id, p_approved_by, v_ans, p_thread);
  RETURN jsonb_build_object('logged', true, 'blocked_codes', v_codes, 'changed', (pc->>'changed')::boolean, 'saved_answer_id', v_ans);
END $$;
REVOKE ALL ON FUNCTION crm_repair_private.manual_send_record(text, text, text, uuid, text, text, text) FROM PUBLIC, anon, authenticated;

-- error rate and repeat rate (before/after). by hand = manual drafts (whatsapp-reply-send) + manual_sends; deterministic =
-- the auto_fix/block checks run on what really went out; audit = the reply auditor's findings on the brain.
CREATE OR REPLACE FUNCTION crm_repair_private.reply_quality(p_days int DEFAULT 7, p_until timestamptz DEFAULT now())
 RETURNS TABLE(metric text, brain text, by_hand text)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
  WITH d AS (
    SELECT (r.analysis->>'manual_by') IS NOT NULL AS manual, array_to_string(coalesce(r.approved_messages, r.reply_messages), E'\n') AS t
      FROM public.whatsapp_reply_drafts r
     WHERE r.status = 'sent' AND r.sent_at > p_until - make_interval(days => p_days) AND r.sent_at <= p_until
    UNION ALL
    SELECT true, s.text_sent FROM crm_repair_private.manual_sends s
     WHERE s.sent_at > p_until - make_interval(days => p_days) AND s.sent_at <= p_until
  ), k AS (
    SELECT manual, t,
      (t ~ '[،,](?![0-9])' OR t ~ '(^|[^0-9])\.(\s|$)') AS punct,
      (t ~ '(العفو|نعتذر)(\s*منك(م)?)?\s*(على|عن)\s*(ال)?تا?[أا]?خير' OR t ~ 'نعتذر') AS apology,
      (t ~ 'مكتب(نا)?\s*(في\s*)?بركاء') AS office_barka,
      (t ~ 'حق(ك|كم)\s*محفوظ|(لك|لكم)\s*نصيب') AS broker_promise
    FROM d
  ), a AS (
    SELECT count(*) AS findings,
           count(*) FILTER (WHERE f.repeat_of_r IS NOT NULL OR EXISTS (SELECT 1 FROM crm_repair_private.reply_mistakes rm WHERE f.error_type = ANY (rm.audit_r))) AS repeats
      FROM public.whatsapp_reply_audit_findings f
     WHERE f.created_at > p_until - make_interval(days => p_days) AND f.created_at <= p_until
  ), ar AS (
    SELECT coalesce(sum(checked_count), 0) AS checked FROM public.whatsapp_reply_audit_runs
     WHERE created_at > p_until - make_interval(days => p_days) AND created_at <= p_until
  )
  SELECT 'رسائل انرسلت', count(*) FILTER (WHERE NOT manual)::text, count(*) FILTER (WHERE manual)::text FROM k
  UNION ALL SELECT 'فيها غلط ثابت (فواصل/اعتذار/مكتب بركاء/وعد وسيط) %',
    round(100.0 * count(*) FILTER (WHERE NOT manual AND (punct OR apology OR office_barka OR broker_promise)) / nullif(count(*) FILTER (WHERE NOT manual), 0), 1)::text,
    round(100.0 * count(*) FILTER (WHERE manual AND (punct OR apology OR office_barka OR broker_promise)) / nullif(count(*) FILTER (WHERE manual), 0), 1)::text FROM k
  UNION ALL SELECT 'فاحص الردود: ملاحظات من الردود المفحوصة %', (SELECT round(100.0 * a.findings / nullif(ar.checked, 0), 1)::text || ' (' || a.findings || ' من ' || ar.checked || ')' FROM a, ar), '-'
  UNION ALL SELECT 'منها غلط قديم يتكرر %', (SELECT round(100.0 * a.repeats / nullif(a.findings, 0), 1)::text FROM a), '-';
$$;
REVOKE ALL ON FUNCTION crm_repair_private.reply_quality(int, timestamptz) FROM PUBLIC, anon, authenticated;

-- 7. consistency_check line q (applied as a patch on the live function: the text below is appended before its final END)
DO $do$
DECLARE d text;
BEGIN
  d := pg_get_functiondef('crm_repair_private.consistency_check()'::regprocedure);
  IF position('reply_sent_over_block' in d) > 0 THEN RETURN; END IF;
  d := replace(d, 'END $function$', $x$  -- q. SQL226: a reply sent by hand although the pre-send check blocked it, or a sent reply (brain or by hand) that the
  --    same check blocks now (a mistake with a code guard went out again)
  RETURN QUERY
  SELECT 'reply_sent_over_block', 'fix', count(*)::int, string_agg(right(s.phone, 4) || ': ' || array_to_string(s.blocked_codes, ','), ' | ')
    FROM crm_repair_private.manual_sends s WHERE s.sent_at > now() - interval '24 hours' AND cardinality(s.blocked_codes) > 0
  HAVING count(*) > 0;
  RETURN QUERY
  SELECT 'reply_mistake_again', 'fix', count(*)::int, string_agg(DISTINCT x.code || ' (' || right(x.ph, 4) || ')', ' | ')
    FROM (SELECT w.customer_wa_id AS ph, b->>'code' AS code
            FROM public.whatsapp_reply_drafts r JOIN public.whatsapp_conversations w ON w.id = r.conversation_id,
                 jsonb_array_elements(crm_repair_private.reply_precheck(w.customer_wa_id, array_to_string(coalesce(r.approved_messages, r.reply_messages), E'\n'))->'blocks') b
           WHERE r.status = 'sent' AND r.sent_at > now() - interval '24 hours'
             AND b->>'code' <> 'ask_owner_promise') x   -- the brain's «سألنا صاحب الفيلا ونرد عليك» (3.41) waits for Ahmed's decision
  HAVING count(*) > 0;
END $function$$x$);
  EXECUTE d;
END $do$;
