// R156 (Ahmed 2 Dec 2026, 95351533 at the villa): no word-for-word repeat, «which property ?» once, no blind visit question.
const test=require('node:test'),assert=require('node:assert'),fs=require('fs');
const idx=fs.readFileSync('supabase/functions/whatsapp-reply-agent/index.ts','utf8');
const block=idx.slice(idx.indexOf('export const R156_WHICH'),idx.indexOf('export function recentPropOf('));
const js=block.replace(/export /g,'').replace(/: (any\[\]|any|unknown|string\[\]|string|boolean)(?=[,)\s=])/g,'').replace(/\): string \{/g,') {');
const {r156Guard}=new Function(js+';return {r156Guard};')();
const outs=['الرسالة ما وضحت عندي ارسلها مرة ثانية اذا ما عليك امر','أي فلل تقصد ؟\n\nاذا عندك رابط الفيديو او صورة منها ارسلها\n\nاسمك الكريم ؟'];
test('95351533: «ممكن اللوكاشن» with no property: no blind visit question, Ahmed asked',()=>{
  const o=r156Guard({action:'none',reply_messages:['متى يناسبك تزور ؟']},'هذا ممكن اللوكاشن',outs,false);
  assert.strictEqual(o.action,'handoff'); assert.deepStrictEqual(o.reply_messages,[]); assert.match(o.handoff_reason,/^سؤال ما عندي جوابه: أي عقار/);
  assert.match(o.handoff_reason,/وانسأل قبل/); assert.match(o.handoff_reason,/يطلب اللوكيشن/); assert.ok(!o.r156_here_alert);
});
test('95351533: «تو الصباح» after «متى يناسبك تزور ؟»: the same line is not sent again',()=>{
  const o=r156Guard({action:'none',reply_messages:['متى يناسبك تزور ؟']},'ممكن اللوكاشن تو الصباح',[...outs,'متى يناسبك تزور ؟'],false);
  assert.strictEqual(o.action,'handoff'); assert.deepStrictEqual(o.reply_messages,[]);
});
test('95351533: «الحين / في هذا الصوب» and «اي فيلا تقصد» again: Ahmed alerted at once',()=>{
  const o=r156Guard({action:'none',reply_messages:['اي فيلا تقصد بالضبط ؟ ارسل صورة الاعلان مرة ثانية اذا ما عليك امر']},'الحين لان في هذا الصوب حاليا',[...outs,'متى يناسبك تزور ؟','متى يناسبك تزور ؟'],false);
  assert.strictEqual(o.action,'handoff'); assert.ok(o.r156_here_alert); assert.match(o.handoff_reason,/في المنطقة الحين/);
});
test('first «which property ?» still goes to the client',()=>{
  const o=r156Guard({action:'none',reply_messages:['أي فلل تقصد ؟']},'ممكن موقع الفلل',['الرسالة ما وضحت عندي'],false);
  assert.strictEqual(o.action,'none'); assert.deepStrictEqual(o.reply_messages,['أي فلل تقصد ؟']);
});
test('property known: a repeated line is dropped, the new one stays',()=>{
  const o=r156Guard({action:'send_location',reply_messages:['تفضل هذا الموقع','متى يناسبك تزور ؟']},'الحين',['متى يناسبك تزور ؟'],true);
  assert.deepStrictEqual(o.reply_messages,['تفضل هذا الموقع']); assert.strictEqual(o.action,'send_location');
});
test('property known and every line a repeat: left as it is (other guards decide)',()=>{
  const o=r156Guard({action:'none',reply_messages:['تمام']},'اوكي',['تمام'],true);
  assert.deepStrictEqual(o.reply_messages,['تمام']); assert.strictEqual(o.action,'none');
});
test('no property, a general answer with one repeated line: the repeat goes, no handoff',()=>{
  const o=r156Guard({action:'none',reply_messages:['عندنا فلل في الرميس والصومحان','اسمك الكريم ؟']},'وش عندكم',['اسمك الكريم ؟'],false);
  assert.strictEqual(o.action,'none'); assert.deepStrictEqual(o.reply_messages,['عندنا فلل في الرميس والصومحان']);
});
test('a handoff or an empty reply is untouched',()=>{
  const h={action:'handoff',handoff_reason:'تفاوض: x',reply_messages:['متى يناسبك تزور ؟']};
  assert.strictEqual(r156Guard(h,'الحين',['متى يناسبك تزور ؟'],false).action,'handoff'); assert.deepStrictEqual(h.reply_messages,['متى يناسبك تزور ؟']);
});
test('review 2 Dec: «شكرا» twice with no property and nothing asked: the repeat goes, the chat is not silenced',()=>{
  const o=r156Guard({action:'none',reply_messages:['العفو']},'شكرا',['العفو'],false);
  assert.strictEqual(o.action,'none'); assert.deepStrictEqual(o.reply_messages,['العفو']);
});
test('review 2 Dec: a line inside a multi-line past message counts as sent',()=>{
  const o=r156Guard({action:'none',reply_messages:['عندنا فلل','اسمك الكريم ؟']},'وش عندكم',['أهلا\n\nاسمك الكريم ؟'],false);
  assert.deepStrictEqual(o.reply_messages,['عندنا فلل']);
});
test('review 2 Dec: «وين موقع مكتبكم» is not a villa location ask',()=>{
  const o=r156Guard({action:'none',reply_messages:['مكتبنا في بركاء']},'وين موقع مكتبكم',['أي فلل تقصد ؟'],false);
  assert.strictEqual(o.action,'none');
});
test('review 2 Dec: «here» with the property asked about once and a different reply (e.g. a promise): still Ahmed',()=>{
  const o=r156Guard({action:'none',reply_messages:['برسلك الموقع']},'انا قريب الحين',['أي فلل تقصد ؟'],false);
  assert.strictEqual(o.action,'handoff'); assert.ok(o.guard_needs_ahmed); assert.ok(o.r156_here_alert);
});
test('the guard is wired before the send and alerts Ahmed on WhatsApp',()=>{
  assert.ok(idx.includes('r156Guard(out, history.slice(Math.max(fromIdx, lastOut))'));
  assert.ok(/r156_here_alert && out\.action === "handoff" && !review/.test(idx));
});
