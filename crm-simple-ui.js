/* Interface simplification, phase 1 (25 October 2026).
 * - Visits page renders as one row per visit, like the client/property grids.
 * - On phones, list pages show only the search box; the other filters open from one button.
 * - On phones, every .crm-grid table turns into compact cards labelled from its headers.
 * Data loading, permissions and actions are unchanged: rows call the existing
 * editViewing/deleteViewing/viewClient functions. */
(function(){
  'use strict';
  const esc=v=>typeof escapeHtml==='function'?escapeHtml(String(v==null?'':v)):String(v==null?'':v).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
  const byId=id=>document.getElementById(id);
  const plain=v=>String(v==null?'':v).replace(/<[^>]*>/g,'');

  // ---- Visits as rows -------------------------------------------------------
  const statusLabels={scheduled:'مجدولة',confirmed:'مؤكدة',done:'تمت',no_show:'لم يحضر',cancelled:'ألغيت',postponed:'تأجلت'};
  // A visit is still open while scheduled, confirmed or postponed (10 Nov 2026). The home tile «زيارات يتابعها الذكاء
  // الاصطناعي» (crm_owner_home) counts all three; this page counted «مجدولة» only, so a postponed visit whose new date
  // had passed was on the home page but not under «متأخرة» here.
  const OPEN_VISIT=['scheduled','confirmed','postponed'];
  const isOpenVisit=v=>OPEN_VISIT.includes(v.status);
  const groupTitles=['متأخرة وتحتاج نتيجة','اليوم','قادمة','سجلات سابقة'];
  function visitDate(v){
    if(!v.viewing_date)return '—';
    const d=new Date(String(v.viewing_date).slice(0,10)+'T12:00:00');
    if(isNaN(d))return String(v.viewing_date);
    return d.toLocaleDateString('ar-OM-u-nu-latn',{weekday:'short',day:'numeric',month:'short'});
  }
  function visitRow(v,today){
    const overdue=isOpenVisit(v)&&(v.viewing_date||'')<today,id=esc(v.id);
    const phone=v.client&&v.client.phone?String(v.client.phone).replace(/[^0-9+]/g,'').replace(/^\+/,''):'';
    const branch=typeof crmRecordBranchLabel==='function'?crmRecordBranchLabel(v):'';
    return '<tr'+(overdue?' class="crm-grid-late"':'')+'>'
      +'<td class="'+(overdue?'crm-grid-overdue':'')+'"><bdi>'+esc(visitDate(v))+'</bdi>'+(v.viewing_time?' <small dir="ltr">'+esc(String(v.viewing_time).slice(0,5))+'</small>':'')+(overdue?' <span class="crm-grid-chip crm-grid-chip-late">متأخرة</span>':'')+'</td>'
      +'<td class="crm-grid-name">'+esc(v.property&&v.property.title||'عقار غير محدد')+(v.property&&v.property.area?' <small>'+esc(v.property.area)+'</small>':'')+'</td>'
      // crm-grid-client: on a medium screen a very long name is cut with «…» (crm-wa-buttons.css), the full name is the tooltip
      +'<td class="crm-grid-client" title="'+esc(v.client&&v.client.name||'')+'">'+(v.client&&v.client_id?'<button type="button" class="crm-grid-link" onclick="viewClient(\''+esc(v.client_id)+'\')">'+esc(v.client.name)+'</button>':esc(v.client&&v.client.name||'—'))+'</td>'
      +'<td>'+esc(branch||'—')+'</td>'
      +'<td><span class="viewing-status '+esc(v.status)+'">'+esc(statusLabels[v.status]||v.status||'—')+'</span>'+(v.ahmed_present===true?' <span class="crm-grid-chip">أحمد حاضر</span>':v.ahmed_present===false?' <span class="crm-grid-chip">زار لحاله</span>':'')+(v.created_via==='whatsapp_ai'?' <span class="crm-grid-chip">من واتساب</span>':'')+'</td>'
      // Today's and overdue scheduled visits open the quick result sheet (crm-quick-visit.js).
      +'<td class="crm-grid-actions">'+(isOpenVisit(v)&&(v.viewing_date||'')<=today?'<button type="button" class="ops-action" onclick="(window.crmQuickVisit||editViewing)(\''+id+'\')">تسجيل النتيجة</button>':'')
      +'<button type="button" class="ops-action" onclick="editViewing(\''+id+'\')">تعديل</button>'
      // 12 Nov 2026 (Ahmed): the same two WhatsApp buttons as everywhere, the phone and the chat inside the CRM (crm-wa-buttons.js)
      +(typeof window.crmWaButtons==='function'&&(phone||v.client_id)?window.crmWaButtons({phone:phone,clientId:v.client_id,size:'sm'})
        :(phone?'<a class="ops-action" href="https://api.whatsapp.com/send?phone='+esc(phone)+'" target="_blank" rel="noopener">واتساب</a>':''))
      +'<button type="button" class="ops-action crm-grid-danger" onclick="deleteViewing(\''+id+'\')">حذف</button></td></tr>';
  }
  if(typeof window.renderViewings==='function'){
    window.renderViewings=function(){
      const list=byId('viewingsList');if(!list)return;
      const today=typeof toLocalDateStr==='function'?toLocalDateStr(new Date()):new Date().toISOString().slice(0,10);
      const tab=typeof viewingTab==='undefined'?'all':viewingTab,all=typeof allViewings==='undefined'?[]:allViewings;
      let rows=all;
      if(tab==='upcoming')rows=all.filter(v=>isOpenVisit(v)&&(v.viewing_date||'')>=today);
      else if(tab==='overdue')rows=all.filter(v=>isOpenVisit(v)&&(v.viewing_date||'')<today);
      else if(tab==='today')rows=all.filter(v=>(v.viewing_date||'').substring(0,10)===today);
      else if(tab==='done')rows=all.filter(v=>v.status==='done');
      else if(tab==='no_show')rows=all.filter(v=>v.status==='no_show');
      if(!rows.length){list.innerHTML='<div class="empty"><div class="empty-ico">👁</div><div class="empty-title">لا توجد زيارات</div><div class="empty-desc">اضغط «زيارة جديدة» لجدولة زيارة لعميل.</div></div>';return;}
      const group=v=>isOpenVisit(v)?(v.viewing_date<today?0:v.viewing_date===today?1:2):3;
      rows=[...rows].sort((a,b)=>group(a)-group(b)||(group(a)===3?String(b.viewing_date||'').localeCompare(String(a.viewing_date||'')):String(a.viewing_date||'').localeCompare(String(b.viewing_date||'')))||String(a.viewing_time||'').localeCompare(String(b.viewing_time||'')));
      let body='',last=-1;
      for(const v of rows){
        const g=group(v);
        if(tab==='all'&&g!==last){body+='<tr class="crm-grid-group"><td colspan="6">'+groupTitles[g]+'</td></tr>';last=g;}
        body+=visitRow(v,today);
      }
      list.innerHTML='<div class="crm-grid-wrap"><table class="crm-grid" aria-label="قائمة الزيارات"><thead><tr><th>الموعد</th><th>العقار</th><th>العميل</th><th>الفرع</th><th>الحالة</th><th>إجراءات</th></tr></thead><tbody>'+body+'</tbody></table></div>';
    };
  }
  // Tab counts use the same open-visit rule as the rows above.
  if(typeof window.updateViewingCounts==='function'){
    const baseCounts=window.updateViewingCounts;
    window.updateViewingCounts=function(){
      baseCounts.apply(this,arguments);
      const today=typeof toLocalDateStr==='function'?toLocalDateStr(new Date()):new Date().toISOString().slice(0,10);
      const all=typeof allViewings==='undefined'?[]:allViewings,set=(id,n)=>{const el=byId(id);if(el)el.textContent=n;};
      set('vCntUpcoming',all.filter(v=>isOpenVisit(v)&&(v.viewing_date||'')>=today).length);
      set('vCntOverdue',all.filter(v=>isOpenVisit(v)&&(v.viewing_date||'')<today).length);
    };
  }

  // ---- Phone layout: search first, other filters behind one button ---------
  const FILTERS=['uiClientFilters','opsPropertyFilters'];
  function activeCount(box){
    return [...box.querySelectorAll('select')].filter(s=>s.selectedIndex>0).length;
  }
  function syncToggle(box,button){
    const n=activeCount(box),open=box.classList.contains('crm-filters-open');
    button.textContent=open?'إخفاء الفلاتر':'الفلاتر'+(n?' ('+n+')':'');
    button.setAttribute('aria-expanded',String(open));
  }
  function enhanceFilters(){
    for(const id of FILTERS){
      const box=byId(id);if(!box||box.dataset.crmToggle)continue;
      box.dataset.crmToggle='1';box.classList.add('crm-filter-target');
      const button=document.createElement('button');button.type='button';button.className='crm-filter-toggle btn-secondary';
      box.after(button);syncToggle(box,button);
      button.addEventListener('click',()=>{box.classList.toggle('crm-filters-open');const panel=box.closest('.ws-filter-panel');if(panel)panel.classList.toggle('crm-filters-open',box.classList.contains('crm-filters-open'));syncToggle(box,button);});
      box.addEventListener('change',()=>syncToggle(box,button));
    }
  }

  // ---- Phone layout: label each grid cell from its column header ------------
  // Rows appended later ("show more") are labelled too: only unlabelled rows are touched.
  function labelGrids(root){
    for(const table of root.querySelectorAll('table.crm-grid')){
      const heads=[...table.querySelectorAll('thead th')].map(th=>th.textContent.trim());
      for(const tr of table.querySelectorAll('tbody tr:not([data-labelled])')){
        [...tr.children].forEach((td,i)=>{if(heads[i]&&td.colSpan===1)td.dataset.label=heads[i];});
        tr.dataset.labelled='1';
      }
    }
  }
  const LISTS=['clientsList','propertiesList','tasksList','viewingsList','ownersList','depositsList'];
  let pending=0;
  const observer=new MutationObserver(()=>{if(pending)return;pending=requestAnimationFrame(()=>{pending=0;for(const id of LISTS){const el=byId(id);if(el)labelGrids(el);}});});
  function watchLists(){
    for(const id of LISTS){const el=byId(id);if(el&&!el.dataset.crmWatched){el.dataset.crmWatched='1';observer.observe(el,{childList:true,subtree:true});labelGrids(el);}}
  }

  // ---- Phase 2: shared empty state -----------------------------------------
  function emptyState(icon,title,desc,button){
    return '<div class="empty crm-empty"><div class="empty-ico">'+icon+'</div><div class="empty-title">'+esc(title)+'</div><div class="empty-desc">'+esc(desc)+'</div>'
      +(button?'<button type="button" class="btn-primary crm-empty-action" onclick="'+button.action+'">'+esc(button.label)+'</button>':'')+'</div>';
  }
  window.crmEmptyState=emptyState;
  const canEditNow=()=>typeof canEdit==='function'&&canEdit();

  // ---- Phase 2: sidebar groups ----------------------------------------------
  const NAV_GROUPS=[
    ['اليوم',['mytasks','dash','replies','daily','whatsapp','calendar','viewings']],
    ['العملاء والعقارات',['clients','properties','owners','instagram']],
    ['المبيعات',['deals','deposits']],
    ['التقارير',['office','reports','expenses','activityLog']],
    ['الإدارة',['team','backup','settings','ai']]
  ];
  // 3 Dec 2026 (Ahmed: «قسم المحاسبة ضروري … نعرف المصاريف»): expenses back in the menu for the owner (navigate() still
  // blocks anyone without canViewFinancials()).
  const RETIRED_NAV=['calendar','deposits','activityLog','backup'];
  const navKey=link=>((link.getAttribute('onclick')||'').match(/navigate\('([^']+)'/)||[])[1]||'';
  function groupNav(){
    const area=document.querySelector('#sidebar .nav-area');if(!area)return;
    let groups=area.querySelectorAll('.crm-nav-group');
    if(!groups.length){
      area.insertAdjacentHTML('afterbegin',NAV_GROUPS.map(([label],i)=>'<div class="nav-group crm-nav-group" data-crm-group="'+i+'"><div class="nav-label">'+label+'</div></div>').join(''));
      groups=area.querySelectorAll('.crm-nav-group');
    }
    for(const link of area.querySelectorAll('.nav-link')){
      const key=navKey(link),index=NAV_GROUPS.findIndex(g=>g[1].includes(key));
      const target=groups[index<0?NAV_GROUPS.length-1:index];
      if(link.parentElement!==target){
        const order=NAV_GROUPS[index<0?NAV_GROUPS.length-1:index][1];
        const next=[...target.querySelectorAll('.nav-link')].find(l=>order.indexOf(navKey(l))>order.indexOf(key));
        target.insertBefore(link,next||null);
      }
      const text=(link.querySelector('.nav-text')||link).textContent.trim();
      if(text&&link.title!==text)link.title=text;
    }
    // 17 Nov 2026 (Ahmed): retired from the menu. Calendar repeats tasks + visits, deposits live inside the deal,
    // expenses were never used; the activity log and backup moved into Settings (ownerToolsCard). The pages stay
    // reachable by navigate() for the links that still open them (a deal's deposit, a task's day).
    for(const link of area.querySelectorAll('.nav-link'))if(RETIRED_NAV.includes(navKey(link)))link.classList.add('crm-nav-retired');
    for(const old of area.querySelectorAll('.nav-group:not(.crm-nav-group)'))if(!old.querySelector('.nav-link'))old.remove();
    for(const g of groups)g.hidden=![...g.querySelectorAll('.nav-link')].some(l=>l.style.display!=='none'&&!l.classList.contains('crm-nav-retired'));
  }
  const currentProfileReady=()=>typeof currentProfile!=='undefined'&&!!currentProfile;

  // ---- Phase 2: calendar opens on an agenda list ---------------------------
  if(typeof window.renderCalList==='function'){
    try{if(typeof calView!=='undefined'&&calView==='month'){calView='list';document.querySelectorAll('.cal-vbtn').forEach(b=>b.classList.toggle('active',b.id==='calVList'));}}catch(e){}
    const dayKey=d=>typeof toLocalDateStr==='function'?toLocalDateStr(d):d.toISOString().slice(0,10);
    window.renderCalList=function(){
      const title=byId('calTitle'),content=byId('calContent');if(!content)return;
      if(title)title.textContent='المواعيد والمهام';
      const today=new Date();today.setHours(0,0,0,0);
      const t0=dayKey(today),t1=dayKey(new Date(today.getTime()+864e5)),t7=dayKey(new Date(today.getTime()+7*864e5));
      const items=(typeof allEvents==='undefined'?[]:allEvents).filter(e=>e.date&&!e.done);
      const buckets=[['متأخرة',[]],['اليوم',[]],['غدًا',[]],['خلال 7 أيام',[]],['لاحقًا',[]]];
      for(const e of items){
        const d=String(e.date).slice(0,10);
        const i=d<t0?(e.type==='task'?0:-1):d===t0?1:d===t1?2:d<=t7?3:4;
        if(i>=0)buckets[i][1].push(e);
      }
      buckets.forEach(b=>b[1].sort((a,c)=>String(a.date).localeCompare(String(c.date))||String(a.time||'').localeCompare(String(c.time||''))));
      if(!buckets.some(b=>b[1].length)){content.innerHTML=emptyState('📅','لا توجد مواعيد قادمة','المهام والزيارات والمواعيد تظهر هنا حسب اليوم.',canEditNow()?{label:'+ موعد جديد',action:"openModal('mEvent')"}:null);return;}
      let h='<div class="crm-agenda">';
      for(const [label,list] of buckets){
        if(!list.length)continue;
        h+='<section class="crm-agenda-group'+(label==='متأخرة'?' late':'')+'"><h4>'+label+' <span>'+list.length+'</span></h4><ul>';
        for(const e of list.slice(0,label==='لاحقًا'?20:100)){
          const d=new Date(String(e.date).slice(0,10)+'T12:00:00');
          const when=d.toLocaleDateString('ar-OM-u-nu-latn',{weekday:'short',day:'numeric',month:'short'})+(e.time?' · '+String(e.time).slice(0,5):'');
          const kind=e.type==='task'?'مهمة':e.evtType==='visit'?'زيارة':e.evtType==='meeting'?'اجتماع':e.evtType==='call'?'اتصال':'موعد';
          const open=e.type==='task'&&e.raw&&e.raw.id?"openTaskDetails('"+esc(e.raw.id)+"')":"showDayDetails('"+esc(String(e.date).slice(0,10))+"')";
          h+='<li><button type="button" class="crm-agenda-item" onclick="'+open+'"><span class="crm-agenda-when"><bdi>'+esc(when)+'</bdi></span><span class="crm-agenda-kind k-'+(e.type==='task'?'task':'event')+'">'+kind+'</span><span class="crm-agenda-title">'+esc(e.title)+'</span>'
            +(e.client&&e.client.name?'<span class="crm-agenda-client">'+esc(e.client.name)+'</span>':'')+'</button></li>';
        }
        h+='</ul>'+(label==='لاحقًا'&&list.length>20?'<p class="crm-agenda-more">و'+(list.length-20)+' أخرى — استخدم عرض الشهر</p>':'')+'</section>';
      }
      content.innerHTML=h+'</div>';
    };
  }
  const calNavState=()=>{const page=byId('page-calendar');if(page)page.classList.toggle('crm-cal-list',typeof calView!=='undefined'&&calView==='list');};
  if(typeof window.setCalView==='function'){const set=window.setCalView;window.setCalView=function(){const r=set.apply(this,arguments);calNavState();return r;};}

  // ---- Phase 2: owners as rows ---------------------------------------------
  const ownerTypes={owner:'مالك',agent:'وكيل',broker:'وسيط',agency:'مكتب',developer:'مطوّر'};
  if(typeof window.renderOwners==='function'){
    window.renderOwners=async function(){
      const list=byId('ownersList');if(!list)return;
      const all=typeof allOwners==='undefined'?[]:allOwners,filter=typeof ownerTypeFilter==='undefined'?'all':ownerTypeFilter;
      const q=(byId('ownerSearchQ')?byId('ownerSearchQ').value:'').trim().toLowerCase();
      let rows=all;
      if(filter&&filter!=='all')rows=rows.filter(o=>(o.owner_type||'owner')===filter);
      if(q)rows=rows.filter(o=>(o.name||'').toLowerCase().includes(q)||(o.phone||'').includes(q)||(typeof crmPhoneQueryMatch==='function'&&crmPhoneQueryMatch(q,[o.phone])));
      const set=(id,n)=>{const el=byId(id);if(el)el.textContent=n;};
      set('cntOwAll',all.length);set('cntOwOwner',all.filter(o=>(o.owner_type||'owner')==='owner').length);set('cntOwBroker',all.filter(o=>o.owner_type==='broker').length);
      set('cntOwAgent',all.filter(o=>o.owner_type==='agent').length);set('cntOwAgency',all.filter(o=>o.owner_type==='agency').length);set('cntOwDev',all.filter(o=>o.owner_type==='developer').length);
      if(!rows.length){list.innerHTML=q||filter!=='all'?emptyState('🔍','لا توجد نتائج','جرّب كلمة بحث أخرى أو اختر «الكل».'):emptyState('🏛','لا يوجد ملاك بعد','المالك هو صاحب العقار أو الوسيط الذي جاء منه. أضفه مرة واحدة ثم اربطه بعقاراته.',canEditNow()?{label:'+ مالك جديد',action:"openModal('mOwner')"}:null);return;}
      const counts={};
      try{const r=await crmDataFrom('properties').select('owner_id, status').eq('archived',false);(r.data||[]).forEach(p=>{const c=counts[p.owner_id]||(counts[p.owner_id]={total:0,available:0,sold:0});c.total++;if(p.status==='available')c.available++;if(p.status==='sold')c.sold++;});}catch(e){}
      // formatPhoneDisplay returns markup; keep only its text and escape it below.
      const phoneText=p=>typeof formatPhoneDisplay==='function'?plain(formatPhoneDisplay(p)):p;
      list.innerHTML='<div class="crm-grid-wrap"><table class="crm-grid" aria-label="قائمة الملاك"><thead><tr><th>الاسم</th><th>النوع</th><th>الهاتف</th><th>العقارات</th><th>متاح</th><th>مباع</th><th>إجراءات</th></tr></thead><tbody>'
        +rows.map(o=>{const s=counts[o.id]||{total:0,available:0,sold:0},id=esc(o.id),wa=o.phone?String(o.phone).replace(/[^0-9+]/g,'').replace(/^\+/,''):'';
          return '<tr><td class="crm-grid-name">'+(canEditNow()?'<button type="button" class="ops-title" onclick="editOwner(\''+id+'\')">'+esc(o.name||'—')+'</button>':esc(o.name||'—'))+(o.exclusive?'<span class="crm-grid-chip">حصري</span>':'')+(o.owner_type==='agent'?'<span class="crm-grid-chip">عن '+esc([o.original_owner_name,o.kinship].filter(Boolean).join(' · ')||'المالك')+(o.has_power_of_attorney?' · وكالة':'')+'</span>':'')+'</td>'
            +'<td>'+esc(ownerTypes[o.owner_type||'owner']||o.owner_type)+'</td><td><bdi dir="ltr">'+esc(o.phone?phoneText(o.phone):'—')+'</bdi></td>'
            +'<td class="crm-grid-num">'+s.total+'</td><td class="crm-grid-num">'+s.available+'</td><td class="crm-grid-num">'+s.sold+'</td>'
            +'<td class="crm-grid-actions">'+(canEditNow()?'<button type="button" class="ops-action" onclick="editOwner(\''+id+'\')">تعديل</button>':'')
            // 12 Nov 2026 (Ahmed): the same two WhatsApp buttons; an owner has no client file, so the chat is found by the number
            +(wa?(typeof window.crmWaButtons==='function'?window.crmWaButtons({phone:wa,size:'sm'}):'<a class="ops-action" href="https://api.whatsapp.com/send?phone='+esc(wa)+'" target="_blank" rel="noopener">واتساب</a>'):'')
            +(typeof canDelete==='function'&&canDelete()?'<button type="button" class="ops-action crm-grid-danger" data-crm-action="archive-owner" data-record-id="'+id+'">أرشفة</button>':'')+'</td></tr>';}).join('')
        +'</tbody></table></div>';
    };
  }

  // ---- Phase 2: deposits as rows -------------------------------------------
  if(typeof window.renderDeposits==='function'){
    const methods={cash:'كاش',transfer:'تحويل',cheque:'شيك'},receivers={company:'الشركة',owner:'المالك'};
    window.renderDeposits=function(){
      const list=byId('depositsList');if(!list)return;
      const all=typeof allDeposits==='undefined'?[]:allDeposits,tab=typeof depositTab==='undefined'?'all':depositTab;
      let rows=all;
      if(tab==='applied')rows=all.filter(d=>d.status==='applied');
      else if(tab==='active')rows=all.filter(d=>{const s=getDepositStatus(d);return s==='active'||s==='ending_soon';});
      else if(tab!=='all')rows=all.filter(d=>getDepositStatus(d)===tab);
      if(!rows.length){list.innerHTML=tab!=='all'&&all.length?emptyState('💰','لا توجد عرابين في هذا التصنيف','اختر «الكل» لعرض جميع العرابين.'):emptyState('💰','لا توجد عرابين بعد','العربون يُسجَّل عند استلام دفعة من العميل لحجز عقار، ويُربط بالصفقة.',canEditNow()?{label:'+ عربون جديد',action:"openModal('mDeposit')"}:null);return;}
      const today=new Date();today.setHours(0,0,0,0);
      const statusCell=(d,s)=>{
        if(s==='applied')return '<span class="ops-status ops-available">طُبّق في الصفقة</span>';
        if(s==='refunded')return '<span class="ops-status">مُسترد</span>';
        if(s==='forfeited')return '<span class="ops-status">مُصادَر</span>';
        if(s==='cancelled')return '<span class="crm-grid-overdue" title="أُلغي الحجز في الصفقة؛ حدّد هل استُرد العربون أو صودر">الحجز ملغى</span>';
        if(!d.expiry_date)return '<span class="ops-status">نشط</span>';
        const left=Math.ceil((new Date(d.expiry_date)-today)/864e5);
        return left<0?'<span class="crm-grid-overdue">انتهى منذ '+(-left)+' يوم</span>':left<=7?'<span class="crm-grid-soon">باقي '+left+' أيام</span>':'<span class="ops-status ops-available">باقي '+left+' يوم</span>';
      };
      // fmtDate and fmtMoney return markup; keep their text only, escaped below.
      const date=v=>v&&typeof fmtDate==='function'?plain(fmtDate(v)):(v||'—');
      list.innerHTML='<div class="crm-grid-wrap"><table class="crm-grid" aria-label="قائمة العرابين"><thead><tr><th>المبلغ</th><th>العميل</th><th>العقار</th><th>تاريخ الدفع</th><th>انتهاء المهلة</th><th>الحالة</th><th>الدفع</th><th>إجراءات</th></tr></thead><tbody>'
        +rows.map(d=>{const s=getDepositStatus(d),id=esc(d.id);
          return '<tr><td class="crm-grid-name crm-grid-num">'+esc(typeof fmtMoney==='function'?plain(fmtMoney(d.amount)):d.amount)+(d.from_reservation?'<span class="crm-grid-chip" title="المبلغ والتاريخ من حجز الصفقة">من الصفقة</span>':'')+'</td>'
            +'<td>'+esc(d.deal&&d.deal.client?d.deal.client.name:'—')+'</td><td class="crm-grid-wide">'+esc(d.deal&&d.deal.property?d.deal.property.title:'—')+'</td>'
            +'<td>'+esc(date(d.payment_date))+'</td><td>'+esc(d.expiry_date?date(d.expiry_date):'—')+'</td><td>'+statusCell(d,s)+'</td>'
            +'<td>'+esc([methods[d.payment_method],receivers[d.received_by]].filter(Boolean).join(' · ')||'—')+'</td>'
            +'<td class="crm-grid-actions"><button type="button" class="ops-action" onclick="editDeposit(\''+id+'\')">تعديل</button>'
            // A reservation deposit is cancelled or corrected on its deal, not deleted here.
            +(d.from_reservation&&d.deal_id?'<button type="button" class="ops-action" onclick="editDeal(\''+esc(d.deal_id)+'\')">فتح الصفقة</button>'
              :'<button type="button" class="ops-action crm-grid-danger" onclick="deleteDeposit(\''+id+'\')">حذف</button>')+'</td></tr>';}).join('')
        +'</tbody></table></div>';
    };
  }

  // 17 Nov 2026 (Ahmed): the 4-step «ابدأ يومك» guide and the «؟» button are gone; he trains each employee himself.
  // Leftover «seen» flags in localStorage are harmless.

  // ---- Owner tools inside Settings (17 Nov 2026, Ahmed) -----------------------
  // The activity log and backup left the menu; the owner opens them from here. The pages themselves are unchanged.
  function ownerToolsCard(){
    const page=byId('page-settings');if(!page||!currentProfileReady())return;
    const owner=typeof isOwner==='function'&&isOwner(),card=byId('crmOwnerTools');
    if(!owner){if(card)card.remove();return;}
    if(card)return;
    page.insertAdjacentHTML('beforeend','<div class="card crm-owner-tools" id="crmOwnerTools"><div class="card-head"><h3>أدوات المالك</h3></div>'
      +'<p class="crm-owner-tools-note">صفحات قليلة الاستخدام، انشالت من القائمة.</p><div class="crm-owner-tools-row">'
      +'<button type="button" class="btn-secondary" onclick="navigate(\'activityLog\',null)">سجل النشاط</button>'
      +'<button type="button" class="btn-secondary" onclick="navigate(\'backup\',null)">النسخ الاحتياطي</button></div></div>');
  }

  function refresh(){enhanceFilters();watchLists();groupNav();calNavState();ownerToolsCard();}
  const loadApp=window.loadDashboard;
  if(typeof loadApp==='function')window.loadDashboard=function(){const r=loadApp.apply(this,arguments);setTimeout(groupNav,0);return r;};
  const nav=window.navigate;
  if(typeof nav==='function')window.navigate=function(){const result=nav.apply(this,arguments);setTimeout(refresh,0);return result;};
  refresh();setTimeout(refresh,1500);
})();

/* 24 Nov 2026 (full check, Ahmed «كمّل باقي التحسينات المقترحة»): the phone bar gets «المهام» and «الزيارات», the two pages staff
 * open every day; it stays one row, seven places, «+ عقار» in the middle. Only the two buttons are added here: the pages,
 * permissions and the other five buttons are untouched. */
(function(){
  'use strict';
  const ICON={daily:'<svg class="ui-symbol" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6h11M9 12h11M9 18h11"/><path d="m3.5 6 1.2 1.2L7 5M3.5 12l1.2 1.2L7 11M3.5 18l1.2 1.2L7 17"/></svg>',
    viewings:'<svg class="ui-symbol" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.8"/></svg>'};
  function addPhoneNav(){
    const nav=document.getElementById('mobileBottomNav');if(!nav||nav.querySelector('[data-page="daily"]'))return;
    const clients=nav.querySelector('[data-page="clients"]'),props=nav.querySelector('[data-page="properties"]');if(!clients||!props)return;
    const make=(page,label)=>{const b=document.createElement('button');b.type='button';b.className='mobile-nav-btn';b.dataset.page=page;
      b.addEventListener('click',()=>{if(typeof navigate==='function')navigate(page,null);});
      b.innerHTML='<span class="ico">'+ICON[page]+'</span><span>'+label+'</span>';return b;};
    nav.insertBefore(make('daily','المهام'),clients);
    nav.insertBefore(make('viewings','الزيارات'),props);
    nav.classList.add('crm-nav-7');
  }
  if(typeof document==='undefined'||typeof document.addEventListener!=='function')return;
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',addPhoneNav);else addPhoneNav();
  if(typeof window!=='undefined'&&typeof window.addEventListener==='function')window.addEventListener('load',addPhoneNav);
})();
