(function(){
  'use strict';
  var root=document.getElementById('stayflow-homes');
  if(!root||root.dataset.initialized==='1')return;
  root.dataset.initialized='1';
  document.body.classList.add('sf-homes-page');
  var nav=root.querySelector('#sfhm-nav'),toggle=root.querySelector('.sfhm-menu-toggle');
  if(toggle&&nav)toggle.addEventListener('click',function(){var open=nav.classList.toggle('is-open');toggle.setAttribute('aria-expanded',open?'true':'false');toggle.textContent=open?'✕':'☰';});
  var checkin=root.querySelector('#sfhm-checkin'),checkout=root.querySelector('#sfhm-checkout'),destination=root.querySelector('#sfhm-destination'),message=root.querySelector('#sfhm-search-message');
  if(checkin){var today=new Date();checkin.min=today.toISOString().slice(0,10);checkin.addEventListener('change',function(){checkout.min=checkin.value;if(checkout.value&&checkout.value<checkin.value)checkout.value='';});}
  root.querySelector('#sfhm-search').addEventListener('click',function(){
    if(!destination.value.trim()){message.textContent='Enter a destination to search.';destination.focus();return;}
    if(checkin.value&&checkout.value&&checkout.value<=checkin.value){message.textContent='Check-out must be after check-in.';checkout.focus();return;}
    message.textContent='Search criteria are ready. Live listing search will be connected after the marketplace data source is implemented.';
  });

  var destinationTrack=root.querySelector('#sfhm-destination-track');
  var prevDest=root.querySelector('#sfhm-dest-prev'),nextDest=root.querySelector('#sfhm-dest-next');
  function updateDestinationArrows(){
    if(!destinationTrack)return;
    if(prevDest)prevDest.disabled=destinationTrack.scrollLeft<=4;
    if(nextDest)nextDest.disabled=destinationTrack.scrollLeft+destinationTrack.clientWidth>=destinationTrack.scrollWidth-4;
  }
  if(destinationTrack){
    if(prevDest)prevDest.addEventListener('click',function(){destinationTrack.scrollBy({left:-destinationTrack.clientWidth*.8,behavior:'smooth'});});
    if(nextDest)nextDest.addEventListener('click',function(){destinationTrack.scrollBy({left:destinationTrack.clientWidth*.8,behavior:'smooth'});});
    destinationTrack.addEventListener('scroll',updateDestinationArrows,{passive:true});
    window.addEventListener('resize',updateDestinationArrows);
    updateDestinationArrows();
    root.querySelectorAll('[data-destination]').forEach(function(card){
      card.addEventListener('click',function(){
        var place=card.getAttribute('data-destination');
        if(destination){destination.value=place;destination.focus();}
        if(message)message.textContent=place+' selected. Add your dates and guests, then search.';
        var searchArea=root.querySelector('.sfhm-search-area');
        if(searchArea)searchArea.scrollIntoView({behavior:'smooth',block:'start'});
      });
    });
  }

  root.querySelectorAll('[data-category]').forEach(function(btn){btn.addEventListener('click',function(){root.querySelectorAll('[data-category]').forEach(function(x){x.classList.remove('is-selected');});btn.classList.add('is-selected');});});
  root.querySelectorAll('[data-quick-filter]').forEach(function(btn){btn.addEventListener('click',function(){btn.classList.toggle('is-selected');});});
  var empty=root.querySelector('#sfhm-empty-state'),map=root.querySelector('#sfhm-map-placeholder'),results=root.querySelector('#sfhm-listing-results');
  root.querySelectorAll('[data-view]').forEach(function(btn){btn.addEventListener('click',function(){root.querySelectorAll('[data-view]').forEach(function(x){x.classList.remove('is-active');x.setAttribute('aria-pressed','false');});btn.classList.add('is-active');btn.setAttribute('aria-pressed','true');var view=btn.getAttribute('data-view');empty.hidden=view==='map';map.hidden=view!=='map';results.hidden=true;});});
  root.querySelectorAll('[data-host-register]').forEach(function(link){link.addEventListener('click',function(e){e.preventDefault();root.querySelector('#sfhm-host-note').textContent='Individual Host registration and Add a Listing will be connected in the Host onboarding phase.';});});
})();