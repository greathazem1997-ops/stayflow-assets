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
})();