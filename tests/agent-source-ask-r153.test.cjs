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
const o = (x = {}) => ({ action: 'none', category: 'buyer', reply_messages: ['الفيلا فيها 4 غرف نوم'], ...x });
const CHAT = [inb('السلام عليكم اخوي عندكم فلل في بركاء'), us('وعليكم السلام\nعندنا فيلا في الرميس\nاسمك الكريم ؟'), inb('سالم'), us('تشرفنا اخ سالم'), inb('كم غرفة فيها')];

test('R153 asks once, at a pause, when nothing says where he came from', () => {
  const out = sourceAskGuard(o(), CHAT);
  assert.deepStrictEqual(out.reply_messages, ['الفيلا فيها 4 غرف نوم', R153_Q]); assert.strictEqual(out.guard_r153, 'asked');
  assert.strictEqual(R153_Q, 'شفتنا وين اذا ما عليك امر ؟');
});
test('R153 stays out: first reply, another question, price talk, handoff, owner, already asked, already known', () => {
  const same = (out, hist, notes) => { const before = [...out.reply_messages]; const r = sourceAskGuard(out, hist, notes); assert.deepStrictEqual(r.reply_messages, before); assert.strictEqual(r.guard_r153, undefined); };
  same(o(), [inb('السلام عليكم عندكم فلل')]);                                                    // our first reply
  same(o({ reply_messages: ['فيها 4 غرف', 'متى يناسبك تزور ؟'] }), CHAT);                        // another question
  same(o(), [...CHAT.slice(0, 4), inb('كم اخر سعر')]);                                           // price talk
  same(o({ reply_messages: ['بالنسبة للسعر نتكلم فيه في المكتب'] }), CHAT);
  same(o({ action: 'handoff', reply_messages: [] }), CHAT);
  same(o({ category: 'seller' }), CHAT); same(o({ category: 'broker' }), CHAT);
  same(o(), [...CHAT.slice(0, 3), us('تشرفنا\nشفتنا وين اذا ما عليك امر ؟'), inb('كم غرفة')]);     // once (and no platform in his answer)
  same(o(), CHAT, 'ملاحظة\nشافنا في: انستغرام');
});
test('R153 does not ask when the chat already shows the source', () => {
  const same = (hist) => assert.strictEqual(sourceAskGuard(o(), hist).guard_r153, undefined);
  same([inb('https://www.instagram.com/reel/abc/'), ...CHAT.slice(1)]);
  same([inb('https://vt.tiktok.com/xyz'), ...CHAT.slice(1)]);
  same([inb('شفت اعلانكم في التيك توك'), ...CHAT.slice(1)]);
  same([inb('', { message_type: 'image' }), ...CHAT.slice(1)]);
  same([inb('', { message_type: 'video' }), ...CHAT.slice(1)]);
  same([inb('ابي التفاصيل', { referral: { source_url: 'https://fb.me/x' } }), ...CHAT.slice(1)]);
  same([inb('ابي التفاصيل', { property_link_key: 'ig:abc' }), ...CHAT.slice(1)]);
  // «اخوي», a map link and «الوحيد» are not a source
  assert.strictEqual(sourceAskGuard(o(), [inb('السلام عليكم اخوي هذا الوحيد عندكم ؟ https://maps.google.com/?q=1,2'), ...CHAT.slice(1)]).guard_r153, 'asked');
});
test('R153 keeps his answer and does not ask again', () => {
  const asked = [...CHAT.slice(0, 3), us('تشرفنا اخ سالم\nشفتنا وين اذا ما عليك امر ؟')];
  for (const [said, want] of [['من الانستا', 'انستغرام'], ['تيك توك', 'تيك توك'], ['اليوتيوب', 'يوتيوب'], ['الفيس بوك', 'فيسبوك'], ['عمان ريل', 'عمان ريل'], ['شفت اللوحة على البيت', 'لوحة على العقار'], ['واحد قال لي عنكم', 'من أحد يعرفنا'], ['سناب', 'سناب شات']]) {
    const out = sourceAskGuard(o(), [...asked, inb(said)]);
    assert.strictEqual(out.seen_on, want, said); assert.deepStrictEqual(out.reply_messages, ['الفيلا فيها 4 غرف نوم']);
  }
  // an answer that names no platform saves nothing, and the question is not repeated
  const out = sourceAskGuard(o(), [...asked, inb('ما اذكر والله')]);
  assert.strictEqual(out.seen_on, undefined); assert.strictEqual(out.guard_r153, undefined);
  assert.strictEqual(seenOn('السلام عليكم اخوي'), '');
});
