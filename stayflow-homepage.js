(function () {
 "use strict";
 if (window.__stayflowHomeInit) return;
 window.__stayflowHomeInit = true;

 var root = document.getElementById("stayflow-home");
 if (!root) return;

/* Cinematic two-scene hero: typewriter copy + crossfade slideshow. */
(function(){
 var hero=root.querySelector('.sfh-hero-cinematic');
 var title=hero&&hero.querySelector('[data-sfh-typewriter]');
 var output=title&&title.querySelector('.sfh-typewriter-text');
 var images=hero?hero.querySelectorAll('.sfh-hero-image'):null;
 var sub=hero&&hero.querySelector('.sfh-hero-sub');
 var note=hero&&hero.querySelector('.sfh-hero-footnote');
 if(!hero||!title||!output||!images||images.length<2)return;
 var scenes=[
  {title:'A world of places to discover.',sub:'Thoughtfully chosen stays, open horizons and room to slow down. Discover a more considered way to travel.',note:'A calmer way to experience every destination'},
  {title:'Stay. Host. Manage. All in One Place.',sub:'Book unique stays, host your property, or manage multiple units with a professional hospitality platform built for today’s travel.',note:'One destination for stays and hospitality'}
 ];
 var index=0,timer=null,typingTimer=null,reduce=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
 function typeScene(scene){
  if(typingTimer)window.clearTimeout(typingTimer);
  output.textContent='';
  title.setAttribute('aria-label',scene.title);
  if(sub)sub.textContent=scene.sub;
  if(note){var dot=note.querySelector('.sfh-hero-footnote-dot');note.textContent='';if(dot)note.appendChild(dot);note.appendChild(document.createTextNode(' '+scene.note));}
  if(reduce){output.textContent=scene.title;return;}
  var i=0;
  function tick(){if(i<scene.title.length){output.textContent+=scene.title.charAt(i++);typingTimer=window.setTimeout(tick,scene.title.charAt(i-1)===' '?95:48);}}
  typingTimer=window.setTimeout(tick,180);
 }
 function setScene(next){
  index=next%scenes.length;
  hero.classList.toggle('is-hero-scene-two',index===1);
  hero.classList.remove('is-hero-ready');
  typeScene(scenes[index]);
  window.setTimeout(function(){hero.classList.add('is-hero-ready');},120);
 }
 function start(){if(reduce||document.hidden||timer)return;timer=window.setInterval(function(){setScene(index+1);},8500);}
 function stop(){if(timer){window.clearInterval(timer);timer=null;}}
 typeScene(scenes[0]);
 function intro(){window.setTimeout(function(){hero.classList.add('is-hero-ready');start();},500);}
 if(document.readyState==='complete')intro();else window.addEventListener('load',intro,{once:true});
 document.addEventListener('visibilitychange',function(){if(document.hidden)stop();else start();});
 if(reduce)hero.classList.add('is-hero-ready');
})();
 
document.body.classList.add("sf-home-page");


/* Mobile navigation toggle */
var menuToggle = root.querySelector(".sfh-topbar-toggle");
var mainNav = root.querySelector("#sfh-main-nav");

if (menuToggle && mainNav) {
 menuToggle.addEventListener("click", function () {
 var isOpen = mainNav.classList.toggle("is-open");
 menuToggle.setAttribute("aria-expanded", isOpen ? "true" : "false");
 menuToggle.setAttribute(
 "aria-label",
 isOpen ? "Close navigation menu" : "Open navigation menu"
 );
 });
}


 /* Smooth in-page scroll for CTA buttons */
 root.addEventListener("click", function (e) {
 var link = e.target.closest ? e.target.closest("[data-sfh-scroll]") : null;
 if (!link) return;
 var target = document.querySelector(link.getAttribute("href"));
 if (!target) return;
 e.preventDefault();
 target.scrollIntoView({ behavior: "smooth", block: "start" });
 });

 /* Expand/collapse the compact search bar on mobile. */
 var searchWrap = root.querySelector(".sfh-search-wrap");
 var searchOpen = root.querySelector("#sfh-search-open");
 var searchClose = root.querySelector("#sfh-search-close");
 function setSearchOpen(open) {
  if (!searchWrap || !searchOpen) return;
  searchWrap.classList.toggle("is-expanded", !!open);
  searchOpen.setAttribute("aria-expanded", open ? "true" : "false");
 }
 if (searchOpen) searchOpen.addEventListener("click", function(){ setSearchOpen(true); });
 if (searchClose) searchClose.addEventListener("click", function(){ setSearchOpen(false); });

 /* Homepage date picker matching the Homes calendar UI. */
 var homeCal=root.querySelector("#sfh-home-calendar"),homeCi=root.querySelector("#sfh-checkin"),homeCo=root.querySelector("#sfh-checkout"),homeMonth=new Date(new Date().getFullYear(),new Date().getMonth(),1),homePhase="checkin";
 function homeISO(d){return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");}
 function homeLabel(v){if(!v)return "Select date";var p=v.split("-");return new Date(+p[0],+p[1]-1,+p[2]).toLocaleDateString(undefined,{day:"numeric",month:"short",year:"numeric"});}
 function homeRefresh(){root.querySelector('[data-sfh-date="checkin"]').textContent=homeLabel(homeCi.value);root.querySelector('[data-sfh-date="checkout"]').textContent=homeLabel(homeCo.value);}
 function homePaint(){if(!homeCal)return;var y=homeMonth.getFullYear(),m=homeMonth.getMonth(),first=new Date(y,m,1),last=new Date(y,m+1,0),today=homeISO(new Date()),start=homeCi.value,end=homeCo.value;homeCal.querySelector(".sfh-home-cal-month").textContent=homeMonth.toLocaleDateString(undefined,{month:"long",year:"numeric"});var out="";for(var i=0;i<first.getDay();i++)out+='<span class="sfh-home-cal-empty"></span>';for(var n=1;n<=last.getDate();n++){var key=homeISO(new Date(y,m,n)),disabled=key<today||(homePhase==="checkout"&&start&&key<=start),selected=key===start||key===end,between=start&&end&&key>start&&key<end;out+='<button type="button" class="sfh-home-cal-day'+(selected?' is-selected':'')+(between?' is-between':'')+'" data-home-date="'+key+'" '+(disabled?'disabled':'')+'>'+n+'</button>';}homeCal.querySelector(".sfh-home-cal-days").innerHTML=out;homeCal.querySelector("[data-home-cal-prev]").disabled=y===new Date().getFullYear()&&m<=new Date().getMonth();}
 root.querySelectorAll("[data-sfh-date]").forEach(function(btn){btn.addEventListener("click",function(){homePhase=btn.getAttribute("data-sfh-date");homeCal.classList.add("is-open");homePaint();});});
 if(homeCal){homeCal.addEventListener("click",function(e){var day=e.target.closest("[data-home-date]");if(day&&!day.disabled){var value=day.getAttribute("data-home-date");if(homePhase==="checkin"){homeCi.value=value;homeCo.value="";homePhase="checkout";}else{homeCo.value=value;homePhase="checkin";homeCal.classList.remove("is-open");}homeRefresh();homePaint();return;}if(e.target.closest("[data-home-cal-prev]")){homeMonth=new Date(homeMonth.getFullYear(),homeMonth.getMonth()-1,1);homePaint();}if(e.target.closest("[data-home-cal-next]")){homeMonth=new Date(homeMonth.getFullYear(),homeMonth.getMonth()+1,1);homePaint();}});}
 homePaint();
 
 /* Search widget: validates input and reports honestly that the
 marketplace search is not live yet. No fake results. */
 var form = document.getElementById("sfh-search-form");
 var msg = document.getElementById("sfh-search-msg");

 function show(kind, text) {
 if (!msg) return;
 msg.className = "sfh-search-msg " + (kind === "error" ? "is-error" : "is-info");
 msg.textContent = text;
 }

 if (form) {
 form.addEventListener("submit", function (e) {
 e.preventDefault();
 var dest = document.getElementById("sfh-destination");
 var ci = document.getElementById("sfh-checkin");
 var co = document.getElementById("sfh-checkout");

 if (!dest || !dest.value.trim()) {
 show("error", "Please enter a destination to search.");
 if (dest) dest.focus();
 return;
 }
 if (ci && co && ci.value && co.value && co.value < ci.value) {
 show("error", "Check-out must be on or after check-in. Please adjust your dates.");
 if (co) co.focus();
 return;
 }
 show("info",
 "Thanks! Marketplace search opens with our first live listings. " +
 "Your criteria are noted — destination: " + dest.value.trim() +
 (ci && ci.value ? ", check-in: " + ci.value : "") +
 (co && co.value ? ", check-out: " + co.value : "") + ".");
 });
 }
})();
