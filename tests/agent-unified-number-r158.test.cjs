'use strict';
// R158 (Ahmed 3 Dec 2026, rulebook 1.19: «رقم موحد كامل … عشان ما نتلخبط»): Barka 92344273 is the only office number. The Barka
// chat serves every branch with no Muscat line; the Muscat number answers once with the unified number and runs no model.
globalThis.__R158_ON = true;
require('./_r158-two-branch.cjs');
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const agent=fs.readFileSync('supabase/functions/whatsapp-reply-agent/index.ts','utf8').replace(/\r\n/g,'\n');
const brain=fs.readFileSync('supabase/functions/whatsapp-reply-agent/brain.ts','utf8');
const knowledge=fs.readFileSync('supabase/functions/whatsapp-reply-agent/knowledge.ts','utf8');
const at=(s)=>{const i=agent.indexOf(s);assert(i>=0,'missing: '+s);return i;};
const pick=(start,end)=>{const a=at(start);return agent.slice(a,agent.indexOf(end,a)+end.length);};
const re=(name)=>{const m=agent.match(new RegExp('const '+name+' = (\\/.+\\/[a-z]*);'));assert(m,'missing regex '+name);return new Function('return '+m[1])();};

test('the switch is on in the code and the helpers serve every branch on Barka only',()=>{
  assert(agent.includes('const UNIFIED_ON = true;'));
  assert.equal(UNIFIED_ON,true);
  assert.equal(servesBranch('barka','muscat'),true);assert.equal(servesBranch('barka','barka'),true);assert.equal(servesBranch('barka','investment'),true);
  assert.equal(servesBranch('muscat','barka'),false,'the Muscat number never reaches these checks, and would not serve Barka');
  assert.equal(investorRoute('barka'),true);assert.equal(investorRoute('muscat'),true);assert.equal(investorRoute('owner'),false);
});
test('Muscat: the unified number goes once, before any model run, after the usual gates',()=>{
  const blk=at('if (UNIFIED_ON && conv.route_key === "muscat") {');
  assert(blk>at('if ((lp.data || []).length) return fail("property_owner");'),'after the owner / hold / mute gates');
  assert(blk<at('const [histR, propsR, rulesR, priorR] = await Promise.all(['),'before the chat, properties and the model');
  const b=pick('if (UNIFIED_ON && conv.route_key === "muscat") {','return json({ ok: !!wamid, muscat_unified: true, sent: !!wamid });');
  assert.match(b,/30 \* 24 \* 3600 \* 1000\) return fail\("muscat_unified_already_sent"\)/);
  assert.match(b,/if \(inline\) return json\(/);assert.match(b,/if \(dry \|\| rt\.reply_agent_mode === "approval"\)/);
  assert(b.indexOf('if (inline)')<b.indexOf('metaSend('),'a dry run never sends');
  assert.deepEqual(MUSCAT_UNIFIED_LINES,['رقم المكتب الموحد صار 92344273','هذا الرقم بيتوقف قريب، راسلنا على الرقم الموحد واتساب وبنكمل معك هناك في كل عقاراتنا في مسقط وبركاء']);
  assert(b.includes('...(dry ? { dry_run: true } : {})'),'a dry-run card can never be sent (whatsapp-reply-send refuses dry_run)');
  assert(b.includes('return fail("muscat_unified_waiting")'),'no second card while one waits');
  assert(MUSCAT_UNIFIED_SAID.test(MUSCAT_UNIFIED_LINES[0]));
  assert.match(MUSCAT_UNIFIED_EN,/\+968 92344273/);assert(b.includes('...(latinOnly ? [MUSCAT_UNIFIED_EN] : [])'),'an English-only client gets the English line too');
  assert(b.includes('ilike("body", "%رقم المكتب الموحد%")'));
});
test('Barka: no R9 redirect, no R48 branch line, no step F, no project ban',()=>{
  assert(agent.includes('const redirectToMuscat = !UNIFIED_ON && conv.route_key === "barka"'));
  assert(agent.includes('if (!UNIFIED_ON && conv.route_key === "barka" && out.category !== "investor" && texts.length) {'));
  assert(agent.includes('if (UNIFIED_ON && here === UNIFIED_ROUTE) return null;'));
  // R48 block with the switch on: a Muscat property on the Barka chat is served as it is
  const block=agent.slice(at('    const branchOf = '),at('    // no English type codes reach the customer')).replace(/\((\w+): (?:string|any)\)/g,'($1)');
  const guard=new Function('out','conv','history','analysis','prop','HARD_HANDOFF','redirectToMuscat','actionMsgs',block+'\nreturn {out,analysis,actionMsgs};');
  const r=guard({action:'send_location',reply_messages:['البيت مفتوح تقدر تشوفه','متى يناسبك تزور ؟'],viewing_date:null,viewing_time:null},{route_key:'barka'},[{direction:'inbound',body:'متى اقدر اشوفه',message_timestamp:new Date().toISOString()}],{},{id:'p',branch_key:'muscat'},re('HARD_HANDOFF'),false,[{type:'text'}]);
  assert.deepEqual(r.out.reply_messages,['البيت مفتوح تقدر تشوفه','متى يناسبك تزور ؟']);assert.equal(r.out.action,'send_location');assert.equal(r.actionMsgs.length,1);
  assert.equal(r.analysis.branch_redirect,undefined);
});
test('Barka: a line the model still writes about the Muscat number is taken out; nothing left goes to Ahmed',()=>{
  const src=pick('    // R158 (Ahmed 3 Dec 2026): the unified number never sends','    // decision 30 (Ahmed 18 Nov 2026)').replace('    // decision 30 (Ahmed 18 Nov 2026)','').replace(/\((\w+): string\)/g,'($1)');
  const muscatLine=new Function('MUSCAT_NUMBER_RE',pick('const muscatLine = ',';\n').replace('(l: string)','(l)')+'return muscatLine;')(MUSCAT_NUMBER_RE);
  assert(muscatLine('كلمنا على ٧١٧٧٠٠٣٠'));assert(muscatLine('الرقم 71 770 030'));assert(!muscatLine('المكتب في الموالح'));
  const run=(msgs,action='none')=>new Function('out','conv','analysis','muscatLine',src+'\nreturn {out,analysis};')({reply_messages:msgs,action},{route_key:'barka'},{},muscatLine);
  let r=run(['عندنا فيلا في الخوض بـ 120 الف','عقارات الخوض يتابعها رقم فرع مسقط 71770030 وبنرسلك منه']);
  assert.deepEqual(r.out.reply_messages,['عندنا فيلا في الخوض بـ 120 الف']);assert.equal(r.out.action,'none');assert.equal(r.analysis.guard_r158_muscat_line,true);
  r=run(['وعليكم السلام','الاستثمار والمشاريع تتابعها معنا على رقم مسقط 71770030 واتساب\nهذا الرقم خاص لعقارات بركاء']);
  assert.deepEqual(r.out.reply_messages,[]);assert.equal(r.out.action,'handoff');assert.match(r.out.handoff_reason,/R158/);
  r=run(['تفضل هذا اللوكيشن']);assert.deepEqual(r.out.reply_messages,['تفضل هذا اللوكيشن']);assert.equal(r.analysis.guard_r158_muscat_line,undefined);
  // on the Muscat route the guard does nothing (it never gets there anyway)
  const m=new Function('out','conv','analysis','muscatLine',src+'\nreturn {out,analysis};')({reply_messages:['رقم مسقط 71770030'],action:'none'},{route_key:'muscat'},{},muscatLine);
  assert.deepEqual(m.out.reply_messages,['رقم مسقط 71770030']);
});
test('Barka: the profile shows Muscat and investment requests and deals; the R56 owner line has no second number',()=>{
  assert(agent.includes('for (const r of allReqs) if (invReq(r) && !investorRoute(conv.route_key)) hiddenReqIds.add(r.id);'));
  assert(agent.includes('r.route_key === conv.route_key || (UNIFIED_ON && conv.route_key === UNIFIED_ROUTE))).slice(0, 2);'));
  assert(agent.includes('&& (investorRoute(conv.route_key) || ((reqsRead'));
  assert(agent.includes('if (investorRoute(conv.route_key) && (conv.route_key === "muscat" || out.category === "investor" || out.meeting?.place === "developer") && (out.action === "book_meeting"'),'the 57,000 Sultan Haitham meeting guard now runs on Barka');
  assert(agent.includes('if (investorRoute(conv.route_key) && texts.length) {\n      const ALLOWED_NUM'),'R18 project figures guard now runs on Barka');
  assert(agent.includes('!servesBranch(cv.data!.route_key, prop.branch_key)) return { ...out, applied: false, why: "other_branch" }'),'a Muscat visit is booked from the Barka chat');
});
test('the brain and the investor knowledge say one number',()=>{
  assert(brain.includes('- الرقم الموحد (R158'));
  assert(!/71770030/.test(brain),'the Muscat number is not in the brain any more');
  assert(!brain.includes('و"هذا الرقم خاص لعقارات بركاء"'),'never prescribed as a line any more');assert(!brain.includes('"عقارات [المنطقة] يتابعها رقم فرع'));
  assert(!brain.includes('على رقم مسقط بس'));assert(!brain.includes('على رقم بركاء'));
  assert(!/71770030/.test(knowledge));assert(!knowledge.includes('على رقم بركاء'));
});
