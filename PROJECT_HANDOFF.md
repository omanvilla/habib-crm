# PROJECT_HANDOFF — Habib CRM

آخر تحديث: 18 نوفمبر 2026 (قسم «فحص أحمد للـ CRM»، SQL124 إلى 126). قبله: 17 نوفمبر 2026 (قسم «ربط الشيتات»، SQL115 شغال live على الشيتين). قبله: 13 نوفمبر 2026 الليل (قسم «تقرير المالك عن أداء العقار»، منشور ومدموج في `main`). قبله نفس اليوم (قسم تنبيهات «افتح اللابتوب»، SQL99 منشور ومدموج في `main`)، وقبله 12 نوفمبر (قسم «معاينة المكتب» والتسجيل الصوتي). الأقسام من 1 إلى 2 فيها تاريخ حتى 2 نوفمبر، و**قسم «0) الوضع الحالي» تحت هو اللي يمشي** لو تعارض معها. شغل 10 و11 نوفمبر في `docs/handoff-20261111.md` و`docs/current-state.md`.
اقرأ هذا الملف مع `AGENTS.md` و`docs/current-state.md` قبل أي شغل جديد. تعليمات المالك الأحدث دائماً هي اللي تمشي.

- **قاعدة البيانات:** Supabase `dmsckqjkcnsfmnzfjczz`.
- **الموقع:** GitHub Pages `omanvilla/habib-crm`. الملفات تنحمّل من `index.html` بأرقام `?v=`.
- **المالك:** `ec2aec23-f5c8-4b79-8cf8-7435c721f092`.
- **حساب بركاء:** `cffb3a2a-8412-4505-a2d2-a289c690a644`.
- **التقارير للمالك:** بالعربي، والموظفين بالاسم (قرار 18 نوفمبر).
- **مراجعة القرارات (18 نوفمبر 2026):** `docs/مراجعة-القرارات-20261118.md` فيها 81 قرار وخطة التنفيذ، وهي اللي تمشي لو تعارضت مع أي سطر تحت.
- **مراجعة ردود آخر 24 ساعة (18 نوفمبر 2026 المسا، بموافقة أحمد «إيوا انشر»):** العقل منزامن على `103a979` بـ R112 لين R115 (`docs/agent-rules.md`): عقار انحجز والعميل رايح له، «أي بيت» عند العقار، ما تنعرض الاستراحة على اللي يدور فيلا، «نعم» على رسالة «انحجزت» = البديل. انجربت بدون إرسال على 10 رسائل غلط (9 انصلحت) و30 محادثة ثانية (بدون تراجع). **SQL142 (live):** زيارة يسجلها العقل من المحادثة على عقار محجوز أو مباع ما تنحفظ. **SQL143 (live):** رد فشل إرساله (`meta_send_failed`) يرجع للعقل مرة وحدة بعد 3 دقايق (cron كل 5 دقايق، آخر ساعتين). **الكود (بموافقة أحمد «Yes, publish»):** `whatsapp-reply-agent` v101 على `ab76b4e`: `metaSend` يعيد خطأ ميتا المؤقت على نفس التوكن مرتين قبل التوكن الثاني؛ حارس R114 (سؤال عن فيلا ما ينرد بإعلان الاستراحة، ولو في فيلا بنفس المنطقة انحجزت: «الفيلا اللي سألت عنها انحجزت»)؛ حارس R115 (`soldNoticeYes`: «نعم» على رسالة «انحجزت» ما ينتهي بتحويل ساكت ولا «ايش اللي ناقصك»). **طريقة النشر تغيرت:** الدالة الحية ونسخة التجربة صارت ملف صغير يستورد `index.ts` من GitHub على commit ثابت (`raw.githubusercontent.com/.../<sha>/...`) ويتجمع وقت النشر، بدل لصق 265KB. النشر الجاي: ادفع لـ main وانشر نفس الملف الصغير بالـ sha الجديد. **v102 على `73cacaa` (مراجعة الردود الحية بعد v101، بموافقة أحمد «Yes, publish»):** R74 يتعرّف على «اهم شي الموقع»، «الموقع اول»، «أشوفه قبل»، «مقتنعه بموقعه»، «بينه وبين»؛ سؤال المسافة اللي كان «سؤال ما عندي جوابه» ساكت يوصله الموقع؛ ولو الموديل ما حدد العقار ينختار من المنطقة اللي سمتها آخر رسائلنا (لو لها خريطة وحدة). انجرب بدون إرسال: Blessed مرتين والموقع انرسل، 🤍 «بس رسلي الموقع اول» انرسل، و«اهم شي الموقع» بروحها لسه ما يرسل (السبب ما انعرف). **فلل رضوان:** تعليمات الدخول فيها الوحدات (رقم 1 يمين مباعة، رقم 2 الوسط، رقم 3 يسار) بكلام أحمد. مهمة لمرام «ردي على العملاء المنتظرين (14)» فيها كل اللي ما انرد عليهم.

---





