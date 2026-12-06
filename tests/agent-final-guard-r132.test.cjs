'use strict';
// R132 (Ahmed 28 Nov 2026: «لازم يكون في شيء يوقف هذه الأغلاط»): regression cases from replies really sent 27-28 Nov.
const test = require('node:test'); const assert = require('node:assert'); const fs = require('node:fs'); const path = require('node:path');
const idx = fs.readFileSync(path.join(__dirname, '../supabase/functions/whatsapp-reply-agent/index.ts'), 'utf8');
const re = (name) => { const m = idx.match(new RegExp(`const ${name} = (\\/.+\\/[a-z]*);`)); assert.ok(m, name); return eval(m[1]); };
// the final guard, loaded as plain JS (types stripped)
const block = idx.split('// <final-send-guard>')[1].split('// </final-send-guard>')[0]
  .replace(/export function/g, 'function').replace(/:\s*(any|string|number|boolean)(\[\])?/g, '').replace(/export const/g, 'const').replace(/new Set<string>\(/g, 'new Set(');
const finalSendGuard = new Function(`${block}; return finalSendGuard;`)();
const run = (reply, action = 'none', recent = []) => finalSendGuard({ reply_messages: reply, action }, recent, Date.parse('2026-11-28T08:00:00Z')).reply_messages;

test('R132 «ان شاء الله» twice becomes once (96930764, 95505576, 77341712)', () => {
  const r = run(['تمام ان شاء الله', 'ان شاء الله برسلك الموقع'], 'send_location');
  assert.deepStrictEqual(r, ['تمام', 'ان شاء الله برسلك الموقع']);
  assert.deepStrictEqual(run(['تمام ان شاء الله ان شاء الله']), ['تمام ان شاء الله']);
});
test('R132 a location promise with no location becomes the «متى بتروح» question', () => {
  const r = run(['تمام ان شاء الله', 'ان شاء الله برسلك الموقع']);
  assert.ok(!r.some((t) => /برسلك/.test(t)), r.join('|'));
  assert.ok(r.includes('متى بتروح ؟ عشان ارسلك اللوكيشن على طول'));
  const r2 = run(['ان شاء الله برسلك الموقع', 'متى يناسبك تزور ؟']);
  assert.deepStrictEqual(r2, ['متى بتروح ؟ عشان ارسلك اللوكيشن على طول']);
  // with the location going out the promise words may stay
  assert.deepStrictEqual(run(['تمام برسلك الموقع'], 'send_location'), ['تمام برسلك الموقع']);
});
test('R132 the same line twice, or sent in the last 15 minutes, is dropped (74774769)', () => {
  const sold = 'الفيلا اللي في الهرم انباعت';
  const recent = [{ direction: 'outbound', body: `الفيلا اللي في الهرم اللي ارسلتها انباعت\n${sold}`, message_timestamp: '2026-11-28T07:55:00Z' }];
  assert.deepStrictEqual(run(['وعليكم السلام ورحمة الله وبركاته', sold], 'none', recent), ['وعليكم السلام ورحمة الله وبركاته']);
  // older than 15 minutes: it may go again
  const old = [{ direction: 'outbound', body: sold, message_timestamp: '2026-11-28T07:30:00Z' }];
  assert.deepStrictEqual(run([sold], 'none', old), [sold]);
  assert.deepStrictEqual(run(['تمام', 'تمام']), ['تمام']);
  // short lines («تفضل», «متى يناسبك تزور ؟») are not held back by the 15 minutes
  assert.deepStrictEqual(run(['تفضل'], 'none', [{ direction: 'outbound', body: 'تفضل', message_timestamp: '2026-11-28T07:59:00Z' }]), ['تفضل']);
});
test('R132 a clean reply is left exactly as it is', () => {
  const out = finalSendGuard({ reply_messages: ['متوفره', 'متى يناسبك تزور ؟'], action: 'none' }, [], Date.now());
  assert.deepStrictEqual(out.reply_messages, ['متوفره', 'متى يناسبك تزور ؟']);
  assert.strictEqual(out.final_guard, undefined);
});
test('R132 the guard runs just before sending, on the messages of the last 15 minutes', () => {
  assert.match(idx, /finalSendGuard\(out, ro\.data \|\| \[\], Date\.now\(\), saidRecent(, newestInFG(, budgetFG)?)?\)/);
  assert.ok(idx.indexOf('finalSendGuard(out, ro.data') < idx.indexOf('const autoSend = !review'));
});
test('R132 money, salary and rooms are not a visit time (Ammar 96956265)', () => {
  const m = idx.match(/const TIME_SAID = (\/.+\/);\n/); assert.ok(m);
  const T = eval(m[1]);
  for (const s of ['راتبي حدود ٧٠٠ ريال وزارة الدفاع', 'خبروني نعطيك لين ٦٨ الف', 'أنا عندي قرض شخصي باقي عليه ٦ الف تقريباً', 'بس عندي استفسار قبل', 'ابي 4 غرف', 'مساحة 300 متر'])
    assert.ok(!T.test(s), s);
  for (const s of ['ع الساعه 4 بكون هناك', 'اليوم ف حدود س ٥', 'بكره العصر', 'الحين', 'بعد شوي', 'الساعة 5:30', 'بجي 6'])
    assert.ok(T.test(s), s);
  // no «برسلك الموقع» promise in the R11 hold
  assert.doesNotMatch(idx, /"ان شاء الله برسلك الموقع", "متى يناسبك تزور ؟"\]/);
});
test('R132 a client standing at the house has seen it; «كم اخرك» is a price question (99685443)', () => {
  const SV = re('SAID_VISITED');
  for (const s of ['الحين انا عنده البيت', 'انا عند الفيلا', 'احنا قدام البيت']) assert.ok(SV.test(s), s);
  for (const s of ['رجعنا البيت ع العصر ان شاء الله نمر', 'انا في البيت', 'ما زرت']) assert.ok(!SV.test(s), s);
  const m = idx.match(/const NEGO_ASK = (\/.+\/);/); const N = eval(m[1]);
  for (const s of ['طيب السعر كم اخرك', 'كم آخرها', 'آخر سعر']) assert.ok(N.test(s), s);
  assert.ok(!N.test('متى تاخرك الشغل'));
});
test('R132 database guards: missed call skips a live chat, the reply watch alerts Ahmed', () => {
  const sql = fs.readFileSync(path.join(__dirname, '../db/changes/172-reply-guards.forward.sql'), 'utf8');
  assert.match(sql, /v_reason := 'chat_active'/);
  assert.match(sql, /interval '30 minutes'/);
  assert.match(sql, /'waiting:' \|\| w\.id/);
  assert.match(sql, /'loc_promise:' \|\| w\.id/);
  assert.match(sql, /cron\.schedule\('reply_watch'/);
  const out = fs.readFileSync(path.join(__dirname, '../supabase/functions/whatsapp-outreach/index.ts'), 'utf8');
  assert.match(out, /body\.ilike\.%\$\{k\}%/);
});
test('R132 no hour the client never said (dry run 96930764 «اليوم العصر»)', () => {
  const g = (reply, said) => finalSendGuard({ reply_messages: reply, action: 'send_location' }, [], Date.now(), said).reply_messages;
  assert.deepStrictEqual(g(['تفضل هذا الموقع', 'تمام البيت مفتوح تقدر تشوفه اليوم الساعة 4'], 'اليوم العصر'), ['تفضل هذا الموقع', 'تمام البيت مفتوح تقدر تشوفه اليوم']);
  assert.deepStrictEqual(g(['البيت مفتوح تقدر تشوفه اليوم الساعة 5'], 'اليوم ف حدود س ٥'), ['البيت مفتوح تقدر تشوفه اليوم الساعة 5']);
});
test('R132 going to the bank is not going to the house (dry run Ammar)', () => {
  const m = idx.match(/const ELSEWHERE_R132 = (\/.+\/g);/); assert.ok(m); const E = eval(m[1]);
  const NOW = re('COMING_NOW');
  assert.ok(!NOW.test('أنا رايح البنك مستفسر خبروني نعطيك لين ٦٨ الف'.replace(E, ' ')));
  assert.ok(NOW.test('الحين أنا رايح صوب هناك'.replace(E, ' ')));
  assert.ok(NOW.test('بعد شويا نروح'.replace(E, ' ')));
});
test('R132 a sold notice already said in the chat is not said again (Hamza 98272287)', () => {
  assert.match(idx, /select\("id,property_id,messages,created_at"\)/);
  assert.match(idx, /!history\.some\(\(h: any\) => h\.direction === "outbound" && \/انحجز\|انباع\|ابتاع\/\.test/);
});

test('R176: «العفو على التأخير» becomes «السموحة على التأخير»', () => {
  assert.deepStrictEqual(run(['العفو على التأخير', 'متوفره']), ['السموحة على التأخير', 'متوفره']);
  assert.deepStrictEqual(run(['هلا العفو عالتاخير الفيلا متوفره']), ['هلا السموحة على التأخير الفيلا متوفره']);
  assert.deepStrictEqual(run(['العفو']), ['العفو']);
});
