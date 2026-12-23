(function(){
'use strict';
var root=document.getElementById('sf-purchasing-panel');if(!root||root.dataset.ready==='1')return;root.dataset.ready='1';
var db,userId,profile,scope,role='guest',properties=[],maintenance=[],requests=[],items=[],paymentRequests=[],payments=[],deliveries=[],receipts=[],activities=[],selectedRequestId=null,detailTab='details',page=1,pageSize=6,filters={q:'',status:'all',property:'all'};
var $=function(id){return document.getElementById(id);};
var esc=function(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});};
var money=function(v,c){try{return new Intl.NumberFormat('en-US',{style:'currency',currency:c||'EGP',maximumFractionDigits:2}).format(Number(v||0));}catch(e){return Number(v||0).toFixed(2)+' '+(c||'');}};
var date=function(v){return v?new Date(v+'T00:00:00').toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'}):'—';};
var manager=function(){return role==='owner'||role==='admin';};
function message(s){$('sf-pm-form-error').textContent=s||'';}
function waitReady(){return new Promise(function(resolve,reject){var start=Date.now(),t=setInterval(function(){if(window.StayFlowReady){clearInterval(t);Promise.resolve(window.StayFlowReady).then(resolve).catch(reject);}else if(Date.now()-start>15000){clearInterval(t);reject(new Error('Authentication is not ready.'));}},100);});}
async function init(){
 db=await waitReady();var sr=await db.auth.getSession();if(sr.error)throw sr.error;if(!sr.data.session){root.innerHTML='<p class="sf-pm-empty">Please sign in to access Purchasing Management.</p>';return;}userId=sr.data.session.user.id;
 var pr=await db.from('profiles').select('id,company_id,role,is_active,department').eq('id',userId).maybeSingle();if(pr.error)throw pr.error;profile=pr.data;
 if(!profile||!profile.is_active){root.innerHTML='<p class="sf-pm-empty">An active SaaS account is required.</p>';return;}
 if(profile.company_id){
   role=profile.role;
   var br=await db.rpc('sf_pm_current_billing_account_id');
   if(br.error)throw br.error;scope={billingAccountId:br.data||null,companyId:profile.company_id,personal:false};
 }else{
   var prsn=await db.rpc('sf_pm_current_billing_account_id');
   if(prsn.error)throw prsn.error;if(!prsn.data){root.innerHTML='<p class="sf-pm-empty">Purchasing Management is available to active SaaS accounts only.</p>';return;}
   role='owner';scope={billingAccountId:prsn.data,companyId:null,personal:true};
 }
 if(!scope.billingAccountId){root.innerHTML='<p class="sf-pm-empty">No active billing account is linked to this SaaS workspace.</p>';return;}
 if(!manager()&&!(role==='employee'&&String(profile.department||'').trim().toLowerCase()==='maintenance')){root.innerHTML='<p class="sf-pm-empty">You do not have permission to access Purchasing Management.</p>';return;}
 buildForm();await loadReference();bind();addItemRow();await loadAll();
}
async function loadReference(){
 var pq=db.from('properties').select('id,property_name,building,apartment,company_id,billing_account_id');
 if(scope.personal)pq=pq.eq('billing_account_id',scope.billingAccountId).is('company_id',null);else pq=pq.eq('company_id',scope.companyId);
 var p=await pq.order('property_name');if(p.error)throw p.error;properties=p.data||[];
 $('sf-pm-property').innerHTML='<option value="">No specific property</option>'+properties.map(function(x){return '<option value="'+esc(x.id)+'">'+esc([x.property_name,x.building?'Building '+x.building:'',x.apartment?'Unit '+x.apartment:''].filter(Boolean).join(' · '))+'</option>';}).join('');
 $('sf-pm-property-filter').innerHTML='<option value="all">All properties</option>'+properties.map(function(x){return '<option value="'+esc(x.id)+'">'+esc(x.property_name)+'</option>';}).join('');
 if(!scope.personal){
  var mq=db.from('maintenance_requests').select('id,title,property_id,assigned_to,created_by,status').eq('company_id',scope.companyId).not('status','in','(closed,cancelled)');
  if(role==='employee')mq=mq.or('assigned_to.eq.'+userId+',created_by.eq.'+userId);
  var m=await mq.order('requested_at',{ascending:false});if(m.error)throw m.error;maintenance=m.data||[];
 }
 $('sf-pm-maintenance').innerHTML='<option value="">Not linked</option>'+maintenance.map(function(x){return '<option value="'+esc(x.id)+'">'+esc(x.title+' · '+x.status)+'</option>';}).join('');
 // Maintenance linking is optional for every authorized requester.
}
async function loadAll(){
 var a=await db.from('maintenance_purchase_requests').select('*').eq('billing_account_id',scope.billingAccountId).order('created_at',{ascending:false});if(a.error)throw a.error;requests=a.data||[];
 var ids=requests.map(function(x){return x.id;});
 if(!ids.length){items=[];paymentRequests=[];payments=[];deliveries=[];receipts=[];activities=[];render();return;}
 var rs=await Promise.all([
  db.from('maintenance_purchase_items').select('*').in('purchase_request_id',ids),
  db.from('maintenance_purchase_payment_requests').select('*').in('purchase_request_id',ids),
  db.from('maintenance_purchase_deliveries').select('*').in('purchase_request_id',ids),
  db.from('maintenance_purchase_activity').select('*').in('purchase_request_id',ids)
 ]);
 rs.forEach(function(x){if(x.error)throw x.error;});
 items=rs[0].data||[];paymentRequests=rs[1].data||[];deliveries=rs[2].data||[];activities=rs[3].data||[];
 var itemIds=items.map(function(i){return i.id;});if(itemIds.length){var rec=await db.from('maintenance_purchase_receipts').select('*').in('purchase_item_id',itemIds);if(rec.error)throw rec.error;receipts=rec.data||[];}else receipts=[];
 var pids=paymentRequests.map(function(x){return x.id;});
 if(pids.length){var pay=await db.from('maintenance_purchase_payments').select('*').in('payment_request_id',pids);if(pay.error)throw pay.error;payments=pay.data||[];}else payments=[];
 render();
}
function buildForm(){
 $('sf-pm-create-box').innerHTML=`
 <div class="sf-pm-modal-dialog" role="dialog" aria-modal="true" aria-labelledby="sf-pm-modal-title">
 <div class="sf-pm-wizard-head"><div><span class="sf-pm-eyebrow">PURCHASE WORKFLOW</span><h3 id="sf-pm-modal-title">New Purchase Request</h3><p>Enter details, add items, then review before submitting.</p></div><button type="button" class="sf-pm-close" id="sf-pm-cancel">×</button></div>
 <div class="sf-pm-steps"><div class="sf-pm-step active" data-step-indicator="1"><b>1</b><span>Request details</span></div><i></i><div class="sf-pm-step" data-step-indicator="2"><b>2</b><span>Items & supplier</span></div><i></i><div class="sf-pm-step" data-step-indicator="3"><b>3</b><span>Review</span></div></div>
 <section class="sf-pm-step-panel" data-step-panel="1"><div class="sf-pm-section-title"><b>01</b><div><strong>Request information</strong><small>What do you need to purchase?</small></div></div><div class="sf-pm-form-grid">
 <label class="sf-pm-field-wide">Request title *<input id="sf-pm-title" maxlength="160" placeholder="e.g. AC compressor replacement"></label>
 <label>Property / Unit<select id="sf-pm-property"><option value="">No specific property</option></select></label><label>Currency<select id="sf-pm-currency"><option>EGP</option><option>USD</option><option>EUR</option><option>SAR</option><option>AED</option><option>GBP</option></select></label>
 <label class="sf-pm-field-wide">Maintenance request<select id="sf-pm-maintenance"><option value="">Not linked</option></select><small>Optional: link this purchase to a maintenance request. Leave empty for a general purchase.</small></label>
 <label class="sf-pm-field-wide">Purpose / Notes<textarea id="sf-pm-purpose" rows="3" placeholder="Explain why this purchase is needed..."></textarea></label></div></section>
 <section class="sf-pm-step-panel" data-step-panel="2" hidden><div class="sf-pm-section-title"><b>02</b><div><strong>Purchase items</strong><small>Add each item, its quantity and unit price.</small></div></div>
 <div class="sf-pm-items-head"><h4>Items list</h4><button type="button" class="sf-pm-secondary" id="sf-pm-add-item">+ Add item</button></div><div id="sf-pm-item-rows"></div>
 <div class="sf-pm-form-grid sf-pm-supplier-grid"><label>Supplier name<input id="sf-pm-supplier" maxlength="160" placeholder="Supplier / vendor"></label><label>Expected delivery date<input id="sf-pm-expected" type="date"></label><label class="sf-pm-field-wide">Supplier reference / notes<input id="sf-pm-supplier-notes" maxlength="240" placeholder="Optional reference or delivery note"></label></div>
 <div class="sf-pm-live-total"><span>Estimated request total</span><strong id="sf-pm-live-total">EGP 0.00</strong></div></section>
 <section class="sf-pm-step-panel" data-step-panel="3" hidden><div class="sf-pm-section-title"><b>03</b><div><strong>Review request</strong><small>Check the information before sending it for approval.</small></div></div><div id="sf-pm-review-summary" class="sf-pm-review"></div></section>
 <div id="sf-pm-form-error" class="sf-pm-form-error" role="alert"></div><div class="sf-pm-wizard-actions"><button type="button" class="sf-pm-secondary" id="sf-pm-back" hidden>Back</button><span class="sf-pm-action-spacer"></span><button type="button" class="sf-pm-secondary" id="sf-pm-draft">Save draft</button><button type="button" class="sf-pm-primary" id="sf-pm-next">Continue</button><button type="button" class="sf-pm-primary" id="sf-pm-save" hidden>Submit for approval</button></div>
 </div>`;
 setWizardStep(1);
}
var wizardStep=1;
function setWizardStep(n){wizardStep=n;document.querySelectorAll('[data-step-panel]').forEach(function(p){p.hidden=Number(p.dataset.stepPanel)!==n;});document.querySelectorAll('[data-step-indicator]').forEach(function(p){var v=Number(p.dataset.stepIndicator);p.classList.toggle('active',v===n);p.classList.toggle('done',v<n);});$('sf-pm-back').hidden=n===1;$('sf-pm-next').hidden=n===3;$('sf-pm-save').hidden=n!==3;$('sf-pm-draft').hidden=n!==1;if(n===3)renderReview();message('');}
function itemValues(){return Array.prototype.slice.call($('sf-pm-item-rows').querySelectorAll('.sf-pm-item-row')).map(function(r){return {name:r.querySelector('[data-item-name]').value.trim(),quantity:Number(r.querySelector('[data-item-qty]').value),unit:r.querySelector('[data-item-unit]').value.trim()||'piece',unit_price:Number(r.querySelector('[data-item-price]').value)};});}
function itemTotal(){return itemValues().reduce(function(s,i){return s+(Number.isFinite(i.quantity)&&Number.isFinite(i.unit_price)?i.quantity*i.unit_price:0);},0);}
function updateItemTotals(){ $('sf-pm-item-rows').querySelectorAll('.sf-pm-item-row').forEach(function(r){var q=Number(r.querySelector('[data-item-qty]').value),p=Number(r.querySelector('[data-item-price]').value);r.querySelector('[data-line-total]').textContent=money(q>0&&p>=0?q*p:0,$('sf-pm-currency').value);});$('sf-pm-live-total').textContent=money(itemTotal(),$('sf-pm-currency').value);}
function addItemRow(){var wrap=$('sf-pm-item-rows'),row=document.createElement('div');row.className='sf-pm-item-row';row.innerHTML='<div class="sf-pm-item-main"><label>Item name *<input data-item-name placeholder="e.g. AC compressor"></label><div class="sf-pm-item-fields"><label>Quantity<input data-item-qty type="number" min="0.001" step="0.001" value="1"></label><label>Unit<select data-item-unit><option value="piece">Piece</option><option value="set">Set</option><option value="meter">Meter</option><option value="kg">Kg</option><option value="liter">Liter</option><option value="box">Box</option><option value="other">Other</option></select></label><label>Unit price<input data-item-price type="number" min="0" step="0.01" placeholder="0.00"></label></div><div class="sf-pm-line-total"><span>Line total</span><strong data-line-total>—</strong></div></div><button type="button" class="sf-pm-remove-item">×</button>';row.querySelectorAll('input,select').forEach(function(el){el.addEventListener('input',updateItemTotals);el.addEventListener('change',updateItemTotals);});row.querySelector('button').addEventListener('click',function(){if(wrap.children.length>1){row.remove();updateItemTotals();}});wrap.appendChild(row);updateItemTotals();}
function validateStep(n){if(n===1){if(!$('sf-pm-title').value.trim()){message('Enter a request title before continuing.');return false;}}if(n===2){var a=itemValues();if(!a.length||a.some(function(i){return !i.name||!Number.isFinite(i.quantity)||i.quantity<=0||!Number.isFinite(i.unit_price)||i.unit_price<0;})){message('Complete every item with a name, valid quantity and unit price.');return false;}}return true;}
function renderReview(){var c=$('sf-pm-currency').value,p=$('sf-pm-property'),m=$('sf-pm-maintenance'),purchaseType=m.value?'Maintenance Purchase':'General Purchase',ih=itemValues().map(function(i){return '<div class="sf-pm-review-item"><span>'+esc(i.name)+' · '+esc(i.quantity)+' '+esc(i.unit)+'</span><strong>'+money(i.quantity*i.unit_price,c)+'</strong></div>';}).join('');$('sf-pm-review-summary').innerHTML='<div class="sf-pm-review-grid"><div><small>Purchase type</small><strong>'+purchaseType+'</strong></div><div><small>Request title</small><strong>'+esc($('sf-pm-title').value)+'</strong></div><div><small>Property / Unit</small><strong>'+esc(p.options[p.selectedIndex].text)+'</strong></div><div><small>Maintenance request</small><strong>'+esc(m.options[m.selectedIndex].text)+'</strong></div><div><small>Supplier</small><strong>'+esc($('sf-pm-supplier').value||'Not specified')+'</strong></div><div><small>Expected delivery</small><strong>'+esc($('sf-pm-expected').value||'Not specified')+'</strong></div></div><h4>Items</h4>'+ih+'<div class="sf-pm-review-total"><span>Estimated total</span><strong>'+money(itemTotal(),c)+'</strong></div><p>'+esc($('sf-pm-purpose').value||'No additional notes')+'</p>';}
function statusLabel(s){return String(s||'').replace(/_/g,' ');}
function filteredRequests(){
 return requests.filter(function(x){
  var prop=properties.find(function(p){return p.id===x.property_id;});
  var q=(filters.q||'').toLowerCase();
  var hay=[x.request_title,x.id,x.supplier_name,prop&&prop.property_name].join(' ').toLowerCase();
  return (!q||hay.indexOf(q)>=0)&&(filters.status==='all'||x.status===filters.status)&&(filters.property==='all'||x.property_id===filters.property);
 });
}
function render(){
 var total=requests.length,pending=requests.filter(function(x){return x.status==='pending_approval';}).length;
 var approved=requests.reduce(function(s,x){return s+Number(x.approved_total||0);},0);
 var paid=payments.reduce(function(s,x){return s+Number(x.amount||0);},0);
 $('sf-pm-kpi-total').textContent=total;$('sf-pm-kpi-pending').textContent=pending;$('sf-pm-kpi-approved').textContent=money(approved,'EGP');$('sf-pm-kpi-paid').textContent=money(paid,'EGP');
 var list=filteredRequests(),pages=Math.max(1,Math.ceil(list.length/pageSize));page=Math.min(page,pages);
 $('sf-pm-list-count').textContent=list.length+' of '+total+' requests';
 $('sf-pm-list').innerHTML=list.length?list.slice((page-1)*pageSize,page*pageSize).map(renderCard).join(''):'<div class="sf-pm-empty">No purchase requests match these filters.</div>';
 $('sf-pm-pagination').innerHTML='<span>Showing '+(list.length?(page-1)*pageSize+1:0)+'–'+Math.min(page*pageSize,list.length)+' of '+list.length+'</span><div><button type="button" data-page="-1" '+(page===1?'disabled':'')+'>‹</button><b>'+page+' / '+pages+'</b><button type="button" data-page="1" '+(page===pages?'disabled':'')+'>›</button></div>';
 if(selectedRequestId&&!requests.some(function(x){return x.id===selectedRequestId;}))selectedRequestId=null;
 renderDetail();
}
function renderCard(x){
 var its=items.filter(function(i){return i.purchase_request_id===x.id;});
 var del=deliveries.find(function(d){return d.purchase_request_id===x.id;});
 var prop=properties.find(function(p){return p.id===x.property_id;});
 var paid=paymentRequests.filter(function(p){return p.purchase_request_id===x.id;}).reduce(function(s,p){return s+payments.filter(function(y){return y.payment_request_id===p.id;}).reduce(function(a,y){return a+Number(y.amount||0);},0);},0);
 return '<button type="button" class="sf-pm-request-card '+(selectedRequestId===x.id?'selected':'')+'" data-select-request="'+esc(x.id)+'" aria-pressed="'+(selectedRequestId===x.id)+'"><div class="sf-pm-request-card-top"><strong>'+esc(x.request_title)+'</strong><span class="sf-pm-status sf-pm-status-'+esc(x.status)+'">'+esc(statusLabel(x.status))+'</span></div><div class="sf-pm-request-number">'+esc(String(x.id).slice(0,8).toUpperCase())+' · '+date(String(x.created_at||'').slice(0,10))+' · '+(x.maintenance_request_id?'Maintenance Purchase':'General Purchase')+'</div><div class="sf-pm-request-card-bottom"><span>'+esc(prop?prop.property_name:'General purchase')+'</span><strong>'+money(x.requested_total,x.currency)+'</strong></div><div class="sf-pm-request-card-meta"><span>'+its.length+' item'+(its.length===1?'':'s')+'</span><span>Paid '+money(paid,x.currency)+'</span><span>'+esc(del&&del.supplier_name||'No supplier')+'</span></div><span class="sf-pm-card-chevron">›</span></button>';
}
function renderDetail(){
 var host=$('sf-pm-detail');if(!selectedRequestId){host.hidden=true;host.innerHTML='';return;}
 var x=requests.find(function(z){return z.id===selectedRequestId;});if(!x){host.hidden=true;return;}
 host.hidden=false;
 var its=items.filter(function(i){return i.purchase_request_id===x.id;}),prs=paymentRequests.filter(function(p){return p.purchase_request_id===x.id;}),del=deliveries.find(function(d){return d.purchase_request_id===x.id;}),prop=properties.find(function(p){return p.id===x.property_id;});
 var paid=prs.reduce(function(s,p){return s+payments.filter(function(y){return y.payment_request_id===p.id;}).reduce(function(a,y){return a+Number(y.amount||0);},0);},0);
 var received=receipts.reduce(function(s,r){return s+Number(r.quantity_received||0);},0);
 var tabs=[['details','Details'],['items','Items ('+its.length+')'],['payments','Payments'],['receiving','Receiving'],['activity','Activity']];
 var body='';
 if(detailTab==='details')body='<div class="sf-pm-detail-grid"><div><small>Purchase type</small><strong>'+(x.maintenance_request_id?'Maintenance Purchase':'General Purchase')+'</strong></div><div><small>Property / Unit</small><strong>'+esc(prop?[prop.property_name,prop.building,prop.apartment].filter(Boolean).join(' · '):'Not linked')+'</strong></div><div><small>Supplier</small><strong>'+esc(del&&del.supplier_name||'Not specified')+'</strong></div><div><small>Expected delivery</small><strong>'+date(del&&del.expected_delivery_date||x.expected_delivery_date)+'</strong></div><div><small>Delivery status</small><strong>'+esc(statusLabel(del&&del.delivery_status||'not_ordered'))+'</strong></div><div class="wide"><small>Purpose / Notes</small><strong>'+esc(x.purpose||'—')+'</strong></div></div>';
 if(detailTab==='items')body=its.length?its.map(function(i){return '<div class="sf-pm-detail-row"><span><b>'+esc(i.item_name)+'</b><small>'+esc(i.quantity)+' '+esc(i.unit)+' × '+money(i.unit_price,x.currency)+'</small></span><strong>'+money(i.line_total,x.currency)+'</strong></div>';}).join(''):'<p class="sf-pm-muted">No items recorded.</p>';
 if(detailTab==='payments')body=prs.length?prs.map(function(p){var pp=payments.filter(function(y){return y.payment_request_id===p.id;});var val=pp.reduce(function(s,y){return s+Number(y.amount||0);},0);var h='<div class="sf-pm-detail-row"><span><b>'+money(p.requested_amount,x.currency)+' · '+esc(statusLabel(p.status))+'</b><small>'+esc(p.purpose||'Payment request')+' · Paid '+money(val,x.currency)+'</small></span>';if(p.status==='pending_approval'&&manager())h+='<button data-action="approve-payment" data-id="'+p.id+'">Approve</button><button data-action="reject-payment" data-id="'+p.id+'">Reject</button>';if(['approved','partially_paid'].includes(p.status)&&manager())h+='<button data-action="record-payment" data-id="'+p.id+'">Record payment</button>';return h+'</div>';}).join(''):'<p class="sf-pm-muted">No payment requests yet.</p>';
 if(detailTab==='receiving')body=its.map(function(i){var rr=receipts.filter(function(r){return r.purchase_item_id===i.id;}),qty=rr.reduce(function(s,r){return s+Number(r.quantity_received||0);},0);return '<div class="sf-pm-detail-row"><span><b>'+esc(i.item_name)+'</b><small>Received '+qty+' / '+esc(i.quantity)+' '+esc(i.unit)+'</small></span><button data-action="receive" data-id="'+i.id+'">Record receiving</button></div>';}).join('')||'<p class="sf-pm-muted">No items to receive.</p>';
 if(detailTab==='activity')body=activities.filter(function(v){return v.purchase_request_id===x.id;}).sort(function(a,b){return new Date(b.created_at||0)-new Date(a.created_at||0);}).map(function(v){return '<div class="sf-pm-activity-row"><b>'+esc(statusLabel(v.activity_type))+'</b><small>'+esc(v.created_at?new Date(v.created_at).toLocaleString():'')+'</small><p>'+esc(typeof v.details==='string'?v.details:JSON.stringify(v.details||{}))+'</p></div>';}).join('')||'<p class="sf-pm-muted">No activity has been recorded.</p>';
 var actions='';if(x.status==='draft')actions+='<button class="sf-pm-secondary" data-action="submit" data-id="'+x.id+'">Submit for approval</button>';if(x.status==='pending_approval'&&manager())actions+='<button class="sf-pm-primary" data-action="approve" data-id="'+x.id+'">Approve</button><button class="sf-pm-secondary" data-action="reject" data-id="'+x.id+'">Reject</button>';if(['approved','partially_paid'].includes(x.status))actions+='<button class="sf-pm-secondary" data-action="payment-request" data-id="'+x.id+'">Request payment</button>';actions+='<button class="sf-pm-secondary" data-action="delivery" data-id="'+x.id+'">Update delivery</button>';
 host.innerHTML='<div class="sf-pm-detail-head"><div><span class="sf-pm-detail-id">'+esc(String(x.id).slice(0,8).toUpperCase())+'</span><span class="sf-pm-status sf-pm-status-'+esc(x.status)+'">'+esc(statusLabel(x.status))+'</span><h3>'+esc(x.request_title)+'</h3><small>Created '+new Date(x.created_at).toLocaleString()+'</small></div><button type="button" class="sf-pm-detail-close" data-close-detail aria-label="Close">×</button></div><div class="sf-pm-detail-tabs">'+tabs.map(function(t){return '<button type="button" data-detail-tab="'+t[0]+'" class="'+(detailTab===t[0]?'active':'')+'">'+t[1]+'</button>';}).join('')+'</div><div class="sf-pm-detail-content">'+body+'</div><div class="sf-pm-detail-financial"><span>Requested <b>'+money(x.requested_total,x.currency)+'</b></span><span>Approved <b>'+money(x.approved_total,x.currency)+'</b></span><span>Paid <b>'+money(paid,x.currency)+'</b></span><span>Remaining <b>'+money(Math.max(0,Number(x.approved_total||0)-paid),x.currency)+'</b></span></div><div class="sf-pm-detail-actions">'+actions+'</div>';
}
async function createRequest(saveDraft){message('');if(!validateStep(1)||!validateStep(2))return;var list=itemValues(),btn=$('sf-pm-save');btn.disabled=true;$('sf-pm-draft').disabled=true;btn.textContent=saveDraft?'Saving…':'Submitting…';try{var r=await db.rpc('sf_pm_create_purchase_request',{p_billing_account_id:scope.billingAccountId,p_property_id:$('sf-pm-property').value||null,p_maintenance_request_id:$('sf-pm-maintenance').value||null,p_request_title:$('sf-pm-title').value.trim(),p_purpose:$('sf-pm-purpose').value.trim()||null,p_currency:$('sf-pm-currency').value,p_items:list});if(r.error)throw r.error;var supplier=$('sf-pm-supplier').value.trim(),expected=$('sf-pm-expected').value||null,tracking=$('sf-pm-supplier-notes').value.trim()||null;if(supplier||expected||tracking){var d=await db.rpc('sf_pm_update_delivery',{p_purchase_request_id:r.data,p_supplier_name:supplier||null,p_expected_delivery_date:expected,p_delivery_status:'not_ordered',p_tracking_reference:tracking,p_notes:null});if(d.error)throw d.error;}if(!saveDraft){var sub=await db.rpc('sf_pm_submit_purchase_request',{p_purchase_request_id:r.data});if(sub.error)throw sub.error;}$('sf-pm-title').value='';$('sf-pm-purpose').value='';$('sf-pm-supplier').value='';$('sf-pm-expected').value='';$('sf-pm-supplier-notes').value='';$('sf-pm-item-rows').innerHTML='';addItemRow();closePurchaseModal();setWizardStep(1);await loadAll();}catch(e){message(e.message||'Could not save purchase request.');}finally{btn.disabled=false;$('sf-pm-draft').disabled=false;btn.textContent='Submit for approval';}}
async function act(action,id){
 var x=requests.find(function(z){return z.id===id;});var r;
 if(action==='submit'){r=await db.rpc('sf_pm_submit_purchase_request',{p_purchase_request_id:id});}
 else if(action==='approve'||action==='reject'){
  var approve=action==='approve';
  if(!window.HostavationModal)throw new Error('Hostavation Modal System is not loaded. Refresh the page and try again.');
  var form=await window.HostavationModal.show({title:approve?'Approve Purchase Request':'Reject Purchase Request',description:approve?'Set the approved amount. It cannot exceed the requested total.':'Add an optional reason for rejecting this request.',confirmLabel:approve?'Approve request':'Reject request',fields:(approve?[{name:'amount',label:'Approved amount (max '+money(x.requested_total,x.currency)+')',type:'number',value:x.requested_total,min:0.01,max:x.requested_total,step:'0.01',required:true}]:[]).concat([{name:'notes',label:approve?'Approval notes (optional)':'Rejection reason (optional)',type:'textarea',placeholder:'Add notes for the activity history'}])});
  if(!form)return;
  var amt=approve?Number(form.amount):null;
  if(approve&&(!Number.isFinite(amt)||amt<=0||amt>Number(x.requested_total))){await window.HostavationModal.alert({title:'Invalid approved amount',message:'The approved amount must be greater than zero and cannot exceed the requested total.'});return;}
  r=await db.rpc('sf_pm_review_purchase_request',{p_purchase_request_id:id,p_approve:approve,p_approved_total:amt,p_notes:form.notes.trim()||null});
 }else if(action==='payment-request'){
  if(!window.HostavationModal)throw new Error('Hostavation Modal System is not loaded.');
  var pf=await window.HostavationModal.show({title:'Request Payment',description:'Enter the requested advance or payment details.',confirmLabel:'Send request',fields:[{name:'amount',label:'Payment / advance amount',type:'number',min:0.01,step:'0.01',required:true},{name:'purpose',label:'Purpose of payment',type:'text',placeholder:'e.g. 50% advance',required:true}]});
  if(!pf)return;var amount=Number(pf.amount);if(!Number.isFinite(amount)||amount<=0)throw new Error('Enter a valid payment amount.');
  r=await db.rpc('sf_pm_create_payment_request',{p_purchase_request_id:id,p_amount:amount,p_purpose:pf.purpose.trim()});
 }else if(action==='approve-payment'||action==='reject-payment'){
  if(!window.HostavationModal)throw new Error('Hostavation Modal System is not loaded.');
  var review=await window.HostavationModal.show({title:action==='approve-payment'?'Approve Payment Request':'Reject Payment Request',description:'Add an optional review note.',confirmLabel:action==='approve-payment'?'Approve':'Reject',fields:[{name:'notes',label:'Review notes (optional)',type:'textarea'}]});
  if(!review)return;
  r=await db.rpc('sf_pm_review_payment_request',{p_payment_request_id:id,p_approve:action==='approve-payment',p_notes:(review.notes||'').trim()||null});
 }else if(action==='record-payment'){
  if(!window.HostavationModal)throw new Error('Hostavation Modal System is not loaded.');
  var paymentForm=await window.HostavationModal.show({title:'Record Payment',description:'Record the amount actually paid to the supplier.',confirmLabel:'Save payment',fields:[{name:'amount',label:'Amount actually disbursed',type:'number',min:0.01,step:'0.01',required:true},{name:'method',label:'Payment method',type:'text',placeholder:'Cash, bank transfer, card…',required:true},{name:'reference',label:'Reference number (optional)',type:'text'}]});
  if(!paymentForm)return;var pay=Number(paymentForm.amount);if(!Number.isFinite(pay)||pay<=0)throw new Error('Enter a valid payment amount.');
  r=await db.rpc('sf_pm_record_payment',{p_payment_request_id:id,p_amount:pay,p_payment_method:paymentForm.method.trim(),p_reference_number:paymentForm.reference.trim()||null,p_paid_at:new Date().toISOString(),p_notes:null});
 }else if(action==='delivery'){
  if(!window.HostavationModal)throw new Error('Hostavation Modal System is not loaded.');
  var deliveryForm=await window.HostavationModal.show({title:'Update Delivery',description:'Update supplier and delivery information.',confirmLabel:'Save delivery',fields:[{name:'supplier',label:'Supplier name',type:'text'},{name:'expected',label:'Expected delivery date',type:'date'},{name:'state',label:'Delivery status',type:'select',value:'ordered',options:[{value:'not_ordered',label:'Not ordered'},{value:'ordered',label:'Ordered'},{value:'in_transit',label:'In transit'},{value:'partially_delivered',label:'Partially delivered'},{value:'delivered',label:'Delivered'},{value:'delayed',label:'Delayed'},{value:'cancelled',label:'Cancelled'}]},{name:'tracking',label:'Tracking / reference (optional)',type:'text'}]});
  if(!deliveryForm)return;
  r=await db.rpc('sf_pm_update_delivery',{p_purchase_request_id:id,p_supplier_name:deliveryForm.supplier.trim()||null,p_expected_delivery_date:deliveryForm.expected||null,p_delivery_status:deliveryForm.state,p_tracking_reference:deliveryForm.tracking.trim()||null,p_notes:null});
 }else if(action==='receive'){
  if(!window.HostavationModal)throw new Error('Hostavation Modal System is not loaded.');
  var item=items.find(function(v){return v.id===id;});if(!item)throw new Error('Purchase item not found.');
  var receivedSoFar=receipts.filter(function(v){return v.purchase_item_id===id;}).reduce(function(sum,v){return sum+Number(v.quantity_received||0);},0);
  var remaining=Math.max(0,Number(item.quantity)-receivedSoFar);
  var receiveForm=await window.HostavationModal.show({title:'Record Receiving',description:'Enter the quantity received and inspect its condition. Remaining quantity: '+remaining+' '+item.unit+'.',confirmLabel:'Save receiving',fields:[{name:'quantity',label:'Quantity received',type:'number',min:0.001,max:remaining,step:'0.001',required:true},{name:'condition',label:'Item condition',type:'select',value:'good',options:[{value:'good',label:'Good'},{value:'damaged',label:'Damaged'},{value:'partial',label:'Partial'},{value:'wrong_item',label:'Wrong item'}]},{name:'notes',label:'Receiving notes (optional)',type:'textarea'}]});
  if(!receiveForm)return;var qty=Number(receiveForm.quantity);if(!Number.isFinite(qty)||qty<=0||qty>remaining)throw new Error('Enter a quantity within the remaining amount.');
  r=await db.rpc('sf_pm_receive_item',{p_purchase_item_id:id,p_quantity_received:qty,p_condition:receiveForm.condition,p_notes:receiveForm.notes.trim()||null});
 }
 if(r&&r.error)throw r.error;await loadAll();
}
function closePurchaseModal(){var box=$('sf-pm-create-box');box.hidden=true;box.classList.remove('sf-pm-modal-open');message('');}
function openPurchaseModal(){var box=$('sf-pm-create-box');box.hidden=false;box.classList.add('sf-pm-modal-open');setWizardStep(1);var first=$('sf-pm-title');if(first)first.focus();}
function bindMainTabs(){document.querySelectorAll('[data-mn-main-tab]').forEach(function(b){b.addEventListener('click',function(){var tab=b.dataset.mnMainTab;document.querySelectorAll('[data-mn-main-tab]').forEach(function(t){t.classList.toggle('active',t===b);});root.hidden=tab!=='purchasing';['.sf-mn-kpis','.sf-mn-overview','.sf-mn-panel'].forEach(function(sel){document.querySelectorAll(sel).forEach(function(el){el.hidden=tab==='purchasing';});});var create=$('sf-mn-create');if(create)create.hidden=tab==='purchasing'||!!(scope&&scope.personal);if(tab==='purchasing'&&scope)loadAll().catch(function(e){console.error('Purchasing refresh:',e);root.innerHTML='<p class="sf-pm-empty">Unable to load purchase requests: '+esc(e.message)+'</p>';});});});}
function bind(){$('sf-pm-search').addEventListener('input',function(){filters.q=this.value;page=1;render();});$('sf-pm-status-filter').addEventListener('change',function(){filters.status=this.value;page=1;render();});$('sf-pm-property-filter').addEventListener('change',function(){filters.property=this.value;page=1;render();});$('sf-pm-list').addEventListener('click',function(e){var pg=e.target.closest('[data-page]');if(pg){page+=Number(pg.dataset.page);render();return;}var card=e.target.closest('[data-select-request]');if(card){selectedRequestId=card.dataset.selectRequest;detailTab='details';render();return;}if(e.target.closest('[data-close-detail]')){selectedRequestId=null;render();return;}var tab=e.target.closest('[data-detail-tab]');if(tab){detailTab=tab.dataset.detailTab;renderDetail();return;}var b=e.target.closest('[data-action]');if(!b)return;b.disabled=true;act(b.dataset.action,b.dataset.id).catch(function(err){window.HostavationModal?window.HostavationModal.alert({title:'Action failed',message:err.message||'Please try again.'}):console.error(err);}).finally(function(){b.disabled=false;});});$('sf-pm-detail').addEventListener('click',function(e){if(e.target.closest('[data-close-detail]')){selectedRequestId=null;render();return;}var tab=e.target.closest('[data-detail-tab]');if(tab){detailTab=tab.dataset.detailTab;renderDetail();return;}var b=e.target.closest('[data-action]');if(!b)return;b.disabled=true;act(b.dataset.action,b.dataset.id).catch(function(err){window.HostavationModal?window.HostavationModal.alert({title:'Action failed',message:err.message||'Please try again.'}):console.error(err);}).finally(function(){b.disabled=false;});});$('sf-pm-toggle-form').addEventListener('click',openPurchaseModal);$('sf-pm-cancel').addEventListener('click',closePurchaseModal);$('sf-pm-create-box').addEventListener('click',function(e){if(e.target===$('sf-pm-create-box'))closePurchaseModal();});document.addEventListener('keydown',function(e){if(e.key==='Escape'&&!$('sf-pm-create-box').hidden)closePurchaseModal();});$('sf-pm-next').addEventListener('click',function(){if(validateStep(wizardStep))setWizardStep(Math.min(3,wizardStep+1));});$('sf-pm-back').addEventListener('click',function(){setWizardStep(Math.max(1,wizardStep-1));});$('sf-pm-add-item').addEventListener('click',addItemRow);$('sf-pm-save').addEventListener('click',function(){createRequest(false);});$('sf-pm-draft').addEventListener('click',function(){if(validateStep(1)&&validateStep(2))createRequest(true);});$('sf-pm-currency').addEventListener('change',updateItemTotals);}
bindMainTabs();
init().catch(function(e){console.error('Purchasing Management:',e);root.innerHTML='<p class="sf-pm-empty">Unable to load Purchasing Management: '+esc(e.message)+'</p>';});
})();