(function(){
'use strict';
var root=document.getElementById('ha-auth-page');
if(!root||root.dataset.cinematicReady==='1')return;
root.dataset.cinematicReady='1';
var visual=root.querySelector('#ha-auth-visual');
if(!visual)return;
var title=root.querySelector('#ha-scene-title');
var description=root.querySelector('#ha-scene-description');
var locationLabel=root.querySelector('.ha-scene-location');
var cards=Array.prototype.slice.call(root.querySelectorAll('.ha-scene-service'));
var reduceMotion=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
var scenes={
 stays:{title:'Arrive somewhere extraordinary.',description:'Discover remarkable stays, thoughtful spaces and moments worth remembering.',location:'MEDITERRANEAN COAST',image:'https://images.unsplash.com/photo-1571896349842-33c89424de2d?auto=format&fit=crop&w=2400&q=92'},
 manage:{title:'Every detail, beautifully managed.',description:'Bring your properties, teams and hospitality operations together in one calm workspace.',location:'THE PRIVATE RESIDENCE',image:'https://images.unsplash.com/photo-1600210492486-724fe5c67fb0?auto=format&fit=crop&w=2400&q=92'},
 experiences:{title:'Make room for the remarkable.',description:'Give every guest access to local discoveries, curated activities and memorable experiences.',location:'A WORLD TO DISCOVER',image:'https://images.unsplash.com/photo-1510414842594-a61c69b5ae57?auto=format&fit=crop&w=2400&q=92'},
 trips:{title:'The journey is part of the stay.',description:'Explore destinations and create seamless journeys from arrival to the last goodbye.',location:'BEYOND THE HORIZON',image:'https://images.unsplash.com/photo-1500375592092-40eb2168fd21?auto=format&fit=crop&w=2400&q=92'}
};
var order=['stays','manage','experiences','trips'];
var activeIndex=0,cycleTimer=null,typingTimer=null,sceneToken=0;
function typeTitle(text,token){
if(!title)return;
if(typingTimer)window.clearTimeout(typingTimer);
title.innerHTML='';
var cursor=document.createElement('span');cursor.className='ha-type-cursor';cursor.setAttribute('aria-hidden','true');
var i=0;
function tick(){
if(token!==sceneToken)return;
if(i<text.length){title.insertBefore(document.createTextNode(text.charAt(i)),cursor);i++;typingTimer=window.setTimeout(tick, text.charAt(i-1)==='.'?230:(text.charAt(i-1)===','?170:42));}
else{description.classList.add('is-visible');window.setTimeout(function(){if(cursor.parentNode)cursor.remove();},1800);}
}
title.appendChild(cursor);
if(reduceMotion){title.textContent=text;description.classList.add('is-visible');return;}
tick();
}
function activate(key,manual){
var scene=scenes[key];if(!scene)return;
sceneToken++;var token=sceneToken;activeIndex=order.indexOf(key);
visual.dataset.scene=key;
visual.classList.remove('scene-changing');void visual.offsetWidth;visual.classList.add('scene-changing');
cards.forEach(function(card){var active=card.dataset.scene===key;card.classList.toggle('is-active',active);card.setAttribute('aria-pressed',String(active));});
description.classList.remove('is-visible');
if(title){title.style.opacity='0';title.style.transform='translateY(14px)';}
window.setTimeout(function(){
if(token!==sceneToken)return;
var image=visual.querySelector('.ha-scene-image');
if(image){image.style.backgroundImage='linear-gradient(90deg,rgba(8,18,13,.62),rgba(8,18,13,.16) 52%,rgba(8,18,13,.23)),linear-gradient(0deg,rgba(8,18,13,.46),transparent 40%),url("'+scene.image+'")';}
if(locationLabel)locationLabel.textContent=scene.location;
if(title){title.style.opacity='1';title.style.transform='translateY(0)';}
typeTitle(scene.title,token);
if(description){description.textContent=scene.description;description.classList.remove('is-visible');}
window.setTimeout(function(){visual.classList.remove('scene-changing');},1500);
},reduceMotion?0:420);
if(manual)startCycle(8000);
}
function startCycle(delay){
if(cycleTimer)window.clearInterval(cycleTimer);
if(reduceMotion)return;
cycleTimer=window.setInterval(function(){activeIndex=(activeIndex+1)%order.length;activate(order[activeIndex],false);},delay||12000);
}
cards.forEach(function(card){card.addEventListener('click',function(){activate(card.dataset.scene,true);});});
if(!reduceMotion){
var frame=0,lastX=0,lastY=0;
if(window.matchMedia&&window.matchMedia('(pointer:fine)').matches){
visual.addEventListener('pointermove',function(event){
var rect=visual.getBoundingClientRect();lastX=((event.clientX-rect.left)/rect.width-.5)*2;lastY=((event.clientY-rect.top)/rect.height-.5)*2;
if(frame)return;frame=window.requestAnimationFrame(function(){visual.style.setProperty('--mx',lastX.toFixed(3));visual.style.setProperty('--my',lastY.toFixed(3));frame=0;});
});
visual.addEventListener('pointerleave',function(){visual.style.setProperty('--mx',0);visual.style.setProperty('--my',0);});
}
}
var first=scenes.stays;
if(title){title.textContent='';}
if(description){description.textContent=first.description;description.classList.remove('is-visible');}
root.classList.add('is-cinematic-ready');
window.setTimeout(function(){typeTitle(first.title,++sceneToken);},750);
startCycle(8000);
})();