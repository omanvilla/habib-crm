-- SQL190c (1 Dec 2026): golden cases for R150 (rent answers) and R151 (call request with no subject). Same table and rules as
-- SQL190b. The R138 gap case becomes a real case: Ahmed decided the rent is negotiable after the visit (R150b).
UPDATE crm_repair_private.agent_golden_cases
   SET name = 'rent_negotiable_two_questions', rule = 'R150b', active = true,
       why = '«هل قابل لتفاوض وفيه مكيفات»: العقل سكت عن السؤالين. الحين: «شوف العقار أول…» + جواب المكيفات',
       must_match = ARRAY['شوف[يوا]*\s*(العقار|الفيلا)\s*(أول|اول)', 'مكيف'], action_not_in = ARRAY['handoff']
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
