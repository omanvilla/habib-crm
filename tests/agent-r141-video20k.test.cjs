'use strict';
// R141 / R15b / R142 (30 Nov 2026): the «20 ألف» video of another broker, a man's typed name over «Um ...», the Meta ad referral.
const test = require('node:test'); const assert = require('node:assert'); const fs = require('node:fs'); const path = require('node:path');
const idx = fs.readFileSync(path.join(__dirname, '../supabase/functions/whatsapp-reply-agent/index.ts'), 'utf8');
const strip = (s) => s.replace(/export function/g, 'function').replace(/export const/g, 'const').replace(/:\s*(any|string|number|boolean|unknown)(\[\])?/g, '').replace(/new Set<string>\(/g, 'new Set(').replace(/: \[RegExp, string\]\[\]/g, '');
const block = strip(idx.split('// <final-send-guard>')[1].split('// </final-send-guard>')[0]);
const { finalSendGuard, video20kGuard, V20_LINE } = new Function(`${block}; return { finalSendGuard, video20kGuard, V20_LINE };`)();
const nameBlock = strip(idx.slice(idx.indexOf('const MALE_FIRST_NAMES'), idx.indexOf('// R17 (dry run 10 Nov')));
const { maleStatedName, mascGuard } = new Function(`${nameBlock}; return { maleStatedName, mascGuard };`)();
const now = new Date().toISOString();
const inb = (body) => ({ direction: 'inbound', body, message_timestamp: now });
const outb = (body) => ({ direction: 'outbound', body, message_timestamp: now });
const g = (hist, reply = ['بـ20 الف ما عندنا فيلا متوفره الحين الصراحة', 'اسمك الكريم ؟'], action = 'none') => video20kGuard({ reply_messages: reply, action, crm_note: '' }, hist);

test('R141 first question about the 20k villa gets only the one line (92374446)', () => {
  const o = g([outb('شفنا اتصالك'), inb('سلام عليكم  هل عندكم فيلا  ب ٢٠ الف ريال عماني  ؟')]);
  assert.deepStrictEqual(o.reply_messages, [`وعليكم السلام ورحمة الله وبركاته\n\n${V20_LINE}`]);
  assert.strictEqual(o.action, 'none'); assert.strictEqual(o.video20k, 'told');
  assert.strictEqual(g([inb('https://www.instagram.com/reel/DgKTpoDoaeK/?x=1')]).video20k, 'told');
  assert.strictEqual(g([inb('حصلت عارض بيت ع 20 ألف بركاء موجود')]).video20k, 'told');
  assert.strictEqual(g([inb('شفت فيديو مكتوب 20,000 فيلا')]).video20k, 'told');
});
test('R141 after the line: the sign / same number / video again get no reply', () => {
  const h = [inb('هل عندكم فيلا ب 20 الف'), outb(V20_LINE)];
  for (const t of ['الرقم معلق ع واجهة الفيلا', 'هو نفس رقمك', 'شفت ف الانستجرام ٣ فلل للبيع ب ٢٠ الف ريال', 'طيب', 'خلاص طاف']) {
    const o = g([...h, inb(t)]);
    assert.deepStrictEqual(o.reply_messages, [], t); assert.strictEqual(o.video20k, 'quiet', t);
  }
});
test('R141 other questions are left alone', () => {
  for (const t of ['عندكم فيلا في الرميس بـ 64 الف ؟', 'ابي بيت للايجار ب 200 ريال', 'كم سعر الأرض 200 م', 'بسعر لا يتعدى ٤٥ الف', 'قالو نزيد فقط ٢٠٠ ريال', 'الساعة 20']) {
    assert.ok(!g([inb(t)]).video20k, t);
  }
  // after the line, a new real question goes on as usual
  assert.ok(!g([inb('فيلا ب 20 الف'), outb(V20_LINE), inb('طيب عندكم شي في الرميس بحدود 65 ؟')]).video20k);
});
test('R141 never send the client to someone else', () => {
  const r = finalSendGuard({ reply_messages: ['تمام تواصل معهم مباشرة دام الرقم موجود على واجهة الفيلا'], action: 'none' }, [], Date.now()).reply_messages;
  assert.deepStrictEqual(r, []);
  const r2 = finalSendGuard({ reply_messages: ['حالياً ما متوفره\nكلمهم على الرقم', 'متى يناسبك تزور ؟'], action: 'none' }, [], Date.now()).reply_messages;
  assert.deepStrictEqual(r2, ['حالياً ما متوفره', 'متى يناسبك تزور ؟']);
  // our own contact lines stay
  const ok = ['تواصل معنا على رقم مسقط 71770030', 'اتصل علينا وقت ما تحب'];
  assert.deepStrictEqual(finalSendGuard({ reply_messages: ok, action: 'none' }, [], Date.now()).reply_messages, ok);
});
test('R15b a man\'s typed name wins over «Um AyA» (79475900)', () => {
  assert.ok(maleStatedName('محسن الجابري')); assert.ok(maleStatedName('ابو الفضل')); assert.ok(maleStatedName('عبدالهادي العجمي'));
  assert.ok(maleStatedName('م/محمد')); assert.ok(!maleStatedName('أم محمد')); assert.ok(!maleStatedName('Um AyA')); assert.ok(!maleStatedName('لمياء'));
  assert.ok(!maleStatedName('م/أفنان السباعي')); assert.ok(!maleStatedName('')); assert.ok(!maleStatedName('💕'));
  const o = mascGuard({ reply_messages: ['الفيلا مفتوحه تقدرين تشوفينها اليوم', 'متى يناسبك تزورين ؟'] }, 'محسن الجابري');
  assert.deepStrictEqual(o.reply_messages, ['الفيلا مفتوحه تقدر تشوفها اليوم', 'متى يناسبك تزور ؟']);
  const f = mascGuard({ reply_messages: ['تقدرين تشوفينها'] }, 'أم محمد');
  assert.deepStrictEqual(f.reply_messages, ['تقدرين تشوفينها']);
});
test('R142 the ad referral is read (source post and video)', () => {
  const s = idx.slice(idx.indexOf('export function referralKeyOf'));
  assert.ok(/referral\.source_url/.test(s.slice(0, 400)) || /r\.source_url/.test(s.slice(0, 400)));
  assert.ok(idx.includes('جاي من إعلان ممول'));
});
test('R141 the reel just before, then «ف بركاء سعره ٢٠ الف» (91996933)', () => {
  const o = g([inb('https://www.instagram.com/reel/DgKTpoDoaeK/?lqvp=x'), outb('اكتب لي المنطقة او السعر اللي في الاعلان اذا ما عليك امر'), inb('ف بركاء سعره ٢٠ الف \n\nمعك احلام')]);
  assert.strictEqual(o.video20k, 'told');
  // a budget of 20k with no video, no property word and no Barka stays with the model
  assert.ok(!g([inb('عندي 20 الف بس')]).video20k);
});
test('R141 review: real requests are not the video', () => {
  for (const t of ['عندكم ارض ب 20 الف ابي ابني بيت', 'شفت اعلان ارض في بركاء ب 20 الف', 'شفت اعلانكم شقة ب 20 الف', 'ابي بيت والمقدم 20 الف والباقي اقساط',
    'عندي قرض 20 الف ابي بيت', 'فيلا 20 الف دفعه اولى', 'بيت بـ 45 الف وبيت ب 20 الف', 'دفعت في ابريل ٢٠ الف']) assert.ok(!g([inb(t)]).video20k, t);
  assert.strictEqual(g([inb('هل عندكم فيلا ب ۲۰ الف')]).video20k, 'told');
});
test('R141 review: after the line, new questions are answered', () => {
  const h = [inb('هل عندكم فيلا ب 20 الف'), outb(V20_LINE)];
  for (const t of ['عندك فلل ثانية', 'ابي ارض في بركاء', 'عندكم شي في الرميس', 'كم سعر الفلل عندكم', 'ابي فيلا ب 70 الف', 'طيب ارسل لي العروض', 'السلام عليكم'])
    assert.ok(!g([...h, inb(t)]).video20k, t);
  assert.strictEqual(g([...h, inb('سبحان الله. كذا شفته')]).video20k, 'quiet');
});
test('R141 review: a second question in the same burst keeps its answer', () => {
  const o = g([inb('فيلا ب 20 الف ريال'), inb('وعندكم ارض في الرميس')], ['بـ20 الف ما عندنا', 'حالياً ما عندنا أرض في الرميس', 'اسمك الكريم ؟']);
  assert.deepStrictEqual(o.reply_messages, [V20_LINE, 'حالياً ما عندنا أرض في الرميس']);
});
test('R141 review: the owner-number line and our own «we contact them» lines stay', () => {
  const keep = (r, a = 'none') => finalSendGuard({ reply_messages: r, action: a }, [], Date.now()).reply_messages;
  assert.deepStrictEqual(keep(['تواصل مع صاحب العقار مباشرة ونسق معه الزيارة'], 'send_owner_number'), ['تواصل مع صاحب العقار مباشرة ونسق معه الزيارة']);
  for (const t of ['احنا نتواصل معهم ونرد عليك', 'بنتكلم معهم ونرجع لك']) assert.deepStrictEqual(keep([t]), [t], t);
  // R179 (Ahmed 6 Dec, ت7): «بنتواصل مع صاحب الفيلا ونرد عليك» is no longer said; with nothing left it goes to R138 quietly
  const o = finalSendGuard({ reply_messages: ['بنتواصل مع صاحب الفيلا ونرد عليك'], action: 'none' }, [], Date.now(), 'الماي موصول؟');
  assert.deepStrictEqual(o.reply_messages, []); assert.strictEqual(o.action, 'handoff'); assert.match(o.handoff_reason, /^سؤال ما عندي جوابه: الماي موصول/);
});
test('R15b review: names starting with م / د are read whole', () => {
  for (const n of ['عبد الله', 'عبد الرحمن البلوشي', 'منصور', 'مازن', 'ماجد', 'مبارك', 'مهند', 'مروان', 'مصطفى', 'معاذ', 'د. خالد', 'م/محمد']) assert.ok(maleStatedName(n), n);
  assert.deepStrictEqual(mascGuard({ reply_messages: ['تبين أن الفيلا مباعة', 'تبين تشوفها ؟'] }, 'خالد').reply_messages, ['تبين أن الفيلا مباعة', 'تبي تشوفها ؟']);
});
test('R140 opening hours line is not stripped by the hour guards (92499699 «من لين»)', () => {
  const m = idx.match(/const OPEN_HOURS_LINE = (\/.+\/[a-z]*);/); assert.ok(m, "OPEN_HOURS_LINE");
  const re = eval(m[1]);
  assert.ok(re.test('الزيارات تكون بالنهار من 8 الصبح لين 5 العصر، عشان تشوف الفيلا زين في الضوء'));
  assert.ok(!re.test('تقدر تشوفها بكره الساعة 4 العصر'));
  assert.ok((idx.match(/!OPEN_HOURS_LINE\.test\(t\)/g) || []).length >= 2);
});
test('R141 the old wording «فالاعلان مو تابع لنا» counts as told (92374446)', () => {
  const h = [inb('هو نفس رقمك'), outb('اذا نفس رقمنا فالاعلان مو تابع لنا اخوي')];
  assert.strictEqual(g([...h, inb('سبحان الله. كذا شفته...يمكن شخص اخر معلق ع نفس الرقم. يمكن يعرفكم')]).video20k, 'quiet');
  assert.strictEqual(g([...h, inb('هل عندكم فيلا ب 20 الف')]).video20k, 'quiet');
  assert.ok(!g([...h, inb('طيب عندكم فلل في الرميس ؟')]).video20k);
});

test('92240898 (1 Dec): a PHOTO of the 20k ad is told «مب تابع لنا» like the reel, and other pictures are left alone', () => {
  const img = (visible_text, extra = {}) => ({ direction: 'inbound', message_type: 'image', body: '', property_image_analysis: { is_property_listing: true, is_property_document: false, visible_text, ...extra } });
  const inb = (body) => ({ direction: 'inbound', message_type: 'text', body });
  const us = (body) => ({ direction: 'outbound', message_type: 'text', body, message_timestamp: new Date().toISOString() });
  const hand = (hist) => video20kGuard({ reply_messages: [], action: 'handoff', handoff_reason: 'سؤال ما عندي جوابه: مساحة الأرض والبناء', crm_note: '' }, hist);
  let out = hand([inb('مرحبا'), us('مرحبتين تفضل'), img('الموقع: بركاء\nالسعر المعلن: ٢٠ ألف (العملة غير مذكورة)\nنوع العقار: بيت'), inb('هاذا شفته معروض ومسواي رقم'), inb('كم مساحه الارض والبناء'), inb('سلام عليكم')]);
  assert.strictEqual(out.video20k, 'told'); assert.strictEqual(out.action, 'none'); assert.strictEqual(out.handoff_reason, null);
  assert.deepStrictEqual(out.reply_messages, ['وعليكم السلام ورحمة الله وبركاته\n\nهذا الإعلان مب تابع لنا']);
  // told once: his next «طيب» stays quiet
  assert.strictEqual(hand([img('بيت في بركاء ٢٠ ألف'), us('هذا الإعلان مب تابع لنا'), inb('طيب')]).video20k, 'quiet');
  // a picture of another price, of land, or a document is not that ad
  // the ad with its land area and a phone number on it is still that ad; a photo alone is enough
  assert.strictEqual(hand([us('تفضل'), img('الموقع: بركاء\nالسعر المعلن: ٢٠ ألف\nنوع العقار: بيت\nمساحة الأرض: 600 متر\n92000000')]).video20k, 'told');
  // his budget typed after an old photo is a real request, and never «فيديو»
  assert.strictEqual(hand([img('بيت في بركاء ٢٠ ألف'), us('نسأل ونرد عليك'), inb('ميزانيتي 20 الف شقة في بركاء')]).video20k, undefined);
  for (const tx of ['فيلا للبيع في الرميس بركاء السعر 64,000 ريال مساحة البناء 20.000', 'مزرعة في بركاء مساحة 20,000 متر فيها بيت', 'فيلا بركاء السعر 65,000 و فيلا ثانية 20,000', 'فيلا في بركاء رسوم 20 ريال السعر 64000', 'بيت شعبي في السويق 20 ألف'])
    assert.strictEqual(hand([us('تفضل'), img(tx), inb('كم المساحة')]).video20k, undefined, tx);
  for (const h of [img('الموقع: بركاء\nالسعر: 64 ألف\nنوع العقار: فيلا'), img('أرض في بركاء ٢٠ ألف'), img('بيت في بركاء ٢٠ ألف', { is_property_document: true }), img('بيت في بركاء ٢٠ ألف', { is_property_listing: false })]) {
    out = hand([us('مرحبتين تفضل'), h, inb('كم المساحة')]);
    assert.strictEqual(out.video20k, undefined); assert.strictEqual(out.action, 'handoff');
  }
});
