(function(){
'use strict';
var root=document.getElementById('sf-platform-app'); if(!root)return;
var bookingsView=document.getElementById('sfpm-all-bookings-view'), auditView=document.getElementById('sfpm-audit-logs-view');
var cache=[];
function esc(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function date(v){if(!v)return '—';var d=new Date(v);return isNaN(d)?'—':d.toLocaleDateString();}
function money(v,c){try{return new Intl.NumberFormat(undefined,{style:'currency',currency:c||'EGP'}).format(Number(v||0));}catch(e){return String(v||0)+' '+(c||'');}}
function db(){if(!window.StayFlowSupabase)throw new Error('Platform database client is not initialized. Reload the page and sign in again.');return window.StayFlowSupabase;}
function show(which){
 document.querySelectorAll('#sf-platform-app .sfpm-content > section').forEach(function(s){if(s.id!=='')s.hidden=true;});
 var overview=document.getElementById('sfpm-overview-view'),companies=document.getElementById('sfpm-companies-view'),profile=document.getElementById('sfpm-company-profile'),subs=document.getElementById('sfpm-subscriptions-view'),mod=document.getElementById('sfpm-moderation-view'),bt=document.getElementById('sfpm-bt-view');
 [overview,companies,profile,subs,mod,bt].forEach(function(x){if(x)x.hidden=true;});
 bookingsView.hidden=which!=='bookings';auditView.hidden=which!=='audit';
 root.querySelectorAll('.sfpm-nav-item').forEach(function(x){x.classList.remove('active');});
 var group=root.querySelector('[data-group="'+(which==='bookings'?'bookings':'operations')+'"]');if(group)group.classList.add('active');
 root.querySelectorAll('.sfpm-subnav button').forEach(function(x){x.classList.toggle('active',x.dataset.page===(which==='bookings'?'all-bookings':'audit-logs'));});
 root.classList.remove('sfpm-mobile-open');
 if(which==='bookings')loadBookings();else loadAudit();
}
root.querySelectorAll('[data-page="all-bookings"]').forEach(function(b){b.addEventListener('click',function(){show('bookings');});});
root.querySelectorAll('[data-page="audit-logs"]').forEach(function(b){b.addEventListener('click',function(){show('audit');});});
function renderBookings(){
 var q=(document.getElementById('sfpm-booking-search').value||'').toLowerCase();
 var rows=cache.filter(function(x){return [x.id,x.listing_title,x.booking_status,x.payment_status].join(' ').toLowerCase().includes(q);});
 document.getElementById('sfpm-booking-count').textContent=rows.length+' bookings';
 document.getElementById('sfpm-booking-rows').innerHTML=rows.length?rows.map(function(x){return '<tr><td><strong>'+esc(x.id.slice(0,8))+'</strong></td><td>'+esc(x.listing_title||'Listing unavailable')+'</td><td>'+date(x.check_in)+' – '+date(x.check_out)+'</td><td>'+esc(x.booking_status)+'</td><td>'+esc(x.payment_status)+'</td><td>'+money(x.total_amount,x.booking_currency)+'</td><td>'+date(x.created_at)+'</td><td><button type="button" class="sfpm-support-open" data-booking-open="'+esc(x.id)+'">View details</button></td></tr>';}).join(''):'<tr><td colspan="8" class="sfpm-company-empty">No bookings found, or access is not available.</td></tr>';
 document.querySelectorAll('[data-booking-open]').forEach(function(b){b.addEventListener('click',function(){openBooking(b.dataset.bookingOpen);});});
}
async function loadBookings(){
 var rows=document.getElementById('sfpm-booking-rows');rows.innerHTML='<tr><td colspan="8" class="sfpm-company-empty">Loading bookings…</td></tr>';
 try{var r=await db().rpc('hv_support_list_bookings',{p_limit:200});if(r.error)throw r.error;cache=Array.isArray(r.data)?r.data:[];renderBookings();}
 catch(e){rows.innerHTML='<tr><td colspan="8" class="sfpm-company-empty">'+esc(e.message||'Could not load bookings.')+'</td></tr>';document.getElementById('sfpm-booking-count').textContent='Access unavailable';}
}
async function openBooking(id){
 var reason=window.prompt('Enter the support case reason for accessing this booking (at least 8 characters):');if(!reason||reason.trim().length<8)return;
 var panel=document.getElementById('sfpm-booking-detail');panel.hidden=false;panel.innerHTML='<p>Verifying permission and recording access…</p>';
 try{
  var r=await db().rpc('hv_support_get_booking_details',{p_booking_id:id,p_access_reason:reason.trim()});if(r.error)throw r.error;
  var d=r.data||{},b=d.booking||{},g=d.guest||{},h=d.host||{},l=d.listing||{},payments=d.payments||[];
  panel.innerHTML='<div class="sfpm-detail-head"><div><h2>Booking details</h2><p>Access recorded at '+esc(new Date(d.accessed_at||Date.now()).toLocaleString())+'</p></div><button type="button" id="sfpm-detail-close">Close</button></div>'+
  '<div class="sfpm-detail-grid">'+
  '<div><span>Booking ID</span><strong>'+esc(b.id)+'</strong></div><div><span>Listing</span><strong>'+esc(l.title||'—')+'</strong></div>'+
  '<div><span>Guest</span><strong>'+esc(g.full_name||'—')+'</strong></div><div><span>Guest phone</span><strong>'+esc(g.phone||'—')+'</strong></div>'+
  '<div><span>Host</span><strong>'+esc(h.full_name||'—')+'</strong></div><div><span>Host phone</span><strong>'+esc(h.phone||'—')+'</strong></div>'+
  '<div><span>Check-in / Check-out</span><strong>'+date(b.check_in)+' – '+date(b.check_out)+'</strong></div><div><span>Booking status</span><strong>'+esc(b.booking_status)+'</strong></div>'+
  '<div><span>Payment status</span><strong>'+esc(b.payment_status)+'</strong></div><div><span>Total</span><strong>'+money(b.total_amount,b.booking_currency)+'</strong></div>'+
  '<div><span>Source</span><strong>'+esc(b.source)+'</strong></div><div><span>Created</span><strong>'+date(b.created_at)+'</strong></div></div>'+
  '<h3>Payment records</h3>'+(payments.length?'<div class="sfpm-payment-list">'+payments.map(function(p){return '<div><strong>'+esc(p.provider)+' · '+esc(p.status)+'</strong><span>'+money(p.amount,p.currency_code)+' · '+date(p.created_at)+'</span></div>';}).join('')+'</div>':'<p>No payment records.</p>')+
  '<p class="sfpm-support-note">Read-only support access. No booking changes or refunds are available here.</p>';
  document.getElementById('sfpm-detail-close').addEventListener('click',function(){panel.hidden=true;panel.innerHTML='';});
  loadAudit();
 }catch(e){panel.innerHTML='<p class="sfpm-error">'+esc(e.message||'Access denied.')+'</p><button type="button" id="sfpm-detail-close">Close</button>';document.getElementById('sfpm-detail-close').addEventListener('click',function(){panel.hidden=true;});}
}
async function loadAudit(){
 var rows=document.getElementById('sfpm-audit-rows');rows.innerHTML='<tr><td colspan="4" class="sfpm-company-empty">Loading audit records…</td></tr>';
 try{var r=await db().rpc('hv_support_list_access_audit',{p_limit:200});if(r.error)throw r.error;var items=Array.isArray(r.data)?r.data:[];rows.innerHTML=items.length?items.map(function(x){return '<tr><td>'+esc(new Date(x.accessed_at).toLocaleString())+'</td><td>'+esc(x.actor_name||x.actor_user_id)+'</td><td>'+esc(x.booking_id)+'</td><td>'+esc(x.access_reason)+'</td></tr>';}).join(''):'<tr><td colspan="4" class="sfpm-company-empty">No support access events have been recorded.</td></tr>';}
 catch(e){rows.innerHTML='<tr><td colspan="4" class="sfpm-company-empty">'+esc(e.message||'Could not load audit log.')+'</td></tr>';}
}
document.getElementById('sfpm-bookings-refresh').addEventListener('click',loadBookings);
document.getElementById('sfpm-audit-refresh').addEventListener('click',loadAudit);
document.getElementById('sfpm-booking-search').addEventListener('input',renderBookings);
})();