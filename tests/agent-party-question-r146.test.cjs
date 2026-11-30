// R146 (Ahmed 30 Nov 2026 «نعم للثلاثة»): the agent asks an owner who came to us «العقار باسمك ولا تعرضه عن صاحبه ؟» and keeps the answer.
const test=require('node:test'),assert=require('node:assert'),fs=require('fs');
const brain=fs.readFileSync('supabase/functions/whatsapp-reply-agent/brain.ts','utf8');
const idx=fs.readFileSync('supabase/functions/whatsapp-reply-agent/index.ts','utf8');
test('the question goes once with the vacant / mortgage questions, not when he already said',()=>{
  assert(brain.includes('3. بعدها بس، ومرة وحدة: "العقار باسمك ولا تعرضه عن صاحبه ؟" (R146'));
  assert(brain.includes('"عندي بيت" أو "نبيع" بروحها ما تكفي: اسأله.'));
});
test('a broker goes on like an owner, the study is marked (وسيط), nothing said about commission or the sign',()=>{
  assert(brain.includes('handoff_reason بـ "دراسة سعر: (وسيط)"'));
  assert(brain.includes('لا تقول له شي عن العمولة ولا عن اللوحة ولا عن الدراسة: القرار عند أحمد.'));
});
test('the answer is kept on the offer: broker never undone by the agent, owner fills only an unknown offer',()=>{
  assert(idx.includes('party: { type: ["string", "null"], enum: ["owner", "broker", "relative", null] },'));
  assert(idx.includes('"electricity", "water", "party"],'));
  assert(idx.includes('if (party === "broker") await db.from("owner_leads").update({ party_kind: "broker",')&&idx.includes('.neq("party_kind", "broker");'),'written once, never over Ahmed\'s note');
  assert(idx.includes('.eq("conversation_id", conv.id).eq("party_kind", "unknown");'));
  assert(!idx.includes('reach_source: "came_himself"'),'reach_source left to the office rules (an office-call owner is not «came himself»)');
  assert(brain.includes('category=seller و owner_offer.party = broker')&&brain.includes('أو هو وسيط أو مكتب: سطر R146)'),'a broker offer reaches the owner steps and the study');
});
// the code guard (dry run 30 Nov: the model still asked a broker for the owner's number and reworded the question)
const block=idx.slice(idx.indexOf('export const R146_Q'),idx.indexOf('// R147 (Ahmed 30 Nov 2026'));
const js=block.replace(/export /g,'').replace(/: any\b/g,'').replace(/: string\[\]/g,'').replace(/recentInbound: string/,'recentInbound').replace(/const kept: string\[\]/g,'const kept').replace(/\(t: any\)/g,'(t)');
const {r146Guard,R146_Q}=new Function(js+';return {r146Guard,R146_Q};')();
test('guard: a reworded question goes word for word',()=>{
  const o=r146Guard({reply_messages:['انت صاحب العقار ولا تعرضه عن المالك ؟','ارسل الملكية'],category:'seller',owner_offer:null,action:'none'},'عندي بيت للبيع');
  assert.deepStrictEqual(o.reply_messages,[R146_Q,'ارسل الملكية']);
});
test('guard: a broker offering is not asked for the owner number and becomes a seller offer',()=>{
  const a=r146Guard({reply_messages:['ارسل رقم صاحب العقار اذا ما عليك امر'],category:'broker',owner_offer:{kind:'land',party:null},action:'none'},'انا وسيط، صاحب البيت طلب مني اعرضه');
  assert.deepStrictEqual(a.reply_messages,['ارسل الملكية والكروكي اذا ما عليك امر']);
  assert.equal(a.category,'seller'); assert.equal(a.owner_offer.party,'broker');
  const b=r146Guard({reply_messages:['تمام ارسل تفاصيل الفيلا ورقم صاحب العقار اذا ما عليك امر'],category:'broker',owner_offer:null,action:'none'},'عندي فيلا للبيع في الرميس، مب لي، اعرضها عن صاحبها');
  assert.deepStrictEqual(b.reply_messages,['تمام ارسل تفاصيل الفيلا اذا ما عليك امر']);
  assert.equal(b.category,'seller');
});
test('guard: a relative or a buyer keeps the old lines',()=>{
  const r=r146Guard({reply_messages:['ارسل رقم صاحب العقار اذا ما عليك امر'],category:'seller',owner_offer:{kind:'villa',party:null},action:'none'},'البيت باسم ابوي');
  assert.deepStrictEqual(r.reply_messages,['ارسل رقم صاحب العقار اذا ما عليك امر']);
  const buyer=r146Guard({reply_messages:['تواصل مع صاحب العقار مباشرة'],category:'buyer',owner_offer:null,action:'send_owner_number'},'انا وسيط عندي زبون');
  assert.deepStrictEqual(buyer.reply_messages,['تواصل مع صاحب العقار مباشرة']);
});
test('guard runs after the reply lines are set, before the owner_leads write',()=>{
  const g=idx.indexOf('r146Guard(out, history.filter'), w=idx.indexOf('if (party === "broker") await db.from("owner_leads")');
  assert(g>0&&w>g);
});
test('guard: a broker is not handed off just to coordinate with the owner; the study handoff stays',()=>{
  const a=r146Guard({reply_messages:['ارسل رقم صاحب العقار'],category:'broker',owner_offer:{kind:'villa',party:'broker'},action:'handoff',handoff_reason:'وسيط يعرض عقار ويحتاج تنسيق مع صاحب العقار'},'انا وسيط');
  assert.equal(a.action,'none'); assert.equal(a.handoff_reason,null);
  const b=r146Guard({reply_messages:['تمام وصلت'],category:'seller',owner_offer:{kind:'villa',party:'broker'},action:'handoff',handoff_reason:'دراسة سعر: (وسيط) فيلا'},'انا وسيط');
  assert.equal(b.action,'handoff');
});
test('guard: not known yet → the question instead of the owner number, once',()=>{
  const a=r146Guard({reply_messages:['ارسل رقم صاحب العقار اذا ما عليك امر'],category:'seller',owner_offer:{kind:'house',party:null},action:'none'},'[صورة إعلان]','السلام عليكم');
  assert.deepStrictEqual(a.reply_messages,[R146_Q]);
  const b=r146Guard({reply_messages:['ارسل رقم صاحب العقار اذا ما عليك امر'],category:'seller',owner_offer:{kind:'house',party:null},action:'none'},'لا مب انا',R146_Q);
  assert.deepStrictEqual(b.reply_messages,['ارسل رقم صاحب العقار اذا ما عليك امر']);
});
test('review fixes: the model party wins, buyers untouched, relative words whole, question kept when it has more',()=>{
  const o=r146Guard({reply_messages:['ارسل رقم صاحب العقار'],category:'seller',owner_offer:{kind:'villa',party:'owner'},action:'none'},'عرضته قبل عند مكتب عقار وما باعوه');
  assert.equal(o.owner_offer.party,'owner');
  const b=r146Guard({reply_messages:['متى يناسبك تزور ؟'],category:'buyer',owner_offer:null,action:'handoff',handoff_reason:'يبي يتفاوض مع المالك'},'عندكم فيلا للبيع؟ كلمت مكتب عقار');
  assert.equal(b.action,'handoff'); assert.equal(b.category,'buyer');
  const k=r146Guard({reply_messages:['ايش المواصفات ؟'],category:'broker',owner_offer:null,action:'none'},'انا مكتب عقار، ابي فيلا للبيع لزبون');
  assert.equal(k.category,'broker');
  const w=r146Guard({reply_messages:['ارسل رقم صاحب العقار اذا ما عليك امر'],category:'seller',owner_offer:{kind:'land',party:null},action:'none'},'انا وسيط عندي عميل يبي يبيع ارض خالية');
  assert.deepStrictEqual(w.reply_messages,['ارسل الملكية والكروكي اذا ما عليك امر']);
  const q=r146Guard({reply_messages:['العقار باسمك ؟ وكم تبيه ؟'],category:'seller',owner_offer:{kind:'villa',party:null},action:'none'},'عندي فيلا');
  assert.deepStrictEqual(q.reply_messages,['العقار باسمك ؟ وكم تبيه ؟']);
  assert(idx.includes('out.guard_r146 = true;'));
});
