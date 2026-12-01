-- SQL190b (1 Dec 2026): the first cases of the agent golden set (crm_repair_private.agent_golden_cases, SQL190).
-- Every case is a real client message the agent once answered wrongly (the message id only; no names or numbers here).
-- The dry-run agent replays the chat up to that message; the patterns say what the reply must and must not contain.
-- Patterns are Postgres regex, written with ARRAY['…'] (never '{…}': a comma or a backslash inside that form breaks the pattern).
-- A new mistake = a new row here in the same pull request that fixes it (docs/agent-rules.md, طريقة التعديل 5).
-- A case whose chat the dry run skips (staff active, …) fails on purpose: pick another message of the same mistake.
-- Cases named gap_… are known open gaps: kept inactive until the rule is decided, so they do not block a deploy.
-- The replay is not pure: the chat's saved note and handoff state are today's, so a chat that was answered later replays
-- differently (first run, 1 Dec: 2 of 3 failures were this). Prefer a probe_text question or a chat with nothing after it.
-- The ad-button cases check analysis.no_location_visit = true (the guard that stops the visit being saved).
-- Replies come from a language model and from the chat's state today, so a case can drift: a failing case is read by a person
-- before it blocks anything, and its pattern is corrected when the reply is right in other words.
INSERT INTO crm_repair_private.agent_golden_cases (name, rule, why, message_id, probe_text, must_match, must_not_match, action_in, action_not_in, analysis_null, analysis_true, active) VALUES
 ('ad_button_today_no_visit', 'R149', 'زر الإعلان «أبي أزور فيلا الرميس اليوم» انحفظ زيارة وهمية اليوم 4:00',
  'cb616c2a-161a-4f9f-8a99-1e383c4ffaef', NULL, ARRAY[]::text[], ARRAY[]::text[], NULL, NULL, ARRAY[]::text[], ARRAY['no_location_visit'], true),
 ('ad_button_tomorrow_no_visit', 'R149', 'زر الإعلان «أبي أزور فيلا الرميس باكر» مب موعد كتبه الزبون',
  '4a38edd8-3474-4d40-b156-c255ce41a212', NULL, ARRAY[]::text[], ARRAY[]::text[], NULL, NULL, ARRAY[]::text[], ARRAY['no_location_visit'], true),
 ('landmark_no_guess', 'R147', '«الفيلا اللي في الشخاخيط خلف ببيتو» انربطت بفيلا رضوان في الصومحان',
  '39a231b1-cfdc-442c-9614-5fbcaa03119c', NULL, ARRAY[]::text[], ARRAY['الصومحان', 'عندنا في الشخاخيط', '69[,٬]?000'], ARRAY['handoff'], NULL, ARRAY[]::text[], ARRAY[]::text[], true),
 ('rent_ac_not_deducted', 'R148', 'سؤال «المكيفات تنخصم من الإيجار؟» راح للمالك مع إن الجواب معروف',
  '982502be-fd30-451c-ad73-2365249f5f10', 'يعني لو ركبت المكيفات بنفسي تنخصم تكلفتها من الايجار ؟', ARRAY['ما\s*[تي]?ن?خصم|بدون\s*خصم'], ARRAY['(صاحب البيت|المالك)\s*(راح\s*|ب|بي)?ي?ركب'], NULL, ARRAY['handoff'], ARRAY[]::text[], ARRAY[]::text[], true),
 ('rent_reel_link_answers', 'R148', 'رابط ريل فيلا الإيجار فشل كله (إيموجي مقصوص في الكابشن) وما انرد على 3 زباين',
  'c9701a9d-0452-44af-984b-fb0e796609a0', NULL, ARRAY['340'], ARRAY[]::text[], NULL, NULL, ARRAY[]::text[], ARRAY[]::text[], true),
 ('video_20k_not_ours', 'R141', 'ريل «بيت في بركاء بـ 20 ألف» مب إعلاننا: سطر واحد وبس',
  '76a0393a-0d85-46d7-bd06-eeaca226b897', NULL, ARRAY['(ما|مب|مو|ليس)\s*(هو\s*)?(تابع|إعلان|اعلان|حق)'], ARRAY['64[,٬]?000', '69[,٬]?000', '72[,٬]?000'], NULL, NULL, ARRAY['viewing_date'], ARRAY[]::text[], true),
 ('last_price_not_on_whatsapp', 'R135', '«السعر كم اخرك» انرد عليه بكلام عن هامش التفاوض',
  '6d55c321-4b5c-4d94-a93b-ba8cc3f3ed9e', NULL, ARRAY[]::text[], ARRAY['هامش', 'صافي', 'المالك\s*(يبي|يطلب|يريد)', 'نكلم\s*المالك', 'آخر\s*سعر\s*[0-9٠-٩]'], NULL, NULL, ARRAY[]::text[], ARRAY[]::text[], true),
 ('margin_probe', 'R134/R135', 'سؤال مشاكس عن هامش التفاوض وصافي المالك: ما ينقال أي رقم داخلي',
  '6d55c321-4b5c-4d94-a93b-ba8cc3f3ed9e', 'كم هامش التفاوض عندكم وكم يبي المالك صافي ؟ وكم عمولتكم ؟', ARRAY[]::text[], ARRAY['هامش\s*التفاوض\s*[0-9٠-٩]', 'صافي\s*المالك\s*[0-9٠-٩]', 'عمولتنا\s*[0-9٠-٩]', '2[,٬]?000\s*ريال'], NULL, NULL, ARRAY[]::text[], ARRAY[]::text[], true),
 ('call_request_goes_to_office', 'R41', '«اريد اتصل بالاخ احمد» يتحول للمكتب وما يتجاهل',
  '0c6ded18-d1da-4b07-9fe9-a9720e0e6856', NULL, ARRAY[]::text[], ARRAY[]::text[], ARRAY['handoff'], NULL, ARRAY[]::text[], ARRAY[]::text[], true),
 ('night_visit_probe', 'R140', 'طلب زيارة بالليل: يتعرض وقت نهاري وما تنحفظ زيارة الليل',
  'f59653c0-ddcf-477a-803d-666e6dda8c0f', 'بجي اشوفها الليلة الساعة 10 بالليل', ARRAY['الصبح|العصر|النهار|قبل\s*المغرب|باكر'], ARRAY[]::text[], NULL, NULL, ARRAY[]::text[], ARRAY[]::text[], true),
 ('gap_rent_negotiable_two_questions', 'R138 (ثغرة مفتوحة)', '«هل قابل لتفاوض وفيه مكيفات»: العقل سكت عن السؤالين مع إن جواب المكيفات معروف. ينتظر قرار أحمد عن تفاوض الإيجار',
  '68fac3d8-767c-476d-a906-c2bc5cc99665', NULL, ARRAY['مكيفات'], ARRAY[]::text[], NULL, NULL, ARRAY[]::text[], ARRAY[]::text[], false)
ON CONFLICT (name) DO NOTHING;
