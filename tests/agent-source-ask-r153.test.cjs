'use strict';
// R153 (Ahmed 1 Dec 2026): «نخلي العقل يسأل كل زبون جديد شفتنا وين … بس لازم السؤال ينسأل في وقت مناسب».
const test = require('node:test'); const assert = require('node:assert'); const fs = require('node:fs'); const path = require('node:path');
const idx = fs.readFileSync(path.join(__dirname, '../supabase/functions/whatsapp-reply-agent/index.ts'), 'utf8');
const strip = (b) => b.replace(/export function/g, 'function').replace(/export const/g, 'const')
  .replace(/:\s*(any|string|number|boolean|unknown)(\[\])?/g, '').replace(/new Set<\w+>\(/g, 'new Set(');
const block = strip(idx.split('// <final-send-guard>')[1].split('// </final-send-guard>')[0]);
const { sourceAskGuard, seenOn, R153_Q } = new Function(`${block}; return { sourceAskGuard, seenOn, R153_Q };`)();
const inb = (body, x = {}) => ({ direction: 'inbound', message_type: 'text', body, ...x });
const us = (body) => ({ direction: 'outbound', message_type: 'text', body });
const o = (x = {}) => ({ action: 'none', category: 'buyer', property_id: 'p1', reply_messages: ['الفيلا فيها 4 غرف نوم'], ...x });
const CHAT = [inb('السلام عليكم اخوي عندكم فلل في بركاء'), us('وعليكم السلام\nعندنا فيلا في الرميس\nاسمك الكريم ؟'), inb('سالم'), us('تشرفنا اخ سالم'), inb('كم غرفة فيها')];
const same = (out, hist, notes) => { const before = [...out.reply_messages]; const r = sourceAskGuard(out, hist, notes); assert.deepStrictEqual(r.reply_messages, before); assert.strictEqual(r.guard_r153, undefined); return r; };

test('R153 asks once, at a plain answer about a property, when nothing says where he came from', () => {
  const out = sourceAskGuard(o(), CHAT);
  assert.deepStrictEqual(out.reply_messages, ['الفيلا فيها 4 غرف نوم', R153_Q]); assert.strictEqual(out.guard_r153, 'asked');
  assert.strictEqual(R153_Q, 'شفتنا وين اذا ما عليك امر ؟');
  // «اخوي», a map link and «الوحيد» are not a source
  assert.strictEqual(sourceAskGuard(o(), [inb('السلام عليكم اخوي هذا الوحيد عندكم ؟ https://maps.google.com/?q=1,2'), ...CHAT.slice(1)]).guard_r153, 'asked');
});
test('R153 stays out of every bad moment', () => {
  same(o(), [inb('السلام عليكم عندكم فلل')]);                                                    // our first reply
  same(o({ reply_messages: ['هلا فيك'] }), [inb('السلام عليكم'), us('وعليكم السلام\nتفضل'), inb('هلا')]);   // nothing said yet
  same(o({ reply_messages: ['فيها 4 غرف', 'متى يناسبك تزور ؟'] }), CHAT);                        // another question
  same(o(), [...CHAT.slice(0, 4), inb('كم اخر سعر')]);                                           // price talk
  same(o({ property_id: null }), CHAT);                                                          // not about a property
  same(o({ action: 'send_location', reply_messages: ['هذا اللوكيشن'] }), CHAT);                   // never before a map link
  same(o({ action: 'handoff', reply_messages: [] }), CHAT);
  same(o({ category: 'seller' }), CHAT); same(o({ category: 'broker' }), CHAT);
  for (const r of ['الله يسهل لك', 'العفو', 'الفيلا اللي سألت عنها انباعت', 'حالياً ما عندنا شي متوفر في صحار', 'هذا الإعلان مب تابع لنا', 'نعتذر منك اخوي', 'المبلغ وصل وبنجهز العقد', 'تمام ارسل لنا الملكية والصور', 'بالنسبة للسعر نتكلم فيه في المكتب'])
    same(o({ reply_messages: [r] }), CHAT);
  for (const said of ['انتو نصابين', 'حولت المبلغ', 'متى نوقع العقد', 'بروح البنك بكرة'])
    same(o(), [...CHAT.slice(0, 4), inb(said)]);
  same(o(), [...CHAT.slice(0, 3), us('تشرفنا\nشفتنا وين اذا ما عليك امر ؟'), inb('كم غرفة')]);     // once
  same(o(), CHAT, 'ملاحظة\nشافنا في: انستغرام');
  same(o(), [inb('', { message_type: 'image' }), ...CHAT.slice(1)]);                              // a picture may show the platform
  same(o(), [inb('', { message_type: 'video' }), ...CHAT.slice(1)]);
  same(o(), [inb('ابي التفاصيل', { property_link_key: 'ig:abc' }), ...CHAT.slice(1)]);
});
test('R153 saves what the chat already shows, and does not ask', () => {
  const got = (hist) => { const r = same(o(), hist); return r.seen_on; };
  assert.strictEqual(got([inb('https://www.instagram.com/reel/abc/'), ...CHAT.slice(1)]), 'انستغرام');
  assert.strictEqual(got([inb('https://vt.tiktok.com/xyz'), ...CHAT.slice(1)]), 'تيك توك');
  assert.strictEqual(got([inb('https://youtu.be/xyz'), ...CHAT.slice(1)]), 'يوتيوب');
  assert.strictEqual(got([inb('شفت اعلانكم في التيك توك'), ...CHAT.slice(1)]), 'تيك توك');
  assert.strictEqual(got([inb('ابي التفاصيل', { referral: { source_url: 'https://fb.me/x' } }), ...CHAT.slice(1)]), 'إعلان ممول (ميتا)');
});
test('R153 keeps his short answer, and never takes a platform from other talk', () => {
  const asked = [...CHAT.slice(0, 3), us('تشرفنا اخ سالم\nشفتنا وين اذا ما عليك امر ؟')];
  for (const [said, want] of [['من الانستا', 'انستغرام'], ['الانستجرام', 'انستغرام'], ['إنستقرام', 'انستغرام'], ['تيك توك', 'تيك توك'], ['اليوتيوب', 'يوتيوب'], ['يوتوب', 'يوتيوب'], ['الفيس بوك', 'فيسبوك'], ['فيس', 'فيسبوك'], ['عمان ريل', 'عمان ريل'], ['شفت اللوحة على البيت', 'لوحة على العقار'], ['واحد قال لي عنكم', 'من أحد يعرفنا'], ['اخوي قال لي', 'من أحد يعرفنا'], ['سناب', 'سناب شات']]) {
    const out = sourceAskGuard(o(), [...asked, inb(said)]);
    assert.strictEqual(out.seen_on, want, said); assert.deepStrictEqual(out.reply_messages, ['الفيلا فيها 4 غرف نوم']);
  }
  for (const said of ['ما اذكر والله', 'انا ساكن في السنابل', 'ما انستقر على راي', 'السلام عليكم اخوي', 'snapshot'])
    assert.strictEqual(seenOn(said), '', said);
  // a long message after our question is not an answer; a platform word in ordinary talk is not saved
  assert.strictEqual(sourceAskGuard(o(), [...asked, inb('ما اذكر بس ابي اعرف كم غرفة فيها وكم دورة مياه وهل فيها حوش واسع ولا لا وارسل الموقع قوقل ماب')]).seen_on, undefined);
  assert.strictEqual(sourceAskGuard(o(), [...CHAT.slice(0, 4), inb('صاحبي يبي يجي معي بكرة')]).seen_on, undefined);
  // an answer that names no platform saves nothing, and the question is not repeated
  const out = sourceAskGuard(o(), [...asked, inb('ما اذكر والله')]);
  assert.strictEqual(out.seen_on, undefined); assert.strictEqual(out.guard_r153, undefined);
});
test('R153 saves the platform he names, not one he says he does not use', () => {
  assert.strictEqual(seenOn('شفت إعلانكم في الفيسبوك، ما أستخدم انستغرام'), 'فيسبوك');
  assert.strictEqual(seenOn('ما عندي حساب انستغرام، شفته في تيك توك'), 'تيك توك');
  assert.strictEqual(seenOn('من اليوتيوب وبعدها الانستغرام'), 'يوتيوب');
  assert.strictEqual(seenOn('ما شاء الله شفت الفيلا في انستغرام'), 'انستغرام');
  assert.strictEqual(seenOn('ما استخدم الفيس'), '');
});
