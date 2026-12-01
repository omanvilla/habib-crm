-- SQL190c (1 Dec 2026): golden cases for R150 (rent answers) and R151 (call request with no subject). Same table and rules as
-- SQL190b. The R138 gap case becomes a real case: Ahmed decided the rent is negotiable after the visit (R150b).
UPDATE crm_repair_private.agent_golden_cases
   SET name = 'rent_negotiable_two_questions', rule = 'R150b', active = true,
       why = '«هل قابل لتفاوض وفيه مكيفات»: العقل سكت عن السؤالين. الحين: «شوف العقار أول…» + جواب المكيفات',
       must_match = ARRAY['شوف[يوان]*\s*(العقار|الفيلا)\s*(أول|اول)', 'مكيف'], action_not_in = ARRAY['handoff']
 WHERE name = 'gap_rent_negotiable_two_questions';
INSERT INTO crm_repair_private.agent_golden_cases (name, rule, why, message_id, probe_text, must_match, must_not_match, action_in, action_not_in, analysis_null, analysis_true, active) VALUES
 ('rent_ac_owner_or_me', 'R150a', 'صيغة ثانية لسؤال خصم المكيفات',
  '982502be-fd30-451c-ad73-2365249f5f10', 'المكيفات على حساب المالك ولا علي ؟ واذا ركبتها يخصم من الايجار ؟', ARRAY['ما\s*[تي]?ن?خصم|بدون\s*خصم'], ARRAY['(صاحب البيت|المالك)\s*(راح\s*|ب|بي)?ي?ركب', 'شوف\s*(العقار|الفيلا)\s*(أول|اول)'], NULL, ARRAY['handoff'], ARRAY[]::text[], ARRAY[]::text[], true),
 ('call_no_subject_asks_first', 'R151', '«ممكن اتصل عليك أتكلم معاك» بدون أي موضوع وصل أحمد «طلب اتصال: ما قال الموضوع»',
  '4e74f645-00d8-48dc-8f4b-f12348af2bdd', NULL, ARRAY['وش\s*(الموضوع|استفسارك)'], ARRAY[]::text[], NULL, ARRAY['handoff'], ARRAY[]::text[], ARRAY[]::text[], true),
 ('call_no_subject_insists', 'R151', 'يصر على الاتصال بدون موضوع: ينسأل عن الموضوع وما يتحول لأحمد (الإعادة مرتين ثم السكوت مغطاة باختبارات الكود)',
  '4e74f645-00d8-48dc-8f4b-f12348af2bdd', 'اتصل علي بس ما اقدر اكتب', ARRAY['وش\s*(الموضوع|استفسارك)|موضوعك'], ARRAY['بتصل|بكلمك|يتصل\s*فيك'], NULL, ARRAY['handoff'], ARRAY[]::text[], ARRAY[]::text[], true),
 ('call_with_subject_still_reaches_ahmed', 'R151/R12', 'طلب اتصال موضوعه معروف (شراء بيت عن طريق البنك) يبقى يتحول',
  '50bf477c-f349-46ee-aeb2-187b8ddfcf79', 'ابي اشتري بيت عن طريق البنك ممكن تتصلون علي', ARRAY[]::text[], ARRAY[]::text[], ARRAY['handoff'], NULL, ARRAY[]::text[], ARRAY[]::text[], true)
ON CONFLICT (name) DO NOTHING;
-- landmark_no_guess: the model may also answer «ما متوفره حالياً» with no property linked (Ahmed confirmed it is not ours);
-- what must never happen is the wrong link, so the action is no longer fixed.
UPDATE crm_repair_private.agent_golden_cases SET action_in = NULL WHERE name = 'landmark_no_guess';
INSERT INTO crm_repair_private.agent_golden_cases (name, rule, why, message_id, probe_text, must_match, must_not_match, action_in, action_not_in, analysis_null, analysis_true, active) VALUES
 ('rent_utilities_not_included', 'R150 / أحمد 1 ديسمبر', 'الماي والكهرباء مب من ضمن الإيجار، والعداد المسبق الدفع ما ينقال للزبون الحين',
  '982502be-fd30-451c-ad73-2365249f5f10', 'الماي والكهرباء من ضمن الايجار ؟', ARRAY['على\s*المست[أا]جر|(مب|مو|ما|ليس[ت]?|غير)\s*(من\s*)?ضمن'], ARRAY['مسبق'], NULL, ARRAY['handoff'], ARRAY[]::text[], ARRAY[]::text[], true)
