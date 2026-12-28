/* Hostavation Global Loader Controller */
(function(){
 'use strict';
 var html=document.documentElement;
  var path=(location.pathname.replace(/\/+$/,'')||'/');
 // This controller is global: every page rendered by the Ucoz site template uses the loader.
 html.classList.add('hv-loading');
 var finished=false, fallbackTimer=null;
 function finish(){
   if(finished)return;
   finished=true;
   if(fallbackTimer)clearTimeout(fallbackTimer);
   html.classList.add('hv-loaded');
   html.classList.remove('hv-loading');
   var node=document.getElementById('hostavation-global-loader');
   if(node){node.setAttribute('aria-hidden','true');node.remove();}
 }
 window.HostavationLoader={
   ready:finish,
   fail:function(){finish()},
   isLoading:function(){return !finished}
 };
 // Pages without an explicit data-ready signal use a conservative load fallback.
 var dataReadyRoutes=['/dashboard','/properties','/reservations'];
 if(dataReadyRoutes.indexOf(path)===-1){
   var fallback=function(){fallbackTimer=setTimeout(finish,1400)};
   if(document.readyState==='complete')fallback();
   else window.addEventListener('load',fallback,{once:true});
 }
 // Never leave a user behind a permanent overlay if a page script fails.
 fallbackTimer=setTimeout(finish,20000);
})();