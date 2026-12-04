/* Rulebook 1.23 (Ahmed 4 Dec 2026: «لما اسوي الرد على الرسالة … والCRM نفس الشيء»): what Ahmed wrote back with WhatsApp Reply on
   an alert about this client (owner_alert_replies, SQL215) shows on top of the client's activities. Owner only: RLS returns
   nothing to staff, and the panel is not even requested for them. Photos come from the private bucket owner-replies. */
(function(){
  if(typeof window.loadClientActivities!=='function')return;
  var orig=window.loadClientActivities;
  function curClient(){try{return typeof viewingClient!=='undefined'&&viewingClient?viewingClient.id:null}catch(_){return null}}
  function esc(s){return typeof escapeHtml==='function'?escapeHtml(s):String(s||'').replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
  function when(t){try{return new Intl.DateTimeFormat('ar-OM',{timeZone:'Asia/Muscat',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(new Date(t))}catch(_){return ''}}
  async function panel(clientId){
    var host=document.getElementById('cdActivities');if(!host)return;
    var old=document.getElementById('cdOwnerAlertReplies');if(old)old.remove();
    if(typeof isOwner!=='function'||!isOwner()||!clientId||typeof supa==='undefined')return;
    var r=await supa.from('owner_alert_replies').select('id,created_at,message_type,body,media_path,media_type,linked_by,property_id').eq('client_id',clientId).order('created_at',{ascending:false}).limit(30);
    if(r.error||!(r.data||[]).length)return;
    var ids=[...new Set(r.data.map(function(x){return x.property_id}).filter(Boolean))],titles={};
    if(ids.length){var pr=await supa.from('properties').select('id,title').in('id',ids);(pr.data||[]).forEach(function(p){titles[p.id]=p.title})}
    if(curClient()!==clientId)return;
    var box=document.createElement('div');box.id='cdOwnerAlertReplies';
    box.style.cssText='border:1px solid var(--line,#e5ddd0);border-radius:12px;padding:10px 12px;margin:0 0 12px;background:var(--card,#fffaf2)';
    box.innerHTML='<div style="font-weight:800;margin-bottom:6px">📩 ردودك على التنبيهات (من واتساب مسقط)</div>'+r.data.map(function(x){
      var txt=x.body?esc(x.body):(x.message_type==='audio'?'🎤 رسالة صوتية':x.message_type==='image'?'📷 صورة':'('+esc(x.message_type)+')');
      return '<div style="padding:6px 0;border-top:1px dashed var(--line,#e5ddd0)"><div style="white-space:pre-wrap">'+txt+'</div>'+
        (x.media_path?'<div data-oar-media="'+esc(x.media_path)+'" data-oar-type="'+esc(x.media_type||'')+'"></div>':'')+
        '<div style="font-size:11px;opacity:.7;margin-top:2px">'+esc(when(x.created_at))+(titles[x.property_id]?' · 🏠 '+esc(titles[x.property_id]):'')+'</div></div>';
    }).join('');
    host.parentNode.insertBefore(box,host);
    box.querySelectorAll('[data-oar-media]').forEach(async function(el){
      try{
        var s=await supa.storage.from('owner-replies').createSignedUrl(el.dataset.oarMedia,3600);if(s.error||!s.data)return;
        var u=s.data.signedUrl,t=el.dataset.oarType||'';
        el.innerHTML=/^image\//.test(t)?'<a href="'+u+'" target="_blank" rel="noopener"><img src="'+u+'" alt="صورة" style="max-width:160px;border-radius:8px;margin-top:4px"></a>'
          :/^audio\//.test(t)?'<audio controls src="'+u+'" style="max-width:100%;margin-top:4px"></audio>'
          :'<a href="'+u+'" target="_blank" rel="noopener">📎 فتح الملف</a>';
      }catch(_){}
    });
  }
  window.loadClientActivities=async function(){
    var res=await orig.apply(this,arguments);
    try{await panel(curClient())}catch(_){}
    return res;
  };
})();
