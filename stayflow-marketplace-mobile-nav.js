(function(){
  'use strict';

  var NAV_ID='hv-market-mobile-bottom-nav';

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
        '<a href="/login">'+
          '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"></circle><path d="M4 21a8 8 0 0 1 16 0"></path></svg>'+
          '<span>Login</span></a>';
    }

    if(nav.parentNode!==document.body)document.body.appendChild(nav);
    document.body.classList.add('hv-market-mobile-nav-active');
    return true;
  }

  function boot(){
    if(!ensureNavigation())return;
    if(window.HostavationMarketplaceMobileNavInitialized)return;
    window.HostavationMarketplaceMobileNavInitialized=true;

    /* Restore the nav if another page script removes or replaces body content. */
    if(window.MutationObserver){
      var observer=new MutationObserver(function(){
        ensureNavigation();
      });
      observer.observe(document.body,{childList:true,subtree:true});
      window.HostavationMarketplaceMobileNavObserver=observer;
    }
  }

  if(document.readyState==='loading'){
    document.addEventListener('DOMContentLoaded',boot,{once:true});
  }else{
    boot();
  }
})();