'use strict';
// R150 (Ahmed 1 Dec 2026): rent answers (AC cost is not deducted, rent negotiation is price talk, contract length only when
// asked, the key left at the property). R151: a call request with no subject known does not reach Ahmed.
// The second half of the cases comes from the independent review of 1 Dec (each one was a real hole in the first version).
const test = require('node:test'); const assert = require('node:assert'); const fs = require('node:fs'); const path = require('node:path');
const idx = fs.readFileSync(path.join(__dirname, '../supabase/functions/whatsapp-reply-agent/index.ts'), 'utf8').replace(/\r\n/g, '\n');
const strip = (b) => b.replace(/export function/g, 'function').replace(/export const/g, 'const')
  .replace(/:\s*Record<string, string>/g, '').replace(/:\s*(any|string|number|boolean|unknown)(\[\])?/g, '').replace(/new Set<\w+>\(/g, 'new Set(');
const block = strip(idx.split('// <fact-guard>')[1].split('// </fact-guard>')[0]);
const F = new Function(`${block}; return { rentGuard, rentNegoReason, callTopicGuard, keyLine, R151_TOPIC, R150_DEDUCT };`)();
const rent = { id: 'p1', owner_id: 'o1', type: 'villa', visit_method: null, listing_purpose: 'rent', public_details: 'للإيجار فيلا في حي عاصم – بركاء\nغير مفروشة وبدون مكيفات\nتناسب العائلات والشركات' };
const KEY = 'المفتاح في بيب التنكر عند الفيلا، وبعد ما تخلص المعاينة رجّع المفتاح نفس المكان';
const keyed = { ...rent, visit_method: 'open', visit_instructions: `للزبون: ${KEY}` };
const o = (x) => ({ reply_messages: [], action: 'none', handoff_reason: null, category: 'tenant', crm_note: '', ...x });
const SEE = 'شوف العقار أول واذا ناسبك نتكلم في السعر', VISIT = 'متى يناسبك تزور ؟';
const DED = 'تركيب المكيفات يكون على المستأجر وما تنخصم تكلفتها من الإيجار', NOAC = 'الفيلا بدون مكيفات وتركيب المكيفات يكون على المستأجر';

test('R150a: the AC deduction question taken for price talk gets «ما تنخصم», and «شوف العقار أول» goes', () => {
  const out = F.rentGuard(o({ reply_messages: [SEE, VISIT] }), rent, 'يعني لو ركبت المكيفات بنفسي تنخصم تكلفتها من الايجار ؟');
  assert.deepStrictEqual(out.reply_messages, [DED, VISIT]); assert.ok(out.guard_r150_ac);
});
test('R150a: other wordings', () => {
  for (const said of ['اذا ركبت مكيفات يخصم من الايجار؟', 'المكيفات على حساب المالك ولا علي؟', 'لو اشتريت كندشن ينخصم؟', 'تكلفة التكييف تنحسب من الإيجار؟', 'اذا ركبت مكيفات تنزلون من الاجار', 'هل المكيفات مخصومة', 'لو ركبت مكيف تنقصون الايجار']) {
    const out = F.rentGuard(o({ reply_messages: [SEE, VISIT] }), rent, said);
    assert.deepStrictEqual(out.reply_messages, [DED, VISIT], said);
  }
});
test('R150a: an owner question about the ACs is answered; a «تفاوض:» handoff is never cleared', () => {
  let out = F.rentGuard(o({ action: 'handoff', handoff_reason: 'سؤال ما عندي جوابه: هل تنخصم تكلفة المكيفات من الإيجار' }), rent, 'تنخصم المكيفات من الايجار؟');
  assert.deepStrictEqual([out.action, out.handoff_reason, out.reply_messages], ['none', null, [DED]]);
  out = F.rentGuard(o({ action: 'handoff', handoff_reason: 'تفاوض: يسأل عن خصم المكيفات' }), rent, 'تنخصم المكيفات من الايجار؟');
  assert.strictEqual(out.action, 'handoff'); assert.match(out.handoff_reason, /^تفاوض/); assert.deepStrictEqual(out.reply_messages, [DED]);
});
test('R150a (review): a real discount request stays price talk and reaches Ahmed', () => {
  let out = F.rentGuard(o({ action: 'handoff', handoff_reason: 'تفاوض: زار ويبي خصم 20 ريال' }), rent, 'زرت الفيلا بس بدون مكيفات ابي خصم 20 ريال');
  assert.deepStrictEqual([out.action, out.reply_messages], ['handoff', []]);
  out = F.rentGuard(o({ reply_messages: [SEE, VISIT] }), rent, 'فيه خصم لو دفعت سنة مقدم ؟ وفيها مكيفات ؟');
  assert.deepStrictEqual(out.reply_messages, [SEE, NOAC, VISIT]);
});
test('R150a (review): bare «من الايجار», «ينحسب», utilities and payments are not the deduction question', () => {
  for (const said of ['والدفع من الايجار كل شهر ؟', 'وهل التأمين ينحسب', 'الكهرباء والماي من الايجار ولا علينا']) assert.ok(!F.R150_DEDUCT.test(said), said);
  const out = F.rentGuard(o({ action: 'handoff', handoff_reason: 'سؤال ما عندي جوابه: هل الكهرباء والماء من ضمن الايجار' }), rent, 'فيها مكيفات ؟ والكهرباء والماي من الايجار ولا علينا');
  assert.strictEqual(out.action, 'handoff'); assert.match(out.handoff_reason, /الكهرباء/); assert.deepStrictEqual(out.reply_messages, [NOAC]);
});
test('R150a (review): never to an owner, a statement, a silent reply, or twice', () => {
  assert.deepStrictEqual(F.rentGuard(o({ category: 'seller', reply_messages: ['تمام'] }), rent, 'بركب مكيفات للفيلا الاسبوع الجاي').reply_messages, ['تمام']);
  assert.deepStrictEqual(F.rentGuard(o({ reply_messages: ['تمام خذ راحتك'] }), rent, 'عادي بركب المكيفات بنفسي').reply_messages, ['تمام خذ راحتك']);
  assert.deepStrictEqual(F.rentGuard(o({}), rent, 'فيها مكيفات ؟').reply_messages, []);
  assert.deepStrictEqual(F.rentGuard(o({ reply_messages: [VISIT] }), rent, 'فيها مكيفات ؟', [NOAC]).reply_messages, [VISIT]);
  // already answered, a sale listing, a listing with ACs
  assert.ok(!F.rentGuard(o({ reply_messages: ['المكيفات على المستأجر وما تنخصم من الإيجار'] }), rent, 'تنخصم المكيفات من الايجار؟').guard_r150_ac);
  assert.deepStrictEqual(F.rentGuard(o({ reply_messages: [SEE] }), { ...rent, listing_purpose: 'sale' }, 'تنخصم المكيفات؟').reply_messages, [SEE]);
  assert.deepStrictEqual(F.rentGuard(o({ reply_messages: [SEE] }), { ...rent, public_details: 'فيها مكيفات' }, 'تنخصم المكيفات؟').reply_messages, [SEE]);
});
test('R150b: «قابل للتفاوض وفيه مكيفات»: the owner question becomes price talk, and the AC half is answered beside it', () => {
  const h = o({ action: 'handoff', handoff_reason: 'سؤال ما عندي جوابه: هل إيجار الفيلا قابل للتفاوض عن فيلا حي عاصم' });
  assert.ok(F.rentNegoReason(h, rent)); assert.match(h.handoff_reason, /^تفاوض: هل إيجار/);
  const out = F.rentGuard(o({ reply_messages: [SEE, VISIT] }), rent, 'هل قابل لتفاوض وفيه مكيفات');
  assert.deepStrictEqual(out.reply_messages, [SEE, NOAC, VISIT]);
});
test('R150b (review): not a sale listing, not another owner question, not «ينزل المستأجر», and a second question is not dropped', () => {
  const h = (why, p = rent) => F.rentNegoReason(o({ action: 'handoff', handoff_reason: `سؤال ما عندي جوابه: ${why}` }), p);
  assert.ok(!h('هل السعر قابل للتفاوض', { ...rent, listing_purpose: 'sale' }));
  for (const why of ['عمر البناء', 'هل الفيلا ينقصها مكيفات او صيانة', 'متى ينزل المستأجر الحالي', 'هل ممكن تنزل الحوش بلاط', 'فاتورة الكهرباء على من وهل قابل للتفاوض']) assert.ok(!h(why), why);
  for (const why of ['يبي تخفيض في الايجار', 'هل ينزل الايجار', 'هل يقبل المالك 300']) assert.ok(h(why), why);
});
test('R150c: the contract length is not volunteered, stays when he asks, and never takes the rent with it', () => {
  let out = F.rentGuard(o({ reply_messages: ['الإيجار 340 ريال', 'مدة العقد أقل شي سنة', VISIT] }), rent, 'كم الايجار في الشهر');
  assert.deepStrictEqual(out.reply_messages, ['الإيجار 340 ريال', VISIT]); assert.ok(out.guard_r150_term);
  for (const line of ['العقد اقل شيء سنة', 'اقل مدة سنة', 'العقد سنة']) assert.deepStrictEqual(F.rentGuard(o({ reply_messages: [line, VISIT] }), rent, 'كم الايجار الشهري ؟').reply_messages, [VISIT], line);
  for (const said of ['كم مدة العقد ؟', 'ينفع 6 شهور ؟', 'كم سنة العقد']) assert.deepStrictEqual(F.rentGuard(o({ reply_messages: ['العقد أقل شي سنة'] }), rent, said).reply_messages, ['العقد أقل شي سنة'], said);
  out = F.rentGuard(o({ reply_messages: ['الإيجار 340 ريال والعقد سنة', VISIT] }), rent, 'كم الايجار');
  assert.deepStrictEqual(out.reply_messages, ['الإيجار 340 ريال والعقد سنة', VISIT]);
});
test('R150d: the key line goes only with the location, and only the office line «للزبون:»', () => {
  assert.strictEqual(F.keyLine(keyed), KEY); assert.strictEqual(F.keyLine(rent), '');
  // the owner intake's own note is never a client line
  assert.strictEqual(F.keyLine({ ...rent, visit_method: 'open', visit_instructions: 'المفتاح عند الجار ابو سالم 99123456 لا تعطي الرقم للزبون' }), '');
  assert.strictEqual(F.keyLine({ ...keyed, visit_method: 'office' }), '');
  let out = F.rentGuard(o({ action: 'send_location', reply_messages: ['الفيلا مفتوحة تقدر تشوفها على راحتك'] }), keyed, 'بروح الحين');
  assert.deepStrictEqual(out.reply_messages, [KEY]);
  out = F.rentGuard(o({ action: 'send_location', reply_messages: ['تفضل هذا الموقع'] }), keyed, 'ارسل الموقع بروح العصر');
  assert.deepStrictEqual(out.reply_messages, ['تفضل هذا الموقع', KEY]);
  // sent already: not again
  out = F.rentGuard(o({ action: 'send_location', reply_messages: ['تفضل هذا الموقع'] }), keyed, 'ارسل الموقع', [KEY]);
  assert.deepStrictEqual(out.reply_messages, ['تفضل هذا الموقع']);
});
test('R150d (review): no location going out = no key; the ad first reply loses «مفتوحة» and says nothing about the key', () => {
  let out = F.rentGuard(o({ reply_messages: ['للإيجار فيلا…', 'الفيلا مفتوحة تقدر تشوفها على راحتك', VISIT] }), keyed, 'السلام عليكم');
  assert.deepStrictEqual(out.reply_messages, ['للإيجار فيلا…', VISIT]);
  for (const line of ['المطبخ مفتوح على الصالة', 'المكتب مفتوح من 8 الصبح لين 5 العصر']) assert.deepStrictEqual(F.rentGuard(o({ reply_messages: [line] }), keyed, 'المطبخ مفتوح ولا مغلق ؟').reply_messages, [line], line);
  // a truly open house keeps its line
  out = F.rentGuard(o({ action: 'send_location', reply_messages: ['الفيلا مفتوحة تقدر تشوفها على راحتك'] }), { ...rent, visit_method: 'open', visit_instructions: null }, 'بروح');
  assert.deepStrictEqual(out.reply_messages, ['الفيلا مفتوحة تقدر تشوفها على راحتك']);
});
test('R150d (post-publish check): the model key words give way to the office line; no key talk before the location', () => {
  let out = F.rentGuard(o({ action: 'send_location', reply_messages: ['المفتاح في بيب التنكر عند الفيلا', 'بعد ما تخلصين المعاينة رجعي المفتاح نفس المكان'] }), keyed, 'بروح الحين ارسل الموقع');
  assert.deepStrictEqual(out.reply_messages, [KEY]);
  out = F.rentGuard(o({ reply_messages: ['الفيلا مفتاحها في بيب التنكر', VISIT] }), keyed, 'كيف ادخل ؟');
  assert.deepStrictEqual(out.reply_messages, [VISIT]); assert.strictEqual(out.guard_r150_key, 'held_until_location');
  // after the location and the key line went out, his question about the key is answered freely
  out = F.rentGuard(o({ reply_messages: ['المفتاح في بيب التنكر جنب الباب'] }), keyed, 'وين المفتاح ما لقيته', [KEY]);
  assert.deepStrictEqual(out.reply_messages, ['المفتاح في بيب التنكر جنب الباب']);
  assert.match(idx, /out\.action === "send_lockbox" && prop\?\.visit_method !== "lockbox" && keyLine\(prop\)/);
});
test('R150d (review of #162): no silence, no lost fact, no office note', () => {
  // the place is held but he is never left with nothing
  let out = F.rentGuard(o({ reply_messages: ['المفتاح موجود عند الفيلا، ارسل لك الموقع ؟'] }), keyed, 'كيف ادخل الفيلا ؟');
  assert.deepStrictEqual(out.reply_messages, ['ارسل لك الموقع ؟']);
  // a line about the key that names no place is left alone
  for (const line of ['تستلم المفتاح بعد توقيع العقد ودفع التأمين', 'الفيلا جاهزة وتسليم المفتاح بعد نقل الملكية']) {
    out = F.rentGuard(o({ reply_messages: [line] }), keyed, 'متى استلم المفتاح ؟');
    assert.deepStrictEqual(out.reply_messages, [line]);
  }
  // with the location, a line that also carries the rent is kept
  out = F.rentGuard(o({ action: 'send_location', reply_messages: ['الإيجار 340 ريال والمفتاح عند الفيلا'] }), keyed, 'كم الايجار وارسل الموقع');
  assert.deepStrictEqual(out.reply_messages, ['الإيجار 340 ريال والمفتاح عند الفيلا', KEY]);
  // an office note on the same line stays in the office
  assert.strictEqual(F.keyLine({ visit_method: 'open', visit_instructions: 'للزبون: المفتاح في بيب التنكر عند الفيلا. للمكتب: المالك سالم 99123456' }), 'المفتاح في بيب التنكر عند الفيلا');
});
test('R150b (golden run 1 Dec): a negotiation question the model skipped still gets the R16 line', () => {
  let out = F.rentGuard(o({ category: 'tenant', reply_messages: ['وعليكم السلام ورحمة الله وبركاته', 'الفيلا بدون مكيفات وبدون أثاث وتركيب المكيفات على المستأجر', 'متى يناسبك تزورين ؟'] }), rent, 'السلام عليكم الايجار قابل للتفاوض ؟ وفيها مكيفات ؟');
  assert.deepStrictEqual(out.reply_messages.slice(-2), ['شوف العقار أول واذا ناسبك نتكلم في السعر', 'متى يناسبك تزورين ؟']);
  // already answered, already said, or no such question: nothing is added
  out = F.rentGuard(o({ category: 'tenant', reply_messages: ['بالنسبة للتفاوض شوفي الفيلا اول واذا ناسبتك نتكلم في السعر'] }), rent, 'قابل للتفاوض ؟');
  assert.strictEqual(out.guard_r150_rent_line, undefined);
  out = F.rentGuard(o({ category: 'tenant', reply_messages: ['فيها 4 غرف'] }), rent, 'قابل للتفاوض ؟', ['شوف العقار أول واذا ناسبك نتكلم في السعر']);
  assert.strictEqual(out.guard_r150_rent_line, undefined);
  out = F.rentGuard(o({ category: 'tenant', reply_messages: ['فيها 4 غرف'] }), rent, 'كم غرفة ؟');
  assert.strictEqual(out.guard_r150_rent_line, undefined);
});
test('rentGuard leaves a reply it does not touch exactly as it was', () => {
  const lines = ['١', '٢', '٣', '٤'];
  assert.deepStrictEqual(F.rentGuard(o({ reply_messages: lines }), rent, 'هلا').reply_messages, lines);
  assert.deepStrictEqual(F.rentGuard(o({ category: 'buyer', reply_messages: lines }), { ...rent, listing_purpose: 'sale' }, 'فيها مكيفات ؟').reply_messages, lines);
});
test('R151: a call request with no subject is asked, asked again, then quiet; never reaches Ahmed', () => {
  const call = () => o({ action: 'handoff', handoff_reason: 'طلب اتصال: ما قال الموضوع', category: 'other' });
  let out = F.callTopicGuard(call(), false, 'السلام عليكم ممكن تتصل علي', []);
  assert.deepStrictEqual([out.action, out.handoff_reason, out.reply_messages], ['none', null, ['تفضل وش الموضوع ؟']]);
  out = F.callTopicGuard(call(), false, 'ممكن تتصل علي اتصل بس', ['تفضل وش الموضوع ؟']);
  assert.deepStrictEqual(out.reply_messages, ['نقدر نخدمك هنا في الواتساب اكتب لنا موضوعك باختصار']); assert.strictEqual(out.action, 'none');
  out = F.callTopicGuard(call(), false, 'اتصل', ['تفضل ايش الموضوع ؟', 'نقدر نخدمك هنا في الواتساب اكتب لنا موضوعك باختصار']);
  assert.deepStrictEqual(out.reply_messages, []); assert.strictEqual(out.action, 'none'); assert.match(out.crm_note, /R151/);
  // R12's own sentence is not an ask
  out = F.callTopicGuard(call(), false, 'اتصل', ['حاليا الاستاذ احمد مشغول ان شاء الله اول ما يفضى يتصل فيك بس خبرنا وش الموضوع ونقدر نساعدك هنا في الواتساب']);
  assert.deepStrictEqual(out.reply_messages, ['تفضل وش الموضوع ؟']);
});
test('R151: a known subject still reaches Ahmed (a property or a visit, a word of his, or the model\'s own reason)', () => {
  const call = (x = {}) => o({ action: 'handoff', handoff_reason: 'طلب اتصال: ما قال الموضوع', ...x });
  assert.strictEqual(F.callTopicGuard(call(), true, 'اتصل علي', []).action, 'handoff');
  assert.strictEqual(F.callTopicGuard(call({ property_id: 'p1' }), false, 'اتصل علي', []).action, 'handoff');
  assert.strictEqual(F.callTopicGuard(call({ handoff_reason: 'طلب اتصال: يبي يأجر عمارته في بركاء' }), false, 'اتصل علي', []).action, 'handoff');
  for (const said of ['ابي اشتري بيت عن طريق البنك اتصل علي', 'ابا اشوف الفله اتصل علي', 'ابغى استاجر عندكم', 'عندي عماره ابيكم تسوقونها', 'نبا نشتري', 'القسط الشهري كم', 'عندي شكوى', 'غرفه للتأجير', 'دكان في بركاء', 'I want to rent a villa please call me'])
    assert.strictEqual(F.callTopicGuard(call(), false, said, []).action, 'handoff', said);
  assert.strictEqual(F.callTopicGuard(o({ action: 'handoff', handoff_reason: 'مشتري جاد: يسأل' }), false, 'هلا', []).action, 'handoff');
});
test('R151 (review): noise words are not a subject', () => {
  for (const said of ['وش مالكم ما تردون اتصل علي', 'شي طبيعي اتصل', 'انا ربيع اتصل علي', 'ما ارضى اكتب اتصل', 'بيتزا', 'سلام عليكم', 'هلا اخوي ممكن تتصل'])
    assert.ok(!F.R151_TOPIC.test(said), said);
});
