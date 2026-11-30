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
