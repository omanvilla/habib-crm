/* Synthetic UI fixture only. It is not a Supabase authentication/RLS test. */
(function(){
'use strict';
const mode=location.pathname.includes('/before/')?'before':'after';
const actor=(location.pathname.match(/\/(?:before|after)\/(owner|muscat|barka|manager|viewer)\//)||[])[1]||'owner';
const uuid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const company=uuid(1),owner=uuid(2),muscat=uuid(3),barka=uuid(4);
const today=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Muscat'});
const relative=days=>new Date(Date.parse(today+'T12:00:00Z')+days*86400000).toISOString().slice(0,10);
const now=relative(0)+'T08:00:00Z';
const profiles=[
{id:owner,company_id:company,role:'owner',full_name:'مالك تجريبي',is_active:true},
{id:muscat,company_id:company,role:'agent',full_name:'موظفة مسقط التجريبية',is_active:true},
{id:barka,company_id:company,role:'agent',full_name:'موظفة بركاء التجريبية',is_active:true},
{id:uuid(5),company_id:company,role:'manager',full_name:'مدير تجريبي غير مستخدم فعلياً',is_active:true},
{id:uuid(6),company_id:company,role:'viewer',full_name:'عرض تجريبي غير مستخدم فعلياً',is_active:true}
];
const profile=profiles.find(p=>p.id===({owner,muscat,barka,manager:uuid(5),viewer:uuid(6)}[actor]));
const clients=[
{id:uuid(101),name:'عميل مسقط التجريبي',phone:'+96800000001',assigned_to:muscat,lead_route:'muscat',client_type:'buyer',is_buyer:true,lead_temperature:'warm',status:'warm',preferred_area:'الخوض',budget_max:95000,next_followup:relative(-2),human_contact_at:now},
{id:uuid(102),name:'عميلة بطلبين مستقلين',phone:'+96800000002',assigned_to:muscat,lead_route:'muscat',client_type:'buyer',is_buyer:true,lead_temperature:'hot',status:'hot',preferred_area:'الموالح',budget_max:130000,human_contact_at:now},
{id:uuid(103),name:'عميل متابعة بركاء',phone:'+96800000003',assigned_to:barka,lead_route:'barka',client_type:'buyer',is_buyer:true,lead_temperature:'warm',status:'warm',preferred_area:'الصومحان',budget_max:68000,next_followup:relative(0),human_contact_at:now},
{id:uuid(106),name:'مستثمر مسقط الاصطناعي',phone:'+96800000006',assigned_to:owner,lead_route:'muscat',client_type:'investor',is_investor:true,lead_temperature:'warm',status:'warm',preferred_area:'مشروع على البحر',next_followup:relative(0)},
{id:uuid(105),name:'المستثمر الخاص الاصطناعي',phone:'+96800000005',assigned_to:owner,lead_route:'investment',client_type:'investor',is_investor:true,lead_temperature:'cold',status:'cold'},
{id:uuid(104),name:'بائعة بركاء التجريبية',phone:'+96800000004',assigned_to:barka,lead_route:'barka',client_type:'seller',is_seller:true,lead_temperature:'cold',status:'cold',preferred_area:'حي عاصم',human_contact_at:null}
].map((c,i)=>({...c,phone_normalized:c.phone,company_id:company,archived:false,followup_suppressed:false,created_at:relative(-i-2)+'T08:00:00Z',lead_score:i===1?80:40,notes:'بيانات اصطناعية؛ لا يوجد عميل حقيقي'}));
const requests=[
{id:uuid(207),client_id:uuid(106),assigned_to:owner,branch_key:'muscat',route_key:'muscat',request_type:'investor',preferred_area:'مشروع على البحر',budget_max:60000,next_followup:relative(0),pipeline_stage:'new'},
{id:uuid(206),client_id:uuid(105),assigned_to:owner,branch_key:'investment',route_key:'investment',request_type:'investor',preferred_area:null,pipeline_stage:'new'},
{id:uuid(201),client_id:uuid(101),assigned_to:muscat,branch_key:'muscat',route_key:'muscat',request_type:'buyer',preferred_area:'الخوض',budget_min:70000,budget_max:95000,next_followup:relative(-2),pipeline_stage:'qualified',qualified_at:now},
{id:uuid(202),client_id:uuid(102),assigned_to:muscat,branch_key:'muscat',route_key:'muscat',request_type:'buyer',preferred_area:'الموالح',budget_min:100000,budget_max:130000,next_followup:relative(0),pipeline_stage:'negotiation'},
{id:uuid(203),client_id:uuid(102),assigned_to:muscat,branch_key:'muscat',route_key:'muscat',request_type:'tenant',preferred_area:'المعبيلة',budget_min:200,budget_max:350,next_followup:relative(3),pipeline_stage:'new'},
{id:uuid(204),client_id:uuid(103),assigned_to:barka,branch_key:'barka',route_key:'barka',request_type:'buyer',preferred_area:'الصومحان',budget_min:55000,budget_max:68000,next_followup:relative(0),pipeline_stage:'qualified',qualified_at:now},
{id:uuid(205),client_id:uuid(104),assigned_to:barka,branch_key:'barka',route_key:'barka',request_type:'seller',preferred_area:'حي عاصم',budget_max:75000,next_followup:null,pipeline_stage:'new'}
].map(r=>({...r,company_id:company,status:'active',lead_temperature:r.pipeline_stage==='qualified'?'hot':'warm',property_type:'villa',property_types:['villa'],preferred_areas:[r.preferred_area],created_at:relative(-5)+'T08:00:00Z',updated_at:now,created_via:'manual'}));
const properties=[
{id:uuid(301),title:'فيلا عائلية في الخوض',property_code:'TEST-M01',branch_key:'muscat',wilayat:'السيب',area:'الخوض',price:89000,status:'available',bedrooms:4,land_size:300,sourced_by:muscat},
{id:uuid(302),title:'فيلا الموالح بحديقة',property_code:'TEST-M02',branch_key:'muscat',wilayat:'السيب',area:'الموالح',price:125000,status:'negotiating',bedrooms:5,land_size:360,sourced_by:muscat},
{id:uuid(303),title:'شقة المعبيلة للإيجار',property_code:'TEST-M03',branch_key:'muscat',wilayat:'السيب',area:'المعبيلة',price:300,status:'available',bedrooms:2,land_size:110,type:'apartment',sourced_by:muscat},
{id:uuid(304),title:'فيلا الصومحان الجديدة',property_code:'TEST-B01',branch_key:'barka',wilayat:'بركاء',area:'الصومحان',price:65000,status:'reserved',bedrooms:4,land_size:330,sourced_by:barka},
{id:uuid(305),title:'فيلا حي عاصم',property_code:'TEST-B02',branch_key:'barka',wilayat:'بركاء',area:'حي عاصم',price:75000,status:'available',bedrooms:4,land_size:400,sourced_by:barka}
].map((p,i)=>({...p,type:p.type||'villa',company_id:company,added_by:p.sourced_by,owner_id:uuid(p.branch_key==='barka'?902:901),archived:false,images:[],created_at:relative(-i-1)+'T08:00:00Z',updated_at:now,expected_commission:900,owner_net:p.price-900}));
const visits=[
{id:uuid(401),client_id:uuid(101),request_id:uuid(201),property_id:uuid(301),agent_id:muscat,viewing_date:relative(0),viewing_time:'11:00:00',status:'confirmed'},
{id:uuid(402),client_id:uuid(102),request_id:uuid(202),property_id:uuid(302),agent_id:muscat,viewing_date:relative(1),viewing_time:'16:30:00',status:'scheduled'},
{id:uuid(403),client_id:uuid(103),request_id:uuid(204),property_id:uuid(304),agent_id:barka,viewing_date:relative(0),viewing_time:'17:00:00',status:'scheduled'},
{id:uuid(404),client_id:uuid(101),request_id:uuid(201),property_id:uuid(301),agent_id:muscat,viewing_date:relative(-4),viewing_time:'12:00:00',status:'done'},
{id:uuid(405),client_id:uuid(101),request_id:uuid(201),property_id:uuid(301),agent_id:muscat,viewing_date:relative(-3),viewing_time:'12:00:00',status:'done'},
{id:uuid(406),client_id:uuid(101),request_id:uuid(201),property_id:uuid(301),agent_id:muscat,viewing_date:relative(-2),viewing_time:'12:00:00',status:'cancelled'}
].map(v=>({...v,company_id:company,created_by:v.agent_id,created_at:now,archived:false,row_version:1,duration_minutes:60,pipeline_outcome:v.status==='done'?'followup':null}));
const db={profiles,companies:[{id:company,name:'أبناء حبيب · شركة اختبار',created_at:'2026-05-06T15:00:00Z',default_company_commission:0}],clients,client_requests:requests,properties,viewings:visits,
// SQL148 (19 Nov 2026): one handed-over chat per branch for «عملاء يحتاجونك الحين» and its «آخر رسالة من مين ومتى» line
whatsapp_conversations:[
{id:uuid(1701),company_id:company,client_id:uuid(101),route_key:'muscat',assigned_to:muscat,customer_name:'عميل مسقط الاصطناعي',customer_wa_id:'96800000101',human_handoff_required:true,handoff_reason:'مشتري جاد: يسأل عن الحجز (اختبار)',handoff_updated_at:now,last_inbound_at:now,owner_alert_done_at:null,updated_at:now},
{id:uuid(1702),company_id:company,client_id:uuid(103),route_key:'barka',assigned_to:barka,customer_name:'عميل بركاء الاصطناعي',customer_wa_id:'96800000103',human_handoff_required:true,handoff_reason:'طلب اتصال: يبي أحد يكلمه (اختبار)',handoff_updated_at:now,last_inbound_at:now,owner_alert_done_at:null,updated_at:now}],
owners:[{id:uuid(901),company_id:company,added_by:muscat,name:'مالك مسقط الاصطناعي',phone:'+96800000011',owner_type:'owner',archived:false},{id:uuid(902),company_id:company,added_by:barka,name:'مالك بركاء الاصطناعي',phone:'+96800000012',owner_type:'owner',archived:false}],
// SQL160 (27 Nov 2026): Ahmed's saved answers (owner-only table, like the real RLS): one waiting, one in use
agent_saved_answers:[{id:uuid(1801),company_id:company,property_id:uuid(305),question:'هل الفيلا جديدة؟ عن فيلا حي عاصم',answer:'نعم',status:'pending',source_conversation_id:uuid(1702),created_at:relative(-1)+'T09:00:00Z'},
{id:uuid(1802),company_id:company,property_id:null,question:'موقع المكتب',answer:'المكتب في مبنى اختبار، الطابق الثالث',status:'active',source_conversation_id:null,created_at:relative(-3)+'T09:00:00Z',decided_at:relative(-3)+'T10:00:00Z'}],
// SQL123: one new-listing client kept outside the best 20 (owner-only table, like the real RLS)
whatsapp_outreach_queue:[{id:uuid(1501),company_id:company,kind:'new_listing',status:'skipped',reason:'over_cap',dry_run:false,property_id:uuid(305),client_id:uuid(103),conversation_id:uuid(1601),route_key:'barka',summary:'قريب (نفس الولاية) · طلبه: فيلا في بركاء بحدود 80 الف',messages:['نزل عندنا فيلا في حي عاصم بـ 75 الف ممكن يناسب طلبك','لين الحين تبحث ؟'],created_at:now}],
company_lead_routes:[{id:uuid(1301),company_id:company,route_key:'muscat',label:'مسقط',assigned_to:muscat,is_active:true},{id:uuid(1302),company_id:company,route_key:'barka',label:'بركاء',assigned_to:barka,is_active:true}],
rejection_reasons:[{id:uuid(1401),company_id:null,code:'price_high',label_ar:'السعر أعلى من الميزانية',category:'price',is_active:true,sort_order:1},{id:uuid(1402),company_id:null,code:'location',label_ar:'الموقع غير مناسب',category:'property',is_active:true,sort_order:2}],
tasks:[
{id:uuid(501),user_id:muscat,client_id:uuid(101),request_id:uuid(201),title:'تأكيد موعد زيارة الخوض',due_date:relative(0),priority:'high'},
{id:uuid(502),user_id:muscat,client_id:uuid(102),request_id:uuid(202),title:'توثيق نتيجة التفاوض على طلب الشراء',due_date:relative(-1),priority:'high'},
{id:uuid(503),user_id:barka,client_id:uuid(103),request_id:uuid(204),title:'متابعة تمويل الصومحان',due_date:relative(0),priority:'medium'}
].map(t=>({...t,company_id:company,done:false,created_at:now})),
deals:[{id:uuid(601),company_id:company,client_id:uuid(102),request_id:uuid(202),property_id:uuid(302),agent_id:muscat,stage:'negotiation',updated_at:now,created_at:now,company_commission:500}],
property_inquiries:[
{id:uuid(701),company_id:company,client_id:uuid(101),request_id:uuid(201),property_id:uuid(301),assigned_to:muscat,has_inbound_inquiry:true,inquiry_count:2,status:'viewed',source:'whatsapp'},
{id:uuid(702),company_id:company,client_id:uuid(102),request_id:uuid(202),property_id:uuid(302),assigned_to:muscat,has_inbound_inquiry:false,inquiry_count:1,status:'viewing_scheduled',source:'other'}
],
property_marketing_events:[
{id:uuid(801),company_id:company,property_id:uuid(301),channel:'instagram',event_type:'publish',views:0,reach:0,total_interactions:0,last_synced_at:now,published_at:now,sync_status:'synced',url:'https://www.instagram.com/reel/TESTZERO/',link_key:'instagram:TESTZERO',created_at:now},
{id:uuid(802),company_id:company,property_id:uuid(302),channel:'instagram',event_type:'publish',views:null,reach:null,total_interactions:null,last_synced_at:null,sync_status:'manual',url:'https://www.instagram.com/reel/TESTNULL/',link_key:'instagram:TESTNULL',created_at:now},
{id:uuid(803),company_id:company,property_id:uuid(304),channel:'instagram',event_type:'publish',views:1200,reach:800,total_interactions:30,last_synced_at:relative(-7)+'T08:00:00Z',sync_status:'error',sync_error:'TEST stale metric',url:'https://www.instagram.com/reel/TESTOLD/',link_key:'instagram:TESTOLD',created_at:now}
]};
const signedOutKey='crm-preview-signedout:'+location.pathname;
let signedOut=sessionStorage.getItem(signedOutKey)==='true',listeners=[],next=1000;
const state={actor,mode,profile,db,calls:[],failNext:null,externalRequests:0,synthetic:true};
window.CRMPREVIEW=state;
// Minimal synthetic model for the SQL target/private-property contract.
// It is not an implementation or test of production RLS.
function privateProperty(id){
 return (db.client_requests||[]).some(r=>r.subject_property_id===id&&(r.route_key==='investment'||r.branch_key==='investment'||db.clients.some(c=>c.id===r.client_id&&c.lead_route==='investment')));
}
function allowed(row,table){
 if(!row)return false;
 if(table==='whatsapp_outreach_queue'&&profile.role!=='owner')return false;
 if(table==='agent_saved_answers'&&profile.role!=='owner')return false;
 // SQL79/82/85 (11 Nov 2026, decision 6 of 18 Nov: «مفتوح للموظف مثل الحين»): staff read investors, their requests,
 // chats and the projects like any client; only the owner's private WhatsApp line (route 'owner') stays owner-only
 // (owner_line_is_private). Branch targets and performance still leave investment out (privateProperty, branchMember).
 // Real RLS is tested separately in SQL.
 if(profile.role!=='owner'){
  const ownerConversation=id=>!!id&&(db.whatsapp_conversations||[]).some(c=>c.id===id&&c.route_key==='owner');
  if(row.route_key==='owner'||row.transport_route_key==='owner'||ownerConversation(row.conversation_id)||ownerConversation(row.source_conversation_id))return false;
 }
 if(profile.role!=='agent')return true;
 // SQL79 (Ahmed): Muscat and Barka staff read each other's properties, owners, clients, requests, visits, deals and
 // chats. Own tasks only. Per-branch membership still governs targets, performance, dashboard work and follow-up
 // lists: that is branchMember() below.
 if(table==='tasks')return row.user_id===profile.id;
 if(table==='company_lead_routes')return row.assigned_to===profile.id;
 if(table==='rejection_reasons')return row.company_id==null||row.company_id===company;
 if(table==='companies')return row.id===company;
 return !row.company_id||row.company_id===company;
}
// The pre-SQL79 branch boundary, kept for the lists that are still per branch (staff_is_branch_member).
function branchMember(row,table){
 if(!row||profile.role!=='agent')return !!row;
 const branch=actor;
 if(['properties'].includes(table))return row.branch_key===branch;
 if(table==='clients')return row.lead_route===branch;
 if(table==='client_requests')return row.branch_key===branch;
 if(table==='owners')return properties.some(p=>p.owner_id===row.id&&p.branch_key===branch);
 if(table==='company_lead_routes')return row.route_key===branch;
 if(table==='rejection_reasons')return row.company_id==null||row.company_id===company;
 if(table==='profiles')return row.id===profile.id;
 if(table==='companies')return row.id===company;
 if(table==='tasks')return row.user_id===profile.id;
 if(row.property_id)return properties.some(p=>p.id===row.property_id&&p.branch_key===branch);
 if(row.client_id)return clients.some(c=>c.id===row.client_id&&c.lead_route===branch);
 return row.company_id===company&&(!row.user_id||row.user_id===profile.id);
}
function decorate(row){
 const result={...row};
 if(row.client_id)result.client=clients.find(c=>c.id===row.client_id);
 if(row.property_id)result.property=properties.find(p=>p.id===row.property_id);
 if(row.agent_id||row.assigned_to)result.agent=profiles.find(p=>p.id===(row.agent_id||row.assigned_to));
 if(profile.role!=='owner')for(const field of ['owner_net','expected_commission','company_commission','agent_commission','commission_total','company_share','agent_share','broker_id','broker_commission','employee_commission_percent'])result[field]=null;
 return result;
}
// Marketing identity/index adapter for synthetic tests. Real SQL parity is
// checked separately; the application calls the existing database normalizer.
function marketingLinkKey(raw){
 try{const u=new URL(String(raw||'').trim()),host=u.hostname.toLowerCase().replace(/^www\./,'');let m;
  if(['instagram.com','instagr.am'].includes(host)){
   m=u.pathname.match(/^\/(?:p|reel|reels|tv)\/([A-Za-z0-9_-]+)(?:[/?#]|$)/i);if(m)return 'instagram:'+m[1];
   m=u.pathname.match(/^\/share\/(?:reel|p)\/([A-Za-z0-9_-]+)(?:[/?#]|$)/i);if(m)return 'instagram-share:'+m[1];
  }
  if(host==='youtu.be'){m=u.pathname.match(/^\/([A-Za-z0-9_-]+)(?:[/?#]|$)/);if(m)return 'youtube:'+m[1];}
  if(host==='youtube.com'){m=u.pathname.match(/^\/shorts\/([A-Za-z0-9_-]+)(?:[/?#]|$)/i);if(m)return 'youtube:'+m[1];if(u.pathname==='/watch'&&/^[A-Za-z0-9_-]+$/.test(u.searchParams.get('v')||''))return 'youtube:'+u.searchParams.get('v');}
 }catch(_){}return null;
}
function query(name){
 const table=({crm_properties_access:'properties',crm_deals_access:'deals'}[name]||name);
 let predicates=[],orders=[],range=null,limit=null,single=false,head=false,operation=null;
 const q={
 select(_columns,options){head=!!options?.head;return q;},
 eq(k,v){predicates.push(r=>r[k]===v);return q;},neq(k,v){predicates.push(r=>r[k]!==v);return q;},
 in(k,v){predicates.push(r=>v.includes(r[k]));return q;},
 gte(k,v){predicates.push(r=>r[k]>=v);return q;},gt(k,v){predicates.push(r=>r[k]>v);return q;},
 lte(k,v){predicates.push(r=>r[k]<=v);return q;},lt(k,v){predicates.push(r=>r[k]<v);return q;},
 is(k,v){predicates.push(r=>r[k]===v||(v===null&&r[k]==null));return q;},
 not(k,op,v){const values=String(v).replace(/[()]/g,'').split(',');predicates.push(r=>!values.includes(r[k]));return q;},
 ilike(k,v){predicates.push(r=>String(r[k]||'').toLowerCase().includes(String(v).replace(/%/g,'').toLowerCase()));return q;},
 like(k,v){const re=new RegExp('^'+String(v).replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replace(/%/g,'.*').replace(/_/g,'.')+'$');predicates.push(r=>re.test(String(r[k]??'')));return q;},
 or(){return q;},order(k,opts={}){orders.push([k,opts.ascending!==false]);return q;},
 range(a,b){range=[a,b];return q;},limit(v){limit=v;return q;},single(){single=true;return q;},maybeSingle(){single=true;return q;},
 insert(v){operation=['insert',v];return q;},update(v){operation=['update',v];return q;},upsert(v){operation=['upsert',v];return q;},
 delete(){operation=['delete'];return q;},
 then(resolve,reject){return Promise.resolve().then(()=>{
  state.calls.push({table,operation:operation?.[0]||'read'});
  if(signedOut)return {data:null,error:{message:'TEST session signed out'}};
  if(state.failNext===table){state.failNext=null;return {data:null,error:{message:'TEST simulated save/load failure'}};}
  let source=db[table]||[];
  if(table==='property_marketing_events')source.forEach(r=>{r.link_key=marketingLinkKey(r.url);});
  let rows=source.filter(r=>allowed(r,table)&&predicates.every(p=>p(r)));
  if(operation){
   if(operation[0]==='delete')return {data:null,error:{message:'TEST permanent delete disabled'}};
   if(operation[0]==='insert'||operation[0]==='upsert'){
    const values=Array.isArray(operation[1])?operation[1]:[operation[1]];
    rows=[];
    for(const value of values){
     const record={id:value.id||uuid(next++),company_id:company,created_at:now,updated_at:now,archived:false,...value};
     if(table==='clients'&&!record.lead_route)record.lead_route=actor==='barka'?'barka':'muscat';
     if(table==='clients'&&record.phone){
      record.phone_normalized='+'+String(record.phone).replace(/\D/g,'');
      if(source.some(r=>r.company_id===record.company_id&&r.phone_normalized===record.phone_normalized))return {data:null,error:{code:'23505',message:'TEST duplicate normalized phone'}};
     }
     if(table==='client_requests'&&!record.branch_key)record.branch_key=actor==='barka'?'barka':'muscat';
     if(table==='properties'&&!record.branch_key)record.branch_key=record.wilayat==='بركاء'?'barka':'muscat';
     if(!allowed(record,table))return {data:null,error:{message:'TEST fixture scope denial'}};
     if(source.some(r=>r.id===record.id))return {data:null,error:{code:'23505',message:'TEST duplicate ID'}};
     if(table==='property_marketing_events'){record.link_key=marketingLinkKey(record.url);if(record.link_key&&source.some(r=>r.company_id===record.company_id&&r.link_key===record.link_key))return {data:null,error:{code:'23505',message:'TEST property_marketing_link_key_unique'}};}
     source.push(record);rows.push(record);
    }
    db[table]=source;
   }else{
    if(!rows.length)return {data:null,error:{message:'TEST record not found'}};
    rows.forEach(r=>Object.assign(r,operation[1]));
   }
  }
  for(const [key,asc] of orders.slice().reverse())rows.sort((a,b)=>String(a[key]||'').localeCompare(String(b[key]||''))*(asc?1:-1));
  const count=rows.length;
  if(range)rows=rows.slice(range[0],range[1]+1);
  if(range&&table==='properties'&&Number(state.propertyPageSize)>0)rows=rows.slice(0,Number(state.propertyPageSize));
  if(limit!==null)rows=rows.slice(0,limit);
  const data=rows.map(decorate);
  return {data:head?null:single?(data[0]||null):data,count,error:single&&!data.length?{message:'TEST record not found'}:null};
 }).then(resolve,reject);}
 };return q;
}
// Branch API contracts are modeled separately from historical employee APIs.
// SQL acceptance tests prove their accounting and real authorization predicates.
// SQL138: no branch inventory goal (one company number, 25); 3 deals and OMR 5,400 a month
const fixtureGoalFields={inventory_target:null,weekly_new_properties_target:2,daily_followups_target:10,weekly_viewings_target:5,reservations_target:3,booking_commission_target:5400};
const fixtureSavedGoalKeys=Object.keys(fixtureGoalFields).filter(k=>k!=='inventory_target');
const fixtureGoalKeys={inventory:'inventory_target',new_properties:'weekly_new_properties_target',followups:'daily_followups_target',viewings:'weekly_viewings_target',bookings:'reservations_target',expected_commission:'booking_commission_target'};
function fixtureBranchKeys(){return ['barka','muscat'].filter(branch=>profile.role!=='agent'||db.company_lead_routes.some(r=>r.route_key===branch&&r.is_active&&r.assigned_to===profile.id));}
function fixtureBranchGoal(branch,month){
 const stored=(db.branch_monthly_targets||[]).find(row=>row.branch_key===branch&&row.month_start===month),targets={...fixtureGoalFields};
 if(stored)for(const key of fixtureSavedGoalKeys)targets[key]=stored[key];
 return {id:branch,branch,branch_key:branch,name:branch==='muscat'?'مسقط':'بركاء',month_start:month,goals:Object.fromEntries(Object.entries(fixtureGoalKeys).map(([key,column])=>[key,targets[column]])),targets,updated_at:stored?.updated_at||null,configured:!!stored};
}
// 17 Nov 2026: home, calls, follow-up and owner-tool RPCs added since 30 Sep. Shapes copied from the live functions
// (keys only, read as the test accounts in a rolled-back transaction); every value below is synthetic.
const fixtureDayTaskStore={};
const kindEst=()=>5; // SQL185: 5 minutes per call (estimated, a bit generous)
function fixtureDayTasks(d){
 if(d!==today)return [];
 if(fixtureDayTaskStore[d])return fixtureDayTaskStore[d];
 const R=[{key:'meet',label:'✅ حدد موعد يقابل المالك',hot:true},{key:'think',label:'🤔 بيفكر ويرد'},{key:'no_answer',label:'📵 ما رد (أرسلت الواتساب)'},{key:'no',label:'❌ ما يبيها'}];
 const T=(n,assignee,extra)=>({id:uuid(2300+n),assignee,sort:n*10,priority:'normal',kind:'call',time_hint:n===5?'بعد العصر':null,person_name:'عميل اصطناعي '+n,phone:'+9680000009'+n,
  title:'زار العقار الاصطناعي ويسأل عن السعر',topic:'عقار اصطناعي في الصومحان (بيانات اختبار).',last_happened:'أمس كتب رسالة اصطناعية.',goal:'تحجزين موعد مع المالك التجريبي.',
  say_text:'السلام عليكم، معك موظفة المكتب التجريبي. يناسبك تلتقي فينا اليوم؟',if_then:[{if:'لو قال قول لي السعر',then:'قولي: السعر المعروض، والتفاوض وجهاً لوجه.'}],
  wa_text:'السلام عليكم، يناسبك تلتقي فينا اليوم؟',results:R,property_label:'عقار اصطناعي',client_id:null,conversation_id:null,owner_note:'ملاحظة للمالك بس (اصطناعية)',
  status:'todo',result_key:null,result_label:null,result_note:null,done_at:null,done_by_name:null,started_at:null,est_minutes:kindEst(extra),...extra});
 return fixtureDayTaskStore[d]=[T(1,barka,{priority:'close'}),T(2,barka,{priority:'hot',status:'done',result_key:'think',result_label:'🤔 بيفكر ويرد',done_at:relative(0)+'T05:20:00Z',started_at:relative(0)+'T05:12:00Z',done_by_name:'موظفة بركاء التجريبية'}),
  T(3,barka,{}),T(4,muscat,{priority:'close'}),T(5,muscat,{}),T(8,muscat,{kind:'owner',title:'مهمة بدون أزرار نتيجة (6 ديسمبر)',results:[]}),T(6,owner,{kind:'owner',title:'قرار المالك على عرض اصطناعي',goal:'تقرر: تقبل العرض الاصطناعي ولا لا.',if_then:[{if:'لو طلب أكثر',then:'اسأله عن آخر سعر يقبله.'}],say_text:null,wa_text:null,results:[{key:'done',label:'✅ قررت'}]})];
}
function fixtureExtraRpc(name,args){
 const ok=data=>({data,error:null}),isOwner=profile.role==='owner',staff=profile.role==='agent';
 const branchName=b=>({muscat:'مسقط',barka:'بركاء'}[b]||b);
 const mineRow=(row,table)=>allowed(row,table)&&branchMember(row,table);
 const ownerOnly=()=>({data:null,error:{message:'TEST owner only',code:'42501'}});
 const weekStart=relative(-((new Date(today+'T12:00:00Z').getUTCDay()+1)%7));
 const visitRow=v=>({id:v.id,client:clients.find(c=>c.id===v.client_id)?.name||'عميل',property:properties.find(p=>p.id===v.property_id)?.title||'',viewing_date:v.viewing_date,viewing_time:v.viewing_time,notes:'بيانات اصطناعية'});
 const chat=(c,extra)=>({client_id:c.id,name:c.name,phone:c.phone,route_key:c.lead_route,conversation_id:uuid(1500+Number(c.id.slice(-3))),last_message:'رسالة اصطناعية من العميل',last_inbound_at:relative(-1)+'T09:30:00Z',...extra});
 const home=()=>{
  const vs=db.viewings.filter(v=>mineRow(v,'viewings')&&!v.archived),overdue=vs.filter(v=>v.viewing_date<today&&['scheduled','confirmed'].includes(v.status)),
   upcoming=vs.filter(v=>v.viewing_date>=today&&['scheduled','confirmed'].includes(v.status));
  const branches=fixtureBranchKeys().map(b=>({branch:b,available:properties.filter(p=>p.branch_key===b&&p.status==='available').length,reserved:properties.filter(p=>p.branch_key===b&&p.status==='reserved').length}));
  return {today,report:{week_start:weekStart,new_clients:clients.filter(c=>mineRow(c,'clients')).length,sales_month:0,visits_done:vs.filter(v=>v.status==='done').length,agent_replies:isOwner?12:null,bookings_month:1},
   overdue:overdue.map((v,i)=>Object.assign(visitRow(v),{stuck:i===0})),overdue_total:overdue.length,overdue_stuck:overdue.length?1:0,owner_leads_matched:2,upcoming:upcoming.map(visitRow),problems:[],
   properties:{branches,no_video:[],unchecked:1,added_week:2},owner_leads_new:isOwner?1:0};
 };
 const callPeople=()=>profiles.filter(p=>p.role==='agent'&&(!staff||p.id===profile.id));
 const span=(from,to,calls,target,extra)=>({from,to,calls,target,...extra});
 // ?failhome=N (19 Nov 2026): the home read fails N times, to check the old dashboard never comes back
 if((name==='crm_owner_home'||name==='crm_staff_home')&&typeof location!=='undefined'){
  const n=Number(new URLSearchParams(location.search).get('failhome')||0);window.__homeFails=(window.__homeFails||0)+1;
  if(window.__homeFails<=n)return {data:null,error:{message:'TEST home failed',code:'57014'}};
 }
 switch(name){
  case 'crm_owner_home':return isOwner?ok({...home(),auto_visits:1}):ownerOnly();
  case 'crm_staff_home':return isOwner?ownerOnly():ok({...home(),scope:'staff'});
  // SQL126 (18 Nov 2026): waiting buyers and contracts at the top of the owner home
  case 'crm_home_attention':{
   // SQL130: staff (manager, agent) read it too
   const bs=clients.filter(c=>c.lead_route!=='investment').slice(0,2);
   return ok({waiting:bs.map((c,i)=>({conversation_id:uuid(1500+Number(c.id.slice(-3))),client_id:c.id,route:c.lead_route,name:c.name,phone:c.phone,
      question:i?'هل مفروشه؟':'كم سعر الفيلا وكم المساحة ؟',asked_at:relative(-1)+'T0'+(8+i)+':15:00Z'})),
    expiring:properties.slice(0,1).map(p=>({id:p.id,name:p.title,branch:p.branch_key,end_date:relative(40),days_left:40})),
    unchecked:properties.slice(1,2).map(p=>({id:p.id,name:p.title,branch:p.branch_key,status:p.status,checked_at:null})),
    new_contracts:[{study_id:uuid(1700),client_id:clients[0].id,conversation_id:uuid(1701),name:'مالك اصطناعي',phone:'+96890000000',property:'أرض · النعمان',accepted_at:relative(-2)+'T08:00:00Z'}]});
  }
  case 'crm_waiting_buyer_done':case 'crm_property_confirm_available':return ok(true); // SQL130: staff too
  // SQL144 (19 Nov 2026): the last reply audit, owner only (synthetic)
  case 'crm_reply_audit_card':{
   if(!isOwner)return ownerOnly();
   const cs=clients.filter(c=>c.lead_route!=='investment').slice(0,3);
   return ok({run:{id:uuid(1800),period_start:relative(-1)+'T10:30:00Z',period_end:relative(0)+'T03:30:00Z',checked_count:14,findings_count:2,
     replied_clients:cs.map((c,i)=>({conversation_id:uuid(1810+i),name:c.name,phone:c.phone,route:c.lead_route,replies:i+1})),
     system_health:{status:'ok',reasons:[]},summary:'فحص اصطناعي',created_at:relative(0)+'T03:31:00Z'},
    findings:[{id:uuid(1820),customer_name:cs[0].name,error_type:'sold_offered',severity:'critical',explanation:'عرض فيلا انباعت كأنها متوفرة\nكان لازم يقول انباعت ويعرض البديل',conversations_count:1,paused:true,status:'open',conversation_id:uuid(1810)},
     {id:uuid(1821),customer_name:cs[1].name,error_type:'style',severity:'normal',explanation:'الرد أربع رسائل وفيه كلام رسمي',conversations_count:3,paused:false,status:'open',conversation_id:uuid(1811)}],
    open_before:1});
  }
  case 'crm_paused_chats':{
   const items=clients.filter(c=>c.lead_route!=='investment'&&allowed(c,'clients')).slice(0,2).map((c,i)=>chat(c,i===0
    ?{kind:'negotiation',reason:'العميل يسأل عن خصم على السعر',summary:'يبي ينزل السعر 3 آلاف'}
    :{kind:'negotiation',reason:'دراسة سعر: مالك ينتظر تسعيرك',summary:'أرض في '+(c.preferred_area||'المنطقة')}));
   // SQL151: one direct contact waiting for the office, one quiet
   const dc=clients.filter(c=>c.lead_route!=='investment'&&allowed(c,'clients')).slice(2,4);
   const direct=dc.map((c,i)=>chat(c,{kind:i?'developer':'owner',reason:i?'مسوق مطور':'مالك نشتغل معاه',waiting:i===0,direct_contact_at:relative(-1)+'T08:00:00Z'}));
   return ok({items,total:items.length,ignored:1,direct});
  }
  case 'crm_set_direct_contact':return ok({ok:true,direct:!!args.p_on});
  // SQL153: the buyer's file link (the token is synthetic)
  case 'crm_property_file_link':return ok({token:'0123456789abcdef0123456789abcdef'});
  case 'crm_ignored_chats':{const c=clients.find(x=>x.lead_route==='barka');return ok({items:c&&allowed(c,'clients')?[chat(c,{reason:'رقم مكتب عقاري',ignored_at:relative(-3)+'T10:00:00Z',ignore_kind:'manual'})]:[],total:1});}
  case 'crm_property_twins':return ok([]);
  case 'crm_followups_today':{
   const items=clients.filter(c=>mineRow(c,'clients')&&c.lead_route!=='investment').map(c=>({id:uuid(1600+Number(c.id.slice(-3))),client_id:c.id,client:c.name,phone:c.phone,route_key:c.lead_route,lane:c.lead_route,
    reason:'ما رد من يومين',text:'هلا '+c.name+'، حاب أطمن هل لقيت اللي يناسبك؟',sends_text:'هلا، حاب أطمن هل لقيت اللي يناسبك؟',source:'auto',can_auto:false,has_chat:true,property:null,
    auto_after:relative(0)+'T14:00:00Z',created_at:now,instructed_at:null,template_name:'followup_check_v1',conversation_id:uuid(1500+Number(c.id.slice(-3))),owner_instruction:null}));
   return ok({items,auto_on:false,waiting_review:0});
  }
  case 'crm_calls_today':{
   const people=callPeople().map((p,i)=>({user_id:p.id,name:p.full_name,calls:4+i*3,target:10,week:span(weekStart,today,18+i*5,50),month:span(today.slice(0,8)+'01',today,60+i*9,100,{fixed:true})}));
   const mine=staff?people[0]?.calls||0:0,sum=k=>people.reduce((n,p)=>n+(k?p[k].calls:p.calls),0);
   return ok({day:today,mine,target:10,daily_target:10,week:span(weekStart,today,sum('week'),50*Math.max(1,people.length)),month:span(today.slice(0,8)+'01',today,sum('month'),100,{fixed:true}),people:staff?[]:people});
  }
  case 'crm_calls_log':{
   const days=Math.max(1,Math.min(62,args.p_days||31)),list=[...Array(7).keys()].map(i=>relative(-i));
   return ok({from:relative(-(days-1)),today,daily_target:10,people:callPeople().map((p,j)=>({user_id:p.id,name:p.full_name,
    days:list.map((d,i)=>{const wd=new Date(d+'T12:00:00Z').getUTCDay(),off=wd===5||wd===6;return {day:d,calls:off?0:(3+i+j)%11,target:off?0:10,note:off?null:(i===2?'اجتماع في المكتب':null),list:[]};})}))});
  }
  // SQL161 office (27 Nov 2026): staff get only their own card and no workers; nothing about money
  case 'crm_office_snapshot':{
   if(!['owner','manager','agent'].includes(profile.role))return {data:null,error:{message:'not_authorized',code:'42501'}};
   const boss=['owner','manager'].includes(profile.role),ago=m=>new Date(Date.now()-m*60000).toISOString();
   const W=(key,name,icon,status,mins,did)=>({key,name,icon,status,last_run:ago(mins),last_output:ago(mins),did});
   const people=profiles.filter(p=>p.role==='agent'&&p.is_active!==false&&(boss||p.id===profile.id)).map((p,i)=>({id:p.id,name:p.full_name,
    last_login_at:ago(60*(5+i*30)),branches:[p.id===muscat?'muscat':'barka'],calls:{from:today.slice(0,8)+'01',to:today,calls:33+i*40,target:100,fixed:true},
    tasks_done_30d:11+i*4,tasks_overdue:i?0:4,tasks_today:1,wa_replies_30d:i?0:3,wa_clients_30d:i?0:2,reply_minutes:i?null:19,
    followups:{done:i?12:34,per_day:10,workdays:3,days_hit:i?0:1},
    visits_week:i?4:1,visits_goal:5,new_properties_week:i?2:0,new_properties_goal:2,bookings_month:1,bookings_goal:3}));
   return ok({today,now,role:profile.role,waiting_conversations:boss?27:9,failed_jobs:[],staff:people,
    office_phone:boss?{replies_30d:1212,clients_30d:287,reply_minutes:34}:undefined,workers:boss?[
    W('brain','العقل (يرد في واتساب)','💬','green',6,'60 رد اليوم'),W('audit','فاحص الردود','🧐','green',170,'6 ملاحظة آخر يوم'),
    W('coach','مدرب الردود (أسبوعي)','🎓','green',8600,'تقرير كل سبت'),W('pricing','المسعّر','🏷️','green',40,'34 دراسة هالشهر'),
    W('followups','متابعة بعد الزيارة','📅','green',10,'7 رسالة هالأسبوع'),W('outreach','رسائل العملاء القدامى','📣','yellow',200,'12 رسالة هالأسبوع'),
    W('matcher','مطابقة عروض الملاك','🏠','green',120,'2256 مطابقة'),W('alerts','تنبيهات العقارات','🔔','green',9,null),
    W('voice','مفرّغ الرسائل الصوتية','🎙️','green',5,null),W('instagram','متابع إنستغرام','📸','red',300,null),
    {key:'referrals',name:'مسؤول الإحالات',icon:'🤝',status:'soon',last_run:null,last_output:null,did:'0 طلب إحالة هالشهر'},
    W('reminders','منبّه «ينتظر ردك»','⏰','green',20,'4 تنبيه اليوم'),W('day_tasks','مخطط «مهامي اليوم»','🗓️','green',900,'11 مهمة اليوم')]:[]});
  }
  // SQL173 «مهامي اليوم» (29 Nov 2026): staff get only their own rows and never owner_note; synthetic rows, kept in memory
  case 'crm_day_tasks':{
   if(!['owner','manager','agent'].includes(profile.role))return {data:null,error:{message:'not_authorized',code:'42501'}};
   const boss=['owner','manager'].includes(profile.role),d=args.p_date||today;
   const rows=fixtureDayTasks(d).filter(t=>boss||t.assignee===profile.id).map(t=>{const x={...t,assignee_name:profiles.find(p=>p.id===t.assignee)?.full_name};if(!boss)delete x.owner_note;return x;});
   const people=[...new Set(rows.map(r=>r.assignee))].map(id=>{const l=rows.filter(r=>r.assignee===id);return {id,name:profiles.find(p=>p.id===id)?.full_name,total:l.length,done:l.filter(r=>r.status==='done').length,
    hot:l.filter(r=>r.status==='done'&&(r.results||[]).some(x=>x.key===r.result_key&&x.hot)).length,last_done_at:l.map(r=>r.done_at).filter(Boolean).sort().pop()||null};});
   return ok({date:d,today,role:profile.role,me:profile.id,items:rows,people});
  }
  case 'crm_day_task_done':{
   const t=fixtureDayTasks(today).find(x=>x.id===args.p_id);if(!t)return {data:null,error:{message:'day_task_not_found'}};
   if(t.assignee!==profile.id&&!['owner','manager'].includes(profile.role))return {data:null,error:{message:'not_your_task',code:'42501'}};
   const r=(t.results||[]).find(x=>x.key===args.p_result)||(args.p_result==='done'?{key:'done',label:'خلصت'}:null);if(!r)return {data:null,error:{message:'result_required'}};
   const meet=!!r.hot&&!(profile.role==='owner'&&t.assignee===profile.id);
   if(meet&&(!['office','property'].includes(args.p_place)||!(args.p_when||'').trim()))return {data:null,error:{message:'meet_details_required',code:'22023'}};
   Object.assign(t,{status:'done',result_key:r.key,result_label:r.label,result_note:args.p_note||null,done_at:new Date().toISOString(),done_by_name:profile.full_name,meet_place:meet?args.p_place:null,meet_when:meet?args.p_when:null});
   return ok({ok:true,id:t.id,result:r.key,label:r.label,hot:!!r.hot,alert_in_minutes:meet?3:null});
  }
  case 'crm_day_task_start':{
   const t=fixtureDayTasks(today).find(x=>x.id===args.p_id);if(!t)return {data:null,error:{message:'day_task_not_found'}};
   if(t.assignee===profile.id&&!t.started_at&&t.status==='todo')t.started_at=new Date().toISOString();return ok({ok:true,id:t.id,started_at:t.started_at||null});
  }
  case 'crm_day_task_undo':{
   const t=fixtureDayTasks(today).find(x=>x.id===args.p_id);if(!t)return {data:null,error:{message:'day_task_not_found'}};
   Object.assign(t,{status:'todo',result_key:null,result_label:null,done_at:null,done_by_name:null,meet_place:null,meet_when:null});return ok({ok:true,id:t.id});
  }
  case 'crm_visits_unasked':return ok([]);
  // synthetic studies (19 Nov 2026): three waiting for approval, one waiting for the owner, one sent from the phone
  case 'crm_price_studies_pending':{
   const st=(n,status,route,extra)=>({id:uuid(1800+n),task_id:uuid(1850+n),version:1,status,route_key:route,conversation_id:uuid(1900+n),client_id:null,waiting:status==='awaiting_approval',
    owner_name:'مالك اصطناعي '+n,phone:'+9680000081'+n,property_kind:'مبنى',kind_raw:'villa',area:route==='barka'?'الرميس':'الخوض',wilayat:route==='barka'?'بركاء':'السيب',owner_price:60000,land_size:300,built_size:250,
    market_value:58000,asking_price:61000,negotiation_margin:3000,owner_net:57000,commission:1500,owner_message:'السلام عليكم، دراسة سعر مبدئية لعقارك في '+(route==='barka'?'الرميس':'الخوض')+' (نص اصطناعي للمعاينة)',
    owner_report_path:'reports/x/owner.pdf',internal_report_path:'reports/x/internal.pdf',submitted_at:now,sent_at:null,send_error:null,...extra});
   return ok({items:[st(1,'awaiting_approval','barka',{doc_grade:'A'}),st(2,'awaiting_approval','barka',{doc_grade:'B',doc_grade_note:'ناقص شهادة اتمام البناء'}),st(3,'awaiting_approval','muscat',{doc_grade:'C',doc_grade_note:'ناقص الملكية'}),st(4,'waiting_owner','barka'),
    st(5,'sent','muscat',{sent_at:now,send_error:'sent_by_phone:'+muscat,sent_by_name:'موظفة مسقط التجريبية'}),
    // SQL150: an office-call owner whose price fits, one whose price is above the asking price, and one kept inside the office
    // SQL185: nothing goes to an owner we went to (internal_reason office), nor to a broker
    st(6,'awaiting_approval','barka',{office_outreach:true,owner_price:59000,internal_reason:'office'}),st(7,'awaiting_approval','barka',{office_outreach:true,owner_price:66000,internal_reason:'office'}),
    st(9,'awaiting_approval','barka',{owner_price:62000,internal_reason:'broker',party_kind:'broker'}),
    st(8,'kept_internal','barka',{office_outreach:true,owner_price:55000,decided_at:now})],send_mode:'live'});
  }
  case 'crm_price_study_sent_by_phone':return ok({ok:true,study_id:args.p_study_id});
  // Staff read projects too (SQL82); Muscat investors are ordinary Muscat clients shared with staff (SQL79).
  case 'crm_investment_projects':return ok([{id:uuid(1701),name:'مشروع اصطناعي على البحر',developer:'مطور اختبار',area:null,notes:null,aliases:['المشروع الاصطناعي'],videos:[],clients:[{id:uuid(106),name:'مستثمر مسقط الاصطناعي',at:now}]}]);
  case 'crm_branch_people':return ok(['muscat','barka'].map(b=>({branch:b,name:profiles.find(p=>p.id===(b==='muscat'?muscat:barka)).full_name})));
  case 'crm_branch_performance':{
   const row=b=>{const pid=b==='muscat'?muscat:barka,n=b==='muscat';return {id:b,branch:b,branch_key:b,name:branchName(b),employee_id:pid,targets:{...fixtureGoalFields},
    active_inventory:properties.filter(x=>x.branch_key===b&&!x.archived&&!['sold','not_available'].includes(x.status)).length,new_properties:0,inquiries:n?6:3,inquiry_property_pairs:n?6:3,inquiry_pair_to_visit:0,
    inquiry_clients:n?4:2,replied_inquiry_clients:n?3:1,successful_staff_messages:n?7:5,outbound_messages:0,visits_booked:0,visits_done:0,visit_cohort_total:0,visit_cohort_done:0,visit_cohort_pending:0,visit_cohort_cancelled:0,
    inquiry_to_visit:0,visit_to_sale:0,followup_clients:0,activities:0,sales:0,sales_goal_met:false,reservations:0,active_reservations:0,cancelled_reservations:0,sales_without_reservation:0,receipt_count:0,
    company_commission:isOwner?20:null,expected_commission:isOwner?900:null,commission_collected:isOwner?0:null,unknown_company_commission:0,unknown_expected_commission:0};};
   const branches=fixtureBranchKeys().map(row);
   return ok({from:args.p_from,to:args.p_to,scope:staff?'branch':'company',branches,employees:branches.map(b=>({...b,id:b.employee_id,name:profiles.find(p=>p.id===b.employee_id).full_name}))});
  }
  case 'crm_whatsapp_usage':return isOwner?ok(['muscat','barka'].map((b,i)=>({route_key:b,used:120+i*40,free_limit:1000,blocked:false,last_ok:now}))):ownerOnly();
  case 'crm_reply_auto_send_get':return isOwner?ok({categories:[]}):ownerOnly();
  case 'crm_followup_variant_results':return isOwner?ok({variants:[],reply_hours:24}):ownerOnly();
  case 'crm_reply_variant_stats':return isOwner?ok({days:args.p_days||90,rows:[]}):ownerOnly();
  case 'crm_public_business_routes':return ok([]);
  case 'get_public_company_name':return ok(db.companies[0].name);
  // SQL114 (17 Nov 2026)
  case 'crm_mark_seen':profile.last_login_at=new Date().toISOString();return ok(null);
  case 'crm_call_next':return ok(clients.filter(c=>c.is_seller&&allowed(c,'clients')).map((c,i)=>({lead_id:uuid(1800+i),client_id:c.id,name:c.name,phone:c.phone,kind:'villa',area:c.preferred_area,wilayat:c.lead_route==='barka'?'بركاء':'السيب',price:75000,status:i===0?'studied':'open',created_at:relative(-i-1)+'T09:00:00Z',last_called_at:null,prio:i===0?1:i===1?2:4,why:i===0?'وافق على سعر الدراسة: اتصل وسجّل العقار':i===1?'انرسلت له رسالة «دراسة سعر عقارك جاهزة» من 8 يوم وما رد':null})).concat([{hunt_id:uuid(1900),name:'بائع تجريبي',phone:'96890000001',kind:'villa',area:'الصومحان',wilayat:'بركاء',price:63500,status:'hunt',link:'https://omanreal.com/p/TEST',source:'عمان ريل',created_at:relative(0)+'T08:00:00Z',last_called_at:null}]));
 }
 return null;
}
const client={
from:query,
rpc:async(name,args={})=>{
 state.calls.push({rpc:name,args:structuredClone(args)});
 if(signedOut)return {data:null,error:{message:'TEST signed out'}};
 if(state.failNext===name){state.failNext=null;return {data:null,error:{message:'TEST simulated RPC failure'}};}
 if(name==='crm_client_first_contacts'){
  const wanted=new Set(args.p_client_ids||[]),allowed=(await query('clients').select('*')).data||[];
  return {data:allowed.filter(c=>wanted.has(c.id)).map(c=>{const contacts=[...(db.whatsapp_messages||[]).map(m=>({...m,source:'whatsapp'})),...(db.instagram_messages||[]).map(m=>({...m,source:'instagram'}))].filter(m=>m.client_id===c.id&&m.direction==='inbound'&&m.message_timestamp&&(profile.role==='owner'||db.whatsapp_conversations.find(w=>w.id===m.conversation_id)?.route_key!=='owner')).sort((a,b)=>Date.parse(a.message_timestamp)-Date.parse(b.message_timestamp));return {client_id:c.id,first_contact_at:contacts[0]?.message_timestamp||null,first_contact_source:contacts[0]?.source||null};}),error:null};
 }
 if(name==='crm_saved_answer_decide'){
  if(profile.role!=='owner')return {data:null,error:{message:'owner_only'}};
  const row=(db.agent_saved_answers||[]).find(r=>r.id===args.p_id);if(!row)return {data:null,error:{message:'not_found'}};
  const st={save:'active',resume:'active',pause:'paused',dismiss:'dismissed'}[args.p_action];if(!st)return {data:null,error:{message:'bad_action'}};
  if(args.p_action==='save'&&!String(args.p_answer||row.answer).trim())return {data:null,error:{message:'empty_answer'}};
  if(args.p_action==='save'){if(args.p_scope==='general')row.property_id=null;if(String(args.p_question||'').trim())row.question=args.p_question.trim();if(String(args.p_answer||'').trim())row.answer=args.p_answer.trim();row.decided_at=new Date().toISOString();}
  row.status=st;return {data:{ok:true,status:st},error:null};
 }
 if(name==='normalize_property_marketing_link')return {data:marketingLinkKey(args.p_url),error:null};
 // SQL148: who wrote last (the real one reads whatsapp_messages; staff only see their branch chats)
 if(name==='crm_last_message_by_clients'){
  const seen=(db.whatsapp_conversations||[]).filter(w=>profile.role==='owner'||w.assigned_to===profile.id).map(w=>w.client_id);
  const who={[uuid(101)]:['العميل',-2],[uuid(103)]:['العقل',-30]};
  return {data:(args.p_clients||[]).filter(id=>seen.includes(id)&&who[id]).map(id=>({client_id:id,who:who[id][0],at:new Date(Date.now()+who[id][1]*60000).toISOString()})),error:null};
 }
 if(['crm_branch_target_snapshot','crm_branch_performance','crm_branch_monthly_targets','crm_save_branch_monthly_targets'].includes(name)){
  if(profile.is_active===false||!['owner','manager','agent'].includes(profile.role))return {data:null,error:{message:'TEST branch access denied',code:'42501'}};
  const month=args.p_month||today.slice(0,7)+'-01';
  if(name==='crm_save_branch_monthly_targets'){
   if(profile.role!=='owner')return {data:null,error:{message:'TEST branch target save owner-only',code:'42501'}};
   const branch=args.p_branch,targets=args.p_targets;
   if(!['muscat','barka'].includes(branch)||!/^\d{4}-\d{2}-01$/.test(month)||!targets||Object.keys(targets).filter(k=>k!=='inventory_target').sort().join('|')!==fixtureSavedGoalKeys.slice().sort().join('|')||Object.entries(targets).some(([key,value])=>!Number.isFinite(value)||value<0||(key!=='booking_commission_target'&&(!Number.isInteger(value)||value>1000))||(key==='booking_commission_target'&&Math.abs(value*1000-Math.round(value*1000))>0.000001)))return {data:null,error:{message:'TEST invalid branch targets',code:'22023'}};
   db.branch_monthly_targets=db.branch_monthly_targets||[];
   let row=db.branch_monthly_targets.find(r=>r.branch_key===branch&&r.month_start===month);
   const unchanged=row&&fixtureSavedGoalKeys.every(key=>row[key]===targets[key]);
   if(!unchanged&&(row?.updated_at||null)!==(args.p_expected_updated_at||null))return {data:null,error:{message:'TEST branch targets changed; reload before editing',code:'40001'}};
   if(!row){row={company_id:company,branch_key:branch,month_start:month};db.branch_monthly_targets.push(row);}
   if(!unchanged)Object.assign(row,targets,{updated_at:new Date().toISOString()});
   return {data:{scope:'branch',...fixtureBranchGoal(branch,month),replayed:!!unchanged},error:null};
  }
  if(name==='crm_branch_monthly_targets')return {data:{scope:'branch',month_start:month,branches:fixtureBranchKeys().map(branch=>fixtureBranchGoal(branch,month)),company_inventory_goal:25},error:null};
  if(name==='crm_branch_target_snapshot'){
   const week=new Date(today+'T12:00:00Z');week.setUTCDate(week.getUTCDate()-week.getUTCDay());const weekStart=week.toISOString().slice(0,10);
   const branches=fixtureBranchKeys().map(branch=>{
    const eligible=db.properties.filter(p=>p.branch_key===branch&&!p.archived&&!privateProperty(p.id));
    const inventoryIds=eligible.filter(p=>p.status==='available').map(p=>p.id).sort(),newIds=eligible.filter(p=>{const day=new Date(p.created_at).toLocaleDateString('en-CA',{timeZone:'Asia/Muscat'});return Number(p.price)>0&&day>=weekStart&&day<=today;}).map(p=>p.id).sort();
    const followups=new Set((db.activities||[]).filter(a=>a.actor_type==='human'&&a.outcome&&a.type!=='note'&&(requests.find(r=>r.id===a.request_id)?.route_key||clients.find(c=>c.id===a.client_id)?.lead_route)===branch).map(a=>a.client_id)).size;
    return {...fixtureBranchGoal(branch,month),inventory:inventoryIds.length,inventory_property_ids:inventoryIds,new_properties:newIds.length,new_property_ids:newIds,followups,viewings:0,bookings:0,live_bookings:0,cancelled_bookings:0,expected_commission:profile.role==='owner'?0:null,collected_commission:profile.role==='owner'?0:null,sales_goal_met:false};
   });
   return {data:{scope:'branch',today,week_start:weekStart,week_end:new Date(week.getTime()+6*86400000).toISOString().slice(0,10),month_start:month,month_end:new Date(Date.UTC(Number(today.slice(0,4)),Number(today.slice(5,7)),0)).toISOString().slice(0,10),branches,employees:branches,
    company_inventory:(()=>{const ids=db.properties.filter(p=>p.status==='available'&&!p.archived&&!privateProperty(p.id)).map(p=>p.id).sort();return {count:ids.length,goal:25,property_ids:ids};})()},error:null};
  }
  const branches=fixtureBranchKeys().map(branch=>({...fixtureBranchGoal(branch,month),employee_id:branch,active_inventory:properties.filter(p=>p.branch_key===branch&&!p.archived&&p.status==='available').length,new_properties:0,inquiries:branch==='muscat'?6:3,inquiry_property_pairs:branch==='muscat'?6:3,inquiry_pair_to_visit:0,inquiry_clients:branch==='muscat'?4:2,replied_inquiry_clients:branch==='muscat'?3:1,successful_staff_messages:branch==='muscat'?7:5,visits_booked:0,visits_done:0,sales:0,activities:0,outbound_messages:0,company_commission:20}));
  return {data:{scope:'branch',from:args.p_from,to:args.p_to,branches,employees:branches},error:null};
 }
 if(name==='crm_employee_target_snapshot'){
  if(profile.role==='viewer')return {data:null,error:{message:'TEST target access denied'}};
  const month=today.slice(0,7)+'-01',week=new Date(today+'T12:00:00Z');week.setUTCDate(week.getUTCDate()-week.getUTCDay());const weekStart=week.toISOString().slice(0,10);
  return {data:{today,week_start:week.toISOString().slice(0,10),week_end:new Date(week.getTime()+6*86400000).toISOString().slice(0,10),month_start:month,month_end:new Date(Date.UTC(Number(today.slice(0,4)),Number(today.slice(5,7)),0)).toISOString().slice(0,10),employees:profiles.filter(p=>p.role==='agent'&&(profile.role!=='agent'||p.id===profile.id)).map(p=>{
   const row=(db.employee_monthly_targets||[]).find(t=>t.employee_id===p.id&&t.month_start===month),branch=p.id===muscat?'muscat':'barka';
   const eligible=db.properties.filter(x=>x.branch_key===branch&&!x.archived&&!privateProperty(x.id));
   const inventoryIds=eligible.filter(x=>x.status==='available').map(x=>x.id).sort(),newIds=eligible.filter(x=>{const date=new Date(x.created_at).toLocaleDateString('en-CA',{timeZone:'Asia/Muscat'});return Number(x.price)>0&&date>=weekStart&&date<=today;}).map(x=>x.id).sort();
   return {id:p.id,name:p.full_name,branch,inventory:inventoryIds.length,inventory_property_ids:inventoryIds,new_properties:newIds.length,new_property_ids:newIds,followups:new Set((db.activities||[]).filter(a=>a.user_id===p.id&&a.actor_type==='human'&&a.outcome&&a.type!=='note').map(a=>a.client_id)).size,viewings:0,bookings:0,live_bookings:0,cancelled_bookings:0,expected_commission:0,collected_commission:0,sales_goal_met:false,goals:row?{inventory:row.inventory_target,new_properties:row.weekly_new_properties_target,followups:row.daily_followups_target,viewings:row.weekly_viewings_target,bookings:row.reservations_target,expected_commission:row.booking_commission_target}:{inventory:null,new_properties:2,followups:10,viewings:5,bookings:3,expected_commission:5400}};
  })},error:null};
 }
 if(name==='crm_log_human_activity'){
  const p=args.p_payload,id=args.p_idempotency_key;
  if(!['owner','manager','agent'].includes(profile.role)||!clients.some(c=>c.id===p.client_id&&allowed(c,'clients')))return {data:null,error:{message:'TEST activity scope denied'}};
  db.activities=db.activities||[];
  if(!db.activities.some(a=>a.id===id))db.activities.push({id,company_id:company,user_id:profile.id,...p,activity_type:p.type,activity_text:p.description,actor_type:'human',created_at:now,occurred_at:now});
  return {data:{ok:true,activity_id:id},error:null};
 }
 if(name==='crm_get_deal_workflow'){
  const deal=db.deals.find(d=>d.id===args.p_deal_id&&allowed(d,'deals'));
  return deal?{data:{deal:decorate(deal)},error:null}:{data:null,error:{message:'TEST fixture scope denial'}};
 }
 if(name==='crm_dashboard_work'){
  const scope=args.p_scope||'branches';if(scope==='investment'&&profile.role!=='owner')return {data:null,error:{message:'TEST owner only',code:'42501'}};
  const privateRow=row=>row?.lead_route==='investment'||row?.route_key==='investment'||row?.branch_key==='investment'||clients.find(c=>c.id===row?.client_id)?.lead_route==='investment'||requests.find(r=>r.id===row?.request_id)?.route_key==='investment';
  const scoped=(table)=>db[table].filter(row=>allowed(row,table)&&branchMember(row,table)&&!!privateRow(row)===(scope==='investment'));
  const active=scoped('client_requests').filter(r=>r.status==='active'),cs=scoped('clients').filter(c=>!c.archived),due=active.filter(r=>r.next_followup&&r.next_followup.slice(0,10)<=today),hot=active.filter(r=>r.lead_temperature==='hot'),vs=scoped('viewings').filter(v=>!v.archived),ds=scoped('deals').filter(d=>!d.archived&&!['closed','commission_collected','lost'].includes(d.stage)),ts=scoped('tasks').filter(t=>!t.done),urgent=ts.filter(t=>t.priority==='high'||t.due_date&&t.due_date.slice(0,10)<=today),contact=cs.filter(c=>!c.human_contact_at).map(c=>({client_id:c.id})),unique=rows=>[...new Set(rows.map(r=>r.client_id))];
  const selectedVisits=vs.filter(v=>v.viewing_date===today&&v.status!=='cancelled'||v.viewing_date>today&&['scheduled','confirmed','postponed'].includes(v.status)),limit=Math.max(1,Math.min(200,args.p_limit||20)),offset=Math.max(0,args.p_offset||0),page=rows=>rows.slice(offset,offset+limit).map(decorate);
  return {data:{scope,as_of:today,generated_at:now,counts:{uncontacted:contact.length,followups_due:unique(due).length,hot_requests:unique(hot).length,viewings_today:vs.filter(v=>v.viewing_date===today&&v.status!=='cancelled').length,open_deals:ds.length,urgent_tasks:urgent.length,open_tasks:ts.length},requests:page(active),followups:page(due),hotRequests:page(hot),clients:cs,visits:page(selectedVisits),deals:page(ds),tasks:page(urgent),contactQueue:page(contact),totals:{requests:active.length,followups:due.length,hotRequests:hot.length,visits:selectedVisits.length,deals:ds.length,tasks:urgent.length,contactQueue:contact.length},clientFilters:{uncontacted:unique(contact),due:unique(due),hotfocus:unique(hot)}},error:null};
 }
 if(name==='crm_client_contact_queue')return {data:clients.filter(c=>allowed(c,'clients')&&branchMember(c,'clients')&&!c.human_contact_at).map(c=>({client_id:c.id})),error:null};
 if(name==='crm_property_action_queue')return {data:[],error:null};
 // Distinct canned metric counts exercise frontend field mapping and role scope.
 // Their SQL calculation (unique clients, successful human messages) is tested separately.
 if(name==='crm_employee_performance')return {data:{from:args.p_from,to:args.p_to,employees:profiles.filter(p=>p.role==='agent'&&(profile.role!=='agent'||p.id===profile.id)).map(p=>({employee_id:p.id,name:p.full_name,active_inventory:properties.filter(x=>x.sourced_by===p.id&&!x.archived&&!['sold','not_available'].includes(x.status)).length,new_properties:0,inquiries:p.id===muscat?6:3,inquiry_property_pairs:p.id===muscat?6:3,inquiry_pair_to_visit:0,inquiry_clients:p.id===muscat?4:2,replied_inquiry_clients:p.id===muscat?3:1,successful_staff_messages:p.id===muscat?7:5,visits_booked:0,visits_done:0,sales:0,activities:0,outbound_messages:0,company_commission:20,targets:{inventory_target:10}}))},error:null};
 if(name==='crm_commission_report'){
  if(profile.role!=='owner')return {data:null,error:{message:'TEST company receipts are owner-only',code:'42501'}};
  // Frontend-only ledger model: receipts carry their own date. Real accounting,
  // role and concurrency behavior are verified by the independent SQL suites.
  const day=value=>value?new Date(value).toLocaleDateString('en-CA',{timeZone:'Asia/Muscat'}):null;
  const inPeriod=value=>value&&(!args.p_from||value>=args.p_from)&&(!args.p_to||value<args.p_to),milli=value=>Math.round(Number(value||0)*1000);
  const deals=db.deals.filter(d=>allowed(d,'deals')&&(d.reservation_confirmed_at||['closed','commission_collected'].includes(d.stage)));
  const ids=new Set(deals.map(d=>d.id)),receipts=(db.deal_commission_receipts||[]).filter(r=>ids.has(r.deal_id)&&!r.voided_at);
  const expected=deals.filter(d=>inPeriod(day(d.reservation_confirmed_at))).reduce((sum,d)=>sum+milli(d.expected_company_commission_at_reservation),0);
  const collected=receipts.filter(r=>inPeriod(r.received_on)).reduce((sum,r)=>sum+milli(r.amount),0);
  const outstanding=deals.filter(d=>d.stage!=='lost'&&!d.reservation_cancelled_at).reduce((sum,d)=>sum+Math.max(0,milli(d.expected_company_commission_at_reservation??d.company_commission)-receipts.filter(r=>r.deal_id===d.id).reduce((paid,r)=>paid+milli(r.amount),0)),0);
  const undated=deals.filter(d=>d.commission_status==='received'&&!d.commission_received_at&&!receipts.some(r=>r.deal_id===d.id)).length;
  return {data:{expected_commission:expected/1000,collected_commission:collected/1000,outstanding_commission:outstanding/1000,undated_received_deals:undated},error:null};
 }
 if(name==='crm_property_acquisition_funnel')return {data:[],error:null};
 if(name==='crm_client_360'){
  const client=db.clients.find(c=>c.id===args.p_client_id&&allowed(c,'clients'));
  if(!client)return {data:null,error:{message:'TEST client is outside the permitted scope',code:'42501'}};
  const rows=db.client_requests.filter(r=>r.client_id===client.id&&allowed(r,'client_requests'));
  // Canned presentation data follows the RPC envelope; SQL suites establish its calculations.
  return {data:{client,customer_kind:rows.length>1?'returning':'new',metrics:{requests_total:rows.length,active_requests:rows.filter(r=>r.status==='active').length,properties_inquired:0,properties_shown:0,properties_visited:0,rejected_properties:0,appointments_attended:0,appointments_no_show:0,negotiations:0,deposits:0,closed_deals:0,whatsapp_inbound:0,whatsapp_outbound:0,open_tasks:0,overdue_followups:0},requests:rows,property_journey:[],appointments:[],activities:[],open_tasks:[],deals:[],recent_whatsapp:[]},error:null};
 }
 if(name==='crm_data_quality_summary')return {data:[],error:null};
 const extra=fixtureExtraRpc(name,args);if(extra)return extra;
 return {data:[],error:null};
},
auth:{
 getSession:async()=>({data:{session:signedOut?null:{user:{id:profile.id},access_token:'TEST_NOT_A_REAL_JWT'}}}),
 getUser:async()=>({data:{user:signedOut?null:{id:profile.id}}}),
 onAuthStateChange(fn){listeners.push(fn);return {data:{subscription:{unsubscribe(){}}}};},
 signOut:async()=>{signedOut=true;sessionStorage.setItem(signedOutKey,'true');listeners.forEach(fn=>fn('SIGNED_OUT',null));return {error:null};},
 signInWithPassword:async()=>({error:{message:'المعاينة لا تستقبل كلمات مرور؛ استخدم بدء جلسة المعاينة'}}),
 updateUser:async()=>({error:{message:'تغيير كلمة المرور معطل في المعاينة'}})
},
functions:{invoke:async(name,params)=>{
 state.calls.push({function:name,action:params?.body?.action,blocked:true});
 const action=params?.body?.action;
 // 19 Nov 2026: «كمّل يا عقل» on a chat whose client wrote 3 days ago: the server returns too_old and runs no agent
 if(name==='whatsapp-inbox'&&action==='clear_handoff'&&params.body.resume===true)
  return {data:{ok:true,resume:'too_old',last_inbound_at:new Date(Date.now()-3*864e5).toISOString()},error:null};
 if(name==='whatsapp-inbox'&&action==='list'){
  // 19 Nov 2026: 110 synthetic chats so the target «ههه» (99887766) sits beyond the first page of 100,
  // plus one owner-only chat staff must never get. Search mirrors the server: name, or last 8 phone digits.
  const wa=[];for(let i=0;i<110;i++)wa.push({id:'wa-'+i,route_key:'muscat',customer_name:'عميل اختبار '+i,customer_phone:'+9687100'+String(1000+i),customer_wa_id:'9687100'+String(1000+i),last_message_at:new Date(Date.now()-i*36e5).toISOString(),unread_count:0,client:null,last_message:{body:'رسالة '+i,direction:'inbound'}});
  wa.push({id:'wa-weak',route_key:'muscat',customer_name:'ههه',customer_phone:'+96899887766',customer_wa_id:'96899887766',last_message_at:new Date(Date.now()-200*36e5).toISOString(),unread_count:0,client:null,last_message:{body:'السلام عليكم',direction:'inbound'}});
  wa.push({id:'wa-owner',route_key:'owner',customer_name:'خاص بالمالك',customer_phone:'+96899887700',customer_wa_id:'96899887700',last_message_at:new Date(Date.now()-300*36e5).toISOString(),unread_count:0,client:null,last_message:{body:'خاص',direction:'inbound'}});
  let rows=wa.filter(c=>profile.role==='owner'||c.route_key!=='owner');
  const q=String(params.body.q||'').trim(),digits=q.replace(/\D/g,'').replace(/^00/,''),phoneLike=/^[+\d\s().\-]+$/.test(q)&&digits.length>=3,key=digits.length===11&&digits.startsWith('968')?digits.slice(3):digits;
  if(q)rows=rows.filter(c=>phoneLike?(c.customer_wa_id.includes(key)||c.customer_phone.includes(key)):c.customer_name.includes(q));
  const off=Number(params.body.offset||0),lim=Number(params.body.limit||100);
  return {data:{ok:true,conversations:rows.slice(off,off+lim),has_more:rows.length>off+lim,next_offset:rows.length>off+lim?off+lim:null,unread_total:0},error:null};
 }
 if(name==='instagram-api'&&action==='status')return {data:{ok:true,connected:false},error:null};
 return {data:null,error:{message:'TEST outbound, media download, AI and automation disabled'}};
}},
storage:{from:()=>({upload:async()=>({error:{message:'TEST uploads need an isolated Storage backend'}}),remove:async()=>({error:{message:'TEST delete disabled'}}),getPublicUrl:()=>({data:{publicUrl:''}}),createSignedUrl:async()=>({data:null,error:{message:'TEST signed URLs need an isolated Storage backend'}})})},
channel(){const channel={on(){return channel},subscribe(){return channel},unsubscribe(){}};return channel;},removeChannel(){}
};
window.supabase={createClient:()=>client};
window.open=()=>{alert('فتح خدمات خارجية معطل في المعاينة');return null;};
document.addEventListener('click',e=>{const a=e.target.closest('a');if(a&&a.href&&!a.href.startsWith(location.origin)&&!a.href.startsWith('blob:')){e.preventDefault();alert('لا اتصال خارجي في المعاينة');}},true);
document.addEventListener('DOMContentLoaded',()=>{
 const banner=document.createElement('div');banner.id='crmPreviewSafety';banner.style.cssText='position:sticky;top:0;z-index:100000;background:#173e32;color:#fff;padding:10px 18px;font:12px Arial;direction:rtl;display:flex;gap:14px;flex-wrap:wrap;align-items:center';
 const phase=mode==='before'?'قبل':'بعد';
 banner.innerHTML='<strong>معاينة '+phase+' · بيانات اصطناعية · لا اتصال بالإنتاج</strong><span>الأدوار هنا محاكاة للواجهة، وليست جلسات الموظفين</span><a style="color:white" href="/'+(mode==='before'?'after':'before')+'/'+actor+'/">عرض '+(mode==='before'?'بعد':'قبل')+'</a>'+['owner','muscat','barka'].map(a=>'<a style="color:white" href="/'+mode+'/'+a+'/">'+({owner:'المالك',muscat:'مسقط',barka:'بركاء'}[a])+'</a>').join('')+'<button id="previewRestart">بدء جلسة معاينة جديدة</button>';
 document.body.prepend(banner);
 document.getElementById('previewRestart').onclick=()=>{sessionStorage.removeItem(signedOutKey);location.reload();};
 window.addEventListener('pagehide',()=>{state.externalRequests=0;});
});
})();
