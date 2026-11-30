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
test('R44: «الرميس هو الرميس» (from «حي عاصم هو الرميس») says where it is instead', () => {
  const a = idx.indexOf('  if (out.guard_r44) texts = texts.map((t) => (t.length <= 160'); const line = idx.slice(a, idx.indexOf('\n  // R45', a));
  const run = new Function('out', 'texts', `${line.replace(/\(t\) =>/g, '(t)=>')}; return texts;`);
  assert.deepStrictEqual(run({ guard_r44: true }, ['الرميس هو الرميس', 'الرميس هو نفسه الرميس في بركاء', 'متى يناسبك تزور ؟']),
    ['في الرميس في بركاء', 'في الرميس في بركاء', 'متى يناسبك تزور ؟']);
  assert.deepStrictEqual(run({ guard_r44: true }, ['الفيلا في الرميس ببركاء مو الرميس', 'الفيلا في الرميس، مب الرميس']), ['الفيلا في الرميس ببركاء', 'الفيلا في الرميس']);
  assert.deepStrictEqual(run({ guard_r44: true }, ['الفيلا في الرميس مو الشخاخيط']), ['الفيلا في الرميس مو الشخاخيط']);
  assert.deepStrictEqual(run({}, ['الرميس هو الرميس']), ['الرميس هو الرميس']);
  assert.deepStrictEqual(run({ guard_r44: true }, ['الفيلا في الرميس']), ['الفيلا في الرميس']);
});
