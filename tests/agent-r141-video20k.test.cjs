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
  assert.deepStrictEqual(o.reply_messages, ['وعليكم السلام ورحمة الله وبركاته', V20_LINE]);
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
