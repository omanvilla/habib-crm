'use strict';
// R178 (Ahmed 6 Dec 2026: «اريد طريقة نتجنب هذه الاخطاء بالكامل … انت والعقل تكونوا نفس الردود»): the brain's last check carries
// the same fixed checks as crm_repair_private.reply_precheck (SQL226) that threads run before sending by hand.
const test = require('node:test'); const assert = require('node:assert'); const fs = require('node:fs'); const path = require('node:path');
const idx = fs.readFileSync(path.join(__dirname, '../supabase/functions/whatsapp-reply-agent/index.ts'), 'utf8');
const block = idx.split('// <final-send-guard>')[1].split('// </final-send-guard>')[0]
  .replace(/export function/g, 'function').replace(/:\s*(any|string|number|boolean)(\[\])?/g, '').replace(/export const/g, 'const').replace(/new Set<string>\(/g, 'new Set(');
const lib = new Function(`${block}; return { finalSendGuard, fgBudget, FG_MORE_LINE };`)();
const run = (reply, said = '', category = 'buyer') => lib.finalSendGuard({ reply_messages: reply, action: 'none', category }, [], Date.parse('2026-12-06T08:00:00Z'), said);

test('R178a «مكتب بركاء» becomes «مكتبنا في الخوض» (1.26)', () => {
  const o = run(['بكره الساعة 8:30 الصبح في مكتب بركاء ان شاء الله']);
  assert.ok(o.reply_messages[0].includes('مكتبنا في الخوض') && !/بركاء/.test(o.reply_messages[0]), o.reply_messages[0]);
  assert.ok(o.final_guard.includes('office_khoudh'));
});
test('R178b «نعتذر» becomes «السموحة»', () => {
  assert.strictEqual(run(['نعتذر منك كان في خلل شوية في الواتساب']).reply_messages[0], 'السموحة كان في خلل شوية في الواتساب');
});
test('R178c a broker promise line is dropped, the office invite stays (4.2هـ)', () => {
  const o = run(['حقك محفوظ وبيكون لك نصيب\nتعال المكتب وبنتفاهم ان شاء الله على كل شي'], '', 'broker');
  assert.deepStrictEqual(o.reply_messages, ['تعال المكتب وبنتفاهم ان شاء الله على كل شي']);
});
test('R178d budget 35–40 and a 64k villa: «تقدر تزيد شوي ؟» instead of the visit question (audit R22, 6 Dec)', () => {
  const said = 'حدود\n٣٥ الى ٤٠ الف\nيعني بيت زين ما صغير متوسط\nهذا بكم';
  const o = run(['في الرميس أقرب شي عندنا فيلا بـ 64 الف\nمساحة الأرض 300 م² والبناء 290 م²\nهذي الفيلا ؟'], said);
  const all = o.reply_messages.join('\n');
  assert.ok(all.includes(lib.FG_MORE_LINE), all);
  assert.ok(!/هذي الفيلا ؟/.test(all), all);
  assert.ok(o.final_guard.includes('r178_budget'));
});
test('R178d leaves alone: no budget said, price inside the budget, a tenant, an «تقدر تزيد» already there, «عندي 25 سنة»', () => {
  const r = ['عندنا فيلا بـ 64 الف\nمتى يناسبك تزور ؟'];
  assert.deepStrictEqual(run(r, 'كم سعرها').reply_messages, r);
  assert.deepStrictEqual(run(r, 'ميزانيتي 65 الف').reply_messages, r);
  assert.deepStrictEqual(run(r, 'ميزانيتي 40 الف', 'tenant').reply_messages, r);
  const has = ['عندنا فيلا بـ 64 الف\nتقدر تزيد شوي ؟'];
  assert.deepStrictEqual(run(has, 'ميزانيتي 40 الف').reply_messages, has);
  assert.deepStrictEqual(run(r, 'عندي 25 سنة في الشغل').reply_messages, r);
  assert.strictEqual(lib.fgBudget('الإيجار في حدود 200 بالشهر'), 0);
  assert.strictEqual(lib.fgBudget('معي 45 الف كاش'), 45);
  assert.strictEqual(lib.fgBudget('budget 50k'), 50);
});
test('R178 the SQL pre-send check (SQL226) and the brain list the same fixed mistakes', () => {
  const sql = fs.readFileSync(path.join(__dirname, '../db/changes/226-reply-mistakes-guard.forward.sql'), 'utf8');
  for (const code of ['office_barka', 'natazir', 'broker_promise', 'afw_delay', 'punct', 'haya']) assert.ok(sql.includes(`'${code}'`), code);
  assert.ok(/agent_final_guard/.test(sql));
});
const run5 = (reply, newest, category = 'seller') => lib.finalSendGuard({ reply_messages: reply, action: 'none', category }, [], Date.parse('2026-12-06T08:00:00Z'), newest, newest);
test('R178e «كيف ماشي زبائن» answered «الحمدلله» goes to us instead (الشاعر, 5 Dec)', () => {
  const o = run5(['الحمدلله'], 'مساء الخير اختي\nكيف ماشي زبائن');
  assert.deepStrictEqual(o.reply_messages, []);
  assert.strictEqual(o.action, 'handoff');
  assert.ok(o.final_guard.includes('filler_to_question') && o.handoff_reason.includes('كيف ماشي زبائن'));
  assert.strictEqual(run5(['تمام'], 'متى تقدر تجي تشوف الفيلا').action, 'handoff');
});
test('R178e leaves alone: thanks, how-are-you, a statement, a real answer, a media action', () => {
  for (const [r, n] of [[['العفو'], 'مشكور'], [['العفو'], 'طيب شكرا جزاك الله خير'], [['الحمدلله بخير'], 'السلام عليكم كيف حالك ؟'],
    [['الحمدلله'], 'كيفك اخوي ؟'], [['تمام'], 'تم شيخ ف طريق حالياً'], [['تمام'], 'الحين رايح اشوف البيت']]) {
    const o = run5(r, n);
    assert.notStrictEqual(o.action, 'handoff', `${r} / ${n}`);
    assert.deepStrictEqual(o.reply_messages, r);
  }
  const loc = lib.finalSendGuard({ reply_messages: ['تمام'], action: 'send_location' }, [], 0, 'وين الموقع ؟', 'وين الموقع ؟');
  assert.strictEqual(loc.action, 'send_location');
});
test('R178f an owner asking how his listing is doing goes to us (no model guess)', () => {
  for (const n of ['مساء الخير اختي\nكيف ماشي زبائن', 'حد سأل عن الفلل ؟', 'شو اخبار الفلل', 'ما شي زباين']) {
    const o = run5(['الحمدلله في زبائن بس أغلبهم يدوروا مساحات أكبر', 'اسمك الكريم ؟'], n, 'seller');
    assert.strictEqual(o.action, 'handoff', n); assert.deepStrictEqual(o.reply_messages, []); assert.ok(o.final_guard.includes('owner_status'));
  }
  const buyer = run5(['عندنا فيلا في الرميس بـ 64 الف'], 'حد سأل عن الفلل ؟', 'buyer');
  assert.notStrictEqual(buyer.action, 'handoff');
  const other = run5(['تمام'], 'متى تقدر تمر تصور الفيلا', 'seller');
  assert.ok(!(other.final_guard || []).includes('owner_status'));
});
test('R178d reads the budget from his last messages, newest first (golden 41: budget 5 messages back)', () => {
  const msgs = ['حدود', '٣٥ الى ٤٠ الف', 'يعني بيت زين ما صغير متوسط', 'نادية الحسنيه', 'هذا بكم', 'هذا ☝🏽', 'راميس', 'ما شيء سعر'];
  const o = lib.finalSendGuard({ reply_messages: ['للبيع فيلا جديدة في الرميس بركاء\nالسعر: 64,000 ريال', 'هذي الفيلا ؟', 'متى يناسبك تزور ؟'], action: 'none', category: 'buyer' }, [], 0, msgs.slice(-4).join(' '), 'ما شيء سعر', msgs);
  const all = o.reply_messages.join('\n');
  assert.ok(all.includes(lib.FG_MORE_LINE) && !/هذي الفيلا ؟|متى يناسبك تزور/.test(all), all);
  const later = lib.finalSendGuard({ reply_messages: ['فيلا بـ 64 الف', 'متى يناسبك تزور ؟'], action: 'none', category: 'buyer' }, [], 0, '', '', ['ميزانيتي 40 الف', 'خلاص ميزانيتي 65 الف']);
  assert.ok(!(later.final_guard || []).includes('r178_budget'));
});
test('R178d a «ما عندنا … بحدود 59 الف» line is not a price above the budget', () => {
  const o = lib.finalSendGuard({ reply_messages: ['حالياً ما عندنا شي بحدود 59 الف في الرميس\nاول ما يتوفر بتواصل معك'], action: 'none', category: 'buyer' }, [], 0, '', '', ['ميزانيتي 55 الف']);
  assert.ok(!(o.final_guard || []).includes('r178_budget'));
});
test('R178d «معينة» is not «معي», and a long message is not joined to the next one', () => {
  assert.strictEqual(lib.fgBudget('ماقي موصفات معينة\nاقل من 100 الف'), 0);
  const o = lib.finalSendGuard({ reply_messages: ['الفلل المتوفره حاليا تبدأ من 69 الف'], action: 'none', category: 'buyer' }, [], 0, '', '',
    ['ما مكتوب شي بس مكتوب بركاء يعني فلل في بركاء معي؟ وش اللي مكتوب وش المعطيات', 'السعر ٢٠ الف', 'فلل']);
  assert.ok(!(o.final_guard || []).includes('r178_budget'));
});
test('R178g a bare refusal («لا اخت رانيا ما ينفع») never goes alone (1.31)', () => {
  const o = run5(['لا اخت رانيا ما ينفع'], 'نحجز البيت بالكاش ولما يطلع دفتر الشيكات نشتغل فيهم', 'tenant');
  assert.deepStrictEqual(o.reply_messages, []); assert.strictEqual(o.action, 'handoff'); assert.ok(o.final_guard.includes('bare_refusal'));
  for (const r of [['الإيجار يكون 12 شيك وشيك ضمان والشهر الأول كاش ما في مشكلة'], ['لا احنا مكتب وساطة والعقارات بأسماء ملاكها'], ['لا ما متوفر شاليه للايجار يوم الأربعاء'],
    ['التبادل ما ينفع عندنا لان احنا نشتغل بيع وشراء بس']]) {
    assert.ok(!(run5(r, 'سؤال', 'tenant').final_guard || []).includes('bare_refusal'), r[0]);
  }
});
test('R178h «و» glued to a phone number gets a space (tap-to-call, 1.33)', () => {
  const o = run5(['اتصل على 95112055 و99385584و99797400'], '', 'buyer');
  assert.strictEqual(o.reply_messages[0], 'اتصل على 95112055 و 99385584 و 99797400');
  assert.deepStrictEqual(run5(['الأرض 300 والبناء 290'], '', 'buyer').reply_messages, ['الأرض 300 والبناء 290']);
  const hot = fs.readFileSync(path.join(__dirname, '../supabase/functions/whatsapp-owner-hot-alert/index.ts'), 'utf8');
  assert.match(hot, /body = unglueNumbers\(body\)/);
});
