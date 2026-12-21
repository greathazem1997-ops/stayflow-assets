(function(){
'use strict';
var root=document.getElementById('hv-guest-dashboard');if(!root||root.dataset.ready==='1')return;root.dataset.ready='1';
var client=null,user=null,bookings=[];
function el(id){return root.querySelector('#'+id)}
function notice(msg){var n=el('hvg-notice');n.textContent=msg;n.hidden=false}
function safe(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function date(v){if(!v)return 'Date not set';var d=new Date(v+'T00:00:00');return isNaN(d)?v:d.toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'})}
function money(amount,currency){if(amount==null)return '—';try{return new Intl.NumberFormat(undefined,{style:'currency',currency:currency||'USD',maximumFractionDigits:0}).format(Number(amount))}catch(e){return Number(amount).toFixed(2)+' '+(currency||'')}}
function titleFor(b){return b.marketplace_listings&&b.marketplace_listings.title||'Hostavation booking'}
function canViewUnitDetails(b){return ['confirmed','checked_in','completed'].indexOf(String(b.booking_status||'').toLowerCase())!==-1}
function unitDetailsControl(b){return canViewUnitDetails(b)?'<div class="hvg-booking-unit-access"><button type="button" class="hvg-unit-details-btn" data-booking-details="'+safe(b.id)+'">View unit details &amp; utilities</button><div class="hvg-unit-details-panel" hidden></div></div>':''}
function row(b){return '<div class="hvg-booking-row-wrap"><div class="hvg-booking-row"><span class="hvg-booking-icon">▣</span><span><strong>'+safe(titleFor(b))+'</strong><small>'+safe(date(b.check_in))+' – '+safe(date(b.check_out))+'</small></span><span class="hvg-row-status hvg-status">'+safe(b.booking_status||'Booking')+'</span></div>'+unitDetailsControl(b)+'</div>'}
function feature(b){return '<div class="hvg-booking-feature-wrap"><div class="hvg-booking-feature"><div class="hvg-booking-art">⌂</div><div class="hvg-booking-info"><span class="hvg-status">'+safe(b.booking_status||'Confirmed')+'</span><h3>'+safe(titleFor(b))+'</h3><p>Check-in: '+safe(date(b.check_in))+'</p><p>Check-out: '+safe(date(b.check_out))+'</p><p>Booking reference: '+safe(String(b.id||'').slice(0,8).toUpperCase())+'</p></div><div class="hvg-booking-price">'+safe(money(b.total_amount,b.booking_currency||b.listing_currency))+'<small>Total booking amount</small></div></div>'+unitDetailsControl(b)+'</div>'}
function unitDetailsMarkup(data){
var u=data&&data.utilities||{},inventory=Array.isArray(data&&data.inventory)?data.inventory:[];
var fields=[['Landline Number',u.landline_number],['Internet Connection',u.internet_connection_type],['Internet Provider',u.internet_provider],['Internet Package',u.internet_package_name],['Internet Speed',u.internet_speed],['Electricity Charging',u.electricity_charging_method],['Water Charging',u.water_charging_method]].filter(function(x){return x[1]});
return '<div class="hvg-unit-details-card"><h4>Unit Utilities</h4>'+(fields.length?'<dl>'+fields.map(function(x){return '<div><dt>'+safe(x[0])+'</dt><dd>'+safe(x[1])+'</dd></div>'}).join('')+'</dl>':'<p class="hvg-unit-empty">Utility details have not been added yet.</p>')+'<h4>Unit Inventory</h4>'+(inventory.length?'<ul>'+inventory.map(function(x){return '<li><span><b>'+safe(x.item_name)+'</b><small>'+safe(x.category||'Other')+' · '+safe(x.condition||'')+'</small></span><strong>× '+safe(x.quantity)+'</strong></li>'}).join('')+'</ul>':'<p class="hvg-unit-empty">No guest-visible inventory items have been added.</p>')+'</div>';
}
function renderBookings(){
var today=new Date();today.setHours(0,0,0,0);
var future=bookings.filter(function(b){var end=new Date((b.check_out||b.check_in)+'T00:00:00');var status=String(b.booking_status||'').toLowerCase();return !isNaN(end)&&end>=today&&status!=='cancelled'&&status!=='rejected'&&status!=='expired'&&status!=='completed'}).sort(function(a,b){return String(a.check_in).localeCompare(String(b.check_in))});
var completed=bookings.filter(function(b){return new Date((b.check_out||b.check_in)+'T00:00:00')<today||String(b.booking_status||'').toLowerCase()==='completed'});
el('hvg-upcoming-count').textContent=future.length;el('hvg-completed-count').textContent=completed.length;el('hvg-total-count').textContent=bookings.length;
el('hvg-upcoming').innerHTML=future.length?feature(future[0]):'<div class="hvg-empty"><span>▣</span><b>No upcoming bookings</b><p>When you book a stay, its details will appear here.</p></div>';
el('hvg-recent-bookings').innerHTML=bookings.length?bookings.slice(0,4).map(row).join(''):'<div class="hvg-empty">No bookings found for this account yet.</div>';
el('hvg-all-bookings').innerHTML=bookings.length?bookings.map(row).join(''):'<div class="hvg-empty">You do not have any bookings yet.</div>';
}
async function start(){
try{
if(window.StayFlowReady&&typeof window.StayFlowReady.then==='function')client=await window.StayFlowReady;
else if(window.StayFlowClientPromise)client=await window.StayFlowClientPromise;
if(!client)throw new Error('Authentication service is not available.');
var s=await client.auth.getSession();if(!s.data.session){location.replace('/login');return}user=s.data.session.user;
var profile=window.StayFlowAuthProfile||{};
var email=user.email||'Account',isAdmin=profile.is_platform_admin===true;
if(!isAdmin){var signup=await client.from('account_signup_requests').select('account_type,status').eq('user_id',user.id).maybeSingle();if(signup.error)throw signup.error;if(!signup.data||signup.data.account_type!=='guest'||signup.data.status!=='registered'){location.replace('/login');return}}
var name=isAdmin?'Platform Admin':email.split('@')[0];el('hvg-email').textContent=isAdmin?'ADMIN PREVIEW':email;el('hvg-name').textContent=name;el('hvg-welcome-name').textContent=name;el('hvg-avatar').textContent=(name.charAt(0)||'G').toUpperCase();el('hvg-profile-details').textContent=isAdmin?'Admin Preview — no guest data is loaded.':email;el('hvg-top-name').textContent=name;el('hvg-top-avatar').textContent=(name.charAt(0)||'G').toUpperCase();
if(isAdmin){notice('Admin Preview mode: guest data is hidden. You are viewing the dashboard interface only.');el('hvg-upcoming-count').textContent='—';el('hvg-completed-count').textContent='—';el('hvg-total-count').textContent='—';el('hvg-upcoming').innerHTML='<div class="hvg-empty"><b>Admin Preview</b><p>Guest booking data is not available in preview mode.</p></div>';el('hvg-recent-bookings').innerHTML='<div class="hvg-empty">Guest booking data is hidden in Admin Preview.</div>';el('hvg-all-bookings').innerHTML='<div class="hvg-empty">Guest booking data is hidden in Admin Preview.</div>';return}
var result=await client.from('booking_core').select('id,listing_id,check_in,check_out,booking_status,payment_status,listing_currency,booking_currency,total_amount,created_at,marketplace_listings(title)').eq('guest_user_id',user.id).order('created_at',{ascending:false}).limit(100);
if(result.error)throw result.error;bookings=result.data||[];renderBookings();
}catch(err){console.error('Guest Dashboard initialization:',err);notice(err.message||'Unable to load your dashboard.');el('hvg-upcoming').innerHTML='<div class="hvg-empty">We could not load your bookings. Please refresh the page.</div>';el('hvg-all-bookings').innerHTML='<div class="hvg-empty">Booking data is temporarily unavailable.</div>'}
}
root.querySelectorAll('[data-view]').forEach(function(btn){btn.addEventListener('click',function(){var v=btn.getAttribute('data-view');root.querySelectorAll('[data-view]').forEach(function(x){x.classList.toggle('is-active',x===btn)});root.querySelectorAll('[data-view-panel]').forEach(function(x){x.classList.toggle('is-visible',x.getAttribute('data-view-panel')===v)});closeMenu()})});
root.querySelectorAll('[data-go]').forEach(function(btn){btn.addEventListener('click',function(){var target=btn.getAttribute('data-go');var nav=root.querySelector('[data-view="'+target+'"]');if(nav)nav.click()})});
root.addEventListener('click',async function(event){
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
menu.addEventListener('click',function(){side.classList.toggle('is-open');overlay.classList.toggle('is-open')});overlay.addEventListener('click',closeMenu);
el('hvg-logout').addEventListener('click',async function(){this.disabled=true;try{if(!client)throw new Error('Authentication is unavailable');var r=await client.auth.signOut({scope:'local'});if(r.error)throw r.error;location.replace('/login')}catch(e){notice(e.message||'Unable to sign out');this.disabled=false}});
start();
})();