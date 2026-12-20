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
  var authClient=null,authSession=null;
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
  async function updateBecomeHostVisibility(session){
   var becomeHost=topbar.querySelector('.hv-become-host');
   if(!becomeHost)return;
   becomeHost.hidden=false;
   becomeHost.style.display='';
   if(!session||!session.user)return;
   var userId=session.user.id,isHost=false;
   try{
    var signupResult=await authClient.from('account_signup_requests')
     .select('account_type,status').eq('user_id',userId).maybeSingle();
    if(!signupResult.error&&signupResult.data){
     isHost=signupResult.data.account_type==='individual_host'&&signupResult.data.status==='registered';
    }
    if(!isHost){
     var profileResult=await authClient.from('profiles')
      .select('is_host').eq('id',userId).maybeSingle();
     if(!profileResult.error&&profileResult.data)isHost=profileResult.data.is_host===true;
    }
   }catch(err){console.warn('Host account status could not be checked',err);}
   if(isHost){becomeHost.hidden=true;becomeHost.style.display='none';}
  }
  function renderProfile(){
   if(!authSession){showAuth();return;}
   var user=authSession.user||{},meta=user.user_metadata||{};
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
    updateBecomeHostVisibility(authSession);
    authClient.auth.onAuthStateChange(function(_event,session){
     authSession=session;
     updateBecomeHostVisibility(session);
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