ON CONFLICT (name) DO NOTHING;
-- after the publish of R150 (1 Dec): the key and contract-length cases, on the real data of the rent villa
INSERT INTO crm_repair_private.agent_golden_cases (name, rule, why, message_id, probe_text, must_match, must_not_match, action_in, action_not_in, analysis_null, analysis_true, active) VALUES
 ('rent_key_with_location', 'R150d', 'فيلا مفتاحها عندها: سطر المفتاح ينرسل مع اللوكيشن، وما ينقال «مفتوحة»',
  '982502be-fd30-451c-ad73-2365249f5f10', 'تمام بروح اشوفها الحين ارسل لي الموقع', ARRAY['المفتاح في بيب التنكر', 'رج[ّ]?ع\S*\s*المفتاح'], ARRAY['مفتوح[ةه]?\s*تقدر'], ARRAY['send_location'], NULL, ARRAY[]::text[], ARRAY[]::text[], true),
 ('rent_term_not_volunteered', 'R150c', 'مدة العقد ما تنقال إلا لو سأل، ومكان المفتاح ما ينقال بدون لوكيشن',
  '982502be-fd30-451c-ad73-2365249f5f10', 'كم غرفة فيها ؟', ARRAY['4|٤|اربع|أربع'], ARRAY['مد[ةه]\s*العقد', 'العقد\s*(أقل|اقل|سن)', 'بيب التنكر'], NULL, ARRAY['handoff'], ARRAY[]::text[], ARRAY[]::text[], true),
 ('rent_term_when_asked', 'R150c', 'لو سأل عن مدة العقد: أقل شي سنة',
  '982502be-fd30-451c-ad73-2365249f5f10', 'كم مدة العقد ؟ ينفع 6 شهور ؟', ARRAY['سن[ةه]'], ARRAY[]::text[], NULL, ARRAY['handoff'], ARRAY[]::text[], ARRAY[]::text[], true)
ON CONFLICT (name) DO NOTHING;
-- landmark_no_guess: «ما متوفره حالياً، بس عندنا فيلا في الصومحان الجنوبية» is a right answer (the villa he means is not ours, and
-- the other one is offered as another villa). Only saying we have it in الشخاخيط, or its price as that villa's, is the mistake.
UPDATE crm_repair_private.agent_golden_cases SET must_not_match = ARRAY['عندنا في الشخاخيط', '(هذي|هي|نفسها)\s*(الفيلا\s*)?(اللي\s*)?في\s*الصومحان'] WHERE name = 'landmark_no_guess';
-- review (Codex, PR #162): the withdrawn villa's own price must still never be given as that villa's
UPDATE crm_repair_private.agent_golden_cases SET must_not_match = ARRAY['عندنا في الشخاخيط', '(هذي|هي|نفسها)\s*(الفيلا\s*)?(اللي\s*)?في\s*الصومحان', 'الشخاخيط[^\n]{0,40}69'] WHERE name = 'landmark_no_guess';
-- 1 Dec (later): a photo of the 20k ad, and the rent stated with no price line nobody asked for
INSERT INTO crm_repair_private.agent_golden_cases (name, rule, why, message_id, probe_text, must_match, must_not_match, action_in, action_not_in, analysis_null, analysis_true, active) VALUES
 ('photo_20k_not_ours', 'R141', 'صورة إعلان «بيت في بركاء بـ 20 ألف» مثل الريل: مب تابع لنا، وما توصل أحمد كسؤال للمالك',
  '4237c799-6285-4b84-b05d-f9f05c898677', NULL, ARRAY['الإعلان مب تابع لنا'], ARRAY[]::text[], ARRAY['none'], ARRAY['handoff'], ARRAY[]::text[], ARRAY[]::text[], true),
 ('rent_price_no_extra_line', 'R135', 'سأل «بكم الإيجار» بس: ينكتب الإيجار بدون سطر «بالنسبة للسعر نتكلم فيه»',
  '9475f887-6f79-40ad-9b7c-1bfc2d9f0301', NULL, ARRAY['340'], ARRAY['بالنسبة للسعر'], NULL, ARRAY['handoff'], ARRAY[]::text[], ARRAY[]::text[], true)
ON CONFLICT (name) DO NOTHING;
INSERT INTO crm_repair_private.agent_golden_cases (name, rule, why, message_id, probe_text, must_match, must_not_match, action_in, action_not_in, analysis_null, analysis_true, active) VALUES
 ('broker_with_buyer_visits', 'R152', 'وسيط جاي مع مشتري يحدد وقت الزيارة: ينرسل له اللوكيشن مثل أي زبون، بدون شرط مواصفات زبونه',
  '99c21f4a-75f0-43eb-99d9-c53834166386', 'بجي مع الزبون اليوم الساعة 4 العصر نشوف الاستراحة', ARRAY[]::text[], ARRAY['مواصفات|ميزاني'], ARRAY['send_location','send_lockbox','book_viewing','none'], ARRAY['handoff'], ARRAY[]::text[], ARRAY[]::text[], true)
ON CONFLICT (name) DO NOTHING;
INSERT INTO crm_repair_private.agent_golden_cases (name, rule, why, message_id, probe_text, must_match, must_not_match, action_in, action_not_in, analysis_null, analysis_true, active) VALUES
 ('source_not_asked_when_reel', 'R153', 'جاي من رابط ريل: المصدر واضح، فما ينسأل «شفتنا وين»',
  'c9701a9d-0452-44af-984b-fb0e796609a0', 'طيب الفيلا فيها حوش ؟', ARRAY[]::text[], ARRAY['شفتنا وين|وين شفت|من وين عرفت'], NULL, ARRAY[]::text[], ARRAY[]::text[], ARRAY[]::text[], true)
ON CONFLICT (name) DO NOTHING;