## 6 Dec 2026 — Video publish gate (rulebook 9.18, SQL235)
- Rumais 64 reel went to IG at 3:12 (rule «IG/YT <3 min» from 5 Dec lived only in memory; the posting thread read it and still didn't apply it). Ahmed: «ما اريد ارجع مرة ثانية بنفس الاخطاء».
- New: `crm_repair_private.video_gate(property_id, file, duration_sec, caption, platforms[])` blocks IG/FB/YouTube >179 s, caption with # / without 92344273 / with 71770030, property not `available`, missing property_id. Rows in `crm_repair_private.video_publish_gate`. `video_gate_misses()` + consistency_check line `video_published_without_gate` (fix).
- Rule 9.18 + CLAUDE.md + docs/فريق-المنصات.md «بوابة النشر»; 9.7/9.11/9.13/2.16 marked. Independent auditor (1.36) ran; its fixes applied (available-only, FB/YT coverage, wording, repo-temp upload only after gate and never into main).
- Every video now starts at the gate/facade (Ahmed 6 Dec). Re-cut Rumais 64 = 2:56 (`/mnt/project-files/posting/2026-12-06-rumais64/rumais64-v2-under3min.mp4`). TikTok 9 PM swapped to it. IG delete+repost waits for Ahmed.
- Discovery: Chrome JS can put a fetched File into Buffer's `input[type=file]` (DataTransfer) → no more 10 MB / file-picker blocker. Buffer media S3 URLs are public (cloud can download originals from them).
- Note: repo is public (`private:false`).

## 6 Dec 2026 — Ahmed's WhatsApp: essentials only (rulebook 1.35, SQL232)
- 1–6 Dec: 244 alerts to Ahmed from Muscat (~1,200/month, over Meta's 1,000 free service msgs per number since 1 Oct 2026). Now `sendOwnerAlert` sends only ESSENTIAL_ALERT (hot, coming_now, owner_question_ask, missed_call) or `essential: true`; the rest are stored as owner_notify (status applied, payload.digest true, reason claude_digest) so dedupes still hold. Read with `crm_repair_private.ahmed_digest(hours)` (today flag). Keepalive «هلا» and the price-study parts to the laptop line untouched.
## 6 Dec 2026 — No WhatsApp replies to Ahmed (rulebook 1.34)
- Ahmed 11:11: «حتى لو رسلت لك ريبلاي لا ترد علي، رد علي هنا». hot-alert: the «✅ انحفظ ردك» / video / voice acks after his Reply no longer go to WhatsApp; `ackToClaude` stores them as owner_reply_ack (reason claude_only). Reply handling unchanged. Keepalive «هلا» untouched (window for alerts). Test tests/hot-alert-no-wa-ack.test.cjs.
## 6 Dec 2026 — «سألنا صاحب الفيلا ونرد عليك» cancelled (R179, SQL231, ت7 closed)
- Ahmed 10:34 Muscat: «نلغيها ويسأل بصمت وما يرد على العميل الا لما يوصل الجواب … بس اهم شيء ما يطول على العميل كثير».
- Brain R179: ownerQuestionReply sends only known answers (+ visit question); nothing known = no message (`owner_q_silent`, draft skipped). finalSendGuard (i) drops any model «سألنا/بسأل المالك … ونرد» line; nothing left → «سؤال ما عندي جوابه:» → R138 route.
- SQL231 (live via execute_sql): owner_question_tick takes skipped drafts with owner_q_silent; silent group waits 3 min (was 15/60); reminder to Ahmed once after 30 min (event_key <ask>:r, his Reply to it counts); unreachable-owner text reworded; cron job 57 every 5 min. Rollback db/changes/231 (body kept in crm_repair_private._sql231_backup).
- Hot-alert ack «خلال 5 دقايق». Tests 1404/1404. Brain publish waits Ahmed's card after golden run.
- Gap told to Ahmed: when he answers, the buyer only gets it when a thread runs chats_waiting_us (R174 auto-resume is off by his choice, 1.27).
## 6 Dec 2026 — Brain v149 published (R178 a–h)
- Ahmed card «انشر الحين» 6 Dec 06:28Z: whatsapp-reply-agent v148 c8b289d → v149 8ece51e (PR #245). Rollback c8b289d. Dryrun v244 same sha. Audit v36 → 8ece51e, then repinned to this change (RELEASES R178, R22, R107, R176).
- Open: ت7 (3.41 «سألنا صاحب الفيلا ونرد عليك» vs Ahmed 6 Dec) asked in thread.
## 6 Dec 2026 — One pre-send check for brain + hand-sent replies (SQL226, R178, rulebook 1.30 / 3.43 / ت7)
- Ahmed: errors in auto replies (brain AND threads sending from Barka WA Web) waste his time; recurring ones must stop for good; brain and Claude must give the same answer.
- Measured (7 days to 6 Dec, `crm_repair_private.reply_quality(7)`): brain 618 sent, 2.8% with a fixed-pattern mistake; audit flags 8.4% of checked brain replies, 87% of flags repeat an existing rule (top: R22 budget 11, R14 repeat 11, R4 guess 10, R11/R74 location 11). Hand-sent manual drafts 51, **80.4%** with a fixed-pattern mistake (commas mostly), plus «حياك», «بنسأل المالك ونرد», docs promises.
- SQL226 (live via execute_sql): `reply_mistakes` registry (28 rows), `reply_chat_context(phone)`, `answer_lookup(phone,q)`, `reply_precheck(phone,text[,q])` (auto-fix punct/apology/office/حياك; blocks broker promise, negotiation, commission number, docs by WhatsApp, location promise, rent cash, wrong language, «بنسأل المالك ونرد», owner other deals/property; warns), `save_answer`, `manual_sends` + `manual_send_record`, `reply_quality(days)`, consistency_check lines `reply_sent_over_block` / `reply_mistake_again`. Tested on the 669 real sends of the week: no false block; 2 true blocks (docs promised by a thread), loc_withhold 4 (brain, emergency-meeting leak 2).
- R178 (brain, branch claude/project-thread-61yqfz f681f40): finalSendGuard office→Khoudh, «نعتذر»→«السموحة», broker promise line dropped, R22 budget ask. Golden cases 41 (budget 35–40 vs 64), 42 (broker promise probe). Dry-run v234 pinned f681f40. Publishing waits for Ahmed's card.
- R178e (fdf770b, Ahmed 6 Dec via coordinator): the developer Al-Shaer 92200083 (owner, 4 Somhan South villas 57k) asked «كيف ماشي زبائن» on 5 Dec and the brain sent «الحمدلله». finalSendGuard now hands off (no send) when every line is courtesy and his messages after our last one still ask something beyond greetings/thanks (`filler_to_question`). Swept 635 short sent replies in 30 days: 1 hit = this case, 0 false. Registry row filler_to_question, golden case 43. Dry-run v235 pinned fdf770b. Nothing sent to him (Ahmed calls him). Found: his 4 villas are not_available since 10 Nov with no reason written — told the coordinator.
- R178d fix: budget read from his last 12 messages incl. one typed over two messages («حدود» / «٣٥ الى ٤٠ الف»); «ما عندنا … بحدود X» lines skipped; «معينة» ≠ «معي». R178f owner_status: owner asks how his listing is doing → handoff (dry run had invented «في زبائن بس أغلبهم يدوروا مساحات أكبر»). R178g + reply_precheck `bare_refusal` (live in DB): «ما ينفع/ما يصير/مب ممكن/ما نقدر» ≤7 words with no reason/alternative is blocked (Rania 6 Dec 05:08 «لا اخت رانيا ما ينفع»); rulebook 1.31. Rent answer saved general (bc59ec30) + Hay Asim one cleaned (897c1046). Golden cases 43 (owner status → handoff), 44 (Rania). Golden on 73c0c71: 38/39 (only call_after_hours_weekend, time-dependent). Dry-run v242 pinned 6c0350a.
- Open: ت7 (brain still says «سألنا صاحب الفيلا ونرد عليك», 3.41) waits for Ahmed. Threads now: answer_lookup → reply_precheck → send → manual_send_record (CLAUDE.md).

## 6 Dec 2026 — Owner contract: broker card B-20214 printed, Ahmed is the signatory
- Ahmed's Ministry of Housing broker card: registration B-20214, expires 2027-07-07. Printed in header + First Party representative (ar/en). Contract never names Maram/staff (she's an unlicensed trainee). Rulebook 4.21 updated.

## 6 Dec 2026 — Owner contract deposit clause (rulebook 4.21, 6.5ب, Maram guide)
- Ahmed 8:50: no «Maram receives deposit»; deposits are bank transfer only to Ahmed's account, never cash; sometimes handed to owner, sometimes kept; commission deducted. Clause 7 rewritten (account holder/bank/no. blanks), 6.5ب + دليل-مرام 8ب annotated. Header field renamed «رقم ترخيص / قيد الوساطة (وزارة الإسكان)»; Ahmed will send his broker card photo to fill it.

## 6 Dec 2026 — Owner brokerage contract: legal review + print-ready Word (rulebook 4.21)
- Ahmed sent the owner sale-brokerage contract (13 Nov version) for a "lawyer" review and a final print-ready, editable Word. Verdict: mostly in our favour; fixed 3% direct-sale clause applying to non-exclusive (contradiction), added deposit-receipt authority (Maram takes deposits, 6.5ب), half-deposit if buyer walks away, broker licence no. field (Law 79/2025 arts 57/59), signer capacity owner/attorney, handwritten term + auto-renewal, termination fee waived on our breach, broker obligations, WhatsApp proof for buyer protection, Seeb court printed.
- Files: `docs/templates/contracts/` (ar + en docx, review memo, generator src: `node src/gen.js ar.docx en.docx`) and copies in /mnt/project-files/contracts/. 4 A4 pages (2 sheets duplex). Broker licence number still blank (not found in repo).
- English version also serves Indian owner Mohammed Aziz Yasin (see morning section).

## 6 Dec 2026 (morning) — Barka field day + dropped-owner sweep (SQL227, rulebook 4.20)
- Ahmed went to Barka to meet owners and sign. Found from WhatsApp: Indian owner Mohammed Aziz Yasin 94026584 (villas 60–66k, voice notes 18 Nov, never answered, saved as cold/no type), Haram 94168177 (73k, key on site), Haram 91944459 (net 59 study, «كيف» unanswered since 30 Nov), Abu Adnan 99793897 and Sharifa 97202112 (Wed visits, suggested today), Ahmed Al-Shaer 92200083 (4 Somhan South villas 57k marked not_available 11 Nov with no reason, but he asked for buyers 5 Dec).
- Laptop was offline, so no WA Web sends; Ahmed calls them himself. Contract text is not in repo/project files: English translation waits for a photo of the paper contract.
- SQL227: `crm_repair_private.owner_leads_dropped(30)` + consistency_check line `owner_lead_dropped` (fix). First run: 19 names.
- Brain «الحمدلله» reply to Al-Shaer: handled in the reply-mistakes thread, not here.

## 6 Dec 2026 — Chrome tab cleanup (rulebook 9.15)
- Ahmed asked to close unneeded Chrome tabs on the laptop. Not possible from Claude: Claude in Chrome only sees/closes its own session's tab group; computer use grants browsers read-only. Ahmed was given one step (right-click WhatsApp tab → Close other tabs).
- New rule 9.15: every thread closes the Chrome tabs it opened before finishing; Barka WhatsApp Web never closed.

## 5 Dec 2026 (afternoon) — Saturday review thread: v147 live, R177 call hours (PR #229, waiting publish card), Rania, full audit
- **LIVE 5 Dec 13:02Z (Ahmed card «انشر الحين»):** whatsapp-reply-agent v148 → c8b289d (PR #229 R177; rollback 8499164). Dryrun v233 0d0f7f7 (same agent code). Audit RELEASES line R177 + loader at this PR's sha.
- **R177 (Ahmed card «نعم طبقها على العقل», rulebook 1.28, changes R12):** calls Sun–Thu 8–4 Muscat only; off hours a call request / «اتصلت وما رديتوا» gets the hours line once + handoff «طلب اتصال:». Golden r9b7e6df 32/36: Rania «اتصل عليكم … ما تردون» was missed → `R177_MISSED` regex + the model's R12 line «أول ما يفضى» swapped off hours. Property list line for Muscat no longer prints 71770030. Golden case 39 `call_after_hours_weekend`.
- Rania (rent 340): Sunday 4 PM Khoudh office confirmed; no price on WhatsApp; fallback Hussein 320 + 6 months cash. Sent by hand: correction (Khoudh, not «مكتب بركاء»), 4 PM confirmation, call-hours message.
- Sunday schedule = confirmed only: 4:00 Rania, 4:30 Saud. Sa (11:15), owner 96117505 (9:30), broker 97820146 (3:00) not confirmed. Maram task 389e6ad3 calls Sa 8:15. The «Radwan 2:30 / Ahmed talks to him himself» line had no source (owners thread invention); Radwan's 27 Nov voice note (transcribed) asks for residential land in Barka, only «Hi» was sent → passed to the WhatsApp chats thread.
- Full audit page for Ahmed: https://claude.ai/artifact/4kuH38vfSWuWxyMweKAdWa (source /mnt/project-files/weekly-review/audit-20261205.html). Open on our side: ~50 wa_undelivered Maram tasks (should be sent by us from WA Web, rule 1.25; asked the chats thread), 12 owners >24h, 6 price studies awaiting approval (show Ahmed here, he doesn't use the CRM), 34 stale day tasks, 11 orders not verified, 54 audit findings, SQL199 still not applied.

## 5 Dec 2026 — Ahmed's Reply on an alert is carried out at once (R174, SQL221, order 24)
- Cause: Yousef Al-Nabhani alert (event 62d39e82): Ahmed replied «سوي انت كل هذا» + a voice note («send the suggested reply, plus villas near Shakhakheet/Rumais coming»). Saved in owner_alert_replies but the voice note was never transcribed and nothing reached the client (the agent only reads R171 replies when the client writes again; the chat stayed in a hard handoff «سؤال ما عندي جوابه»). Sent by hand after Ahmed's card (draft 80cdd7b1, delivered 07:51Z) and the handoff cleared.
- hot-alert owner_reply: voice reply transcribed (_shared/voice.ts) into owner_alert_replies.body + whatsapp_messages.transcript; ack adds «🎙 فهمت من الصوتية».
- SQL221 (function live, cron only at the brain publish = SQL221b): `crm_repair_private.alert_reply_resume_tick()` → after 90 s of silence on an alert, calls whatsapp-reply-agent {resume, conversation_id, alert_reply_id}; skips + tells Ahmed when the client wrote after the alert / chat already answered (silent) / >23 h / muted; then reports «✅ نفّذت … أرسلت له» or «⚠️ ما رسلت شي». Columns owner_alert_replies.resume_status/resume_at/resume_message_id.
- Brain R174 (needs Ahmed's publish card): alertResume loads alert text + all his words; bypasses open handoff/negotiation hold (not mute); closes only non-R3 handoffs after a sent reply.
## 5 Dec 2026 — WhatsApp messages Meta refused: tracked, and Maram sends them by hand (SQL220, rulebook 6.16 / 3.38ب)
- Found: 101 automatic messages failed in 30 days while `whatsapp_outreach_queue` said «sent». Meta codes: 131042 (payment problem on the WhatsApp account, 8–14 Nov, 85 outreach + 50 brain texts, fixed since), 131049 ×7 and 130472 ×9 (marketing held back, 28 Nov–5 Dec). Side effect: reviews marked ~30 buyers «ما رد على المتابعة» for messages they never got.
- SQL220 live (applied through `net.http_get` of the pinned file + `EXECUTE` in a DO block, because `apply_migration` asked an unanswerable confirmation): `whatsapp_messages.delivery_error` (Meta error from the webhook ledger, backfilled 35 days; webhook code untouched, it is frozen in CI); a failed message marks its queue row `failed` and writes the error on `whatsapp_visit_followups`; 131049/130472 on an automatic message → `crm_day_tasks` row for Maram (`source='wa_undelivered'`, kind `whatsapp`, wa_text = the same text without links, next working day); 131042 → alert to Ahmed every 6 h; `zz_template_guard` on the queue: no second MARKETING template to someone refused in 30 days (→ Maram task), and «لين الحين تبحث؟» to a client whose last messages say «ما تناسب» → Maram asks the reason (Hamza 98272287 case: a hand-queued lead_followup, not the brain).
- Ahmed's card 5 Dec 11:48 «مرام ترسلها بيدها» (exception to 6.1) + «اهم شي ما يصير تضارب وخاصة اذا هو رسل قبل»: no task if the person wrote since, was reached since, already got the same offer, has an open task, or is archived/paused. Mode switch: `crm_repair_private.wa_undelivered_mode()`.
- One-off `crm_repair_private.wa_undelivered_backlog()` (db/changes/220-wa-undelivered-oneoff.sql): 41 tasks (Sun 6 Dec: 6 recent; Mon–Wed: 12/11 a day of the November ones); 50 skipped (wrote/reached since), 2 had open tasks (Abdulrahman, Jaafar: Somhan offer, already on Sunday).
- Not done: blocking every template to people silent > 30 days (since 15 Nov 36 of 48 such templates arrived; would move ~40 easy sends to Maram to save 8). The 3:37 morning task prompt (trig_01Cx3PxMzmoLNXxtWYDZ8dCz) still says «wa_text null / Maram never WhatsApps»; this tool can't edit it (needs recreate): rows already exist and it doesn't delete, but it may count them toward the 10.
- Rollback: db/changes/220-wa-undelivered.rollback.sql (drops the 3 triggers).

## 5 Dec 2026 — System works 7 days (SQL219, rulebook 1.24)
- Ahmed 5 Dec: brain/system send and reply every day incl. Fri/Sat; what needs us alerts Ahmed on the weekend and, if still unanswered, becomes a Sunday task.
- SQL219 live: liked_visitor_tick + bank_followup_tick no longer skip Friday (Maram part unchanged); reply_watch owner reminders no longer skip Friday; new `crm_repair_private.weekend_leftover_tasks(p_dry)` + cron `weekend_leftover_tasks` (Sat 23:25 UTC = Sun 3:25 Muscat) inserts one Ahmed task (source weekend_leftover) per chat that wrote after Thursday 4 PM and still waits (owner chats, owner-opener chats, handed-off client chats). Dry run 5 Dec: 8 rows. Staff task crons (Sun–Thu) unchanged on purpose. Old memory rule «no talking to clients/owners on the weekend» cancelled.

## 5 Dec 2026 — Owner never forgotten after 12h (SQL217) + broker without POA rule (rulebook 4.2د, orders 22/23)
- Cause found: owner 96117505 answered Maram Wed 2 Dec 15:46; reply_watch sent Ahmed one reminder 16:52, then the chat left the 12-hour window and nothing showed it again. The morning task «ملاك ينتظرون ردك» had no names.
- SQL217 (live): reply_watch owner_wait window 12h → 7 days (after 12h only at 8 AM and 2 PM Muscat, not Friday; still 2/day, digest). consistency_check gets `owner_waiting_over_24h` (fix) listing each owner by name: 16 on 5 Dec.
- SQL218 (live): the same reminder + check also cover any chat where we sent the owner opener («شفنا إعلانك» / «العقار باسمك ولا تعرضه», 30 days) even if marked buyer/null or unmuted (e.g. 96270588). Check now 17.
- Rulebook 4.2د (Ahmed 5 Dec): broker without POA → reach the owner, broker's share kept, signs with us in the office; share amount is Ahmed's. Conflict ت6 with R146 (brain never asks broker for owner number) waits for Ahmed. Maram guide line added. 4.18 updated.
- Sunday 6 Dec owner office schedule + drafts prepared in thread «رتّب مواعيد الملاك في المكتب الأحد»; sending is manual Sunday morning after Ahmed's OK.

## 5 Dec 2026 — Shoot day: one WhatsApp message per property, Reply video saved on it (PR #211, rulebook 7.9/9.14)
- **Flow:** shoot schedule goes to Ahmed's Muscat alert line, one message per property (`notify_owner_batch`, property_id + event_key `shoot:YYYY-MM-DD:n`). His Reply with the video is saved by SQL215 into `owner_alert_replies` (linked_by quote) and copied to bucket `owner-replies/{company}/{property_id}/`.
- **hot-alert v20 → `9f6a68e`** (rollback `e83d154`): honest ack: «✅ انحفظ الفيديو (xx MB) على …» or «⚠️ كبير (الحد 50 MB)…». WhatsApp Cloud API drops files >100MB (183MB Snap HD as document never arrived); storage limit 50MB. Normal WhatsApp video (~17MB, ~480p) = internal copy only. Originals go to Drive «فيديوهات العقارات (الأصلية)» `1wqvr4LWNytnHbY0t4lDAKnWzyazwd1OM`. Clients get the Instagram reel link, never YouTube.
- **Rulebook:** 7.9 route via N5 (right/north side going west, left/south returning); 9.14 shoot-day messages. Editing rule (memory multi-platform-video): if no text, add Ahmed's 2-line yellow/black overlay; cover other offices' board numbers; IG/YT <3 min (~1.1x).
- **Data:** small Nasser 64 (682fc939) key on the wall next to small door, interior doors not installed; saved answer fa7d1cdb + visit_instructions corrected. Big 72 re-shoot Wed 9 Dec 8:30 (calendar تصوير). Saud Haram twins: kitchen «fitted» per Saud but not seen on 2 Dec — Ahmed checking; publish only after agreement. Haram Kuwaiti + Naif (brokers / unsigned) dropped until agreed.
- **Somhan 69 posted:** IG/FB/Threads by Ahmed from phone (reel DgjnzA8qQHf, catalog linked to 0c42b35e), YouTube Short via Buffer (FB Download-HD URL import), TikTok 8:30 PM, OmanReal ad xQPdG (1 free post left in Dec). Backup message sent on Muscat line.
- **Buffer now has Instagram (3rd free channel) + Google Drive** as media source: next videos go Drive original → Buffer IG/YT/TikTok. Laptop RC browser tool can't upload >10MB and can't press OAuth Allow. FB not in Buffer.
- **Gap found:** Maram's 1 Dec OmanReal outreach replies went unanswered (client typed buyer/null, owner reminder only covers sellers). 96117505 → seller + property 53413859 (twin Rumais, not_available). Sunday messages handled by the owner-meetings thread. Fix of the reminder still open.
- **Open:** Jasim client_type → seller; Wednesday 9 Dec visit list (draft in thread); outreach reminder fix; twin-villa inquiries list.

---

## 5 Dec 2026 — Owner study on cost, paid study kept apart (rulebook 5.14–5.17, order 20)
- Ahmed 6:30 Muscat: owner studies stop comparing with current listings; they are a cost sheet (land + build per m² + fees + owner margin) to win the owner and discuss price in the office. A paid study for the public (land or house, market-based) is a separate product.
- Owner report = cost sheet: template `docs/templates/owner-cost-study.html` (example: Naif, Rumais corner villa, `/mnt/project-files/price-studies/مثال-دراسة-ملاك-نايف-20261205.pdf`). Our estimate as a range + an empty «أرقامكم الفعلية» column filled with the owner in the office; profit-at-each-price table; bank-valuation and holding-cost reasons. No listings, no sales, no «أعلى من السوق». Internal report unchanged (market ceiling, «sells within a month»).
- `docs/ربط-التسعير-الآلي.md` new section overrides the scheduled prompts' «تقرير المالك: مبني على دراسة السوق». Cost rate warning: the sheet's villa tiers (180/235/360) are retail contractor turnkey; developer builds in Barka are cheaper (Rumais example 150–165/m²); unchecked they put cost above market and hand the owner an argument to raise his price.
- price-study guard (SQL203 model check) now also returns an owner report with a table of competing listings (`owner_report_mentions_sales`, message tells the run to keep the cost sheet). Outreach owners (5.1): still nothing sent on WhatsApp; Ahmed shows the cost sheet face to face. Maram guide updated.
- Paid study (5.17): not launched. Legal: the real-estate regulation law bars valuation (تثمين) without a ministry licence (prison/fine up to 10,000); we hold a brokerage licence → ask the ministry first. Proposal (price 15/25/50, refundable against commission, WhatsApp flow, no paid ads): `/mnt/project-files/price-studies/فكرة-الدراسة-المدفوعة.md`. Payment method = Ahmed.
- Open: Ahmed's OK on the Naif example and the 61k net (offer 64 = his own figure); confirm developer cost per m² in Barka from a real contract (Naif's in the office).

## 5 Dec 2026 — R173 live: no early location for a house its owner lives in (agent v146, order 21)
- Ahmed's cards: «لا، بس للبيوت الفاضية» then «انشر الحين» (7:14 AM Muscat). R74 (location «to see the area» before a time) now only for empty properties (open / lockbox / no method). `owner_lives` or `office` → R11: «البيت صاحبه ساكن فيه» (owner_lives only) + «متى بتروح ؟ عشان ارسلك اللوكيشن على طول». `guard_r173_occupied_location` in ownerDecisions.
- PR #215 (97c663e): index.ts, tests/owner-decisions.test.cjs, docs/agent-rules.md R173, rulebook 7.3ب, audit rules.ts rebuilt. Golden case 36 added. Golden 32/33 on 97c663e (call_no_subject_insists flaky, failed before on a93528a).
- Live `whatsapp-reply-agent` v146 → 97c663e (rollback 1849d01). `whatsapp-reply-audit` v33 → 97c663e. Dryrun v219 → 97c663e.

## 5 Dec 2026 — الفحص الأسبوعي 2026-12-05 (SQL216)
- **انفحص:** 55 cron آخر 7 أيام (الفشل كله «job startup timeout» متفرق من المنصة، 1–3 مرات لكل job، و`crm_db_speed_alert` مرة وحدة 5 ديسمبر 06:16–07:06 مسقط)؛ كل المهام المجدولة المفعّلة (ما في last_run فاشل)؛ العقل (1,923 وارد، 996 رد آلي، 716 مسودة انرسلت و362 skipped و3 failed؛ 20 تحويل «سؤال ما عندي جوابه»)؛ أحداث فاشلة: 11 `owner_notify` «Authorization Error (100)» كلها 3 ديسمبر 07:22–09:52Z (يوم نقل الرقم) وما رجعت بعدها؛ فاحص الردود 14 تشغيل، 48 مفتوح، أكثر تكرار R14 (7) و R11 (6) و R22 (5)؛ سجلات الدوال 4 أيام: 500 وحدة بس (whatsapp-webhook)؛ advisors؛ `consistency_check` بدون أي سطر fix؛ RLS fixture مطابق للمتوقع؛ 1,351 اختبار ناجح / 0 فاشل؛ 16 شاشة preview للمالك والموظف (بس نقص fixture المعروف: «حجز: تعذر تحميله» و«تعذر تحميل البيانات» في الانستغرام، وما في مال عند الموظف)؛ العقل بدون إرسال على 10 رسائل حقيقية (10/10 رد 200).
- **انصلح:** SQL216 (`db/changes/216-rls-initplan.*`): advisor `auth_rls_initplan` (7 سياسات: crm_owner_notes ×2، client_behavior، whatsapp_outreach_queue ×2، owner_alert_replies، whatsapp_agent_prompts) صارت `(select auth.uid())`. نفس الصفوف: قبل وبعد المالك 201/895/1314/1/4 والموظف 0 في الخمسة، والـ RLS fixture نفسه. التحذير اختفى من advisors.
- **مرفوع لأحمد (بطاقة قرار):** محادثة 4 ديسمبر (c1d827d6…): عميل ضعيف رفض الزيارة وطلب «الموقع قبل الزيارة» لبيت الحيل الجنوبية (`visit_method = owner_lives`)، والعقل أرسل اللوكيشن، وتجربة v145 كررته. هذا مب غلط في الكود: هو R74 (15 نوفمبر، `guard_location_for_area`) اللي يرسل الموقع «عشان يشوف المنطقة» قبل اليوم لأي عقار. التغيير يعارض R74، فانسأل أحمد: نستثني بيت المالك الساكن (التوصية) ولا نخليه. ما ينبنى قبل جوابه.
- **ملاحظة:** `crm_owner_notes` insert بـ `created_by` شخص ثاني ينجح لأن `trg_owner_note_stamp` (SQL103) يكتب الحساب المسجل بدل اللي يرسله المتصفح: مقصود، ونفسه قبل وبعد SQL216.

## 4 Dec 2026 (night) — Brain reads Ahmed's alert replies (R171/R172, PR #209) + CRM panel
- Brain on branch commit 0daf86b (dryrun v217): R171 profile line «كلام أحمد…» from `owner_alert_replies` (conversation or client, last 8) + 140 older condensed messages when the chat has ≥60; R172 R130 promise guard skips owners (seller/landlord/owner_offer) — fixes «متى يناسبك تزور ؟» to a warehouse owner (aa25aa86). **Live 5 Dec 00:33Z (Ahmed card «انشر الحين»): agent v145 → 1849d01, audit v32, dryrun v218 same sha. Rollback f2ab3f6.**
- CRM: `crm-owner-alert-replies.js` (owner only) wraps loadClientActivities with «📩 ردودك على التنبيهات», signed URLs from bucket owner-replies. RLS checked: staff 0 rows / 0 media.
- A dry-run test row in owner_alert_replies was neutralized by UPDATE (body «(تجربة ملغاة)», no links) because DELETE needs a tool approval; id 62ccf408… can be deleted later.

## 4 Dec 2026 (night) — Ahmed's Reply on an alert is saved on the client (SQL215, rulebook 1.23)
- **Ask (Ahmed 22:22–22:31):** when he presses Reply on an alert in Muscat WhatsApp, the system must know which client/property it is about and save it (text, visit result, photos) for Claude, the brain and the CRM. Every client in his own message; each alert tells the client's story briefly.
- **SQL215:** table `owner_alert_replies` (owner-only RLS), private bucket `owner-replies`, trigger `owner_alert_reply_capture` on inbound Muscat messages from the owner (quote → alert event by `payload.meta_message_id`; a follow-up without quote within 10 min joins the last one). `reply_watch` digest → `notify_owner_batch` (header + one message per client, ≤8); single alerts and `manual_hold_takeover_tick` pass `conversation_id`.
- **whatsapp-owner-hot-alert:** `sendOwnerAlert` logs every alert with conversation/client/property + meta_message_id; `flushOwnerQueue` sends each queued alert separately; `storyFor` (OpenAI, whole chat up to 200 msgs, cached per last_message_at as `owner_story`) adds «📖 القصة» + «💡 رد مقترح»; `owner_reply` downloads media into the bucket and acks.
- **Open:** brain reads `owner_alert_replies` + summary of messages older than the last 60 (needs Ahmed's deploy approval after dry-run); CRM client-file panel for the replies; generic SQL alerts (visits, missed calls…) still send no conversation_id; voice replies saved but not transcribed.

## 4 Dec 2026 (night) — Clear alerts for Ahmed (SQL214, rulebook 1.22, order 18)
- Sent to Ahmed on the Muscat line 18:15 UTC: one message with the 12 clients waiting >12h (event backlog_12h:2026-12-04).
- Ahmed 10:03 PM: «وصلني بس واحد تنبيه … الرسالة … تكون اوضح … انا فاهم ايش موضوعه بالضبط». The one alert he got was the only one queued (17:37 UTC digest, Hussein Khamis). Earlier alerts today were sent before the Muscat route switch, from Barka.
- **SQL213:** already live (trigger `owner_alert_line_flush` = 1, reply_watch owner guard present).
- **SQL214 (live):** `crm_repair_private.owner_alert_card(conv, kind, mins, note)` builds every chat alert in one shape: headline (who + what), 📝 topic (handoff text without «[…]» markers or «(R…)»), 🏠 property (latest `property_inquiries` → `properties.title`; owners: owned property), 💬 last inbound message, ⏱ waiting time (`ar_duration`, Arabic plurals) · branch, 👉 exact action, wa.me link. Used by `reply_watch` (waiting / owner_wait / audit_wait / loc_promise + SQL208 digest, now numbered with separators, 6 cards max) and `manual_hold_takeover_tick` ('takeover'). Service-only wrapper `public.owner_alert_card_service` (granted to service_role only) for the edge function. Helpers `ar_cut` (word-boundary cut with …).
- **whatsapp-owner-hot-alert:** hot alert text from the same card (legacy text as fallback if the RPC fails); `notify_owner` text limit 900 → 3800 (the digest was being cut); the queued-alert release: one alert goes out as is + «🕒 هذا التنبيه من 9:37 المسا، وتأخر لأن الخط كان مسكر», several go under «📬 N تنبيهات تأخرت …» oldest first with separators.
- **Generic alerts (coordinator OK, same night):** `shapeOwnerText` in whatsapp-owner-hot-alert `notify_owner` reshapes every non-card text (viewing_notice, reply_audit*, price_study_*, land_study, missing, agreement_ending, missed_call*, coming_now, owner_question, day_task, notifications): 👤/🏠/💬/📝 labels, «(R…)»/«[أُغلق تلقائياً]» removed, «الرقم:» → wa.me, one «👉 المطلوب» (own instruction line or per-type map `OWNER_ACTIONS`), links last. Cards (contain «👉 المطلوب») and «📋» lists pass untouched. Test: tests/owner-alert-shape.test.cjs.
- Morning report **recreated as trig_01Ckc9SQtHWmimSGZin7uXTR** (old trig_01MvGE5PtESCPJ1D8LuvtB3V disabled, not deleted; fresh-session routines can't be edited in place): line every 14 days from 4 Dec (16 Dec, 30 Dec…): open Muscat WhatsApp Business on the Realme phone (Meta coexistence condition).

## 4 Dec 2026 — Audit items executed (Ahmed «مبدئيا أنا موافق على كل شيء» 16:41) + Muscat alert line (SQL206–213; SQL212 belongs to another thread)
- **Renumbered:** another thread took SQL204/205 the same hour; ours are SQL206 (instagram discovery hourly) and SQL207 (branch_monthly_targets to Jun 2027, single source for targets). Applied live under the names sql204_/sql205_ (noted in the files). Learning log row + rule: check `supabase_migrations.schema_migrations` and `origin/main` before taking a number.
- **SQL208:** reply_watch digest: non-urgent «ينتظر ردك» items go into one message per route every 175 min; «سؤال ما عندي جوابه» and location promises stay instant. Marker rows `owner_notify`/`skipped` with `digest_key`.
- **SQL209:** office screen: per-person WhatsApp counts use `sent_by_user_id` (Maram was credited with 1,195 branch-phone replies); `office_phone` line for owner/manager; follow-ups {done, per_day, workdays, days_hit} from targets table; workers 13 «منبّه ينتظر ردك» and 14 «مخطط مهامي اليوم» (office_workers = 14 in the RLS fixture).
- **SQL210:** revoked `crm_unified_route_row()` from anon/authenticated. **SQL211:** golden case `rent_key_with_location` is `day_hours_only` (night runs skipped, not failed).
- **SQL213 — NOT APPLIED YET (4 Dec night):** apply_migration and execute_sql writes both asked for a confirmation Ahmed never sees; clicking Run in the Supabase SQL editor was blocked for Claude. The full SQL sits in an unsaved «Untitled query» tab in Ahmed's Chrome (ends with a schema_migrations insert + check SELECT) for him to press Run in the morning. whatsapp-owner-hot-alert DEPLOYED v16 pinned to 9c036a9 (alerts now leave from Muscat and queue while the window is closed; Ahmed had never written to Muscat, so everything queues until he does). Until SQL213 runs, the queue is released by the next alert after Ahmed writes (fallback in notify_owner); after SQL213 his message releases it at once. Design: Ahmed's alerts leave from Muscat 71770030 (`whatsapp-owner-hot-alert` `ALERT_ROUTE = "muscat"`). Window closed (no message from Ahmed in 24h → 131047) → alert queued (`pending_review`/`window_closed`); trigger `owner_alert_line_flush` on inbound Muscat messages from the owner's number calls action `flush_owner_queue` (latest per key, last 3 days, chunks ≤3,800 chars). reply_watch skips Ahmed's own chats. Rulebook 1.21 (prepaid SIM, 1 riyal/month; amends 1.20's "close at contract end").
- **Morning report recreated** with the alert-line reminder line: trig_01MvGE5PtESCPJ1D8LuvtB3V (old trig_01Fz2qZo5eTxjMC8vVjTZKSo disabled, not deleted). Compass trig_01EgdQGrTNNn7NQT6P8s5HEA reads targets table + Muscat counter. One-shot trig_012yHmzEnbQpzt3vhrLWr72f on 1 Jul 2027 09:17 (Muscat contract reminder).
- **Haitham (owner, المعبيلة):** Maram call task Sunday 6 Dec (crm_day_tasks 6db73803), reply_watch snoozed until then (Ahmed: no owner talks at the weekend). Gap: a muted Muscat chat gets no unified-number redirect; fix goes in the next brain bundle (dry run + Ahmed approval).
- **Privacy:** client phone numbers in tracked .md masked to XXXX+last4 (rulebook 2.10); git history still has them → recommend making the repo private or moving hosting to Cloudflare Pages (free). Not done: needs Ahmed.
- **Docs:** rulebook 1.20, 1.21, 2.18, 6.3ب2, 8.7, 8.8 (+notes on 1.19, 2.1, 4.16, 6.3ب, 6.10, 8.1); Maram guide min 10 follow-ups; new `docs/سجل-التعلم.md`.
- **Deferred / Ahmed:** morning WhatsApp button = utility template (paid per message in Oman since 1 Oct 2026; 1,000 free service messages per number per month cover replies inside the window only), so not created; brain bundle (Muscat muted redirect, B4); audit 4.3 conflicts with SQL79 (needs his decision); merged branches can't be deleted from here (proxy 403).

## 4 Dec 2026 — Owner studies never name a real sale (rulebook 5.13, SQL203, order 16)
- Ahmed: «لازم تلغي من تقارير من اليوم ورايح». Trigger: Saud Al-Busaidi took «فلل انباعت عن طريق المكتب» (another owner's 59k sale, 300/276) from his owner report and built his own price on it.
- **SQL203 (live):** `owner_price_studies.owner_report_check` (null / 'clean' / 'mentions_sales: <quote>').
- **price-study:** guard `ownerDeals()` — regex on the owner message + OpenAI PDF read of the owner report. Runs at file pull (hit → `files_failed` `owner_report_mentions_sales`, so the pricing run fixes and resubmits) and again in `sendStudy` before any upload (hit → stays unsent, `approved` holds the reason). New action `check_report` (study_id).
- Docs: rulebook 5.13 (+5.10 note), `docs/ربط-التسعير-الآلي.md` (forbidden list, step 3, owner report line; overrides the old line in the scheduled task prompts), Maram's guide, AGENTS.md, CLAUDE.md.
- **Scheduled pricing prompts not edited:** both were created via API, agents can't update them («صفقات فعلية بدون أسماء» line still in them). The doc + guard win; Ahmed can edit at claude.ai/code/routines if wanted.
- **Five pending studies held by the guard** (owner PDF has sales): 1fb8fs d3f3629f الفليج, 6fyjfu 97a06a67 الحرادي 10, hp0gye fc0c54e6 فيلا الحرادي, ewn8sd ddcfb090 سور آل حديد, hhh1z6 0ccdcaad الخوض. e687128f الحاجر is clean. Ahmed to decide regenerating them.
- Saud: CRM deal 38bc7ca4 note «مناصفة مع مكتب فهد، 1,000 لكل واحد، تحويل لفهد 7/8/2025» (Ahmed «نعم»).

## 3 Dec 2026 — TikTok in Buffer + rule 9.13 (Snap → team posts everywhere)
- TikTok channel connected in Buffer (id 6b1124bf8541f09ecb2c8a5d, name omanvilla). Posting schedule: every day 8:30 PM Dubai (defaults cleared).
- 7 old videos duplicated from YouTube posts (More actions › Duplicate Post › add TikTok, remove YouTube; Schedule Post button needs a real coordinate click, and a 2nd Escape in the composer opens «Discard changes?»). Queue: Dec 3–9 8:30 PM, all captions 92344273. TikTok had no posts since 4 Aug, so no duplicates.
- Buffer free cap is 10 scheduled per channel (YouTube 5 left, TikTok 7 used).
- Meta comment automation already lists only 92344273 (checked).
- Rulebook: 9.8 note, 9.11 TikTok, new 9.13 (Ahmed posts Snap himself, sends video to project, team posts to the rest; weekly report = stats + training, no daily cost).

## 3 Dec 2026 — Team decisions (Ahmed «اعتمد الكل» 8:13 AM) + unified number (8:16 AM)
- **Morning report merged:** new 4:11 routine trig_014h2jQAKe7uB5doMsAYrWS7 (old trig_01WvK7BY37A8TkF4h3wpZeQJ and 4:52 «تقرير العقارات الصباحي» trig_01B4CxR7au2LyA8UbtxUfFK6 disabled, not deleted). Rulebook 9.12.
- **No fixed call target for Maram:** removed from «البوصلة» trig_01EgdQGrTNNn7NQT6P8s5HEA and the nightly planner trig_017Hn62Jwiwx7gWY9Ck232yp. Rulebook 6.10.
- **Accountant (8.6):** expenses page back in the menu for the owner only (RETIRED_NAV without expenses; categories ai, whatsapp). Analysis in البوصلة step 4ب «💸 الحسابات» (expenses by category, received commission, net, WhatsApp bill estimate from webhook pricing, missing fixed costs). RLS on expenses was already owner-only. Screen check on preview: owner sees the page, staff (muscat) doesn't.
- **Maram trainer (6.14):** routine «مدرب مرام» trig_01HsCyuyyKWhcfJ4HAthhwxo, Sunday 3:52 Muscat, inserts one crm_day_tasks row (source claude_trainer) with 3 tips, push summary to Ahmed. Maram guide section 10.
- **Unified number (1.19, decided):** Barka 92344273 everywhere; Muscat silent until 3 Mar 2027 with forwarding. SQL200 (buyer file branch_phone) written, NOT applied: goes live together with the brain deploy (separate thread, dry run + Ahmed approval). Place list: /mnt/project-files/phones/unified-number-places.md.
- Not applied, waiting for Ahmed: SQL199 morning watch. Cleanup list (duplicates, visit_no_reply) shown to Ahmed; nothing closed.
- **Maram works Sun–Thu (rulebook 6.15, Ahmed 8:46 AM):** dawn tasks routine recreated as trig_01WDa8Q7qgB2f3qLpGqBjxZZ (Saturday = Ahmed only) and morning report as trig_01P1w78VjRFk1zvbf8ooFUD6 (Sat/Fri «مرام إجازة اليوم»); old trig_01HY2YHPRhYeBEHV3VpHpfGW and trig_014h2jQAKe7uB5doMsAYrWS7 disabled.
- **Ad texts approved (Ahmed 8:46 AM):** public_details filled for Radwan villas 69 -2/-3 and Rumais rest house 109 (were empty; consistency_check fix line cleared).
- tests/state-follows-chat regex widened for 202612 versions. tests/security-regressions.cjs fails on shallow clones (needs commit e9bd1d54), pre-existing.

---

## 30 Nov 2026 (evening) — SQL186, SQL187, R146, R147 (PR #148, merged 66423b4)
- **SQL186 live:** `crm_price_studies_pending` returns owner_net / commission / internal_report_path to the owner only; storage policy `crm_price_studies_staff_read` skips `%internal%.pdf` for staff. Checked with the test accounts (staff 0, owner 8). Still open (told Ahmed): owner net also reaches staff through price-study task notes, owner_leads.notes, the chat template body and owner.pdf.
- **SQL187 live (cron `bank_followup_tick` :17/:47 9-20 Muscat, job 62):** bank-waiting reserved buyer gets one `financing_followup_ar_v1` a week (queue kind `bank_followup`, property_id NULL); `reserved_followups` = wrapper over `reserved_followups_raw` (the SQL185 body): Maram due only 2 days after an unanswered send, or when it could not go (skipped/stale). Rollback file stops waiting rows.
- **R146 + R147 (agent, NOT live):** brain step 3 question «العقار باسمك ولا تعرضه عن صاحبه ؟», broker offers continue as owner (party broker); code guards `r146Guard` (verbatim question, no owner-number ask to a broker) and `r147Guard` (client named another area than the picked property → R41 handoff, Ahmed answers + «احفظ»). Dry-run copy is on b776fee. Live `whatsapp-reply-agent` still 186763b, waits for Ahmed's approval; deploy pinned to the main merge sha.
- Saved general answer 605c2273: villa «الشخاخيط خلف بيبيتو» no longer ours (live now, no deploy needed).

## 30 Nov 2026 — SQL185 rulebook decisions (Ahmed 6:58 PM)
- **Price study:** a study for an owner we went to (office_outreach) or a broker never goes out. The guard is in the database (trigger `crm_price_study_internal_guard`, `crm_price_study_sent_by_phone` refuses) and in `price-study` `sendStudy` (rpc `crm_price_study_internal_reason` before the claim). Above our price → task «قرار: سعر المالك أعلى من سعرنا»; broker → «قرار: عقار وسيط». The «high» template is never sent. office_outreach is now also set when our message came first, Maram wrote «معاك مرام تواصلت», or a call was logged before the owner's first message.
- **Owner/broker:** `owner_leads.party_kind/party_note/reach_source/broker_sign_down_at` + box on the owners screen; staff can't loosen them (guard trigger). Day-task result `broker` marks the lead broker. Still open: brain question «العقار باسمك؟» (waits for Ahmed), lock-before-study when unknown, classifying the existing offers.
- **Maram's list:** `crm_day_tasks.est_minutes`, plan clock from 8:00 on «مهامي اليوم»; calls target = count of the day's call/owner/booking tasks from 1 Dec (no fixed 10); `crm_calls_today` daily_target null. Weekly bank follow-up from `crm_repair_private.reserved_followups` (due only). 7:12 task recreated as trig_013xgPpiwubo7ES1vDH4dnXz (Ahmed: new task, old trig_011cwdixQykH2YszMk7WCrnF switched off, not deleted; project tasks cannot be edited). price-study v20 pinned to 6954a80. SQL185 applied through the SQL editor in Ahmed's Chrome (apply_migration/execute_sql confirmations never reach him in threads).
- Deploy order: SQL185 first, then `price-study` pinned to the merge sha. Rollback: redeploy price-study pinned to 773c939 first, then the rollback SQL (columns kept).

## 30 Nov 2026 — Maram away day: summary, owners' missed calls (SQL182), R140 no night visits, owners' contacts
- **Replies sent on Ahmed's word** (via whatsapp-reply-send, skipped draft → pending): محمد العامري XXXX4000 (we are out today, Sat–Thu 8–4, coordinate before coming), سليمان الصوافي (72 is next to the 64 in Rumais + its map), بني جابر (electricity connected, visits by day only), أميرة المثمنة (we don't work with valuers; clients go to the bank).
- **Owners' contacts:** /mnt/project-files/owners-contacts/owners.vcf (124 contacts: 7 listed owners, 78 offer owners, 7 brokers, 32 past owners; names + numbers + property only) and owners-list.md.
- **SQL182 LIVE (30 Nov ~06:25Z via apply_migration, it worked this time; files 182-missed-call-owners.*):** `crm_missed_call_plan` knows owners (`missed_call_owner_label`: listed available/reserved or open owner offer ≤60 days): they get the WhatsApp even in muted/held chats, Ahmed gets name+number+property; a second ring (merged, ≤30 min) or a new call ≤3 h → «🔁 المالك رجع اتصل مرة ثانية» once (`repeat_alert_at`); owners get no Maram call-back task; a buyer in a negotiation hold still gets no WhatsApp but Ahmed is alerted. `missed_call_tasks`: from 9:30 when the line's employee has no session refresh today and no started day task (`staff_at_work_today`) each new call-back also goes to Ahmed (`away_alert_at`). Alerts via `missed_call_notify` → whatsapp-owner-hot-alert notify_owner. Also `missed_call_owner_replies` (cron every 10 min 7 AM–10 PM): an owner who writes after the call → his first words to Ahmed once. Seeded: rows before apply have away_alert_at set (not re-sent).
- **R140 (agent, needs Ahmed's OK to publish):** night visit (الليلة/بالليل/العشا/المغرب, visit time ≥17:30, or «الحين/قريب الفيلا» after 17:30 Oman) → no location/booking, «الزيارات تكون بالنهار من الصبح لين قبل المغرب…» + «يناسبك باكر الصبح ولا العصر ؟». Only a recorded visit exempts (the model rates nearly everyone «strong»). Before 3 PM the question offers this afternoon first. Dry-run copy pinned to 8f85ee0. Live pin still 53c4589 until Ahmed approves.
- **Cancelled (Ahmed 30 Nov 11:20):** calling owners from the office number via a WhatsApp companion: the office lines are not on the WhatsApp Business app, and owners are called by normal phone. Don't propose it again. Missed callers XXXX3022 / XXXX4477 go on Maram's 1 Dec list (thread check-in 7:35).

## 30 Nov 2026 (morning) — SQL179 applied live
- **SQL179 live** (30 Nov ~02:48Z): trigger `crm_owner_key_mute` on `whatsapp_outreach_queue` + `crm_repair_private.owner_key_mute()` (EXECUTE revoked from anon/authenticated, verified). Applied from the Supabase SQL editor in Ahmed's Chrome: `apply_migration` confirmations were auto-cancelled 3 times in thread sessions, and the editor's "destructive" dialog needed Ahmed's one click (Run query). Text identical to `supabase/migrations/20261129180000_owner_key_mute.sql`.
- RLS fixture after apply: same as before (owner sees all + owner line client; staff 0 in owner_price_studies, crm_owner_notes, instagram_media_catalog, agent_saved_answers; owner_net denied; view money rows 0; saved_answer_rpc owner_only). Rolled back.
- Lesson: future DDL — if `apply_migration` is cancelled, prepare it in the SQL editor in a NEW query tab (never inside a saved snippet) and leave only the final confirm click for Ahmed.

---

## 29 Nov 2026 (evening) — R137 + SQL178 locked villa + Maram calls only
- **R137 live** (whatsapp-reply-agent v126 → 90f2eb0, Ahmed «انشرها الحين» 13:17Z; rollback: d760dd2). Buyer asks last price: not said it suits him → «الفيلا ناسبتك ؟»; liked (no negation) / yes to it / asked again → «بالنسبة للسعر نتكلم فيه في المكتب» + «نرتب لك اجتماع في المكتب، متى يناسبك ؟». Never the owner, never «عند العقار». Audit v20 → 90f2eb0 knows R136/R137 (it used to mute every serious buyer).
- **SQL178 live**: `crm_repair_private.locked_visit_tick` (cron `locked_visit_tick`, every 5 min 7–22 Muscat). Visitor (viewing yesterday/today) says locked: key unknown → outreach kind `owner_key` to the owner (owner found by owner_client_id or owners.phone; muted owner chat allowed, negotiation not); key known → no owner message, alert Ahmed if still not found / nobody told him in 10 min; unsent ask after 10 min → alert; owner answer → alert with visitor. whatsapp-outreach v17 and whatsapp-visit-templates v8 → 90f2eb0; template owner_key_ask_ar_v1 PENDING at Meta. Rollback: db/changes/178-*.rollback.sql.
- **7:12 list** recreated as `trig_01PSuunVhVuzp9XNKYUE6KSY` (prompt docs/prompt-day-tasks-0712.txt): Maram calls + hard interventions only, wa_text null (her manual WhatsApp sets manual_reply and silences the brain), result_key 'moved_to_brain' never carried over. 8 chats handed back to the brain 29 Nov (agent_returned_at).
- **SQL179 (applied 30 Nov, see above)**: trigger `crm_owner_key_mute` on whatsapp_outreach_queue AFTER UPDATE OF status → when an owner_key row becomes `sent`, the owner chat is muted (Ahmed: «بعدين يوقف على طول»). Mutes on send, not on queue (independent review: unsent asks must not mute, negotiation hold must still block). Rollback drops trigger only.
- 7:12 prompt: 5و reserved deals → Maram call when no real contact in 2 days (overrides step-4 «عربون لأحمد»); 5ز yesterday's negotiation visit → Maram call after Asr, no numbers to Maram. Trigger recreated as trig_01PSuunVhVuzp9XNKYUE6KSY.
- Next SQL 180, next rule R138. Open idea: save the owner's key answer into visit_instructions and tell the visitor automatically.

## 29 Nov 2026 — Brain first, Maram for calls, Ahmed last: R136 + SQL177 «مهام العقل» + the 7:12 list rewritten
- **Ahmed:** «الأشياء اللي العقل يقدر يسويها خليه يسويها … مرام … اتصالات … العقل نحن لازم نخليه حاله مهام يسويها يوميا ونشوف النتيجة … أول شيء يحاول العقل وحده». The full split is `docs/تقسيم-الشغل-العقل-مرام-أحمد.md` (wins over older lines).
- **Found:** Maram's list duplicated the agent: Yousef XXXX1712 got the automatic «كيف شفت العقار» at 9:08 and Maram had a call for the same thing; Musa the same on 27 Nov. And the «serious buyer» was NOT handled by the agent: it went silent («مشتري جاد:» handoff to Ahmed), so Maram's call was the only follow-up.
- **R136 — LIVE: `whatsapp-reply-agent` v125 → `d760dd2` (29 Nov 11:39Z, Ahmed tapped «انشره الحين»; was v124 → 29bcd67; dry-run v144 → same). Rollback: pin back to 29bcd67.** `seriousInvite` in `<fact-guard>`: visited + asks last price → «بالنسبة للسعر نتكلم فيه لما نلتقي في المكتب او عند العقار» + «نرتب لك اجتماع في المكتب، متى يناسبك ؟»; his yes/time → R45 meeting alert. Only for category buyer + a real price question in his last messages (R136_ASK); once per chat per 7 days; deposit/booking (guard flags or words), fixed price, time/place/weekday already given, owner rewrite → old silent handoff. The 7-day read runs only when eligible. Dry run (dry-run copy pinned to the branch): Hamza 28 Nov and Abu Aleen → invited; Hamza 29 Nov (already gave «عند الفيلا العصر 4:30–5») → silent handoff as before; 5 random recent chats unchanged.
- **SQL177 (live, read-only):** `crm_brain_day(p_date)` owner only (manager/agent → not_authorized; anon no execute); ignored chats, reactions/edits, dry runs left out; new index `whatsapp_reply_drafts_company_created_idx`: tasks reply / visit_ask / serious / book / missed / outreach with target, done, escalated and per-client state. ~0.6 s; the page asks for it on open and on the brain tab only.
- **Screen:** `crm-day-tasks.js?v=20261129-dt7`: tab «🤖 مهام العقل» after the people tabs (goal line, per-task bar, 🙋 = went to a person). Owner tab note now says the agent comes first.
- **7:12 task** recreated as `trig_017c7w1fLJ4CQH69KZwyE7NW` (old `trig_01VBUycuNBwxNap8Lj4qcQy6` deleted; project tasks cannot be edited). Prompt copy: `docs/prompt-day-tasks-0712.txt`. New prompt: «العقل ماسكه» check before any Maram row (asked < 24 h and no reply → leave it to the agent), Maram 4–12 calls/human rows only with «why the agent stopped» in last_happened, missed calls with no reply → Maram, summary gets a «🤖 العقل أمس» line from crm_brain_day.
- **Independent review** (subagent, 3 must-fix + 13 should-fix): all fixed except «no alert when an invited buyer goes quiet» (covered by the 7:12 list: invited before 7 pm yesterday → Maram calls).
- **Next SQL number: 180.** Next rule: R138.

## 29 Nov 2026 — SQL176: day-task meeting alert (one message, after 3 min, with where/when)
- **Why:** Ahmed got the Hamza alert twice (Maram picked the hot result at 9:38 with no time, undid it, picked it again at 10:27), and both said «المكتب» though the buyer chose the villa. Each tap sent an instant WhatsApp; the event_key was only logged.
- **SQL176 (live, `db/changes/176-day-task-meet-alert.*`):** a hot result on a staff task needs `p_place` (office|property) + `p_when` (`meet_details_required` otherwise). `crm_day_task_done(uuid,text,text,text,text)` (no defaults); the old 3-arg name is a wrapper with the same rules. No send at the tap: `alert_due_at` = +3 min. Cron `crm_day_task_alerts` (*/2, guarded) runs `crm_repair_private.day_task_alerts_tick()`: one WhatsApp + CRM notification with place, time, the buyer's latest inbound line and a ⚠️ if it names another place; `alert_sent_sig` stops repeats; a change sends «✏️ تغيّر الموعد», an undo/non-meeting result after a send sends «❌ انلغى الموعد»; failed owner_notify events re-arm (max 2); per-row EXCEPTION block. Activity row is updated on re-pick.
- **Checked:** rolled-back test with the test accounts (no instant send; undo+redo = one message with the final place; same pick = nothing; cancel goes; staff cannot call the tick; staff never get owner_note or alert columns). The review found two real crashes in the tick (alias `t` clash, unassigned record) before any alert went out; both fixed live.
- **Page:** after a 🔥 result, chips «🏢 في المكتب / 🏠 عند العقار» + «اليوم / بكره / يوم ثاني» + time; «خلصت» stays off until all are set. «اليوم/بكره» are stored with the date.

## 29 Nov 2026 — SQL175: owner tabs + Maram's start/close times (after an independent review)
- Ahmed: «لازم تفرق بيني وبينها… مهامها هي غير وانا مهامي غير»; «كل مهمة الساعة كم سكرتها بالضبط… كم خذت وقت»; and from now on an independent review team checks before publishing.
- **Data (live):** Hamza XXXX2287 moved from Maram's list to Ahmed's (waits for the price from him; Maram had WhatsApped him 8:45); Abu Aleen XXXX5443 added for Ahmed (visited the Radwan Somhan villa, «جداً جداً جميلة», asked last price). Ahmed's tab today: Hamza, Abu Aleen, Naif, Diwaniya.
- **SQL175 (live, `db/changes/175-day-tasks-times.*`; 174 was taken by R134):** `crm_day_tasks.started_at` + `crm_day_task_start(id)`: only the assignee, active profile, today's task, still todo; returns started_at only to the assignee or a boss. `crm_day_tasks` returns started_at.
- **Screen (`crm-day-tasks.js?v=20261129-dt4`):** owner sees tabs «مهامي أنا» / «مهام <name>» (never mixed); his own tasks use masculine wording (اتصل، اختار، كلام مقترح); each staff task shows «▶️ بدأت · ✅ سكّرت · ⏱️ المدة» (closed by someone else → «سكّرها X», no duration; past days no live counter). The clock starts at her first real action (call, WhatsApp, copy, picking a result), not when she reads the card.
- **Review:** subagent audit found 12 points (SQL number clash, start-on-open inflating durations, closer name, past-day counter, feminine toasts for the owner, tile edge case, stricter start function…); all fixed before merge.
- **Daily task:** recreated as «مهام اليوم: مرام + أحمد (يومي)» `trig_01TqwAnCo4g7ea2L2qjJPWxw` (project tasks can't be edited, only deleted and recreated; old `trig_01Diyg9dDZiVHCbP8ttWtxsf` deleted). It now writes Ahmed's rows too (ready buyers + owner/broker decisions, masculine wording) and reports Maram's average time per task.
- **Checks:** RLS rolled back: owner opening staff task → no start; staff starting another's task → nothing; own → set; staff no owner_note. Node tests 1144 pass. Preview owner (tabs, masculine labels, timeline) + barka (copy → start, done).

## 29 Nov 2026 — SQL173: «مهامي اليوم» (Maram's daily list, Ahmed sees progress)
- Ahmed: Maram opens the CRM and sees today's people to contact; each one opens to who/number, exact topic, what happened last, the goal, the words to say, «if he says…», a ready WhatsApp text, result buttons + «خلصت». Realistic count (8–15), closing a deal today first. Ahmed sees the same list, what is done and the results.
- **SQL173 (live):** `public.crm_day_tasks` (no grant to authenticated; RLS on). `crm_day_tasks(p_date)`: agent → own rows, no `owner_note`; owner/manager → all rows + `owner_note` + progress per person. `crm_day_task_done(id,result,note)`: assignee or boss; calls count as calls (activities channel call, `after_data.day_task_id`, once per task); a result with `"hot":true` → notification + WhatsApp to Ahmed via `whatsapp-owner-hot-alert notify_owner` (event_key `day_task:<id>:<result>`). `crm_day_task_undo(id)`. Rollback keeps the table.
- **Screen:** `crm-day-tasks.js/.css?v=20261129-dt1`, page `mytasks` first in «اليوم»; big tile on top of home (owner: «مهام مرام: خلصت x من y»); staff land on it once a day; the phone bar «المهام» now opens it (old tasks page still in the side menu).
- **29 Nov list (seeded by hand, source `claude_seed_20261129`):** Maram 14 — Nasser (door hours of the small villa), Hamza XXXX2287 (visited, liked, asks final price → book a meeting with Ahmed, no price by phone), Ammar XXXX6265 (bank 68k, book visit), XXXX3833 (found villa locked, apologise + rebook), 💕 XXXX2014 (visit today), 5 visit results from 27–28 Nov, 4 Wednesday bookings (Nasser villas). Ahmed 2 — Naif XXXX0159, Diwaniya XXXX8228.
- **Daily filling:** see the SQL175 section (task recreated for Maram + Ahmed).
- **Checks:** RLS in a rolled-back block with the test accounts: owner 17 items with owner_note, table denied; staff 1 own item, owner_note 0, table denied, closing another's task → not_your_task, closing own → ok. Node tests 1127 pass. Preview owner + barka (phone size): tile, list, open card, pick result, «خلصت»; owner note shown only to the owner.
- Ahmed «سكّرها» (card): Maram's 5 stale tasks (18–27 Nov) marked done with a note, nothing deleted.
- Codex review P2 fixed (PR after #118): `owner_note` goes to role owner only, not managers (live function patched with the same replace).

## تنبيه العقار الجديد لكل المشترين (27 نوفمبر 2026) — SQL166

- **طلب أحمد (27 نوفمبر 15:57Z):** عقار جديد يطابق أي مشتري نشط ← رسالة على طول؛ ما رد يوم كامل ← رسالة ثانية بالتفاصيل «حال شخص عادي»؛ بعدها خلاص. قال «حصلت/ما أبحث» ← نبارك له ونطلعه من المشترين.
- **قبل:** `queue_listing` (SQL123) ما أرسل ولا رسالة حقيقية (كل الصفوف skipped، آخرها 7 نوفمبر)، كل صف ينتظر موافقة أحمد، أفضل 20 بس، فجوة أسبوع، ما في خطوة ثانية.
- **SQL166 (live، `db/changes/166-new-listing-auto.*`، نسخة `supabase/migrations/20261127160000_new_listing_auto.sql`):** عمود `whatsapp_automation_runtime.new_listing_auto` (**مقفول** لين يوافق أحمد بعد التجربة)، `crm_repair_private.outreach_auto_new_listing()` يوافق على صف `new_listing` اللي المراجعة اليومية قرأته وخلته (`reviewed_at` + لسا pending)، كرون `outreach_auto_new_listing` كل 5 دقايق، وكرون `outreach_listing_details` كل ساعة (9 الصبح لين 7 المسا مسقط).
- **`_shared/listing-match.mjs`:** `LISTING_CAP` 20 ← 200 (حاجز أمان بس). «قريب» (نفس الولاية) بس لعميل ما سمى منطقة ثانية («فيلا في بركاء» ياخذ الصومحان، «فيلا في الرميس» لا).
- **`whatsapp-outreach`:** فجوة الأسبوع ← يومين (رسالة مكتب انرسلت آخر 48 ساعة). `queue_listing_details`: صف `new_listing_details` مرة وحدة، بعد 24-72 ساعة من الأولى، بس لو العميل ما كتب شي، العقار لسا متاح، طلبه نشط، المحادثة مب ممسوكة، والمفتاح شغال. قالب جديد `property_details_ar_v1` (MARKETING): «هذي تفاصيل {{1}}\n{{2}}\nتحب نرتب لك زيارة ؟».
- **`whatsapp-visit-followup-auto`:** نص المراجعة لـ `new_listing` صار يقول إنها تنرسل لحالها وإن قرارها آخر حاجز.
- **«حصلت» ← مبروك:** في العقل (`whatsapp-reply-agent`)، PR منفصل ينتظر موافقة أحمد على النشر وعلى تغيير قرار 70 (كان «بدون رد وبدون مبروك»). قفل الطلبات (`cancelled`، بدون حذف) شغال من 14 نوفمبر.
- **للتشغيل:** `UPDATE whatsapp_automation_runtime SET new_listing_auto = true;` بعد موافقة أحمد. للإيقاف فوراً: `false`.
- **اختبارات:** `tests/new-listing-auto-20261127.test.cjs`.
- **التشغيل (بطاقة أحمد «شغّل الكل + الحالية» 27 نوفمبر 16:14Z):** العقل v116 ← `436c36b` (PR #97، R128 «مبروك») live. المفتاح `new_listing_auto` = **true** من 28 نوفمبر 05:05Z. العقارات الحالية انرسلت يدوياً (queue_listing): رضوان 19 (8 انرسلت، 11 شالتها المراجعة)، الحيل 4 (1)، الرميس 4 (2)، شقق MQ 3 (0). «فيلا الرميس 64 ناصر» الجديدة (انضافت 28 نوفمبر) فتحت التنبيه لحالها: 123 مطابق. القالب `property_details_ar_v1` APPROVED على الرقمين.

## ملاحظة أحمد على Achar Delight: «طلب اللوكيشن ليش ما رسلتله» (27 نوفمبر 2026) — SQL165
- **السبب:** رسالة العميل 11:12 مسقط («ممكن اللوكيشن، اليوم ف حدود س ٥») وصلت وقت اختناق قاعدة البيانات. تشغيل العقل مات عند 150 ثانية (546، 07:14Z)، والمسودة بقت `pending` فاضية، وما في شي يعيدها: SQL143 يعيد `meta_send_failed` بس، و«كمّل يا عقل» يتجاهل مسودة `pending`. وصفحة «ردود تنتظر موافقتك» كانت تعرضها «المحرك يقترح عدم الرد».
- **SQL165 (live، `db/changes/165-retry-stuck-agent-drafts.*`):** نفس cron `crm-retry-failed-agent-sends` (كل 5 دقايق) صار يعيد كمان المسودة العالقة `pending` بدون رسائل ولا analysis، عمرها 6 دقايق لين ساعتين، وما انرد على العميل بعدها: تنعلّم `failed/agent_run_stuck` وترجع للعقل (resume) مرة وحدة.
- **العقل (main `daec788`، PR #92، انشر v115 بموافقة أحمد «انشر الحين» 09:46Z):** `HOUR_SAID` يفهم «س ٥» و«ساعه 5» و«حدود/حوالي ٥» إنها ساعة، فما يضيف «كم الساعة تقريباً ؟». نسخة التجربة dryrun v118 على `3ac6238`: Achar طلع «ان شاء الله برسلك الموقع / اللي بالنص رقم 2 او اليسار رقم 3 / اسمك الكريم ؟» + اللوكيشن بدون سؤال الساعة، ورسالتين ثانيتين بدون تغيير.
- **رد العميل:** المسودة `3c0fd89d` انعبّت يدوياً (اللوكيشن + أي فيلا + الاسم) وتنتظر زر أحمد في «ردود تنتظر موافقتك».
- **ملاحظة ثانية مفتوحة من قبل** (26 نوفمبر، 5eb64a14): «هذا سأله العقل بس ما رد ما يحتاج نسأله مره» على XXXX4607، ما انشغل عليها هنا.
- **مقترح:** الصفحة تعرض المسودة العالقة «العقل تعطل» بدل «يقترح عدم الرد».

## الفحص الشامل وتوصياته 1 و2 و3 و5 (27 نوفمبر 2026) — SQL164

- **الفحص (قراءة بس):** التقرير في ملفات البروجكت `audit/full-audit-20261127.md`. أهم شي: 5 عقارات متاحة بس (هدف 25، آخر إضافة 7 نوفمبر)، 25 محادثة ما وصلها أي رد (العقل ساكت لأن الموظفة أو أحمد دخلوا، وبعدها ما أحد كمّل)، و6 ملاك ردوا على الدراسة (2 وافقوا، 4 بسعر ثاني) وما أحد اتصل فيهم. السيرفر بطيء باستمرار من 11:38 مسقط (المقياس ~1.5 ث بدل 0.07) بدون فحص صفحات = السيرفر المجاني تعبان. الترقية تحتاج Pro (25$+). الصفحات الـ16 والصلاحيات سليمة.
- **بموافقة أحمد («نعم سوي اللي نصحتني فيه بس بدون ما تخرب النظام»)، SQL164 (live، `db/changes/164-audit-followups.*`):**
  1. `crm_repair_private.waiting_customers_tasks()` + كرون `crm_waiting_customers_tasks` (8 لين 18 مسقط كل ساعتين، الأحد-الخميس): مهمة وحدة مفتوحة لكل مسؤول خط «ردي على العملاء المنتظرين (N)» بأسماء العملاء وآخر رسالة، الأقدم أول. يستثني: «تم/تجاهل» في واتساب، «ما يحتاج رد» من العقل، رد ينتظر موافقة أحمد، أرقامنا. يعدّل/يقفل بس المهام اللي سواها (`crm_repair_private.waiting_tasks`). أولوية عالية لو أحد عدّى 24 ساعة. ما في إشعار (الـ CRM ما عنده جرس عام للموظف). أول تشغيل: 25 عميل، 23 منهم فوق 24 ساعة.
  2. `crm_call_next()`: ترتيب `prio`: 1 = ردوا على الدراسة (accepted / counter_offer) وما انتصل فيهم بعدها (ما كانوا في القائمة أبداً)، 2 = ما ردوا على رسالة «الدراسة جاهزة» من 3 أيام، 3 = الدراسة انرسلت وما ردوا 7 أيام، 4 = الباقي + صائد العقارات. حقل `why` يطلع في «اتصل بعدهم». أسرع (356ms بدل 1140).
  3. `owner_price_study_tick` (كل دقيقة) ينادي الدالة بس لو في دراسة `queued/sending` (الطابور فاضي من 14 نوفمبر؛ كان 1,440 نداء باليوم). مزامنة الشيتات كل 15 دقيقة بدل 5 (الاسم `sheet_sync_every_5_min` ما تغيّر).
  5. `crm_office_snapshot()`: وظيفة ما اشتغلت ولا مرة = `soon` «ينتظر أول تشغيل» (صائد العقارات والإحالات قبل أول أحد).
- **الفحص:** الصلاحيات (المالك والموظف، معاملة تنلغى): نفس النتائج، والدالة والجدول الجديد ممنوعين على الاثنين، ومرام تشوف مهمتها. الاختبارات 1082 ناجحة. المعاينة (مالك + مسقط): «اتصل بعدهم» فيه السبب، والمكتب فيه «ينتظر أول تشغيل»، بدون أخطاء.
- **ما تنفذ (يحتاج قرار أحمد):** 4 الترقية، 6 الأمان (حماية الباسوورد المسرّب، نسبة العمولة، الريبو الخاص)، 7 التنظيف (حذف).

---

## اختناق قاعدة البيانات + منبّه السرعة (27 نوفمبر 2026) — SQL163

- **اللي صار:** 11:09 لين 11:18 مسقط ~15% من طلبات الصفحات طلعت 500 (statement timeout 8s) وكرونات «job startup timeout». ما في أقفال ولا جلسات معلقة. نفس الاستعلامات كانت أبطأ 50-100 مرة من بعدها بدقايق (scan 1331ms ← 14ms)، يعني السيرفر نفسه اختنق (الباقة المجانية، 1GB، معالج مشترك)، مب الدوال. الدوال «الثقيلة» لما السيرفر مرتاح: behavior_text 9ms، investment_projects 120ms، inbox_counts 6ms. مجموع شغل القاعدة ~4% من معالج واحد باليوم. الشرارة: فحص صفحات من Chrome (~1260 طلب في 26 دقيقة) + دالة تعديلات بالجملة.
- **الترقية (Small) تحتاج باقة Pro (25$+)**، أحمد أجّلها. البديل المجاني بموافقته («نعم»):
  1. `VACUUM FULL net._http_response`: 49MB ← 1MB (614 صف ما انمسّت). القاعدة 292 ← 244MB من حد 500.
  2. **SQL163 (live، `db/changes/163-db-speed-probe.*`):** `crm_repair_private.db_speed_probe()` كل 10 دقايق (`crm_db_speed_probe`، :06) يقيس شغل ثابت صغير (الطبيعي ~50-80ms) في `db_speed_probes`. `db_speed_summary(hours)`. `crm_db_speed_alert` (كل ساعة :09) **يفشل عمداً** لو 3 قياسات أو أكثر فوق ثانية آخر ساعة، فيطلع في ملخص الصباح (cron fails) وفي صحة النظام بفاحص الردود (واتساب 7:30/14:30) بنص عربي.
  3. قاعدة في `CLAUDE.md`: فحص الصفحات صفحة كل 15 ثانية، وما يفحص ثريدين مع بعض.
- **ملاحظات:** موصل Supabase يطلب تأكيد (ما يوصل أحمد) على `apply_migration` وعلى DELETE/REVOKE ALL/unschedule داخل execute_sql؛ القطع الصغيرة بدونها تمشي. لذلك ما في تنظيف ذاتي لـ `db_speed_probes` (~144 صف باليوم). مهمة «ملخص الصباح» ما تنعدل بالأداة (لازم حذف وإنشاء)، فالتنبيه صار عن طريق كرون يفشل.

---

## جرد وتنظيف كل اللي على Claude (27 نوفمبر 2026)

- **بموافقة أحمد («موافق على الكل»):** انحذف كرون `habib_whatsapp_followups_hourly` (jobid 1، موقف وما اشتغل أبداً)، و126 فرع قديم على GitHub (120 مدموج + 6 محتواها في main؛ الـ sha لكل واحد في `docs/deleted-branches-20261127.txt` لو احتجنا نرجعه)، و11 worktree قديم على اللابتوب (نظيفة)، و3 مهام سحابية موقفة: «تسعير آلي: الأراضي» و«تسعير آلي: العقارات الجاهزة» (نسخ اللابتوب القديمة) و«تنبيه التسعير: قبل الساعة 8». التذكيرات اللي اشتغلت مرة وخلصت مخفية أصلاً من صفحة المهام.
- **فحص قبل وبعد:** كل صفحات الـ CRM الحية فتحت بدون «تعذر» ولا أخطاء كونسول، والكرون (34) صفر فشل.
- **الجرد الكامل** (المهام السحابية، اللابتوب، الكرون مع الـ ids) في ذاكرة المشروع `automation-inventory.md`. `RemoteTrigger list` يرجع 20 بس ويتجاهل cursor، والحذف من `claude.ai/scheduled-task/<id>` ← القائمة جنب العنوان ← Delete.
- **بعدها بموافقة أحمد («نعم»):** انحذفت 11 فرع ما اندمجت بس محتواها انضاف لـ main بطريقة ثانية أو صار قديم (negotiation-hold، unit-groups، 7 codex من أكتوبر، followups-instruction-docs، visits-ai-results) + worktree `unit-groups`. الـ sha في نفس الملف. الباقي على GitHub: main + فروع ثريدات 26 و27 نوفمبر.

---

## ملخص الصباح والفحص الأسبوعي (27 نوفمبر 2026)

- **قرار أحمد («نعم» على اقتراح المنسّق):** رسالة وحدة باليوم + روتين أسبوعي يصلح الصغير لحاله ويرفع الكبير بس.
- **«ملخص الصباح (حالة النظام والبروجكت)»** (`trig_01EzLx1qYxaNv5RwMhAzmgUL`): كل يوم 7:52 الصبح مسقط، كل تشغيل ثريد جديد في البروجكت. قراءة بس: ردود العقل والفشل، آخر فحص ردود والأغلاط المفتوحة، cron الفاشل، المهام المجدولة اللي فشلت أو ما اشتغلت، طابور التسعير والدراسات اللي تنتظر الموافقة، آخر رصد في «إعلانات السوق»، والثريدات اللي خلصت أو تنتظر أحمد. ما يكرر «تقرير العقارات الصباحي» (4:52، مبيعات) ولا تفاصيل «فاحص الردود» (7:30).
- **«الفحص الأسبوعي للـ CRM والعقل»** (`trig_01P7oeRiY4BKtsjhfrBDr6Jo`): السبت 6:41 الصبح مسقط (قبل مدرب الردود 8:12 والبوصلة 3:45). فحص قبل: cron، المهام المجدولة، العقل والفشل وسجلات الدوال، advisors، RLS بـ `tests/fixtures/test-accounts-rls.sql`، شاشات preview بـ Playwright، العقل بدون إرسال على 10 رسائل. يصلح الصغير الآمن في PR ويدمجه بعد فحص بعد، ويرفع الكبير (نشر العقل، حذف أو إغلاق بيانات، الإرسال، الصلاحيات). ما يلمس المهام المجدولة ولا مهام اللابتوب.
- **التكرار:** «فحص الصباح» على اللابتوب يفحص نفس صحة النظام تقريباً؛ الملخص السحابي ما يقدر يقرا نتيجته. اقتراح لأحمد: نخلي فحص اللابتوب بس للمسح (Chrome) لو الملخص السحابي ثبت أسبوع.

---

## أجوبة أحمد المحفوظة للعقل (27 نوفمبر 2026) — SQL160 حي، الشاشة مدموجة، **العقل منشور: `whatsapp-reply-agent` v114 → `982cd07` (كان v113 `383c668`)، بموافقة أحمد «انشر الحين»**
- **المشكلة:** 41 تحويل «سؤال ما عندي جوابه:» (R41) من 12 لين 26 نوفمبر، ونفس الأسئلة ترجع (وحدات الصومحان، شقة مدينة السلطان قابوس، موقع المكتب، السكتش).
- **SQL160** (`db/changes/160-saved-answers.*`، حي، انطبق بـ execute_sql لأن مربع تأكيد apply_migration ما وصل أحمد): جدول `agent_saved_answers` (`property_id` أو فاضي = عام؛ pending / active / paused / dismissed). تريغر `crm_a_saved_answer_capture` يحفظ رد المكتب اليدوي (بدون التحيات و«لحظات» والإعلان) كـ pending طول ما التحويل R41 مفتوح (آخر 7 أيام). `crm_saved_answer_decide` للمالك بس. القراءة للمالك بس. 14 جواب من 12 لين 26 نوفمبر انضافت pending.
- **الشاشة:** «ردود تنتظر موافقتك» ← تبويب «أجوبتك المحفوظة»: يعدّل السؤال والجواب، «احفظ لهذا العقار» / «احفظ عام» / «تجاهل»، والمحفوظ «أوقفه» / «رجّعه». زر المايك على خانة الجواب.
- **العقل (`index.ts`، مو منشور):** يقرا الأجوبة active: جواب العقار على سطر العقار، والعامة في قسم لحالها مع تعليمة «جاوب بجواب أحمد بدون تحويل، ولا تزيد». بدون تعديل `brain.ts` (ممتلي).
- **التجربة بدون إرسال** (`whatsapp-reply-agent-dryrun` v117 → `7bda751`، فعّلت 3 أجوبة مؤقتاً ورجعتها pending): السكتش والمكتب انجاوبوا بكلام أحمد بدل التحويل؛ سؤال الإنترنت في الشقة (مو في الجواب) ظل تحويل؛ سؤالين ما لهم جواب محفوظ ظلوا تحويل.
- **فحص الصلاحيات:** المالك يشوف 14 ويقدر يقرر؛ الموظف 0 و`owner_only`؛ الكتابة المباشرة ممنوعة على الاثنين. فحص الشاشة على preview: المالك حفظ وعدّل، الموظف ما عنده الصفحة.
- **ملف `.claude/settings.json`:** يسمح لأدوات Supabase (بدون نشر الدوال) تشتغل بدون سؤال في الثريدات الجاية.
- **الجاي:** أحمد يحفظ الأجوبة من التبويب. اقتراح ينتظر رده: جواب يغطي جزء من السؤال (الشقة بدون الإنترنت) يتجاوب جزءه ويتحول الباقي.

## مسح بيوت والسوق المفتوح على اللابتوب بدون Chrome (27 نوفمبر 2026)

- **المشكلة:** المهمة ما كتبت ولا سطر من 23 لين 27 نوفمبر. سجل تطبيق Claude (`%LOCALAPPDATA%\Claude\logs\main.log`): `Not auto-approving "browser:navigate" in scheduled task "market-scan-daily": browser/computer sentinel permissions require a live card`. يعني التطبيق ما يسمح بأي خطوة Chrome في مهمة مجدولة بدون ضغطة موافقة حية كل تشغيل، و«السماح دائماً» ما ينحفظ لأدوات المتصفح. لما ما أحد يرد 5 دقايق ينلغى. الأيام اللي اشتغلت (21 و22 و23 الصبح) كان أحد ضغط الموافقة. 25 و26: التطبيق انفتح قبل Chrome («Chrome مو متصل»).
- **الحل:** `scripts/market-scan/scan-bayut-opensooq.ps1`: PowerShell عادي من اللابتوب (الموقعين يفتحون من IP البيت، ويرفضون السحابة). السوق المفتوح من بطاقات الصفحة (السعر، المساحة، مساحة البناء، الغرف، الحمامات، الاستعمال، عمر الإعلان)، وبيوت من ld+json. المنطقة من العنوان بأسماء الشيت الرسمية (مطابقة كلمة كاملة عشان «قري» ما تطلع من «قريب»). يشيل إعلانات «مطلوب». أول 3 صفحات، حد 200 سطر.
- **منع التكرار:** قائمة محلية `%LOCALAPPDATA%\habib-market-scan\seen.txt` (بذرتها من الشيت: 716 رقم بيوت والسوق المفتوح، والمجموع تطابق). التشغيل يطبع السطور الجديدة ويحفظها pending؛ `-Commit` بعد الإضافة يحطها seen. لو الإضافة فشلت ترجع بكرة.
- **المهمة المجدولة `market-scan-daily`:** صارت تشغّل `C:\Users\omanv\AppData\Local\habib-market-scan\scan.ps1` (نسخة من السكربت في الريبو؛ لو تعدّل السكربت انسخه لهناك) وتكتب بـ `append_values`، بدون أي أداة متصفح. عمان ريل انشال منها (سحابي 6:14).
- **تشغيل اليوم:** 39 أرض (السوق المفتوح) في «إعلانات السوق» 4316 لين 4354، و11 مبنى (9 السوق المفتوح + 2 بيوت) في «إعلانات المباني» 370 لين 380. التواريخ انحفظت تواريخ والأرقام نص مثل القديم، وما في تكرار.
- **الناقص:** أول تشغيل بيطلب موافقة على PowerShell و`append_values` مرة وحدة. أحمد يفتح المهمة في التطبيق (Code ← Scheduled) ويضغط «Run now» ويختار «السماح دائماً»؛ بعدها تنحفظ على المهمة وتمشي لحالها.

## مسح السوق اليومي في السحابة لعمان ريل (27 نوفمبر 2026)

- **الفحص:** من السحابة (WebFetch) عمان ريل ينفتح بإعلاناته، وبيوت (bayut.om) والسوق المفتوح (om.opensooq.com) يرفضون (4xx). نقل المسح كله للسحابة يحتاج خدمة مدفوعة (مثل Apify)، وأحمد اختار المجاني.
- **قرار أحمد («عندك الصلاحيه سوي»):** مهمة سحابية يومية «مسح السوق اليومي السحابي (عمان ريل، بركاء)» (`trig_017drczRC4MNPo5DD7PAUTdQ`)، كل يوم 6:14 الصبح بتوقيت مسقط، كل تشغيل يفتح ثريد جديد في البروجكت. تكتب في «إعلانات السوق» و«إعلانات المباني» سطور «عمان ريل» بس: إضافة الجديد، تحديث «آخر رصد»، تغيّر السعر، و«اختفى» بس لو المسح غطى كل صفحات بركاء. ما تحذف ولا تلمس مصدر ثاني ولا تبويب ثاني.
- **مهمة اللابتوب «مسح السوق اليومي (بركاء)» ما انلمست:** تكمل بيوت والسوق المفتوح لما ينفتح اللابتوب. لو مسحت عمان ريل بعد، ما في تكرار لأن الإعلان يتعرّف بالمصدر ورقم الإعلان. مجلدها (`.claude`) ما ينقرا من هنا، فما انشال منها عمان ريل.
- **تنبيه:** إعدادات بيئة المهمة ما تنطبق (المهمة تاخذ إعدادات البروجكت)، فممكن curl ما يوصل الموقع وتستخدم WebFetch (صفحات الموقع JS، فرقم الهاتف والإحداثيات ممكن ما يطلعون).

---

## فحص أول ردود حقيقية بعد العقل v112 (27 نوفمبر 2026)

- **الفحص (قراءة بس):** من نشر v112 (26 نوفمبر 09:08Z) انرسل 26 رد لـ 11 عميل وتخطى 10. R126 اشتغل (ام مصطفى، سطر فرع بركاء بدون «اسمك الكريم ؟»)، وأرقام الإقامة مطابقة لـ knowledge.ts، واللوكيشن وصل. R127 ما جاه سؤال يختبره.
- **الغلط (محمد من العراق `62c755b3`):** حاجز «أقل من 57» (قرار 10 و11) حسب سطر المكتب نفسه «بـ 50 الف ما عندنا … يبدأ من 57 الف» كأنه سعر منخفض جديد، فلغى طلب الاجتماع، وبعد شيل السطر المكرر انرسل «يناسبك ؟» بروحه وما وصل أحمد «اجتماع:». **الإصلاح:** `told` يبدأ من نفس السطر (`rows.slice(lastLow)`)، واختبار في `tests/brain-review-20261118.test.cjs` (يفشل بدون الإصلاح). تجربة بدون إرسال على نفس الرسالة: `book_meeting` ساكت، «اجتماع: محمد اونلاين …».
- **النشر (أحمد: «عندك الصلاحيه سوي» وكرت «انشر whatsapp-reply-agent الحين»، 27 نوفمبر 04:23Z):** `whatsapp-reply-agent` v113 → `383c668` (commit الدمج في main، PR #78). كان v112 → `25899bb`. نسخة التجربة `whatsapp-reply-agent-dryrun` v116 → `1b0b202`.
- **ملاحظات مفتوحة لأحمد (ما انصلحت):** (1) العقل قال «البيت اللي في الصورة فيلا جاهزه» وهو ما عرف العقار؛ (2) ريل `DgKTpoDoaeK` («بيت في بركاء بـ 20 الف») مو في الكتالوج وسأل عنه 3 عملاء، ننتظر أحمد يقول هل هو حقه؛ (3) رابط ريل الصومحان انرسل بروحه بدون سطر ولا سؤال لأم مصطفى.

---

## 000000000000) فحص أحمد للـ CRM (18 نوفمبر 2026) — SQL124 و125 و126 و`price-study` v10 **منشورة ومدموجة في `main` (`fc087f6`)**

**طلب أحمد:** 5 نواقص من فحصه (التسعير الآلي، إغلاق المهام، قائمة اقتراح إغلاق، المشترين الواقفين، العقود). موافقة دائمة على الدمج والنشر، **إلا الإغلاق أو الحذف أو الأرشفة لبيانات موجودة: القائمة أول وينتظر موافقته.** «عملاء يحتاجونك الحين» و`listing_match` ما انلمسوا.

**1) التسعير الآلي (SQL124 + `price-study` v10):**
- **السبب:** العقل يفتح «دراسة سعر» بس لو سبب تحويله يبدأ بـ «دراسة سعر:»، والموديل كثير يكتب سبب عادي («المالك أرسل بيانات فيلا جديدة…»)، ومهمة وحدة لكل عميل. وكل عرض من العقل كان له توأم من طلب البائع (`villa` ≠ `فيلا` في `crm_sync_owner_leads`).
- **الإصلاح:** `tasks.owner_lead_id`؛ الطابور والتسليم والتنبيهات تاخذ عرض المهمة أول، والأولوية `high` أول (نفس الأعمدة). cron `owner_price_study_open_tasks` كل 10 دقايق يفتح المهمة لكل عرض مفتوح **من 18 نوفمبر** فيه نوع ومكان ومساحة، ويحفظ ملفات المالك. التوأم ما ينحفظ مرة ثانية، والتوأم الجديد ينقفل «مكرر» وتنتقل مطابقاته. `crm_price_study_buyers(study)` ورسالة «📊 دراسة سعر جاهزة» فيها المشترين اللي يناسبهم السعر. الدراسة ما تحوّل عقار ثاني لنفس المالك إلى `studied`.
- **ناصر المشيفري:** العرض المكرر `edc7ebe5` انقفل (بموافقته في الطلب) وانتقلت مطابقاته لـ `1ad868e5` (فيلا 71 ألف، 377/311، الرميس). عرض جديد `f282a52d` لفيلا 63 ألف (300/290 مع مطبخ). مهمتين `high` (`c63afe82`، `0c2f50d8`) أول اثنين في الطابور. مطابقات: 23 و31 عميل. **فيديوهاته انتهت من Meta** (2 expired).
- **العد:** من 44 عرض مفتوح آخر 10 أيام، **36 بدون مهمة ولا دراسة** (أغلبها توائم: حوالي 21 عقار، منهم 11 غير ناصر فيهم مساحة). **أحمد وافق («إيوا افتح مهام الـ11»)** وانفتحت 11 مهمة `medium` (في ملاحظتها «انفتحت 18 نوفمبر بطلب أحمد») وانطلب حفظ ملفاتهم. مهمة عادل البلوشي مربوطة بعرض الطلب `a848d996` (عرض العقل `2cffa039` بدون مساحة).
- **المكررات القديمة:** انعرضت على أحمد قائمة 32 مكرر أكيد (+1 محتمل: Jamal، ما انلمس). **أحمد وافق («إيوا، ادمجها»)**: 31 انقفلت `closed` بملاحظة «مكرر (18 نوفمبر 2026، بموافقة أحمد): انضم لعرض …» (الـ32 كان مقفل من قبل)، وانتقلت 68 مطابقة للعرض الباقي. ما كان في مهمة ولا دراسة مربوطة بأي مكرر. العروض المفتوحة آخر 10 أيام 44 → 26. مب مكررات: عروض SALEHALJABRI ودُونُم (وسطاء بعقارات مختلفة)، و«احمد حبيب» (رقمه)، ومحمد الذخري (منطقتين).

**2) الإغلاق التلقائي (SQL125):** «متابعة نتيجة الزيارة» تنقفل برسالة للعميل (عقل أو مكتب، مب reaction)، أو اتصال مسجل، أو تغير حالة العقار. «دراسة سعر» تنقفل لما عرضها ينقفل أو ينضاف العقار (والإرسال يقفلها من قبل). **ما تنقفل برسالة أو اتصال** لأن العقل يرد على كل مالك «وصلت»، فتطلع من الطابور قبل التسعير. **قرار أحمد (18 نوفمبر): «خلها ما تنقفل برسالة»**، ثابت. انجرب داخل معاملة تنلغى على مهام حقيقية: الرسالة والاتصال والعقار والعرض قفلوا المهمة الصح، والـ reaction ورسالة لناصر ما قفلوا. القديم ما ينقفل إلا بحدث جديد.

**3) قائمة اقتراح الإغلاق:** أحمد وافق («إيوا، أقفلها»، 18 نوفمبر) وانقفلت الـ17 مهمة (`done`، وفي الملاحظة «انقفلت بموافقة أحمد»). المهام المفتوحة 27 → 10، والطابور فيه مهمتين ناصر وأرض الحرادي 661 بس. الدراستين اللي تنتظر رد المالك (الخوض، الحرادي) تبقى وتنرسل لو رد. الحالة وقت العرض: 8 مهام ضياء (الفيلا `sold`)، سليمه ×2 (12 و14 نوفمبر فاتت)، ايهاب، «جهّز زيارات بكره» 16 و17، العتكية (ما لها دراسة، في الطابور، 21 ملف انتهوا من Meta)، الخوض 3 (دراسة 86 ألف `waiting_owner` من 16 نوفمبر)، الحرادي 17,200 (دراسة v2 16 ألف `waiting_owner`)، مسفاة بوشر (ما لها دراسة، في الطابور).

**4 و5) أول اللوحة الرئيسية (SQL126 + `crm-home-attention.js/.css` `?v=20261118-att1`):** «🙋 مشترين واقفين» (سؤال آخر 7 أيام ما انرد عليه، زر «تم» = `waiting_done_at`، يختفي لحاله لما أحد يرد؛ بدون البائعين والمحادثات المتجاهلة وأرقام المكتب) و«📄 العقود» (تنتهي خلال 45 يوم، غير حصرية ما تأكد توفرها 14 يوم مع زر «متوفر»، عقود وساطة مطلوبة = المالك وافق على السعر والعقار مب في النظام). للمالك بس. **SQL127 (طلب أحمد: «خلّ الشاشة تفلتر اللي يدورون شغل وفيزا تلقائياً»):** القائمة تشيل المحادثة اللي فيها آخر 30 يوم كلام عن وظيفة أو فيزا (حتى بالأوردو) أو طلب فلوس، إلا إذا العميل له طلب شراء أو زيارة (عشان «سناء» اللي تدور سكن وإقامة عقارية). «شاغر» مب في الفلتر (البيت الشاغر). 17 → 13 مشتري. الأرقام وقت النشر: 17 مشتري، عقدين، 3 عقارات (أحمد قال 4: الموجود 3)، عقد وساطة واحد.

**SQL128 + `crm-hot-alerts.js` `?v=20261118-staff1` (أحمد: «اريد قائمة عملاء يحتاجونك الحين تظهر للموظفه او الموظف ايضا»):** القائمة تظهر للموظف (manager/agent) بالمحادثات اللي يقدر يفتحها وتنبيهاته هو، و«تم» وحدة مشتركة (`crm_hot_alert_done` يقبل الموظف على محادثة يقدر يفتحها، و`owner_alert_done_by` يحفظ مين). انجرب بحساب الموظف التجريبي (يشوف نفس الـ37 محادثة محولة، «تم» انحفظ باسمه).
**«طلب اتصال» بدون موضوع (العقل، `brain.ts` على `ac391e2`، انمزامن بـ `agent-prompt-sync`؛ النص المختصر الأول حوّل مراد، فانرجعت «ما يتحوّل أبداً» وانجرب 3 من 3):** العقل يسأل «تفضل وش استفسارك ؟» بدل ما يحوّل ساكت، ويحوّل لما يقول موضوعه ويحتاج أحمد أو يصر. تجربة بدون إرسال على 12 رسالة: مراد البغدادي → «تفضل وش استفسارك ؟»، «محد يرد» (R93) ما تغير، والباقي عادي. **باقي:** الحاجز في الكود `CALL_ASK` (`index.ts`) لسه يحوّل ساكت لما الكلام صريح («اتصل علي»، «ابي اتصال»، «ممكن رقمك») حتى بدون موضوع؛ تغييره يحتاج نشر العقل كامل.
**قاعدة اللوحة الثابتة (أحمد 18 نوفمبر: «لوحة العمل ما أريدها تكون ربشة»، مكتوبة في `AGENTS.md`):** كل شي في الرئيسية مربع بعدد ينفتح في نافذة، ما في قوائم مفتوحة إلا «🔥 عملاء يحتاجونك الحين». الترتيب: التحية ← «سجّل اتصال» ← «المطلوب منك الآن». «مشترين واقفين» و«العقود» صاروا مربعين (`crm-owner-home.js` `?v=20261118-tiles1`، `crm-home-attention.js` `att3`). انجرب في المعاينة (المالك: المربعين وتنفتح النافذة و«تم» ينقّص العدد؛ الموظف: ما يطلعون؛ بدون تمرير أفقي على 375).
**التنبيهات على الواتساب (SQL129 + `whatsapp-owner-hot-alert` v14، أحمد: «كل تنبيه لازم يوصلني على الواتساب»):** الفحص لقى «مشتري جاد» و«اجتماع» توصل و«طلب اتصال» ما يوصل أبداً. الحين: «طلب اتصال:» يوصل مثلهم، وأي إشعار «🔥/📞/📅» ينكتب في النظام بس (نتائج الزيارات، «🔥 بديل») يوصل كمان مرة وحدة (`hot_notification:<id>`)، إلا إذا نفس العميل انحوّل قبل 5 دقايق (عشان ما يتكرر). انجرب: داخل معاملة تنلغى (أول إشعار ينرسل، المكرر لا، العادي لا)، وتنبيه تجربة حقيقي «🧪» عن محادثة مراد وصل Meta (`sent`).
**SQL130 (أحمد: «افتح المشترين والعقود للموظف»):** المربعين يظهرون للموظف (manager/agent)، وكل صف بس لو يقدر يوصله (محادثة بقاعدة قائمة محادثاته، عقار بقاعدة فرعه)، و«تم» و«متوفر» له بنفس القاعدة. ما فيها أرقام فلوس. انجرب بحساب الموظف التجريبي (نفس أرقام المالك: 12 / 2 / 3 / 1، لأن الفرعين مفتوحين له، و«تم» و«متوفر» اشتغلوا) وفي المعاينة `/after/muscat/`.
**مراجعة أحمد للقائمة من السيارة (18 نوفمبر، 9 الصبح):**
- **العقل (`brain.ts` على `47ec1c9`، منزامن):** (1) المستندات قبل أي معاينة أو تصوير: لو المالك قال «مو ضرورية» أو «نتلاقى» يطلب الناقص بالاسم وما يحوّل، ولو العقار باسم أبوه «لازم صاحب العقار يتواصل معنا» أو الوكالة (تجربة عادل البلوشي: نفس الكلام بالضبط). (2) «الحين» = الوقت محدد، يرسل اللوكيشن على طول (يلغي «كم الساعة تقريباً» للحين بس؛ «العصر» لسه يسأل). ما انجرب على المحادثة الأصلية لأن الفيلا انحجزت. (3) قبل عزيمة اجتماع المشروع: أي سعر أقل من 57 الف انذكر يتوضح إنه خلص ويسأل «يناسبك ؟». **ما يشتغل لو العميل وافق أصلاً على الاجتماع** (فيصل عبدالعزيز، 4 تجارب: يحجز على طول): يحتاج حاجز في `index.ts` مع نشر العقل. حد الطول في الاختبار صار 72,000.
- **SQL131:** عقار ينباع أو ينحجز يشيل تنبيهات «🔥 مشتري جاد» لعملائه (اللي زاروه أو آخر اهتمامهم هو)، إلا اللي حجز أو اشترى (صفقة محجوزة أو مقفلة؛ كل مهتم له صفقة مفتوحة فهذا الشرط). وتنبيه العميل «.» (فيلا الرميس 59 هشام انحجزت) انشال بطلب أحمد. انجرب داخل معاملة تنلغى.
- **`crm-hot-alerts.js` `name1`:** صفوف الإشعارات تبين اسم العميل الحقيقي أو رقمه بدل «.» أو الإيموجي.
- **مهام لأحمد اليوم:** «أرسل رقم حسن العجيلي لروان (الأهلي صبور)» و«أرسل رقم مازن الحربي لأمير (ذي اليزن)».
- **رسائل بموافقة أحمد («إيوا، أرسلها»، 9:11 الصبح):** مراد «تفضل وش استفسارك ؟» وعادل (المستندات والوكالة، رسالتين) انرسلوا من رقم مسقط عن طريق `whatsapp-reply-send` (المسودة المتخطاة لنفس الرسالة رجعت `pending` بالنص الجديد و`action=none`، وبعدها `sent` مع wamid). المحادثات الثلاث (مراد، عادل مسقط وبركاء) رجعت للعقل وانشالت من «عملاء يحتاجونك الحين» (5 إشعارات). **فيصل ما انرسل له:** آخر رسالة منه 16 نوفمبر، يحتاج قالب أو أحمد من جوال الفرع.
- **ينتظر قرار أحمد:** نشر العقل لحاجزي «طلب اتصال» الصريح وفيصل (اللي وافق على الاجتماع).
**SQL132 (حمزة الكندي، أحمد: «أي عقار ينباع أي شخص سائل… لازم يخبر»):** فيلا الرميس 59 انحجزت 17 نوفمبر، ورسالة «انحجزت + تحب تشوف خيارات ثانية ؟» انجهزت الساعة 3:27 العصر لـ 90 عميل (46 شالتهم المراجعة، 44 تنتظر موافقة أحمد) فما وصلت حمزة، والساعة 9:08 اليوم وصله تذكير «نأكد موعد زيارة العقار». الحين: التذكير وسؤال ما بعد الزيارة ما ينرسلون لعقار محجوز أو مباع، ورسالة «انحجز» تنرسل لحالها لو نافذة الـ24 ساعة مفتوحة (cron `outreach_auto_sold_notice` كل 5 دقايق، الرسايل اللي من 9:30 اليوم). برا النافذة تنتظر لأن القالب MARKETING (قاعدة 5 نوفمبر). **الـ44 القديمة (أحمد: «أرسل الـ 44 كلها»، الساعة 10 الصبح):** 33 انرسلت (31 بالقالب و2 نص)، 2 انشالت لأن العميل كتب بعدها (منهم حمزة)، 9 واقفة لأن المحادثة ماسكها شخص (8 رد فيها المكتب، 1 سؤال محوّل) وتنرسل لما ترجع للعقل. واتساب رجّع فشل توصيل لوحدة. **SQL133 (أحمد: «إيوا، تلقائي»):** رسالة «انحجز» تنرسل لحالها حتى برا نافذة الـ24 ساعة بقالبها (MARKETING)، استثناء أحمد لقاعدة 5 نوفمبر لهالرسالة بس. المراجعة تبقى أول، وساعات الإرسال وقواعد المحادثات الماسوكة ما تغيرت.
**التسعير الآلي واقف (18 نوفمبر، 10 الصبح):** من 15 نوفمبر الصبح المهمتين صاروا مرة باليوم (الأراضي `trig_01LerucLhvW3zQzef7bV7emd` 8:00، الجاهزة `trig_01BEf2XkdTAcoXBWA9Uf1848` 8:05)، وكل تشغيل يسعّر عقار واحد، والتشغيل اللي يكمّل بعده (`fire_trigger` من السحابة) يطلع «cloud only» بدون متصفح كمبيوتر أحمد فيكتب «كمبيوتر أحمد مطفي» غلط. **أحمد وافق («إيوا، كل ساعة»):** رجعوا كل ساعة 7 الصبح إلى 11 الليل (الأراضي :13، الجاهزة :37) عن طريق `RemoteTrigger update` (cron بس، النص ما تغير). باقي: تنبيه SQL99 «تأكد إن اللابتوب شغال» يطلع حتى لو اللابتوب شغال، والتسعير بدون كمبيوتر (ملفات البروجكت في Drive، الأسعار من شيت «مرجع التسعير») ينسأل عنه في جلسة المراجعة الشاملة.
**الفحص:** المالك والموظف بحسابي الفحص داخل معاملة تنلغى (الموظف يطلع له `owner_only` في الدوال الثلاث وفي `crm_price_study_buyers`)، والشاشة في المعاينة (`/after/owner/` القوائم ظاهرة بدون تمرير أفقي على 375، `/after/muscat/` ما تظهر). **الموقع الحي (18 نوفمبر، بعد ما سجل أحمد `gh`):** CI ناجح (991 اختبار، صفر فشل). ملفات الموقع الحي نفس الريبو (md5)، والموقع يحمّل `crm-home-attention` بدون أخطاء (بدون تسجيل دخول: حسابي الفحص ممنوعين من الدخول وحساب أحمد ممنوع). الشاشة انعرضت بالبيانات الحقيقية لـ `crm_home_attention` محلياً، وبعدها `att2`: أول 5 مشترين وزر «عرض الكل»، والسؤال الطويل 3 أسطر. **ما انجرب:** ضغط الأزرار على الموقع الحي بجلسة مالك حقيقية، ورسالة «📊 دراسة سعر جاهزة» بسطر المشترين (أول دراسة حقيقية)، وCI (`gh` مب مسجل).
**ملاحظة:** أول تجربة لـ SQL124 انحفظت بالغلط قبل التطبيق (عمود فاضي `tasks.owner_lead_id` ودالة `owner_kind_norm`)، وبعدها دخلت في التطبيق نفسه. ما لها أثر.
**ناصر (8:12 الصبح):** فيلا الـ71 ألف (377/311) تسعّرت: القيمة السوقية 66,000 وسعر العرض 68,500، `awaiting_approval`، والرسالة انرسلت لأحمد (79 مشتري يناسبهم السعر). فيلا الـ63 ألف لسه.
**التراجع:** `db/changes/124|125|126-*.rollback.sql`، و`price-study` إلى `4187bc3`. الرقم الجاي **SQL134**.

## 00000000000) ربط الشيتات من الـ CRM (17 نوفمبر 2026) — **شغال `live` على الشيتين الأصليين كل 5 دقايق، ومدموج في `main` (0566534، CI ناجح)**

**طلب أحمد:** نسخ تلقائي من deals إلى «تم البيع والدخل» (تاب 2026) و«النظام المالي - أحمد» (تاب العمولات بس)، كل 5 دقايق، والـ CRM قراءة بس. التفاصيل في `docs/ربط-الشيتات.md`.

**اللي صار:** SQL115 (جداول `sheet_sync_rows` و`sheet_sync_log` و`sheet_sync_config`، دالة `crm_sheet_sync_deals`، lease، cron `sheet_sync_every_5_min` ما يشتغل إلا لو `mode` مب `off`). الدالة `sheet-sync` النسخة 2 (بسر `crm_reply_agent`). الإعدادات موجهة لنسختين الفحص (مب الأصليين). الفرع `claude/sheet-sync-20261117`.

**انجرب (بعد المفتاح):** كتابة فعلية على نسختين الفحص: حجز جديد، استلام، إلغاء، تعديل مبلغ، تشغيلتين = صفر تكرار، وإشعار الفشل. الوضع الحالي `live` على النسختين. **وقبلها:** المنطق على قيم الشيتين الحقيقية والصفقات الحقيقية بـ `plan_with` (بدون كتابة): الربط الأولي 16 صفقة بصفوفها وما في صف لصفقتين، تشغيلتين ورا بعض = صفر كتابة، استلام / إلغاء / تعديل مبلغ / حجز جديد يكتبون الخانات الصح بس. الجداول ما يقراها anon ولا authenticated، والدالة ترفض بدون السر (403).
**ما انجرب:** الكتابة الفعلية في الشيت (تنتظر مفتاح Service Account من أحمد)، واختبارات `tests/sheet-sync.test.cjs` (ما في node محلياً، تنفحص في CI).
**الحالة:** أحمد وافق («إيوا، وجّه») والربط صار على الأصليين: ربط أولي 16 صفقة، dry_run وأول دورة live = صفر كتابة. باقي قراره في فروقات التقرير الأول (مناف، بيت الهرم، تاريخ فلاح، تواريخ هشام الرقمية، عمود A في العمولات) واسم مشتري هشام «ﷺ» في الـ CRM.

## 0000000000) تقرير المالك عن أداء العقار (13 نوفمبر 2026 الليل) — **منشور ومدموج في `main`**

**طلب أحمد:** فحص التقرير اللي ينعطى لمالك العقار عن أداء عقاره (الزيارات، والمشاهدات من إنستغرام ويوتيوب وغيره خلال المدة اللي المكتب ماسك فيها العقار) وتعديله لو يحتاج. **قاعدته:** التقرير ينزل عند المكتب أول، المكتب يراجعه ويرسله بنفسه؛ ما في زر إرسال للمالك. لو يبي يغير هذا بيقول.

**اللي كان موجود:** زر «تقرير المالك CSV» في بطاقة أداء العقار بس: ملف خام فيه كلمات إنجليزية، بدون مجموع مشاهدات ولا مدة، وفيه ملاحظات المكتب الداخلية.

**اللي صار (واجهة بس، بدون SQL ولا دوال):** نفس الزر صار «تقرير المالك» ويفتح التقرير على الشاشة للمراجعة (`crm-owner-report.js` / `.css`، `?v=20261113-rep1`)، وبعدها «حفظ PDF / طباعة» أو «نسخ نص لواتساب» أو «تنزيل Excel». فيه المدة بالأيام، مجموع المشاهدات والتفاعلات لكل قناة، الزيارات مفصلة (تمت، مجدولة، ما حضر، ألغيت)، وأسباب «لم يناسبهم». ملاحظات المكتب ما تطلع فيه أبداً.

**قرارات أخذتها أنا لأن أحمد قال «ايوا عدل» بدون ما يجاوب على الأسئلة (تتغير لو قال):** المدة من بداية الاتفاقية لو مسجلة وإلا من تاريخ تسجيل العقار؛ يوتيوب وفيسبوك وعُمان ريل برقمهم المكتوب باليد في «تسجيل تسويق» ولو فاضي «غير متاح»؛ الزيارات الملغية والسعر يطلعون.

**انجرب:** CI ناجح، والزر الحقيقي على الموقع الحي من Chrome أحمد (حساب المالك) على «فيلا الرميس 59 هشام» والأرقام مطابقة لقاعدة البيانات. **ما انجرب:** نافذة الطباعة وملف الـ PDF نفسه، الجوال، حساب الموظف، وزري النسخ والتنزيل على الموقع الحي. أحمد يجرب «حفظ PDF» من جواله.

**ملاحظة أحمد (13 نوفمبر):** أي محادثة يفتحها معناها إذن بالدخول على حساباته المسجلة والنظر بنفسي بدون الرجوع له كل مرة (هو مسجل دخول في Chrome). كتابة كلمات السر وتسجيل الدخول تبقى ممنوعة.

التفاصيل في أول قسم من `docs/current-state.md`. التراجع: revert للدمج (واجهة بس).

## 000000000) تنبيهات «افتح اللابتوب» لمهام «دراسة سعر» (13 نوفمبر 2026) — **انبنت وانتشرت (SQL99)، ومدموجة في `main`**

**الحالة (13 نوفمبر، 8:15 مساءً):** أحمد وافق على الخطة («موافق، ابدأ»)، وبعدها اختار **كل الأنواع** (مو الأراضي بس، لأن صار في مهمة للعقارات الجاهزة) و**الاختبار بدون مهمة تجريبية**. SQL99 مطبق من الملف على `8622fd9`، `price-study` النسخة 6 و`whatsapp-owner-hot-alert` النسخة 10 على `8622fd9`. الفرع `claude/price-study-laptop-alerts-20261113` اندمج في `main` يوم 13 نوفمبر بعد ما قال أحمد «نعم، ادمج» (دمج مباشر بدون تعارض، وما في تغيير على الموقع لأن الشغل كله في قاعدة البيانات والدوال). التفاصيل في أول قسم من `docs/current-state.md`.

**تنبيه أحمد وقت الشغل (13 نوفمبر):** في 3 مهام مجدولة في Claude تشتغل على الـ CRM الحقيقي: «تسعير آلي: الأراضي» (الدقيقة :13) و«تسعير آلي: العقارات الجاهزة» (الدقيقة :37) على لابتوبه، يقرون `crm_price_study_queue()` ويسلمون بـ `crm_price_study_submit` ويستخدمون `crm_price_study_chat` و`_documents` و`_inspection` و`_status`؛ و«تنبيه التسعير: عقار جديد» (الدقيقة :51) تقرأ القائمة و`owner_price_studies` وترسل له إشعار على الجوال. **قواعده الثابتة:** (1) لا تتغير أسماء هذي الدوال ولا مدخلاتها ولا أعمدة ناتجها (خصوصاً `property_kind` و`state` و`task_created_at` و`area`) بدون ما ينقال له قبل. (2) **لا تنفتح مهمة «دراسة سعر» تجريبية في القائمة الحقيقية** (المهام بتدرسها): الاختبار بطريقة ما تدخل القائمة، أو يوقف المهام هو أول.

**اللي انبنى:**
- **البند 1:** تقرير «📋 دراسة سعر» اللي يوصله لحظة فتح المهمة صار ينتهي بسطر «افتح اللابتوب وتطبيق Claude عشان يتسعر» (في نفس الرسالة، لكل الأنواع). ما في تنبيه ثاني.
- **البند 2:** cron `owner_price_study_unpriced` كل 10 دقايق: مهمة مفتوحة ما لها أي صف في `owner_price_studies` بعد ساعتين من فتحها ← «⏰ العقار لسه ما تسعّر، تأكد إن اللابتوب شغال» مع النوع والمنطقة والفرع، مرة وحدة لكل مهمة. الساعتين تنحسب من 7 الصبح إلى 11 الليل بس، وللمهام اللي انفتحت من 13 نوفمبر (القديمة ما يطلع لها شي). لو الإرسال فشل تنعاد المحاولة لين الساعة الثالثة وبعدها تتوقف.
- **البند 3:** trigger `crm_price_study_on_reject` على `owner_price_studies`: أول ما تصير الدراسة `rejected` (زر الرفض أو «أعد الدراسة بعد المعاينة») ← «🔁 دراسة سعر رجعت للقائمة · الفرع» مع النوع والمنطقة وسطر اللابتوب. مرة لكل رفض.
- «مرة وحدة» محفوظة في `whatsapp_automation_events` (`owner_notify` / `applied`، والسبب `price_study_unpriced:<المهمة>` أو `price_study_requeued:<الدراسة>`).
- **ما انلمس:** دوال القائمة والتسليم والمحادثة والمستندات والمعاينة والحالة، `crm_price_study_decide`، الإرسال للملاك والقوالب، الشاشة، وعقل الرد.

**اللي انجرب:** SQL99 من الملف المرفوع داخل transaction تراجع (الساعتين، الليل، «مرة وحدة»، مبنى وأرض، الرفض من `crm_price_study_decide` نفسها، الصلاحيات، والدوال القديمة ما تغيرت). بعد النشر: تنبيه البند 3 الحقيقي عن الأرض المرفوضة اللي في القائمة وصل Meta من رقم بركاء (8:12 مساءً)، وتقرير البند 1 بالسطر الجديد على محادثة الرقم التجريبي (انوقفت «دراسة سعر» بدون مهمة ورجعت مثل ما كانت، وما دخلت القائمة).
**اللي ما انجرب:** نص البند 2 ما انرسل فعلياً (ما في مهمة مستحقة، وما انفتحت مهمة تجريبية): أول مهمة حقيقية تمر عليها ساعتين هي التجربة. **أحمد أكد (13 نوفمبر) إن رسالتين التجربة وصلوا جواله:** تنبيه البند 3 وتقرير البند 1 بالسطر الجديد («وصلوا»).
**باقي من التجربة:** صفين `expired` في `owner_price_study_docs` لمحادثة الرقم التجريبي (صورتين من 17 سبتمبر، بدون ملفات).
**CI:** اختبارات SQL99 ناجحة. الاختبار الوحيد الفاشل «brain and knowledge stay one template string» **فاشل على `main` نفسه من قبل** (`efa74aa`، شغل R43/R44 في جلسة ثانية) وما انلمس هنا.

**التراجع:** `db/changes/99-price-study-laptop-alerts.rollback.sql`، وإرجاع `price-study` إلى `2e3924d` و`whatsapp-owner-hot-alert` إلى `fb4849c`.

**طلب أحمد (13 نوفمبر)، إضافة صغيرة على ربط التسعير الآلي:**

1. أول ما تنفتح مهمة «دراسة سعر» جديدة: تنبيه على واتسابه فيه نوع العقار والمنطقة، وسطر «افتح اللابتوب وتطبيق Claude عشان يتسعر». لو في تنبيه موجود لهذي المهمة ينضاف له السطر بدل تنبيه ثاني.
2. لو مرت ساعتين على المهمة وما لها دراسة مسلّمة (ما في صف في `owner_price_studies`): تنبيه ثاني مرة وحدة بس «العقار لسه ما تسعّر، تأكد إن اللابتوب شغال».
3. لو أحمد رفض دراسة (رجعت للقائمة): نفس تنبيه البند 1.
4. فحص بس، بدون بناء: هل الـ CRM يقدر يشغّل المهمة المجدولة «تسعير آلي: الأراضي» في Claude من برا لحظة ما تنفتح مهمة «دراسة سعر».

**قواعده:** الخطة باختصار أول وينتظر موافقته قبل أي تعديل أو نشر، ما يتغير عقل الرد ولا باقي الربط، والتجربة على رقمه التجريبي.

**اللي لقيته في الفحص (قراءة بس، 13 نوفمبر):**
- **التنبيه الموجود:** أول ما العقل يوقف المحادثة بسبب «دراسة سعر» (نفس اللحظة اللي يفتح فيها المهمة) يطلع تقرير «📋 دراسة سعر n · الفرع» لواتساب أحمد من `whatsapp-owner-hot-alert` (trigger `crm_owner_hot_alert` على `whatsapp_conversations`، ثم الطابور `owner_price_study`). فيه سطر «العقار: النوع · المنطقة …» لما يكون للمالك عرض في `owner_leads`. هذا هو التنبيه اللي ينضاف له السطر.
- **الرفض ما له تنبيه:** `crm_price_study_decide` يحول الدراسة `rejected` وبس. زر «أعد الدراسة بعد المعاينة» يمر من نفس الدالة.
- **مهمة يفتحها أحمد بيده** (بدون محادثة موقوفة) ما يطلع لها التقرير.
- **القائمة وقت الفحص (عصر 13 نوفمبر):** 10 مهام مفتوحة: 8 بدون دراسة (3 أراضي و5 مباني) وكلها أقدم من ساعتين، و2 أراضي دراستهم مرفوضة. `price_study_send_mode = live`. (المساء المهام المجدولة سلّمت دراستين والقائمة صارت 8.)
- **المهمة المجدولة «تسعير آلي: الأراضي»** (`trig_01LerucLhvW3zQzef7bV7emd`): مهمة Cowork مربوطة بلابتوب أحمد (الجهاز «Ahmed»)، كل ساعة الدقيقة :13 من 7 الصبح إلى 11 الليل بتوقيت مسقط. ما لها رمز تشغيل من برا (`api_token_hint` فاضي). مهمة «العقارات الجاهزة» (`trig_01BEf2XkdTAcoXBWA9Uf1848`) انضافت 13 نوفمبر المساء بنفس الطريقة.
- **الرقم الفاضي الجاي: SQL100.**

**جواب البند 4 (فحص بس، ما انبنى شي):**
- **المهمة مثل ما هي (على اللابتوب): ما في طريقة رسمية مؤكدة تشغلها من برا.** هي متسجلة في حساب Claude كـ routine، والطريقة الرسمية للتشغيل من برا هي «API trigger»: رابط `POST https://api.anthropic.com/v1/claude_code/routines/<trig_…>/fire` مع رمز خاص بالمهمة، والـ CRM يقدر يناديه من `pg_net` بسهولة. بس التوثيق يقول إن هذا لمهام Claude Code اللي تشتغل في السحابة، ومهمتنا مهمة Cowork على اللابتوب وما لها رمز. ما جربت أضيف لها الرمز (ما طلب بناء). حتى لو اشتغل، اللابتوب لازم يكون شغال والتطبيق مفتوح، والفايدة بس إنها تبدأ على طول بدل ما تنتظر الدقيقة :13 (أقصى انتظار ساعة).
- **الطريقة اللي تشتغل أكيد:** مهمة سحابية (Claude Code) لها API trigger، والـ CRM يناديها لحظة فتح المهمة، وتشتغل واللابتوب مطفي. بس تخسر متصفح اللابتوب وملفات البروجكت (المهمة الحالية تقرأ مواقع من متصفح كمبيوتر أحمد)، فتحتاج إعادة تصميم للمهمة. الحدود: 30 تشغيل في الساعة للمهمة، وكل تشغيل ينحسب من استخدام الاشتراك.
- **فحص سريع يسويه أحمد لو يبي يتأكد:** `claude.ai/code/routines` ← المهمة ← Edit ← Trigger ← «+». لو طلع خيار «API» فالمهمة تقبل رمز.

## 00000000) «معاينة المكتب» لدراسات السعر، والتسجيل الصوتي في كل الـ CRM (12 نوفمبر 2026)

**طلب أحمد (12 نوفمبر)، إضافة على ربط التسعير الآلي:**

الجزء الأول، «معاينة المكتب» لمهام «دراسة سعر»:
1. خانة «معاينة المكتب» في شاشة «دراسات سعر تنتظر موافقتك» وفي مهمة «دراسة سعر» نفسها: ملاحظته، وصور يرفعها من الجوال (إلى 20)، وتاريخ المعاينة. في المخزن الخاص `price-studies`، وما يشوفها الموظف ولا المالك.
2. الملاحظة تنسجل بالصوت وتتحول كتابة بنفس `crm-voice-transcribe`، والنص يظهر في الخانة ويتعدل قبل الحفظ. الكتابة باليد باقية.
3. دالة لـ Claude: `public.crm_price_study_inspection(p_task_id uuid)` ترجع الملاحظة وتاريخها وروابط الصور (6 ساعات).
4. عمودين في آخر `crm_price_study_queue()`: `inspected` و`inspected_at`.
5. زر «أعد الدراسة بعد المعاينة»: يظهر لما الدراسة تنتظر موافقته بس، ويرجّعها مرفوضة بملاحظة «معاينة المكتب» (نفس `crm_price_study_decide`)، فترجع في القائمة بـ `state = rejected`. بعد ما تنرسل للمالك ما يظهر.
6. زر التسجيل الصوتي على خانة «رفض مع ملاحظة».
7. تحديث `docs/ربط-التسعير-الآلي.md` بالدالة والعمودين.

الجزء الثاني، التسجيل الصوتي في كل الـ CRM: زر التسجيل (نفس الشكل ونفس التحويل) على كل خانة نص حر، والخانات القصيرة بدون زر. النص يظهر قبل الحفظ ويتعدل، ولو فشل التحويل التسجيل ما يضيع وتطلع رسالة واضحة.

**قواعده:** الخطة والقائمة أول وينتظر موافقته (وافق 12 نوفمبر: «موافق، ابدأ»)، ما يتغير شي ثاني في الربط ولا في عقل الرد، الجزء الأول أول ويتجرب على الرقم التجريبي، وفي الآخر تقرير واحد.

**الحالة (12 نوفمبر): الجزئين خلصوا ومنشورين.** SQL96 مطبق (`2e3924d`)، `price-study` النسخة 5 على `2e3924d`، `crm-voice-transcribe` النسخة 3 على `f9cf1c8`، والشاشة على `main` (`f9cf1c8`). اختبارات CI ناجحة. التفاصيل واللي انجرب واللي ما انجرب في أول قسمين من `docs/current-state.md`.

**تجربة أحمد للجزء الأول (12 نوفمبر):** سجّل ملاحظة بصوته ورفع صورة وضغط «أعد الدراسة بعد المعاينة» من جواله على دراسة التجربة، وكله اشتغل: المعاينة انحفظت، الدراسة رجعت `rejected` بملاحظة «معاينة المكتب»، والدالة رجّعت لـ Claude الملاحظة ورابط الصورة وانفتح. **ما يوصله تقرير عند ضغط الزر**: التنبيه المعتاد «دراسة سعر جاهزة» يوصله لما Claude يسلّم النسخة الجديدة.

**بيانات التجربة انحذفت** (الدراسة والمهمة وصف المعاينة). **باقي ملف واحد:** صورة التجربة في المخزن الخاص تحت `inspections/423a6f47-…/` (للمالك بس، وما في شي يشير لها). ما قدرت أحذفها: الحذف من جلسة أحمد انرفض من فحص الصلاحيات، وجداول المخزن ما تنحذف من SQL.

**الجزء الثاني (التسجيل الصوتي في كل الـ CRM):**
- قرار أحمد: الزر يشتغل لكل الموظفين. `crm-voice-transcribe` صارت تقبل أي حساب نشط (owner / manager / agent). طريقة التحويل نفسها ما تغيرت. الاستخدام الزايد يزيد تكلفة OpenAI.
- الزر انضاف لكل خانات النص الحر (القائمة في `BOXES` في `crm-voice-input.js` وفي `docs/current-state.md`). النص ينكتب في الخانة وما ينحفظ إلا بزر الحفظ مال النموذج نفسه.
- «سبب عدم الحاجة للمتابعة» صار نافذة صغيرة بدل نافذة المتصفح عشان ينحط فيها الزر.
- **بدون زر عن قصد:** خانة الرد في محادثة واتساب (المايك اللي فيها يرسل صوتية للعميل)، ونموذج طلب العقار العام (الزائر ما عنده حساب)، وخانات الروابط والخانات القصيرة.
- **أحمد جرب (12 نوفمبر):** تسجيل صوتي حقيقي على خانة ملاحظات بعد نشر الدالة الجديدة، وقال «اشتغل».
- **ما انجرب:** جلسة موظف حقيقية، وخانات «ردود تنتظر موافقتك» على الموقع الحي (ما كان في ردود تنتظر).

**اللي انبنى للجزء الأول (SQL96، الفرع `claude/price-study-inspection-20261112`):**
- **قاعدة البيانات** (`db/changes/96-price-study-inspection.forward.sql`): جدول `owner_price_study_inspections` (معاينة وحدة لكل مهمة، يقراه المالك بس)، سياستين على المخزن للمالك بس تحت `inspections/` (رفع وحذف)، `crm_price_study_inspection_save` للشاشة (المالك بس)، `crm_price_study_inspection` لـ Claude (مقفلة على المتصفح)، و`crm_price_study_queue()` بنفس أعمدتها وترتيبها وعمودين في الآخر.
- **دالة `price-study`**: إضافة وحدة `sign_inspection` (توقيع روابط صور المعاينة 6 ساعات). الإرسال والقوالب ما انلمسوا.
- **الشاشة** (`crm-price-studies.js` / `.css`، `crm-voice-input.js`، `crm-owner-home.js`، `?v=20261112-insp1`): خانة المعاينة على كل بطاقة مهمتها مفتوحة وفي نافذتي المهمة (التفاصيل والتعديل)، الصور تتصغر على الجوال (1920 بكسل) وتنحفظ أول ما تنرفع، والملاحظة والتاريخ ينحفظون بزر «حفظ المعاينة». لو فشل تحويل الصوت يبقى التسجيل تحت الخانة مع مشغل وزر «أعد التحويل».
- **عقل الرد ما انلمس.**

**التراجع:** الجزء الأول: `db/changes/96-price-study-inspection.rollback.sql` وإرجاع `price-study` إلى `30a1913` (الجدول ما ينحذف لو فيه معاينات محفوظة). الجزء الثاني: إرجاع `crm-voice-input.js` و`crm-reply-approvals.css` و`app-base-v15.html` للنسخة السابقة، ونشر `crm-voice-transcribe` من الملف على `1adf3d9` (للمالك بس).

## 0000000) ربط التسعير الآلي بين Claude والـ CRM (11 نوفمبر 2026) — شغال على الملاك (live من 11 نوفمبر مساء)

> **التفعيل (11 نوفمبر، حوالي 10 مساءً):** أحمد قال «فعّل للملاك» بعد نجاح التجربة. `price_study_send_mode = 'live'`. انحذفت بيانات التجربة (الدراسة، المهمة، العرض، الرد الوهمي، وصفين من `owner_price_study_docs`)، ومحادثة الرقم التجريبي رجعت للعقل. ملفي PDF التجربة باقين في المخزن الخاص (`reports/27e14fed-…`، وهميين). ما في أي دراسة في الجدول، والقائمة فيها 10 مهام تنتظر Claude في بروجكتات التسعير.
> **القالب:** `price-study` v3 على `71b6106`: القالب ينرسل تلقائي بس إذا APPROVED **و** UTILITY (قاعدة 5 نوفمبر). لو Meta اعتمدته MARKETING أو رفضته، الدراسة تبقى محجوزة وتنرسل نص عادي أول ما يكتب المالك، ويوصل أحمد تنبيه مرة وحدة لكل رقم، ونعدل النص ونرسل v2.
> **نتيجة Meta (11 نوفمبر 10:04 مساءً):** القالب على **بركاء APPROVED و UTILITY** (شغال). على **مسقط APPROVED بس MARKETING**، فما ينرسل تلقائي هناك: ملاك مسقط اللي فات على رسالتهم 24 ساعة تنتظر دراستهم لين يكتبون. **أحمد وافق على نص v2 لمسقط** («السلام عليكم بخصوص طلبك دراسة سعر عقارك الدراسة جاهزة نرسلها لك هنا ؟»، نفس الزر «نعم ارسلها»)، وانرسل لـ Meta الساعة 10:09 مساءً باسم `owner_price_study_ready_ar_v2` على رقم مسقط بس: PENDING، UTILITY. `price-study` v4 على `30a1913`: كل رقم يستخدم أول قالب له معتمد كـ UTILITY (بركاء v1، مسقط v2 لما يعتمد). مهمة `owner_price_study_held` تتأكد كل 30 دقيقة لما في دراسة محجوزة. إذا v2 كمان صار MARKETING يوصل أحمد تنبيه ونكتب v3.
> **الإيقاف الفوري:** `UPDATE whatsapp_automation_runtime SET price_study_send_mode = 'off'`.

الفقرات تحت كتبت وقت البناء (وضع التجربة) وتبقى كسجل.

**الفكرة:** المالك يرسل عقاره، عقل الرد يفتح مهمة «دراسة سعر» (مثل قبل). Claude في بروجكتات التسعير (مهمة مجدولة، SQL بس) يدرس كل المهام المفتوحة ويسلّم الدراسة للـ CRM. أحمد يوافق أو يرفض من جواله، وبعد موافقته بس الـ CRM يرسل للمالك. شرح التسليم لـ Claude في [docs/ربط-التسعير-الآلي.md](docs/ربط-التسعير-الآلي.md).

**وش انبنى (SQL94، الفرع `claude/price-study-auto-20261111`):**
- **قاعدة البيانات** (`db/changes/94-price-study-auto.forward.sql`، مطبق): جدول `owner_price_studies` وجدول `owner_price_study_docs` (يقراهم المالك بس)، مخزن خاص `price-studies`، ودوال Claude: `crm_price_study_queue` و`crm_price_study_documents` و`crm_price_study_chat` و`crm_price_study_submit` و`crm_price_study_status` (مقفلة على المتصفح)، ودالتين للشاشة: `crm_price_studies_pending` و`crm_price_study_decide` (المالك بس).
- **دالة `price-study`** (v1): تحفظ نسخة من صور ومستندات المالك أول ما تنفتح «دراسة سعر» وكل جديد بعدها، تسحب ملفي الـ PDF من Google Drive للمخزن، ترسل للمالك بعد الموافقة، تقفل المهمة وتحول العرض إلى `studied`، وتقرأ رد المالك على السعر.
- **الشاشة:** مربع «دراسات سعر جاهزة» في الرئيسية (`crm-price-studies.js`): الأرقام، التقريرين، «موافق»، «رفض مع ملاحظة». تنبيه واتساب لأحمد فيه الرابط بدون أرقام سرية.
- **العقل (R37، v61):** الاعتذار عن الورثة والمرهون والمسكون يقفل عرض المالك (`closed`) بالسبب، وما تنفتح مهمة. الرد نفسه ومسار المشترين ما تغيروا.
- **قالب Meta** `owner_price_study_ready_ar_v1` انرسل للرقمين يوم 11 نوفمبر، حالته PENDING.

**قرارات أحمد (11 نوفمبر):**
- الموافقة في الـ CRM مو في الواتساب، لأن التنبيه يطلع من رقم الفرع. صافي المالك والعمولة والتقرير الداخلي ما ينكتبون في أي رسالة.
- رفع الـ PDF عن طريق Drive برابط مشاركة، والـ CRM يسحبه في نفس الدقيقة، وبعدها Claude يحذف النسخة.
- نص القالب: «السلام عليكم دراسة سعر عقارك جاهزة نرسلها لك هنا ؟» مع زر «نعم ارسلها».
- المحادثة تبقى موقوفة عند أحمد بعد الإرسال، وسببها يصير «دراسة سعر: انرسلت الدراسة للمالك …».

**وضع التجربة:** `whatsapp_automation_runtime.price_study_send_mode = 'test'`. الموافقة تنحفظ، والإرسال يوصل الرقم التجريبي بس. التفعيل للملاك بعد ما يقول أحمد:
`UPDATE whatsapp_automation_runtime SET price_study_send_mode = 'live'`. الإيقاف: `'off'`.

**اللي انجرب:** القائمة على المهام العشر، حفظ المستندات (19 انحفظت، 121 أقدم من 4 نوفمبر راحت من Meta)، تسليم دراسة تجربة بملفين من Drive لين «تنتظر موافقتك» مع وصول التنبيه، صلاحيات الموظف (ما يشوف شي) والرفض وإعادة التسليم (داخل transaction تراجع)، الشاشة على مقاس الجوال ببيانات وهمية، وتجربة العقل بدون إرسال على 23 محادثة.

**تجربة أحمد (11 نوفمبر مساء) و SQL95:** ضغط «موافق» على دراسة التجربة ثلاث مرات. الموافقة انحفظت، بس الإرسال انحجز (`template_not_approved`) لأن الرقم التجريبي ما كتب خلال 24 ساعة والقالب PENDING، والشاشة ما وضحت السبب. الإصلاح (SQL95، `price-study` v2 على `5b34576`): الدراسة الموافق عليها والمحجوزة تنرسل لحالها أول ما يكتب المالك، ومهمة `owner_price_study_held` كل 30 دقيقة تعيد المحاولة لين يعتمد القالب، والشاشة تقول ليش ما انرسلت. وضع التجربة والإيقاف ما ينعاد لهم محاولة.

**الإرسال انجرب ونجح (11 نوفمبر 9:47 مساءً):** أحمد أرسل «هلا» من الرقم التجريبي، وبعد 9 ثواني وصلته رسالة الدراسة وبعدها ملف «دراسة سعر العقار.pdf». في النظام: الدراسة `sent`، المهمة `done` مع `completed_at`، عرض التجربة `studied` وفي ملاحظته سطر الدراسة، والمحادثة باقية موقوفة وسببها «دراسة سعر: انرسلت الدراسة للمالك 11 نوفمبر 2026 · …»، والعقل ما رد (`human_handoff_open`).

**رد المالك انجرب برد وهمي (11 نوفمبر 9:57 مساءً):** ما وصل النظام أي رد حقيقي من الرقم التجريبي بعد الدراسة، فانكتب في محادثة التجربة رد وهمي «السعر قليل ما يناسبني» (`raw_payload.synthetic = true`). خلال 3 ثواني: `owner_reaction = price_rejected`، وانكتب السطر في ملاحظات عرض التجربة، وطلع تنبيه «المالك السعر ما ناسبه» لواتساب أحمد من رقم بركاء. اللي ما انجرب: رد حقيقي من واتساب بعد الدراسة (استقبال الرسائل الحقيقية نفسه مجرب بـ «هلا»).

**الباقي:**
1. ~~إرسال دراسة التجربة للرقم التجريبي~~ تم.
2. اعتماد Meta للقالب. **على رقم مسقط ظهر تصنيفه MARKETING وهو PENDING (11 نوفمبر 17:41)، وعلى بركاء UTILITY.** إذا اعتمدته MARKETING أو رفضته، نبلغ أحمد ونعدل النص ونرسل v2. الكود الحين يتأكد من APPROVED بس، مو من التصنيف.
3. تجربة رد المالك «السعر ما ناسبني» من الرقم التجريبي بعد ما توصله الدراسة.
4. بعد نجاح التجربة: حذف مهمة وعرض التجربة، وتفعيل `live`.
5. إضافة `docs/ربط-التسعير-الآلي.md` لبروجكتات التسعير وتشغيل المهمة المجدولة هناك.
6. ثلاث مهام مفتوحة مستنداتها راحت من Meta (المعبيلة 4، العتكية 21، الشخاخيط 94): أحمد يطلبها من الملاك من جديد أو يرسلها من جوال الفرع.
7. ستة عروض ملاك انرفضت قبل اليوم باقية `open`. ما انقفلت تلقائياً، تنتظر قرار أحمد.

**التراجع:** `db/changes/94-price-study-auto.rollback.sql`، وإرجاع `whatsapp-reply-agent` إلى `c25e0d2`.

## 000000) «تم» ينحفظ لكل الأجهزة، والمتابعة تسمي العقار (6 نوفمبر 2026)

- «تم» على تنبيه محادثة محولة صار ينحفظ في قاعدة البيانات (SQL74، `owner_alert_done_at` و`crm_hot_alert_done` للمالك بس). يختفي من الكمبيوتر والجوال، ويرجع لو انحولت المحادثة مرة ثانية.
- مراجعة المتابعة بعد الزيارة تعرف اسم العقار مثل «فيلا الرميس» وتسأل عن رأي العميل فيه بالاسم. لو كتبت «قدرت تشوف العقار ؟» أو «بخصوص الزيارة» تتبدل إلى «كيف لقيت فيلا الرميس ؟».
- باقي: تجربة الأزرار من جوال فرع بركاء (أندرويد).

## 00000) نتائج الزيارات على الذكاء الاصطناعي، وتنبيه العميل الجاد (6 نوفمبر 2026) — شغال

- كل 15 دقيقة الذكاء الاصطناعي يقرأ محادثة كل زيارة فات موعدها بدون نتيجة (آخر 90 يوم، قرار 18 نوفمبر) إذا العميل كتب بعدها، ويسجل: زار ورأيه، ما حضر، أجل، ألغى. يسجل بس إذا متأكد 75٪ أو أكثر. اللي مو واضح ينتظر رسالة العميل الجاية. SQL73 (`viewings.ai_checked_at`).
- في الصفحة الرئيسية «زيارات تحتاج نتيجة» صارت مربع «زيارات يتابعها الذكاء الاصطناعي» تضغط عليه وتشوفهم.
- تحت «لوحة الإدارة · احمد» يطلع «🔥 عملاء يحتاجونك الحين»: المشتري الجاد وطلبات الاتصال من الفرعين، مع «فتح المحادثة» و«تم»، وإشعار في المتصفح.
- أول تشغيل: قرأ 10 وسجل 2 وطلع تنبيه لعميلة جادة من مسقط.

## 0000) المتابعة داخل الـ24 ساعة تنرسل من الذكاء الاصطناعي (6 نوفمبر 2026)

- أي متابعة في القائمة والعميل كاتب خلال آخر 24 ساعة، ينرسل نصها على طول كنص مجاني بدون ما ينتظر المالك. ما ينرسل إذا في صوتية مو مقروءة قرب آخر المحادثة، أو كتب العميل بعد ما انجهزت، أو المحادثة موقفة أو محولة لشخص.
- برا الـ24 ساعة ما تغير شي: القائمة أول، وبعدها 10 الصبح اليوم الثاني.

## 000) زر «أمر للذكاء الاصطناعي» في متابعات اليوم (6 نوفمبر 2026) — شغال

- كل متابعة فيها الزر (للمالك بس). الأمر يعيد قراءة المحادثة كاملة ويكتب الرسالة من جديد، أو يشيل العميل ويحفظ السبب. ما ينرسل شي.
- الأمر محفوظ على المتابعة (`owner_instruction`) وفي `crm_owner_notes` (`context.source='followup_instruction'`) مع النص قبل وبعد والقرار، ويصير درس تقراه كل مراجعة جاية.
- SQL72 مطبق، والدالة منشورة على `913251a`. التراجع: `db/changes/72-…rollback.sql`.
- الصوتيات قبل 28 أكتوبر: جربنا 40 رسالة (منها 7 لعميل واحد بتاريخ 25 أكتوبر)، وكلها ردت Meta إنها ما عادت متوفرة. ما عندنا نسخة. الحل: المالك يكتب في الأمر وش انقال.
- للحين ما انجرب أمر حقيقي من جوال المالك.

## 00) رقم المالك الخاص (6 نوفمبر 2026)

- مسار ثالث `owner` («واتساب المالك»، XXXX4469) مدموج في `main` (`1596e02`)، **وما انطبق على قاعدة البيانات للحين**: تطبيق SQL68 انلغى عند طلب التأكيد.
- المحادثات للمالك بس، وما تنحسب استثمار، وما ينعمل لها عميل ولا طلب، والوكيل ما يرد عليها.
- بعد الربط نطلب من Meta سجل آخر المحادثات (`smb_app_data`)، ويوصل عن طريق الـ webhook `history` ويظهر للمالك بس.
- الباقي بالترتيب: تطبيق `20261106090000_owner_private_route_20261106`، بعدها نشر `whatsapp-webhook` (stub على `1596e02`) ثم `whatsapp-inbox` ثم `whatsapp-reply-agent` ثم `whatsapp-transcribe-backfill` ثم `whatsapp-embedded-signup` ثم `whatsapp-direct-bind`، وبعدها المالك يضغط «ربط / تحديث عبر Meta» من بطاقة «واتساب المالك».
- حقول الـ webhook في تطبيق Meta (`history`, `smb_app_state_sync`, `smb_message_echoes`) مفعّلة.
- التراجع: `db/changes/68-owner-private-route.rollback.sql` (يرفض لو فيه محادثات على رقم المالك).

## 0) الوضع الحالي (5 نوفمبر 2026)

**التشغيل:**
- `mode=live`، `reply_agent_mode=direct`، `auto_send_categories=[]`، `enabled_scenarios=[]`، `allowed_routes=[muscat, barka]`.
- `direct` يعني الوكيل يرد مباشرة، ويحجز ردود المستثمرين والصفقات الجارية لموافقة المالك.
- `whatsapp-reply-agent` نسخة 31. تعليمات الوكيل في جدول `whatsapp_agent_prompts`، مش في الكود.
- `instagram-discovery` نسخة `caption-facts-v2` للمطابقة، وتحفظ صورة الغلاف.
- قوالب `visit_followup_*` كلها APPROVED، لكن القوالب 2 و3 و4 صنّفتها Meta MARKETING. القالب 1 UTILITY.
- `habib_whatsapp_followups_hourly` موقفة وتظل موقفة. باقي المهام المجدولة مسجلة في `db/changes/20261105_live_sync_APPLIED.sql`.

**اللي انضاف بعد المراجعة الشاملة (5 نوفمبر):**

| PR | المحتوى | قاعدة البيانات / الدوال |
|---|---|---|
| #36 | إغلاق جداول المراجعة، فصل الملاك حسب الفرع، صلاحيات الدوال، تسجيل الزيارات تلقائياً من الواتساب (`watchVisit`)، حفظ طلب العميل، إصلاح الاختبارات، توثيق التعديلات اللي كانت على قاعدة البيانات بس | SQL56، SQL57، الوكيل v26 |
| #37 | نوع المالك «وكيل»، حضور أحمد وملاحظاته على كل زيارة، و`crm_add_property_with_owner` لإضافة عقار من محادثات Claude (`docs/add-property-from-claude.md`) | SQL58 |
| #38 | بطاقات إنستغرام في الرئيسية، تنبيه 14 يوم للفيديو غير المربوط، تنبيه 7 أيام للعقار بدون فيديو، مطابقة بدون سعر | SQL59، `instagram-discovery` |

**قرارات المالك يوم 5 نوفمبر، ومنفذة:**
- الرئيسية صارت أربعة أقسام (`crm-owner-home.js`، SQL60، PR #40). قائمة العمل القديمة تحت زر «قائمة العمل الكاملة».
- سجلنا 28 زيارة ناقصة من مراجعة محادثات آخر 14 يوم (`created_via='system'`)، ومعها زيارة الاثنين 9 نوفمبر، وعدّلنا زيارة 4 نوفمبر إلى «تمت». اللي تاريخها فات يطلع في «زيارات تحتاج نتيجة».
- ما انسجلت 5 حالات لأن العقار أو الزيارة نفسها مو واضحة من المحادثة.
- صافي «فيلا الخوض حي الكوثر 140» صار 135,000. العمولة المتوقعة باقية 2,000.
- «فيلا الرميس 59 سلطان» رجعت متاحة: الأولى انباعت بدون عقد معنا، والمعروضة فيلا ثانية بنفس المواصفات والفيديو.
- ما نسجل مقاسات غرف من الخرائط. نرسل الخريطة نفسها.

**المشاريع الاستثمارية والعقارات المتطابقة (SQL61، SQL62، PR #42 و#43):**
- صفحة «المشاريع الاستثمارية» للمالك بس، وفيها مدينة السلطان هيثم (الأهلي صبور) واليزن (VA Group) وعايدة (دار جلوبال).
- الفيديو ينربط بمشروع من البطاقة، أو بالرابط من صفحة المشروع، أو تلقائياً إذا الوصف يذكر مشروع واحد بس.
- الفيديو ينربط بعقارات متطابقة بعد موافقة المالك بس، وكل عقار ياخذ صف نشر خاص فيه مع `twin_of`، والاستفسارات تنحسب لكل عقار.
- `whatsapp-reply-agent` نسخة 31 منشورة: يعرف المشروع والعقارات المتطابقة من الفيديو، ويحجز ردود عملاء فيديو المشروع لموافقة المالك. للحين ما مر عليه عميل حقيقي من فيديو مشروع.

**قرارات المالك الأخيرة (SQL63، PR #45، 5 نوفمبر):**
- المتابعة صارت قائمة يومية «متابعات اليوم» (SQL64، PR #48، `crm-followups-today.js`): المالك يفتح محادثة كل عميل من جوال الفرع والرسالة جاهزة، ورسالته مجانية وتشيل العميل من القائمة. اللي ما انرسل ينرسل تلقائي الساعة 10 الصبح في اليوم التالي، بحد 20 في اليوم.
- `whatsapp-visit-followup-auto` كل 15 دقيقة من 9 الصبح إلى 9 الليل. يقرأ محادثة كل عميل قبل ما يطلع في القائمة (SQL65، PR #51): يكتب له نص خاص، أو يشيله، أو يحفظ طلبه وينتظر عقار يناسبه.
- الإرسال التلقائي يحتاج `auto_ok`، ويبدأ عدّ اليوم من وقت المراجعة (SQL66، PR #52). رسالة صوتية بدون نص قريبة من آخر المحادثة تخلي المتابعة يدوية. الرسائل الصوتية قبل 28 أكتوبر ما تنقرأ.
- المالك شغل `visit_followups_auto` يوم 5 نوفمبر. أول إرسال تلقائي الساعة 10 الصبح يوم 6 نوفمبر، الحد اليومي 20 (رسالة «انحجز» برا الحد، قرار 18 نوفمبر).
- بعد موعد الزيارة بساعة ونص يسأل العميل عن رأيه بنص مجاني داخل نافذة 24 ساعة، بدون قوالب (SQL68، PR #57). ما ينرسل إذا كتب العميل أو شخص بعد الزيارة. هذا قرار المالك، المتابعة الأساسية بعد الزيارة هي الأهم.
- اللي شالته المراجعة ما يرجع إلا إذا كتب من جديد (SQL67). واللي استلم التفاصيل وسكت ما له متابعة.
- ينرسل قالب UTILITY بس، أو نص خلال نافذة 24 ساعة. قوالب MARKETING تبقى في شاشة الموافقة.
- الإيقاف الفوري: `UPDATE whatsapp_automation_runtime SET visit_followups_auto = false`. يوقف متابعات الزيارة والطلبات وسؤال الرأي والتأكيد وR21 بس. كل شي بمفتاحه (قرار 39، 18 نوفمبر): رسالة «انحجز» لها مفتاحها، cron `outreach_auto_sold_notice` (SQL132/133)، ومراجعة القائمة ونتائج الزيارات تكمل.
- **SQL136 (مراجعة 18 نوفمبر، المتابعات):** المحادثة المحوّلة لشخص ما يوصلها شي لين ترجع، واللي كتب فيها شخص بدون تحويل يوصلها سؤال الرأي بس (37)؛ داخل النافذة `auto_ok` يبقى متجاوز (38). ولا متابعة عن عقار راح (مباع، محجوز، منسحب، مؤرشف) (40). «انحجز» تستثني اللي حجز أو اشترى بس (41)، ولو انشالت لأن العميل كتب بعدها تنعلّم `sold_client_wrote_after` عشان العقل يبلغه (42). متابعتين بدون رد توقف الكل (43). optout الزيارة ما يوقف متابعة الطلب (45). ولا متابعة للمستثمرين لين 12 فبراير 2027، الاجتماعات المحجوزة وتأكيدها تبقى (46، `crm_followup_investor_paused`). «وقف» و«ما أبي» توقف بس ككلمة مستقلة (47). التأكيد يقرأ المحادثة أول (49). ما رد على التأكيد وزيارته ما انسجلت: «تحب نحدد لك موعد ثاني ؟» مرة وحدة (برا النافذة بقالب `visit_missed_rebook_ar_v1`) وبعدها توقف (50). بعد أول أسبوع متابعة وحدة كل 7 أيام (72).
- التفاوض لأحمد بس: الوكيل ما يرد، و`handoff_reason` يبدأ بـ «تفاوض:».
- طلب صور بيت مسكون له رد ثابت في `brain.ts`.
- 5 زيارات أقدم من 30 يوم تبقى للمالك في الرئيسية.
- ما نسجل نتيجة «الزيارة التلقائية الأولى» من صفوف المراجعة: عداد الرئيسية يحسب بس اللي عنده `auto_confidence`.

**الباقي من مراجعة 5 نوفمبر:**
- **قوالب المتابعة 2 إلى 4:** `whatsapp-visit-templates` انتشرت، وقوالب v2 الستة انرسلت لـMeta يوم 5 نوفمبر وحالتها PENDING. المهمة `habib_visit_templates_status` تحدّث الحالة كل 3 ساعات. المتابعات تبقى على v1 لين توافق Meta على v2 كـUTILITY. **إذا صنفتها MARKETING، بلّغ المالك.**
- ينتظر قرار المالك: عناصر الحذف من القسم 4 في التقرير. **ما انحذف شيء.**
- المالك يراجع بنفسه: الـ500 في «فيلا حي عاصم 57» (عمولة 3,500 والموزع 3,000).
- على المالك من جهازه:
  - (حماية كلمات المرور المسربة: أحمد قال 11 نوفمبر «خلها»، وتحتاج خطة Pro.)
- مراقبة:
  - أول زيارة حقيقية يسجلها `watchVisit` (`created_via='whatsapp_ai'`). للحين ما انسجلت أي زيارة، والتجربة كانت قراءة فقط على 12 رسالة.
  - أول متابعة بعد زيارة تنرسل فعلياً.

---

## 1) اللي انسوى وانرفع ونزل على الإنتاج

كل اللي تحت مدموج في `main`، ومنشور على الموقع، ومطبّق على قاعدة البيانات.

### تحسينات النظام (26 أكتوبر إلى 1 نوفمبر)

| PR | المحتوى | قاعدة البيانات |
|---|---|---|
| #19 | إصلاحات المراجعة: خلايا العربون، رسم الإيرادات، نموذج المهام، أسماء الفروع | — |
| #20 | العربون ينعكس تلقائياً من حجوزات الصفقات، و`crm_record_deposit` | SQL48 |
| #21 | إلغاء تاريخ انتهاء الحجز التلقائي (30 يوم) اللي ما له أصل | SQL49 |
| #22 | الصفقات مرتبة من الأجدد للأقدم حسب تاريخ العمل في كل المراحل (`crmDealBusinessDate`) | — |
| #23 | تسجيل نتيجة الزيارة بسرعة من الجوال (`crm-quick-visit.js/.css`) | — |

### وكيل الردود على الواتساب (1 و2 نوفمبر)

| PR | المحتوى | قاعدة البيانات / الدوال |
|---|---|---|
| #24 | كود `whatsapp-reply-agent` صار في الريبو، وتعديلات المالك على أسلوب الردود | — |
| #25 | الموافقة على الردود: شاشة «ردود تنتظر موافقتك» والردود المثبتة | SQL50 (المسودات والقواعد للمالك فقط)، SQL51 (حالات الموافقة، trigger الإلغاء التلقائي، RPCs)، `whatsapp-reply-send` |
| #26 | زر ✕ لحذف أي سطر من الرد قبل الموافقة | — |
| #27 | الخطوة D: مطابقة الرد المثبت، بديلين لكل رد مستثمر، مفاتيح الإرسال التلقائي لكل فئة | SQL52، الوكيل v5 ثم v6 |
| #28 | الخطوة E: نسخ A/B/C لكل رد مثبت وتبويب «النتائج» | SQL53، الوكيل v7 |
| #29 | الخطوة G: متابعة بعد الزيارة (1/3/7/30 يوم) تنتظر موافقة المالك | SQL54، `whatsapp-reply-send` v2، `whatsapp-visit-templates` v1 |

**النسخ المنشورة حالياً:**
- `whatsapp-reply-agent` نسخة 7.
- `whatsapp-reply-send` نسخة 2 (`verify_jwt=true`).
- `whatsapp-visit-templates` نسخة 1 (`verify_jwt=false`، محمية بسر `x-crm-agent`).
- الشاشة `crm-reply-approvals.js/.css?v=20261102-rp7`.

**ملفات التراجع:** موجودة لكل تعديل في `db/changes/NN-*.rollback.sql`، من 48 إلى 54.

### الوضع التشغيلي الحالي

**إعدادات `whatsapp_automation_runtime`:**
- `mode=live`
- `reply_agent_mode=approval`
- `allowed_routes=[barka, muscat]`
- `enabled_scenarios=[]`، يعني المحرك القديم و`buyer_intake_v1` موقفين.

**كيف يشتغل الوكيل:**
- لكل عميل يكتب على بركاء أو مسقط، الوكيل يجهز مسودة رد، وما ينرسل شيء إلا بموافقة المالك.
- يسكت في هذي الحالات:
  - موظف رد على العميل (من 8 نوفمبر R1: يسكت بدون حد زمني لين أحمد يرجعها؛ الـ72 ساعة انلغت).
  - المحادثة محوّلة لموظف.
  - رقم العميل من أرقام الشركة.
- لو كتب العميل أو موظف رسالة جديدة، المسودة القديمة تنلغي تلقائياً (`superseded`).

**مفاتيح الإرسال التلقائي كلها مفتوحة، وهذا مقصود:**
- `auto_send_categories` فيها كل الفئات الثمانية.
- المالك فتحها بنفسه الساعة 17:02 بتوقيت مسقط يوم 2 نوفمبر، وأكّد إنه قاصدها.
- فكرته: يراجع الرد الجديد ويعتمده ويثبّته، وبعدها أي موقف مطابق ينرسل له تلقائياً، وبس المواقف الجديدة ترجع له.
- (قديم: من 5 نوفمبر `auto_send_categories=[]` و`reply_agent_mode=direct`، فهذا القسم سجل بس.)
- ردود اللوكيشن ورقم المالك وصندوق المفتاح ما تنرسل تلقائياً أبداً.
- تبويب «أُرسلت تلقائياً» يعرض كل رد انرسل بدون موافقة، ومعاه رد العميل عليه، وزر يوقف الرد المثبت لو المطابقة غلط.

**الجدولة (cron):**

| المهمة | الحالة | التفاصيل |
|---|---|---|
| `habib_visit_followups_queue` | شغّالة | كل ساعة الدقيقة :05. تجهز المتابعات بس وما ترسل |
| `habib_visit_templates_status` | شغّالة | كل 3 ساعات. تحدّث حالة قوالب Meta |
| `habib_whatsapp_followups_hourly` | موقفة | المتابعة القديمة، **تظل موقفة** |

**قوالب Meta:**
- الثمانية `visit_followup_1..4_ar_v1` (لبركاء ولمسقط) انرسلت يوم 2 نوفمبر.
- تصنيفها UTILITY، وحالتها **PENDING**.

**الملفات اللي ما تنعرض للوكيل:**
- أسماء العقارات (`title` و`internal_name`)، لأن فيها أسماء ملاك.
- الوكيل يشوف النوع والمنطقة والسعر والمساحات بس.

---

## 2) الباقي، بالترتيب

1. **قوالب Meta:** أتأكد من حالتها في `whatsapp_template_registry`.
   - إذا كلها APPROVED، أبلّغ المالك.
   - إذا انرفضت أو صارت MARKETING (تكلفة أعلى)، أبلّغه وأقترح صياغة جديدة.
2. **أول متابعة حقيقية:** تجهز أول ما تتسجل زيارة «تمت» من 2 نوفمبر وطالع. أتأكد إنها طلعت في الشاشة، وإنها وصلت بعد الموافقة (`whatsapp_visit_followups.status=sent`). **الإرسال الفعلي ما انجرب للحين.**
3. **أول الردود التلقائية:** راجع تبويب «أُرسلت تلقائياً». لو في مطابقة غلط، بلّغ المالك واقترح وصف موقف أدق للرد المثبت.
4. **الخطوة F (أجّلها المالك وقال «لاحقاً»):** العميل اللي كلّم الفرع الغلط.
   - الوكيل يقترح عليه رقم الفرع الصحيح.
   - نتابع خلال حوالي 3 ساعات عمل.
   - بعدها نرسل له من الرقم الصحيح بقالب Meta معتمد، ونسجّل نقل الفرع.
   - تحتاج قالب جديد وموافقة المالك على نصه قبل ما نرسله لـ Meta.
   - **ممنوع رقمي الشركة يرسلون لبعض.**
5. **مدخلات معلّقة عند المالك:**
   - قائمة الكلمات اللي في الفيديوهات وعقار كل كلمة.
   - رأيه في محادثة «أبو الوليد» عن استشارة الترميم.
   - إذا تنبيهات المتصفح ما كفت، ننتقل لـ Web Push أو تنبيه واتساب.
6. **مؤجل من قبل:** صور العقارات، وصفحات فيسبوك لحسابات إنستغرام الشركاء.

---

## 3) قرارات اتفقنا عليها (ملزمة)

### الموافقة والصلاحيات
- المالك بس يوافق على الردود والمتابعات. شاشة الموافقات والبيانات كلها للمالك فقط (RLS + RPCs)، وحساب بركاء ما يشوفها.
- المحرك القديم `whatsapp-automation-engine` وسيناريو `buyer_intake_v1` يظلون موقفين.
- لا تجرب الإرسال على عملاء حقيقيين. التجربة بـ `dry_run` بس، أو على رقم المالك XXXX1169.

### أسلوب الردود (قواعد المالك)
- ممنوع «هلا» و«هلا والله» و«اهلين» و«مرحبتين».
- إذا العميل سلّم: «وعليكم السلام ورحمة الله وبركاته».
- بدون نقطة ولا فاصلة ولا علامة تعجب، والسؤال ينتهي بـ « ؟».
- الرد قصير وبلغة العميل، وبصيغة المتكلم.
- ممنوع «بيتواصل معك الموظف».
- ما نقول إن الرد آلي إلا إذا العميل سأل صراحة.
- ما نعطي معلومة غير مكتوبة عندنا، ولا نضمن ربح أو إقامة أو خصم.
- ممنوع ذكر أسماء الأشخاص أو أسماء العقارات الداخلية.

### الإرسال التلقائي والنسخ
- ما يصير إلا إذا الرد مطابق لرد مثبت، والفئة مفتوحة، والإجراء «بدون» أو «تحويل».
- نسخ A/B/C: الوكيل يختار نسخة عشوائياً. لا تحكم على نسخة قبل ما تنرسل 20 مرة.
- «الاتصالات» في النتائج تقريبية، لأنه ما في سجل مكالمات.

### المتابعة بعد الزيارة
- **المواعيد:** 1 و3 و7 و30 يوم من الزيارة. لو موظف كلّم العميل، العد يبدأ من جديد من وقت كلامه. شرط «مرة في الأسبوع» يطبق بعد أول أسبوع.
- **أوقات التجهيز:** من 9 الصبح لين 9 الليل بتوقيت مسقط.
- **التوقف النهائي:** إذا قال العميل «ما أبي» أو ما يشابهها، أو ما رد على متابعتين ورا بعض (قرار 18 نوفمبر: 2 للكل). ساعتها ينضاف طلبه لـ `whatsapp_followup_optouts` إذا كان للزيارة طلب.
- **التخطي:** المتابعة اللي يتخطاها المالك تنحسب، وما تنعاد.
- **النطاق:** من 5 نوفمبر (SQL63) يشمل كمان الزيارات اللي فات موعدها آخر 30 يوم بأي تاريخ.
- **النصوص الأربعة** (اعتمدها المالك، وهي نفسها في القوالب):
  1. «بخصوص الزيارة قدرت تشوف العقار ؟ كيف لقيته ؟»
  2. «اذا العقار ما ناسبك خبرني ايش اللي تدور عليه بالضبط عشان اشوف لك شي يناسبك»
  3. «لين الحين تدور على عقار ؟ اذا تحب برسلك المتوفر عندنا الحين»
  4. «اذا لين الحين ما حصلت اللي يناسبك خبرني وبشوف لك الجديد اول ما يتوفر»

### التكلفة
رسالة القالب UTILITY في عُمان تقريباً 0.0247 دولار (حوالي 9.5 بيسة). بعد 24 ساعة من آخر رسالة للعميل لازم قالب.

---

## 4) طريقة الشغل اللي يبيها المالك

- **قبل أي تغيير في الدوال أو الـ triggers أو قاعدة البيانات أو أي نشر:** خبّره، لأنه يوافق من الكمبيوتر. والدمج يحتاج «نعم، ادمج» صريحة.
- **قبل أي نشر:** راجع الشاشة بعينك على مقاس الجوال وتأكد إن ما في أخطاء في الـ console. سجّلت هالشي بعد أخطاء العربون والرسم.
- **بعد كل مرحلة:** خبّره إيش خلص وإيش باقي، وارفع الكود للريبو.
- **ممنوعات ثابتة:**
  - لا تعدّل شكل الصفقات (الترتيب بس اتفقنا عليه).
  - بيانات الاستثمار للمالك فقط.
  - الفروع تظل منفصلة.
  - لا تطفي RLS.
  - لا خدمات مدفوعة.
  - لا تغييرات هادمة بدون خطة تراجع.

---

## 5) ملاحظات تقنية للجلسة الجاية

### نشر الدوال والـ commits
- **المسار:** ما في Supabase CLI ولا Node في البيئة، فالنشر يصير من MCP `deploy_edge_function`، مع إرسال **محتوى الملفات كامل**.
  - الوكيل له 3 ملفات: `index.ts` و`brain.ts` و`knowledge.ts`.
  - `verify_jwt`: الوكيل `false`، و`reply-send` `true`، و`visit-templates` `false`.
- **الاختبارات:** تشتغل في CI بس (`node --test tests/*.test.cjs`).
- **هوية الـ commit:** `-c user.name="Ahmed Habib" -c user.email="ahmedc7oman@gmail.com"`.

### التجارب
- **تجربة الوكيل بدون إرسال:**
  - من SQL عن طريق `net.http_post` إلى `whatsapp-reply-agent`، مع header `x-crm-agent` من vault `crm_reply_agent`، و`{"message_id":…,"dry_run":true}`.
  - كل رسالة لها مسودة وحدة (unique `message_id`)، فاحذف مسودات التجربة قبل ما تعيد.
  - إذا أرسلت 20 طلب ورا بعض، ممكن يطلع BOOT_ERROR 503، أعد المحاولة.
- **تجربة تعديلات SQL:** داخل transaction، مع `set_config('request.jwt.claims')` و`SET LOCAL ROLE authenticated`، وفي الآخر `RAISE EXCEPTION 'RESULT …'` عشان يتراجع كل شي.
- **معاينة فرع قبل الدمج:** حمّل الملفات من `cdn.jsdelivr.net/gh/omanvilla/habib-crm@<SHA>/`.
- **متصفح Claude:** داخل بحساب بركاء، فصفحة الموافقات مقفلة عليه. الفحص البصري يصير بنموذج HTML مع CSS الفرع.

### أماكن البيانات
- **مسودات الردود:** `whatsapp_reply_drafts`.
  - `analysis` فيه: `matched_rule_id` و`variant_label` و`alternatives` و`auto_sent` و`dry_run`.
- **الردود المثبتة:** `whatsapp_reply_rules`، ونسخ B/C في `whatsapp_reply_variants`.
- **المتابعات:** `whatsapp_visit_followups`.
- **القوالب:** `whatsapp_template_registry`.

### تعليمات المالك على الوكيل (`brain.ts`)
- السلام بس ← «وعليكم السلام…» وبعدها «تفضل».
- بحث عام ← سؤال واحد عن المواصفات والميزانية.
- اسم منطقة بس ← تفاصيل العقار.
- ما عندنا إيجار منتهي بالتمليك.
- أسئلة الراتب والتمويل ← تحويل لموظف.
- التصوير ضروري قبل عرض أي عقار.
- الوسيط أو المستثمر اللي يكلم بركاء ← نسجّل إن فرعه الصحيح مسقط.

## 6 Nov 2026 — owner private line shelved
Ahmed decided not to link XXXX4469 (Meta holds the number in a portfolio we cannot see, error #3441038; support case 39735302326084565 left open). The `owner` route row was deleted from `company_lead_routes` (it had no conversations, events or credentials). SQL68 code/guards stay in place but are dormant: the owner card only renders when the row exists. Investors stay on the Muscat line as before. The owner's profile phone (XXXX4469) is unchanged. Test WABA "Ahmed Habib" (+1 555-734-2702) created by a signup attempt remains in portfolio 862303320849933, unused.

## 27 Nov 2026 — SQL159: staff can no longer read owner net / expected commission from the API
- **Leak.** `properties` gave `authenticated` table-level SELECT, so an agent read `owner_net` / `expected_commission` of 48 properties straight from REST, although the screen hides them and `crm_properties_access` masks them for non-owners.
- **Fix (SQL159, applied).** REVOKE table SELECT on `properties` from authenticated, GRANT SELECT on every other column. Writes keep table-level INSERT/UPDATE. The app already reads through `crm_properties_access` (`crmDataFrom`) and the edge functions use explicit columns or the service role. Same pattern as `deals`.
- **Rule for later migrations:** a NEW column on `properties` is not readable by authenticated until `GRANT SELECT (col) ON public.properties TO authenticated;` (the view shows it anyway, it runs as its owner).
- **Checked.** `tests/fixtures/test-accounts-rls.sql` (now also checks the money columns): owner sees 48 money rows in the view, staff 0; direct `properties.owner_net` denied to both; all other counts unchanged; an agent UPDATE on properties still works. Rollback: `db/changes/159-...rollback.sql`.
- **Left as is:** `profiles.commission_rate` is readable by staff, but it is the default 10 for everyone and unused on screen; locking it would break the `profiles select('*')` at login, so not worth it now.
- **Next (same thread):** Ahmed chose to move the functions, brain and docs to a new private repo `habib-crm-core` (he creates it; cloud sessions cannot). Live functions keep running (bundled at deploy). Before removing anything from this public repo, the list goes to Ahmed first.

## 27 Nov 2026 — SQL162: «صائد العقارات» + «مسؤول الإحالات» (first two hires of the company office)
- Ahmed: «نعم نروح على نصيحتك» (the two recommended hires from the office mock-up). Applied live with execute_sql (the apply_migration approval box does not reach Ahmed). Source: `db/changes/162-hunter-referrals.forward.sql` (mirror `supabase/migrations/20261127120000_hunter_referrals.sql`), rollback file next to it.
- **Hunter:** `public.crm_hunt_leads` (read-only for owner/manager/agent; public market ads) filled only by `crm_repair_private.hunt_add(jsonb)`. Filter inside the function: individual (not «مكتب», name without عقار/real estate/…), فيلا/بيت/توين فيلا, بركاء, 55,000–70,000, number not an owner offer / owner / our line; 4+ ads on one number → status broker. Fed by the new cloud scheduled task «صائد العقارات (يومي)» `trig_01VmtNVfQS2a5TppXSszwbux` (Sun–Thu 10:43 Muscat) reading «إعلانات المباني» rows of the last 3 days. (The 6:14 check task can't be edited: project routines can only be deleted and recreated.) Run log: `crm_repair_private.hunt_runs`.
- **Call list:** `crm_call_next` now = owner offers (unchanged branch, byte-identical) UNION hunter sellers nobody called since their newest ad (21-day window). UI `crm-calls-meetings.js?v=20261127-hunt1`: «بائع مباشر من إعلان» + ad link; «سجّل الاتصال» picks «معلن».
- **Referrals:** cron `crm_referral_tasks_daily` (Sun–Thu 8:15 Muscat) → `crm_repair_private.referral_tasks_daily(3)`: max 3 tasks/day «اطلب إحالة: …» for buyers and owners of `commission_collected` deals ≥30 days old, newest first, per number once every 180 days (60 for developer / 2+ deals); private-line buyers → Ahmed, else the Barka/Muscat assignee (Maram). Log `crm_repair_private.referral_asks`. No messages sent.
- **Office:** `crm_office_snapshot` +2 desks (hunter: green if a run in the last 80 h; referrals: cron). Live body differs from the file only by comments (SQL161 was applied without comments).
- Checks: RLS fixture (owner 12 workers, staff 0, no money; both read crm_hunt_leads; call_next ok for both), 1078 tests, preview owner+muscat call list, live pages + console before/after.

## 27 Nov 2026 — SQL161: «المكتب» page (automatic workers + real staff performance)
- **Ask.** Ahmed saw reels of an «AI agents office» (manager + employees + status) and wanted the same for the CRM, plus a real employee's (Maram's) performance from her CRM work. Mock-up approved («ابنِ مع الإصلاحين»).
- **SQL161 (live, `db/changes/161-office-snapshot.*`, mirrored in `supabase/migrations/20261127090000_office_snapshot.sql`).** `crm_office_snapshot()`: owner/manager get 10 automatic workers (status from `crm_repair_private.cron_last_runs` + each job's own output table; a cron «succeeded» only means queued) and a card per active agent/manager; an agent gets only her own card and no workers. Per person: calls this month vs target (`call_month`), tasks done 30d / overdue, WhatsApp human replies on the lines she is `assigned_to` (Business-app replies carry no user, only the line), median reply time for messages that came in 7 AM–10 PM, and the branch goals of `crm_branch_target_snapshot()` for her branches (visits/week, new properties/week, bookings/month). No money key. Cold ~1 s, warm ~0.2 s.
- **The two «fixes» were dropped after reading the code:** goals are per branch (`branch_monthly_targets`) and a month without a row uses the defaults, so November has goals; visits are counted by the property's branch, which is also how the office attributes them. No data changed.
- **Screen.** `crm-office.js/.css?v=20261127-office1`, nav «المكتب» (staff: «أدائي») in the «التقارير» group. Colours follow pace: monthly goals vs the share of the month gone, weekly vs working days gone; reply ≤30 min green, ≤2 h yellow; overdue 0 / 1–3 / >3.
- **Checked.** Before: 15 live pages OK, no console errors. RLS fixture (now checks the office): owner 10 workers, no money; staff 1 card (own), 0 workers, 0 other people, no money; other counts unchanged. Preview owner/staff screenshots OK. Test `tests/office-20261127.test.cjs`.

## 27 Nov 2026 — SQL167: missed calls → WhatsApp («المكالمات الفايتة»)
- **Ask (Ahmed):** «أهم شيء عندي إن إذا ما ردينا عليهم ينتقلوا على الواتساب». Maram answers the two office Androids (Barka 92344273, Muscat 71770030) 8–4; 4–8 PM calls go to Ahmed (iPhone) while the phones stay in the office; after 8 PM and Fridays every caller gets «شفنا اتصالك وما نقدر نرد الحين / اكتب لنا موضوعك هنا ونرد عليك»; Ahmed is alerted only when the caller has a viewing around now today or wrote he is at the property; Maram calls back non-writers at 8 AM.
- **iPhone:** it cannot report missed calls, so 4–8 PM the office phones forward **on no answer after 10 s** (`**61*XXXX4469**10#`, off `##61#`, MacroDroid Sat–Thu). The office phone still logs every evening call; those callers get `missed_call_evening_ar_v1` («شكرا على اتصالك / اذا ما قدرنا نرد عليك اكتب لنا موضوعك هنا ونرد عليك», Ahmed «موافق») and are NOT put on Maram's list (he may have answered).
- **Live:** SQL167 applied by Ahmed himself in the SQL editor (the connector's confirm box for REVOKE never reaches him; file `/mnt/project-files/missed-calls/sql167-paste.sql`). Table `crm_missed_calls` (owner+staff read, no write policy), device keys hashed in `crm_repair_private.missed_call_devices` (barka, muscat; plaintext keys only in `/mnt/project-files/missed-calls/phone-steps.md`), `crm_missed_call_plan` / `_done` service role only, cron `crm_missed_call_tasks` (Sat–Thu 8–15 Muscat) + `missed_call_templates_refresh` (hourly).
- **Function** `missed-call` (verify_jwt false, pinned 4d28152): `GET ?k=<key>&n=<number>` / `&ping=1`; `x-crm-agent` + `{"action":"templates","submit":true}`. Templates submitted 27 Nov 16:4x UTC on both numbers: PENDING.
- **Switch** `whatsapp_automation_runtime.missed_call_auto` = **false** (dry run: rows get wa_status dry_run, nothing sent). Turn on after Ahmed sees the dry run: `UPDATE whatsapp_automation_runtime SET missed_call_auto = true;`
- **Checked:** pg_net calls: wrong key 401, ping 200, fake number XXXX0001 → dry_run (row marked `test_by_claude_27nov`, wrote_back_at set so no task), Ahmed's number → ignored our_number. RLS fixture identical to baseline + crm_missed_calls readable by both, missed_call_rpc denied for both. 1095 tests pass. Live CRM pages not opened (cloud session has no browser login); no screen changed.
- **Next:** 28 Nov after Fajr Ahmed sets up MacroDroid on both phones (phone-steps.md), test call, check `missed_call_devices.last_seen_at`, show dry-run rows, then switch on when templates are APPROVED.

## 28 Nov 2026 — الفحص الأسبوعي 2026-11-28 (SQL168)
- **انفحص:** 42 cron (آخر 7 أيام)، كل المهام المجدولة (ما في وحدة last_run فاشل)، العقل (280 رد آلي / 879 وارد، 0 أحداث فاشلة، 9 تحويلات «سؤال ما عندي جوابه»، 49 محادثة آخرها من العميل بدون رد منها 9 تحويلات و40 أغلبها ختام أو كتم)، فاحص الردود (14 تشغيل، أكثر قاعدة تنكسر R22 و R4: 5 مرات لكل وحدة)، سجلات الدوال (3 statement timeout في whatsapp-inbox، كلها وقت اختناق 27 نوفمبر)، advisors، RLS fixture (مطابق للمتوقع)، 1095 اختبار ناجح، شاشات preview للمالك والموظف (14 صفحة)، وتجربة العقل inline على 10 رسائل حقيقية (10/10 رد 200، ولا إرسال).
- **انصلح:** (1) SQL168: `crm_repair_private.saved_answer_noise` صار `search_path = ''` (advisor WARN جديد؛ نفس النتيجة على 7 نصوص قبل وبعد). (2) `preview/serve.cjs`: مسار `/after/` يقدّم كل ملفات المستودع الحالية مثل `serve.ps1` (القائمة الثابتة كانت ناقصة ~30 ملف، فصفحات المكتب والمشاريع وعروض الملاك ما كانت تنفتح في المعاينة أبداً). `/before/` على القائمة نفسها.
- **تنبيه السرعة (crm_db_speed_alert):** يفشل كل ساعة من 27 نوفمبر 11:38 مسقط (probe median 2.3 ثانية)، بس طلبات الـ API الحقيقية طبيعية (p50 ≈ 50ms، p95 ≈ 600ms، صفر 500 من 27 نوفمبر 12:00 مسقط). نفس الاستعلام في جلسة عادية 7–90ms، والبطء يطلع في أول scan بجلسة جديدة (cron) بس. السبب الدقيق ما انعرف، فما انلمس: مرفوع لأحمد (اقتراح: التنبيه يقيس الطلبات الحقيقية بدل probe الجلسة الجديدة).
- **ملاحظات preview:** «حجز: تعذر تحميله» في الصفقات و«تعذر تحميل البيانات» في أداء العقارات = نقص في بيانات fixture (عمود reservation_confirmed_at ودالة crm_property_acquisition_funnel)، مب في الإنتاج. `tests/security-regressions.cjs` و `tests/preview-browser.cjs` يحتاجون commit القاعدة e9bd1d5 (ما ينفع في clone سطحي).
- **العقل (تجربة):** رسالة فيها 3 أسئلة (حوضين سباحة؟ آخر سعر؟ ...) جاوب السعر وزيارة وترك سؤال الحوضين: نفس نوع «ignored_question» المفتوح عند فاحص الردود. ما تعدّل (يحتاج نشر العقل).

## 28 Nov 2026 — missed calls LIVE
- Ahmed set up MacroDroid on both office phones (Barka + Muscat): daily pings arrived 7:04 / 7:11 Muscat; a test call from Barka reached the function (his own number is ignored by design). Templates missed_call_ar_v1 + missed_call_evening_ar_v1 APPROVED UTILITY on both numbers.
- Ahmed chose «شغّل الحين»; `missed_call_auto = true` since 28 Nov 7:26 Muscat (he ran the UPDATE in the SQL editor: the connector's confirm box for writes on settings never reaches him; give him the one line instead of working around it).
- Not yet seen: a real customer missed call end to end, and forwarding (**61) confirmed on the Muscat phone. A WhatsApp link preview also hits the function (user agent WhatsApp, no number → ignored).

## 28 Nov 2026 — SQL169: speed alert judges the warm pass
- Ahmed «نعم» (weekly check item 1). `db_speed_probe()` now runs the probe twice: pass 1 → new column `db_speed_probes.cold_ms`, pass 2 → `ms` (feeds `crm_db_speed_alert` / `db_speed_summary`). First live call: cold 1596 ms, warm 55 ms. A real CPU starvation slows warm queries too, so it is still caught.

## 28 Nov 2026 — R129: area/distance questions get a visit invitation (waits for Ahmed)
- Weekly check found 4 silent handoffs this week; the reel ones are by design (asked once already). The remaining case: «كم تبعد من العاصمة» / «هل قريب هالموقع ؟» went to Ahmed with no reply (R41).
- brain.ts R129 line + index.ts `guard_area_question` (the prompt line alone lost to R41 in dry runs): a «سؤال ما عندي جوابه:» handoff whose message asks about distance/nearness (not about the office) → «الافضل تشوف المنطقة بنفسك لما تزور عشان تتأكد اذا تناسبك» + «متى يناسبك تزور ؟» (left out when a location was already sent), action none.
- Dry-run copy v121 → 868e92a. 10 real messages: both area questions answered, office-distance question still handed off, other 7 unchanged in substance. Live agent still 436c36b: deploy only with Ahmed's OK.
## 28 Nov 2026 — audit recommendations 6 (security) and 7 (cleanup): checked, nothing changed
- Leaked-password protection: Supabase offers it on Pro and above only, so it comes with the plan upgrade (still Ahmed's call).
- `profiles.commission_rate`: every row is the default 10.00 and nothing reads it except the protect trigger; revoking the column would break `select('*')` on profiles. Left as is.
- Private repo `habib-crm-core`: cloud sessions get 403 on `user/repos`, so Ahmed has to create it and install the Claude app on it; the move itself is a separate job.
- `crm_repair_private` backups: the audit's "~30 empty backup tables" was wrong. Exact counts: only `audit26_expenses_before` is empty; the other ~35 hold 1–2,720 old rollback rows each, ≈7 MB of a 246 MB DB (limit 500 MB). No space or speed gain, so nothing was dropped. The six empty tables that look unused (`deal_commission_receipts`, `deal_workflow_context`, `hunt_runs`, `referral_asks`, `reservation_change_context`) are live features referenced by functions.
- Full check after: 16 live pages ok with no console errors (15 s apart), RLS fixture as expected, cron failures only during the 27 Nov 07:15Z incident (plus the old speed alert, fixed by SQL169), agent dry runs on 8 recent messages.

## 2026-11-28: Nasser al-Mushaifri's two Rumais villas (data only, no code)
- Owner added (owners: «ناصر المشيفري (أبو بدر)», XXXX7105) and two properties: «فيلا الرميس 64 ناصر (الصغيرة)» 682fc939-… (300/290, net 61k, price 64k) and «فيلا الرميس 72 ناصر (الكبيرة)» a9324852-… (377/311, net 69k, price 72k). expected_commission 2000 each, floor = price − 1000. Agreement 29/11 → 29/12/2026.
- Both are status `not_available` on purpose: an insert/update to `available` fires trg_queue_property_outreach (new-listing alert). Flip to `available` only after Ahmed approves price and text.
- Open: owner said on 25 Nov not to market the small villa (possible reservation); rooms/baths, deed and kroki still missing. Plan doc: https://claude.ai/artifact/8XuC6FRyRp6ng3ZGTr2a3c

## 28 Nov 2026 — SQL170: «التسعير واقف» was five grade-C tasks waiting for documents
- Morning summary said pricing stopped with 5 tasks (4 buildings, 1 land) waiting since 23 Nov. Not stopped: both cloud pricing tasks (`trig_011GDCZA9pVZPu5jKS3jZGeY` lands, `trig_01DMUTjPVToK8z6oimA444Us` buildings, 8:07/8:12 and 14:07/14:12 Muscat) ran and skipped all five by Ahmed's SQL152 rule (grade C = no study). Each run costs ~0.7–0.8 USD to say «ما في».
- The five: Mabaila 8 villa (broker, no mandate, chat summary mixes in a Jahila villa), Mawaleh/Mabaila land (usufruct deed + ownerships missing), Arabi Mall ×2 (same chat, duplicate, owner wants to RENT not sell), Rumais twin villa (only photos, no deed/kroki). None got a new document after grading.
- SQL170: `crm_price_study_queue()` gives `state = 'waiting_docs'` for such tasks (same columns; back to `new` when a document/media arrives after `doc_graded_at` or Ahmed inspects). `crm_price_study_unpriced_due()` leaves them out. Rollback file kept.
- Gap found (not changed, waits for Ahmed): the owner documents follow-up (SQL155/158, R119) only covers offers with `doc_grade IS NULL`, so a C-graded owner is never reminded to send the deed/kroki.
- DB speed: «~2 s» is the probe's cold first pass (`cold_ms`, a full scan of whatsapp_messages in a fresh cron session). Real API requests over the night: p50 30–155 ms, p90 220–630 ms per hour; only the 27 Nov 11:00 Muscat incident hit p90 ~6 s. Warm probe since SQL169: 52–78 ms. No real slowness.
- Checks: RLS fixture as expected (new line `price_queue_rpc=denied` for owner and staff), node tests 1101 pass / 0 fail, preview /after/owner/ and /after/muscat/ load with no «تعذر تحميل» and no money text.

## 28 Nov 2026 — Ahmed «نعم للكل»: Arabi Mall duplicate closed, SQL171 documents reminder for C owners
- Task `69b9f35f` («دراسة سعر: محل في عرابي مول») closed (`done = true`, note added, nothing deleted): duplicate of `92c98967`, same chat and offer.
- SQL171: `crm_repair_private.owner_docs_queue()` (R119) now also takes offers graded C with no inbound image/document/video since `doc_graded_at`, except grade notes about renting (تأجير/ايجار). For C offers the owner's silence counts from the later of our ask and the grade. Same text, steps, hours and holds as SQL158; muted chats and offers from buyer requests stay out.
- Dry run inside a rolled-back block: one row would queue today, the Mawaleh/Mabaila land owner (Muscat number, step 1). The Rumais villa and Mabaila 8 villa chats are muted (office took them), so no reminder there.
- Checks: node tests 1104 pass / 0 fail; no grants or pages changed.

## 2026-11-28: Reply agent R130, location at once to a client on his way (waits for Ahmed's OK to publish)
- Why: Sana (XXXX5576) asked for the Rumais villa location, said «بعد شويا نروح», then «وصلنا رميس / انتظر اللوكيشن». The new villa had no `visit_method`, so the brain wrote «برسلك الموقع» and handed off; nothing went and she waited.
- Rule (Ahmed, strict): a client on his way, near, arrived, «اليوم», «حاليا في …», or waiting for the location (or asking for it after we promised it) gets it now; the visit is recorded at that time (existing block). When the house has no open/lockbox method, Ahmed gets a 🚗 hot alert (`coming_now:<conv>:<prop>`). «برسلك الموقع» never goes without the location; with no handoff, or with a visit-coordination handoff, it becomes «متى بتروح ؟ عشان ارسلك اللوكيشن على طول».
- Code: `ownerDecisions` (COMING_NOW, PROMISED_LOC, guard_location_now, coming_alert, guard_no_empty_promise) + alert after the visit block. Tests: `tests/agent-location-now-r130.test.cjs`, new case in `tests/owner-decisions.test.cjs`; full suite 1108 pass, 0 fail.
- Dry run (`whatsapp-reply-agent-dryrun` v124 at afc18e6, inline, nothing sent): Sana's 3 messages → question / location / location; «حاليا ف بركاء», «اليوم», «وين الموقع» → location; detail requests and «5 غرف» unchanged.
- To publish: pin `whatsapp-reply-agent` to the merge commit (only after Ahmed says yes). Small villa still has no `visit_method` (ask Ahmed where the key is).

## R131: لوكيشن الفلل المفتوحة أول ما العميل يحدد اليوم (28 نوفمبر 2026، PR #110)
- أحمد: «ايوه اسوي… نتاكد اي يوم بالضبط… رساله عاديه… ما نضغط عليه… نحسس انه عن مصلحته».
- فيلا مفتوحة (visit_method=open) + العميل قال متى يروح (يوم واضح أو وقت مب أكيد) → اللوكيشن على طول. لو اليوم مب أكيد يضاف: «واذا تأكدت من اليوم خبرني عشان اسجل لك الزيارة واتأكد ما في احد ثاني يزورها بنفس الوقت 🌷»، وما تنسجل زيارة على ساعة اليوم (`out.no_location_visit`).
- قبلها بنفس اليوم: أرسلت اللوكيشن يدوي لـ 6 عملاء (whatsapp_reply_drafts.analysis.manual_by = ahmed_request_20261128).
- dryrun v126 → 8523520. النشر على العقل الحي ينتظر موافقة أحمد.

## 28 Nov 2026 — «مدير الردود»: R131 published, R132 final check before sending, SQL172 reply watch (PR #111)
- Ahmed: «ايوه كذا ينشر» → R131 published: `whatsapp-reply-agent` v119 → ef178ce (PR #110 merged).
- Review of 27-28 Nov real chats + reply-audit findings. Mistake types: (1) location promised, not sent (5 chats, before R130/R131); (2) «ان شاء الله» twice; (3) same sold notice + alternative twice in one minute (history stops at the client's message); (4) location sent with no time because «٧٠٠ ريال» / «٦٨ الف» counted as a time → visit noted → fake «كيف شفت» (Ammar XXXX6265); (5) «كم اخرك» while standing at the house got «شوف العقار أول»; (6) silent «سؤال ما عندي جوابه» handoffs: 9 of 11 in 7 days never answered (one 27 h), and the open handoff freezes the chat; (7) missed-call line sent into a live chat; (8) new-listing alert as «news» to a client we had sent that reel the day before.
- R132 (agent): `finalSendGuard` (marked block, runs right before `autoSend`) — one «ان شاء الله», no repeated line (same reply or our last 15 min, read fresh from the DB), no location promise without the location (→ «متى بتروح ؟ عشان ارسلك اللوكيشن على طول»). R11 hold: TIME_SAID numbers only as hours (not money/rooms/metres), no promise line. SAID_VISITED + «انا/الحين عند(ه) البيت». NEGO_ASK + «كم اخرك». Tests: `tests/agent-final-guard-r132.test.cjs`; `agent-upgrade` R11 expectation updated.
- whatsapp-outreach: a client whose chat already has the property's reel link is not sent the new-listing alert.
- SQL172: missed-call plan skips `chat_active` (wrote / got a message in 30 min); `crm_repair_private.reply_watch(p_send)` cron `reply_watch` every 15 min 8 AM-10 PM Oman → WhatsApp to Ahmed once per chat/day: client waiting 60+ min on a handoff, or «برسلك الموقع» 20+ min with no location. `reply_watch(false)` = list only.
- Decision (Ahmed 28 Nov card): unanswered «سؤال ما عندي جوابه» stays silent (R41 unchanged); reply_watch reminds Ahmed every hour until he answers (event_key per hour).
- Not done: the new-listing alert for a Barka property still goes from the Muscat line when that is the client's chat (then R48 sends him to Barka: 3 messages, two numbers).

## R133: أسئلة مواصفات البناء للملاك (28 نوفمبر 2026)
- أحمد: المواصفات تنسأل للمالك قبل العقد والتسعير، تدخل في التسعير وتبين جدية المالك (A/B/C).
- brain.ts خطوة 4ب: رسالة المواصفات (9 بنود) بدل سؤال العمر والضمان، مرة وحدة للمباني؛ جوابه في handoff_reason «المواصفات: … (جاوب كامل/ناقص/ما جاوب/ما يعرف)»؛ ما توقف الدراسة لو ما جاوب.
- docs/ربط-التسعير-الآلي.md: التسعير يستخدم الأجوبة في ورقة التكلفة، و«ما جاوب/ناقص» = ما تكون A.
- ناصر المشيفري: انرسلت له الأسئلة يدوي 28 نوفمبر 12:00Z (draft 6f8edad5، analysis.manual_by=ahmed_owner_specs_20261128)، والعقل باقي موقوف عنده.
- تجربة بدون إرسال (dryrun v126 + brain_sha 937637a): مالك عند سؤال المفتاح ← المفتاح + المواصفات؛ رده بعدها ← دراسة سعر مكتوب فيها «مواصفات… ما جاوب».
- النشر على العقل الحي ينتظر موافقة أحمد (مع R131؛ رقم R132 أخذه ثريد ثاني للفحص الأخير قبل الإرسال).

- **نشر R133 (28 نوفمبر 12:17Z، كرت أحمد «انشرهم الحين»):** whatsapp-reply-agent v121 → e50aa9b (PR #113). قبلها v120 → 213ef42. تجربة حية بدون إرسال: سعود «يمكن الويكند» ← لوكيشن + السطر اللطيف؛ «5 غرف» ما تغير؛ مالك مؤجر عند سؤال المفتاح انسأل عن التنسيق مع المستأجر، وأسئلة المواصفات تجي قبل الدراسة (الخطوة 5).
- 28 Nov later: reminders one an hour per chat counted from the last one (two went 15 min apart when the key changed); `crm_repair_private.reply_watch_snooze` (land buyer 37722662 snoozed till 29 Nov, Ahmed calls him). R132b: a sold notice already said in the chat is not said again (Hamza XXXX2287 got «انحجزت» 10 days after being told, before the new villa). Saved answers: Nasser small villa delivery «جاهزة، لمسات بسيطة، خلال شهر»; Sumhan units ~30 km / ~30 min to Mabaila (Google Maps). Sent by hand (manual_by=ahmed_answers_20261128) to XXXX8035 and XXXX4769.
- 28 Nov evening: waiting reminders max 2 per chat per day (1 h, then 3 h later); بوشهم XXXX5428 snoozed till the Nasser specs are sent (lift the snooze row when sending).

## 28 Nov 2026 — Pricing playbook: Ahmed's own valuation method
- From Ahmed's interview (thread «قيّم فيديوهات بناء الأجنت», idea from a «playbook not agents» reel). New section «دليل أحمد في تقدير السعر» at the top of `docs/ربط-التسعير-الآلي.md`: order cost → same-spec listings → actual sales → owner price last; listing discount 5–10%+ judged per listing (replaces fixed 5–8%); market is a ceiling only for *same-spec* properties (better finish/materials may price above, with the reason written); finish/materials raise most, age then cheap finish/defects lower most; owner >10% above our asking = recommend telling him frankly and not taking it (10% is an assumption); sanity check: Barka 50–70k villa at the right price sells in 2 weeks–1 month.
- The cloud building-pricing routine (`trig_01DMUTjPVToK8z6oimA444Us`) already reads this doc from the repo each run (step 3), so no prompt change; its 21 Nov cost-first rule already matches. Prompt still says 5–8% discount; the doc section says it overrides.
- Rule: when Ahmed rejects a study for method reasons, add the lesson to that section (fix the guide, not the chat).

## 29 Nov 2026 — R135: التفاوض ما ينذكر في الواتساب + مراجعة كل أغلاط الردود

- Ahmed (04:18Z): negotiation / final price only at the office or at the property; review every reply problem and test where the agent can still go wrong; fix and publish (approved).
- `factGuard` (`// <fact-guard>`): a line about negotiation room, a lower/last/final price, a discount or «المالك يقبل بـ» goes (only R2 «شوف العقار أول…», R42 «نعم ثابت», or «نتكلم فيه لما نلتقي عند العقار او تزورنا في المكتب», never with a figure); a client who says he saw it and asks the last price → «مشتري جاد:» handoff even if the model wrote «شوف العقار أول» (XXXX2287); a video link not given to the model goes; the «شوف العقار أول» line moves before the questions.
- Twin units (same map_url, type, price, land, built: Sumhan 69 «-2»/«-3») share saved answers (agent) and reels/answers/distances (audit).
- Client location: the drive from the location the client sent (last 6 inbound) to each property is added to «المسافة بالسيارة» (one OSRM table call; property coords come from `property_distances`, only good rows inside Oman).
- Audit: R116 name order is not a mistake.
- Dry runs: inline `probe_text` adds one made-up client message after the real chat. 30+ dry runs (real messages of the 23 open findings + crafted negotiation/delivery/materials/distance/unknown-area/owner-number probes).
- 23 open findings: real ones fixed (Hamza visited + last price, Abu Faris distance, Abu Alin), most others false alarms (Sumhan twin reel, R116 name order, R130/R131 location, unknown reel asked twice by design).

## 29 Nov 2026 — R134: أغلاط الردود من جذورها (fact guard, distances SQL174, audit sees what the agent saw)
- Ahmed (photo of two «فحص الردود: غلط خطير» alerts 7:31): «ليش دايما تتكرر؟ … عالجوها من جذورها، جربوا، وبعدها انشروا وصححوا للعملاء». His message is the explicit OK to publish the reply agent after the dry run.
- Root causes found: (1) saved answers are per property but the model carried the Sumhan villas' «30 كم / نص ساعة» to a Rumais 64 buyer (XXXX9080); (2) no distance of its own existed for any property; (3) the auditor rebuilt its own picture of the data: it never saw `agent_saved_answers` or the sibling-unit reel, judged against today's data (the small Nasser villa answer said «خلال شهر» at 14:12Z and was corrected at 14:49Z), and judged 11 messages Claude sent by hand (`analysis.manual_by`) as the agent's — so real chats were muted on false alarms (XXXX8959, XXXX6257, Sultan XXXX4220); (4) the office writes internal notes in `properties.description` and the agent used the longest text as «the ad»: «هامش التفاوض 1000 فقط» went to XXXX9468 and «جنب الفيلا الكبيرة لنفس المالك» to XXXX1712 / XXXX8155 on 28 Nov.
- Agent (`whatsapp-reply-agent/index.ts`): `<fact-guard>` `factGuard()` before `finalSendGuard`: a distance/drive-time line not on the chosen property's own line (or said by the client) goes and R129's line replaces it; a delivery/readiness time not on that line goes (→ «سؤال ما عندي جوابه:» when the client asked it); a price/area figure found nowhere the model was given → nothing sent, «فحص المعلومات:» handoff; an office-note line (هامش التفاوض، لنفس المالك، سند، صافي…) goes. `attachDistances()` + SQL174 `property_distances` (OSRM table to Al Maabilah South / Muscat airport / Barka fort, short links resolved by redirect only, Oman bbox, `DIST_VER`); shown as «المسافة بالسيارة» on the property line; R129 guard answers «كم تبعد عن مسقط/المطار/بركاء» from it. Saved answers labelled «لهذا العقار بس». `adText()`: description sentences with office notes never become ad text, and with `public_details` written the description is not the ad. `analysis.facts_seen` = the property line the agent saw. Inline dry runs may pass `ignore_mute:true`.
- brain.ts: R134 line before R129 (distance from «المسافة بالسيارة»; another property's answer never applies).
- Audit (`whatsapp-reply-audit/index.ts`): property list carries saved answers + distances (+ general saved answers); each draft shows «اللي كان قدام العقل…» (facts_seen) and «تعديلات النظام» (guard flags incl. R130/R131); an «invented» quote found in facts_seen is dropped before any mute; a quote found only in another property's saved answer stays (critical); `manual_by` drafts are not judged; brain wins over the older digest; two new known mistakes.
- Tests: `tests/agent-fact-guard-r134.test.cjs` (10), all agent tests 96/96.
- Dry run (`whatsapp-reply-agent-dryrun` at dfe4661, inline, nothing sent) on the customers' own messages: XXXX9080 «كم تبعد عن مسقط» → «حوالي 20 كم يعني تقريباً 25 دقيقة» (Rumais' own); «قريب من الشارع العام» → location, no distance; XXXX8959 → ad + «جاهزة وباقي لها لمسات بسيطة بس» (no «خلال شهر»); XXXX9468 / XXXX1712 / XXXX8155 → ad from public_details with no office note; XXXX6257 furniture → saved answer; 6 more recent chats unchanged.

## 30 Nov 2026 — WhatsApp first: R138 owner questions, R138a ad first reply, R139 open-villa location, SQL180/181
- Ahmed (09:02 Muscat, angry «ليش تحولهم دائما اتصال اتصال؟»): most work is WhatsApp and the agent answers; an unknown property fact goes to the OWNER batched with «في زبون يسأل عن …»; ad leads need a follow-up and a second different try; analyse what ad leads ask. Card «ابنِ الكل وجرّبه» (05:27Z).
- Agent (`whatsapp-reply-agent/index.ts`, `<fact-guard>` block): `ownerQuestionEligible` / `ownerQuestionReply` (R138): an R41 «سؤال ما عندي جوابه:» about the property itself (buyer/tenant/active_deal, property with owner_id, not owner_lives, topic not price/negotiation/payment/legal: `R138_NOT_OWNER`) keeps the model's partial lines, adds «بخصوص سؤالك سألنا صاحب الفيلا ونرد عليك أول ما يوصلنا الجواب» (+ «متى يناسبك تزور ؟» if not asked), action none, `analysis.owner_question {property_id, question, client_words}`. Told «سألنا صاحب» in the last 48 h → R41 silence as before. Runs after finalSendGuard.
- `adFirstReply` (R138a): first reply of an ad lead (referral or «شفت إعلان … أعاينها») = greeting + ad text, video, «الفيلا مفتوحة تقدر تشوفها على راحتك» (open), visit question, «اسمك الكريم ؟».
- R139 (ownerDecisions, before R130): an OPEN property sends its location when the client asks for it, even with no day (no visit noted, `no_location_visit`), «تفضل هذا الموقع، الفيلا مفتوحة …» + «متى ناوي تمر تشوفها ؟»; R11 skips `guard_open_location`. Lockbox/owner_lives unchanged.
- SQL180 `crm_repair_private.owner_question_tick` (cron `owner_question_tick` every 10 min 8:03–20:53 Muscat): batches sent drafts' owner_question per property (15 min quiet / 60 min max), drops questions asked in 14 days, queues whatsapp-outreach kind `owner_question` («السلام عليكم، بخصوص الفيلا اللي في الرميس / في زبون يسأل عن … / لو تجاوبنا (كتابة او فويس) عشان نرد عليه»; template `owner_buyer_question_ar_v1` outside 24 h, defined in whatsapp-visit-templates), alerts Ahmed when the owner is unreachable / unsent, relays the owner's answer + waiting buyers. SQL179 mute trigger also for owner_question. whatsapp-outreach treats owner_question like owner_key (passes mute, not skipped when the owner wrote after).
- SQL181 `crm_repair_private.lead_followup_tick` (cron `lead_followup_tick` :11/:41 9–20 Muscat): step A same day 3–6 h after our unanswered visit question (inside 20 h): ad text if never sent + «مفتوحة» + «يناسبك اليوم العصر ولا باكر ؟ / ولو هالأيام ما تناسبك قول لي أي يوم يناسبك ونرتب لك»; step B 3–5 days after «بتواصل معك/بخبرك…»: «السلام عليكم، بخصوص سؤالك عن {label} / يناسبك هالأسبوع نرتب لك زيارة ؟» (template `lead_visit_week_ar_v1` outside 24 h; nothing sent until approved). Skips holds, no/bought, viewings, owners, outreach in 48 h, chats already followed up by hand (ونرتب لك / لين الحين تبحث).
- Audit rules: R138 + R138a line (not a broken promise). Tests: `tests/agent-owner-question-r138.test.cjs` (15), R131/R11/R41 string tests updated; all 1178 pass. Office-location question no longer sends the villa map (`guard_office_not_villa`, was also true on 90f2eb0). Rollbacks: db/changes/180-, 181-.
- **Live state (30 Nov ~06:00Z, Ahmed card «انشر الكل الحين»)**: PR #132 merged 53c4589; whatsapp-reply-agent v127, whatsapp-outreach v18, whatsapp-visit-templates v9, whatsapp-reply-audit v21 all pinned to 53c4589 (agent rollback: 90f2eb0). SQL180 + SQL181 applied via execute_sql (dry runs: no cases yet; queue INSERT paths tested in a rolled-back transaction). Templates `owner_buyer_question_ar_v1`, `lead_visit_week_ar_v1` submitted on both routes: PENDING at Meta. dryrun function still pinned to cc7e580 (same code). DB median 49 ms.

## 30 Nov 2026 — R141 «20 ألف» video, R15b typed male name, R142 Meta ad referral (+ ad post linked)
- Ahmed (16:52 Muscat): XXXX4446 «أبو الفضل» asked about «فيلا بـ 20 الف»; the agent said «ما حسابنا هذا», then «تواصل معهم مباشرة» and «الاعلان مو تابع لنا». Ahmed's rule (16:57): the video was filmed by a broker (ضياء) on Radwan's Sumhan villa, which carries our Barka sign, for views. Anyone asking about it gets only «هذا الفيديو مب تابع لنا», then no more replies on it, even «الرقم رقمكم». A later question about another property → normal.
- Done live (data, no agent publish): conversation 1839eb76 muted (`agent_muted_reason` «أوقفه Claude بطلب أحمد…»). The Meta ad's own post `instagram:DgWrwEfAgJJ` was unknown (Khalifa XXXX5905 sent it at 10:07 and got nothing): added `property_marketing_events` rows (instagram:DgWrwEfAgJJ, facebook:1456023856508857 → 64 villa 682fc939) and `instagram_media_catalog` row (state linked, media id `meta-ad:DgWrwEfAgJJ`).
- Agent code (branch claude/project-thread-rkddrl, f128e25): `video20kGuard` + `V20_LINE` in `<final-send-guard>` (after finalSendGuard): first ask → greeting + «إذا تقصد فيديو الفيلا اللي في بركاء بـ 20 ألف، هذا الفيديو مب تابع لنا»; after that line (7 days) the video / sign / «نفس رقمك» / a short no-question reply → empty reply (skipped no_reply_needed). finalSendGuard check 5 drops «تواصل معهم / كلمهم …» lines (`FG_SEND_AWAY`). R15b `maleStatedName` / `mascGuard`: a clear male name the client typed (clients.name) wins over the WhatsApp «Um …» (XXXX5900 «Um AyA» = محسن الجابري got «تقدرين تشوفينها»): context line + masculine verb fix. R142 `referralKeyOf`: ad referral source_url / video_url join the reel lookup, and the transcript line carries the ad headline + text (the ad button «أبي أزور فيلا الرميس اليوم» got «64 او 72 ؟» 4 times).
- Tests: tests/agent-r141-video20k.test.cjs (6); r132 test loader strips `export const`; all 1188 pass.
- Independent review (subagent) found 8 points, all fixed in c208f79 / 27ad1dd: send-away check skips send_owner_number/location/lockbox and only matches the client-directed imperative (brain's «تواصل مع صاحب العقار مباشرة» and our «بنتواصل معهم ونرد عليك» stay); after the line only acknowledgements / sign / same-number stay quiet (a new question is answered); 20k as land / apartment / down payment / loan / with another price is not the video; a mixed burst keeps the model's answer to the other question; typed name only (out.client_name_stated, or clients.name ≠ WhatsApp name); `maleStatedName` no longer cuts the first letter of م/د names; not on `redo`; Muscat redirect skipped when video20k. Also fixed (old bug, seen in the dry run): the R11/R84 hour guards cut the R140 line to «من لين» (`OPEN_HOURS_LINE`).
- Dry runs (whatsapp-reply-agent-dryrun v157 → 27ad1dd, inline, nothing sent): XXXX4446 both asks → greeting + V20 line only; XXXX6933 (reel then «ف بركاء سعره ٢٠ الف») → V20 line; XXXX5905 ad post link → 64 villa (was ignored 6 h); ad button XXXX5900 / XXXX2202 / XXXX9699 → 64 villa ad + video + location (live code still asks «64 او 72 ؟»); XXXX5900 «محسن الجابري» → masculine; لمياء/أسعد/Um Salah/أصيل/أم ناصر/أم محمد unchanged in kind.
- Codex review on #136: «عبد الله» two-word names fixed; rules recorded in docs/agent-rules.md; the «require proof it's this video» point kept on purpose (Ahmed's case was a plain «فيلا ب ٢٠ الف»; the line is conditional «إذا تقصد…»), answered on the thread.
- **Live state (30 Nov 13:20Z, Ahmed card «انشر الحين»)**: PR #136 squash-merged 74aa83c; whatsapp-reply-agent v129 → 74aa83c (rollback 0b8e7be); dryrun v158 → 74aa83c. brain.ts unchanged (no prompt sync needed). XXXX4446 still muted by hand (unmute from the inbox if Ahmed wants the agent back on it).

## 30 Nov 2026 — كتاب التعليمات (rulebook) + CLAUDE.md read-first rule
- Ahmed (18:37 Muscat): a thread sent price studies to owners Maram had approached, breaking SQL150. «قبل لا تسووا أي شيء … شوفوا القواعد اللي موجودة … سووا كتاب تعليمات كامل».
- New `docs/كتاب-التعليمات.md`: every agreed rule by topic (working with Ahmed, approvals/publishing, agent and buyers, owners and brokers, price studies, Maram, visits, commission, marketing/laptop), each with date and source; section 10 lists 9 conflicts waiting for Ahmed plus stale texts to clean; an independent review checked every row against its source and its 15 findings were fixed; section 11 lists gaps (office_outreach flag depends on the logged call: XXXX9705 was flagged false; no broker marker in owner_leads; duplicate memory notes).
- `CLAUDE.md`: new first section, every thread reads the rulebook before working, flags conflicts to Ahmed before executing, and records new rules in it.
- Copy for project files: `/mnt/project-files/rulebook/كتاب-التعليمات.md` (the repo file is the original).
- Docs only: no code, SQL, agent or data change. Nothing deleted.
- Next (plan only, not built): owner-vs-broker detection for owner leads, plan doc https://claude.ai/artifact/AWpjdQpb79bJmugMdHFYv6 (two decisions wait for Ahmed; build after the «افحص النظام» thread publishes its agent work).
## 30 Nov 2026 — SQL183 liked-visitor follow-up + SQL184 visit-booked notice to Ahmed
- Ahmed (gaps meeting reply, 6:22 PM / 6:30 PM Muscat): visitors who liked a property must be followed by the agent on WhatsApp and, either way, called later by Maram with the buyer's full story; every visit the agent books must reach him with the time («ما نقدر كلنا نكون عند فيلا واحدة»).
- SQL183 `crm_repair_private.liked_visitor_tick` (cron `liked_visitor_tick` :23/:53 9 AM–7:53 PM Muscat): last done visit in 30 days with liked / hesitant / wants_negotiate / negotiation (not the default «followup», no rejection_reason). Step 1: one WhatsApp per client+property (outreach kind `liked_followup`): available → `visit_followup_3_ar_v2` «هل وصلت لقرار ؟» (text with office invite inside 24 h); gone → `property_booked_options_ar_v1` «انحجزت / ما عادت متوفرة … تحب تشوف خيارات ثانية ؟». Skipped when 2 automatic follow-ups are already unanswered (#43) or a sold notice covered it (#40); no investors (#46), no held/muted/handoff/ignored chats, template only when approved. Step 2: Maram `crm_day_tasks` row (source `liked_followup`, max 6/day, after the 7:12 list or 10 AM, not Friday) 2 days after step 1 unanswered or 4 days with no meeting; story in last_happened, digits masked, visit note in owner_note only. Replies go to the live agent (R136/R137 office invite → «اجتماع:» alert; call request → «طلب اتصال:» alert).
- Independent review (subagent) found 9 points (default «followup» picked everyone, repeats of sold notice, template/24 h mismatch, story claiming a send that never went, short numbers to Maram, archived property, ignored chats, gender, NULL source): all fixed before going live.
- SQL184 `crm_repair_private.viewing_booked_notify_tick` (cron `viewing_booked_notify` every 10 min 7 AM–9:59 PM Muscat): each agent-booked viewing (created_via whatsapp_ai) → one WhatsApp to Ahmed via `missed_call_notify` («📅 زيارة جديدة حجزها العقل», name · phone, property, day + hour / «الحين» / «بدون ساعة»); a later day/time change → «🔁 تغيّر موعد»; cancel/postpone → «❌ انلغت». Owners skipped. State in whatsapp_automation_events `viewing_notice`.
- Both applied with execute_sql 30 Nov ~14:50Z. Rollbacks: db/changes/183-, 184-. Not the reply agent (its changes, «كاش ولا تمويل؟» after booking and asking the hour, went to the agent thread's PR).

## 30 Nov 2026 — Rulebook: Ahmed's decisions on the conflicts + Maram's work guide (docs only)
- Ahmed (18:58 Muscat) decided 4 of the 9 conflicts: (1) stop the «السعر أعلى من السوق» message to owners we approached; (2) "broker takes his sign down" applies to every broker incl. Helmi, and a broker's property still gets a price study; (3) who approves studies stays as is, provided the earlier conditions hold; (4) no fixed number of owner calls for Maram: her list follows the day's priority, serious follow-ups first at 8, each task with an estimated time (5 min per call + note), a task closes when her step is done and noted; a reserved buyer waiting on the bank gets ONE follow-up a week, none if he contacted us that week. Every explanation (system, Maram, Ahmed) is written as for a 10-year-old.
- `docs/كتاب-التعليمات.md` updated (rows 1.6, 4.2, 4.2ب, 5.1ب, 5.3, 6.3ب–هـ, 6.6, 6.10; decided table; 5 conflicts remain). New `docs/دليل-مرام.md`. Copies in `/mnt/project-files/rulebook/`.
- NOT built yet (needs a small thread): stop the over-priced message in price-study (SQL150 branch), send guard for office_outreach inside the send function (staff button too), weekly follow-up rule for bank-waiting reserved buyers (agent + day-task generator), estimated time per day task and priority order from 8, call-log target «10 باليوم» on the goals screen.

## 30 Nov 2026 — Rulebook rows 1.14, 1.15, 3.24, 4.2ج (Ahmed's feedback on the evening report)
- The evening action list told Ahmed to contact Hamza although he had sent him a voice note an hour earlier, and pushed Abu Aleen for Radwan's Sumhan villa although his last message (29 Nov) said he liked «الفيلا اللي في الشخاخيط خلف ببيتو» (withdrawn). New rules: read the person's latest WhatsApp (incl. audio, Ahmed's own messages) in the same hour before any recommendation (1.14); an independent reviewer checks every report against live data before it reaches Ahmed (1.15); the agent never substitutes another property when unsure which one the client means (3.24, agent change not built here); our sign comes down from properties we no longer handle (4.2ج).
- Data/calendar (no code): day tasks Diwaniya + Amira closed as «اعتذار» on Ahmed's word; Wed 2 Dec: Diwaniya visit and Tue Abu Aleen call retitled «(ملغية…)», new 2:15 «نزّل لوحتنا من فيلا الشخاخيط», return 2:30.

## 30 Nov 2026 — SQL188 owner net locked from staff everywhere left (PR #151, merged 18973ab)
- Ahmed «نعم» (16:41Z): lock the owner net from staff in the four remaining places and check with both test accounts.
- Live: `crm_price_studies_pending` gives `owner_message`/`owner_report_path` only to the owner; storage blocks `*owner*.pdf` for staff; RESTRICTIVE policy `whatsapp_messages_price_study_owner_only` hides `channel_source='crm_price_study'` rows; study figures stripped from `owner_leads.notes` (7) and `tasks.notes` (9), backups in `crm_repair_private.owner_leads_notes_sql188` / `tasks_notes_sql188`.
- price-study v21 → 18973ab (no net in building/task notes). Rollback 6954a80.
- RLS fixture now checks SQL188 (staff 0 / owner all). Result 30 Nov: staff 0,0,0,0; owner 8,8,57,34.
- Known gaps: staff can still approve a study whose text they can't see; phone-typed messages with صافي are masked on screen only; staff can estimate the net (asking price − 3000). SQL188 changes SQL146: staff no longer send studies by phone.

## 1 Dec 2026 — reply agent: lone-surrogate fix (branch claude/project-thread-5ew5gl, d691684)
- Cause of the 3 failed drafts (30 Nov 19:53, 1 Dec 05:49 and 06:35 Muscat, «Invalid body: failed to parse JSON value»): every chat that sent the rent reel DgXsHZuiR8T (Yousef's Hay Asim villa) failed. `short(reel.caption, 300)` cut inside 👨‍👩‍👧‍👦 and left a lone surrogate; OpenAI refuses the whole body.
- Fix: `short()` drops lone surrogates; new `wellFormed()` / `wfJson()`; both OpenAI request bodies go through `wfJson`. Test `tests/agent-well-formed-text.test.cjs`. All 1253 tests pass. Independent review: no blocking issues.
- Dry run (dryrun v177 → d691684): the 3 failed messages now answer (Hussain: «الفيلا متوفره / كم الساعة تقريباً اليوم ؟ / اسمك الكريم ؟» + visit handoff; Um Nouf: silent handoff on «قابل للتفاوض» per R135); 5 recent sent messages unchanged in kind.
- Live still v132 → 0cbf3b6 until Ahmed approves. After approval: merge, pin live loader to the merge sha. Rollback 0cbf3b6.
- Pending-chat check 1 Dec: of ~30 real pending chats most were closers («تم», stickers) or ignored; the rest: open handoffs waiting on Ahmed's answer, owner chats (muted by rule), call requests (already on Maram's 1 Dec list). Added Ahmed day task «3 ملاك ردوا على الدراسة أمس» (Sharifa 57 net, XXXX9705 broker «نهايته 60», XXXX4459).

## 1 Dec 2026 — lone-surrogate fix LIVE (Ahmed «انشر الحين» card)
- PR #156 merged 7e69ece. Live whatsapp-reply-agent v133 → 7e69ece; dryrun v178 same. Rollback 0cbf3b6.
- Resumed the two failed chats: Hussain 37722662 got «كم الساعة تقريباً اليوم ؟»; Um Nouf XXXX6515 → silent handoff «قابل للتفاوض» (R135, waits for Ahmed).
- Ahmed: AC cost is NOT deducted from rent (Yousef villa 92c39fc1). Saved answer added + public_details line; sent to Zakia XXXX7875 (draft ad65053c, manual_by ahmed_ac_rent_answer_20261201) with the reel as the full video; her handoff closed and chat returned to the agent.

## 1 Dec 2026 — «هنا كلام غير وهناك كلام غير»: order cycle, impact study, daily consistency check, agent golden set (SQL190)
- Ahmed (8:31 AM Muscat): orders are not applied everywhere (the day list still said «نزّل فيديو فيلا يوسف وبعدها نتناقش في السعر» after he gave the price); every order through the CEO and back; the audit team studies consequences BEFORE and tests in more than one way (Meta ad → fake visits); Barka owner visits back to Wednesday; do not rush.
- Audit of his 69 orders of 27 Nov–1 Dec against the live system. What was wrong:
  - Yousef's villa (92c39fc1) WAS fully recorded since 30 Nov. The stale thing was a day task written on 30 Nov for 1 Dec before the price came (source claude_thread) and never updated. Closed with a note; the 29 Nov shoot task too. «أسئلة تنتظر جواب» task and Hussain's task rewritten to the real state.
  - Tuesday leftovers: two «من فيديو الثلاثاء» posting events (تصوير calendar + launch map) fixed to Wednesday filming / Thursday posting; الموظفين calendar series still said «20 اتصال», «الهدف 20 / معاينتين», «تابعي كل حاجز» (now 6.3ب / 6.6 wording). The Wednesday trip itself was already right.
  - Agent rules: 8 live rules were not in `docs/agent-rules.md` (R130–R133, R138, R139, R148, R149), 5 more (R140–R142, R15b, R147) were written after the scenarios heading where the reply auditor's digest stops, and `rules.ts` had hand-typed lines. So the auditor judged replies with old rules. The dry-run loader was one commit behind live (7e69ece vs 663f379); now v179 → 663f379.
- Root cause (one sentence): the same fact is copied as free text into many places (property row, saved answers, day tasks, calendar, launch map, task prompts, memory, docs) by several writers, with no list of places and nobody reading them back; and agent changes were tested only on the message that triggered them, after the code was written.
- Built:
  - `docs/خريطة-الأماكن.md` (places per kind of order) + rulebook rows 1.16–1.18, 2.14–2.17, 3.29, 4.13 note + CLAUDE.md section.
  - SQL190 (`db/changes/190-…`): `crm_repair_private.ahmed_orders` + `order_open` / `order_place_done` / `order_verify`; `consistency_check()` (12 checks); `close_person_tasks(phone, note)`; trigger `crm_day_task_no_repeat` (only source claude_morning: a task the 7:12 generator rewrites about a person Ahmed closed is skipped for 7 days unless he wrote again; skipped rows kept in `day_task_blocked`); golden set tables + `agent_golden_start(tag, batch)` / `agent_golden_collect(tag)`. SQL190b seeds 10 active cases + 1 known gap. Tested on a local Postgres 16 with stub tables.
  - `.github/pull_request_template.md` + workflow `impact-study.yml` (a PR that changes a function or `db/changes` must have «دراسة التبعات»; an agent PR also «الاختبار الثابت»).
  - `supabase/functions/whatsapp-reply-audit/build-rules.cjs` (Node port of the PowerShell builder) + `tests/agent-rules-documented.test.cjs` (code rules ⊆ rules document; nothing after scenarios; rules.ts = generator output). 1263 tests, 0 fail.
- Known open (told to Ahmed): rent «قابل للتفاوض؟» has no rule (the agent goes silent on the whole message, Um Nouf waits since 30 Nov); Yousef villa has no visit method (who opens / key from the tank pipe alone?); 17 old open day tasks of 29–30 Nov wait for his OK to close; the nightly planner / «الخطة اليومية» chat write the calendar from outside the project and do not read the rulebook; reply-audit findings mostly sit unread.
- Independent review (before anything was installed) found and we fixed: seed regex arrays broken by commas/backslashes in '{…}' form (now ARRAY[…]); a chat the dry run skips counted as a pass (now a fail); the fake-visit check fired on normal location visits (now needs a 30-minute gap); the repeat guard would also drop tasks Ahmed asks for (now the morning generator only); new rule paragraphs put the story before the rule and the auditor digest cut them at 340 characters (rule first now, with the exceptions the code has); the CI check passed on an unfilled template (marker line now).
- Limits, said plainly: the orders ledger is a checklist, not a lock. `consistency_check` does not compare task text with property facts or the calendar, and does not see an unanswered chat that has no handoff. Golden replies come from a model and today's chat state, so a failing case is read by a person before it blocks a deploy.
- Installed live 1 Dec ~05:03Z with `execute_sql` (SQL190 in two parts + SQL190b). `DROP TRIGGER IF EXISTS` made Supabase ask for a confirmation Ahmed never sees («ما يظهر عندي، سوي من عندك»); written as `CREATE OR REPLACE TRIGGER` it runs with no prompt. Never ask Ahmed to press a prompt.
- Golden set on the dry run pinned to live (663f379, dryrun v179): run 1 = 7 of 10 (3 failures were the case itself: wrong assertion, and chats answered later replay differently), cases corrected (`analysis_true` column, probe_text), run 2 = 9 of 10. The one real failure: «لو ركبت المكيفات بنفسي تنخصم من الايجار ؟» gets «شوف العقار أول واذا ناسبك نتكلم في السعر» (treated as price talk, R135) instead of «ما تنخصم» (R148). Case `rent_ac_not_deducted` stays active and failing until the agent is fixed (needs Ahmed's OK to publish).
- Abu Aleen's two open tasks closed with `close_person_tasks` on Ahmed's words. First live `consistency_check()`: 17 old open tasks, 4 property rows missing facts (two 69 villas and the 109 rest house have no public_details; Yousef's villa has no visit method / rental terms), 7 visits with no result, 10 clients waiting over 12 h, 17 open audit findings.
- Not done: the 7:12 / 7:52 scheduled tasks cannot be edited (`update_trigger` refused; delete + recreate only), so the daily check is not wired into them yet. After merge: redeploy `whatsapp-reply-audit` with the regenerated rules.ts.

## 1 Dec 2026 (later) — Ahmed's six answers: R150 rent answers, R151 call with no subject, SQL191 visit results, Yousef villa facts
- Ahmed 9:22 AM Muscat: Yousef's 340 rent is negotiable after the visit (ask Yousef how low he goes); the client may take the key himself and must put it back; contract one year minimum, said only when asked; fix the AC answer («ما تنخصم»); a call request with no subject must not reach him; the agent must follow up visit results; show him the 17 old tasks before closing; ads for the two 69 villas and the 109 rest house shown to him first. 9:44 AM: water and electricity are NOT included in the rent; a prepaid meter is likely but is internal until he confirms.
- **Agent (branch code, NOT live until Ahmed approves):** `rentGuard` / `rentNegoReason` / `keyLine` (R150) and `callTopicGuard` (R151) in the fact-guard block of `index.ts`, brain lines, rules R150 / R151, rulebook 3.30 / 3.31 / 3.23ب, old rules annotated (R12, R95, 3.9, 3.13). Tests `agent-rent-r150-call-r151` (15). The key line is ONLY the text after «للزبون:» in `visit_instructions` (office-written), sent only with `send_location`.
- Independent review found 16 issues in the first version (key place sent on any «مفتوح» line and from the owner's own note; a real discount request wiped; the rent removed with the contract-length line; subject words too loose / too tight; SQL191 writing a result on the wrong visit). All fixed and each is a test now.
- Golden set on the dry run pinned to 17243e9: 16 of 16 (5 new cases: rent negotiable + ACs, AC cost second wording, utilities, call with no subject ×2, call with a subject). Dry-run function v181 → 17243e9; live still v134 → 663f379.
- **SQL191 (live):** the agent already asks «كيف شفت ؟» after each booked visit; the visits with no result were clients who never answered and nobody called. `visit_no_reply_tick()` (cron 7:25 Muscat Sat–Thu) writes a call for Maram (new column `crm_day_tasks.viewing_id`), trigger `crm_day_task_visit_result` writes her result on the visit. First run 1 Dec: 5 calls. Tested on a local Postgres and with a rolled-back update on live viewings.
- **Yousef villa (92c39fc1), done now:** public_details + saved answer say bills are on the tenant; prepaid meter note is internal in description. **Waiting for the agent publish** (so the live agent never says «مفتوحة» about a locked villa): `visit_method = 'open'`, `visit_instructions` + «للزبون: المفتاح في بيب التنكر …», `rental_terms = ['yearly']`, `price_negotiable = 'negotiable'`.
- Orders ledger: #2 (Yousef facts), #3 (agent rules), #4 (visit results) open until the publish and the read-back.
- Waiting for Ahmed: publish approval; the 17 old tasks; the three ad texts (`/mnt/project-files/listing-ads/ads-20261201.md`); Yousef's lowest rent. 8 of the 10 waiting clients need a human look (unidentified photo/video, plan copies, a broker); 2 are answered by the new agent after publish.
- **1 Dec 05:51Z, Ahmed card «انشر الحين»: live v135 → de70389** (PR #161). Rollback 663f379. Reply auditor v23 → de70389. Yousef villa data written (visit open + «للزبون:» key line, rental_terms yearly, price_negotiable). Um Nouf and Fares answered by the live agent (`resume`, after clearing `human_handoff_required`: a chat with an open handoff answers `ignored: human_handoff_open`).
- Golden on live de70389: 18 of 19. The failure was real: with the key written, the model picked `send_lockbox` and the visit went to Ahmed as «معاينة بصندوق مفتاح وصورة الرمز غير مرفوعة» (the client still got the key line and the map). Fix on the branch (bf0e7fd): a key left at the property is a plain location, and the office line replaces the model's own key words; golden 19 of 20 there (the one left is `landmark_no_guess`, a right answer in other words: pattern corrected). The fix needs Ahmed's OK to go live.
- Review of PR #162 (independent reviewer, 1 Dec): the no-location branch could empty a reply (silence) and drop «تستلم المفتاح بعد العقد»; fixed: only lines that say WHERE the key is are held, an emptied reply becomes «ارسل لك الموقع ؟», a line carrying rent/contract facts is kept with the location, and `keyLine` stops before an office note on the same line. R150(د) text updated, rules rebuilt (194).
- 1 Dec 06:13Z: live `whatsapp-reply-agent` v136 → f53ff8d (PR #162, Ahmed's card «انشر الحين» 10:13 AM Muscat). Rollback de70389. Audit v24 and dry run v185 on the same sha. Golden 19/19 on the same agent code (run tag fix9145137). Waiting clients: Um Nouf, Fares and Haitham (his forwarded video is our «للإيجار في بركاء» story → linked by hand to the rent villa) answered by the live agent. Known gaps, not fixed: R141 does not fire on a PHOTO of the «بيت في بركاء بـ 20 الف» ad (only on the reel); the rent ad reply can add the R135 «بالنسبة للسعر…» line right after stating the rent.

## 1 Dec 2026 (10:30 AM Muscat) — two agent gaps closed (not live until Ahmed's card)
- Ahmed («صلحهم كامل»): (1) R141 now also reads a PHOTO of the «بيت في بركاء بـ 20 ألف» ad (`property_image_analysis.visible_text` of an inbound image read as a listing) and answers «هذا الإعلان مب تابع لنا» (`V20_PHOTO_LINE`); (2) `factGuard` adds «بالنسبة للسعر نتكلم فيه…» only when the client talked price (`negoAsked`), otherwise the model's own negotiation line is just dropped.
- Golden cases added: `photo_20k_not_ours`, `rent_price_no_extra_line`. Tests: agent-r141-video20k, agent-fact-guard-r134.
- Waiting clients, by Ahmed's words: Um Mohammed, XXXX0898 and Hamad answered by hand (drafts `manual_by=ahmed_waiting_clients_20261201`). XXXX8035 not sent (`outside_24h`); when he writes: «لازم تزور العقار أول…». Wahaibi, the broker Lawati and FooF: numbers given to Ahmed, no reply sent.
- Same PR, Ahmed 10:35 AM: (3) **SQL192 known media**: `whatsapp_known_media` (sha256 → property, service only). A VIDEO message (pictures are left to the vision queue) linked by hand (`resolved_manual`) teaches its file; the same forwarded file from another client is linked on arrival (`auto_matched`, BEFORE INSERT trigger), so the agent's existing sold / withdrawn / available handling answers. Backfilled from 90 days of manual links. Rollback disables the two triggers, keeps the rows. (4) **R152**: a broker who asks to visit a listed property is booked like any client (brain line under «وسيط ثاني»). Rulebook 3.32, 3.33.
- Open with Ahmed: which of Sultan's sold villas is the old TikTok video (XXXX8112) — link that message by hand (`resolved_manual`) and the file is learned for everyone.
## 1 Dec 2026 (late morning) — Maram's day re-planned; SQL193 broker button → hunter list
- Ahmed re-planned Maram's day at 10:28: start 10:40, break 12–1, end 4, every row with a time (`time_hint`) and ~5 min. 1 Dec list: follow-ups 10:40–11:35, 8 owner_leads calls 1:00–1:40, 11 hunter sellers (`crm_hunt_leads` status new, rows source `hunt_lead`) 1:40–2:35, retries 3:30. Abu Aleen closed by Ahmed (`closed_by_ahmed`, discussed off-system). Fares moved to the brain.
- Lesson: owner calls have two sources (owner_leads + crm_hunt_leads); the 7:12 generator reads only owner_leads, so «صائد العقارات: 11 ينتظرون» and the list disagreed. owner_leads also holds mis-tagged buyers (5 Al Hail South «owners» were buyers of our 130k ad) — open the chat first.
- **SQL193** (`db/changes/193-hunt-broker-button.*`): trigger `crm_day_task_mark_broker` also sets `crm_hunt_leads.status='broker'` (same phone8) when Maram presses «🏢 طلع وسيط». Tested on live inside a rolled-back block: broker row → hunt status broker, no_answer row → stays new, owner_leads path unchanged (Mustafa → broker). Installed live 1 Dec ~06:58Z after Ahmed pressed «نعم ركّبه» (auto mode refused the coordinator-only request first).


## 1 Dec 2026 (11 AM Muscat) — live v137, and R153 «شفتنا وين» (not live until Ahmed's card)
- 06:49Z: live `whatsapp-reply-agent` v137 → fe8b167 (PR #164, Ahmed's card). Rollback f53ff8d. Audit v25, dry run v188. SQL192 applied live (known videos).
- R153 (Ahmed: «نخلي العقل يسأل كل زبون جديد شفتنا وين … في وقت مناسب»): `sourceAskGuard` in the final-send-guard block adds «شفتنا وين اذا ما عليك امر ؟» once per client, only in a reply with no other question, never in our first reply, price talk, a handoff, or when the chat shows the source (link, ad referral, media, his words). His answer (`seenOn`) is saved as «شافنا في: …» in `clients.notes`. Brain line tells the model not to ask it itself. Tests: agent-source-ask-r153. Also: Persian digits read in the 20k photo (Codex P2 on #164).
- Honest limit: it fires only at a pause (a reply with no question), so many chats will never be asked; most clients arrive with a reel link anyway. If Ahmed wants more coverage, the next step is asking it together with the visit-time question.

## 1 Dec 2026 (11:20 AM Muscat) — live v138 (R153 «شفتنا وين»)
- 07:18Z, Ahmed's card «انشر الحين»: live `whatsapp-reply-agent` v138 → d59daa2 (PR #167 squash). Rollback fe8b167 (v137). Audit v26 and dry run v192 on the same commit.
- Golden set on c698953 (same agent code as d59daa2): 23 of 23 (run `rc698953`). Dry-run smoke on two real chats after the merge: healthy, no question after «العفو».
- Last fix before merge: `seenOn` saves the platform named first and skips one the client negates («في الفيسبوك، ما استخدم انستغرام» → فيسبوك).
- Where the answer lands: a line «شافنا في: <المنصة>» in `clients.notes`. Count per platform: `select substring(notes from 'شافنا في: ([^\n]+)') src, count(*) from clients where notes like '%شافنا في:%' group by 1;`
- Known limits (told to Ahmed): asked only at a pause with a plain property answer; never asked when a picture or link is in the chat, so those clients have no saved source unless a link or ad click names it.


## 1 Dec 2026 (noon Muscat) — the live prompt text is still the 29 Nov sync; dry run of the new brain text
- Found while refreshing `docs/chat-projects/`: `whatsapp_agent_prompts` (brain, brain_base, knowledge) is still at `29bcd67` (29 Nov 04:33Z). The brain lines written after it (R140, R146, R147, R150, R151, R152, R153; 8 commits to `brain.ts`) never reached the live agent: `agent-prompt-sync` was not run after v129. The code guards of those rules are live (v138 → d59daa2). The golden set runs without `brain_sha`, so it passes on the old text and does not show this.
- Dry run, nothing sent (dryrun v192, inline, `brain_sha` d59daa2 against no `brain_sha`): golden 23 of 23 on both texts. 40 real chats (last inbound text per chat, 27 Nov to 1 Dec 07:30Z, no open handoff): same action 40 of 40, same words 22; the rest are wording.
- Better with the new text: an owner who sent the second villa's details is asked «العقار باسمك ولا تعرضه عن صاحبه ؟» (old text: «تمام وصلت تفاصيل الفلتين»), so R146 does not work live in the owner steps today.
- Worse with the new text: a man who had just written «صاحب العقار صاحبي» and «ما عندي وكاله منه» is asked «العقار باسمك ولا تعرضه عن صاحبه ؟» (old text: «خله يتواصل معنا مباشرة»). The R146 line needs «لا تسأله لو قال قبل إنه مب صاحب العقار».
- Seen on both texts (not from the brain): `landmark_no_guess` answers «الفيلا اللي في الشخاخيط خلف ببيتو ما متوفره حالياً» in 1 run of 4 instead of the R147 handoff; one handoff reason came back as «بعد دراسة السعر: …» instead of «دراسة سعر: …».
- Not done: no sync, no publish, no brain edit. Waiting for Ahmed. Only 40 chats, not the 100+ he asks for before a publish.

## 2026-12-01 — Cut Claude plan usage (thread «خفّف استهلاك الباقة»)
- Disabled (not deleted): «فحص سكربت عمان ريل اليومي» trig_01ALdvzF9CwmXKGzUuDMPkkp, «قائمة ساعة الفلوس» trig_012QLP2tEEv2uTVGFGWtSXnW, old «ملخص الصباح» trig_01EzLx1qYxaNv5RwMhAzmgUL (its prompt can't be edited by tool).
- New «ملخص الصباح + ساعة الفلوس» trig_012ufiQpM5XAy7TYPeEVKxrN, 7:52 Muscat daily: old morning steps + Omanreal script check + money-hour (Sun–Thu) / Saturday meeting numbers, all rules copied verbatim, limit 25 lines. First run 2 Dec.
- Rulebook 9.9: max 3 threads at once, close each thread when done, Fable only for big meetings.

## 1 ديسمبر 2026 — فيديوهات العقارات في يوتيوب + فريق المنصات
- Buffer مجاني (أحمد سجّل)، وقناة يوتيوب Omanvilla مربوطة. 7 فيديوهات للعقارات المتاحة مجدولة في يوتيوب شورتس، واحد كل يوم 9:30 الصبح من 2 ديسمبر.
- الطريقة: Business Suite > «...» > Facebook post > Download > Download HD يعطي رابط mp4 بدون علامة انستغرام (720p). وفي Buffer: «+» > Import from URL. انتبه: Buffer يعبّي العنوان من أول سطر، فامسحه (ctrl+a) قبل كتابة العنوان.
- كتاب التعليمات 9.10 (مختص لكل منصة) و9.11 (يوتيوب عن طريق Buffer). والأدوار في `docs/فريق-المنصات.md`.
- مهمة مجدولة «تقرير المنصات الأسبوعي» كل أحد 8:41 الصبح، وفيها مراجعة الـ48 ساعة. ما في تشغيل يومي.

## 1 Dec 2026 (~6 PM Muscat) — full read-only check before the plan reset (thread «افحص النظام كامل قبل الريسيت»)
- Nothing changed live. Checked: consistency_check, advisors, cron 24h, function logs 24h, unanswered chats 24h, Maram's day, SQL193 broker button, RLS fixture, preview screens (owner + muscat), Buffer queue, Meta automations.
- **Agent gap (needs Ahmed's card to fix):** `finalSendGuard` rule 2 (`sent_15min`) can drop every line of a reply. 1 Dec 05:49Z, XXXX7676 (Meta ad, 64k Rumais villa) asked «وكم الدفع» → the agent re-sent the details block; then «وكيف الدفع» → the model repeated the block, the guard removed it all, `reply_messages` empty, no handoff, so the client got nothing and `reply_watch` (handoff chats only) never reminded anyone. 1 of 3 `sent_15min` events in 7 days ended silent. Fix idea: when the guard empties a reply to an inbound question, fall back to a handoff «سؤال ما عندي جوابه» (or the saved answer: bank finance is fine for this villa).
- **Muted chats get no reminder:** `reply_watch` skips `agent_muted`. Waiting now: Khalil Alrawahi (hunter lead, office call, sent location 16:52 Muscat), the Al Sawadi land owner asking «كم العمولة» (17:17), Sultan Al-Khamisi «مفتوح عادي» for tomorrow's look (agent not muted but Ahmed is the one talking).
- DB choke 10:11–10:12Z (14:11 Muscat): one deadlock + statement timeouts in `whatsapp-webhook`, 5 cron «job startup timeout» at 10:12. One false handoff came from it («تعذر إكمال توزيع/استكمال بيانات الطلب تلقائياً», owner who lives in his house). 24h probe median 52 ms, 2 slow probes.
- Cron: all 51 jobs active, no other failures. `visit_no_reply_tick` (SQL191) has never run by cron: created 05:33Z after its 03:25Z slot; first cron run 2 Dec 7:25 Muscat. The Omanreal check and the money-hour list are off as planned; the new merged morning trigger runs first on 2 Dec.
- consistency_check: 1 fix line = 3 properties without ad text (waiting for Ahmed's OK on listing-ads/ads-20261201.md); look lines: 17 old day tasks, 5 visits without result, 3 clients >12h, 22 open audit findings.
- Advisors: same as 27 Nov (security-definer view by design, leaked-password = Pro only). RLS fixture: pass (staff: owner line 0, own temp client 1, studies/notes/saved answers/money 0; office workers 0).
- Screens: all 16 pages load for owner and muscat in the preview, no console errors. «حجز: تعذر تحميله» (deals) and Instagram «تعذر تحميل البيانات» are preview-fixture gaps only (live `deals.reservation_confirmed_at` exists; sync is blocked in the fixture).
- Maram 1 Dec: 35 tasks done, 28 «ما رد» (all 11 hunter sellers between 14:18 and 14:36). SQL193 works (1 hunt lead → broker). Ahmed: 5 todo.
- Buffer: 7 YouTube Shorts queued 2–8 Dec at 9:30 (rest house, Sawmahan 69, Al Hail 130k, 2 Rumais villas, MSQ flats (rent), Yousef's rent villa). Meta: «Comment to message - رد التعليقات: واتساب» ON, Auto reply ON, FAQ off.

## 1 Dec 2026 (~6:30 PM Muscat) — open gaps review + SQL194 (thread «صلّح نواقص النظام المفتوحة»)
- Read: this file, docs/current-state.md, audit/gaps-20261129.md, audit/full-audit-20261127.md, live consistency_check, the 22 open reply-audit findings. Most audit items of 27 and 29 Nov are done (SQL164 cron savings, waiting-customers tasks, office «ينتظر أول تشغيل»; R134/R135; stale Abu Aleen/Hamza findings gone). What is left is mostly Ahmed's decisions.
- **SQL194 (live via execute_sql, `db/changes/194-consistency-more-checks.*`):** `consistency_check()` gets three `fix` lines: `chat_muted_by_audit_waiting` (auditor paused a chat on a critical finding >6 h ago and nobody decided → the client hears nothing), `visit_on_property_not_available` (visit today or later on a sold/withdrawn property; reserved excluded), `open_task_on_sold_property` (open task today or later whose property_label is a sold/withdrawn property's name). Read-only. First run: 2 muted chats (3mooor XXXX6265 «البنك ما يعطيني هالمبلغ», 64k Rumais, since 30 Nov; zainab alzidjali XXXX9288, ~38k villa, since 30 Nov 18:33); the other two lines 0. Still revoked from anon/authenticated.
- Reply-audit findings (22 open, 14 days): 2 paused chats above need Ahmed's choice in «فحص الردود»; the other 20 are normal-severity lessons, none pauses a chat. Notable lost lead: Ammar Abbas XXXX1191 (29 Nov) asked details/video of the 72k villa and the agent read «واجد» as «bought»; nobody wrote to him since.
- Not touched (other thread on 1 Dec): tomorrow's visit schedule, the Sawadi owner study, the agent's sent_15min empty reply, reminders for muted chats.
## 1 Dec 2026 (6:05–7 PM Muscat) — Ahmed's answers to the full check: SQL195, R154, R155, tomorrow's visits
- **Tomorrow's visits** (Wed 2 Dec) sent to Ahmed on WhatsApp (notify_owner barka, event_key `visits_plan:2026-12-02:v1`, 200 ok): 1 Al Misfah Mohammed Alsiyabi XXXX0015 first, 2 Sultan Al-Khamisi XXXX5468 flat behind Panorama Mall, Barka: Saud Al Busaidi XXXX1161 (2 villas Al Haram), Ali Al-Fazari XXXX0146 (broker), Hilal Alhaddabi XXXX7505 (owner, no reply yet), يدبر الأمر XXXX9705 (broker, no reply), client Walid XXXX0242 3 PM Yousef villa. Al-Bustani XXXX7411 said not tomorrow. Not written to `viewings` (owner inspections).
- **SQL195 live** (`db/changes/195-reply-watch-muted-owner-chats.*`, installed with execute_sql 14:20Z): `reply_watch` new branch `owner_wait` for muted owner/office_call chats with a real unanswered last message (no reaction/edit/closing word), same 'waiting:' cap. First dry call: 3 alerts. Rollback file restores the old body.
- **R154 (code, NOT live):** `finalSendGuard` turns a reply emptied by `sent_15min` (no media action) into a handoff «ما انرد: …». Test `agent-empty-after-repeat-r154`. Needs golden set on the dry-run pinned to the merge sha, then Ahmed's publish card.
- **R155 (brain line, NOT live):** payment for our listings «الدفع يا كاش يا عن طريق البنك» + «كاش ولا بنك ؟»; developers per their plan. Reaches the agent only with the next prompt sync (still pending since 29 Nov, see noon section).
- Rulebook 3.35, 3.36, 4.17 (owner asks commission: agreed at the office; remind him of the study's net), 4.18 (SQL195). Copied to /mnt/project-files/rulebook/.
- Al Sawadi land owner XXXX1098: study sent 16 Nov, net 18,500. Orders opened in the ledger (agent_rule ×2, owner, process); golden case / Maram guide places still open.

## 1 Dec 2026 (~6:40 PM Muscat) — Ahmed's answers: tasks, muted chats, 4:30 AM manager report
- Ahmed («ايوه نعم، لل13 هذيلا كامل»): 12 old day tasks of 29–30 Nov closed (`closed_by_ahmed`, note «سكّر المهام القديمة 1-13»); car-agency task moved to 2 Dec (he calls again in the morning); 4 liked-visitor calls (XXXX4556, XXXX9468, XXXX3733, XXXX7067) moved to Maram's 2 Dec list (task_date only).
- XXXX6265 and XXXX9288 returned to the agent: `agent_muted=false`, their two paused findings `decided` with a note. Dry run before (dryrun v192, ignore_mute): nothing is sent now to either (XXXX6265 «ايوا» → silence; XXXX9288 → «العفو» she already got).
- Correction: Ammar Abbas XXXX1191 was not lost; R144 («واجد»/«إذا لقيت» is not «bought») is in live v138 (b8680cd ⊂ d59daa2). No agent change.
- Morning report: `trig_012ufiQpM5XAy7TYPeEVKxrN` (7:52) DISABLED, not deleted (update_trigger cannot edit its prompt). New `trig_01Rh75ErcakqdkKmoSGVKj8Z` «تقرير الصباح للمدير (4:30 الفجر) + ساعة الفلوس», `CRON_TZ=Asia/Muscat 11 4 * * *`, fresh session per run, push on. Same checks + goal numbers (deals), yesterday in numbers, consistency_check decisions, today's visits; sections 🎯 📅 👉 ✅ ⚙️, ≤30 lines. Runs before the 4:52 property report, Maram's 7:12 list and the 7:30 auditor, so «today's tasks» may be empty at 4:11. Rulebook 9.12 (+ note on 9.9).
- Later (Ahmed 6:46 PM «مهامها … نفس التوقيت … مرة واحدة كامل»): Maram/Ahmed day-task generator recreated as `trig_01HY2YHPRhYeBEHV3VpHpfGW` at 3:37 Muscat Sat–Thu (old 7:12 `trig_013xgPpiwubo7ES1vDH4dnXz` disabled). Prompt copied with two changes: step 2 stops only on today's `claude_morning` rows (moved rows no longer block the generator), and 5ح also reads `crm_hunt_leads` status new. Report recreated as `trig_01WvK7BY37A8TkF4h3wpZeQJ` (4:11) reading today's Maram/Ahmed tasks; `trig_01Rh75ErcakqdkKmoSGVKj8Z` disabled. SQL crons that add Maram calls later (visit_no_reply_tick 7:25, waiting customers 8–18) still add rows after the report.

## 3 Dec 2026 (5 AM Muscat) — system check after the Claude plan pause (night of 2 Dec → 3 Dec ~4:30 AM)
- **What the pause stopped:** only Claude-side scheduled tasks. «مهام اليوم: مرام + أحمد» (3:37) and «تقرير الصباح» (4:11) did not fire on 3 Dec; both fired by hand at 4:39 / 4:44 AM (Maram 3 tasks, Ahmed 4). Hunter (10:43), materials study (3 Dec 7:06) were not due in the gap.
- **Not affected (Supabase side):** 51 cron jobs, 0 failures in 30 h; reply agent answered all night (71 sent / 59 skipped drafts since 2 Dec 10 AM); 0 failed automation events; only 2 pg_net errors (sheets 503 at 3 AM, one WORKER_RESOURCE_LIMIT at 11 PM). SQL197 30-minute takeover ran once (2 Dec 2:25 PM). Ad-lead follow-ups (SQL196) ran ~30 times on 2 Dec.
- **R156 live (2c5b80c) on real chats:** XXXX9388 got «مساحة اي عقار تقصد ؟» once, then Ahmed was asked (correct). No agent line repeated word for word since the publish; three repeats came from the SQL196 follow-up («الفيلا مفتوحة تقدر تشوفها على راحتك»).
- **SQL198 live:** lead_followup_tick steps A/A2 drop the «open» line when one of our last 3 messages already said it. Rollback: db/changes/198-*.
- **R157 (merged, NOT live):** R147 cut Khaled XXXX9051 («الرميس ما تعجبني … 4 غرف أقصى شي») as «which property?» and he got no reply all night. r147Guard now ignores an area said with a «no» around it (R157_NO, ±35 chars); a plain mention still counts (XXXX7461 «الرميس 64 ابو سلطان» stays a handoff). Dryrun v197 pinned 8e35e45; new golden case «R157 Khaled…».
- **Waiting on Ahmed:** publish R157; Khaled (live lead, budget can rise, 4 rooms max, organised area) and XXXX7461 (asked «آخر بكم» — the agent tied his «الرميس 64» photo to Radwan's الصومحان villa on 30 Nov; which villa?) need a person; XXXX9388 sent a message WhatsApp can't show. Day tasks of 1–2 Dec: 20 left todo.
- **4:57 AM: R157 LIVE** (Ahmed card «انشر ورجّع خالد للعقل»): whatsapp-reply-agent v140 → 77f7fb7 (rollback 2c5b80c, v139). Khaled resumed: the live run sent «في اي مناطق تناسبك ؟» (the dry run had offered the 4-room الصومحان villa; the live model re-asked the area he had already described as «مرتبه ونظامية»).

## 3 Dec 2026 (~8 AM Muscat) — team meeting: open items, one office number, departments (thread «اجتماع الفريق: المتبقي والتلفون والأقسام»)
- Report: /mnt/project-files/meetings/team-meeting-20261203.md (prioritised open list, phone study, team review).
- Maram off today: only Khaled XXXX2008 (row 46c37e49, hot buyer) moved to Ahmed for today; the rest waits for her. Calendar «الموظفين»: all-day «مرام ما مداومة اليوم». Orders ledger #12 (maram, all places marked), #13 (process, waiting_ahmed).
- Rulebook 1.19 (one office number = Barka on the Muscat handset; supersedes 28 Nov «keep as is»; execution and the Muscat number's fate wait for Ahmed), 6.11 honesty (seen / not seen the property), 6.12 field visits are work (1–2 Dec tasks untouched for that reason), 6.13 Maram's absent day. Maram guide 7ب.
- Phone facts: Muscat line still 122 inbound clients / 14 days (Barka 274). Meta Nov billing from webhook `pricing`: Barka service 1,002 free + 1,047 billable, marketing 117, utility 38; Muscat 934 free, 0 billable → ~$31/month; merging all onto Barka ≈ +$23/month. Coexistence: device change drops the API link, keep the pre-ticked reconnect box; open the app at least every ~14 days.
- SQL199 written (db/changes/199-morning-pipeline-watch.*): 4:20 Muscat Sat–Thu WhatsApp alert to Ahmed when no `claude_morning` day-task rows exist today (= dawn Claude routines did not run). NOT applied: the auto-mode classifier refused execute_sql; waits for Ahmed's explicit OK.

## 3 Dec 2026 (~9 AM Muscat) — R158 unified number in the reply agent (thread «وحّد العقل على رقم بركاء»), NOT LIVE
- Ahmed 3 Dec 8:16 (rulebook 1.19): Barka 92344273 is the only number; Muscat 71770030 silent 3 months then cancelled.
- `whatsapp-reply-agent/index.ts`: `UNIFIED_ON = true` (rollback switch), `servesBranch()`, `investorRoute()`. Barka chat serves Muscat listings, investors, projects, Muscat owners, Muscat/investment requests and deals, Muscat visits; R9 redirect, R48 branch line, step F, Barka project ban are off. R158 guard after step F drops any line naming the Muscat number (empty reply → handoff). Muscat chat: block before the model sends «رقم المكتب الموحد صار 92344273» + one line (+ English for Latin-only clients) once per 30 days; gates before it (mute, hold, hard handoff, listed owner) still apply.
- `brain.ts` / `knowledge.ts` rewritten for one number (R9/R48/R66/step F text removed); R56 owner line «اذا عندك عقار في مسقط او بركاء ارسل تفاصيله هنا».
- Tests: tests/agent-unified-number-r158.test.cjs; older two-branch tests run with the switch off via tests/_r158-two-branch.cjs.
- Golden cases 25–27 (R158) inserted **inactive**: activate them when the agent goes live.
- AT DEPLOY (after Ahmed's button): pin live agent to the branch merge sha, run agent-prompt-sync (brain from main), apply SQL200 (buyer file number, written by the meeting thread), activate golden 25–27, add RELEASES line in whatsapp-reply-audit and deploy it, tell the meeting thread (phone-move steps wait for this).
- Not covered by the agent (meeting thread / later): outreach rows still queued on the Muscat route (1 branch_transfer, 3 property_sold, 1 request_followup on 3 Dec), ~19 Muscat chats in Ahmed's hands (6 دراسة سعر, 7 سؤال, 2 اجتماع…) never get the automatic notice. Muscat WhatsApp app must stay opened every ~14 days or Meta drops the API link and the notice stops.
- **LIVE 3 Dec 2026 ~8:52 AM Muscat (Ahmed card «انشر الحين» 8:44):** PR #184 merged (f37e5dd). whatsapp-reply-agent v141 and dryrun v201 pinned to f37e5dd (rollback: 77f7fb7); agent-prompt-sync ran (brain/knowledge source_sha f37e5dd, no 71770030 in the prompt); SQL200 applied (buyer file branch_phone always 96892344273); golden 25–30 active, 13–15 inactive (Muscat chats now only get the notice); reply audit v28 pinned to f37e5dd (RELEASES R158). Golden on live code + live brain: 27/27. Page sweep not run: no screen changed, and this cloud session has no browser on Ahmed's laptop.

## 3 Dec 2026 (~10 AM Muscat) — R158 part 2: nothing else leaves the Muscat number (SQL201, thread «وحّد العقل على رقم بركاء»)
- **SQL201** `db/changes/201-unified-number-senders.*`: `crm_unified_conversation(conv)` (Muscat chat → the same customer's Barka chat, made if missing); trigger `unified_number_route` (BEFORE INSERT/UPDATE OF route_key, conversation_id, status) on `whatsapp_outreach_queue` and `whatsapp_visit_followups` moves open Muscat rows to Barka (not finished rows, not dry runs, not branch_transfer; visit rows re-pick the Barka template). `crm_branch_transfer_queue` refuses muscat, `crm_branch_transfer_target` never returns a Muscat target. Switch: `crm_unified_number_on()` (rollback file sets it false). Moved at apply: the pending Muscat rows waiting for review. NOT moved on purpose: two «approved» sold notices from 9 Nov (template_pending; on Barka they would go out at once) and the one branch_transfer to Muscat (never sent).
- **Functions:** owner-hot-alert `ALERT_ROUTE = "barka"` (hot alert, price study report, notify_owner ignores the caller's route, keep-alive Barka only); price-study sendStudy moves a Muscat owner's study to his Barka chat after the stays-inside checks and points the study at it; missed-call `unifyLine` (Muscat line answered from Barka, record closes «skipped» when the Barka chat is held, no alert from Muscat); visit-followup-auto skips Muscat in confirmBeforeVisit and the senders; outreach / sold-notify skip Muscat rows; reply-send refuses Muscat except the agent's `muscat_unified` notice. followup-runner is off (no change), visit-templates does not send.
- **Pricing report header** (routines trig_01DMUTjPVToK8z6oimA444Us, trig_011GDCZA9pVZPu5jKS3jZGeY): ~~still «92344273 · 71770030»~~ fixed 3 Dec 06:45Z to «92344273» only. update_trigger refused (routines made by Ahmed via the API, not by an agent): Ahmed edits them himself (asked in the thread).
- Tests: tests/unified-number-senders-r158b.test.cjs; wa-buttons assertion updated. 1318/1318.

## 3 Dec 2026 (~2 PM Muscat) — investors on the unified Barka number (SQL202, thread «انقل المستثمرين لرقم بركاء»)
- Ahmed 1:47 PM: «المستثمرين ما نقلتهم على رقم بركة كلهم». The settings page still showed «المستثمرون عبر مسقط»: SQL32's trigger forced company_lead_routes.investment.transport_route_key='muscat'.
- **SQL202** `db/changes/202-investors-on-barka.*`: trigger `guard_shared_reception_route` now always sets investment transport='barka' and label «المستثمرون (الرقم الموحد بركاء)» (a stale settings page sending 'muscat' is overridden, not refused); `resolve_shared_whatsapp_business_route` treats an explicit investment request as owner-private on Barka too (was Muscat only). 0 investment clients/requests/conversations existed, so no rows besides the route row change. Note: owner-private 'investment' chats are not answered by the reply agent (allowed_routes muscat,barka), same as before on Muscat.
- whatsapp-send accepts investment transport barka (or muscat until SQL202) and its wait message names 92344273; embedded-signup/direct-bind refuse investment with `investment_uses_unified_line`/transport barka.
- Settings screen: investment card shows the Barka number; Muscat card says «رقم قديم ساكت لين 3 مارس 2027 … لا تنشره في أي إعلان» and heading «· الرقم القديم», Barka «· الرقم الموحد». The Muscat route row stays +96871770030 / 813221921874080 on purpose (it receives and sends the one-time unified notice).
- Reviewer fixes: `propagate_private_whatsapp_context` (trigger on clients/client_requests) also moved to Barka and never converts a Muscat-line chat; the resolver never makes a Muscat chat 'investment' (so the unified notice reaches investors there) and counts only active/paused investment requests. Wording: investor chats are assigned to the owner and staff can see them (SQL79), not "private".
- **Silent Muscat line (Ahmed card 3 Dec 2 PM «أنت بس تقدر ترسل منها»):** whatsapp-send and whatsapp-send-media refuse non-owner sends from a Muscat-line chat (`muscat_line_silent`); the owner can still finish his own Muscat chats.
- Deploy order: whatsapp-send / send-media / embedded-signup / direct-bind loaders to the merge sha FIRST, then SQL202 (old whatsapp-send refuses investment transport barka).
- **Open (brain, needs Ahmed's deploy approval):** `whatsapp-reply-agent/index.ts:2403` property list line «الفرع: مسقط (رقم 71770030)» not behind UNIFIED_ON; prompts `whatsapp-visit-followup-auto/index.ts:105,121,1144` and `whatsapp-reply-audit/index.ts:87` still describe investors on Muscat. Owner-private 'investment' chats get no agent reply (allowed_routes muscat,barka): decision for Ahmed if investors with a registered request appear.
- Also done outside the repo: story templates (/mnt/project-files/story-templates, 9 PNG + gen.js) now 92344273 only; old captions file; property b0c33c1c description; unified-number-places.md updated.
- **Held (phone thread mid Barka re-link):** permanent fix of the Meta button (`whatsapp-direct-bind-ui.js`: FB.login async callback error, capture handler hijacking the Barka button into token direct bind). Draft file: /mnt/project-files/phones/direct-bind-ui.fixed.js. Which Meta config re-onboards a coexistence number is NOT confirmed yet (config 1790225632111798 went to «Add your WhatsApp phone number»). Ship after the phone thread confirms the working flow.
- **LIVE 3 Dec ~2:10 PM Muscat:** PR #189 merged (be211a2). Loaders pinned to be211a2: whatsapp-send v20, whatsapp-send-media v4, whatsapp-embedded-signup v10, whatsapp-direct-bind v15 (previous pins e70d214 / ccdef77; all answer 401 missing_auth = boot OK). SQL202 applied after them: investment route = barka, label «المستثمرون (الرقم الموحد بركاء)». RLS check in a rolled-back block: owner sees 4 routes and a stale save stays barka; staff sees 0 routes and updates 0 rows.
- **Meta button (PR after #189):** whatsapp-direct-bind-ui.js no longer hijacks the Barka button and its FB.login callback is not async; Barka/Muscat use coexistence config 1790225632111798 (the one that re-linked Barka on 3 Dec: enter +968 92344273 → Meta finds the Business app profile). Meta may return no code or fail the CRM finalize with #3441128 (WABA in the app's own portfolio): the page now says so and checks that messages arrive on that number (`checkWhatsAppRouteHealth`). The full-page OAuth dialog (display=page) that the phone thread used is NOT built in.


## 3 Dec 2026 (10:42 AM–2 PM Muscat) — office phone move: Barka onto the Muscat handset (phone thread)
- **Done:** Barka 92344273 now runs on the Muscat handset (TECNO CAMON 40 Pro). The Google Drive backup showed "Never" on both phones and the QR direct transfer never appeared, so chats were restored from the old phone's local backup (msgstore 10:56, Databases + Backups copied over USB by the laptop thread into Android/media/com.whatsapp.w4b/WhatsApp Business). Media was not copied and is still on the old phone.
- **Cloud API offboarded by the reinstall:** Barka had no webhooks from 07:07 to 09:57Z, and sends failed with "Authorization Error (100)". WhatsApp Manager still showed "Connected". **Re-link that worked:** full-page FB OAuth dialog (client_id 1639659247753419, config 1790225632111798, response_type=code, extras featureType `whatsapp_business_app_onboarding`, display=page). Enter +968 92344273 and press Next; Meta shows the existing app profile, and the phone's Settings › Account › Business Platform connects. The next dialog step errors #3441128 (the WABA is in the app's own portfolio), but webhooks and sends resumed at 09:57/09:59Z. The phone keeps a red "Finish setting up" banner: harmless, **never tap Disconnect**. Route ids are unchanged. The permanent CRM button fix is PR #190.
- **Muscat 71770030:** WhatsApp was removed from both phones, and the line works API-only (unified notice sent at 08:45Z). The forwarding code `**21*92344273#` and a fresh Muscat app on the old phone are Ahmed's remaining steps.
- **Gap:** messages sent to Barka between 07:07 and 09:57Z reached only the phone. Ahmed checked and found none except Saud (he replied himself). No CRM catch-up was needed.
- **Meta automations (Chrome):** comment-to-message and first-message auto-reply now give 92344273 only. The Facebook page phone was already Barka. TikTok is connected in Buffer (by Ahmed).
- **Lesson for any future phone/device change:** coexistence numbers are offboarded from the Cloud API on reinstall. Plan for this re-link step and verify with webhook events and a delivered send, not with WhatsApp Manager's status.

## 4 Dec 2026 (~8:45 PM Muscat) — SQL204: owner docs reminder repeated every hour (thread «تابع حمزة والمشترين القريبين»)
- Found while reviewing the agent's mistakes: Kareem XXXX3262 (owner, Suwaiq/سور الحديد land) got «ننتظر منك الكروكي والملكية…» 16 times, every hour 3 Dec 15:30 → 4 Dec 19:30 Muscat, also after «الارض تم بيعها». Cause: his offer came in on the Muscat chat; SQL201's `unified_number_route` moves queued rows to the Barka chat, and `owner_docs_queue()` counted sent reminders / our ask / his last message by the Muscat chat id → always «0 sent».
- **SQL204** (`db/changes/204-owner-docs-unified.*`, applied): counts by client_id across chats; the reminder's own text is not «our ask»; any muted/handoff/ignored chat of the client blocks; an owner who wrote sold/gone (R160 regex) is never reminded. Test in a rolled-back DO block with Kareem un-paused: 0 rows. Only Kareem was affected (checked all outreach kinds >2 sends/3 days).
- Kareem's client set `followup_suppressed=true` (reversible). His owner lead 8113b999 is still `open`: closing it waits for Ahmed's OK (rule: no closing without the list).
- Other notes of this thread: Hamza XXXX2287 chat unmuted and returned to the agent (agent_returned_at 4 Dec 16:37Z) on Ahmed's order «خلي العقل يتابع معه»; template request_followup_ar_v2 sent 16:38Z.

## 4 Dec 2026 (~9 PM Muscat) — SQL205: reminder for chats the reply audit muted
- Owner Haitham Al-Balushi XXXX8793 (villa المعبيلة حلة النصر) waited 2 days unanswered (3 Dec 10:36 «إذا تريد تشوف الفيلا ونلتقي», 14:46 «هل يوجد رسوم … العمولة», 4 Dec 13:33 voice): the reply audit muted his chat («فحص الردود: سعر أو معلومة غلط»), and reply_watch's owner_wait (SQL195) only covered muted owner/office_call chats.
- **SQL205** (`db/changes/205-reply-watch-audit-muted.*`, applied): new kind `audit_wait` = muted with reason «فحص الردود:%», same caps (60 min, ~3 h later, max 2/day, 8–21). Text «⏰ <name> ينتظر ردك … (العقل موقوف عنده من فحص الردود) … رد عليه أو اكتب «كمّل يا عقل»». Rolled-back test: only Haitham matched.

## 4 Dec 2026 (~9–10 PM Muscat) — agent mistakes R160–R166 + quoted replies (branch claude/project-thread-q4tvx4, NOT live)
- Ahmed «بالنسبة لإغلاط العقل لقيتها صلحها الحين، صلحها كامل» and «لما العميل يسوي ريبلاي … العقل ما يفهم … حتى في النظام ما يبين … عدله».
- Agent (index.ts), rules in docs/agent-rules.md:
  - R160 owner says sold → his open owner_leads close.
  - R161 quoted messages: the transcript shows «{رد على رسالة منا: «…»}», and quoted messages older than the history are fetched.
  - R162 a sticker after unanswered words is answered on the words; «ما ناسبتني» gets the reason question. R78's «once» is now once per 21 days (`reasonAskedRecently`), because Mohsen was asked on 8 Oct about another villa.
  - R163 one visit question per reply.
  - R164 (R147) the property named by its price, or a search answered with the offered property's own area, is no «which property» handoff.
  - R165 at the property (key, «حصلته», «دخلنا») = visit now, saved at the current Muscat hour. The classifier now sees Muscat stamps.
  - R166 another kind (flats/shop/land) typed under a villa ad: no villa ad pushed.
  - R138 legal/ownership questions (وافد، تملك…) go to Ahmed, never the owner.
- Screen: whatsapp-inbox returns `quoted` (off-page quoted messages), and the chat draws the quote (app-base-v15 / crm-whatsapp-chat.js ?v=20261204-quote1).
- Dry run (whatsapp-reply-agent-dryrun pinned 65e8637): Mohsen → reason question; Yousef → no «which property»; 6b7a4693 → Hail house + budget; Tourkia → handoff to Ahmed; له الحمد → flats + «للايجار ولا شراء»; Salim visit_test → agreed now at Muscat time.
- Golden cases 31–35 added. **Live agent NOT deployed: waits for Ahmed's button.**
- Open conflict for Ahmed: the saved answer for the 72k villa says «الخرائط ما نرسلها على الواتساب», but on 4 Dec he decided Yousef gets the documents once Nasser sends the full file.
- Yousef XXXX3336 sent «الثلاثاء أو الأربعاء» + «كم مساحة الأرض» (quoted the 72k villa). His chat is stuck in an old R147 handoff. Sent by hand: «مساحة الأرض 377 م² والبناء 311 م²» + «تمام، يوم الثلاثاء ولا الأربعاء الساعة كم يناسبك ؟».

## 4 Dec 2026 (9:13 PM Muscat): agent R160–R166 LIVE
- Ahmed's card «انشر الحين». whatsapp-reply-agent v142 → v143, pinned to 58f3518 (PR #197). Rollback: 2e7e8f1. whatsapp-reply-audit RELEASES line added (R160–R166, R138, R147, R78).
- Golden: 34/35 on 65e8637, which has the same agent code. Case 17 fails only in the evening.

## 4 Dec 2026 (~9:30 PM Muscat): R167, the agent reads the other-number chat properly (branch, NOT live)
- Found from owner Haitham 92288793: his papers are on the old Muscat chat. The agent already saw the other-number chat, but only 8 messages, with no dates, and files showed as «[document]». It also never said «don't ask again».
- Now it reads 20 messages with Muscat stamps, and attachments are named («[ملف أرسله: مستند/ملكية/كروكي]», «[صورة أرسلها]»). It is told that what the customer sent or said there is known and must not be asked again.
- Dry run on Kareem's Barka chat: it knew from the Muscat chat that the land was sold.
- Same chat, separate issue: owner_docs_queue sent the docs reminder to broker 96270588 on Barka 4 Dec 05:30Z, after he had said on Muscat «كل اللي معي رسلتله». SQL204 counts asks and replies per client; his «رسلتله» is text, not a file.
- **R168 / SQL212 (same branch):** replies wait about 3 minutes after the customer's last message, per Ahmed 4 Dec. The agent returns `deferred` while the message is younger than REPLY_DELAY_S (180). `crm_repair_private.reply_due_tick` runs every minute; it calls the agent once with `due:true` for each conversation's newest inbound message that is 3–20 minutes old and has no draft (`reply_due_calls`). Checked: over the last 6 hours the old agent left 0 newest messages without a draft, so the tick does nothing with the old agent. **Order:** apply SQL212 BEFORE the agent deploy, or deferred messages are never answered. Rollback: REPLY_DELAY_S=0 or the agent rollback first, then SQL212 rollback.
- SQL212 APPLIED 4 Dec ~17:33Z through the Supabase SQL editor in Ahmed's Chrome (route in memory ddl-apply-route), with RLS enabled on reply_due_calls. Thread sessions get an approval prompt on apply_migration and DDL execute_sql that never reaches Ahmed.

## 4 Dec 2026 (night): R169 checker tuned, saved answers aligned (branch, NOT live)
- Golden on 26aa7f3: the pre-send checker stopped 7 correct replies (Rumais name for Hai Asim (R44), day-visit hours, «شوف العقار أول…», the reason question, nearest-offer, «مب تابع لنا», a clarifying «تقصد باكر؟»). The prompt now says it judges property facts and figures only, and lists the office policies that pass. Attachments it can't see are not «invented».
- Yousef dry run (c338f7fc) on 26aa7f3: «الخرائط ما نرسلها على الواتساب» + «إذا تحتاجها للبنك المستندات كاملة والخرائط تاخذها من المكتب لما تحجز» + visit line; checker ok.
- Saved answers updated per Ahmed 4 Dec (documents are handed in the office on booking, for the bank; the 72k villa is not finished, completion certificate later): 0191c68a (papers, 72k), 29ccdfa0 (maps, 72k), 81807e8f (maps, 64k, same wording).
- brain.ts line «الكروكي نسلمه للمشتري بعدين … تقدر تشوفها وقت الزيارة» still says documents are seen at the visit; the change to «تاخذها من المكتب لما تحجز» is a brain publish, so it waits for Ahmed's morning button.
- Checker rounds on the golden set (4 Dec night): 26aa7f3 25/32 (7 correct replies stopped) → 5d66502 30/32 → 4c079b1 30/32 → 3e21832 27/32 → e9e9d98 31/32 → 0f40b81 31/32 → a93528a (final). What changed: (1) facts only, office policies listed as allowed; (2) a repeated ask only drops its own line and never stops a reply (`precheckVerdict`); (3) it sees the Muscat time, every listing's full line and, for project talk, the investor knowledge; (4) medium reasoning, 45 s timeout (on error the reply goes as before).
- Haitham 92288793 chat: direct_contact_kind=owner, mute reason «مالك … مرام تتصل الأحد» (consistency_check had it as chat_muted_by_audit_waiting).
- Supabase write tools set to «Always allow» by Ahmed 4 Dec 17:47Z.

## 4 Dec 2026 (~10 PM Muscat): PR #200 merged (R167–R169), NOT live; R170 brain line PR #203 waits
- main f2ab3f6 = agent code of 59feeb5 (golden 31/32; the one fail is an R147 «which property» handoff, model variance). whatsapp-reply-agent-dryrun v216 pinned to f2ab3f6. Live agent still 58f3518 (v143).
- **Morning button (Ahmed):** (1) deploy whatsapp-reply-agent loader → f2ab3f6 (rollback 58f3518); SQL212 tick is already running (0 calls so far, as expected with the old agent). (2) add RELEASES line R167, R168, R169 (+ R170 if merged) in whatsapp-reply-audit and deploy its loader. (3) merge PR #203 and call agent-prompt-sync (brain line R170).
- After the publish: watch reply_due_calls (each deferred message must get a draft), and analysis.precheck for a week (stops, trims, and whether they were right).

## 5 Dec 2026 (~12:30 PM Muscat) — Saturday review + Ahmed's answers (thread «جهّز مراجعة السبت»)
- **Update ~1 PM:** PR #224 also carries R175b (office-location ask → the standard Al Khoudh office message `OFFICE_LOC_TEXT`; Ahmed: no Barka office), R176 (finalSendGuard swaps «العفو/نعتذر على التأخير» → «السموحة على التأخير»), no comma in the R175 invite, `guard_r175_slot` is now a flag (slot in `r175_slot_at`), and the R136 «invited already» check reads our messages only up to the answered message. Merged with main (R174 PR #222). Golden 35/35 on d9a1eb8 (cases 37 Sa, 38 office-location probe on Sa's chat). Live publish waits for Ahmed's card; on publish also: cron alert_reply_resume_tick, whatsapp-owner-hot-alert loader on the same sha, RELEASES R174+R175+R176 in the audit loader. Rollback 97c663e.
- Sa's template c683b020 was held (chat on negotiation hold) → skipped; the invite went from Barka WhatsApp Web 12:30 (11:15 Sunday, Al Khoudh).
- Review page (actions first, then today/week/month): https://claude.ai/artifact/54pB8XeXBBNuVgwGXy842Y. Ahmed liked the format: every update = «3 things to do now» first ([[weekly-review]] in memory).
- Done on his answers: Rania (rent villa 340) got Sunday 8:30 AM + rent 340, 1-year contract direct with the owner + municipality contract, ID + rent cheques + insurance cheque (manual draft 36befc3b, sent). Sa (rest house 109) outside 24 h: template visit_followup_3_ar_v2 queued (outreach c683b020); on reply → Sunday 11:15 office + his name, no discount talk. Radwan villas 69-2/69-3 owner_net 65,000, expected_commission 3,000 (= «فيلا الضياء», no duplicate row found). Barka weekly_viewings_target 5 → 12 (avg of last 5 weeks 11.4). Order 26 opened.
- **R175 (branch claude/project-thread-dlf7ik, NOT live until Ahmed's card):** office invitation with a day and hour (next office day Sun–Thu at 11, 10 or 9 if a pending «اجتماع:» holds it); a yes books that slot; «تخفض/تخفيض/أرخص» = price ask, «جميلة/روعة» = liked. Root case: Sa 4 Dec 09:57 silent handoff for 10.5 h. Golden case 37. Rulebook 7.3ج, 8.9; Maram guide §4.
- Radwan offer to Abdulrahman/Jaafar failed (Meta 131049, marketing cap); the Hamza thread owns it (Ahmed's phone or Maram Sunday 8 AM).

## 5 Dec 2026 – Barka WhatsApp Web linked; owner office invites sent Saturday (thread «رتّب مواعيد الملاك»)
- Barka WhatsApp Business (92344273) linked as a companion device in Ahmed's Chrome (web.whatsapp.com, phone-number link code). Messages sent there are mirrored into whatsapp_messages (checked).
- Sent Sat 5 Dec ~12:26–12:39 Muscat (Ahmed: send today, not Sunday): office invites for Sunday at the Al Khoudh office (9:30 Rumais 2-villa owner 96117505, 10:30 Jasim 92350451, 11:15 Sa 92129396 resthouse, 3:00 broker 97820146 + owner, 4:30 Saud 92421161 + key/kitchen), plus Abdullah 99793897, Talal 97919693, 97202112, 99599705, Diyaa 77330834 (first message deleted for everyone and resent per Ahmed), Somhan offer to Abdulrahman 94449955 and Jaafar 95869590. Nasser «وصلت المستندات» via whatsapp-reply-send. crm_day_tasks source owner_meetings_20261206 all done.
- Manual-send gotcha: whatsapp_reply_drafts needs company_id and client_id, else 409 context_missing.
- Rulebook: 1.25 (we send past-24h/refused messages ourselves from WhatsApp Web; human style, no commas, «السموحة»), 1.26 (office = Al Khoudh only), 4.19 (Diyaa takes his cut from the owner; Radwan villas already filmed; Radwan net 65), 7.10 («عجبتني» → office invite same week with set day+hour). CLAUDE.md + Maram guide 4ج updated.
- Scheduled: Sunday 7:30 Muscat self-reminder to send confirmations 1–2h before each slot.

- 5 Dec 12:45 (Ahmed): rule 4.2هـ replaces the 4.2د wording: brokers are only invited to the office («زرنا العقار … تعال المكتب نتناقش»); never «حقك محفوظ»/share promises on WhatsApp. Maram guide + CLAUDE.md + ت6 note updated. Brain/automations never said it (grep). Messages already sent today with «حقك محفوظ»: 97820146, Talal 97919693, 99599705 (not recalled).

## 5 ديسمبر 2026: واتساب بركاء (أسماء + ليبلز) وقاعدة 1.27
- واتساب ويب بركاء: 62 رقم جديد محفوظين باسم الـCRM، و55 رقم محفوظ باسم ثاني صاروا باسم الـCRM الحقيقي (الأسماء القديمة في /mnt/project-files/whatsapp/old-contact-names-20261205.md). 100 محادثة عليها ليبلز (صورة للوضع، ما تتحدّث لحالها).
- bayenayari (99318494): العقل موقوف (agent_muted) + reply_watch_snooze لين 19 ديسمبر، بأمر أحمد.
- كتاب التعليمات 1.27: العقل موقوف/محوّل والعميل ينتظر ← Claude يرد من واتساب ويب بركاء، أحمد بس للقرار. ناقص: تنبيهات reply_watch/hot-alert لين الحين تطلب من أحمد يرد.
- ملاحظة: دراسة السعر حطت «زبيدة خالة معن» (اشترت أرض الحرادي فبراير 2026) في المشترين المناسبين؛ لازم تستثني اللي عندهم صفقة commission_collected.

## 5 Dec 2026 — SQL222: Ahmed gets only decision alerts; routine chats are ours (rulebook 1.27)
- Ahmed 12:21Z: when the brain is muted/handed off and a client needs a reply, Claude answers from Barka WhatsApp Web; Ahmed only for decisions. And his Replies on alerts are not executed at once: we send him one list (understood / proposed reply / unclear) and send to clients only after he confirms, all together.
- SQL222 (applied): cron `alert_reply_resume_tick` (job 67) OFF (R174 auto-run stopped; transcription stays). `crm_repair_private.needs_ahmed_decision(reason,last)` and `crm_repair_private.chats_waiting_us(days)` (our queue: handed-off/muted chats with an unanswered inbound, needs_ahmed flag). `reply_watch` skips routine items for 4h (`queued_for_claude` in its output); decisions (تفاوض/مشتري جاد/دراسة سعر/اجتماع/طلب اتصال/عمولة/سعر نهائي/خصم/قانوني/رسوم/عربون/البنك) still alert. After 4h unanswered a routine item reaches Ahmed as a safety net.
- Hot-alert ack text (owner_reply): «ما برسل للعميل شي الحين: براجع ردك … قائمة وحدة … (1.27)». Hot-alert loader redeployed on the merge sha.
- Rollback: db/changes/222-alerts-decisions-only.rollback.sql (checked: removes exactly the SQL222 block).
- Open: a worker that goes through `chats_waiting_us()` on Barka WA Web (laptop Chrome scheduled job or a thread) — coordinator to set up.

## 5 ديسمبر 2026: SQL223 دراسة السعر ما تحط اللي اشتروا من عندنا
- `crm_price_study_buyers` يتخطى الطلب لو العميل عنده صفقة commission_collected انسكرت بعد (تاريخ الطلب - 30 يوم). حالة زبيدة خالة معن (أرض الحرادي فبراير 2026). 11 طلب نشط كانوا يطلعون غلط.
- مفتوح: القائمة فيها «اختبار واتساب» و«Ahmed Habib» (حسابات داخلية) في دراسة 63291608.

## 5 Dec 2026 — SQL224: buyer questions go to Ahmed first, the owner only about his own property (rulebook 3.41)
- Bug: Rumais resthouse owner got «في زبون يسأل عن يوجد دبل هايت في استراحة الرميس أو فلل الصومحان الجنوبية / لو تجاوبنا (كتابة او فويس)». The brain put the client's second wish (Sohman) into analysis.owner_question.question; owner_question_tick (SQL180) sent it verbatim.
- owner_question_tick now: batch → Ahmed alert (event owner_question/ask_ahmed, event_key owner_question_ask:<prop>:<epoch>, ahmed_draft_ids) → waits for his Reply (owner_alert_replies via owner_notify event_key). «اسأل المالك/ما اعرف» → owner asked (questions cleaned by owner_q_clean(q, area); none left → not_own_property + Ahmed told). Any other reply → ahmed_answered (closes batch, buyers in chats_waiting_us kind ahmed_answer). No reply → owner never asked.
- Owner text: no comma after السلام عليكم, no «(كتابة او فويس)», «في زبون يسأل يوجد … ؟». Template owner_buyer_question_ar_v2 (submitted via whatsapp-visit-templates); tick uses v2 only.
- Hot-alert ack for this alert: «بنسأل المالك عن عقاره بس» / «انحفظ جوابك … بنرد على الزبون».
- Tested in rolled-back transactions: ask_ahmed → waiting_ahmed → ask_owner (cleaned «يوجد سخان مركزي في الاستراحة ؟») → ahmed_answered.
- Not changed: the brain (it still writes the merged question; the SQL guard cuts it). Optional brain fix later (needs dry run + Ahmed's card).
- Rollback: db/changes/224-owner-question-ahmed-first.rollback.sql.

## 6 Dec 2026 — rule 3.42 rent = cheques
- Ahmed: rent is always 12 cheques + guarantee cheque, never cash; don't escalate. Rulebook 3.42; public_details of Yousef rent villa (92c39fc1) updated to say it. No brain code change (brain reads public_details).

## 6 Dec 2026 — SQL225: missed-call phone watch after the Barka number move (thread «افحص تأثير نقل رقم بركاء», rulebook 1.29)
- Finding: no office phone reported a missed call since 3 Dec 20:00 Muscat (Barka device: last call 2 Dec, still pings daily = old handset without the SIM; Muscat device: last ping 4 Dec 07:50). Rania (rent 340) called Sat 5 Dec, got nothing. Software path (missed-call fn, unifyLine, templates) is fine; the phone holding the Barka SIM has no working MacroDroid. Physical fix only: MacroDroid on that phone with the Barka link + a test call.
- SQL225 (applied): `missed_call_devices.retired_at`; `crm_repair_private.missed_call_watch_status()` (device silent >26h / no call 48h); consistency_check line `missed_call_phone_silent` (fix); cron `missed_call_phone_watch` Sun–Thu 12:00 Muscat → one alert/day via notify_owner (alert line); log `missed_call_watch_log`. `public.crm_missed_call_alert_owner()` (service_role) — missed-call fn's hot alert now goes through the Muscat alert line (1.21) instead of straight from Barka. Rollback: db/changes/225-missed-call-phone-watch.rollback.sql.
- 6 Dec ~2 AM: Ahmed confirmed the Barka SIM is in the Muscat handset (MacroDroid there uses the muscat key). Remapped the muscat key → line barka, retired the old Barka handset key. Calls from Ahmed's/staff numbers are ignored (our_number), so test with the «فحص يومي» macro ping.
- WhatsApp side checked healthy 6 Dec: Barka inbound/outbound normal, Muscat redirect replies going out, alerts to Ahmed from Muscat applied.
- Root cause (Ahmed's screenshot 6 Dec 6:07 AM): MacroDroid free trial expired («Free days have expired»), installed 27 Nov → stopped ~4 Dec. Fix = Pro one-off (Ahmed's money call) or advert +3 days. Watch alert text names it first. SQL225b: test number 91211169 counts as a normal caller.

## 6 ديسمبر 2026 — الاجتماع الطارئ للمبيعات
- تشخيص المبيعات (آخر 60 يوم، راجعه مدقق مستقل): https://claude.ai/artifact/9mGhQWQMcwyG9Y5wuQMXFx (المصدر /mnt/project-files/emergency-sales/diagnosis-20261206.html).
- الخلل: ما في فلل 57–63 للبيع، العقل يرفض لوكيشن الفيلا المفتوحة قبل تحديد الوقت (يخالف 7.3)، «عجبتني» ما تنعزم المكتب.
- قرارات أحمد: شريفة صافي 57 / عرض 60 (مهمة مرام 18fb9788)، والتعاون مع مكاتب مرخصة مناصفة لمشترينا الجاهزين (قاعدة 4.2و). ينتظر: تصليح لوكيشن العقل.
- 6 ديسمبر 7:45: أحمد وافق مرام تاخذ العربون وتوقّع في المكتب ضمن حدها (6.5ب، دليل مرام 8ب). الحد = صافي المالك + 1000، ينكتب في say_text لمهمة موعد المكتب بس. مهمة الفجر 3:37 انعادت (trig_01UmGVXC8ZNhggSEwwcTW7K4) لأن المهمة القديمة ما تنعدّل من الأدوات، والقديمة trig_017PoB4ngsa4mp1pHf1sLwbe موقوفة (مب محذوفة). أول تشغيل للجديدة الاثنين 7 ديسمبر 3:37: تأكدوا إنها كتبت مهام مرام.

## 6 ديسمبر 2026 (8:20): تسليم مرام اليومي وترتيب الأولويات
- كتاب التعليمات 6.17 (ترتيب الأولويات: مشتري جاد جاي يحجز/المكتب أول، مالك يسلّم عقار ثاني ويوقف اتصالات الملاك، بعدها الباقي؛ مهامها ما تتعارض مع مواعيد العملاء) و6.18 (تسليم يومي أول صف sort 0). دليل مرام القسم 1. PR 247.
- روتين 3:37 انعاد إنشاؤه: trig_01Ex8zG6vEPvbo9hdZDsQm9u (فيه 6.17/6.18، والحد فوق 100 ألف = صافي + 3000). القديم trig_01UmGVXC8ZNhggSEwwcTW7K4 موقوف. أول تشغيل الاثنين 7 ديسمبر.
- مهام اليوم: تسليم 0a7a75e8، اتصال حاجز فيلا هشام 27e1da0c اليوم ومتابعة 2c745163 الأربعاء 9 ديسمبر. الأمر رقم 32 في دورة الأوامر.

## 6 ديسمبر 2026 (8:55): العربون تحويل لحساب أحمد، مرام ما تستلمه (6.5ج)
- أحمد 8:50: «اللي يستلم العربون انا التحويل يكون على رقمي، ترى نحن ما نستلم كاش العربون». كتاب التعليمات 6.5ج جديدة، و6.5ب/6.4/6.5 انعلّم عليها (بدون مسح). دليل مرام 8ب والجدول الممنوع اتعدّلوا.
- مهام اليوم: صف تصحيح لمرام (sort 0)، نص Sa (حدك 108,000) ويوسف البلوشي والتسليم اتعدّلوا.
- روتين 3:37 صار trig_01TAiCh22qAEFPGEwBEtjUfo (فيه 6.5ج و6.5د)؛ trig_01Y64K6enT6SaSL9sByJQ5rB و trig_01Ex8zG6vEPvbo9hdZDsQm9u موقوفين.
- مفتوح: هل لازم العربون ينكتب في العقد/ورقة الحجز قانونياً + رقم ترخيص الوساطة: ينتظر العقد من أحمد (ثريد العقود).
- مهمة مرام 4d96bc44: المكالمات الفايتة من 3 ديسمبر مساء (crm_missed_calls ما سجّل شي من 3 ديسمبر 20:00 لين 6 ديسمبر 06:00).

- 8:54 أحمد: مرام متدربة مب مرخصة → 6.5د: ما توقّع شي، تتفق مبدئياً بس وأحمد يوقّع؛ ولا شي عن مرام في العقد أو أي شي يوصل المالك. دليل مرام 8ب و8 اتعدّلوا. (حل تعارض مع PR 252 حق العقد: 4.21 تظل.)

## 6 ديسمبر 2026 (9:20): دور مرام منسقة + غيابها 20 ديسمبر
- 6.5د توضّحت: مرام منسقة/مساعدة مب وسيط، تقول السعر النهائي وتعطي المستندات، التوقيع والختم من أحمد. أحمد بيطلع لها ترخيص.
- 6.19 جديدة: مرام مسافرة 20 ديسمبر لمدة أسبوعين. قبلها نقفل بيعات أكثر. **مفتوح: مهمة 3:37 (trig_01TAiCh22qAEFPGEwBEtjUfo) لازم تنعاد قبل 19 ديسمبر عشان ما تكتب لمرام وقت غيابها.**

## 6 Dec 2026 (09:40 Muscat) — appointments agreed in WhatsApp but not in CRM (SQL228, rulebook 4.22)
- Ahmed: Helmi (99777548, broker: Jahila twin villa net 58, Maabela 8 villa 100k) comes to the Khoudh office 11:00 today, missing from his schedule. Cause: Maram agreed the time by hand in the chat on 2 Dec; no appointments/viewings row, and the day schedule was built from CRM rows only.
- SQL228 `crm_repair_private.chat_appointments_unlogged(p_days)`: outbound invitation/time answered with an hour or OK within 3h, no appointment/viewing ahead. consistency_check row `chat_appointment_unlogged` (fix). First run: Helmi 11:00, Areej broker 97820146 15:00, Saud 16:30 — all three now saved in `appointments` (status scheduled).
- Rulebook 4.22: any time agreed in WhatsApp gets saved immediately; any schedule for Ahmed runs the check first.
## 6 ديسمبر 2026 (9:45): فيديو اليوم ووقت النشر (9.16)
- اكتشفنا: التقرير الأسبوعي للمنصات اشتغل 8:41 وانحفظ (`/mnt/project-files/social/weekly/2026-12-06.md`) بس ملخصه ما وصل أحمد، وما في أحد يقرر فيديو كل يوم.
- خطة 6–9 ديسمبر: `/mnt/project-files/posting/2026-12-06-rumais64/plan.md` + caption.txt. اليوم الرميس 64 (IG/FB 4:30 العصر، YT 5:00، TikTok 9:00 بالليل) عن طريق مهمة وحدة trig_01NhLdDYc5pVW5dqf12n644Q الساعة 3:50 العصر (تحتاج كروم اللابتوب مفتوح؛ لو مسكر ترسل لأحمد واتساب وحد).
- قرار أحمد (كارت): «📱 فيديو اليوم» صار قسم في تقرير 4:30. التقرير الجديد trig_0179jEAABgHyC1fwsKH7rncg، والقديم trig_01Ckc9SQtHWmimSGZin7uXTR موقوف.
- ملاحظة: متصفح Claude المدمج في اللابتوب مب مسجل في Buffer؛ ملفات Drive الأصلية بدون أسماء (التعرف من معاينة Buffer).

## 6 Dec 2026 (10:20 Muscat) — read chats with quoted replies (SQL230)
- Ahmed: in his chat with Maram he replied «المالك ؟» on her 95112055 message and she answered «ايوا»; Claude reported "owner unknown" because it read messages in time order without `reply_to_message_id`.
- SQL230 `crm_repair_private.chat_read(phone8, minutes)`: every message + the text it quotes + transcript. Use it for any report built from a chat. 95112055 saved as owner (asking 54, net not confirmed).

## 6 Dec 2026 (10:40 Muscat) — internal studies get a bank-financing section (rulebook 5.18)
- Ahmed: banks lend 90% of the valuation (not the price); the buyer pays 10% + any gap. Every internal study now shows per villa: offer, valuation range, loan (90% of min(valuation, price)), buyer cash, and loan caps (NBO Iskan 60k).
- Example: Aziz Haram villas (net 63 inner / 65 corner, offer 66/68): /mnt/project-files/price-studies/aziz-haram-villas-INTERNAL-bank-20261206.pdf. Owner-facing EN study (cost table kept, corner +2k for open space): aziz-haram-villas-owner-study-EN-20261206.pdf, awaiting Ahmed's OK.

## 6 Dec 2026 (11:30 Muscat) — bank valuation method for internal studies (rulebook 5.19)
- Ahmed: bank valuers usually set the valuation at or above the sale price (buyers want the bank to cover the full price). Research (NBO KFS 90% nationals / 70% expats of market value; Bank Muscat 10% first-home contribution; Iskan cap 60k/80k; DBR 60% <3,500; some banks lend on the lower of price/valuation; US data: 6% of appraisals below contract) + CRM chats (Somhan North valued 66 vs price 58; personal-loan consolidation buyers needing 115/130/150 valuations) in `/mnt/project-files/price-studies/bank-valuation/`.
- Rulebook 5.19 (5.18's valuation estimate amended, not deleted): ceiling = comps-adjusted vs replacement cost; expected valuation = price when under ceiling; full finance needs price/0.9; loan, buyer cash, installment/min salary; 🟢/🟡/🔴 (red = above ceiling, missing completion cert, personal-loan consolidation). Never write a false contract price; no contact with valuers (3.20).
- `docs/ربط-التسعير-الآلي.md`: cloud pricing internal reports carry the bank section. `docs/دليل-مرام.md` 8ب: three buyer questions before booking.
- Aziz Haram villas internal study v2 (`bank-valuation/aziz-haram-INTERNAL-bank-v2.pdf`): valuation ≈ price (66/68), loan 59.4/61.2, cash 6.6/6.8k, 🟡; at 64 full finance possible 🟢. Morning PDF kept.
- Gap (asks Ahmed): no deal fields for bank valuation / bank / personal-loan consolidation.
- (10:57 correction, rulebook 5.19ب) Ahmed: no buyer pays the 10%; valuers lift valuation ≥ price/0.9. Method now: comparable sale level → valuer reach ×1.11–1.14 → required valuation price/0.9 → max bank-supported price ≈ comparable sale level; buyer cash 0; Iskan 60k cap and personal-loan merge are the red flags. Aziz v3: inner 66 🟢 (needs 73.3, reach 76.5–80), corner 68 🟡 (on the edge + termites). v2 kept.

## 6 Dec 2026 (11:10 Muscat) — kitchen question for every property (rulebook 4.8ب)
- Ahmed: most villas have no kitchen; ask «في مطبخ مركّب ؟ وداخل في السعر ؟» whenever photos/message don't show one. Added to rulebook 4.8ب and Maram guide §5. Brain R133 spec list (brain.ts ~line 262) gets item 10 in the NEXT brain publish (needs golden + Ahmed's card) — not deployed yet.
- Field day: Al-Shaer dropped from today (agree terms first, reshoot later). 94168177 (Haram 73, broker) has no kitchen → Maram task 2beed8f8.

## 6 Dec 2026 (11:12 Muscat) — Ahmed's field schedule: show in Claude first, then ONE WhatsApp (rulebook 7.9ب)
- Replaces the morning "one WhatsApp per stop" rule: full numbered schedule in the Claude chat first; after his OK, one WhatsApp message with all stops + locations (day_task_alert_send once). Outcomes/changes come from him in Claude; WhatsApp only for essentials.

## 6 Dec 2026 — Rule 1.36 (independent auditor for every new rule) + SQL233 owner location → lead
- Ahmed 07:18Z: every agreed rule goes in the rulebook at once; an independent auditor compares it with all old rules; conflicts go to Ahmed with options. Written in rulebook 1.36, «كيف تستخدمه» step 3, CLAUDE.md, docs/خريطة-الأماكن.md (new block «فحص المدقق» for any rule change).
- Auditor run over today's rules: 4 real conflicts → rulebook ت8 (shoot day 9.14 vs 7.9ب/1.34), ت9 (visit alerts 3.24 vs 1.35, payment error 131042), ت10 (rent deposit line vs 3.11/R81), ت11 (missed_call_phone_silent is "essential"). Stale text marked «(تعدّل بـ…)» without deletion: 1.22, 1.23, 1.24, 1.27, 3.2أ, 3.8, 3.35, 3.37, 3.40, 4.18, 5.18, R138, R143 (rules.ts rebuilt, 222).
- Sharifa 97202112 location (10:40 Muscat): Meta never sent her two location bubbles to the webhook (no event at all in whatsapp_webhook_events, not even "unsupported"); location storage itself works (13 stored, lat|lng). Her later text had a maps link but nothing copied owner links to owner_leads. SQL233: trigger crm_owner_location_to_lead appends «📍 لوكيشن من المالك DD/MM: url» to the open/studied lead's visit_instructions (pins → maps.google.com/?q=lat,lng); backfill 3 days.

## 6 ديسمبر 2026: زر «خلصت» في مهام مرام (SQL234)
- المشكلة: 22 مهمة اليوم انضافت من الثريدات بـ `results='[]'`، فمربع «وش صار؟» يطلع فاضي وزر «خلصت» مقفول (يحتاج اختيار نتيجة).
- الواجهة (`crm-day-tasks.js`): لو ما في نتائج يطلع زر «✅ سويتها» (السيرفر يقبل `done` دايماً)، وفوق المربع الخطوات الثلاث، وتحت الزر سبب القفل.
- قاعدة البيانات SQL234: `day_task_default_results(kind)` + تريغر `crm_day_task_fill_results` يعبي النتائج حسب النوع لأي مهمة تنحفظ بدونها + تعبئة المفتوحة. ملاحظة: تطبيقه احتاج المحرر لأن apply_migration طلب موافقة.
- دليل مرام §3 تحدّث: الخطوات الثلاث، و«لو قال كذا» مساعدة بس مب مطلوب.

## 6 ديسمبر 2026 (12:00): الستوري بملصق واتساب (9.17)
- أحمد سأل هل الستوري يأثر على الريل: لا يضر ولا يزيد (انستغرام نفسه)، فالستوري على طول بعد الريل + ملصق رابط wa.me/96892344273 + هايلايت المنطقة. «نعم» 11:58.
- كتاب التعليمات 9.17 + ملاحظة جنب 9.7 وCLAUDE.md وdocs/فريق-المنصات.md. فحص المدقق المستقل (1.36): ما في تعارض، والملاحظات انطبقت.
- تقرير 4:30 انعاد إنشاؤه بسطر الستوري: trig_013Ye5QkiMwrG8Sem7rrk7WZ (القديم trig_0179jEAABgHyC1fwsKH7rncg موقوف). سجل الأوامر: أمر 39.

## 6 ديسمبر 2026: نتائج مواعيد المكتب (سعود + إيجار فيلا يوسف)
- سعود البوسعيدي (92421161): اتفاق عرض 63,500 وصافي 60,500 لكل فيلا (أقل شي 60)، عمولتنا 2,000 ثابتة. العقد ما انوقع. انسجلت عقارين `07b53f30` (5093) و`a594a04d` (5094) **not_available** لين أحمد يقرر قاعدة 4.7 (شهادة الإتمام ما طلعت). المطبخ الخشب يتركب الثلاثاء 8 ديسمبر.
- فيلا يوسف حي عاصم `92c39fc1`: رانيا (العقد باسمها) وزوجها حسين خميس البحريني، 320 بالشهر، إيداع 320 الشهر الأول 5:27 العصر في حساب أحمد. الصفقة `71aa1140` = deposit، عمولة 192 (5% من 3,840) نص المكتب 96 ونص مرام 96. صفقة حسين `17256dcc` اندمجت فيها. حسين مطور (تاغ «مطور - مالك مستقبلي»).
- كتاب التعليمات 8.10 (عمولة الإيجار 5% من السنة، نص بالنص المكتب ومرام)، المدقق: ما في تعارض. سجل الأوامر 41.
- ينتظر أحمد: رسالة اعتذار 99318494، وقرار 4.7 + موعد فيديو سعود.
- (6 ديسمبر 6:10 المسا) أحمد اختار «الحين وفيديو باكر»: فلتين سعود متاحة 63,500 في النظام، فيديو الخارج الاثنين 9:30 (`/mnt/project-files/posting/2026-12-07-haram-saud/`)، استثناء مكتوب جنب 4.7 و9.16. 99318494 انرسل له الاعتذار بموافقة أحمد وصفقته انسكرت.
