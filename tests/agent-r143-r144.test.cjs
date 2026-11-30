'use strict';
// R143 / R144 (30 Nov 2026): owner question without the model's property id, «لقيت» after «إذا», reserved ≠ sold, bank fit, declined.
const test = require('node:test'); const assert = require('node:assert'); const fs = require('node:fs'); const path = require('node:path');
const idx = fs.readFileSync(path.join(__dirname, '../supabase/functions/whatsapp-reply-agent/index.ts'), 'utf8');
const strip = (s) => s.replace(/export function/g, 'function').replace(/export const/g, 'const').replace(/:\s*(any|string|number|boolean|unknown)(\[\])?/g, '');
const grab = (start, end) => strip(idx.slice(idx.indexOf(start), idx.indexOf(end)));
const code = grab('export const BANK_FIT_RE', '// after the last guards: the chat is kept');
const { soldWordFix, recentPropOf, BANK_FIT_RE, DECLINED_RE, VISIT_Q_LINE, declinedProperty, R143_OTHER_PROP, r145Lines } = new Function(`${code}; return { soldWordFix, recentPropOf, BANK_FIT_RE, DECLINED_RE, VISIT_Q_LINE, declinedProperty, R143_OTHER_PROP, r145Lines };`)();

test('R143 property of the last sent reply is used when the model left it empty (حمد الفارسي)', () => {
  const props = [{ id: 'a' }, { id: 'b' }];
  assert.strictEqual(recentPropOf([{ property_id: null }, { property_id: 'b' }, { property_id: 'a' }], props).id, 'b');
  assert.strictEqual(recentPropOf([{ property_id: 'gone' }], props), null);
  assert.strictEqual(recentPropOf([], props), null);
});
test('R144b reserved villa is «انحجزت», not «انباعت» (محسن الجابري)', () => {
  const rows = [{ status: 'reserved', price: 59000 }, { status: 'sold', price: 61000 }];
  const r = soldWordFix(['الفيلا اللي بـ59 الف انباعت والمتوفر عندنا في الرميس بـ64 الف وبـ72 الف', 'أي وحدة تقصد ؟'], rows);
  assert.ok(r.changed); assert.match(r.texts[0], /59 الف انحجزت والمتوفر/); assert.match(r.texts[0], /بـ64 الف وبـ72 الف/);
  assert.ok(!soldWordFix(['الفيلا اللي بـ61 الف انباعت'], rows).changed);
  assert.ok(!soldWordFix(['انباعت الفيلا'], rows).changed);
  // the same price on a sold one too: left alone
  assert.ok(!soldWordFix(['اللي بـ59 الف انباعت'], [...rows, { status: 'sold', price: 59000 }]).changed);
});
test('R144c a line that says the villa fits his bank amount (عمار الغيلاني)', () => {
  assert.ok(BANK_FIT_RE.test('الفيلا اللي بـ64 الف تدخل في مبلغ البنك'));
  assert.ok(!BANK_FIT_RE.test('الشراء عن طريق تمويل البنك ما فيه مانع'));
  assert.ok(!BANK_FIT_RE.test('الافضل تطلع البنك اول'));
});
test('R144d he turned the property down: no visit question (أبو علي)', () => {
  assert.ok(DECLINED_RE.test('خسارة للأسف م مناسب الموقع لنا نريد شوي اقرب'));
  assert.ok(DECLINED_RE.test('ما يناسبني الموقع'));
  assert.ok(!DECLINED_RE.test('متى يناسبك ؟'));
  assert.ok(VISIT_Q_LINE.test('متى يناسبك تزور ؟'));
  assert.ok(!VISIT_Q_LINE.test('في اي منطقة تفضل تكون اقرب لك ؟'));
});
test('R144 «لقيت» after «إذا» / a request for details is a search, not «حصلت» (عمار البلوشي)', () => {
  const m = idx.match(/const STILL_SEARCHING = (\/.*\/);/); assert.ok(m);
  const re = eval(m[1]);
  assert.ok(re.test('حياك أخوي، 72 ألف واجد وايد، بس ترسل لي التفاصيل'));
  assert.ok(re.test('شوف بعد إذا لقيت صوب الشخاخيط'));
  assert.ok(!re.test('هلا أخوي، خلاص أنا حصلت بيت، يزاك الله خير وما قصرت.'));
});

