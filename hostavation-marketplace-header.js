(function(){
 'use strict';
 if(window.__hostavationGlobalHeaderInit)return;
 window.__hostavationGlobalHeaderInit=true;
 function initializeSharedHeader(){
 /* Profile, hamburger and authentication state for the shared marketplace header. */
 var topbar=document.querySelector('[data-hv-topbar]');
 if(topbar){
  var currentPath=window.location.pathname.replace(/\/+$/,'')||'/';
  /* Detect dark or image-backed content under the logo and adapt contrast as the page scrolls. */
  function updateLogoContrast(){
   if(!topbar)return;
   var brand=topbar.querySelector('.hv-brand');
   if(!brand)return;
   var rect=brand.getBoundingClientRect();
   /* Inspect the exact pixels behind the logo itself. This follows the page
      background as a sticky header moves over different sections. */
   var samples=[
    [rect.left+rect.width*.22,rect.top+rect.height*.5],
    [rect.left+rect.width*.5,rect.top+rect.height*.5],
    [rect.left+rect.width*.78,rect.top+rect.height*.5]
   ];
   var oldPointerEvents=topbar.style.pointerEvents;
   topbar.style.pointerEvents='none';
   var invert=false,lightBackground=false;
   function inspect(node,pseudo){
    if(!node)return 0;
    var style=window.getComputedStyle(node,pseudo||null);
    var bgImage=style.backgroundImage;
    if(bgImage&&bgImage!=='none'&&/url\(|gradient\(/i.test(bgImage))return 1;
    var match=style.backgroundColor&&style.backgroundColor.match(/rgba?\(([^)]+)\)/i);
    if(match){
     var parts=match[1].split(',').map(function(v){return parseFloat(v.trim());});
     if(parts.length>=3&&(parts.length<4||parts[3]>.08)){
      var lum=.2126*parts[0]+.7152*parts[1]+.0722*parts[2];
      if(lum<142)return 1;
      if(lum>205)return 2;
     }
    }
    return 0;
   }
   for(var i=0;i<samples.length;i++){
    var x=Math.max(1,Math.min(window.innerWidth-2,samples[i][0]));
    var y=Math.max(1,Math.min(window.innerHeight-2,samples[i][1]));
    var node=document.elementFromPoint(x,y),depth=0;
    while(node&&node!==document.documentElement&&depth++<14){
     if(node===topbar)break;
     var tag=String(node.tagName||'').toUpperCase();
     var state=(tag==='IMG'||tag==='VIDEO'||tag==='CANVAS')?1:inspect(node)||inspect(node,'::before')||inspect(node,'::after');
     if(state===1){invert=true;break;}
     if(state===2){lightBackground=true;break;}
     node=node.parentElement;
    }
    if(invert)break;
   }
   topbar.style.pointerEvents=oldPointerEvents;
   topbar.classList.toggle('hv-logo-invert',invert&&!lightBackground);
  }
  var logoContrastQueued=false;
  function queueLogoContrast(){
   if(logoContrastQueued)return;
   logoContrastQueued=true;
   window.requestAnimationFrame(function(){logoContrastQueued=false;updateLogoContrast();});
  }
  window.addEventListener('scroll',queueLogoContrast,{passive:true});
  window.addEventListener('resize',queueLogoContrast);
  window.addEventListener('load',queueLogoContrast,{once:true});
  queueLogoContrast();
  /* Ucoz public routes can expose a friendly URL while the shared nav keeps
     the canonical /index/0-XX destination. Treat both as the same page. */
  var routeAliases={
   '/homes':['/homes','/index/0-21'],
   '/':['/','/index/0-1']
  };
  var activeRoute=currentPath;
  Object.keys(routeAliases).some(function(route){
   if(routeAliases[route].indexOf(currentPath)!==-1){activeRoute=route;return true;}
   return false;
  });
  topbar.querySelectorAll('.hv-primary-nav .hv-nav-link[href]').forEach(function(link){
   var linkPath=new URL(link.href,window.location.origin).pathname.replace(/\/+$/,'')||'/';
   var linkRoute=linkPath;
   Object.keys(routeAliases).some(function(route){
    if(routeAliases[route].indexOf(linkPath)!==-1){linkRoute=route;return true;}
    return false;
   });
   var active=linkRoute===activeRoute;
   link.classList.toggle('is-active',active);
   if(active)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');
  });
 }
 if(topbar&&!topbar.dataset.bound){
  topbar.dataset.bound='1';
  var menuBtn=topbar.querySelector('.hv-menu-trigger'),profileBtn=topbar.querySelector('.hv-profile-trigger');
  var menuPanel=topbar.querySelector('.hv-menu-panel'),profilePanel=topbar.querySelector('.hv-profile-panel');
  var authBackdrop=topbar.querySelector('.hv-auth-backdrop');
  var authClient=null,authSession=null,accountFlags={guest:false,host:false,saas:false,activeWorkspace:null};
  function closeTopbarPanels(){
   if(menuPanel)menuPanel.hidden=true;if(profilePanel)profilePanel.hidden=true;
   if(menuBtn)menuBtn.setAttribute('aria-expanded','false');
   if(profileBtn)profileBtn.setAttribute('aria-expanded','false');
  }
  if(menuBtn)menuBtn.addEventListener('click',function(){
   var open=menuPanel.hidden;closeTopbarPanels();menuPanel.hidden=!open;menuBtn.setAttribute('aria-expanded',open?'true':'false');
  });
  function showAuth(){
   closeTopbarPanels();
   var guestPanel=topbar.querySelector('[data-profile-guest]');
   var authenticatedPanel=topbar.querySelector('[data-profile-authenticated]');
   if(guestPanel)guestPanel.hidden=false;
   if(authenticatedPanel)authenticatedPanel.hidden=true;
   profilePanel.hidden=false;
   profileBtn.setAttribute('aria-expanded','true');
  }
  function hideAuth(){authBackdrop.hidden=true;document.body.style.overflow='';}
  var closeAuth=topbar.querySelector('.hv-auth-close');if(closeAuth)closeAuth.addEventListener('click',hideAuth);
  if(authBackdrop)authBackdrop.addEventListener('click',function(e){if(e.target===authBackdrop)hideAuth();});
  document.addEventListener('keydown',function(e){if(e.key==='Escape'){closeTopbarPanels();if(authBackdrop&&!authBackdrop.hidden)hideAuth();}});
  async function resolveAccountTypes(session){
   var flags={guest:false,host:false,saas:false,activeWorkspace:null};
   if(!session||!session.user)return flags;
   try{
    var context=await authClient.rpc('hv_get_workspace_context');
    if(context.error)throw context.error;
    var data=context.data||{};
    flags.guest=data.is_guest===true;
    flags.host=data.is_host===true;
    flags.saas=data.has_saas_access===true||data.is_individual_saas===true||((data.available_workspaces||[]).indexOf('saas')!==-1);
    flags.activeWorkspace=data.active_workspace||null;
    if(flags.saas)flags.host=false;
   }catch(e){console.warn('Authoritative workspace context lookup failed',e);}
   return flags;
  }
  function applyAccountMenu(flags,session){
   var signed=!!(session&&session.user),active=flags.activeWorkspace||null;
   var isGuest=active==='guest',isHost=active==='host',isSaas=active==='saas';
   var saasNav=topbar.querySelector('.hv-saas-link');
   if(saasNav)saasNav.hidden=!(signed&&isSaas);
   var become=topbar.querySelector('[data-menu-become-host]'),login=topbar.querySelector('[data-menu-login]'),divider=topbar.querySelector('[data-menu-auth-divider]'),roleLinks=topbar.querySelector('[data-menu-role-links]');
   if(become)become.hidden=signed&&(flags.host||flags.saas);
   if(login)login.hidden=signed;
   if(divider)divider.hidden=signed;
   if(roleLinks)roleLinks.hidden=!signed;
   var roleVisibility={guest:isGuest,host:isHost,saas:isSaas};
   Object.keys(roleVisibility).forEach(function(role){
    var visible=!!(signed&&roleVisibility[role]);
    var menuLink=topbar.querySelector('[data-role-'+role+']');
    if(menuLink)menuLink.hidden=!visible;
    var profileLink=topbar.querySelector(role==='guest'?'[data-profile-guest-dashboard]':'[data-profile-'+role+']');
    if(profileLink)profileLink.hidden=!visible;
   });
   var switchGuest=topbar.querySelector('[data-profile-switch-guest]');
   var switchHost=topbar.querySelector('[data-profile-switch-host]');
   if(switchGuest){switchGuest.hidden=!(signed&&(isHost||isSaas)&&!isGuest);switchGuest.href='/index/0-24';}
   if(switchHost){
    var canReturnToSaas=!!(signed&&isGuest&&flags.saas);
    var canSwitchToHosting=!!(signed&&isGuest&&flags.host&&!flags.saas);
    switchHost.hidden=!(canReturnToSaas||canSwitchToHosting);
    switchHost.href=canReturnToSaas?'/dashboard':'/host-dashboard';
    switchHost.textContent=canReturnToSaas?'Switch to Host':'Switch to Host Mode';
    switchHost.setAttribute('aria-label',canReturnToSaas?'Switch to Host':'Switch to Host Mode');
   }
  }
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
    try{
     var provision=await authClient.rpc('hv_ensure_guest_identity');if(provision.error)throw provision.error;
     var workspace=await authClient.rpc('hv_set_active_workspace',{p_workspace:'guest'});if(workspace.error)throw workspace.error;
     window.location.href=(workspace.data&&workspace.data.active_route)||target;
    }
    catch(error){console.error('Guest identity provisioning failed:',error);link.removeAttribute('aria-busy');link.style.pointerEvents='';showAccountActionMessage(error.message||'Unable to activate Guest Mode. Please try again.');}
   });
  });
  topbar.querySelectorAll('[data-profile-switch-host]').forEach(function(link){
   link.addEventListener('click',async function(event){
    if(!authClient||!authSession||!authSession.user||(!accountFlags.host&&!accountFlags.saas))return;
    event.preventDefault();link.setAttribute('aria-busy','true');
    try{
     var targetWorkspace=accountFlags.saas?'saas':'host';
     var fallbackRoute=targetWorkspace==='saas'?'/dashboard':'/host-dashboard';
     var workspace=await authClient.rpc('hv_set_active_workspace',{p_workspace:targetWorkspace});
     if(workspace.error)throw workspace.error;
     window.location.href=(workspace.data&&workspace.data.active_route)||fallbackRoute;
    }
    catch(error){console.error('Workspace return failed:',error);link.removeAttribute('aria-busy');showAccountActionMessage(error.message||'Unable to return to your workspace.');}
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
   var guestPanel=topbar.querySelector('[data-profile-guest]');
   var authenticatedPanel=topbar.querySelector('[data-profile-authenticated]');
   if(guestPanel)guestPanel.hidden=true;
   if(authenticatedPanel)authenticatedPanel.hidden=false;
   var user=authSession.user||{},meta=user.user_metadata||{};applyAccountMenu(accountFlags,authSession);
   var name=meta.full_name||meta.name||meta.first_name||'Your account';
   var nameEl=topbar.querySelector('.hv-profile-name'),emailEl=topbar.querySelector('.hv-profile-email');
   if(nameEl)nameEl.textContent=name;if(emailEl)emailEl.textContent=user.email||'';
   var avatarImg=topbar.querySelector('.hv-profile-avatar-image'),avatarLetter=topbar.querySelector('.hv-profile-avatar-letter');
   if(avatarImg&&avatarLetter){if(meta.avatar_url){avatarImg.src=meta.avatar_url;avatarImg.hidden=false;avatarLetter.hidden=true;}else{avatarImg.removeAttribute('src');avatarImg.hidden=true;avatarLetter.hidden=false;avatarLetter.textContent=name.charAt(0).toUpperCase();}}
   closeTopbarPanels();profilePanel.hidden=false;profileBtn.setAttribute('aria-expanded','true');
  }
  if(profileBtn)profileBtn.addEventListener('click',async function(event){
   event.preventDefault();
   event.stopPropagation();
   /* Clicking the profile trigger a second time closes the open panel. */
   if(profilePanel&&!profilePanel.hidden){
    closeTopbarPanels();
    return;
   }
   /* Refresh the persisted Supabase session before opening the profile. */
   try{
    if(authClient){
     var latest=await authClient.auth.getSession();
     authSession=latest.data&&latest.data.session||null;
     accountFlags=await resolveAccountTypes(authSession);
    }
   }catch(refreshError){console.warn('Profile session refresh failed',refreshError);}
   renderProfile();
  });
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
    if(window.StayFlowSupabase&&window.StayFlowSupabase.auth){
     authClient=window.StayFlowSupabase;
    }else if(window.StayFlowClientPromise){
     return window.StayFlowClientPromise.then(function(client){authClient=client;window.StayFlowSupabase=client;return authClient.auth.getSession();});
    }else{
     authClient=window.supabase.createClient(project,key,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
     window.StayFlowSupabase=authClient;
     window.StayFlowClientPromise=Promise.resolve(authClient);
    }
    return authClient.auth.getSession();
   }).then(function(result){
    authSession=result.data.session;
    return resolveAccountTypes(authSession).then(function(flags){accountFlags=flags;applyAccountMenu(flags,authSession);}).then(function(){
     authClient.auth.onAuthStateChange(function(_event,session){
      authSession=session;
      resolveAccountTypes(session).then(function(flags){
       accountFlags=flags;applyAccountMenu(flags,session);
       if(profilePanel&&!profilePanel.hidden)renderProfile();
      });
     });
    });
   }).catch(function(err){console.warn('Profile status could not be loaded',err);});
  }
  loadTopbarAuth();
  document.addEventListener('click',function(e){if(!topbar.contains(e.target))closeTopbarPanels();});
 }
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',initializeSharedHeader,{once:true});
 else initializeSharedHeader();

})();
