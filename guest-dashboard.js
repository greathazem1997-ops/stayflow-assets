(function(){
'use strict';
var root=document.getElementById('hv-guest-dashboard');
if(!root||root.dataset.ready==='1')return;
root.dataset.ready='1';

var client=null,user=null,bookings=[],savedHomes=[],guestAccount=null;
var IMAGE_BUCKETS=['property-media','marketplace-listing-media'];

function el(id){return root.querySelector('#'+id)}
function notice(msg){var n=el('hvg-notice');if(!n)return;n.textContent=msg;n.hidden=false}
function safe(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function date(v){
 if(!v)return 'Date not set';
 var d=new Date(v+'T00:00:00');
 return isNaN(d.getTime())?safe(v):d.toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'});
}
function money(amount,currency){
 if(amount==null)return '—';
 var code=currency||'EGP';
 try{return new Intl.NumberFormat(undefined,{style:'currency',currency:code,maximumFractionDigits:0}).format(Number(amount))}
 catch(e){return Number(amount).toFixed(2)+' '+safe(code)}
}
function titleFor(b){return b.marketplace_listings&&b.marketplace_listings.title||'Hostavation booking'}
function statusText(v){return String(v||'unknown').replace(/_/g,' ').replace(/\b\w/g,function(c){return c.toUpperCase()})}
function canViewUnitDetails(b){return ['confirmed','checked_in','completed'].indexOf(String(b.booking_status||'').toLowerCase())!==-1}
function paymentMarkup(b){
 var value=String(b.payment_status||'not available').toLowerCase();
 return '<span class="hvg-payment-status hvg-payment-'+safe(value.replace(/[^a-z0-9_-]/g,''))+'"><small>Payment</small><b>'+safe(statusText(value))+'</b></span>';
}
function coverPath(b){
 var listing=b.marketplace_listings||{};
 var photos=listing.listing_data&&Array.isArray(listing.listing_data.photos)?listing.listing_data.photos:[];
 var cover=photos.find(function(p){return p&&p.is_cover&&p.path})||photos.find(function(p){return p&&p.path});
 return cover&&cover.path?cover.path:null;
}
async function attachCoverImages(rows){
 await Promise.all(rows.map(async function(b){
  var path=coverPath(b);
  if(!path)return;
  for(var i=0;i<IMAGE_BUCKETS.length;i++){
   try{
    var result=await client.storage.from(IMAGE_BUCKETS[i]).createSignedUrl(path,3600);
    if(!result.error&&result.data&&result.data.signedUrl){b.cover_image_url=result.data.signedUrl;return}
   }catch(e){}
  }
 }));
}
function imageMarkup(b,large){
 return b.cover_image_url
  ? '<img class="'+(large?'hvg-booking-cover':'hvg-booking-thumb')+'" src="'+safe(b.cover_image_url)+'" alt="'+safe(titleFor(b))+'" loading="lazy">'
  : '<span class="'+(large?'hvg-booking-art':'hvg-booking-icon')+'">⌂</span>';
}
function unitDetailsControl(b){
 return canViewUnitDetails(b)?'<div class="hvg-booking-unit-access"><button type="button" class="hvg-unit-details-btn" data-booking-details="'+safe(b.id)+'">View unit details &amp; utilities</button><div class="hvg-unit-details-panel" hidden></div></div>':'';
}
function bookingActionMarkup(b){
 var status=String(b.booking_status||'').toLowerCase(),mode=String((b.marketplace_listings||{}).booking_mode||'instant').toLowerCase();
 var expiry=b.pending_expires_at?new Date(b.pending_expires_at).getTime():0,active=expiry>Date.now();
 if(mode==='request_to_book'&&status==='pending'&&b.payment_status==='unpaid'&&active)return '<div class="hvg-booking-action hvg-booking-awaiting"><b>Awaiting host decision</b><span>Your dates are held while the host reviews your request.</span></div>';
 var payable=b.payment_status==='unpaid'&&active&&((mode==='request_to_book'&&status==='accepted')||(mode==='instant'&&status==='pending'));
 if(payable)return '<div class="hvg-booking-action"><div><b>'+(status==='accepted'?'Approved · payment required':'Complete payment')+'</b><span>Complete secure card payment before '+safe(new Date(expiry).toLocaleString())+'.</span></div><button type="button" data-pay-booking="'+safe(b.id)+'">Pay now</button></div>';
 if(status==='rejected'&&b._rejection_reason)return '<div class="hvg-booking-action hvg-booking-rejected"><b>Host note</b><span>'+safe(b._rejection_reason)+'</span></div>';
 if((status==='pending'||status==='accepted')&&b.payment_status==='unpaid'&&!active)return '<div class="hvg-booking-action hvg-booking-expired"><b>Booking hold expired</b><span>Return to Homes to request these dates again.</span></div>';
 return '';
}
function row(b){
 return '<div class="hvg-booking-row-wrap"><div class="hvg-booking-row">'+imageMarkup(b,false)+'<span class="hvg-booking-row-main"><strong>'+safe(titleFor(b))+'</strong><small>'+safe(date(b.check_in))+' – '+safe(date(b.check_out))+'</small><small>Booking: '+safe(statusText(b.booking_status))+'</small></span><span class="hvg-row-status">'+paymentMarkup(b)+'</span></div>'+bookingActionMarkup(b)+unitDetailsControl(b)+'</div>';
}
function feature(b){
 return '<div class="hvg-booking-feature-wrap"><div class="hvg-booking-feature">'+imageMarkup(b,true)+'<div class="hvg-booking-info"><span class="hvg-status">'+safe(statusText(b.booking_status))+'</span><h3>'+safe(titleFor(b))+'</h3><p>Check-in: '+safe(date(b.check_in))+'</p><p>Check-out: '+safe(date(b.check_out))+'</p><p>Booking reference: '+safe(String(b.id||'').slice(0,8).toUpperCase())+'</p>'+paymentMarkup(b)+'</div><div class="hvg-booking-price">'+safe(money(b.total_amount,b.booking_currency||b.listing_currency||'EGP'))+'<small>Total booking amount</small></div></div>'+bookingActionMarkup(b)+unitDetailsControl(b)+'</div>';
}
function unitDetailsMarkup(data){
 var u=data&&data.utilities||{},inventory=Array.isArray(data&&data.inventory)?data.inventory:[];
 var fields=[['Landline Number',u.landline_number],['Internet Connection',u.internet_connection_type],['Internet Provider',u.internet_provider],['Internet Package',u.internet_package_name],['Internet Speed',u.internet_speed],['Electricity Charging',u.electricity_charging_method],['Water Charging',u.water_charging_method]].filter(function(x){return x[1]});
 return '<div class="hvg-unit-details-card"><h4>Unit Utilities</h4>'+(fields.length?'<dl>'+fields.map(function(x){return '<div><dt>'+safe(x[0])+'</dt><dd>'+safe(x[1])+'</dd></div>'}).join('')+'</dl>':'<p class="hvg-unit-empty">Utility details have not been added yet.</p>')+'<h4>Unit Inventory</h4>'+(inventory.length?'<ul>'+inventory.map(function(x){return '<li><span><b>'+safe(x.item_name)+'</b><small>'+safe(x.category||'Other')+' · '+safe(x.condition||'')+'</small></span><strong>× '+safe(x.quantity)+'</strong></li>'}).join('')+'</ul>':'<p class="hvg-unit-empty">No guest-visible inventory items have been added.</p>')+'</div>';
}
function savedHomeCard(item){var listing=item.marketplace_listings||{},data=listing.listing_data||{},photos=Array.isArray(data.photos)?data.photos:[];return '<article class="hvg-saved-home-card">'+(item.cover_image_url?'<img src="'+safe(item.cover_image_url)+'" alt="'+safe(listing.title||'Saved home')+'">':'<div class="hvg-saved-home-placeholder">⌂</div>')+'<div class="hvg-saved-home-info"><h3>'+safe(listing.title||'Saved home')+'</h3><p>'+safe((data.location&&(data.location.city||data.location.neighborhood))||'')+'</p><strong>'+safe(money(data.pricing&&data.pricing.nightly_price,data.pricing&&data.pricing.currency||listing.listing_currency||'EGP'))+' / night</strong><button type="button" data-remove-saved="'+safe(item.id)+'">Remove</button></div></article>';}
async function loadSavedHomes(){var result=await client.from('guest_saved_homes').select('id,listing_id,created_at,marketplace_listings(id,title,listing_data,listing_currency,source_property_id)').eq('guest_user_id',user.id).order('created_at',{ascending:false});if(result.error)throw result.error;savedHomes=(result.data||[]).filter(function(x){return x.marketplace_listings;});await Promise.all(savedHomes.map(async function(item){var data=item.marketplace_listings.listing_data||{},photos=Array.isArray(data.photos)?data.photos:[],cover=photos.find(function(p){return p&&p.is_cover&&p.path})||photos.find(function(p){return p&&p.path});if(!cover||!cover.path)return;var buckets=item.marketplace_listings.source_property_id?['property-media','marketplace-listing-media']:['marketplace-listing-media','property-media'];for(var i=0;i<buckets.length;i++){try{var signed=await client.storage.from(buckets[i]).createSignedUrl(cover.path,3600);if(!signed.error&&signed.data&&signed.data.signedUrl){item.cover_image_url=signed.data.signedUrl;break;}}catch(e){}}}));renderSavedHomes();}
function renderSavedHomes(){var target=el('hvg-saved-homes');if(!target)return;el('hvg-saved-count').textContent=savedHomes.length;target.innerHTML=savedHomes.length?'<div class="hvg-saved-home-grid">'+savedHomes.map(savedHomeCard).join('')+'</div>':'<div class="hvg-empty"><span>♡</span><b>No saved homes yet</b><p>Explore Homes and tap the heart icon to save places you like.</p><a class="hvg-link-btn" href="/">Explore Homes →</a></div>';}
function renderProfile(){
 var metadata=user&&user.user_metadata||{};
 var fullName=(guestAccount&&guestAccount.full_name)||metadata.full_name||metadata.name||metadata.display_name||'';
 var phone=(guestAccount&&guestAccount.phone)||metadata.phone||metadata.phone_number||'';
 var created=user&&user.created_at?date(user.created_at.slice(0,10)):'—';
 var rows=[['Full name',fullName||'Not provided'],['Email address',user.email||'—'],['Phone number',phone||'Not provided'],['Account type','Guest'],['Member since',created]];
 el('hvg-profile-details').innerHTML='<div class="hvg-profile-grid">'+rows.map(function(item){return '<div class="hvg-profile-field"><span>'+safe(item[0])+'</span><strong>'+safe(item[1])+'</strong></div>'}).join('')+'</div><p class="hvg-profile-note">To change account details, use Account Settings when that section is enabled.</p>';
}
function renderBookings(){
 var today=new Date();today.setHours(0,0,0,0);
 var excluded=['cancelled','rejected','expired'];
 var future=bookings.filter(function(b){
  var end=new Date((b.check_out||b.check_in)+'T00:00:00');
  var status=String(b.booking_status||'').toLowerCase();
  return !isNaN(end.getTime())&&end>=today&&['confirmed','checked_in'].indexOf(status)!==-1;
 }).sort(function(a,b){return String(a.check_in).localeCompare(String(b.check_in))});
 var completed=bookings.filter(function(b){
  var status=String(b.booking_status||'').toLowerCase();
  var end=new Date((b.check_out||b.check_in)+'T00:00:00');
  return status==='completed'||(!excluded.includes(status)&&status!=='pending'&&!isNaN(end.getTime())&&end<today);
 });
 el('hvg-upcoming-count').textContent=future.length;
 el('hvg-completed-count').textContent=completed.length;
 el('hvg-total-count').textContent=bookings.length;
 el('hvg-upcoming').innerHTML=future.length?feature(future[0]):'<div class="hvg-empty"><span>▣</span><b>No upcoming confirmed bookings</b><p>Your confirmed future stays will appear here.</p></div>';
 el('hvg-recent-bookings').innerHTML=bookings.length?bookings.slice(0,4).map(row).join(''):'<div class="hvg-empty">No bookings found for this account yet.</div>';
 el('hvg-all-bookings').innerHTML=bookings.length?bookings.map(row).join(''):'<div class="hvg-empty">You do not have any bookings yet.</div>';
}
async function start(){
 try{
  if(window.StayFlowReady&&typeof window.StayFlowReady.then==='function')client=await window.StayFlowReady;
  else if(window.StayFlowClientPromise)client=await window.StayFlowClientPromise;
  if(!client)throw new Error('Authentication service is not available.');
  var s=await client.auth.getSession();
  if(!s.data.session){location.replace('/login');return}
  user=s.data.session.user;
  var profile=window.StayFlowAuthProfile||{};
  var email=user.email||'Account',isAdmin=profile.is_platform_admin===true;
  var hasSaasWorkspace=profile.has_saas_access===true||profile.is_individual_saas===true||((profile.available_workspaces||[]).indexOf('saas')!==-1);
  if(!isAdmin && profile.is_guest!==true){location.replace(profile.is_host?'/host-dashboard':'/login');return}
  var roleSwitch=document.querySelector('.hvg-sidebar-bottom a');
  if(roleSwitch){
   if(hasSaasWorkspace){
    roleSwitch.hidden=true;
   }else if(profile.is_host===true){
    roleSwitch.href='/host-dashboard';
    roleSwitch.textContent='⇄  Switch to Host Mode';
    roleSwitch.setAttribute('aria-label','Switch to Host Mode');
    roleSwitch.setAttribute('data-hostavation-role-switch','host');
   }else{
    roleSwitch.href='#';
    roleSwitch.textContent='⌂  Become a Host';
    roleSwitch.setAttribute('data-hostavation-become-host','');
    roleSwitch.addEventListener('click',async function(event){
     event.preventDefault();roleSwitch.setAttribute('aria-busy','true');roleSwitch.style.pointerEvents='none';
     try{
      var request=await client.rpc('hv_request_host_identity');if(request.error)throw request.error;
      var status=request.data&&request.data.status;
      notice(status==='active'?'Your Host identity is already active.':status==='pending'?'Your Host onboarding request is awaiting review.':'Your Host identity request has been submitted for review.');
     }catch(error){console.error('Guest to Host onboarding:',error);notice(error.message||'Unable to start Host onboarding.');}
     finally{roleSwitch.removeAttribute('aria-busy');roleSwitch.style.pointerEvents='';}
    });
   }
  }
  if(hasSaasWorkspace){
   var guestSaasSwitch=document.createElement('a');
   guestSaasSwitch.href='/dashboard';
   guestSaasSwitch.textContent='⇄  Switch to SaaS Workspace';
   guestSaasSwitch.setAttribute('aria-label','Switch to SaaS Workspace');
   guestSaasSwitch.setAttribute('data-hostavation-role-switch','saas');
   guestSaasSwitch.style.cssText='display:flex;align-items:center;justify-content:center;margin:8px 0;padding:11px 12px;border:1px solid #D8D8CC;border-radius:10px;background:#F7F4EC;color:#59663A;font-size:12px;font-weight:700;text-decoration:none;';
   var guestSidebarBottom=document.querySelector('.hvg-sidebar-bottom');
   if(guestSidebarBottom)guestSidebarBottom.insertBefore(guestSaasSwitch,guestSidebarBottom.querySelector('#hvg-logout'));
  }
  var metadata=user.user_metadata||{};
  if(!isAdmin){
   var guestAccountResult=await client.from('marketplace_guest_accounts').select('user_id,full_name,email,phone,status').eq('user_id',user.id).maybeSingle();
   if(guestAccountResult.error)throw guestAccountResult.error;
   guestAccount=guestAccountResult.data||null;
  }
  var name=isAdmin?'Platform Admin':((guestAccount&&guestAccount.full_name)||metadata.full_name||metadata.name||metadata.display_name||email.split('@')[0]);
  el('hvg-email').textContent=isAdmin?'ADMIN PREVIEW':((guestAccount&&guestAccount.email)||email);
  el('hvg-name').textContent=name;
  el('hvg-welcome-name').textContent=name;
  el('hvg-avatar').textContent=(name.charAt(0)||'G').toUpperCase();
  el('hvg-top-name').textContent=name;
  el('hvg-top-avatar').textContent=(name.charAt(0)||'G').toUpperCase();
  if(isAdmin){
   notice('Admin Preview mode: guest data is hidden. You are viewing the dashboard interface only.');
   el('hvg-upcoming-count').textContent='—';el('hvg-completed-count').textContent='—';el('hvg-total-count').textContent='—';
   el('hvg-upcoming').innerHTML='<div class="hvg-empty"><b>Admin Preview</b><p>Guest booking data is not available in preview mode.</p></div>';
   el('hvg-recent-bookings').innerHTML='<div class="hvg-empty">Guest booking data is hidden in Admin Preview.</div>';
   el('hvg-all-bookings').innerHTML='<div class="hvg-empty">Guest booking data is hidden in Admin Preview.</div>';
   el('hvg-profile-details').textContent='Admin Preview — no guest data is loaded.';el('hvg-saved-count').textContent='—';el('hvg-saved-homes').innerHTML='<div class="hvg-empty">Saved homes are hidden in Admin Preview.</div>';
   return;
  }
  renderProfile();

  // Load saved homes independently so a bookings query failure cannot hide the wishlist.
  try {
   await loadSavedHomes();
  } catch(savedError) {
   console.error('Saved Homes loading:',savedError);
   var savedTarget=el('hvg-saved-homes');
   if(savedTarget)savedTarget.innerHTML='<div class="hvg-empty">Saved homes are temporarily unavailable. Please refresh the page.</div>';
   var savedCount=el('hvg-saved-count');
   if(savedCount)savedCount.textContent='—';
  }

  var result=await client.from('booking_core')
   .select('id,listing_id,check_in,check_out,booking_status,payment_status,listing_currency,booking_currency,total_amount,pending_expires_at,created_at,marketplace_listings(title,listing_data,booking_mode)')
   .eq('guest_user_id',user.id).order('created_at',{ascending:false}).limit(100);
  if(result.error)throw result.error;
  bookings=result.data||[];
  await attachCoverImages(bookings);
  try{
   var bookingIds=bookings.map(function(b){return b.id;}).filter(Boolean);
   if(bookingIds.length){
    var history=await client.from('booking_status_history').select('booking_id,new_status,reason,created_at').in('booking_id',bookingIds).eq('new_status','rejected').order('created_at',{ascending:false});
    if(history.error)throw history.error;
    var seenReasons=new Set();
    (history.data||[]).forEach(function(item){
     if(seenReasons.has(item.booking_id))return;
     seenReasons.add(item.booking_id);
     var booking=bookings.find(function(b){return b.id===item.booking_id;});
     if(booking&&item.reason)booking._rejection_reason=item.reason;
    });
   }
  }catch(historyError){console.warn('Booking rejection notes could not be loaded:',historyError);}
  renderBookings();
 }catch(err){
  console.error('Guest Dashboard initialization:',err);
  notice(err.message||'Unable to load your dashboard.');
  el('hvg-upcoming').innerHTML='<div class="hvg-empty">We could not load your bookings. Please refresh the page.</div>';
  el('hvg-all-bookings').innerHTML='<div class="hvg-empty">Booking data is temporarily unavailable.</div>';
 }
}
root.querySelectorAll('[data-view]').forEach(function(btn){
 btn.addEventListener('click',function(){
  var v=btn.getAttribute('data-view');
  root.querySelectorAll('[data-view]').forEach(function(x){x.classList.toggle('is-active',x.getAttribute('data-view')===v)});
  root.querySelectorAll('[data-view-panel]').forEach(function(x){x.classList.toggle('is-visible',x.getAttribute('data-view-panel')===v)});
  closeMenu();
  var moreMenu=el('hvg-bottom-more-menu'),moreButton=el('hvg-bottom-more');
  var primaryViews=['overview','bookings','saved','messages'];
  if(moreButton)moreButton.classList.toggle('is-active',primaryViews.indexOf(v)===-1);
  if(moreMenu)moreMenu.hidden=true;
  if(moreButton)moreButton.setAttribute('aria-expanded','false');
 });
});
root.querySelectorAll('[data-go]').forEach(function(btn){
 btn.addEventListener('click',function(){var target=btn.getAttribute('data-go');var nav=root.querySelector('[data-view="'+target+'"]');if(nav)nav.click()});
});
root.addEventListener('click',async function(event){
 var payBooking=event.target.closest('[data-pay-booking]');
 if(payBooking){
  payBooking.disabled=true;payBooking.textContent='Opening secure checkout…';
  try{if(!window.HostavationXPay||typeof window.HostavationXPay.startHomes!=='function')throw new Error('Secure payment is not available. Refresh and try again.');await window.HostavationXPay.startHomes(payBooking.getAttribute('data-pay-booking'));}
  catch(payError){console.error('Guest booking payment:',payError);notice(payError.message||'Unable to start payment. Please try again.');payBooking.disabled=false;payBooking.textContent='Pay now';}
  return;
 }
 var removeSaved=event.target.closest('[data-remove-saved]');if(removeSaved){removeSaved.disabled=true;try{var del=await client.from('guest_saved_homes').delete().eq('id',removeSaved.getAttribute('data-remove-saved')).eq('guest_user_id',user.id);if(del.error)throw del.error;savedHomes=savedHomes.filter(function(x){return x.id!==removeSaved.getAttribute('data-remove-saved')});renderSavedHomes();}catch(err){notice(err.message||'Unable to remove saved home.');removeSaved.disabled=false;}return;}
 var button=event.target.closest('[data-booking-details]');if(!button)return;
 var wrap=button.closest('.hvg-booking-unit-access');if(!wrap)return;
 var panel=wrap.querySelector('.hvg-unit-details-panel');if(!panel)return;
 if(panel.dataset.loaded==='1'){panel.hidden=!panel.hidden;button.textContent=panel.hidden?'View unit details & utilities':'Hide unit details';return}
 var bookingId=button.getAttribute('data-booking-details');button.disabled=true;button.textContent='Loading unit details…';
 try{
  var result=await client.rpc('hv_get_guest_property_utilities',{p_booking_id:bookingId});
  if(result.error)throw result.error;
  panel.innerHTML=unitDetailsMarkup(result.data||{});panel.dataset.loaded='1';panel.hidden=false;button.textContent='Hide unit details';
 }catch(error){notice(error.message||'Unable to load unit details.');button.textContent='Retry unit details'}
 finally{button.disabled=false}
});
var side=el('hvg-sidebar'),overlay=el('hvg-overlay'),menu=el('hvg-menu');
function closeMenu(){side.classList.remove('is-open');overlay.classList.remove('is-open')}
menu.addEventListener('click',function(){side.classList.toggle('is-open');overlay.classList.toggle('is-open')});
overlay.addEventListener('click',closeMenu);
async function signOutGuest(button){
 if(button)button.disabled=true;
 try{if(!client)throw new Error('Authentication is unavailable');var r=await client.auth.signOut({scope:'local'});if(r.error)throw r.error;location.replace('/login')}
 catch(e){notice(e.message||'Unable to sign out');if(button)button.disabled=false}
}
var sideLogout=el('hvg-logout'),topLogout=el('hvg-top-logout');
if(sideLogout)sideLogout.addEventListener('click',function(){signOutGuest(this)});
if(topLogout)topLogout.addEventListener('click',function(){signOutGuest(this)});
var bottomLogout=el('hvg-bottom-logout');
if(bottomLogout)bottomLogout.addEventListener('click',function(){signOutGuest(this)});
var moreButton=el('hvg-bottom-more'),moreMenu=el('hvg-bottom-more-menu');
if(moreButton&&moreMenu)moreButton.addEventListener('click',function(){moreMenu.hidden=!moreMenu.hidden;moreButton.setAttribute('aria-expanded',moreMenu.hidden?'false':'true')});
/* Open Saved Homes directly from the Marketplace Wishlist shortcut. */
if(new URLSearchParams(window.location.search).get('view')==='saved'){
 var savedTab=root.querySelector('[data-view="saved"]');
 if(savedTab)savedTab.click();
}
start();
})();