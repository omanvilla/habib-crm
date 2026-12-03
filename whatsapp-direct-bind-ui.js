(function(){
  var wrapped=false;
  var clickBound=false;
  function label(k){return k==='barka'?'بركاء':'مسقط'}
  function toast(msg,type){try{if(typeof showToast==='function')showToast(msg,type||'info')}catch(_e){}}
  function sharedInvestmentReception(){
    toast('المستثمرون على الرقم الموحد (بركاء 92344273). الربط يُدار من مسار بركاء.','info');
    return true;
  }

  async function directBind(routeKey){
    if(routeKey==='investment')return sharedInvestmentReception();
    if(routeKey!=='muscat'&&routeKey!=='barka')return false;
    if(typeof isOwner==='function'&&!isOwner()){toast('فقط صاحب الشركة يمكنه ربط أرقام واتساب','error');return true;}
    if(typeof FB==='undefined'||!FB.login){toast('Meta لم يكتمل تحميله بعد. حدّث الصفحة وحاول مرة أخرى.','error');return true;}
    var name=label(routeKey);
    toast('جاري فتح تفويض Meta لرقم '+name+'...','info');
    try{
      // FB.login refuses an async callback («Expression is of type asyncfunction, not function»):
      // keep the callback a plain function and run the async work inside it.
      FB.login(function(response){(async function(){
        try{
          var auth=response&&response.authResponse;
          if(!auth||!auth.accessToken)throw new Error('لم يرجع Meta صلاحية الوصول');
          toast('تم التفويض. جاري التحقق من رقم '+name+' وربطه...','info');
          var r=await supa.functions.invoke('whatsapp-direct-bind',{body:{route_key:routeKey,user_access_token:auth.accessToken}});
          if(r.error)throw r.error;
          var d=r.data||{};
          if(!d.ok)throw new Error(d.message||d.error||'فشل الربط');
          toast('تم ربط رقم '+name+' مع Meta والـCRM بنجاح','success');
          if(typeof loadLeadRouting==='function')await loadLeadRouting();
        }catch(e){
          var m=String(e&&e.message||e);
          if(m.indexOf('ROUTE_PHONE_NOT_FOUND_IN_BUSINESS_ASSETS')>=0)toast('رقم '+name+' غير ظاهر بعد ضمن أصول واتساب في Meta. لا تعيد المحاولة الآن.','error');
          else toast('تعذر ربط '+name+': '+m,'error');
        }
      })();},{scope:'business_management,whatsapp_business_management,whatsapp_business_messaging',return_scopes:true,auth_type:'rerequest'});
    }catch(e){toast('تعذر فتح Meta: '+String(e&&e.message||e),'error');}
    return true;
  }

  // 3 Dec 2026: the capture handler that turned the Barka «ربط / تحديث عبر Meta» button into a token
  // direct bind is gone. Barka and Muscat are WhatsApp Business app (coexistence) numbers: only the
  // embedded signup can re-link them. Direct bind stays available as window.HabibDirectMetaBind.
  function bindCaptureClick(){clickBound=true;}

  function wrapLegacy(){
    if(wrapped)return;
    var oldLaunch=window.launchWhatsAppEmbeddedSignup;
    if(typeof oldLaunch!=='function')return;
    window.launchWhatsAppEmbeddedSignup=function(routeKey){
      if(routeKey==='investment')return sharedInvestmentReception();
      return oldLaunch.apply(this,arguments);
    };
    wrapped=true;
  }

  function install(){bindCaptureClick();wrapLegacy();}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',install);else install();
  window.addEventListener('load',install);
  setTimeout(install,300);setTimeout(install,900);setTimeout(install,1800);setTimeout(install,3500);setTimeout(install,6500);
  window.HabibDirectMetaBind=directBind;
})();
