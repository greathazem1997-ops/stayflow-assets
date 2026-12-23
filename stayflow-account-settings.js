(function(){
'use strict';
var r=document.getElementById('hv-account-settings');
if(!r||r.dataset.init)return;
r.dataset.init='1';
var c,u;
var BUCKET='user-avatars';
function el(id){return r.querySelector('#'+id)}
function v(id){return el(id).value.trim()}
function note(s,bad){var a=el('hvas-alert');a.textContent=s;a.hidden=false;a.classList.toggle('is-error',!!bad)}
function meta(){return u.user_metadata||{}}
function save(data){return c.auth.updateUser({data:Object.assign({},meta(),data)}).then(function(x){if(x.error)throw x.error;u=x.data.user;return u})}
function client(){
 if(window.StayFlowReady)return window.StayFlowReady.then(function(){if(window.StayFlowSupabase)return window.StayFlowSupabase;throw Error('Authentication service is not initialized. Reload the page.');});
 if(window.StayFlowClientPromise)return window.StayFlowClientPromise;
 if(window.StayFlowSupabase)return Promise.resolve(window.StayFlowSupabase);
 return Promise.reject(Error('Authentication service is not initialized. Reload the page.'));
}
function applyAccountType(profile){
 var type=profile&&profile.account_type;
 if(!type){
  if(profile&&profile.is_platform_admin)type='platform_admin';
  else if(profile&&profile.is_guest)type='guest';
  else if(profile&&profile.is_host)type='individual_host';
  else type='saas';
 }
 r.dataset.accountType=type;
 var config={
  guest:{title:'Guest Account Settings',description:'Manage your guest profile, security and marketplace preferences.',section:'payments'},
  individual_host:{title:'Host Account Settings',description:'Manage your personal details and access to the Host Dashboard.',section:'host'},
  saas:{title:'SaaS Account Settings',description:'Manage your personal profile and sign-in details for your company workspace.',section:'saas'},
  platform_admin:{title:'Platform Admin Settings',description:'Manage your personal profile and sign-in details for platform administration.',section:'platform'}
 }[type]||{title:'Account Settings',description:'Manage your personal account details.',section:'personal'};
 var title=r.querySelector('.hvas-sidebar h1');
 var description=r.querySelector('.hvas-sidebar>p');
 if(title)title.textContent=config.title;
 if(description)description.textContent=config.description;
 r.querySelectorAll('[data-account-only]').forEach(function(node){node.hidden=node.dataset.accountOnly!==type;});
 var allowed=['personal','security','notifications','preferences','privacy',config.section];
 r.querySelectorAll('[data-section]').forEach(function(node){node.hidden=allowed.indexOf(node.dataset.section)===-1;});
 r.querySelectorAll('[data-panel]').forEach(function(node){node.hidden=allowed.indexOf(node.dataset.panel)===-1;});
 var initial=type==='guest'?'personal':config.section;
 if(initial==='personal')initial='personal';
 r.querySelectorAll('[data-section]').forEach(function(node){node.classList.toggle('is-active',node.dataset.section===initial);});
 r.querySelectorAll('[data-panel]').forEach(function(node){node.classList.toggle('is-active',node.dataset.panel===initial);});
}
function avatarUrl(){return meta().avatar_url||''}
function renderAvatar(){
 var url=avatarUrl(),name=meta().full_name||meta().name||'Your account';
 var preview=el('hvas-avatar-preview'),letter=el('hvas-avatar-letter');
 if(url){preview.innerHTML='';var img=document.createElement('img');img.src=url;img.alt='Profile photo';preview.appendChild(img)}
 else{preview.innerHTML='';letter.textContent=name.charAt(0).toUpperCase();preview.appendChild(letter)}
 el('hvas-remove-avatar').hidden=!url;
}
function click(id,fn){el(id).addEventListener('click',async function(){var b=this;b.disabled=true;try{await fn()}catch(e){note(e.message||'Unable to save changes.',true)}finally{b.disabled=false}})}
r.querySelectorAll('[data-section]').forEach(function(b){b.addEventListener('click',function(){r.querySelectorAll('[data-section]').forEach(x=>x.classList.toggle('is-active',x===b));r.querySelectorAll('[data-panel]').forEach(x=>x.classList.toggle('is-active',x.dataset.panel===b.dataset.section))})});
client().then(async function(x){
 c=x;var s=await c.auth.getSession();if(!s.data.session){location.replace('/login');return}
 u=s.data.session.user;var profile=window.StayFlowAuthProfile||{};applyAccountType(profile);var m=meta(),n=m.notifications||{};
 [['hvas-full-name',m.full_name||m.name],['hvas-phone',m.phone],['hvas-country',m.country],['hvas-language',m.language||'en'],['hvas-pref-language',m.language||'en'],['hvas-currency',m.currency||'EGP'],['hvas-timezone',m.timezone||'Africa/Cairo'],['hvas-current-email',u.email]].forEach(a=>{if(el(a[0]))el(a[0]).value=a[1]||''});
 el('hvas-current-email').textContent=u.email||'—';el('hvas-email').textContent=u.email||'';
 var name=m.full_name||m.name||'Your account';el('hvas-name').textContent=name;renderAvatar();
 ['bookings','messages','marketing'].forEach(k=>el('hvas-'+k).checked=n[k]===true);
}).catch(e=>note(e.message,true));
el('hvas-choose-avatar').addEventListener('click',function(){el('hvas-avatar-file').click()});
el('hvas-avatar-file').addEventListener('change',async function(){
 var file=this.files&&this.files[0];if(!file)return;
 try{
  if(!['image/jpeg','image/png','image/webp'].includes(file.type))throw Error('Choose a JPG, PNG or WebP image.');
  if(file.size>5*1024*1024)throw Error('The image must be 5 MB or smaller.');
  var session=await c.auth.getSession();if(!session.data.session)throw Error('Your session expired. Please sign in again.');
  var ext=file.type==='image/jpeg'?'jpg':file.type==='image/png'?'png':'webp';
  var path=u.id+'/'+Date.now()+'.'+ext;
  var up=await c.storage.from(BUCKET).upload(path,file,{cacheControl:'3600',contentType:file.type,upsert:false});
  if(up.error)throw up.error;
  var url=c.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
  var oldPath=meta().avatar_path;
  try{await save({avatar_url:url,avatar_path:path})}catch(e){await c.storage.from(BUCKET).remove([path]);throw e}
  renderAvatar();
  if(oldPath&&oldPath.indexOf(u.id+'/')===0)await c.storage.from(BUCKET).remove([oldPath]);
  note('Profile photo uploaded successfully.');
 }catch(e){note(e.message||'Could not upload profile photo.',true)}
 finally{this.value=''}
});
click('hvas-remove-avatar',async function(){
 var oldPath=meta().avatar_path;
 await save({avatar_url:null,avatar_path:null});
 renderAvatar();
 if(oldPath&&oldPath.indexOf(u.id+'/')===0){var rm=await c.storage.from(BUCKET).remove([oldPath]);if(rm.error)note('Photo removed from your profile, but the old file could not be deleted.',true);else note('Profile photo removed.')}
 else note('Profile photo removed.');
});
click('hvas-save-profile',async()=>{await save({full_name:v('hvas-full-name'),phone:v('hvas-phone'),country:v('hvas-country'),language:v('hvas-language')});el('hvas-name').textContent=v('hvas-full-name')||'Your account';renderAvatar();note('Personal information updated.')});
click('hvas-save-preferences',async()=>{await save({language:v('hvas-pref-language'),currency:v('hvas-currency'),timezone:v('hvas-timezone')});note('Preferences saved.')});
click('hvas-save-notifications',async()=>{await save({notifications:{bookings:el('hvas-bookings').checked,messages:el('hvas-messages').checked,marketing:el('hvas-marketing').checked}});note('Notification preferences saved.')});
click('hvas-change-email',async()=>{var email=v('hvas-new-email');if(!email)throw Error('Enter a new email address.');var x=await c.auth.updateUser({email});if(x.error)throw x.error;note('Email update requested. Follow the confirmation instructions sent by Supabase.')});
click('hvas-change-password',async()=>{var p=v('hvas-password');if(p.length<8)throw Error('Password must be at least 8 characters.');if(p!==v('hvas-confirm'))throw Error('Passwords do not match.');var x=await c.auth.updateUser({password:p});if(x.error)throw x.error;el('hvas-password').value='';el('hvas-confirm').value='';note('Password updated.')});
})();