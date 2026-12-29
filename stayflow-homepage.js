(function () {
 "use strict";
 if (window.__stayflowHomeInit) return;
 window.__stayflowHomeInit = true;

 var root = document.getElementById("stayflow-home");
 if (!root) return;

/* Cinematic hero intro: typing effect and staged copy reveal. */
(function(){
 var hero=root.querySelector('.sfh-hero-cinematic');
 var title=hero&&hero.querySelector('[data-sfh-typewriter]');
 if(!hero||!title||title.dataset.typed==='1')return;
 title.dataset.typed='1';
 var target='A world of places to discover.';
 var output=title.querySelector('.sfh-typewriter-text');
 var reduce=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
 function reveal(){hero.classList.add('is-hero-ready');}
 if(reduce){output.textContent=target;reveal();return;}
 output.textContent='';
 var i=0;
 function beginTyping(){
  window.setTimeout(function typeNext(){
   if(i<target.length){output.textContent+=target.charAt(i++);window.setTimeout(typeNext,target.charAt(i-1)===' '?115:58);}
   else{window.setTimeout(reveal,260);}
  },650);
 }
 if(document.readyState==='complete'){window.setTimeout(beginTyping,350);}
 else{window.addEventListener('load',function(){window.setTimeout(beginTyping,350);},{once:true});}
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
