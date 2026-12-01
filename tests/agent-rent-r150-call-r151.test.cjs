'use strict';
// R150 (Ahmed 1 Dec 2026): rent answers (AC cost is not deducted, rent negotiation is price talk, contract length only when
// asked, the key left at the property). R151: a call request with no subject known does not reach Ahmed.
const test = require('node:test'); const assert = require('node:assert'); const fs = require('node:fs'); const path = require('node:path');
const idx = fs.readFileSync(path.join(__dirname, '../supabase/functions/whatsapp-reply-agent/index.ts'), 'utf8').replace(/\r\n/g, '\n');
const strip = (b) => b.replace(/export function/g, 'function').replace(/export const/g, 'const')
  .replace(/:\s*Record<string, string>/g, '').replace(/:\s*(any|string|number|boolean|unknown)(\[\])?/g, '').replace(/new Set<\w+>\(/g, 'new Set(');
const block = strip(idx.split('// <fact-guard>')[1].split('// </fact-guard>')[0]);
const F = new Function(`${block}; return { rentGuard, rentNegoReason, callTopicGuard, keyAtProperty };`)();
const rent = { id: 'p1', owner_id: 'o1', type: 'villa', visit_method: null, listing_purpose: 'rent', public_details: 'للإيجار فيلا في حي عاصم – بركاء\nغير مفروشة وبدون مكيفات\nتناسب العائلات والشركات' };
const KEY = 'المفتاح في بيب التنكر عند الفيلا، وبعد ما تخلص المعاينة رجّع المفتاح نفس المكان';
const o = (x) => ({ reply_messages: [], action: 'none', handoff_reason: null, category: 'tenant', crm_note: '', ...x });

test('R150a: the AC deduction question taken for price talk gets «ما تنخصم», and «شوف العقار أول» goes', () => {
  const out = F.rentGuard(o({ reply_messages: ['شوف العقار أول واذا ناسبك نتكلم في السعر', 'متى يناسبك تزور ؟'] }), rent, 'يعني لو ركبت المكيفات بنفسي تنخصم تكلفتها من الايجار ؟');
  assert.deepStrictEqual(out.reply_messages, ['تركيب المكيفات يكون على المستأجر وما تنخصم تكلفتها من الإيجار', 'متى يناسبك تزور ؟']);
  assert.ok(out.guard_r150_ac);
});
test('R150a: other wordings, and a handoff for it is answered instead', () => {
  for (const said of ['اذا ركبت مكيفات يخصم من الايجار؟', 'المكيفات على حساب المالك ولا علي؟', 'لو اشتريت كندشن ينخصم؟', 'تكلفة التكييف تنحسب من الإيجار؟']) {
    const out = F.rentGuard(o({ action: 'handoff', handoff_reason: 'تفاوض: يسأل عن خصم المكيفات' }), rent, said);
    assert.match(out.reply_messages.join('\n'), /ما تنخصم/, said); assert.strictEqual(out.action, 'none', said); assert.strictEqual(out.handoff_reason, null);
  }
});
test('R150a: already answered is left alone; a sale listing and a listing with ACs are not touched', () => {
  let out = F.rentGuard(o({ reply_messages: ['المكيفات على المستأجر وما تنخصم من الإيجار'] }), rent, 'تنخصم المكيفات من الايجار؟');
  assert.strictEqual(out.reply_messages.length, 1); assert.ok(!out.guard_r150_ac);
  out = F.rentGuard(o({ reply_messages: ['شوف العقار أول واذا ناسبك نتكلم في السعر'] }), { ...rent, listing_purpose: 'sale' }, 'تنخصم المكيفات؟');
  assert.deepStrictEqual(out.reply_messages, ['شوف العقار أول واذا ناسبك نتكلم في السعر']);
  out = F.rentGuard(o({ reply_messages: ['شوف العقار أول واذا ناسبك نتكلم في السعر'] }), { ...rent, public_details: 'فيها مكيفات' }, 'تنخصم المكيفات؟');
  assert.deepStrictEqual(out.reply_messages, ['شوف العقار أول واذا ناسبك نتكلم في السعر']);
});
test('R150b: «قابل للتفاوض وفيه مكيفات»: the owner question becomes price talk, and the AC half is answered beside it', () => {
  const h = o({ action: 'handoff', handoff_reason: 'سؤال ما عندي جوابه: هل إيجار الفيلا قابل للتفاوض عن فيلا حي عاصم' });
  assert.ok(F.rentNegoReason(h, rent)); assert.match(h.handoff_reason, /^تفاوض: هل إيجار/);
  // (R16 then writes the two lines)
  const out = F.rentGuard(o({ reply_messages: ['شوف العقار أول واذا ناسبك نتكلم في السعر', 'متى يناسبك تزور ؟'] }), rent, 'هل قابل لتفاوض وفيه مكيفات');
  assert.deepStrictEqual(out.reply_messages, ['شوف العقار أول واذا ناسبك نتكلم في السعر', 'الفيلا بدون مكيفات وتركيب المكيفات يكون على المستأجر', 'متى يناسبك تزور ؟']);
});
test('R150b: not on a sale listing, not on another owner question', () => {
  assert.ok(!F.rentNegoReason(o({ action: 'handoff', handoff_reason: 'سؤال ما عندي جوابه: هل السعر قابل للتفاوض' }), { ...rent, listing_purpose: 'sale' }));
  assert.ok(!F.rentNegoReason(o({ action: 'handoff', handoff_reason: 'سؤال ما عندي جوابه: عمر البناء' }), rent));
});
test('R150c: the contract length is not volunteered, and stays when he asks', () => {
  let out = F.rentGuard(o({ reply_messages: ['الإيجار 340 ريال', 'مدة العقد أقل شي سنة', 'متى يناسبك تزور ؟'] }), rent, 'كم الايجار');
  assert.deepStrictEqual(out.reply_messages, ['الإيجار 340 ريال', 'متى يناسبك تزور ؟']); assert.ok(out.guard_r150_term);
  out = F.rentGuard(o({ reply_messages: ['العقد أقل شي سنة'] }), rent, 'كم مدة العقد ؟');
  assert.deepStrictEqual(out.reply_messages, ['العقد أقل شي سنة']);
  out = F.rentGuard(o({ reply_messages: ['العقد أقل شي سنة'] }), rent, 'ينفع 6 شهور ؟');
  assert.deepStrictEqual(out.reply_messages, ['العقد أقل شي سنة']);
});
test('R150d: the key left at the property goes with the location, never «مفتوحة»', () => {
  const p = { ...rent, visit_method: 'open', visit_instructions: KEY };
  assert.ok(F.keyAtProperty(p)); assert.ok(!F.keyAtProperty(rent)); assert.ok(!F.keyAtProperty({ ...rent, visit_method: 'open', visit_instructions: null }));
  let out = F.rentGuard(o({ action: 'send_location', reply_messages: ['الفيلا مفتوحة تقدر تشوفها على راحتك'] }), p, 'بروح الحين');
  assert.deepStrictEqual(out.reply_messages, [KEY]);
  out = F.rentGuard(o({ action: 'send_location', reply_messages: ['تفضل هذا الموقع'] }), p, 'ارسل الموقع بروح العصر');
  assert.deepStrictEqual(out.reply_messages, ['تفضل هذا الموقع', KEY]);
  out = F.rentGuard(o({ reply_messages: ['الإيجار 340 ريال'] }), p, 'كم الايجار');
  assert.deepStrictEqual(out.reply_messages, ['الإيجار 340 ريال']);
  // a truly open house keeps its line
  out = F.rentGuard(o({ action: 'send_location', reply_messages: ['الفيلا مفتوحة تقدر تشوفها على راحتك'] }), { ...rent, visit_method: 'open', visit_instructions: null }, 'بروح');
  assert.deepStrictEqual(out.reply_messages, ['الفيلا مفتوحة تقدر تشوفها على راحتك']);
});
test('R151: a call request with no subject is asked, asked again, then quiet; never reaches Ahmed', () => {
  const call = () => o({ action: 'handoff', handoff_reason: 'طلب اتصال: ما قال الموضوع', category: 'other' });
  let out = F.callTopicGuard(call(), false, 'السلام عليكم ممكن تتصل علي', []);
  assert.deepStrictEqual([out.action, out.handoff_reason, out.reply_messages], ['none', null, ['تفضل وش الموضوع ؟']]);
  out = F.callTopicGuard(call(), false, 'ممكن تتصل علي اتصل بس', ['تفضل وش الموضوع ؟']);
  assert.deepStrictEqual(out.reply_messages, ['نقدر نخدمك هنا في الواتساب اكتب لنا موضوعك باختصار']); assert.strictEqual(out.action, 'none');
  out = F.callTopicGuard(call(), false, 'اتصل', ['تفضل وش الموضوع ؟', 'نقدر نخدمك هنا في الواتساب اكتب لنا موضوعك باختصار']);
  assert.deepStrictEqual(out.reply_messages, []); assert.strictEqual(out.action, 'none'); assert.match(out.crm_note, /R151/);
});
test('R151: a known subject (a property, or a word about what he wants) still reaches Ahmed', () => {
  const call = (x = {}) => o({ action: 'handoff', handoff_reason: 'طلب اتصال: يبي يتكلم عن فيلا الرميس', ...x });
  assert.strictEqual(F.callTopicGuard(call(), true, 'اتصل علي', []).action, 'handoff');
  assert.strictEqual(F.callTopicGuard(call(), false, 'ابي اشتري بيت عن طريق البنك اتصل علي', []).action, 'handoff');
  assert.strictEqual(F.callTopicGuard(call({ property_id: 'p1' }), false, 'اتصل علي', []).action, 'handoff');
  // not a call request: untouched
  assert.strictEqual(F.callTopicGuard(o({ action: 'handoff', handoff_reason: 'مشتري جاد: يسأل' }), false, 'هلا', []).action, 'handoff');
});
