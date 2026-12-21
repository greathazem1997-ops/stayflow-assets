(function(){
'use strict';
var root=document.getElementById('sf-purchasing-panel');if(!root||root.dataset.ready==='1')return;root.dataset.ready='1';
var db,userId,profile,scope,role='guest',properties=[],maintenance=[],requests=[],items=[],paymentRequests=[],payments=[],deliveries=[];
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
 if(!scope.personal){
  var mq=db.from('maintenance_requests').select('id,title,property_id,assigned_to,created_by,status').eq('company_id',scope.companyId).not('status','in','(closed,cancelled)');
  if(role==='employee')mq=mq.or('assigned_to.eq.'+userId+',created_by.eq.'+userId);
  var m=await mq.order('requested_at',{ascending:false});if(m.error)throw m.error;maintenance=m.data||[];
 }
 $('sf-pm-maintenance').innerHTML='<option value="">Not linked</option>'+maintenance.map(function(x){return '<option value="'+esc(x.id)+'">'+esc(x.title+' · '+x.status)+'</option>';}).join('');
 if(role==='employee')$('sf-pm-maintenance').required=true;
}
async function loadAll(){
 var a=await db.from('maintenance_purchase_requests').select('*').eq('billing_account_id',scope.billingAccountId).order('created_at',{ascending:false});if(a.error)throw a.error;requests=a.data||[];
 var ids=requests.map(function(x){return x.id;});
 if(!ids.length){items=[];paymentRequests=[];payments=[];deliveries=[];render();return;}
 var rs=await Promise.all([
  db.from('maintenance_purchase_items').select('*').in('purchase_request_id',ids),
  db.from('maintenance_purchase_payment_requests').select('*').in('purchase_request_id',ids),
  db.from('maintenance_purchase_deliveries').select('*').in('purchase_request_id',ids)
 ]);
 rs.forEach(function(x){if(x.error)throw x.error;});
 items=rs[0].data||[];paymentRequests=rs[1].data||[];deliveries=rs[2].data||[];
 var pids=paymentRequests.map(function(x){return x.id;});
 if(pids.length){var pay=await db.from('maintenance_purchase_payments').select('*').in('payment_request_id',pids);if(pay.error)throw pay.error;payments=pay.data||[];}else payments=[];
 render();
}
function buildForm(){
 $('sf-pm-create-box').innerHTML=`
 <div class="sf-pm-wizard-head"><div><span class="sf-pm-eyebrow">PURCHASE WORKFLOW</span><h3>New Purchase Request</h3><p>Enter details, add items, then review before submitting.</p></div><button type="button" class="sf-pm-close" id="sf-pm-cancel">×</button></div>
 <div class="sf-pm-steps"><div class="sf-pm-step active" data-step-indicator="1"><b>1</b><span>Request details</span></div><i></i><div class="sf-pm-step" data-step-indicator="2"><b>2</b><span>Items & supplier</span></div><i></i><div class="sf-pm-step" data-step-indicator="3"><b>3</b><span>Review</span></div></div>
 <section class="sf-pm-step-panel" data-step-panel="1"><div class="sf-pm-section-title"><b>01</b><div><strong>Request information</strong><small>What do you need to purchase?</small></div></div><div class="sf-pm-form-grid">
 <label class="sf-pm-field-wide">Request title *<input id="sf-pm-title" maxlength="160" placeholder="e.g. AC compressor replacement"></label>
 <label>Property / Unit<select id="sf-pm-property"><option value="">No specific property</option></select></label><label>Currency<select id="sf-pm-currency"><option>EGP</option><option>USD</option><option>EUR</option><option>SAR</option><option>AED</option><option>GBP</option></select></label>
 <label class="sf-pm-field-wide">Maintenance request<select id="sf-pm-maintenance"><option value="">Not linked</option></select><small>Link this purchase to a maintenance task when applicable.</small></label>
 <label class="sf-pm-field-wide">Purpose / Notes<textarea id="sf-pm-purpose" rows="3" placeholder="Explain why this purchase is needed..."></textarea></label></div></section>
 <section class="sf-pm-step-panel" data-step-panel="2" hidden><div class="sf-pm-section-title"><b>02</b><div><strong>Purchase items</strong><small>Add each item, its quantity and unit price.</small></div></div>
 <div class="sf-pm-items-head"><h4>Items list</h4><button type="button" class="sf-pm-secondary" id="sf-pm-add-item">+ Add item</button></div><div id="sf-pm-item-rows"></div>
 <div class="sf-pm-form-grid sf-pm-supplier-grid"><label>Supplier name<input id="sf-pm-supplier" maxlength="160" placeholder="Supplier / vendor"></label><label>Expected delivery date<input id="sf-pm-expected" type="date"></label><label class="sf-pm-field-wide">Supplier reference / notes<input id="sf-pm-supplier-notes" maxlength="240" placeholder="Optional reference or delivery note"></label></div>
 <div class="sf-pm-live-total"><span>Estimated request total</span><strong id="sf-pm-live-total">EGP 0.00</strong></div></section>
 <section class="sf-pm-step-panel" data-step-panel="3" hidden><div class="sf-pm-section-title"><b>03</b><div><strong>Review request</strong><small>Check the information before sending it for approval.</small></div></div><div id="sf-pm-review-summary" class="sf-pm-review"></div></section>
 <div id="sf-pm-form-error" class="sf-pm-form-error" role="alert"></div><div class="sf-pm-wizard-actions"><button type="button" class="sf-pm-secondary" id="sf-pm-back" hidden>Back</button><span class="sf-pm-action-spacer"></span><button type="button" class="sf-pm-secondary" id="sf-pm-draft">Save draft</button><button type="button" class="sf-pm-primary" id="sf-pm-next">Continue</button><button type="button" class="sf-pm-primary" id="sf-pm-save" hidden>Submit for approval</button></div>`;
 setWizardStep(1);
}
var wizardStep=1;
function setWizardStep(n){wizardStep=n;document.querySelectorAll('[data-step-panel]').forEach(function(p){p.hidden=Number(p.dataset.stepPanel)!==n;});document.querySelectorAll('[data-step-indicator]').forEach(function(p){var v=Number(p.dataset.stepIndicator);p.classList.toggle('active',v===n);p.classList.toggle('done',v<n);});$('sf-pm-back').hidden=n===1;$('sf-pm-next').hidden=n===3;$('sf-pm-save').hidden=n!==3;$('sf-pm-draft').hidden=n!==1;if(n===3)renderReview();message('');}
function itemValues(){return Array.prototype.slice.call($('sf-pm-item-rows').querySelectorAll('.sf-pm-item-row')).map(function(r){return {name:r.querySelector('[data-item-name]').value.trim(),quantity:Number(r.querySelector('[data-item-qty]').value),unit:r.querySelector('[data-item-unit]').value.trim()||'piece',unit_price:Number(r.querySelector('[data-item-price]').value)};});}
function itemTotal(){return itemValues().reduce(function(s,i){return s+(Number.isFinite(i.quantity)&&Number.isFinite(i.unit_price)?i.quantity*i.unit_price:0);},0);}
function updateItemTotals(){ $('sf-pm-item-rows').querySelectorAll('.sf-pm-item-row').forEach(function(r){var q=Number(r.querySelector('[data-item-qty]').value),p=Number(r.querySelector('[data-item-price]').value);r.querySelector('[data-line-total]').textContent=money(q>0&&p>=0?q*p:0,$('sf-pm-currency').value);});$('sf-pm-live-total').textContent=money(itemTotal(),$('sf-pm-currency').value);}
function addItemRow(){var wrap=$('sf-pm-item-rows'),row=document.createElement('div');row.className='sf-pm-item-row';row.innerHTML='<div class="sf-pm-item-main"><label>Item name *<input data-item-name placeholder="e.g. AC compressor"></label><div class="sf-pm-item-fields"><label>Quantity<input data-item-qty type="number" min="0.001" step="0.001" value="1"></label><label>Unit<select data-item-unit><option value="piece">Piece</option><option value="set">Set</option><option value="meter">Meter</option><option value="kg">Kg</option><option value="liter">Liter</option><option value="box">Box</option><option value="other">Other</option></select></label><label>Unit price<input data-item-price type="number" min="0" step="0.01" placeholder="0.00"></label></div><div class="sf-pm-line-total"><span>Line total</span><strong data-line-total>—</strong></div></div><button type="button" class="sf-pm-remove-item">×</button>';row.querySelectorAll('input,select').forEach(function(el){el.addEventListener('input',updateItemTotals);el.addEventListener('change',updateItemTotals);});row.querySelector('button').addEventListener('click',function(){if(wrap.children.length>1){row.remove();updateItemTotals();}});wrap.appendChild(row);updateItemTotals();}
function validateStep(n){if(n===1){if(!$('sf-pm-title').value.trim()){message('Enter a request title before continuing.');return false;}if(role==='employee'&&!$('sf-pm-maintenance').value){message('Select the maintenance request this purchase belongs to.');return false;}}if(n===2){var a=itemValues();if(!a.length||a.some(function(i){return !i.name||!Number.isFinite(i.quantity)||i.quantity<=0||!Number.isFinite(i.unit_price)||i.unit_price<0;})){message('Complete every item with a name, valid quantity and unit price.');return false;}}return true;}
function renderReview(){var c=$('sf-pm-currency').value,p=$('sf-pm-property'),m=$('sf-pm-maintenance'),ih=itemValues().map(function(i){return '<div class="sf-pm-review-item"><span>'+esc(i.name)+' · '+esc(i.quantity)+' '+esc(i.unit)+'</span><strong>'+money(i.quantity*i.unit_price,c)+'</strong></div>';}).join('');$('sf-pm-review-summary').innerHTML='<div class="sf-pm-review-grid"><div><small>Request title</small><strong>'+esc($('sf-pm-title').value)+'</strong></div><div><small>Property / Unit</small><strong>'+esc(p.options[p.selectedIndex].text)+'</strong></div><div><small>Maintenance request</small><strong>'+esc(m.options[m.selectedIndex].text)+'</strong></div><div><small>Supplier</small><strong>'+esc($('sf-pm-supplier').value||'Not specified')+'</strong></div><div><small>Expected delivery</small><strong>'+esc($('sf-pm-expected').value||'Not specified')+'</strong></div></div><h4>Items</h4>'+ih+'<div class="sf-pm-review-total"><span>Estimated total</span><strong>'+money(itemTotal(),c)+'</strong></div><p>'+esc($('sf-pm-purpose').value||'No additional notes')+'</p>';}
function statusLabel(s){return String(s||'').replace(/_/g,' ');}
function render(){
 var total=requests.length,pending=requests.filter(function(x){return x.status==='pending_approval';}).length;
 var approved=requests.reduce(function(s,x){return s+Number(x.approved_total||0);},0);
 var paid=payments.reduce(function(s,x){return s+Number(x.amount||0);},0);
 $('sf-pm-kpi-total').textContent=total;$('sf-pm-kpi-pending').textContent=pending;$('sf-pm-kpi-approved').textContent=money(approved,'EGP');$('sf-pm-kpi-paid').textContent=money(paid,'EGP');
 $('sf-pm-list-count').textContent=total+' request'+(total===1?'':'s');
 $('sf-pm-list').innerHTML=requests.length?requests.map(renderCard).join(''):'<div class="sf-pm-empty">No purchase requests yet. Create the first request to get started.</div>';
}
function renderCard(x){
 var its=items.filter(function(i){return i.purchase_request_id===x.id;});
 var prs=paymentRequests.filter(function(p){return p.purchase_request_id===x.id;});
 var del=deliveries.find(function(d){return d.purchase_request_id===x.id;});
 var prop=properties.find(function(p){return p.id===x.property_id;});
 var received=its.reduce(function(s,i){var rec=window._sfpmReceipts?window._sfpmReceipts.filter(function(r){return r.purchase_item_id===i.id;}).reduce(function(a,r){return a+Number(r.quantity_received);},0):0;return s+rec;},0);
 var action='<button type="button" class="sf-pm-secondary" data-action="payment-request" data-id="'+x.id+'">Request Advance / Payment</button>';
 if(x.status==='draft')action+='<button type="button" class="sf-pm-secondary" data-action="submit" data-id="'+x.id+'">Submit</button>';
 if(x.status==='pending_approval'&&manager())action+='<button type="button" class="sf-pm-primary" data-action="approve" data-id="'+x.id+'">Review & Approve</button><button type="button" class="sf-pm-secondary" data-action="reject" data-id="'+x.id+'">Reject</button>';
 action+='<button type="button" class="sf-pm-secondary" data-action="delivery" data-id="'+x.id+'">Delivery Tracking</button>';
 var paymentHtml=prs.length?'<div class="sf-pm-payments"><strong>Payment Requests</strong>'+prs.map(function(p){
  var ppaid=payments.filter(function(y){return y.payment_request_id===p.id;}).reduce(function(s,y){return s+Number(y.amount);},0);
  var b='<span class="sf-pm-state">'+esc(statusLabel(p.status))+'</span> '+money(p.requested_amount,x.currency)+' · Paid '+money(ppaid,x.currency)+' <small>'+esc(p.purpose)+'</small>';
  if(p.status==='pending_approval'&&manager())b+='<button data-action="approve-payment" data-id="'+p.id+'">Approve</button><button data-action="reject-payment" data-id="'+p.id+'">Reject</button>';
  if(['approved','partially_paid'].includes(p.status)&&manager())b+='<button data-action="record-payment" data-id="'+p.id+'">Record Disbursement</button>';
  return '<div class="sf-pm-payment-row">'+b+'</div>';
 }).join('')+'</div>':'';
 var itemHtml=its.map(function(i){return '<div class="sf-pm-item-display"><span>'+esc(i.item_name)+' · '+esc(i.quantity)+' '+esc(i.unit)+' × '+money(i.unit_price,x.currency)+'</span><strong>'+money(i.line_total,x.currency)+'</strong><button data-action="receive" data-id="'+i.id+'">Receive</button></div>';}).join('');
 return '<article class="sf-pm-card"><div class="sf-pm-card-top"><div><h4>'+esc(x.request_title)+'</h4><small>'+esc(prop?[prop.property_name,prop.building,prop.apartment].filter(Boolean).join(' · '):'No property linked')+' · '+new Date(x.created_at).toLocaleDateString()+'</small></div><span class="sf-pm-status sf-pm-status-'+esc(x.status)+'">'+esc(statusLabel(x.status))+'</span></div><div class="sf-pm-values"><div><small>Requested</small><strong>'+money(x.requested_total,x.currency)+'</strong></div><div><small>Approved</small><strong>'+money(x.approved_total,x.currency)+'</strong></div><div><small>Supplier</small><strong>'+esc(del&&del.supplier_name||x.supplier_name||'—')+'</strong></div><div><small>Expected delivery</small><strong>'+date(del&&del.expected_delivery_date||x.expected_delivery_date)+'</strong></div></div><div class="sf-pm-items">'+itemHtml+'</div>'+paymentHtml+'<div class="sf-pm-actions">'+action+'</div></article>';
}
async function createRequest(saveDraft){message('');if(!validateStep(1)||!validateStep(2))return;var list=itemValues(),btn=$('sf-pm-save');btn.disabled=true;$('sf-pm-draft').disabled=true;btn.textContent=saveDraft?'Saving…':'Submitting…';try{var r=await db.rpc('sf_pm_create_purchase_request',{p_billing_account_id:scope.billingAccountId,p_property_id:$('sf-pm-property').value||null,p_maintenance_request_id:$('sf-pm-maintenance').value||null,p_request_title:$('sf-pm-title').value.trim(),p_purpose:$('sf-pm-purpose').value.trim()||null,p_currency:$('sf-pm-currency').value,p_items:list});if(r.error)throw r.error;var supplier=$('sf-pm-supplier').value.trim(),expected=$('sf-pm-expected').value||null,tracking=$('sf-pm-supplier-notes').value.trim()||null;if(supplier||expected||tracking){var d=await db.rpc('sf_pm_update_delivery',{p_purchase_request_id:r.data,p_supplier_name:supplier||null,p_expected_delivery_date:expected,p_delivery_status:'not_ordered',p_tracking_reference:tracking,p_notes:null});if(d.error)throw d.error;}if(!saveDraft){var sub=await db.rpc('sf_pm_submit_purchase_request',{p_purchase_request_id:r.data});if(sub.error)throw sub.error;}$('sf-pm-title').value='';$('sf-pm-purpose').value='';$('sf-pm-supplier').value='';$('sf-pm-expected').value='';$('sf-pm-supplier-notes').value='';$('sf-pm-item-rows').innerHTML='';addItemRow();$('sf-pm-create-box').hidden=true;setWizardStep(1);await loadAll();}catch(e){message(e.message||'Could not save purchase request.');}finally{btn.disabled=false;$('sf-pm-draft').disabled=false;btn.textContent='Submit for approval';}}
async function act(action,id){
 var x=requests.find(function(z){return z.id===id;});var r;
 if(action==='submit'){r=await db.rpc('sf_pm_submit_purchase_request',{p_purchase_request_id:id});}
 else if(action==='approve'||action==='reject'){
  var approve=action==='approve',amt=approve?Number(prompt('Approved amount (max '+x.requested_total+')',x.requested_total)):null;
  if(approve&&(!Number.isFinite(amt)||amt<=0))return;
  r=await db.rpc('sf_pm_review_purchase_request',{p_purchase_request_id:id,p_approve:approve,p_approved_total:amt,p_notes:prompt('Approval / rejection notes (optional)')||null});
 }else if(action==='payment-request'){
  var amount=Number(prompt('Payment / advance amount'));if(!Number.isFinite(amount)||amount<=0)return;
  var purpose=prompt('Purpose of this payment (e.g. 50% advance)');if(!purpose)return;
  r=await db.rpc('sf_pm_create_payment_request',{p_purchase_request_id:id,p_amount:amount,p_purpose:purpose});
 }else if(action==='approve-payment'||action==='reject-payment'){
  r=await db.rpc('sf_pm_review_payment_request',{p_payment_request_id:id,p_approve:action==='approve-payment',p_notes:prompt('Review notes (optional)')||null});
 }else if(action==='record-payment'){
  var pay=Number(prompt('Amount actually disbursed'));if(!Number.isFinite(pay)||pay<=0)return;
  var method=prompt('Payment method (cash, bank transfer, card, etc.)');if(!method)return;
  r=await db.rpc('sf_pm_record_payment',{p_payment_request_id:id,p_amount:pay,p_payment_method:method,p_reference_number:prompt('Reference number (optional)')||null,p_paid_at:new Date().toISOString(),p_notes:null});
 }else if(action==='delivery'){
  var supplier=prompt('Supplier name')||'',expected=prompt('Expected delivery date (YYYY-MM-DD)')||null;
  var state=prompt('Delivery status: not_ordered, ordered, in_transit, partially_delivered, delivered, delayed, cancelled','ordered');if(!state)return;
  r=await db.rpc('sf_pm_update_delivery',{p_purchase_request_id:id,p_supplier_name:supplier,p_expected_delivery_date:expected,p_delivery_status:state,p_tracking_reference:prompt('Tracking / reference (optional)')||null,p_notes:null});
 }else if(action==='receive'){
  var qty=Number(prompt('Quantity received'));if(!Number.isFinite(qty)||qty<=0)return;
  var condition=prompt('Condition: good, damaged, partial, wrong_item','good');if(!condition)return;
  r=await db.rpc('sf_pm_receive_item',{p_purchase_item_id:id,p_quantity_received:qty,p_condition:condition,p_notes:prompt('Receiving notes (optional)')||null});
 }
 if(r&&r.error)throw r.error;await loadAll();
}
function bind(){$('sf-pm-toggle-form').addEventListener('click',function(){$('sf-pm-create-box').hidden=!$('sf-pm-create-box').hidden;if(!$('sf-pm-create-box').hidden)setWizardStep(1);});$('sf-pm-cancel').addEventListener('click',function(){$('sf-pm-create-box').hidden=true;message('');});$('sf-pm-next').addEventListener('click',function(){if(validateStep(wizardStep))setWizardStep(Math.min(3,wizardStep+1));});$('sf-pm-back').addEventListener('click',function(){setWizardStep(Math.max(1,wizardStep-1));});$('sf-pm-add-item').addEventListener('click',addItemRow);$('sf-pm-save').addEventListener('click',function(){createRequest(false);});$('sf-pm-draft').addEventListener('click',function(){if(validateStep(1)&&validateStep(2))createRequest(true);});$('sf-pm-currency').addEventListener('change',updateItemTotals);$('sf-pm-list').addEventListener('click',function(e){var b=e.target.closest('[data-action]');if(!b)return;b.disabled=true;act(b.dataset.action,b.dataset.id).catch(function(err){alert(err.message||'Action failed.');}).finally(function(){b.disabled=false;});});document.querySelectorAll('[data-mn-main-tab]').forEach(function(b){b.addEventListener('click',function(){var tab=b.dataset.mnMainTab;document.querySelectorAll('[data-mn-main-tab]').forEach(function(t){t.classList.toggle('active',t===b);});root.hidden=tab!=='purchasing';['.sf-mn-kpis','.sf-mn-overview','.sf-mn-panel'].forEach(function(sel){document.querySelectorAll(sel).forEach(function(el){el.hidden=tab==='purchasing';});});var create=$('sf-mn-create');if(create)create.hidden=tab==='purchasing'||scope.personal;if(tab==='purchasing')loadAll().catch(function(e){alert(e.message);});});});}
init().catch(function(e){console.error('Purchasing Management:',e);root.innerHTML='<p class="sf-pm-empty">Unable to load Purchasing Management: '+esc(e.message)+'</p>';});
})();