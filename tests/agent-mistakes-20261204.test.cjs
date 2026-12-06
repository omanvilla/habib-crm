// 4 Dec 2026 (Ahmed «صلحها كامل»): the agent mistakes found in the 2–4 Dec chat review (R160–R166).
const test=require('node:test'),assert=require('node:assert'),fs=require('fs');
const idx=fs.readFileSync('supabase/functions/whatsapp-reply-agent/index.ts','utf8');
const strip=(b)=>b.replace(/export /g,'').replace(/: (any\[\]|any|unknown|string|number|boolean)(?=[,)\s=])/g,'').replace(/\) as any\)/g,'))').replace(/\(\{ image: ([^}]*)\} as any\)/g,'({ image: $1})');
const grab=(a,b)=>idx.slice(idx.indexOf(a),idx.indexOf(b));
// R147 block (R164 lives in it)
const {r147Guard}=new Function(strip(grab('export function areaCore(','export function recentPropOf('))+';return {r147Guard};')();
// R161 / R162 helpers (closingOnly comes with them)
const {quoteNote,stickerAfterText,NOT_SUIT_R162}=new Function(strip(grab('const CLOSING_WORDS','// R49 by code')+grab('// R161: the quoted message','// R10 / R20 (8 and 10 Nov)'))+';return {quoteNote,stickerAfterText,NOT_SUIT_R162};')();
const re=(name)=>{const m=idx.match(new RegExp('export const '+name+' = (/.*/[a-z]*);'));assert(m,name);return eval(m[1]);};

