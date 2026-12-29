(function(){
'use strict';
var root=document.getElementById('stayflow-homes');
if(!root||root.dataset.initialized==='1')return;
root.dataset.initialized='1';document.body.classList.add('sf-homes-page');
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

/* Cinematic title typing: starts only after the page has rendered. */
(function(){
 var heading=root.querySelector('#sfhm-destinations-title');
 if(!heading||window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 var original=heading.textContent.trim();
 heading.textContent='';
 var typed=document.createElement('span');typed.className='sfhm-typed-word';heading.appendChild(typed);
 var caret=document.createElement('span');caret.className='sfhm-type-caret';caret.setAttribute('aria-hidden','true');heading.appendChild(caret);
 var index=0;
 function startTyping(){window.setTimeout(function typeNext(){
  if(index>=original.length){window.setTimeout(function(){caret.remove();},1100);return;}
  typed.textContent+=original.charAt(index++);
  window.setTimeout(typeNext,58);
 },650);}
 if(document.readyState==='complete')startTyping();else window.addEventListener('load',startTyping,{once:true});
})();


/* Observe live Homes listing cards, including cards injected later by the marketplace feed. */
(function(){
 var list=root.querySelector('#sfhm-listing-results');
 if(!list)return;
 var sequence=0,observer=null,started=false;
 function revealCard(card){
  if(card.dataset.sfhmMotionBound==='1')return;
  card.dataset.sfhmMotionBound='1';
  card.classList.add('sfhm-card-pending');
  if(!observer){card.classList.add('sfhm-card-entered');card.classList.remove('sfhm-card-pending');return;}
  observer.observe(card);
 }
 function start(){
  if(started)return;started=true;
  if('IntersectionObserver' in window){
   observer=new IntersectionObserver(function(entries){
    entries.forEach(function(entry){
     if(!entry.isIntersecting)return;
     var card=entry.target,delay=(sequence++%6)*95;
     window.setTimeout(function(){
      card.classList.add('sfhm-card-entered');
      card.classList.remove('sfhm-card-pending');
     },delay);
     observer.unobserve(card);
    });
   },{root:null,threshold:.12});
  }
  list.querySelectorAll('.hv-market-card').forEach(revealCard);
  if('MutationObserver' in window){
   var mutations=new MutationObserver(function(records){
    records.forEach(function(record){
     record.addedNodes.forEach(function(node){
      if(node.nodeType!==1)return;
      if(node.matches&&node.matches('.hv-market-card'))revealCard(node);
      if(node.querySelectorAll)node.querySelectorAll('.hv-market-card').forEach(revealCard);
     });
    });
   });
   mutations.observe(list,{childList:true,subtree:true});
  }
 }
 if(root.classList.contains('sfhm-page-ready'))start();
 else root.addEventListener('sfhm:page-ready',start,{once:true});
})();

/* Wait for full page load before starting any entrance choreography. */
(function(){
 function activate(){
  window.setTimeout(function(){
   root.classList.add('sfhm-page-ready');
   root.dispatchEvent(new Event('sfhm:page-ready'));
   var cards=root.querySelectorAll('.sfhm-destination-card');
   if(!cards.length)return;
   if(!('IntersectionObserver' in window)){cards.forEach(function(card,i){window.setTimeout(function(){card.classList.add('is-visible');},Math.min(i%6,5)*110);});return;}
   var observer=new IntersectionObserver(function(entries){
    entries.forEach(function(entry){
     if(!entry.isIntersecting)return;
     var card=entry.target,index=Array.prototype.indexOf.call(cards,card);
     window.setTimeout(function(){card.classList.add('is-visible');},Math.min(index%6,5)*110);
     observer.unobserve(card);
    });
   },{root:null,threshold:.12});
   cards.forEach(function(card){observer.observe(card);});
  },280);
 }
 if(document.readyState==='complete')activate();else window.addEventListener('load',activate,{once:true});
})();

})();