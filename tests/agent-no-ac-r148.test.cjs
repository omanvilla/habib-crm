'use strict';
// R148 (Ahmed 30 Nov 2026): a rent listing that says «بدون مكيفات» / «غير مفروشة» answers the AC / furniture question itself
// (the tenant installs), no owner question; and the R44 «حي عاصم هو الرميس» line no longer reads «الرميس هو الرميس».
const test = require('node:test'); const assert = require('node:assert'); const fs = require('node:fs'); const path = require('node:path');
const idx = fs.readFileSync(path.join(__dirname, '../supabase/functions/whatsapp-reply-agent/index.ts'), 'utf8').replace(/\r\n/g, '\n');
const strip = (b) => b.replace(/export function/g, 'function').replace(/export const/g, 'const')
  .replace(/:\s*Record<string, string>/g, '').replace(/:\s*(any|string|number|boolean|unknown)(\[\])?/g, '').replace(/new Set<\w+>\(/g, 'new Set(');
const block = strip(idx.split('// <fact-guard>')[1].split('// </fact-guard>')[0]);
const F = new Function(`${block}; return { ownerQuestionReply };`)();
const rent = { id: 'p1', owner_id: 'o1', type: 'villa', visit_method: null, listing_purpose: 'rent', public_details: 'للإيجار فيلا في حي عاصم – بركاء\nغير مفروشة وبدون مكيفات\nتناسب العائلات والشركات' };
const hand = (why, extra = {}) => ({ reply_messages: [], action: 'handoff', handoff_reason: why, category: 'tenant', crm_note: '', ...extra });

test('R148: «متى يركب صاحب البيت المكيفات» on a rent villa «بدون مكيفات» is answered, no owner question', () => {
  const out = F.ownerQuestionReply(hand('سؤال ما عندي جوابه: متى يركب صاحب البيت المكيفات عن فيلا حي عاصم'), rent, ['متى يناسبك تزور ؟'], 'امتى يركب صاحب بيت مكيفات');
  assert.strictEqual(out.action, 'none'); assert.strictEqual(out.handoff_reason, null); assert.ok(out.guard_r148_no_ac); assert.ok(!out.owner_question);
  assert.deepStrictEqual(out.reply_messages, ['الفيلا بدون مكيفات وبدون أثاث، وصاحب البيت ما بيركب مكيفات. تركيب المكيفات يكون على المستأجر']);
});
test('R148: the visit question follows when not asked yet; a model «سألنا» line goes', () => {
  const out = F.ownerQuestionReply(hand('سؤال ما عندي جوابه: تركيب المكيفات', { reply_messages: ['بتأكد من المالك'] }), rent, [], 'المكيفات؟');
  assert.deepStrictEqual(out.reply_messages, ['الفيلا بدون مكيفات وبدون أثاث، وصاحب البيت ما بيركب مكيفات. تركيب المكيفات يكون على المستأجر', 'متى يناسبك تزور ؟']);
});
test('R148: furniture question, and the masculine noun', () => {
  const out = F.ownerQuestionReply(hand('سؤال ما عندي جوابه: الأثاث'), { ...rent, type: 'house', public_details: 'غير مفروشة' }, ['متى يناسبك تزور ؟'], 'فيه اثاث؟');
  assert.deepStrictEqual(out.reply_messages, ['البيت غير مفروش، والأثاث يكون على المستأجر']);
});
test('R148 review fixes: villa furniture is feminine, 3 model lines never cut the answer, a figure line stays, «بدون مكيف مركزي» is not «بدون مكيفات»', () => {
  let out = F.ownerQuestionReply(hand('سؤال ما عندي جوابه: الأثاث'), { ...rent, public_details: 'غير مفروشة' }, ['متى يناسبك تزور ؟'], 'فيه اثاث؟');
  assert.deepStrictEqual(out.reply_messages, ['الفيلا غير مفروشة، والأثاث يكون على المستأجر']);
  out = F.ownerQuestionReply(hand('سؤال ما عندي جوابه: المكيفات', { reply_messages: ['الإيجار 340', 'فيها 4 غرف', 'موقف سيارات'] }), rent, ['متى يناسبك تزور ؟'], 'مكيفات؟');
  assert.strictEqual(out.reply_messages.length, 3); assert.match(out.reply_messages.join('\n'), /تركيب المكيفات يكون على المستأجر/);
  out = F.ownerQuestionReply(hand('سؤال ما عندي جوابه: المكيفات', { reply_messages: ['الإيجار 340 والفيلا بدون مكيفات'] }), rent, ['متى يناسبك تزور ؟'], 'مكيفات؟');
  assert.strictEqual(out.reply_messages[0], 'الإيجار 340 والفيلا بدون مكيفات');
  out = F.ownerQuestionReply(hand('سؤال ما عندي جوابه: المكيفات', { reply_messages: ['صاحب البيت بيركب 3 مكيفات'] }), rent, ['متى يناسبك تزور ؟'], 'مكيفات؟');
  assert.deepStrictEqual(out.reply_messages, ['الفيلا بدون مكيفات وبدون أثاث، وصاحب البيت ما بيركب مكيفات. تركيب المكيفات يكون على المستأجر']);
  assert.ok(F.ownerQuestionReply(hand('سؤال ما عندي جوابه: المكيفات'), { ...rent, public_details: 'بدون مكيف مركزي، فيها سبليت' }, [], 'مكيفات؟').owner_question);
});
test('R148 does not touch: sale listings, listings that do not say so, other questions', () => {
  assert.ok(F.ownerQuestionReply(hand('سؤال ما عندي جوابه: المكيفات'), { ...rent, listing_purpose: 'sale' }, [], 'مكيفات؟').owner_question);
  assert.ok(F.ownerQuestionReply(hand('سؤال ما عندي جوابه: المكيفات'), { ...rent, public_details: 'للإيجار فيلا' }, [], 'مكيفات؟').owner_question);
  assert.ok(F.ownerQuestionReply(hand('سؤال ما عندي جوابه: العزل'), rent, [], 'عزل؟').owner_question);
});
test('R148 sits inside ownerQuestionReply before the 48h «سألنا صاحب» loop check', () => {
  const body = idx.split('export function ownerQuestionReply')[1].split('\n}\n')[0];
  assert.ok(body.indexOf('r148NoAcAnswer') < body.indexOf('سألنا\\s*صاحب/.test(t))) return silent'));
});

const pickA = (start, end) => { const a = idx.indexOf(start); assert(a >= 0, start); const b = idx.indexOf(end, a); return idx.slice(a, b + end.length); };
test('R44: a short line that named «حي عاصم» and now names «الرميس» twice says where it is', () => {
  const a = idx.indexOf('export function r44Line'); const fn = idx.slice(a, idx.indexOf('\n}\n', a) + 3).replace('export function', 'function').replace(/: string/g, '');
  const r44Line = new Function(`${fn}; return r44Line;`)();
  for (const t of ['حي عاصم هو الرميس', 'حي عاصم هو نفسه الرميس في بركاء', 'الفيلا في حي عاصم ببركاء مو الرميس', 'حي عاصم في الرميس بركاء', 'حي عاصم غير عن الرميس والاثنين في بركاء', 'حي عاصم غير عن الرميس والفيلا اللي نتكلم عنها في الرميس ببركاء'])
    assert.strictEqual(r44Line(t), 'في الرميس في بركاء', t);
  assert.strictEqual(r44Line('الفيلا في حي عاصم'), 'الفيلا في الرميس');
  assert.strictEqual(r44Line('في حي عاصم عندنا فيلا في الرميس بـ 59 الف'), 'في الرميس عندنا فيلا في الرميس بـ 59 الف');
  assert.strictEqual(r44Line('عندنا فيلا في الرميس بـ 64 وفيلا ثانية في الرميس بـ 72'), 'عندنا فيلا في الرميس بـ 64 وفيلا ثانية في الرميس بـ 72');
  // «… او الرميس» stays for the ownerDecisions line, which keeps the rest of the sentence
  assert.strictEqual(r44Line('حاليا ما متوفر عندنا فيلا بالرميس قريب الشارع العام او حي عاصم'), 'حاليا ما متوفر عندنا فيلا بالرميس قريب الشارع العام او الرميس');
  assert.ok(/texts = texts\.map\(r44Line\); out\.guard_r44 = true;/.test(idx));
});
