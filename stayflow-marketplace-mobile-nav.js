(function(){
  'use strict';

  var NAV_ID='hv-market-mobile-bottom-nav';
  var PROJECT_URL='https://lgqqdtbctaabhvokztmh.supabase.co';
  var PUBLISHABLE_KEY='sb_publishable_nPws8wXK9aHSvI9b2oHl6Q_6yGLpFkh';
  var authClient=null;
  var authSubscription=null;

  function ensureNavigation(){
    var root=document.getElementById('stayflow-home')||document.getElementById('stayflow-homes');
    if(!root||!document.body)return false;

    var nav=document.getElementById(NAV_ID);
    if(!nav){
      nav=document.createElement('nav');
      nav.id=NAV_ID;
      nav.className='hv-market-mobile-bottom-nav';
      nav.setAttribute('aria-label','Marketplace navigation');
      nav.innerHTML=
        '<a class="is-active" href="/index/0-21" aria-current="page">'+
          '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"></circle><path d="m16 16 5 5"></path></svg>'+
          '<span>Explore</span></a>'+
        '<a href="/guest-dashboard?view=saved">'+
          '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.8 8.8c0 5.1-8.8 11-8.8 11s-8.8-5.9-8.8-11A4.8 4.8 0 0 1 12 6.2a4.8 4.8 0 0 1 8.8 2.6Z"></path></svg>'+
          '<span>Wishlist</span></a>'+
        '<a href="/login" data-auth-nav-link>'+
          '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"></circle><path d="M4 21a8 8 0 0 1 16 0"></path></svg>'+
          '<span data-auth-nav-label>Login</span></a>';
    }

    if(nav.parentNode!==document.body)document.body.appendChild(nav);
    document.body.classList.add('hv-market-mobile-nav-active');
    return true;
  }

  function getAuthClient(){
    if(window.StayFlowSupabase&&window.StayFlowSupabase.auth){
      return Promise.resolve(window.StayFlowSupabase);
    }
    if(window.StayFlowClientPromise){
      return window.StayFlowClientPromise.then(function(client){
        if(client&&client.auth)return client;
        throw new Error('Shared authentication client is unavailable.');
      });
    }
    if(window.__hvMarketNavClientPromise)return window.__hvMarketNavClientPromise;

    window.__hvMarketNavClientPromise=new Promise(function(resolve,reject){
      function create(){
        try{
          if(window.StayFlowSupabase&&window.StayFlowSupabase.auth){resolve(window.StayFlowSupabase);return;}
          var client=window.supabase.createClient(PROJECT_URL,PUBLISHABLE_KEY,{
            auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}
          });
          window.StayFlowSupabase=client;
          resolve(client);
        }catch(error){reject(error);}
      }
      if(window.supabase&&window.supabase.createClient){create();return;}
      var script=document.createElement('script');
      script.src='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2';
      script.onload=create;
      script.onerror=function(){reject(new Error('Could not load authentication service.'));};
      document.head.appendChild(script);
    }).catch(function(error){
      window.__hvMarketNavClientPromise=null;
      throw error;
    });
    return window.__hvMarketNavClientPromise;
  }

  function setAccountLink(type){
    var link=document.querySelector('#'+NAV_ID+' [data-auth-nav-link]');
    var label=document.querySelector('#'+NAV_ID+' [data-auth-nav-label]');
    if(!link||!label)return;
    if(type==='guest'){
      link.href='/guest-dashboard';
      label.textContent='Profile';
      link.setAttribute('aria-label','Profile');
    }else if(type==='host'){
      link.href='/host-dashboard';
      label.textContent='Profile';
      link.setAttribute('aria-label','Profile');
    }else if(type==='saas'){
      link.href='/dashboard';
      label.textContent='Profile';
      link.setAttribute('aria-label','Profile');
    }else if(type==='platform_admin'){
      link.href='/platform-management';
      label.textContent='Profile';
      link.setAttribute('aria-label','Profile');
    }else{
      link.href='/login';
      label.textContent='Login';
      link.setAttribute('aria-label','Login');
    }
  }

  async function resolveAccountType(client,session){
    if(!session||!session.user)return 'anonymous';
    var uid=session.user.id;

    var profileResult=await client.from('profiles')
      .select('company_id,role,is_active,is_super_admin,is_platform_admin')
      .eq('id',uid).maybeSingle();
    if(!profileResult.error&&profileResult.data){
      var p=profileResult.data;
      if(p.is_active===true&&(p.is_platform_admin===true||p.role==='platform_admin'))return 'platform_admin';
      if(p.is_active===true&&p.company_id&&['owner','admin','employee','super_admin'].indexOf(p.role)!==-1)return 'saas';
    }

    var signup=await client.from('account_signup_requests')
      .select('account_type,status').eq('user_id',uid).maybeSingle();
    if(!signup.error&&signup.data&&signup.data.status==='registered'){
      if(signup.data.account_type==='guest')return 'guest';
      if(signup.data.account_type==='individual_host')return 'host';
    }

    var host=await client.from('marketplace_host_accounts')
      .select('status').eq('user_id',uid).maybeSingle();
    if(!host.error&&host.data&&host.data.status==='active')return 'host';

    return 'anonymous';
  }

  function refreshFromSession(session){
    resolveAccountType(authClient,session).then(function(type){
      setAccountLink(type);
    }).catch(function(error){
      console.warn('Marketplace mobile navigation account state:',error);
      setAccountLink('anonymous');
    });
  }

  function initAuthNavigation(){
    getAuthClient().then(async function(client){
      authClient=client;
      var result=await client.auth.getSession();
      refreshFromSession(result&&result.data?result.data.session:null);

      if(authSubscription&&authSubscription.unsubscribe)authSubscription.unsubscribe();
      var subscription=client.auth.onAuthStateChange(function(_event,session){
        // Defer database reads outside the auth callback to avoid blocking Supabase auth.
        Promise.resolve().then(function(){refreshFromSession(session);});
      });
      authSubscription=subscription&&subscription.data?subscription.data.subscription:null;
    }).catch(function(error){
      console.warn('Marketplace mobile navigation auth initialization:',error);
      setAccountLink('anonymous');
    });
  }

  function boot(){
    if(!ensureNavigation())return;
    if(!window.HostavationMarketplaceMobileNavInitialized){
      window.HostavationMarketplaceMobileNavInitialized=true;
      if(window.MutationObserver){
        var observer=new MutationObserver(function(){ensureNavigation();});
        observer.observe(document.body,{childList:true,subtree:true});
        window.HostavationMarketplaceMobileNavObserver=observer;
      }
      initAuthNavigation();
    }
  }

  if(document.readyState==='loading'){
    document.addEventListener('DOMContentLoaded',boot,{once:true});
  }else{
    boot();
  }
})();