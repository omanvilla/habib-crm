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
