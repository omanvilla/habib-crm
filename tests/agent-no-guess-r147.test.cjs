// R147 (Ahmed 30 Nov 2026, أبو آلين): the agent never ties a client's area / sign to a property in another area; it asks Ahmed (R41).
const test=require('node:test'),assert=require('node:assert'),fs=require('fs');
const idx=fs.readFileSync('supabase/functions/whatsapp-reply-agent/index.ts','utf8');
const brain=fs.readFileSync('supabase/functions/whatsapp-reply-agent/brain.ts','utf8');
const block=idx.slice(idx.indexOf('export function areaCore('),idx.indexOf('export function recentPropOf('));
const js=block.replace(/export /g,'').replace(/: (any\[\]|any|unknown|string)(?=[,)\s])/g,'');
const {r147Guard}=new Function(js+';return {r147Guard};')();
const props=[{id:'r',area:'الصومحان الجنوبية',internal_name:'فيلا رضوان'},{id:'h',area:'حي عاصم'}];
const gone=[{area:'الشخاخيط'}];
test('another area named → nothing sent, R41 question to Ahmed',()=>{
  const o=r147Guard({property_id:'r',action:'none',reply_messages:['ايوا البيت اللي على اليسار مفتوح']},'انا عاجبني الفيلا اللي ف الشخاخيط خلف ببيتو',props,gone);
  assert.deepStrictEqual(o.reply_messages,[]); assert.equal(o.action,'handoff');
  assert(o.handoff_reason.startsWith('سؤال ما عندي جوابه: أي عقار يقصد بالضبط؟')&&o.handoff_reason.includes('الشخاخيط'));
});
test('same area, no area, or no property: unchanged',()=>{
  for(const said of ['الفيلا اللي في الصومحان','متى اقدر ازور']){
    const o=r147Guard({property_id:'r',action:'none',reply_messages:['x']},said,props,gone); assert.deepStrictEqual(o.reply_messages,['x']);
  }
  const n=r147Guard({property_id:null,action:'none',reply_messages:['x']},'الشخاخيط',props,gone); assert.deepStrictEqual(n.reply_messages,['x']);
});
test('only his words since the office last wrote by hand; prompt rule written',()=>{
  assert(idx.includes('if (h.direction === "outbound" && h.actor_type === "human") fromIdx = i + 1;'));
  assert(brain.includes('(R147، أحمد 30 نوفمبر، أبو آلين) لا تخمّن العقار أبداً'));
});
// R157 (3 Dec 2026, Khaled 99559051): an area he turns down is not the property he means
test('R157: «منطقة الرميس ما تعجبني» then a house in another area: no R147 handoff',()=>{
  const p2=[...props,{id:'hail',area:'الحيل الجنوبية'},{id:'rm',area:'الرميس'}];
  const said='والله لا للاسف منطقة الرميس بشكل عام ما تعجبني منطقة مرتبه و نظامية اكثر تزيد الميزانية شوية مو مشكلة ما ينفع هذا ايضا....٧ غرف فوق الحاجة....4 أقصى شي';
  const o=r147Guard({property_id:'hail',action:'none',reply_messages:['تمام 4 غرف بالكثير']},said,p2,gone);
  assert.equal(o.action,'none'); assert.deepStrictEqual(o.reply_messages,['تمام 4 غرف بالكثير']);
});
test('R157: a plain mention still counts (99277461 «الرميس 64 ابو سلطان» vs الصومحان)',()=>{
  const p2=[...props,{id:'rm',area:'الرميس'}];
  const o=r147Guard({property_id:'r',action:'none',reply_messages:['الفيلا متوفرة']},'ممكن اللوكيشن؟ الرميس 64 ابو سلطان اللي على اليسار آخر بكم؟',p2,gone);
  assert.equal(o.action,'handoff');
});
test('R157: one rejected and one plain mention of the same area: still counts',()=>{
  const p2=[...props,{id:'rm',area:'الرميس'}];
  const o=r147Guard({property_id:'r',action:'none',reply_messages:['x']},'الرميس بعيدة شوي بس عادي. ابي اشوف الفيلا اللي في الرميس اللي في الاعلان',p2,gone);
  assert.equal(o.action,'handoff');
});
test('R157 review: a property he means in that area is still counted',()=>{
  const p2=[...props,{id:'rm',area:'الرميس'}];
  for(const said of ['الفيلا اللي في الرميس مب بعيدة عن الشارع؟','الرميس مو بعيد عن مسقط؟ ابي اشوف الفيلا','ابي الفيلا اللي في الرميس، ما ابي شقق',
    'الفيلا اللي في الرميس كم سعرها؟ ما حبيت اللي قبل','ما ابي ازور غير الرميس','ما يناسبني الا الرميس','ما ينفع اليوم\nباكر اشوف فيلا الرميس']){
    const o=r147Guard({property_id:'r',action:'none',reply_messages:['x']},said,p2,gone); assert.equal(o.action,'handoff',said);
  }
});
test('R157: the guard reads his messages one per line',()=>{
  assert(idx.includes('.slice(-6).map((h: any) => String(h.transcript || h.body || "")).join("\\n"), props, goneRows);'));
});
