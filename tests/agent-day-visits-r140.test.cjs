'use strict';
// R140 (Ahmed 30 Nov 2026): no night visits; a night visit gets the day hours and a day question instead of the location,
// except a client who already visited or whom the agent reads as strong. Real chat: بني جابر 29 Nov 9:52 PM «أنا الحين قريب الفيلا».
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const agent=fs.readFileSync('supabase/functions/whatsapp-reply-agent/index.ts','utf8').replace(/\r\n/g,'\n');
const pickA=(start,end)=>{const a=agent.indexOf(start);assert(a>=0,'missing: '+start);const b=agent.indexOf(end,a);assert(b>a,'no end: '+start);return agent.slice(a,b+end.length);};
const src=fs.readFileSync('tests/owner-decisions.test.cjs','utf8');
const list=src.match(/const dsrc=\[([^\]]*)\]/)[1];
const names=eval('['+list+']');
const dsrc=names.map((s)=>pickA(s,'\n')).join('')+pickA('const R66_DETAILS_ASK','\n')+pickA('const R66_GENERIC','\n')+pickA('function nearBarka','\n}\n')+pickA('function soldNoticeYes','\n}\n')+pickA('function ownerDecisions','\n}\n');
const D=new Function(dsrc.replace(/\): string\[\] \| null \{/g,'){').replace(/ as (?:string|any|unknown|number)(?:\[\])?(?=\))/g,'').replace(/(\w+): (?:string|any|unknown|number)(?:\[\])?(?=[,)])/g,'$1')+';return {ownerDecisions};')();
const IN=(b)=>({direction:'inbound',body:b}),OUT=(b)=>({direction:'outbound',body:b});
const PROP={id:'p',map_url:'https://maps.google.com/?q=23.697748,57.982735',visit_method:'open',status:'available'};
const decide=(texts,history,out,c)=>{const o={action:'none',category:'buyer',...(out||{})};const burst=[];for(const h of history){if(h.direction==='outbound')burst.length=0;else burst.push(h.body);}
 const t=D.ownerDecisions(o,texts,{history,burstSaid:burst.join(' '),prop:PROP,visitedProp:false,visitedAny:false,visitedSome:false,saidVisited:false,handoffOpen:false,hardHandoff:false,nowHM:'11:00',...(c||{})});return {out:o,texts:t};};
const DAY='الزيارات تكون بالنهار من 8 الصبح لين 5 العصر، عشان تشوف الفيلا زين في الضوء',ASK='يناسبك باكر الصبح ولا العصر ؟',ASK_TODAY='يناسبك اليوم العصر ولا باكر الصبح ؟';

test('R140: «near the villa now» at 9:52 PM gets the day hours, no location',()=>{
 const r=decide(['البيت مفتوح تقدر تشوفه'],[OUT('تفضل هذا الموقع'),IN('مساء الخير أخي'),IN('أنا الحين قريب الفيلا')],{action:'send_location',viewing_time:'21:52'},{nowHM:'21:52'});
 assert.equal(r.out.action,'none');assert.deepEqual(r.texts.slice(-2),[DAY,ASK]);assert.equal(r.out.viewing_time,null);assert.equal(r.out.guard_r140_day_visit,true);
});
test('R140: «الليلة بعد العشا» in the morning is still a night visit',()=>{
 const r=decide(['البيت مفتوح تقدر تشوفه'],[OUT('متى يناسبك تزور ؟'),IN('الليلة بعد العشا')],{action:'send_location'});
 assert.equal(r.out.action,'none');assert(r.texts.includes(DAY));assert.equal(r.texts[r.texts.length-1],ASK_TODAY,' (11:00: this afternoon is offered)');
});
test('R140: a day visit and a serious buyer are untouched',()=>{
 assert.equal(decide(['البيت مفتوح تقدر تشوفه'],[OUT('متى يناسبك تزور ؟'),IN('بكره العصر الساعة 4')],{action:'send_location',viewing_time:'16:00'}).out.action,'send_location');
 assert.equal(decide(['البيت مفتوح تقدر تشوفه'],[OUT('متى يناسبك تزور ؟'),IN('الحين')],{action:'send_location'},{nowHM:'20:30',visitedSome:true}).out.action,'send_location');
 assert.equal(decide(['البيت مفتوح تقدر تشوفه'],[OUT('متى يناسبك تزور ؟'),IN('الليلة')],{action:'send_location',seriousness:'strong'}).out.action,'none',' (the model\'s «strong» is not enough)');
 assert.equal(decide(['تمام الفيلا مفتوحة تقدر تشوفها اليوم الساعة 8'],[OUT('متى يناسبك تزور ؟'),IN('بنجي الساعة 8 بالليل')],{viewing_time:'20:00'}).out.guard_r140_day_visit,true);
 assert.equal(decide(['تمام'],[OUT('متى يناسبك تزور ؟'),IN('بكره الصبح')],{}).out.guard_r140_day_visit,undefined);
 assert.equal(decide(['البيت مفتوح تقدر تشوفه'],[OUT('متى يناسبك تزور ؟'),IN('بمر الحين')],{action:'send_location'},{nowHM:'10:15'}).out.action,'send_location');
});

test('R140 review: a day answer to our day question, «قبل المغرب», and plans for tomorrow typed at night are not blocked',()=>{
 const night={nowHM:'21:30',todayM:'2026-11-30'};
 const ok=(said,out)=>decide(['البيت مفتوح تقدر تشوفه'],[OUT('متى يناسبك تزور ؟'),IN('الليلة'),OUT(ASK),IN(said)],{action:'send_location',...(out||{})},night).out.action;
 assert.equal(ok('باكر الصبح'),'send_location');
 assert.equal(ok('بكره قبل المغرب'),'send_location');
 assert.equal(ok('تمام بكره العصر قبل المغرب'),'send_location');
 assert.equal(ok('بكره الصبح انا جاي'),'send_location');
 assert.equal(ok('الخميس الجاي الساعة 10 الصبح',{viewing_time:'10:00',viewing_date:'2026-12-03'}),'send_location');
 assert.equal(ok('اليوم ما اقدر، بكره الساعة 9',{viewing_time:'09:00',viewing_date:'2026-12-01'}),'send_location');
 assert.equal(ok('تو شفت الاعلان، بكره الظهر'),'send_location');
 assert.equal(ok('ارسل الموقع الحين'),'send_location',' (send it now, not visit now)');
 assert.equal(ok('انا الحين قريب الفيلا'),'none');
 assert.equal(ok('بنجي بعد العشا'),'none');
});
