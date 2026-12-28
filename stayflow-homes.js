(function(){
'use strict';
var root=document.getElementById('stayflow-homes');
if(!root||root.dataset.initialized==='1')return;
root.dataset.initialized='1';document.body.classList.add('sf-homes-page');
 /* Profile, hamburger and authentication state for the shared marketplace header. */
 var topbar=root.querySelector('[data-hv-topbar]');
 if(topbar&&!topbar.dataset.bound){
  topbar.dataset.bound='1';
  var menuBtn=topbar.querySelector('.hv-menu-trigger'),profileBtn=topbar.querySelector('.hv-profile-trigger');
  var menuPanel=topbar.querySelector('.hv-menu-panel'),profilePanel=topbar.querySelector('.hv-profile-panel');
  var authBackdrop=topbar.querySelector('.hv-auth-backdrop');
  var authClient=null,authSession=null,accountFlags={guest:false,host:false,saas:false};
  function closeTopbarPanels(){
   if(menuPanel)menuPanel.hidden=true;if(profilePanel)profilePanel.hidden=true;
   if(menuBtn)menuBtn.setAttribute('aria-expanded','false');
   if(profileBtn)profileBtn.setAttribute('aria-expanded','false');
  }
  if(menuBtn)menuBtn.addEventListener('click',function(){
   var open=menuPanel.hidden;closeTopbarPanels();menuPanel.hidden=!open;menuBtn.setAttribute('aria-expanded',open?'true':'false');
  });
  function showAuth(){closeTopbarPanels();authBackdrop.hidden=false;document.body.style.overflow='hidden';}
  function hideAuth(){authBackdrop.hidden=true;document.body.style.overflow='';}
  var closeAuth=topbar.querySelector('.hv-auth-close');if(closeAuth)closeAuth.addEventListener('click',hideAuth);
  if(authBackdrop)authBackdrop.addEventListener('click',function(e){if(e.target===authBackdrop)hideAuth();});
  document.addEventListener('keydown',function(e){if(e.key==='Escape'){closeTopbarPanels();if(authBackdrop&&!authBackdrop.hidden)hideAuth();}});
  async function resolveAccountTypes(session){
   var flags={guest:false,host:false,saas:false};if(!session||!session.user)return flags;var uid=session.user.id;
   try{var guest=await authClient.from('marketplace_guest_accounts').select('status').eq('user_id',uid).maybeSingle();if(!guest.error&&guest.data&&guest.data.status==='active')flags.guest=true;}catch(e){console.warn('Guest identity lookup failed',e);}
   try{var host=await authClient.from('marketplace_host_accounts').select('status').eq('user_id',uid).maybeSingle();if(!host.error&&host.data&&host.data.status==='active')flags.host=true;}catch(e){console.warn('Marketplace host lookup failed',e);}
   try{
    var profile=await authClient.from('profiles').select('company_id,role,is_active').eq('id',uid).maybeSingle();
    if(!profile.error&&profile.data&&profile.data.is_active===true&&['owner','admin','employee'].includes(profile.data.role)){
     var companyId=profile.data.company_id,accountIds=[];
     var owned=await authClient.from('billing_accounts').select('id').eq('status','active').or('owner_user_id.eq.'+uid+(companyId?',company_id.eq.'+companyId:''));
     if(!owned.error&&Array.isArray(owned.data))accountIds=accountIds.concat(owned.data.map(function(x){return x.id;}));
     var memberships=await authClient.from('billing_account_members').select('billing_account_id').eq('user_id',uid);
     if(!memberships.error&&Array.isArray(memberships.data))accountIds=accountIds.concat(memberships.data.map(function(x){return x.billing_account_id;}));
     accountIds=Array.from(new Set(accountIds.filter(Boolean)));
     if(accountIds.length){
      var activeAccounts=await authClient.from('billing_accounts').select('id').eq('status','active').in('id',accountIds);
      accountIds=!activeAccounts.error&&Array.isArray(activeAccounts.data)?activeAccounts.data.map(function(x){return x.id;}):[];
     }
     if(accountIds.length){
      var now=new Date().toISOString();
      var subs=await authClient.from('subscriptions').select('id,status,current_period_end').in('billing_account_id',accountIds).in('status',['active','complimentary']).or('current_period_end.is.null,current_period_end.gt.'+now).limit(1);
      flags.saas=!subs.error&&Array.isArray(subs.data)&&subs.data.length>0;
     }
    }
   }catch(e){console.warn('Active SaaS subscription lookup failed',e);}
   if(flags.saas)flags.host=false;
   return flags;
  }
  function applyAccountMenu(flags,session){var signed=!!(session&&session.user);var saasNav=topbar.querySelector('.hv-saas-link');if(saasNav)saasNav.hidden=!(signed&&flags.saas);var become=topbar.querySelector('[data-menu-become-host]'),login=topbar.querySelector('[data-menu-login]'),divider=topbar.querySelector('[data-menu-auth-divider]'),roleLinks=topbar.querySelector('[data-menu-role-links]');if(become)become.hidden=signed&&(flags.host||flags.saas);if(login)login.hidden=signed;if(divider)divider.hidden=signed;if(roleLinks)roleLinks.hidden=!signed;[['guest',flags.guest],['host',flags.host],['saas',flags.saas]].forEach(function(pair){var a=topbar.querySelector('[data-role-'+pair[0]+']');if(a)a.hidden=!pair[1];var p=topbar.querySelector('[data-profile-'+pair[0]+']');if(p)p.hidden=!pair[1];});var switchGuest=topbar.querySelector('[data-profile-switch-guest]'),switchHost=topbar.querySelector('[data-profile-switch-host]');var canUseGuest=flags.host||flags.saas;if(switchGuest){switchGuest.hidden=!(signed&&canUseGuest);switchGuest.href='/index/0-24';}if(switchHost){switchHost.hidden=!(signed&&flags.guest&&flags.host&&!flags.saas);switchHost.href='/host-dashboard';}}
  function showAccountActionMessage(message){
   var node=profilePanel.querySelector('[data-account-action-message]');
   if(!node){node=document.createElement('div');node.setAttribute('data-account-action-message','');node.setAttribute('role','status');node.style.cssText='margin:10px 0;padding:11px 13px;border:1px solid #D8D8CC;border-radius:10px;background:#F7F4EC;color:#59663A;font-size:13px;line-height:1.5;';profilePanel.insertBefore(node,profilePanel.firstChild);}
   node.textContent=message;
  }
  topbar.querySelectorAll('[data-profile-switch-guest]').forEach(function(link){
   link.addEventListener('click',async function(event){
    if(!authClient||!authSession||!authSession.user)return;
    event.preventDefault();
    var target=link.href||'/index/0-24';link.setAttribute('aria-busy','true');link.style.pointerEvents='none';
    try{var provision=await authClient.rpc('hv_ensure_guest_identity');if(provision.error)throw provision.error;window.location.href=target;}
    catch(error){console.error('Guest identity provisioning failed:',error);link.removeAttribute('aria-busy');link.style.pointerEvents='';showAccountActionMessage(error.message||'Unable to activate Guest Mode. Please try again.');}
   });
  });
  topbar.querySelectorAll('.hv-become-host,[data-menu-become-host] a').forEach(function(link){
   link.addEventListener('click',async function(event){
    if(!authClient||!authSession||!authSession.user||!accountFlags.guest||accountFlags.saas)return;
    event.preventDefault();link.setAttribute('aria-busy','true');
    try{var request=await authClient.rpc('hv_request_host_identity');if(request.error)throw request.error;var status=request.data&&request.data.status;showAccountActionMessage(status==='active'?'Your Host identity is already active.':status==='pending'?'Your Host onboarding request is already awaiting review.':'Your Host identity request has been submitted for review.');}
    catch(error){console.error('Host onboarding request failed:',error);showAccountActionMessage(error.message||'Unable to start Host onboarding.');}
    finally{link.removeAttribute('aria-busy');}
   });
  });
  function renderProfile(){
   if(!authSession){showAuth();return;}
   var user=authSession.user||{},meta=user.user_metadata||{};applyAccountMenu(accountFlags,authSession);
   var name=meta.full_name||meta.name||meta.first_name||'Your account';
   var nameEl=topbar.querySelector('.hv-profile-name'),emailEl=topbar.querySelector('.hv-profile-email');
   if(nameEl)nameEl.textContent=name;if(emailEl)emailEl.textContent=user.email||'';
   var avatarImg=topbar.querySelector('.hv-profile-avatar-image'),avatarLetter=topbar.querySelector('.hv-profile-avatar-letter');
   if(avatarImg&&avatarLetter){if(meta.avatar_url){avatarImg.src=meta.avatar_url;avatarImg.hidden=false;avatarLetter.hidden=true;}else{avatarImg.removeAttribute('src');avatarImg.hidden=true;avatarLetter.hidden=false;avatarLetter.textContent=name.charAt(0).toUpperCase();}}
   closeTopbarPanels();profilePanel.hidden=false;profileBtn.setAttribute('aria-expanded','true');
  }
  if(profileBtn)profileBtn.addEventListener('click',renderProfile);
  var logout=topbar.querySelector('.hv-profile-logout');
  if(logout)logout.addEventListener('click',async function(){
   if(authClient){logout.disabled=true;try{await authClient.auth.signOut();authSession=null;closeTopbarPanels();}catch(err){console.error('Hostavation sign out failed',err);}finally{logout.disabled=false;}}
   window.location.href='/';
  });
  function loadTopbarAuth(){
   var project='https://lgqqdtbctaabhvokztmh.supabase.co';
   var key='sb_publishable_nPws8wXK9aHSvI9b2oHl6Q_6yGLpFkh';
   function ready(){return new Promise(function(resolve,reject){
    if(window.supabase&&window.supabase.createClient){resolve();return;}
    var script=document.createElement('script');script.src='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2';
    script.onload=resolve;script.onerror=reject;document.head.appendChild(script);
   });}
   ready().then(function(){
    authClient=window.StayFlowSupabase&&window.StayFlowSupabase.auth?window.StayFlowSupabase:window.supabase.createClient(project,key,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
    return authClient.auth.getSession();
   }).then(function(result){
    authSession=result.data.session;
    return resolveAccountTypes(authSession).then(function(flags){accountFlags=flags;applyAccountMenu(flags,authSession);}).then(function(){
     authClient.auth.onAuthStateChange(function(_event,session){authSession=session;resolveAccountTypes(session).then(function(flags){accountFlags=flags;applyAccountMenu(flags,session);});});
    });
   }).catch(function(err){console.warn('Profile status could not be loaded',err);});
  }
  loadTopbarAuth();
  document.addEventListener('click',function(e){if(!topbar.contains(e.target))closeTopbarPanels();});
 }

var nav=root.querySelector('#sfhm-nav'),toggle=root.querySelector('.sfhm-menu-toggle');
if(toggle&&nav)toggle.addEventListener('click',function(){var open=nav.classList.toggle('is-open');toggle.setAttribute('aria-expanded',open?'true':'false');toggle.textContent=open?'✕':'☰';});
var searchArea=root.querySelector('.sfhm-search-area'),searchOpen=root.querySelector('#sfhm-search-open'),searchClose=root.querySelector('#sfhm-search-close');
function setSearchOpen(open){if(!searchArea||!searchOpen)return;searchArea.classList.toggle('is-expanded',!!open);searchOpen.setAttribute('aria-expanded',open?'true':'false');}
if(searchOpen)searchOpen.addEventListener('click',function(){setSearchOpen(true);});
if(searchClose)searchClose.addEventListener('click',function(){setSearchOpen(false);});
var checkin=root.querySelector('#sfhm-checkin'),checkout=root.querySelector('#sfhm-checkout'),destination=root.querySelector('#sfhm-destination');
if(checkin){var today=new Date();checkin.min=today.toISOString().slice(0,10);checkin.addEventListener('change',function(){if(checkout){checkout.min=checkin.value;if(checkout.value&&checkout.value<checkin.value)checkout.value='';}});}
var track=root.querySelector('#sfhm-destination-track'),prev=root.querySelector('#sfhm-dest-prev'),next=root.querySelector('#sfhm-dest-next');
function arrows(){if(!track)return;if(prev)prev.disabled=track.scrollLeft<=4;if(next)next.disabled=track.scrollLeft+track.clientWidth>=track.scrollWidth-4;}
if(track){if(prev)prev.addEventListener('click',function(){track.scrollBy({left:-track.clientWidth*.8,behavior:'smooth'});});if(next)next.addEventListener('click',function(){track.scrollBy({left:track.clientWidth*.8,behavior:'smooth'});});track.addEventListener('scroll',arrows,{passive:true});window.addEventListener('resize',arrows);arrows();root.querySelectorAll('[data-destination]').forEach(function(card){card.addEventListener('click',function(){destination.value=card.getAttribute('data-destination');destination.focus();var area=root.querySelector('.sfhm-search-area');if(area)area.scrollIntoView({behavior:'smooth',block:'start'});});});}
root.querySelectorAll('[data-host-register]').forEach(function(link){link.addEventListener('click',function(e){e.preventDefault();root.querySelector('#sfhm-host-note').textContent='Individual Host registration will be available in the Host onboarding phase.';});});
})();