test('R164a: he named the offered villa by its price → no «which property ?» (Yousef 99893336)',()=>{
  const props=[{id:'big',area:'الرميس',price:72000,internal_name:'فيلا الرميس 72'},{id:'s',area:'الصومحان الجنوبية',price:69000}];
  const said='ما يتعدى 70 الف\nيوسف البلوشي\nهذا الي ب 72 الف\nأنا حالياً قادم، يعني بخلص الصومحان المساء\nعن طريق البنك\nطيب البنك يريدوا التفاصيل مع الخريطة';
  const o=r147Guard({property_id:'big',action:'none',reply_messages:['التفاصيل فوق']},said,props,[]);
  assert.equal(o.action,'none'); assert.deepStrictEqual(o.reply_messages,['التفاصيل فوق']);
  // a bare number that is not his pick still asks (99277461 case unchanged)
  const p2=[{id:'r',area:'الصومحان الجنوبية'},{id:'rm',area:'الرميس'}];
  assert.equal(r147Guard({property_id:'r',action:'none',reply_messages:['x']},'الرميس 64 ابو سلطان',p2,[]).action,'handoff');
});
test('R164b: a search for an area answered by a property named with its own area is an offer (98578784)',()=>{
  const props=[{id:'hail',area:'الحيل الجنوبية',price:130000},{id:'m',area:'المعبيله'}];
  const said='اخوي في عند فله في المعبيله\nبيت ويكون وراه ثلاث شقق\nلا اريد\nفله ويكون وراها ثلاث شقق\nمساحه الارض تكون 600متر وفوق';
  const o=r147Guard({property_id:'hail',action:'none',reply_messages:['في المعبيلة ما عندنا حالياً، بس عندنا في الحيل الجنوبية بيت أرضه 692م ومعه شقتين بـ130 الف']},said,props,[]);
  assert.equal(o.action,'none');
  // the same search answered without naming where the offered property is: still Ahmed's question
  assert.equal(r147Guard({property_id:'hail',action:'none',reply_messages:['عندنا بيت ومعه شقتين']},said,props,[]).action,'handoff');
});
test('R162: «ما ناسبتني» then a sticker: the words are what gets answered (Mohsen 79475900)',()=>{
  const h=[{id:'o',direction:'outbound',body:'كيف شفت الفيلا وايش انطباعك عنها ؟'},{id:'a',direction:'inbound',message_type:'text',body:'ما واجد تناسبني ،، بعدني اشوف خيارات اخرى'},{id:'b',direction:'inbound',message_type:'sticker',body:null}];
  const st=stickerAfterText(h,'b'); assert(st.includes('ما واجد تناسبني')); assert(NOT_SUIT_R162.test(st));
  assert.equal(stickerAfterText(h,'a'),''); // not a sticker
  const h2=[{id:'o',direction:'outbound',body:'العفو'},{id:'a',direction:'inbound',message_type:'text',body:'شكرا'},{id:'b',direction:'inbound',message_type:'sticker'}];
  assert.equal(stickerAfterText(h2,'b'),''); // thanks + sticker stays silent (R49)
  assert(idx.includes('out.guard_r162 = true')); assert(idx.includes('(R162)'));
});
test('R161: a quoted message is shown to the model',()=>{
  assert(quoteNote({direction:'outbound',body:'الفيلا اللي بـ72 الف'}).includes('رد على رسالة منا: «الفيلا اللي بـ72 الف»'));
  assert(quoteNote({direction:'inbound',message_type:'image',matched_property_id:'p1'}).includes('«صورة» | عقار مرتبط: p1'));
  assert(quoteNote({direction:'inbound',message_type:'audio',transcript:'ابي اشوفها'}).includes('صوتية: ابي اشوفها'));
  assert(idx.includes('id,whatsapp_message_id,reply_to_message_id,direction,message_type'));
});
test('R160: owner says sold → his open offers close',()=>{
  const R=re('OWNER_SOLD_R160');
  for(const t of ['الارض تم بيعها','خلاص انباعت','بعناها الحمدلله','ما عاد للبيع']) assert(R.test(t),t);
  for(const t of ['كم سعرها','ابي ابيع بيتي']) assert(!R.test(t),t);
  assert(idx.includes('ما نستلم: انباع عند المالك'));
});
test('R166: another kind of property asked → no villa ad pushed over it (له الحمد)',()=>{
  const R=re('R166_OTHER_KIND');
  for(const t of ['هل عندكم شقق غرفه وغرفتين','ومحلات','ابي ارض في بركاء']) assert(R.test(t),t);
  for(const t of ['كم مساحة الارض','الفيلا فيها مخزن؟','أبي أزور فيلا الرميس باكر']) assert(!R.test(t),t);
  assert(!R.test('الفيلا'));
});
test('R138: a legal / ownership question or another kind is never an owner question (Tourkia 71507676)',()=>{
  const R=re('R138_NOT_OWNER');
  for(const t of ['الشراء العماني فقط أو للوافدين','هل الأجنبي يقدر يتملك','المحلات المتوفرة']) assert(R.test(t),t);
  assert(!R.test('الماي موصل ؟'));
});
test('R165: at the property (key, «حصلته», «احنا عند الفيلا») is a visit now (Salim 95351533)',()=>{
  const m=idx.match(/const VISIT_HINT = (\/.*\/i);/); const H=eval(m[1]);
  for(const t of ['وين المفتاح','حصلته','نحن عند الفيلا']) assert(H.test(t),t);
  assert(idx.includes('- agreed (R165): العميل عند العقار الحين'));
});
test('R163: one visit question per reply',()=>{ assert(idx.includes('out.guard_r163_one_visit_q = true')); });
test('R161 screen: quoted messages older than the page come with it and are drawn',()=>{
  const inbox=fs.readFileSync('supabase/functions/whatsapp-inbox/index.ts','utf8'),chat=fs.readFileSync('crm-whatsapp-chat.js','utf8'),base=fs.readFileSync('app-base-v15.html','utf8');
  assert(inbox.includes('quoted,automation_events')); assert(chat.includes('waInboxQuoted')); assert(base.includes('waInboxQuoted=data.quoted||[]'));
});
test('R78/R162: the reason question counts once per 21 days, not forever (Mohsen asked 8 Oct about another villa)',()=>{
  const {reasonAskedRecently}=new Function(strip(grab('const REASON_Q','const VISIT_Q'))+';return {reasonAskedRecently};')();
  const old=[{direction:'outbound',body:'ممكن تذكريلي الاسباب اذا ما عليك امر',message_timestamp:new Date(Date.now()-57*864e5).toISOString()}];
  assert.equal(reasonAskedRecently(old),false);
  const recent=[{direction:'outbound',body:'ممكن تذكر لي الاسباب ليش ما ناسبتك الفيلا ؟',message_timestamp:new Date(Date.now()-3*864e5).toISOString()}];
  assert.equal(reasonAskedRecently(recent),true);
  assert(idx.includes('&& reasonAskedRecently(c.history)')); assert(idx.includes('!reasonAskedRecently(history)'));
});
test('R165: a visit happening now is saved at the current Muscat hour; the classifier sees Muscat times',()=>{
  const {muscatStamp}=new Function(strip(grab('export function muscatStamp(','async function watchVisit('))+';return {muscatStamp};')();
  assert.equal(muscatStamp('2026-12-02T08:47:09Z'),'2026-12-02 12:47');
  assert(/const time = out\.event === "agreed" && immediate \? nowHM/.test(idx));
  assert(idx.indexOf('const immediate = /(الحين')<idx.indexOf('return { ...out, time_final: time, applied: false }'));
});
test('R167: the other number chat is read with 20 messages, days and named attachments',()=>{
  assert(idx.includes('.eq("conversation_id", oc.data.id).order("message_timestamp", { ascending: false }).limit(20)'));
  assert(idx.includes('لا تطلبه منه مرة ثانية') && idx.includes('[ملف أرسله: مستند/ملكية/كروكي]') && idx.includes('(R167)'));
});
test('R168: replies wait about 3 minutes; the due tick answers, REPLY_DELAY_S=0 is the old wait',()=>{
  assert(/const REPLY_DELAY_S = Number\(Deno\.env\.get\("REPLY_DELAY_S"\) \?\? 180\)/.test(idx));
  assert(idx.includes('return json({ ok: true, deferred: "reply_due_tick" })'));
  assert(idx.includes('if (!review && !resume && !due && REPLY_DELAY_S <= 0) await sleep(DEBOUNCE_MS);'));
  const sql=fs.readFileSync('db/changes/212-reply-due-tick.forward.sql','utf8');
  assert(sql.includes("'due', true") && sql.includes("interval '180 seconds'") && sql.includes('reply_due_calls'));
});
test('R169: risky replies (a figure, an owner, a property fact) go through the pre-send check; plain ones do not',()=>{
  const {precheckWanted}=new Function(strip(grab('export const PRECHECK_FACT','const PRECHECK_RULES')).replace(/: string\[\]/g,'').replace(/\): boolean \{/g,'){')+';return {precheckWanted};')();
  assert.equal(precheckWanted({category:'buyer'},['الفيلا بـ 64 الف']),true);
  assert.equal(precheckWanted({category:'seller'},['تمام']),true);
  assert.equal(precheckWanted({category:'buyer'},['حياك الله']),false);
  assert.equal(precheckWanted({category:'buyer'},[]),false);
  assert(idx.includes('(العقل ما رد على هذي الرسالة بس، وباقي الردود شغالة: نرد احنا)') && idx.includes('out.precheck = pc ?'));
});
test('R169 verdict: a wrong fact stops or trims; a repeated ask only drops its line and never stops the reply',()=>{
  const src=grab('export function precheckVerdict','// facts_wrong may stop the reply;').replace(/export /g,'')
    .replace(/\(reply: string\[\], pc: \{[^}]*\}\): \{[^}]*\} \{/,'(reply, pc) {').replace(/new Set<number>/g,'new Set');
  const {precheckVerdict}=new Function(src+';return {precheckVerdict};')();
  const r=['a','b','c'];
  assert.deepStrictEqual(precheckVerdict(r,{ok:false,remove:[],repeat:[]}),{stop:true,kept:[]});
  assert.deepStrictEqual(precheckVerdict(r,{ok:false,remove:[1],repeat:[]}),{stop:false,kept:['a','c']});
  assert.deepStrictEqual(precheckVerdict(r,{ok:false,remove:[0,1,2],repeat:[]}),{stop:true,kept:[]});
  assert.deepStrictEqual(precheckVerdict(r,{ok:true,remove:[],repeat:[2]}),{stop:false,kept:['a','b']});
  // a reply that is only the repeated question goes as it is (no handoff for a question)
  assert.deepStrictEqual(precheckVerdict(['متى يناسبك تزور ؟'],{ok:true,remove:[],repeat:[0]}),{stop:false,kept:['متى يناسبك تزور ؟']});
  assert(idx.includes('reasoning: { effort: "medium" }, instructions: PRECHECK_RULES'));
});
