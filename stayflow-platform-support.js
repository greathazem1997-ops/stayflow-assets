(function(){
'use strict';
var root=document.getElementById('sf-platform-app');if(!root)return;
var ticketCache=[],bookingCache=[];
function el(id){return document.getElementById(id);}
function esc(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function dt(v){if(!v)return '—';var d=new Date(v);return isNaN(d)?'—':d.toLocaleString();}
function money(v,c){try{return new Intl.NumberFormat(undefined,{style:'currency',currency:c||'EGP'}).format(Number(v||0));}catch(e){return String(v||0)+' '+(c||'');}}
function db(){if(!window.StayFlowSupabase)throw new Error('Platform database client is not initialized. Reload and sign in again.');return window.StayFlowSupabase;}
function show(view){
 root.querySelectorAll('.sfpm-content > .sfpm-overview-view, .sfpm-content > section').forEach(function(s){s.hidden=true;});
 ['overview','companies','company-profile','subscriptions','moderation','bt','support-inbox','all-bookings','audit-logs'].forEach(function(k){var x=el('sfpm-'+k+'-view');if(x)x.hidden=(k!==view);});
 root.querySelectorAll('.sfpm-nav-item').forEach(function(x){x.classList.remove('active');});
 var group=root.querySelector('[data-group="'+(view==='all-bookings'?'bookings':'operations')+'"]');if(group)group.classList.add('active');
 root.querySelectorAll('.sfpm-subnav button').forEach(function(x){x.classList.toggle('active',x.dataset.page===view);});
 root.classList.remove('sfpm-mobile-open');
 if(view==='support-inbox')loadTickets();
 if(view==='all-bookings')loadBookings();
 if(view==='audit-logs')loadAudit();
}
root.querySelectorAll('[data-page="support-inbox"]').forEach(function(b){b.addEventListener('click',function(){show('support-inbox');});});
root.querySelectorAll('[data-page="all-bookings"]').forEach(function(b){b.addEventListener('click',function(){show('all-bookings');});});
root.querySelectorAll('[data-page="audit-logs"]').forEach(function(b){b.addEventListener('click',function(){show('audit-logs');});});

async function loadTickets(){
 var body=el('sfpm-ticket-rows');if(!body)return;body.innerHTML='<tr><td colspan="9">Loading tickets…</td></tr>';
 try{var r=await db().rpc('hv_support_admin_list_tickets',{p_status:el('sfpm-ticket-status').value||null,p_service_area:el('sfpm-ticket-area').value||null,p_limit:200});if(r.error)throw r.error;ticketCache=Array.isArray(r.data)?r.data:[];renderTickets();}
 catch(e){body.innerHTML='<tr><td colspan="9">'+esc(e.message||'Could not load tickets.')+'</td></tr>';el('sfpm-ticket-count').textContent='Access unavailable';}
}
function renderTickets(){
 var q=(el('sfpm-ticket-search').value||'').toLowerCase();
 var rows=ticketCache.filter(function(t){return [t.ticket_number,t.subject,t.requester_name,t.company_name,t.category,t.status].join(' ').toLowerCase().includes(q);});
 el('sfpm-ticket-count').textContent=rows.length+' tickets';
 el('sfpm-ticket-rows').innerHTML=rows.length?rows.map(function(t){return '<tr><td>#'+esc(t.ticket_number)+'</td><td>'+esc(t.service_area)+'</td><td>'+esc(t.subject)+'</td><td>'+esc(t.requester_name||'—')+'</td><td>'+esc(t.company_name||'—')+'</td><td>'+esc(t.priority)+'</td><td>'+esc(t.status.replace(/_/g,' '))+'</td><td>'+dt(t.updated_at)+'</td><td><button type="button" data-ticket-open="'+esc(t.id)+'">Open</button></td></tr>';}).join(''):'<tr><td colspan="9">No tickets found.</td></tr>';
 el('sfpm-ticket-rows').querySelectorAll('[data-ticket-open]').forEach(function(b){b.addEventListener('click',function(){openTicket(b.dataset.ticketOpen);});});
}
async function openTicket(id){
 var panel=el('sfpm-ticket-detail');panel.hidden=false;panel.innerHTML='<div class="sfpm-ticket-loading">Loading ticket…</div>';
 try{
  var r=await db().rpc('hv_support_admin_get_ticket',{p_ticket_id:id});if(r.error)throw r.error;
  var t=r.data.ticket,m=r.data.messages||[];
  var statusLabel={open:'Open',in_progress:'In Progress',waiting_for_customer:'Waiting for Customer',waiting_internal:'Waiting Internally',resolved:'Resolved',closed:'Closed'};
  var priorityLabel={low:'Low',normal:'Normal',high:'High',urgent:'Urgent'};
  panel.innerHTML=
   '<div class="sfpm-ticket-detail-head"><div class="sfpm-ticket-title-wrap"><button type="button" class="sfpm-ticket-back" id="sfpm-ticket-close"><i data-lucide="arrow-left"></i> Back to Inbox</button><div class="sfpm-ticket-title-line"><div><h2>Ticket #'+esc(t.ticket_number)+' — '+esc(t.subject)+'</h2><div class="sfpm-ticket-tags"><span><i data-lucide="layers"></i>'+esc(t.service_area)+'</span><b>·</b><span>'+esc(t.category)+'</span></div></div><div class="sfpm-ticket-head-meta"><span class="sfpm-ticket-status-pill '+esc(t.status)+'">'+esc(statusLabel[t.status]||t.status)+'</span><small>Created '+dt(t.created_at)+'</small><button type="button" class="sfpm-ticket-more" aria-label="Ticket actions"><i data-lucide="more-vertical"></i></button></div></div></div></div>'+
   '<section class="sfpm-ticket-info-grid" aria-label="Ticket information">'+
    '<div><i data-lucide="user-round"></i><span>Requester</span><strong>'+esc(t.requester_name||'—')+'</strong></div><div><i data-lucide="phone"></i><span>Phone</span><strong>'+esc(t.requester_phone||'—')+'</strong></div><div><i data-lucide="building-2"></i><span>Company</span><strong>'+esc(t.company_name||'—')+'</strong></div><div><i data-lucide="wallet"></i><span>Billing Account</span><strong>'+esc(t.billing_account_name||'—')+'</strong></div><div><i data-lucide="calendar-days"></i><span>Booking Reference</span><strong>'+esc(t.booking_id||'—')+'</strong></div><div><i data-lucide="layers-3"></i><span>Subscription ID</span><strong>'+esc(t.subscription_id||'—')+'</strong></div>'+
   '</section>'+
   '<section class="sfpm-ticket-workflow"><label><i data-lucide="list-checks"></i><span>Status</span><select id="sfpm-ticket-edit-status">'+Object.keys(statusLabel).map(function(x){return '<option value="'+x+'" '+(t.status===x?'selected':'')+'>'+statusLabel[x]+'</option>';}).join('')+'</select></label><label><i data-lucide="flag"></i><span>Priority</span><select id="sfpm-ticket-edit-priority">'+Object.keys(priorityLabel).map(function(x){return '<option value="'+x+'" '+(t.priority===x?'selected':'')+'>'+priorityLabel[x]+'</option>';}).join('')+'</select></label><label class="sfpm-ticket-assign"><i data-lucide="user-round-check"></i><span>Assign to</span><input id="sfpm-ticket-assignee" value="'+esc(t.assigned_to||'')+'" placeholder="Admin user UUID"></label><button type="button" class="sfpm-ticket-save" id="sfpm-ticket-save"><i data-lucide="check"></i> Save Changes</button></section>'+
   '<div class="sfpm-ticket-description"><i data-lucide="info"></i><p>'+esc(t.description||'No additional description provided.')+'</p></div>'+
   '<section class="sfpm-ticket-conversation"><header><h3><i data-lucide="message-circle"></i> Conversation</h3><span>'+m.length+' messages</span></header><div class="sfpm-ticket-thread">'+(m.length?m.map(function(x){return '<article class="sfpm-ticket-message '+(x.is_internal_note?'internal':'')+'"><div class="sfpm-ticket-message-avatar '+(x.sender_role==='support'?'support':'requester')+'">'+(x.sender_role==='support'?'S':'R')+'</div><div class="sfpm-ticket-message-body"><div class="sfpm-ticket-message-meta"><strong>'+esc(x.sender_name||x.sender_role)+(x.is_internal_note?' <em><i data-lucide="lock"></i> Internal Note</em>':'')+'</strong><time>'+dt(x.created_at)+'</time></div><p>'+esc(x.message)+'</p></div></article>';}).join(''):'<div class="sfpm-ticket-empty"><i data-lucide="message-square"></i><p>No messages yet.</p></div>')+'</div></section>'+
   '<section class="sfpm-ticket-composer"><div class="sfpm-ticket-compose-tabs"><button type="button" class="active" id="sfpm-compose-reply"><i data-lucide="message-circle"></i> Reply to Requester</button><button type="button" id="sfpm-compose-note"><i data-lucide="file-text"></i> Internal Note <i data-lucide="lock"></i></button></div><textarea id="sfpm-ticket-reply" rows="4" placeholder="Write a response to the requester…"></textarea><div class="sfpm-ticket-compose-foot"><span class="sfpm-ticket-compose-hint" id="sfpm-compose-hint">Your reply will be visible to the requester.</span><button type="button" class="sfpm-ticket-send" id="sfpm-ticket-send"><i data-lucide="send"></i> Send Reply</button></div></section>';
  if(window.lucide&&window.lucide.createIcons)window.lucide.createIcons({attrs:{'stroke-width':1.8}});
  var internal=false;
  function setMode(v){internal=v;el('sfpm-compose-reply').classList.toggle('active',!v);el('sfpm-compose-note').classList.toggle('active',v);el('sfpm-ticket-reply').placeholder=v?'Write an internal note for support staff…':'Write a response to the requester…';el('sfpm-compose-hint').textContent=v?'Internal note — hidden from the requester.':'Your reply will be visible to the requester.';el('sfpm-ticket-send').innerHTML=v?'<i data-lucide="lock"></i> Add Internal Note':'<i data-lucide="send"></i> Send Reply';if(window.lucide&&window.lucide.createIcons)window.lucide.createIcons();}
  el('sfpm-ticket-close').onclick=function(){panel.hidden=true;};
  el('sfpm-compose-reply').onclick=function(){setMode(false);};el('sfpm-compose-note').onclick=function(){setMode(true);};
  el('sfpm-ticket-save').onclick=async function(){var raw=el('sfpm-ticket-assignee').value.trim();if(raw&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(raw)){alert('Enter a valid Admin user UUID, or leave blank to unassign.');return;}var btn=el('sfpm-ticket-save');btn.disabled=true;try{var z=await db().rpc('hv_support_admin_update_ticket',{p_ticket_id:id,p_status:el('sfpm-ticket-edit-status').value,p_priority:el('sfpm-ticket-edit-priority').value,p_assigned_to:raw||null,p_update_assignment:true});if(z.error)throw z.error;await openTicket(id);await loadTickets();}catch(e){btn.disabled=false;alert(e.message||'Could not update ticket.');}};
  el('sfpm-ticket-send').onclick=async function(){var msg=el('sfpm-ticket-reply').value.trim();if(!msg)return;var btn=el('sfpm-ticket-send');btn.disabled=true;try{var z=await db().rpc('hv_support_admin_reply',{p_ticket_id:id,p_message:msg,p_is_internal_note:internal});if(z.error)throw z.error;await openTicket(id);await loadTickets();}catch(e){btn.disabled=false;alert(e.message||'Could not send response.');}};
 }catch(e){panel.innerHTML='<p class="sfpm-error">'+esc(e.message||'Could not open ticket.')+'</p><button type="button" id="sfpm-ticket-close">Close</button>';el('sfpm-ticket-close').onclick=function(){panel.hidden=true;};}
}
el('sfpm-tickets-refresh').addEventListener('click',loadTickets);
el('sfpm-ticket-search').addEventListener('input',renderTickets);
el('sfpm-ticket-area').addEventListener('change',loadTickets);
el('sfpm-ticket-status').addEventListener('change',loadTickets);

var bookingView=el('sfpm-all-bookings-view'),auditView=el('sfpm-audit-logs-view');
function dateOnly(v){return v?new Date(v).toLocaleDateString():'—';}
async function loadBookings(){var body=el('sfpm-booking-rows');body.innerHTML='<tr><td colspan="8">Loading…</td></tr>';try{var r=await db().rpc('hv_support_list_bookings',{p_limit:200});if(r.error)throw r.error;bookingCache=Array.isArray(r.data)?r.data:[];renderBookings();}catch(e){body.innerHTML='<tr><td colspan="8">'+esc(e.message)+'</td></tr>';}}
function renderBookings(){var q=(el('sfpm-booking-search').value||'').toLowerCase(),rows=bookingCache.filter(function(x){return [x.id,x.listing_title,x.booking_status,x.payment_status].join(' ').toLowerCase().includes(q);});el('sfpm-booking-count').textContent=rows.length+' bookings';el('sfpm-booking-rows').innerHTML=rows.length?rows.map(function(x){return '<tr><td>'+esc(x.id.slice(0,8))+'</td><td>'+esc(x.listing_title||'—')+'</td><td>'+dateOnly(x.check_in)+' – '+dateOnly(x.check_out)+'</td><td>'+esc(x.booking_status)+'</td><td>'+esc(x.payment_status)+'</td><td>'+money(x.total_amount,x.booking_currency)+'</td><td>'+dateOnly(x.created_at)+'</td><td><button type="button" data-booking-open="'+esc(x.id)+'">View details</button></td></tr>';}).join(''):'<tr><td colspan="8">No bookings found.</td></tr>';el('sfpm-booking-rows').querySelectorAll('[data-booking-open]').forEach(function(b){b.onclick=function(){openBooking(b.dataset.bookingOpen);};});}
function askSupportReason(){
 return new Promise(function(resolve){
  var overlay=document.createElement('div');overlay.className='sfpm-reason-overlay';
  overlay.innerHTML='<div class="sfpm-reason-box" role="dialog" aria-modal="true" aria-labelledby="sfpm-reason-title"><div class="sfpm-reason-head"><div class="sfpm-reason-icon">i</div><div><h2 id="sfpm-reason-title">Restricted Booking Access</h2><p>Enter a reason to access this booking.</p></div><button type="button" class="sfpm-reason-x" aria-label="Close">×</button></div><label for="sfpm-reason-input">Support reason</label><textarea id="sfpm-reason-input" maxlength="500" placeholder="Describe why you need to view this booking…"></textarea><div class="sfpm-reason-foot"><span class="sfpm-reason-hint">8–500 characters. This access is recorded in the audit log.</span><span class="sfpm-reason-count">0 / 500</span></div><p class="sfpm-reason-error" aria-live="polite"></p><div class="sfpm-reason-actions"><button type="button" class="sfpm-reason-cancel">Cancel</button><button type="button" class="sfpm-reason-submit" disabled>Continue</button></div></div>';
  document.body.appendChild(overlay);
  var input=overlay.querySelector('textarea'),submit=overlay.querySelector('.sfpm-reason-submit'),count=overlay.querySelector('.sfpm-reason-count'),error=overlay.querySelector('.sfpm-reason-error'),done=false;
  function finish(value){if(done)return;done=true;document.removeEventListener('keydown',onKey);overlay.remove();resolve(value);}
  function onKey(e){if(e.key==='Escape')finish(null);if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();submit.click();}}
  function validate(){var n=input.value.trim().length;count.textContent=n+' / 500';submit.disabled=n<8||n>500;error.textContent=n>0&&n<8?'Please enter at least 8 characters.':'';}
  overlay.querySelector('.sfpm-reason-x').onclick=function(){finish(null);};
  overlay.querySelector('.sfpm-reason-cancel').onclick=function(){finish(null);};
  overlay.addEventListener('click',function(e){if(e.target===overlay)finish(null);});
  input.addEventListener('input',validate);
  submit.onclick=function(){var value=input.value.trim();if(value.length<8||value.length>500){validate();return;}finish(value);};
  document.addEventListener('keydown',onKey);setTimeout(function(){input.focus();},0);
 });
}
async function openBooking(id){var reason=await askSupportReason();if(!reason)return;var panel=el('sfpm-booking-detail');panel.hidden=false;panel.innerHTML='<p>Verifying access…</p>';try{var r=await db().rpc('hv_support_get_booking_details',{p_booking_id:id,p_access_reason:reason.trim()});if(r.error)throw r.error;var d=r.data,b=d.booking||{},g=d.guest||{},h=d.host||{},l=d.listing||{};panel.innerHTML='<h2>Booking details</h2><p>Guest: '+esc(g.full_name)+' · '+esc(g.phone)+'</p><p>Host: '+esc(h.full_name)+' · '+esc(h.phone)+'</p><p>Listing: '+esc(l.title)+'</p><p>'+dateOnly(b.check_in)+' – '+dateOnly(b.check_out)+' · '+esc(b.booking_status)+'</p><button id="sfpm-booking-detail-close">Close</button>';el('sfpm-booking-detail-close').onclick=function(){panel.hidden=true;};loadAudit();}catch(e){panel.innerHTML='<p>'+esc(e.message)+'</p>';}}
async function loadAudit(){var body=el('sfpm-audit-rows');body.innerHTML='<tr><td colspan="4">Loading…</td></tr>';try{var r=await db().rpc('hv_support_list_access_audit',{p_limit:200});if(r.error)throw r.error;var rows=Array.isArray(r.data)?r.data:[];body.innerHTML=rows.length?rows.map(function(x){return '<tr><td>'+dt(x.accessed_at)+'</td><td>'+esc(x.actor_name||x.actor_user_id)+'</td><td>'+esc(x.booking_id)+'</td><td>'+esc(x.access_reason)+'</td></tr>';}).join(''):'<tr><td colspan="4">No records.</td></tr>';}catch(e){body.innerHTML='<tr><td colspan="4">'+esc(e.message)+'</td></tr>';}}
el('sfpm-bookings-refresh').addEventListener('click',loadBookings);el('sfpm-booking-search').addEventListener('input',renderBookings);el('sfpm-audit-refresh').addEventListener('click',loadAudit);
})();
