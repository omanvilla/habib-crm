'use strict';
// R138 (Ahmed 30 Nov 2026): an unknown property fact goes to the owner («سألنا صاحب الفيلا ونرد عليك») instead of silencing
// the chat; R138a: an ad lead's first reply carries the ad, the video and «مفتوحة».
const test = require('node:test'); const assert = require('node:assert'); const fs = require('node:fs'); const path = require('node:path');
const idx = fs.readFileSync(path.join(__dirname, '../supabase/functions/whatsapp-reply-agent/index.ts'), 'utf8');
const strip = (b) => b.replace(/export function/g, 'function').replace(/export const/g, 'const')
  .replace(/:\s*Record<string, string>/g, '').replace(/:\s*(any|string|number|boolean|unknown)(\[\])?/g, '').replace(/new Set<\w+>\(/g, 'new Set(');
const block = strip(idx.split('// <fact-guard>')[1].split('// </fact-guard>')[0]);
const F = new Function(`${block}; return { ownerQuestionReply, ownerQuestionEligible, ownerQuestionTopic, adFirstReply };`)();

const villa = { id: 'p1', owner_id: 'o1', type: 'villa', visit_method: 'open', marketing: 'فيلا جديدة للبيع في الرميس، بركاء\nالأرض 300 م² | البناء 290 م²\n4 غرف نوم | 6 دورات مياه\nالسعر 64,000 ريال', video: 'https://www.instagram.com/p/DgSXA_Cg6r2/' };
const hand = (why, extra = {}) => ({ reply_messages: [], action: 'handoff', handoff_reason: why, category: 'buyer', crm_note: 'قديم', ...extra });

test('R138 water question: the chat is kept, the owner is asked, the visit question follows', () => {
  const out = F.ownerQuestionReply(hand('سؤال ما عندي جوابه: توصيل الماي عن فيلا الرميس 64', { reply_messages: ['الكهرباء موصولة'] }), villa, [], 'الماي والكهرباء موصولة؟');
  assert.strictEqual(out.action, 'none'); assert.strictEqual(out.handoff_reason, null); assert.ok(out.guard_owner_question);
  assert.deepStrictEqual(out.reply_messages, ['الكهرباء موصولة', 'متى يناسبك تزور ؟']); // R179: no «سألنا صاحب»
  assert.deepStrictEqual(out.owner_question, { property_id: 'p1', question: 'توصيل الماي', client_words: 'الماي والكهرباء موصولة؟' });
  assert.match(out.crm_note, /^سؤال للمالك \(R138\): توصيل الماي\nقديم$/);
});
test('R138 visit question already asked → not asked again', () => {
  const out = F.ownerQuestionReply(hand('سؤال ما عندي جوابه: الطوابق عن فيلا الرميس'), villa, ['متى يناسبك تزور ؟'], 'كم طابق');
  // R179: nothing known to say → no message; still queued for Ahmed/owner (owner_q_silent)
  assert.deepStrictEqual(out.reply_messages, []); assert.strictEqual(out.action, 'none'); assert.ok(out.owner_q_silent);
  assert.strictEqual(out.owner_question.question, 'الطوابق');
});
test('R138 price, negotiation, payment and legal stay a silent handoff to Ahmed', () => {
  for (const q of ['آخر سعر', 'يقبل اقساط', 'العربون كم', 'الأرض عليها رهن', 'عمولة المكتب', 'يتفاوض المالك'])
    assert.strictEqual(F.ownerQuestionReply(hand(`سؤال ما عندي جوابه: ${q} عن فيلا الرميس`), villa, [], q).action, 'handoff', q);
});
test('R138 not for sellers, unknown property, no owner, an owner who lives there, other handoffs', () => {
  assert.strictEqual(F.ownerQuestionReply(hand('سؤال ما عندي جوابه: الماي', { category: 'seller' }), villa, [], '').action, 'handoff');
  assert.strictEqual(F.ownerQuestionReply(hand('سؤال ما عندي جوابه: الماي'), null, [], '').action, 'handoff');
  assert.strictEqual(F.ownerQuestionReply(hand('سؤال ما عندي جوابه: الماي'), { ...villa, owner_id: null }, [], '').action, 'handoff');
  assert.strictEqual(F.ownerQuestionReply(hand('سؤال ما عندي جوابه: الماي'), { ...villa, visit_method: 'owner_lives' }, [], '').action, 'handoff');
  assert.strictEqual(F.ownerQuestionReply(hand('مشتري جاد: زارها'), villa, [], '').action, 'handoff');
});
test('R138 told «سألنا صاحب» in the last 48h → Ahmed takes the next one (no loop)', () => {
  assert.strictEqual(F.ownerQuestionReply(hand('سؤال ما عندي جوابه: الماي عن الفيلا'), villa, ['بخصوص سؤالك سألنا صاحب الفيلا ونرد عليك'], 'وش رد؟').action, 'handoff');
});
test('R138 a model promise line is not doubled', () => {
  const out = F.ownerQuestionReply(hand('سؤال ما عندي جوابه: العزل عن الفيلا', { reply_messages: ['بتأكد وارد عليك'] }), villa, ['متى يناسبك تزور ؟'], 'فيها عزل؟');
  assert.deepStrictEqual(out.reply_messages, []); assert.ok(out.owner_q_silent);
  const o3 = F.ownerQuestionReply(hand('سؤال ما عندي جوابه: العزل عن الفيلا', { reply_messages: ['بسأل المالك وبرد عليك'] }), villa, [], 'فيها عزل؟');
  assert.deepStrictEqual(o3.reply_messages, []); assert.ok(o3.owner_q_silent);
});
test('R138 topic: the text before the last « عن »', () => {
  assert.strictEqual(F.ownerQuestionTopic('سؤال ما عندي جوابه: هل الماي موصول عن فيلا الرميس'), 'هل الماي موصول');
  assert.strictEqual(F.ownerQuestionTopic('سؤال ما عندي جوابه: الدبل هايت'), 'الدبل هايت');
});

const adIn = [{ direction: 'inbound', body: 'السلام عليكم، شفت إعلان فيلا الرميس بـ 64 ألف وأبي أعاينها', referral: { source_url: 'https://fb.me/x' } }];
test('R138a ad lead first reply = greeting + ad, video, open + visit + name', () => {
  const out = { action: 'none', category: 'buyer' };
  const t = F.adFirstReply(out, ['وعليكم السلام ورحمة الله وبركاته', 'متى يناسبك تزور ؟', 'اسمك الكريم ؟'], villa, adIn);
  assert.strictEqual(t.length, 3);
  assert.ok(t[0].startsWith('وعليكم السلام ورحمة الله وبركاته\n\nفيلا جديدة للبيع'));
  assert.strictEqual(t[1], villa.video);
  assert.strictEqual(t[2], 'الفيلا مفتوحة تقدر تشوفها على راحتك\nمتى يناسبك تزور ؟\n\nاسمك الكريم ؟');
  assert.ok(out.guard_ad_first_reply);
});
test('R138a keeps the model wording of the visit question (feminine)', () => {
  const t = F.adFirstReply({ action: 'none', category: 'buyer' }, ['متى يناسبك تزورين ؟'], { ...villa, visit_method: 'lockbox', video: null }, adIn);
  assert.deepStrictEqual(t.slice(1), ['متى يناسبك تزورين ؟\n\nاسمك الكريم ؟']);
});
test('R138a untouched: not first reply, not an ad, ad already in the reply, booking', () => {
  const base = ['متى يناسبك تزور ؟'];
  assert.deepStrictEqual(F.adFirstReply({ action: 'none', category: 'buyer' }, base, villa, [...adIn, { direction: 'outbound', body: 'هلا' }]), base);
  assert.deepStrictEqual(F.adFirstReply({ action: 'none', category: 'buyer' }, base, villa, [{ direction: 'inbound', body: 'السلام عليكم' }]), base);
  const long = [villa.marketing, 'متى يناسبك تزور ؟'];
  assert.deepStrictEqual(F.adFirstReply({ action: 'none', category: 'buyer' }, long, villa, adIn), long);
  assert.deepStrictEqual(F.adFirstReply({ action: 'book_viewing', category: 'buyer' }, base, villa, adIn), base);
});
test('R138 review: the owner line goes before the closing questions; more than 3 lines are merged, none dropped', () => {
  const out = F.ownerQuestionReply(hand('سؤال ما عندي جوابه: العزل عن الفيلا', { reply_messages: ['الطابوق اوتوماتيك', 'اسمك الكريم ؟'] }), villa, ['متى يناسبك تزور ؟'], 'العزل؟');
  assert.deepStrictEqual(out.reply_messages, ['الطابوق اوتوماتيك', 'اسمك الكريم ؟']);
  const o2 = F.ownerQuestionReply(hand('سؤال ما عندي جوابه: العزل عن الفيلا', { reply_messages: ['أ', 'ب', 'اسمك الكريم ؟'] }), villa, [], 'العزل؟');
  assert.deepStrictEqual(o2.reply_messages, ['أ\n\nب', 'متى يناسبك تزور ؟', 'اسمك الكريم ؟']);
  // only closing questions left → no message (a lone «اسمك الكريم ؟» would ignore his question)
  const o4 = F.ownerQuestionReply(hand('سؤال ما عندي جوابه: العزل عن الفيلا', { reply_messages: ['اسمك الكريم ؟'] }), villa, [], 'العزل؟');
  assert.deepStrictEqual(o4.reply_messages, []); assert.ok(o4.owner_q_silent);
});
test('R138a review: the model answer to another question is kept (not replaced by the ad)', () => {
  const t = F.adFirstReply({ action: 'none', category: 'buyer' }, ['الفيلا متوفره بـ 64 الف', 'بالنسبة للأقساط الشراء يكون كاش او عن طريق البنك', 'متى يناسبك تزور ؟'], villa, adIn);
  assert.strictEqual(t[2], 'بالنسبة للأقساط الشراء يكون كاش او عن طريق البنك\n\nالفيلا مفتوحة تقدر تشوفها على راحتك\nمتى يناسبك تزور ؟\n\nاسمك الكريم ؟');
});
test('R138 review: price wordings, raw client text and code-made reasons stay with Ahmed (silent, lines cleared)', () => {
  for (const q of ['كم اخرك تنزل', 'بكم يبيعها نهائي', 'هل يقبل تمويل بنكي', 'ليش المالك يبيع', 'الملكية جاهزة'])
    { const o = F.ownerQuestionReply(hand(`سؤال ما عندي جوابه: ${q} عن فيلا الرميس`, { reply_messages: ['نص جزئي'] }), villa, [], q);
      assert.strictEqual(o.action, 'handoff', q); assert.deepStrictEqual(o.reply_messages, [], q); }
  assert.strictEqual(F.ownerQuestionReply(hand('سؤال عام عن الاسعار «كيف الأسعار»'), villa, [], '').action, 'handoff');
  assert.strictEqual(F.ownerQuestionReply(hand('سؤال ما عندي جوابه: الماي عن الفيلا', { guard_needs_ahmed: true }), villa, [], '').action, 'handoff');
  // price in what he just wrote
  assert.strictEqual(F.ownerQuestionReply(hand('سؤال ما عندي جوابه: الماي عن الفيلا'), villa, [], 'الماي موصول؟ وكم اخر سعر').action, 'handoff');
  // the 48 h repeat clears the model lines
  assert.deepStrictEqual(F.ownerQuestionReply(hand('سؤال ما عندي جوابه: الماي عن الفيلا', { reply_messages: ['بتأكد لك'] }), villa, ['سألنا صاحب الفيلا'], 'الماي؟').reply_messages, []);
});
test('R138 review: factGuard delivery reason → fixed topic; notes in brackets are dropped', () => {
  assert.strictEqual(F.ownerQuestionTopic('سؤال ما عندي جوابه: متى تخلص الفيلا وتجهز (وقت التسليم أو الجاهزية مو مكتوب لهذا العقار)'), 'موعد التسليم والجاهزية');
  assert.strictEqual(F.ownerQuestionTopic('سؤال ما عندي جوابه: العزل (مو مكتوب) عن الفيلا'), 'العزل');
});
test('R138a review: the ad buttons «أبي أزور … اليوم» → ad, video, then the location lines (no visit question)', () => {
  const h = [{ direction: 'inbound', body: 'أبي أزور فيلا الرميس اليوم' }];
  const t = F.adFirstReply({ action: 'send_location', category: 'buyer' }, ['تفضل هذا الموقع، الفيلا مفتوحة تقدر تشوفها على راحتك', 'كم الساعة تقريباً ؟'], villa, h);
  assert.strictEqual(t[1], villa.video);
  assert.strictEqual(t[2], 'تفضل هذا الموقع، الفيلا مفتوحة تقدر تشوفها على راحتك\nكم الساعة تقريباً ؟\n\nاسمك الكريم ؟');
});
