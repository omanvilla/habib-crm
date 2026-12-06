/* «مهامي اليوم» (29 Nov 2026, SQL173). Ahmed: «مهام مرام أريدها من تفتح السي ار ام تشوف مهامها إيش اليوم، تضغط عليه يطلع لها …
 * تتواصل مع من … إيش موضوعه بالضبط، إيش اللي تقول له … كأنه حال شخص عمره 10 سنوات … واريد اشوف ايش اللي خلصته».
 *  - Staff (agent): her own list for the day. Each card opens: who (name, number, call / WhatsApp buttons), the topic, what happened
 *    last, the goal, the words to say (copy), «if he says … you say …», a ready WhatsApp text, and result buttons + «خلصت».
 *  - Owner / manager: the same cards for everyone, a progress line per person, the result each one chose with the time, and the
 *    owner's private note (never sent to staff by crm_day_tasks).
 *  - Home: a big tile on top of the home page. Staff land on this page once a day when they open the CRM.
 *  - The phone bar's «المهام» button opens this page (the old tasks page stays in the side menu).
 * One read: crm_day_tasks(p_date). Writes: crm_day_task_done / crm_day_task_undo. No money of any kind reaches this page. */
(function(){
  'use strict';
  const byId=id=>document.getElementById(id);
  const esc=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const toast=(m,t)=>{if(typeof showToast==='function')showToast(m,t);};
  const role=()=>typeof currentProfile!=='undefined'&&currentProfile?currentProfile.role:'';
  const allowed=()=>['owner','manager','agent'].includes(role());
  const isBoss=()=>['owner','manager'].includes(role());
  const muscatToday=()=>new Date(Date.now()+4*3600000).toISOString().slice(0,10);
  let day=null,data=null,brain=null,loading=false,openId=null,tab=null;try{tab=localStorage.getItem('crmDayTasksTab');}catch(_){}const picked=new Map(),notes=new Map(),meets=new Map();
  const ERR={not_your_task:'هذي المهمة مب لك',result_required:'لازم تختار وش صار أول',day_task_not_found:'المهمة ما عادت موجودة',not_authorized:'ما عندك صلاحية',meet_details_required:'اختاري وين الموعد (المكتب ولا عند العقار) ومتى (اليوم والساعة)'};
  const errText=e=>{const raw=String(e&&(e.message||e.error)||e||'');for(const k of Object.keys(ERR))if(raw.includes(k))return ERR[k];return 'ما انحفظ: '+raw;};

  const digits=p=>{let d=String(p||'').replace(/\D/g,'');if(d.length===8)d='968'+d;return d;};
  const telLink=p=>{const d=digits(p);return d?'tel:+'+d:'';};
  // work numbers are on WhatsApp Business (same rule as the follow-ups list)
  function waLink(phone,text){
    const d=digits(phone),t=encodeURIComponent(text||''),ua=(typeof navigator!=='undefined'&&navigator.userAgent)||'';if(!d)return '';
    const plain='https://wa.me/'+d+(text?'?text='+t:'');
    if(/Android/i.test(ua))return 'intent://send?phone='+d+'&text='+t+'#Intent;scheme=whatsapp;package=com.whatsapp.w4b;S.browser_fallback_url='+encodeURIComponent(plain)+';end';
    if(/iPhone|iPad|iPod/i.test(ua))return 'whatsapp-smb://send?phone='+d+'&text='+t;
    return plain;
  }
  const showPhone=p=>{const d=digits(p);return d.startsWith('968')&&d.length===11?d.slice(3,7)+' '+d.slice(7):String(p||'');};
  const fmtDay=d=>{try{return new Date(d+'T12:00:00Z').toLocaleDateString('ar-OM-u-nu-latn',{weekday:'long',day:'numeric',month:'long'});}catch(_){return d;}};
  const fmtTime=v=>{if(!v)return '';try{return new Date(v).toLocaleTimeString('ar-OM-u-nu-latn',{timeZone:'Asia/Muscat',hour:'numeric',minute:'2-digit'});}catch(_){return '';}};
  const shiftDay=(d,n)=>{const x=new Date(d+'T12:00:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10);};

  function ensurePage(){
    if(!allowed())return;
    const content=document.querySelector('.content');
    if(content&&!byId('page-mytasks')){
      const page=document.createElement('div');page.className='page';page.id='page-mytasks';
      page.innerHTML='<div class="page-header"><div><div class="page-title" id="dtTitle">مهامي اليوم</div><div class="page-sub" id="dtSub"></div></div>'
        +'<div class="dt-days"><button type="button" class="btn-secondary" data-dt="prev" aria-label="اليوم اللي قبل">→ أمس</button>'
        +'<button type="button" class="btn-secondary" data-dt="today">اليوم</button>'
        +'<button type="button" class="btn-secondary" data-dt="next" aria-label="اليوم اللي بعد">بكره ←</button></div></div><div id="dtBody"></div>';
      content.append(page);
    }
    const nav=document.querySelector('#sidebar .nav-area');
    if(nav&&!byId('navMyTasks')){
      const link=document.createElement('div');link.className='nav-link';link.id='navMyTasks';link.setAttribute('onclick',"navigate('mytasks',this)");
      link.innerHTML='<div class="nav-icon">📋</div><span class="nav-text">مهامي اليوم</span>';
      nav.prepend(link);
    }
    phoneButton();syncLabel();
  }
  function syncLabel(){
    const l=byId('navMyTasks');if(!l)return;l.style.display=allowed()?'':'none';
    const t=l.querySelector('.nav-text');if(t)t.textContent=isBoss()?'مهام اليوم':'مهامي اليوم';
  }
  // the phone bar's «المهام» opens this page
  function phoneButton(){
    const nav=byId('mobileBottomNav');if(!nav||!allowed())return;
    const old=nav.querySelector('.mobile-nav-btn[data-page="daily"]');if(!old)return;
    const b=old.cloneNode(true);b.dataset.page='mytasks';b.removeAttribute('onclick');
    const label=b.querySelectorAll('span')[1];if(label)label.textContent=isBoss()?'المهام':'مهامي';
    b.addEventListener('click',()=>{if(typeof navigate==='function')navigate('mytasks',null);});
    old.replaceWith(b);
  }

  const RES_HOT=(it,k)=>(it.results||[]).some(r=>r.key===k&&r.hot);
  // SQL176: a hot result is a meeting: where (office / at the property) and when are required, and Ahmed gets ONE WhatsApp 3 minutes later
  const PLACES={office:'🏢 في المكتب',property:'🏠 عند العقار'};
  const meetText=it=>it.meet_place?'📍 '+(it.meet_place==='office'?'في المكتب':'عند العقار')+(it.meet_when?' · 🕓 '+it.meet_when:''):'';
  const needMeet=(it,k)=>RES_HOT(it,k)&&!(role()==='owner'&&mine(it));
  // «اليوم»/«بكره» are stored with their date, so the alert stays right when read the next day
  const dayDate=off=>{const b=(data&&data.today)||muscatToday();const d=new Date(b+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+off);return d.getUTCDate()+'/'+(d.getUTCMonth()+1);};
  const meetWhen=id=>{const m=meets.get(id)||{},tm=(m.time||'').trim();return m.day==='other'?tm:((m.day==='بكره'?'بكره '+dayDate(1):'اليوم '+dayDate(0))+' '+tm).trim();};
  const meetReady=id=>{const m=meets.get(id)||{};return !!(m.place&&m.day&&(m.time||'').trim().length>=1);};
  // 29 Nov (Ahmed: «لازم تفرق بيني وبينها»): the owner's own tasks speak to him (اتصل، قول)، Maram's to her (اتصلي، قولي)
  const mine=it=>!!data&&it.assignee===data.me;
  const G=(it,m,f)=>mine(it)&&isBoss()?m:f;
  const mins=(a,b)=>Math.max(1,Math.round((new Date(b)-new Date(a))/60000));
  const dur=m=>m<60?(m+(m>=3&&m<=10?' دقايق':' دقيقة')):(Math.floor(m/60)+' ساعة'+(m%60?' و'+(m%60)+' دقيقة':''));
  // SQL175: when she opened it, when she closed it, about how long it took
  function timeLine(it){
    const st=it.started_at,dn=it.status==='done'?it.done_at:null,today=!!data&&data.date===data.today;
    // closed by someone else (the owner): say who, and no duration (it is not her work time)
    const other=dn&&it.done_by_name&&it.assignee_name&&it.done_by_name!==it.assignee_name;
    if(other)return (st?'▶️ بدأت '+fmtTime(st)+' · ':'')+'✅ سكّرها '+it.done_by_name+' '+fmtTime(dn);
    if(st&&dn)return '▶️ بدأت '+fmtTime(st)+' · ✅ سكّرت '+fmtTime(dn)+' · ⏱️ '+dur(mins(st,dn))+' تقريباً';
    if(st)return '▶️ بدأت '+fmtTime(st)+' · '+(today?'لين الحين ما سكّرتها ('+dur(mins(st,new Date()))+')':'ما سكّرتها');
    if(dn)return '✅ سكّرت '+fmtTime(dn)+' (ما انعرف متى بدأت)';
    return '';
  }
  /* SQL185 (Ahmed 30 Nov 2026, rulebook 6.3ب/ج): every task has an estimated time, counted a bit generously (a call + writing
     what happened = 5 minutes), and the list runs in order from 8:00, the most important first. The clock time next to each one is
     where she should be if she goes in order: a guide, not an appointment. */
  const DAY_START=8*60;
  const estOf=it=>Number(it.est_minutes||0)||0;
  function planOf(list){
    const m=new Map();let t=DAY_START;
    // a task with its own time (an afternoon visit, a meeting) keeps that time and does not push the morning clock
    list.slice().sort((a,b)=>(a.sort||0)-(b.sort||0)).forEach(it=>{const e=estOf(it);if(!e||it.time_hint)return;m.set(it.id,{at:t,est:e});t+=e;});
    return m;
  }
  const clock=mn=>{const h=Math.floor(mn/60),mm=mn%60,h12=h>12?h-12:h;return h12+':'+String(mm).padStart(2,'0')+(h<12?' الصبح':h<15?' الظهر':' العصر');};
  let plan=new Map();
  const planLine=it=>{const p=plan.get(it.id);return p?'<span class="dt-when dt-est">⏱️ حوالي '+esc(dur(p.est))+' · 🕗 تقريباً '+esc(clock(p.at))+'</span>':'';};
  function totalLine(list){
    const sum=list.reduce((a,it)=>a+estOf(it),0),left=list.filter(i=>i.status!=='done').reduce((a,it)=>a+estOf(it),0);
    return sum?'<p class="dt-tabnote">⏱️ وقت القائمة كلها تقريباً '+esc(dur(sum))+(left&&left<sum?' · الباقي '+esc(dur(left)):'')+'. الأهم فوق، ابدي من أول وحدة الساعة 8.</p>':'';
  }
  function card(it,n,boss){
    const done=it.status==='done',open=openId===it.id;
    const badge=it.priority==='close'?'<span class="dt-badge dt-close">🔥 أهم شي اليوم</span>':it.priority==='hot'?'<span class="dt-badge dt-hot">⚡ مستعجل</span>':'';
    let h='<article class="dt-card'+(done?' dt-done':'')+(open?' dt-open':'')+'" data-id="'+esc(it.id)+'">'
      +'<button type="button" class="dt-head" data-dt="toggle" data-id="'+esc(it.id)+'" aria-expanded="'+open+'">'
      +'<span class="dt-num">'+(done?'✓':n)+'</span><span class="dt-main"><b>'+esc(it.person_name)+'</b>'+badge
      +'<span class="dt-title">'+esc(it.title)+'</span>'
      +(done?'<span class="dt-res'+(RES_HOT(it,it.result_key)?' dt-res-hot':'')+'">'+esc(it.result_label||'خلصت')+' · '+esc(fmtTime(it.done_at))+(meetText(it)?' · '+esc(meetText(it)):'')+(it.result_note?' · '+esc(it.result_note):'')+'</span>'
            :(it.time_hint?'<span class="dt-when">🕐 '+esc(it.time_hint)+'</span>':'')+planLine(it))
      +(boss&&!mine(it)&&timeLine(it)?'<span class="dt-time">'+esc(timeLine(it))+'</span>':'')
      +'</span><span class="dt-arrow">'+(open?'▲':'▼')+'</span></button>';
    if(open)h+=detail(it,boss);
    return h+'</article>';
  }
  const block=(icon,label,text,cls)=>text?'<div class="dt-sec '+(cls||'')+'"><div class="dt-lab">'+icon+' '+esc(label)+'</div><div class="dt-txt" dir="auto">'+esc(text)+'</div></div>':'';
  function detail(it,boss){
    const tel=telLink(it.phone),wa=waLink(it.phone,it.wa_text||'');
    let h='<div class="dt-body">';
    h+='<div class="dt-who"><div><div class="dt-lab">👤 مين</div><b>'+esc(it.person_name)+'</b>'+(it.phone?' · <span dir="ltr">'+esc(showPhone(it.phone))+'</span>':'')
      +(it.property_label?'<div class="dt-prop">🏠 '+esc(it.property_label)+'</div>':'')+'</div>'
      +'<div class="dt-acts">'+(tel?'<a class="btn-primary dt-btn" data-start="'+esc(it.id)+'" href="'+esc(tel)+'">📞 '+G(it,'اتصل','اتصلي')+'</a>':'')
      +(wa?'<a class="btn-secondary dt-btn" data-start="'+esc(it.id)+'" href="'+esc(wa)+'" target="_blank" rel="noopener">💬 واتساب</a>':'')+'</div></div>';
    if(role()==='owner'&&it.owner_note)h+=block('🔒','لك بس (الموظفة ما تشوفه)',it.owner_note,'dt-owner');
    h+=block('📌','موضوعه بالضبط',it.topic);
    h+=block('🕐','آخر شي صار معه',it.last_happened);
    h+=block('🎯',(!isBoss()||mine(it))?'هدفك من التواصل':'هدفها من التواصل',it.goal,'dt-goal');
    if(it.say_text)h+='<div class="dt-sec dt-say"><div class="dt-lab">🗣️ '+G(it,'كلام مقترح تبدأ فيه','قولي له بالحرف')+'</div><div class="dt-txt" dir="auto">'+esc(it.say_text)+'</div>'
      +'<button type="button" class="dt-copy" data-dt="copy" data-k="say" data-id="'+esc(it.id)+'">📋 نسخ</button></div>';
    const ift=Array.isArray(it.if_then)?it.if_then:[];
    if(ift.length)h+='<div class="dt-sec"><div class="dt-lab">❓ لو قال كذا… '+G(it,'سوّ كذا','قولي كذا')+'</div>'+ift.map(x=>'<div class="dt-if"><b>'+esc(x.if)+'</b><span>'+esc(x.then)+'</span></div>').join('')+'</div>';
    if(it.wa_text)h+='<div class="dt-sec dt-wa"><div class="dt-lab">💬 '+(it.kind==='whatsapp'?G(it,'أرسل له','أرسلي له')+' هالرسالة من تلفون بركاء':'لو ما رد على الاتصال: '+G(it,'أرسل له','أرسلي له')+' هالرسالة')+'</div><div class="dt-txt" dir="auto">'+esc(it.wa_text)+'</div>'
      +'<div class="dt-acts">'+(wa?'<a class="btn-secondary dt-btn" data-start="'+esc(it.id)+'" href="'+esc(wa)+'" target="_blank" rel="noopener">💬 '+G(it,'افتح','افتحي')+' الواتساب بالرسالة</a>':'')
      +'<button type="button" class="dt-copy" data-dt="copy" data-k="wa" data-id="'+esc(it.id)+'">📋 نسخ</button></div></div>';
    const canClose=boss||it.assignee===(data&&data.me);
    if(it.status==='done'){
      h+='<div class="dt-sec dt-fin"><div class="dt-lab">✅ خلصت</div><div class="dt-txt">'+esc(it.result_label||'')+(meetText(it)?'<br>'+esc(meetText(it)):'')+(it.result_note?'<br>📝 '+esc(it.result_note):'')
        +'<br><small>'+esc(fmtTime(it.done_at))+(it.done_by_name?' · '+esc(it.done_by_name):'')+'</small></div>'
        +(canClose?'<button type="button" class="dt-link" data-dt="undo" data-id="'+esc(it.id)+'">'+G(it,'ضغطت بالغلط؟ رجّعها «باقي»','ضغطت بالغلط؟ رجّعيها «باقي»')+'</button>':'')+'</div>';
    }else if(canClose){
      const sel=picked.get(it.id)||'',rs=resultsOf(it),mt=sel&&needMeet(it,sel),ready=sel&&(!mt||meetReady(it.id));
      h+='<div class="dt-sec dt-close-box"><div class="dt-steps">'+G(it,'عشان تسكّر المهمة: ① اختار وش صار ② اكتب ملاحظة قصيرة ③ اضغط «✅ خلصت»','عشان تسكّرين المهمة: ① اختاري وش صار ② اكتبي ملاحظة قصيرة (وش قال) ③ اضغطي «✅ خلصت»')+'</div>'
        +'<div class="dt-lab">✅ وش صار؟ '+G(it,'اختار','اختاري')+' وحدة</div><div class="dt-results">'
        +rs.map(r=>'<button type="button" class="dt-r'+(sel===r.key?' on':'')+'" data-dt="pick" data-id="'+esc(it.id)+'" data-k="'+esc(r.key)+'">'+esc(r.label)+'</button>').join('')+'</div>'
        +(sel&&needMeet(it,sel)?meetBox(it):'')
        +'<label class="dt-lab" for="dtN-'+esc(it.id)+'">📝 ملاحظة (وش قال بالضبط)</label>'
        +'<textarea id="dtN-'+esc(it.id)+'" class="fta dt-note" rows="2" dir="auto" data-id="'+esc(it.id)+'">'+esc(notes.get(it.id)||'')+'</textarea>'
        +'<button type="button" class="btn-primary dt-done-btn" data-dt="done" data-id="'+esc(it.id)+'"'+(ready?'':' disabled')+'>✅ خلصت</button>'
        +(ready?'':'<small class="dt-why">🔒 '+(!sel?G(it,'الزر يشتغل بعد ما تختار وش صار من فوق','الزر يشتغل بعد ما تختارين وش صار من فوق'):G(it,'الزر يشتغل بعد ما تختار وين ومتى الموعد','الزر يشتغل بعد ما تختارين وين ومتى الموعد'))+'</small>')
        +(sel&&needMeet(it,sel)?'<small class="dt-hint">'+(isBoss()?'🔥 يوصلك واتساب بعد 3 إلى 5 دقايق فيه وين ومتى.':'🔥 أحمد يوصله واتساب بعد 3 إلى 5 دقايق فيه وين ومتى. لو ضغطتي بالغلط رجّعيها «باقي» بسرعة، وما يوصله شي.')+'</small>':'')+'</div>';
    }
    return h+'</div>';
  }
  // SQL234: a task saved without result choices still closes: the server always accepts «done»
  const FALLBACK=[{key:'done',label:'✅ سويتها (اكتبي وش صار)'}];
  function resultsOf(it){const r=Array.isArray(it.results)?it.results.filter(x=>x&&x.key):[];return r.length?r:FALLBACK;}
  function meetBox(it){
    const m=meets.get(it.id)||{},chip=(k,v,label)=>'<button type="button" class="dt-r dt-chip'+(m[k]===v?' on':'')+'" data-dt="meet" data-id="'+esc(it.id)+'" data-f="'+k+'" data-v="'+esc(v)+'">'+esc(label)+'</button>';
    return '<div class="dt-meet"><div class="dt-lab">📍 وين الموعد؟</div><div class="dt-chips">'+chip('place','office',PLACES.office)+chip('place','property',PLACES.property)+'</div>'
      +'<div class="dt-lab">🕓 متى؟</div><div class="dt-chips">'+chip('day','اليوم','اليوم')+chip('day','بكره','بكره')+chip('day','other','يوم ثاني')+'</div>'
      +'<input type="text" class="fta dt-meet-time" dir="auto" maxlength="60" data-id="'+esc(it.id)+'" placeholder="'+(m.day==='other'?'اليوم والساعة، مثلاً الخميس 10 الصبح':'الساعة، مثلاً 4:30 لين 5 العصر')+'" value="'+esc(m.time||'')+'"></div>';
  }
  // «مهام العقل» (SQL177 crm_brain_day): what the WhatsApp agent did today on each of its tasks, and what it could not do
  function brainProgress(b){
    let done=0,total=0,esc2=0;(b.tasks||[]).forEach(t=>{if(t.target==null)return;const tg=Number(t.target)||0;total+=tg;done+=Math.min(Number(t.done)||0,tg);esc2+=Number(t.escalated)||0;});
    return {done,total,hot:0,esc:esc2};
  }
  const BSTATE={done:['✅','dt-bs-done','خلص'],asked:['⏳','dt-bs-asked','سأله وينتظر رده'],escalated:['🙋','dt-bs-esc','ما قدر، راح لإنسان'],human:['👤','dt-bs-esc','عند إنسان'],waiting:['⌛','dt-bs-wait','باقي ما سواه']};
  function brainView(b){
    const g=b.goal||{},ts=b.tasks||[];
    let h='<div class="dt-goal"><b>🎯 '+esc(g.title||'')+'</b><span>باقي '+esc(g.days_left)+' يوم · زيارات هالأسبوع '+esc(g.visits_week)+' من '+esc(g.visits_week_goal)+'</span></div>';
    h+='<p class="dt-tabnote">العقل يحاول أول بنفسه في الواتساب. اللي عليه 🙋 يعني ما قدر وراح لمرام (اتصال) أو لك (قرار أو فلوس). الأرقام من اللي صار فعلاً في هاليوم.</p>';
    h+=ts.map(t=>{
      const tg=t.target,dn=Number(t.done)||0,pct=tg?Math.min(100,Math.round(dn/tg*100)):(dn?100:0);
      const items=(t.items||[]).slice(0,25);
      return '<div class="dt-card dt-brain'+(tg!=null&&dn>=tg&&!t.escalated?' dt-done':'')+'"><div class="dt-bhead"><span class="dt-bicon">'+esc(t.icon)+'</span><span class="dt-main"><b>'+esc(t.title)+'</b>'
        +'<span class="dt-when">'+esc(t.why)+'</span></span><span class="dt-bnum">'+(tg==null?esc(dn):esc(dn)+' من '+esc(tg))+(t.escalated?'<small>🙋 '+esc(t.escalated)+'</small>':'')+'</span></div>'
        +'<div class="dt-body"><div class="dt-bar"><i style="width:'+pct+'%"></i></div>'
        +(items.length?'<ul class="dt-blist">'+items.map(i=>{const st=BSTATE[i.state]||BSTATE.waiting;
          return '<li class="'+st[1]+'"><span title="'+esc(st[2])+'">'+st[0]+'</span> <b>'+esc(i.name||'')+'</b>'+(i.phone?' <small dir="ltr">'+esc(i.phone)+'</small>':'')+'<div>'+esc(i.note||'')+'</div></li>';}).join('')+'</ul>'
          :(tg===0?'<div class="dt-when">ما في شي من هالنوع اليوم.</div>':''))
        +'</div></div>';
    }).join('');
    return h;
  }
  function bar(p){
    const pct=p.total?Math.round(p.done/p.total*100):0;
    return '<div class="dt-prog"><div class="dt-prog-top"><b>'+esc(p.name)+'</b><span>خلصت '+p.done+' من '+p.total+(p.hot?' · 🔥 '+p.hot+' حارة':'')
      +(p.last_done_at?' · آخر وحدة '+esc(fmtTime(p.last_done_at)):'')+'</span></div><div class="dt-bar"><i style="width:'+pct+'%"></i></div></div>';
  }
  const HELP='<details class="dt-help"><summary>❔ كيف أشتغل على هالصفحة؟</summary><ol>'
    +'<li>ابدي من فوق الساعة 8. الأهم دايماً أول (عليه 🔥). ما في رقم لازم توصلينه: المطلوب تخلصين القائمة بالترتيب.</li>'
    +'<li>جنب كل وحدة وقتها التقريبي (⏱️) والساعة اللي المفروض توصلينها فيها لو مشيتي بالترتيب (🕗). مثال: اتصال + كتابة إيش صار = 5 دقايق.</li><li>اضغطي على الاسم، تطلع لك كل القصة: مين هو، وش يبي، وش صار معه أمس.</li>'
    +'<li>اضغطي «📞 اتصلي» وقولي الكلام اللي في المربع الأخضر، بنفس الكلمات.</li><li>لو قال شي ثاني، شوفي «لو قال كذا… قولي كذا».</li>'
    +'<li>لو ما رد: اختاري «📵 ما رد» وخلاص، مهمتك خلصت. لا تكتبين له واتساب بيدك: العقل يسكت في المحادثة لو كتبتي.</li><li>بعدها اختاري وش صار، واكتبي ملاحظة قصيرة (وش قال بالضبط)، واضغطي «✅ خلصت». المهمة تتسكر لما تسوين خطوتك، مب لما يرد هو.</li>'
    +'<li>لو رد عليك بعدين: لو رد بالواتساب يبين لحاله. لو اتصل: اكتبي وش قال في ملاحظات الزبون.</li>'
    +'<li>لو العميل اتفق على موعد: اختاري الزر اللي عليه 🔥، وبعدها وين (المكتب ولا عند العقار) ومتى (اليوم ولا بكره والساعة). أحمد يوصله واتساب بعد 3 إلى 5 دقايق.</li>'
    +'<li>بالتلفون ما تعطين أي سعر غير السعر المعروض، ولا تاخذين عربون. التفاوض في المكتب بس، وقبل أي عربون أو توقيع اتصلي بأحمد.</li></ol></details>';

  function render(){
    const body=byId('dtBody'),sub=byId('dtSub'),title=byId('dtTitle');if(!body||!data)return;
    const boss=isBoss(),items=data.items||[],people=data.people||[],me=data.me;
    const isToday=data.date===data.today;
    if(title)title.textContent=boss?'مهام اليوم':(isToday?'مهامي اليوم':'مهامي');
    if(sub)sub.textContent=fmtDay(data.date)+(isToday?' (اليوم)':'');
    let h='';
    if(!items.length&&!(boss&&brain)){
      h='<div class="dt-empty">'+(isToday?(boss?'ما في مهام لليوم لين الحين. القائمة تنكتب كل صبح الساعة 7.':'ما في مهام لك اليوم لين الحين 🌷 القائمة تجهز كل صبح.'):'ما في مهام في هاليوم.')+'</div>';
      body.innerHTML=h;return;
    }
    if(boss){
      // 29 Nov (Ahmed): two clear tabs, his own tasks and each staff member's, never mixed on one list
      const others=people.filter(p=>p.id!==me),myP=people.find(p=>p.id===me)||{done:0,total:0};
      const tabs=[{k:'me',label:'🧑‍💼 مهامي أنا',p:myP}].concat(others.map(p=>({k:p.id,label:'👤 مهام '+p.name,p})));
      // 29 Nov (Ahmed: «حتى العقل … حاله مهام … يسويها يوميا ونشوف ونتابع النتيجة»): the agent's tab, after the people
      if(brain)tabs.push({k:'brain',label:'🤖 مهام العقل',p:brainProgress(brain)});
      if(!tabs.some(t=>t.k===tab))tab=myP.total?'me':(tabs[1]||tabs[0]).k;
      h+='<div class="dt-tabs" role="tablist">'+tabs.map(t=>'<button type="button" role="tab" class="dt-tab'+(t.k===tab?' on':'')+'" aria-selected="'+(t.k===tab)+'" data-dt="tab" data-k="'+esc(t.k)+'">'
        +esc(t.label)+'<small>خلصت '+t.p.done+' من '+t.p.total+(t.p.hot?' · 🔥 '+t.p.hot:'')+'</small></button>').join('')+'</div>';
      if(tab==='brain'&&brain){h+=brainView(brain);body.innerHTML=h;return;}
      const who=tab==='me'?me:tab,list=items.filter(i=>i.assignee===who);
      const tp=(tabs.find(t=>t.k===tab)||{}).p||{done:0,total:0};
      h+=tab==='me'?'<p class="dt-tabnote">هذي مهامك أنت بس: المواعيد اللي ثبتها العقل أو مرام مع المشترين الجادين، وقرارات الملاك والمكاتب والعربون. الباقي على العقل أول، وبعده مرام.</p>'
        :bar(tp)+'<p class="dt-tabnote">هذي مهام '+esc(tp.name||'')+'. تحت كل وحدة: متى بدأت (أول ما اتصلت أو فتحت الواتساب أو اختارت نتيجة)، ومتى سكّرت، وكم أخذت تقريباً، ووش النتيجة.</p>';
      plan=planOf(list);if(tab!=='me')h+=totalLine(list);
      const todo=list.filter(i=>i.status!=='done'),fin=list.filter(i=>i.status==='done');
      h+=todo.map((it,i)=>card(it,i+1,true)).join('')||'<div class="dt-empty">'+(list.length?'كلها خلصت ✅':'ما في مهام هنا اليوم.')+'</div>';
      if(fin.length)h+='<h3 class="dt-h">✅ اللي خلص ('+fin.length+')</h3>'+fin.map(it=>card(it,0,true)).join('');
    }else{
      const p=people[0]||{done:0,total:items.length};
      const left=p.total-p.done;
      h+='<div class="dt-hero"><div class="dt-hero-n">'+p.done+' من '+p.total+'</div><div><b>'+(left===0?'خلصتي كل مهام اليوم 🌟 ما قصرتي!':'باقي لك '+left+' '+(left===1?'مهمة':'مهام'))+'</b>'
        +'<small>اضغطي على أي اسم عشان تشوفين كل شي عنه</small></div></div><div class="dt-bar dt-bar-big"><i style="width:'+(p.total?Math.round(p.done/p.total*100):0)+'%"></i></div>';
      h+=HELP;plan=planOf(items);h+=totalLine(items);
      const todo=items.filter(i=>i.status!=='done'),fin=items.filter(i=>i.status==='done');
      h+=todo.map((it,i)=>card(it,i+1,false)).join('');
      if(fin.length)h+='<h3 class="dt-h">✅ اللي خلصتيه ('+fin.length+')</h3>'+fin.map(it=>card(it,0,false)).join('');
    }
    if(boss)h+='<p class="dt-foot">القائمة تنكتب كل صبح من المحادثات الحقيقية، بدون رقم ثابت: على حسب شغل اليوم، اللي أقرب للصفقة أول من الساعة 8، ولكل مهمة وقت تقديري. أي موعد ترتبه الموظفة يوصلك واتساب وحدة بعد 3 إلى 5 دقايق، فيها وين ومتى وآخر شي كتبه العميل. الصافي والعمولة ما يطلعون للموظفة.</p>';
    body.innerHTML=h;
  }

  async function load(quiet){
    if(loading||!allowed())return;loading=true;
    const body=byId('dtBody');if(body&&!quiet&&!data)body.innerHTML='<div class="dt-empty">جاري التحميل…</div>';
    try{
      const dd=day||muscatToday();
      // SQL177: the agent's own daily tasks, for the owner only (a failure here never hides the people's lists)
      const [r,b]=await Promise.all([supa.rpc('crm_day_tasks',{p_date:dd}),role()==='owner'&&(!quiet||tab==='brain'||!brain)?supa.rpc('crm_brain_day',{p_date:dd}).then(x=>x,()=>({error:1})):Promise.resolve({data:null})]);
      if(r.error)throw r.error;
      data=r.data||{items:[],people:[]};if(!b||b.error)brain=null;else if(b.data)brain=b.data;if(!day)day=data.date;render();homeTile();
    }catch(e){if(body&&!quiet)body.innerHTML='<div class="dt-empty dt-err">تعذر تحميل المهام: '+esc(e.message||e)+'</div>';}
    finally{loading=false;}
  }
  async function done(id){
    const k=picked.get(id);if(!k){toast(isBoss()?'اختار وش صار أول':'اختاري وش صار أول','error');return;}
    const it0=(data&&data.items||[]).find(i=>i.id===id),meet=it0&&needMeet(it0,k);
    if(meet&&!meetReady(id)){toast(isBoss()?'اختار وين ومتى الموعد':'اختاري وين ومتى الموعد','error');return;}
    const btn=document.querySelector('.dt-done-btn[data-id="'+id+'"]');if(btn){btn.disabled=true;btn.textContent='جاري الحفظ…';}
    try{
      const r=await supa.rpc('crm_day_task_done',{p_id:id,p_result:k,p_note:notes.get(id)||null,p_place:meet?(meets.get(id)||{}).place:null,p_when:meet?meetWhen(id):null});if(r.error)throw r.error;
      picked.delete(id);notes.delete(id);meets.delete(id);openId=null;
      toast(r.data&&r.data.alert_in_minutes?(isBoss()?'انحفظت 📅 ويوصلك الموعد بعد دقايق':'انحفظت 📅 وأحمد يوصله الموعد بعد 3 إلى 5 دقايق'):'انحفظت ✅','success');await load(true);
    }catch(e){toast(errText(e),'error');if(btn){btn.disabled=false;btn.textContent='✅ خلصت';}}
  }
  // SQL175: the clock starts at her first real action on her own task (call, WhatsApp, copy, picking a result), not when she reads it
  async function start(id){
    if(isBoss())return;const it=(data&&data.items||[]).find(i=>i.id===id);if(!it||!mine(it)||it.status==='done'||it.started_at||data.date!==data.today)return;
    it.started_at=new Date().toISOString();
    try{const r=await supa.rpc('crm_day_task_start',{p_id:id});if(!r.error&&r.data&&r.data.started_at)it.started_at=r.data.started_at;}catch(_){}
  }
  async function undo(id){
    try{const r=await supa.rpc('crm_day_task_undo',{p_id:id});if(r.error)throw r.error;toast('رجعت «باقي»');await load(true);}
    catch(e){toast(errText(e),'error');}
  }
  async function copy(id,k){
    const it=(data&&data.items||[]).find(i=>i.id===id);const text=it&&(k==='wa'?it.wa_text:it.say_text);if(!text)return;
    try{await navigator.clipboard.writeText(text);toast('انتسخ ✅');}catch(_){toast(isBoss()?'ما قدرت أنسخ، انسخه بيدك':'ما قدرت أنسخ، انسخيه بيدك','error');}
  }

  // big tile on top of the home page (owner and staff)
  async function homeTile(){
    if(!allowed())return;
    const page=byId('page-dash');if(!page)return;
    let tile=byId('dtHomeTile');
    if(!tile){tile=document.createElement('button');tile.type='button';tile.id='dtHomeTile';tile.className='dt-tile';
      tile.addEventListener('click',()=>{day=null;if(typeof navigate==='function')navigate('mytasks',byId('navMyTasks'));});}
    const home=byId('crmOwnerHome'),header=page.querySelector('.page-header');
    if(home&&!home.hidden){if(home.firstChild!==tile)home.prepend(tile);}else if(header&&tile.previousElementSibling!==header)header.after(tile);
    let d=data&&data.date===data.today?data:null;
    if(!d){try{const r=await supa.rpc('crm_day_tasks',{p_date:muscatToday()});if(r.error)throw r.error;d=r.data;}catch(_){tile.hidden=true;return;}}
    const boss=isBoss(),people=(d.people||[]);
    const staff=boss?people.filter(p=>p.id!==d.me):people;
    const myP0=boss?people.find(p=>p.id===d.me):null;
    if(!staff.length&&!myP0){tile.hidden=!boss;tile.innerHTML='<span class="dt-tile-i">📋</span><span><b>مهام اليوم</b><small>ما انكتبت قائمة لليوم لين الحين</small></span>';return;}
    tile.hidden=false;
    const myP=boss?people.find(p=>p.id===d.me):null;
    tile.innerHTML='<span class="dt-tile-i">📋</span><span><b>'+(boss?(myP?'مهامك: '+myP.done+' من '+myP.total+' · ':'')+staff.map(p=>'مهام '+esc(p.name)+': '+p.done+' من '+p.total).join(' · '):'مهامك اليوم: خلصتي '+staff[0].done+' من '+staff[0].total)+'</b>'
      +'<small>'+(boss?(staff.reduce((n,p)=>n+p.hot,0)?'🔥 '+staff.reduce((n,p)=>n+p.hot,0)+' نتيجة حارة · ':'')+'اضغط تشوف كل وحدة وش صار فيها':'اضغطي هنا وابدي من فوق 👆')+'</small></span><span class="dt-tile-go">←</span>';
  }

  if(typeof document!=='undefined'&&document.addEventListener){
    document.addEventListener('click',e=>{
      const s0=e.target.closest('a[data-start]');if(s0&&s0.closest('#page-mytasks'))start(s0.dataset.start);
      const b=e.target.closest('[data-dt]');if(!b||!b.closest('#page-mytasks'))return;
      const a=b.dataset.dt,id=b.dataset.id;
      if(a==='tab'){tab=b.dataset.k;openId=null;try{localStorage.setItem('crmDayTasksTab',tab);}catch(_){}render();return;}
      if(a==='toggle'){openId=openId===id?null:id;render();const el=document.querySelector('.dt-card[data-id="'+id+'"]');if(el&&openId)el.scrollIntoView({block:'start',behavior:'smooth'});}
      else if(a==='pick'){start(id);picked.set(id,b.dataset.k);render();}
      else if(a==='meet'){const m=Object.assign({},meets.get(id)||{});m[b.dataset.f]=b.dataset.v;meets.set(id,m);render();}
      else if(a==='done')done(id);
      else if(a==='undo')undo(id);
      else if(a==='copy'){start(id);copy(id,b.dataset.k);}
      else if(a==='prev'||a==='next'){day=shiftDay(day||muscatToday(),a==='prev'?-1:1);openId=null;data=null;load();}
      else if(a==='today'){day=muscatToday();openId=null;data=null;load();}
    });
    document.addEventListener('input',e=>{const t=e.target;if(!t||!t.classList)return;if(t.classList.contains('dt-note'))notes.set(t.dataset.id,t.value);
      if(t.classList.contains('dt-meet-time')){const m=Object.assign({},meets.get(t.dataset.id)||{});m.time=t.value;meets.set(t.dataset.id,m);
        const btn=document.querySelector('.dt-done-btn[data-id="'+t.dataset.id+'"]');if(btn)btn.disabled=!meetReady(t.dataset.id);}});
  }
  const nav=typeof window!=='undefined'?window.navigate:null;
  if(typeof nav==='function')window.navigate=function(id){
    if(id==='mytasks'&&!allowed()){if(typeof showPermissionDenied==='function')showPermissionDenied();return;}
    ensurePage();
    const r=nav.apply(this,arguments);
    if(id==='mytasks'){const t=byId('tbTitle');if(t)t.innerHTML='<em>'+(isBoss()?'مهام اليوم':'مهامي اليوم')+'</em>';if(typeof syncMobileNav==='function')syncMobileNav('mytasks');load();}
    return r;
  };
  // staff land on «مهامي اليوم» the first time they open the CRM each day (Ahmed: «من تفتح السي ار ام تشوف مهامها»)
  function landOnce(){
    if(role()!=='agent')return;
    const k='crmDayTasksLanded:'+(typeof currentUser!=='undefined'&&currentUser?currentUser.id:'')+':'+muscatToday();
    try{if(localStorage.getItem(k))return;localStorage.setItem(k,'1');}catch(_){return;}
    if(location.hash&&location.hash.length>1)return;
    const active=document.querySelector('.page.active');if(active&&active.id!=='page-dash')return;
    if(typeof navigate==='function')navigate('mytasks',byId('navMyTasks'));
  }
  const loadDash=typeof window!=='undefined'?window.loadDashboard:null;
  if(typeof loadDash==='function')window.loadDashboard=function(){
    const r=loadDash.apply(this,arguments);ensurePage();
    setTimeout(()=>{homeTile();landOnce();},1200);return r;
  };
  // the owner watches progress: refresh every 2 minutes while the page is open
  setInterval(()=>{const p=byId('page-mytasks');if(p&&p.classList.contains('active')&&document.visibilityState!=='hidden'&&!openId)load(true);},120000);
  if(typeof document!=='undefined'&&document.querySelector)ensurePage();
  window.crmDayTasks={load,render,homeTile,waLink,telLink,digits};
})();
