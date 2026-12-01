'use strict';
// R134 (Ahmed 29 Nov 2026: «تعالجوا الموضوع من جذوره»): a distance, a delivery time or a figure the model was not given never goes out.
// Cases from replies really sent on 28-29 Nov.
const test = require('node:test'); const assert = require('node:assert'); const fs = require('node:fs'); const path = require('node:path');
const idx = fs.readFileSync(path.join(__dirname, '../supabase/functions/whatsapp-reply-agent/index.ts'), 'utf8');
const strip = (b) => b.replace(/export function/g, 'function').replace(/export const/g, 'const')
  .replace(/:\s*(any|string|number|boolean|unknown)(\[\])?/g, '').replace(/new Set<\w+>\(/g, 'new Set(');
const block = strip(idx.split('// <fact-guard>')[1].split('// </fact-guard>')[0]);
const factGuard = new Function(`${block}; return factGuard;`)();

// the Rumais 64 villa line as the agent sees it, before and after SQL174 distances
const RUMAIS = '- id=682f | فيلا للبيع | الرميس، 64,000 ريال، 4 غرف، أرض 300م، بناء 290م\n  أجوبة أحمد المحفوظة عن هذا العقار بس: س: متى التسليم؟ ج: الفيلا جاهزة وباقي لها لمسات بسيطة بس. السعر 64 الف';
const RUMAIS_D = RUMAIS + '\n  المسافة بالسيارة من لوكيشن هذا العقار: بداية مسقط (المعبيلة) حوالي 20 كم (تقريباً 20 دقيقة) · مطار مسقط الدولي حوالي 40 كم (تقريباً 40 دقيقة)';
const SUMHAN = '- id=d2ea | فيلا للبيع | الصومحان الجنوبية، 69,000 ريال\n  أجوبة أحمد المحفوظة عن هذا العقار بس: س: كم تبعد عن مسقط ج: تبعد عن بداية مسقط (المعبيلة) حوالي 30 كم، يعني تقريباً نص ساعة بالسيارة';
const ALL = `${RUMAIS}\n${SUMHAN}\nفيلا 72 الف`;
const sent = (r, action = 'none') => ({ reply_messages: r, action });

test('R134 97469080: the Sumhan distance said for the Rumais villa is taken out and R129 answers instead', () => {
  const out = factGuard(sent(['تبعد عن بداية مسقط المعبيلة حوالي 30 كم يعني تقريباً نص ساعة بالسيارة', 'تفضل هذا الموقع', 'شوف اذا المنطقة تناسبك وخبرني متى يناسبك تزور'], 'send_location'), RUMAIS, ALL, 'هي قريب من الشارع العام');
  assert.ok(!out.reply_messages.some((t) => /30|نص ساعة/.test(t)), out.reply_messages.join('|'));
  assert.ok(out.reply_messages.includes('الافضل تشوف المنطقة بنفسك لما تزور عشان تتأكد اذا تناسبك'));
  assert.deepStrictEqual(out.fact_guard, ['distance_not_written']);
  assert.strictEqual(out.action, 'send_location');
});
test('R134 the same distance on the Sumhan villa itself goes out as it is', () => {
  const r = ['تبعد عن بداية مسقط المعبيلة حوالي 30 كم يعني تقريباً نص ساعة بالسيارة', 'متى يناسبك تزور ؟'];
  const out = factGuard(sent([...r]), SUMHAN, ALL, 'كم تبعد عن مسقط');
  assert.deepStrictEqual(out.reply_messages, r); assert.strictEqual(out.fact_guard, undefined);
});
test('R134 a computed distance of the property itself goes out', () => {
  const r = ['تبعد عن بداية مسقط (المعبيلة) حوالي 20 كم يعني تقريباً 20 دقيقة بالسيارة', 'متى يناسبك تزور ؟'];
  const out = factGuard(sent([...r]), RUMAIS_D, ALL, 'كم تبعد عن مسقط');
  assert.deepStrictEqual(out.reply_messages, r);
});
test('R134 a distance with no property chosen is taken out', () => {
  const out = factGuard(sent(['المنطقة تبعد 15 كم عن البحر', 'متى يناسبك تزور ؟']), '', ALL, 'كم تبعد عن البحر');
  assert.deepStrictEqual(out.reply_messages, ['الافضل تشوف المنطقة بنفسك لما تزور عشان تتأكد اذا تناسبك', 'متى يناسبك تزور ؟']);
});
test('R134 92048959: «خلال شهر» not written for this villa is taken out, and a delivery question goes to Ahmed', () => {
  const r = ['فيلا الرميس بركاء بـ64 الف', '4 غرف و6 دورات مياه والفيلا جاهزة وباقي لها لمسات بسيطة وتكون جاهزة بالكامل خلال شهر تقريباً', 'متى يناسبك تزور ؟'];
  const a = factGuard(sent([...r]), RUMAIS, ALL, 'اريد اشوف تفاصيل الفله');
  assert.deepStrictEqual(a.reply_messages, ['فيلا الرميس بركاء بـ64 الف', 'متى يناسبك تزور ؟']);
  assert.deepStrictEqual(a.fact_guard, ['when_not_written']);
  const b = factGuard(sent([...r]), RUMAIS, ALL, 'متى التسليم ؟ هل جاهزة');
  assert.strictEqual(b.action, 'handoff'); assert.deepStrictEqual(b.reply_messages, []);
  assert.match(b.handoff_reason, /^سؤال ما عندي جوابه:/);
  // the saved answer of this villa itself is fine
  const c = factGuard(sent(['الفيلا جاهزة وباقي لها لمسات بسيطة بس', 'متى يناسبك تزور ؟']), RUMAIS, ALL, 'متى التسليم');
  assert.deepStrictEqual(c.reply_messages, ['الفيلا جاهزة وباقي لها لمسات بسيطة بس', 'متى يناسبك تزور ؟']);
});
test('R134 a price or an area nobody wrote: nothing is sent and Ahmed is told', () => {
  const out = factGuard(sent(['الفيلا بـ 61 الف', 'متى يناسبك تزور ؟']), RUMAIS, ALL, 'كم السعر');
  assert.strictEqual(out.action, 'handoff'); assert.deepStrictEqual(out.reply_messages, []);
  assert.match(out.handoff_reason, /^فحص المعلومات: الرد كان فيه «61 الف»/);
  // written prices and areas (64,000 → 64 الف; 300 م²; an alternative's 72 الف; what the client said) pass
  const ok = ['فيلا بـ 64 الف الأرض 300 م² والبناء 290 م²', 'وعندنا وحدة بـ 72 الف'];
  assert.deepStrictEqual(factGuard(sent([...ok]), RUMAIS, ALL, '').reply_messages, ok);
  assert.deepStrictEqual(factGuard(sent(['بـ 50 الف ما عندنا شي الحين']), RUMAIS, ALL, 'ميزانيتي ٥٠ الف').reply_messages, ['بـ 50 الف ما عندنا شي الحين']);
});
test('R134 everyday replies are left exactly as they are', () => {
  for (const r of [['وعليكم السلام ورحمة الله وبركاته', 'الفيلا متوفره ومفتوحه تقدر تشوفها', 'متى يناسبك تزور ؟'],
    ['كم ميزانيتك ؟'], ['https://www.instagram.com/reel/DgRgs_VCyq3/', 'متى يناسبك تزور ؟'], ['الافضل تشوف المنطقة بنفسك لما تزور عشان تتأكد اذا تناسبك', 'متى يناسبك تزور ؟'],
    ['تقدر تشوفه اليوم الساعة 5']]) {
    const out = factGuard(sent([...r]), RUMAIS, ALL + ' https://www.instagram.com/reel/DgRgs_VCyq3/', 'اليوم الساعة 5');
    assert.deepStrictEqual(out.reply_messages, r, r.join('|')); assert.strictEqual(out.fact_guard, undefined);
  }
});
test('R134 coordinates are read from every Google Maps link form', () => {
  const b = strip(idx.slice(idx.indexOf('export function coordsOf'), idx.indexOf('async function resolveCoords')).replace(/\): \{ lat: number; lng: number \} \| null \{/, ') {'));
  const coordsOf = new Function(`${b}; return coordsOf;`)();
  assert.deepStrictEqual(coordsOf('https://maps.google.com/?q=23.697748,57.982735'), { lat: 23.697748, lng: 57.982735 });
  assert.deepStrictEqual(coordsOf('https://maps.google.com?q=23.6756055,57.9759753&entry=gps'), { lat: 23.6756055, lng: 57.9759753 });
  assert.deepStrictEqual(coordsOf('https://www.google.com/maps/place/x/@23.61,58.2,15z'), { lat: 23.61, lng: 58.2 });
  assert.strictEqual(coordsOf('https://maps.app.goo.gl/iPwzBvuWk2Jtj97s5'), null);
  assert.strictEqual(coordsOf('https://www.google.com/maps/@35.50924,139.76981,15z'), null); // outside Oman
});
test('R134 95899468: an office note in the reply goes, the rest of the ad stays', () => {
  const ad = 'فيلا جديدة في الرميس بركاء\nالأرض 300 م² والبناء 290 م²\nالسعر 64 الف\nهامش التفاوض 1000 فقط';
  const out = factGuard(sent([ad, 'متى يناسبك تزور ؟']), RUMAIS, ALL + ' 1000', '');
  assert.deepStrictEqual(out.reply_messages, ['فيلا جديدة في الرميس بركاء\nالأرض 300 م² والبناء 290 م²\nالسعر 64 الف', 'متى يناسبك تزور ؟']);
  assert.deepStrictEqual(out.fact_guard, ['office_note']);
  // R80's commission answer is not an office note
  const c = ['ما عليك عمولة للمكتب', 'العمولة على الطرف المفوض وهو المالك'];
  assert.deepStrictEqual(factGuard(sent([...c]), RUMAIS, ALL, 'كم العمولة').reply_messages, c);
});
test('R134 a description with office notes is not ad text', () => {
  const pub = idx.slice(idx.indexOf('function publicText'), idx.indexOf('// Internal type codes'));
  const fn = new Function(`${strip(pub)}; return adText;`)();
  const d = 'فيلا جديدة، الرميس بركاء، جنب الفيلا الكبيرة لنفس المالك. الأرض 300 م² والبناء 290 م². بدون مطبخ: المشتري يسويه. هامش التفاوض 1000 فقط. المالك أكد 28 نوفمبر إن المشتري الثاني مب جاد ونسوقها.';
  const t = fn(d);
  assert.ok(!/هامش|المالك|المشتري الثاني/.test(t), t);
  assert.ok(/الأرض 300/.test(t), t);
  const ad = 'فيلا للبيع في الصومحان جنوب\nالفيلا مكونة من طابقين\nغرفة نوم\nمجلس واسع';
  assert.strictEqual(fn(ad), ad);
});

test('R135 negotiation room, a lower / last price or a discount never goes out; the fixed wordings do', () => {
  const bad = [
    ['السعر 64 الف وممكن ينزل شوي لو جاد', 'متى يناسبك تزور ؟'],
    ['آخر سعر 62 الف', 'متى يناسبك تزور ؟'],
    ['فيه مجال بسيط في السعر', 'متى يناسبك تزور ؟'],
    ['المالك يقبل بـ 63 الف'],
    ['السعر قابل للتفاوض', 'متى يناسبك تزور ؟'],
    ['بنراعيك في السعر ان شاء الله'],
    ['نقدر نعطيك خصم 1000 لو دفعت كاش'],
    ['شوف العقار أول واذا ناسبك نقدر ننزل لك 2000'],
  ];
  for (const r of bad) {
    const out = factGuard(sent([...r]), RUMAIS, ALL + ' 62 63 2000 1000', 'كم آخر سعر');
    const t = out.reply_messages.join('|');
    assert.ok(!/ينزل|ننزل|مجال|يقبل|قابل للتفاوض|بنراعيك|خصم|آخر سعر|62|63|2000/.test(t), t);
    assert.ok(out.reply_messages.some((x) => x.includes('نلتقي عند العقار') || x.includes('شوف العقار')), t);
    assert.ok(out.fact_guard.includes('negotiation'), t);
  }
  for (const r of [['شوف العقار أول واذا ناسبك نتكلم في السعر', 'متى يناسبك تزور ؟'], ['بالنسبة للسعر نعم ثابت لهذه الفيلا'],
    ['بالنسبة للسعر نتكلم فيه لما نلتقي عند العقار او تزورنا في المكتب'], ['السعر النهائي والخصم مع المطور في الاجتماع'],
    ['الفيلا بـ 64 الف', 'تقدر تنزل اللوكيشن من الرابط']]) {
    const out = factGuard(sent([...r]), RUMAIS, ALL, 'كم آخر سعر');
    assert.deepStrictEqual(out.reply_messages, r, r.join('|'));
  }
});

test('R135 a video link nobody gave the model never goes out; a property reel or the client\'s link does', () => {
  const own = RUMAIS + ' | رابط الفيديو (ترسله إذا طلب فيديو): https://www.instagram.com/reel/DgRgs_VCyq3/';
  const ok = factGuard(sent(['https://www.instagram.com/reel/DgRgs_VCyq3/', 'متى يناسبك تزور ؟']), own, ALL, 'ممكن الفيديو');
  assert.deepStrictEqual(ok.reply_messages, ['https://www.instagram.com/reel/DgRgs_VCyq3/', 'متى يناسبك تزور ؟']);
  const bad = factGuard(sent(['https://www.instagram.com/reel/XyZfake123/', 'متى يناسبك تزور ؟']), own, ALL, 'ممكن الفيديو');
  assert.deepStrictEqual(bad.reply_messages, ['متى يناسبك تزور ؟']); assert.deepStrictEqual(bad.fact_guard, ['link_not_written']);
  const only = factGuard(sent(['https://www.instagram.com/reel/XyZfake123/']), own, ALL, 'ممكن الفيديو');
  assert.strictEqual(only.action, 'handoff'); assert.match(only.handoff_reason, /^فحص المعلومات: الرد كان فيه رابط/);
  const said = factGuard(sent(['https://www.instagram.com/reel/AbCclient9/', 'هذا الإعلان انباع']), own, ALL, 'https://www.instagram.com/reel/AbCclient9/?igsh=x');
  assert.strictEqual(said.reply_messages.length, 2);
});

test('R135 the client\'s own location is read from what he sent', () => {
  const b = strip(idx.slice(idx.indexOf('export function clientPoint'), idx.indexOf('async function attachClientDistances')).replace(/\): \{ lat: number; lng: number \} \| null \{/, ') {'));
  const clientPoint = new Function(`${b}; return clientPoint;`)();
  assert.deepStrictEqual(clientPoint('انا فالرميس الحبيب 23.6692507 | 58.0134688 الإستراحة'), { lat: 23.6692507, lng: 58.0134688 });
  assert.deepStrictEqual(clientPoint('https://maps.google.com/?q=23.61,58.2'), { lat: 23.61, lng: 58.2 });
  assert.strictEqual(clientPoint('السعر 64.000 | 290.000'), null);
  assert.strictEqual(clientPoint('كم السعر'), null);
});

test('R135 98272287: he says he saw it and asks the last price: no «شوف العقار أول», Ahmed answers (مشتري جاد)', () => {
  const said = 'صراحة مرينا هناك وحصلت المالك موجود، طيب دخلت وألقيت نظرة على كل المرافق. ما شاء الله البيت زين، فمبدئياً عجبني … تقريباً كم آخر سعر البيت؟';
  const out = factGuard(sent(['الحمدلله', 'شوف العقار أول واذا ناسبك نتكلم في السعر', 'متى يناسبك تزور ؟']), RUMAIS, ALL, said);
  assert.strictEqual(out.action, 'handoff'); assert.deepStrictEqual(out.reply_messages, []);
  assert.match(out.handoff_reason, /^مشتري جاد:/);
  // a client who has not seen it still gets «شوف العقار أول»
  const r = ['شوف العقار أول واذا ناسبك نتكلم في السعر', 'متى يناسبك تزور ؟'];
  assert.deepStrictEqual(factGuard(sent([...r]), RUMAIS, ALL, 'كم آخر سعر للفيلا').reply_messages, r);
});
test('R135 «شفت الإعلان وعجبني» is not a visit', () => {
  const r = ['شوف العقار أول واذا ناسبك نتكلم في السعر', 'متى يناسبك تزور ؟'];
  assert.deepStrictEqual(factGuard(sent([...r]), RUMAIS, ALL, 'شفت الاعلان وعجبني كم آخر سعر').reply_messages, r);
});
test('R135 the «شوف العقار أول» line comes before the questions', () => {
  const out = factGuard(sent(['متى يناسبك تزور ؟', 'اسمك الكريم ؟', 'شوف العقار أول واذا ناسبك نتكلم في السعر']), RUMAIS, ALL, 'كم آخر سعر');
  assert.deepStrictEqual(out.reply_messages, ['شوف العقار أول واذا ناسبك نتكلم في السعر', 'متى يناسبك تزور ؟', 'اسمك الكريم ؟']);
});

test('98187422 (1 Dec): the price line is added only when the client talked price', () => {
  const RENT = '- id=92c3 | فيلا للإيجار | الرميس، 340 ريال شهرياً';
  const reply = () => sent(['للإيجار فيلا في الرميس بركاء\nالإيجار: 340 ريال شهرياً', 'الإيجار قابل للتفاوض بعد المعاينة', 'تحب تشوفها ؟']);
  let out = factGuard(reply(), RENT, RENT, 'هذا اقصد بكم الإيجار والتفاصيل');
  assert.deepStrictEqual(out.reply_messages, ['للإيجار فيلا في الرميس بركاء\nالإيجار: 340 ريال شهرياً', 'تحب تشوفها ؟']);
  // price talk in any other words keeps the line, and a reply is never left empty
  for (const q of ['اخر كم', 'كم نهايته', 'يقبل 300 ؟', 'آخر شي كم', 'في مجال ؟', 'تنزلون شوي ؟', 'ينقص شوي ؟', 'اقل شي كم', 'غالي', 'بكم الإيجار']) {
    const o = factGuard(sent(['السعر قابل للتفاوض البسيط']), RENT, RENT, q);
    assert.deepStrictEqual(o.reply_messages, ['بالنسبة للسعر نتكلم فيه لما نلتقي عند العقار او تزورنا في المكتب'], q);
  }
  assert.ok(factGuard(reply(), RENT, RENT, 'كم نهايته').reply_messages.includes('بالنسبة للسعر نتكلم فيه لما نلتقي عند العقار او تزورنا في المكتب'));
  out = factGuard(reply(), RENT, RENT, 'بكم الإيجار وفيه تفاوض ؟');
  assert.ok(out.reply_messages.includes('بالنسبة للسعر نتكلم فيه لما نلتقي عند العقار او تزورنا في المكتب'), out.reply_messages.join('|'));
});