test('review fixes 30 Nov: rescheduling, «مب بعيد», bank wording, sold gap, other property', () => {
  assert.ok(declinedProperty('خسارة للأسف م مناسب الموقع لنا نريد شوي اقرب'));
  assert.ok(!declinedProperty('اليوم ما يناسبني، بكرة العصر'));
  assert.ok(!declinedProperty('مب بعيد علي'));
  assert.ok(!declinedProperty('ما يناسبني الموقع؟'));
  assert.ok(BANK_FIT_RE.test('في حدود مبلغ البنك'));
  assert.ok(BANK_FIT_RE.test('فيلا الرميس بـ 64 الف هي اللي تناسب المبلغ اللي عطاك البنك'));
  assert.ok(!BANK_FIT_RE.test('يناسبك تزور بعد ما تخلص من البنك ؟'));
  assert.ok(BANK_FIT_RE.test('مبلغ البنك يغطيها'));
  assert.ok(!BANK_FIT_RE.test('ضمن تمويل البنك الإسكاني'));
  const rows = [{ status: 'reserved', price: 59000 }];
  assert.ok(!soldWordFix(['اللي بـ59 الف موجودة، والثانية في الموقع انباعت'], rows).changed);
  assert.ok(R143_OTHER_PROP.test('https://www.instagram.com/reel/x'));
  assert.ok(R143_OTHER_PROP.test('اللي بـ72 فيها خارطة؟'));
  assert.ok(!R143_OTHER_PROP.test('خارطة البناء موجوده؟'));
});
test('owner question topic is cut at 400 so the 160 check works', () => {
  assert.match(idx, /trim\(\)\.slice\(0, 400\);/);
  assert.match(idx, /topic\.length > 160/);
});

test('R145 open villa: the hour is asked; a buyer is asked cash or bank once', () => {
  const ctx = (o) => Object.assign({ history: [{ direction: 'inbound', body: 'ابي ازورها باكر' }], action: 'send_location', prop: { visit_method: 'open', map_url: 'https://maps.app.goo.gl/x' }, viewingTime: null, category: 'buyer', purpose: 'sale', paymentKnown: false, hourSaidRe: /الساع[ةه]\s*[0-9]|العصر|الصبح|الحين/, askHourRe: /كم\s*الساع[ةه]/ }, o);
  let r = r145Lines(['تفضل هذا الموقع، الفيلا مفتوحة تقدر تشوفها على راحتك'], ctx({}));
  assert.ok(r.flags.guard_open_hour); assert.ok(!r.flags.guard_pay_asked); assert.match(r.texts[1], /كم الساعة/);
  // he gave the hour: the payment question goes instead
  r = r145Lines(['تمام نشوفك الساعة 4'], ctx({ action: 'none', viewingTime: '16:00' }));
  assert.ok(r.flags.guard_pay_asked && !r.flags.guard_open_hour);
  // he already said bank, or we asked before, or it is a rent: nothing
  assert.ok(!r145Lines(['تمام'], ctx({ action: 'none', viewingTime: '16:00', history: [{ direction: 'inbound', body: 'عن طريق البنك' }] })).flags.guard_pay_asked);
  assert.ok(!r145Lines(['تمام'], ctx({ action: 'none', viewingTime: '16:00', history: [{ direction: 'outbound', body: 'وبالنسبة للشراء بيكون كاش ولا عن طريق البنك ؟' }] })).flags.guard_pay_asked);
  assert.ok(!r145Lines(['تمام'], ctx({ action: 'none', viewingTime: '16:00', purpose: 'rent' })).flags.guard_pay_asked);
  assert.ok(!r145Lines(['تفضل هذا الموقع الفيلا مفتوحة\nمتى ناوي تمر تشوفها ؟'], ctx({})).flags.guard_open_hour);
  // the reply was silence (a hold, a thanks-only turn): it stays silent
  assert.ok(!r145Lines([], ctx({ action: 'none', viewingTime: '16:00' })).flags.guard_pay_asked);
  assert.ok(!r145Lines(['تفضل'], ctx({ prop: { visit_method: 'open' } })).flags.guard_open_hour, 'no map, no hour question');
  assert.ok(!r145Lines(['تفضل', 'تحب تشوف خيارات ثانية ؟'], ctx({})).flags.guard_open_hour, 'one question only');
  assert.ok(!r145Lines(['تفضل'], ctx({ history: [{ direction: 'outbound', body: 'كم الساعة تقريباً بتمر عليها ؟' }, { direction: 'inbound', body: 'ارسل اللوكيشن' }] })).flags.guard_open_hour, 'asked once');
  assert.ok(!r145Lines(['تمام'], ctx({ action: 'none', viewingTime: '16:00', history: [{ direction: 'outbound', body: 'بنك او كاش ؟' }] })).flags.guard_pay_asked);
  assert.ok(r145Lines(['تمام'], ctx({ action: 'none', viewingTime: '16:00', history: [{ direction: 'inbound', body: 'نقدر نشوفها العصر' }] })).flags.guard_pay_asked, '«نقدر» is not cash');
  // he said now: no hour question
  assert.ok(!r145Lines(['تفضل'], ctx({ history: [{ direction: 'inbound', body: 'انا الحين في بركاء' }] })).flags.guard_open_hour);
});
