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
var scenes={
 stays:{title:'Arrive somewhere<br><em>extraordinary.</em>',description:'Discover remarkable stays, thoughtful spaces and moments worth remembering.',location:'MEDITERRANEAN COAST',image:'https://images.unsplash.com/photo-1571896349842-33c89424de2d?auto=format&fit=crop&w=2200&q=90'},
 manage:{title:'Every detail,<br><em>beautifully managed.</em>',description:'Bring your properties, teams and hospitality operations together in one calm workspace.',location:'THE PRIVATE RESIDENCE',image:'https://images.unsplash.com/photo-1600210492486-724fe5c67fb0?auto=format&fit=crop&w=2200&q=90'},
 experiences:{title:'Make room for<br><em>the remarkable.</em>',description:'Give every guest access to local discoveries, curated activities and memorable experiences.',location:'A WORLD TO DISCOVER',image:'https://images.unsplash.com/photo-1510414842594-a61c69b5ae57?auto=format&fit=crop&w=2200&q=90'},
 trips:{title:'The journey is<br><em>part of the stay.</em>',description:'Explore destinations and create seamless journeys from arrival to the last goodbye.',location:'BEYOND THE HORIZON',image:'https://images.unsplash.com/photo-1500375592092-40eb2168fd21?auto=format&fit=crop&w=2200&q=90'}
};
function activate(key){
var scene=scenes[key];if(!scene)return;
visual.dataset.scene=key;
cards.forEach(function(card){var active=card.dataset.scene===key;card.classList.toggle('is-active',active);card.setAttribute('aria-pressed',String(active));});
if(title){title.style.opacity='0';title.style.transform='translateY(9px)';}
if(description){description.style.opacity='0';description.style.transform='translateY(9px)';}
window.setTimeout(function(){
if(title){title.innerHTML=scene.title;title.style.opacity='1';title.style.transform='translateY(0)';}
if(description){description.textContent=scene.description;description.style.opacity='1';description.style.transform='translateY(0)';}
if(locationLabel)locationLabel.textContent=scene.location;
var image=visual.querySelector('.ha-scene-image');if(image)image.style.backgroundImage='linear-gradient(180deg,rgba(15,25,18,.22),rgba(15,25,18,.08) 40%,rgba(15,25,18,.64)),url("'+scene.image+'")';
},220);
}
cards.forEach(function(card){card.addEventListener('click',function(){activate(card.dataset.scene);});});
if(window.matchMedia&&window.matchMedia('(pointer:fine)').matches&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches){
var frame=0,lastX=0,lastY=0;
visual.addEventListener('pointermove',function(event){
var rect=visual.getBoundingClientRect();lastX=((event.clientX-rect.left)/rect.width-.5)*2;lastY=((event.clientY-rect.top)/rect.height-.5)*2;
if(frame)return;frame=window.requestAnimationFrame(function(){visual.style.setProperty('--mx',lastX.toFixed(3));visual.style.setProperty('--my',lastY.toFixed(3));frame=0;});
});
visual.addEventListener('pointerleave',function(){visual.style.setProperty('--mx',0);visual.style.setProperty('--my',0);});
}
})();