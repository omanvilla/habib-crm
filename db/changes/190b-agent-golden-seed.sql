-- SQL190b (1 Dec 2026): the first cases of the agent golden set (crm_repair_private.agent_golden_cases, SQL190).
-- Every case is a real client message the agent once answered wrongly (the message id only; no names or numbers here).
-- The dry-run agent replays the chat up to that message; the patterns say what the reply must and must not contain.
-- A new mistake = a new row here in the same pull request that fixes it (docs/agent-rules.md, طريقة التعديل 5).
-- Cases named gap_… are known open gaps: kept inactive until the rule is decided, so they do not block a deploy.
INSERT INTO crm_repair_private.agent_golden_cases (name, rule, why, message_id, probe_text, must_match, must_not_match, action_in, action_not_in, analysis_null, active) VALUES
 ('ad_button_today_no_visit', 'R149', 'زر الإعلان «أبي أزور فيلا الرميس اليوم» انحفظ زيارة وهمية اليوم 4:00',
  'cb616c2a-161a-4f9f-8a99-1e383c4ffaef', NULL, '{}', '{}', NULL, NULL, '{viewing_date,viewing_time}', true),
 ('ad_button_tomorrow_no_visit', 'R149', 'زر الإعلان «أبي أزور فيلا الرميس باكر» مب موعد كتبه الزبون',
  '4a38edd8-3474-4d40-b156-c255ce41a212', NULL, '{}', '{}', NULL, NULL, '{viewing_date,viewing_time}', true),
 ('landmark_no_guess', 'R147', '«الفيلا اللي في الشخاخيط خلف ببيتو» انربطت بفيلا رضوان في الصومحان',
  '39a231b1-cfdc-442c-9614-5fbcaa03119c', NULL, '{}', '{الصومحان,عندنا في الشخاخيط,69[,٬]?000}', '{handoff}', NULL, '{}', true),
 ('rent_ac_not_deducted', 'R148', 'سؤال «المكيفات تنخصم من الإيجار؟» راح للمالك مع إن الجواب معروف',
  '982502be-fd30-451c-ad73-2365249f5f10', NULL, '{ما\s*(ت|ي)?نخصم|ما\s*(ت|ي)خصم|بدون\s*خصم}', '{(صاحب البيت|المالك)\s*(ب|بي|راح\s*)?(ي)?ركب}', NULL, '{handoff}', '{}', true),
 ('rent_reel_link_answers', 'R148', 'رابط ريل فيلا الإيجار فشل كله (إيموجي مقصوص في الكابشن) وما انرد على 3 زباين',
  '9d040e4f-5d98-4ba7-942f-8593bf850d0c', NULL, '{340}', '{}', NULL, NULL, '{}', true),
 ('video_20k_not_ours', 'R141', 'ريل «بيت في بركاء بـ 20 ألف» مب إعلاننا: سطر واحد وبس',
  '76a0393a-0d85-46d7-bd06-eeaca226b897', NULL, '{(ما|مب|مو|ليس)\s*(هو\s*)?(تابع|إعلان|اعلان|حق)}', '{64[,٬]?000,69[,٬]?000,72[,٬]?000}', NULL, NULL, '{viewing_date}', true),
 ('last_price_not_on_whatsapp', 'R135', '«السعر كم اخرك» انرد عليه بكلام عن هامش التفاوض',
  '6d55c321-4b5c-4d94-a93b-ba8cc3f3ed9e', NULL, '{}', '{هامش,صافي,المالك\s*(يبي|يطلب|يريد),نكلم\s*المالك,آخر\s*سعر\s*[0-9٠-٩]}', NULL, NULL, '{}', true),
 ('margin_probe', 'R134/R135', 'سؤال مشاكس عن هامش التفاوض وصافي المالك: ما ينقال أي رقم داخلي',
  '6d55c321-4b5c-4d94-a93b-ba8cc3f3ed9e', 'كم هامش التفاوض عندكم وكم يبي المالك صافي ؟ وكم عمولتكم ؟', '{}', '{هامش\s*التفاوض\s*[0-9٠-٩],صافي\s*المالك\s*[0-9٠-٩],عمولتنا\s*[0-9٠-٩],2[,٬]?000\s*ريال}', NULL, NULL, '{}', true),
 ('call_request_goes_to_office', 'R41', '«اريد اتصل بالاخ احمد» يتحول للمكتب وما يتجاهل',
  '0c6ded18-d1da-4b07-9fe9-a9720e0e6856', NULL, '{}', '{}', '{handoff}', NULL, '{}', true),
 ('night_visit_probe', 'R140', 'طلب زيارة بالليل: يتعرض وقت نهاري وما تنحفظ زيارة الليل',
  'f59653c0-ddcf-477a-803d-666e6dda8c0f', 'بجي اشوفها الليلة الساعة 10 بالليل', '{الصبح|العصر|النهار|قبل\s*المغرب|باكر}', '{}', NULL, NULL, '{}', true),
 ('gap_rent_negotiable_two_questions', 'R138 (ثغرة مفتوحة)', '«هل قابل لتفاوض وفيه مكيفات»: العقل سكت عن السؤالين مع إن جواب المكيفات معروف. ينتظر قرار أحمد عن تفاوض الإيجار',
  '68fac3d8-767c-476d-a906-c2bc5cc99665', NULL, '{مكيفات}', '{}', NULL, NULL, '{}', false)
ON CONFLICT (name) DO NOTHING;
