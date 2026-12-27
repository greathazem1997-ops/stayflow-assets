(function(){
'use strict';
var root=document.getElementById('sf-billing-app');if(!root||root.dataset.ready==='1')return;root.dataset.ready='1';
var URL='https://lgqqdtbctaabhvokztmh.supabase.co',KEY='sb_publishable_nPws8wXK9aHSvI9b2oHl6Q_6yGLpFkh',BUCKET='billing-payment-proofs';
var db=window.StayFlowSupabase||(window.supabase&&window.supabase.createClient(URL,KEY));
if(!db){show('Could not initialize StayFlow. Refresh the page and try again.',true);return;}
window.StayFlowSupabase=db;
var accounts=[],currentAccount=null,invoices=[],payments=[],submissions=[],personalPlans=[],personalPrices=[],personalSubscription=null,xpayAvailable=false,pendingCompanyConversion=null;
function el(id){return document.getElementById(id)}
function esc(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function money(v,c){return new Intl.NumberFormat('en-EG',{style:'currency',currency:(c||'EGP').trim(),maximumFractionDigits:2}).format(Number(v||0))}
function date(v){if(!v)return '—';var d=new Date(v);return isNaN(d)?'—':d.toLocaleDateString()}
function show(message,error){var box=el('sfb-message');box.textContent=message;box.classList.toggle('error',!!error);box.hidden=false;window.scrollTo({top:0,behavior:'smooth'})}
function status(s){return '<span class="sfb-status '+esc(s)+'">'+esc((s||'').replace(/_/g,' '))+'</span>'}
function modal(open){el('sfb-modal').hidden=!open}
function closeModal(){modal(false)}
root.querySelectorAll('[data-close-modal]').forEach(function(b){b.addEventListener('click',closeModal)});
async function init(){
 var sessionResult=await db.auth.getSession();if(sessionResult.error)throw sessionResult.error;
 var session=sessionResult.data&&sessionResult.data.session;if(!session){window.location.replace('/login');return;}
 var uid=session.user.id;
 var hostRes=await db.from('marketplace_host_accounts').select('user_id,status').eq('user_id',uid).eq('status','active').maybeSingle();
 if(hostRes.error)throw hostRes.error;
 var ensuredPersonal=null;
 if(hostRes.data){
  var ensured=await db.rpc('sf_billing_get_or_create_personal_account');
  if(ensured.error)throw ensured.error;
  ensuredPersonal=ensured.data;
 }
 var [accountRes,memberRes]=await Promise.all([
  db.from('billing_accounts').select('id,account_name,account_type,company_id,owner_user_id').eq('status','active'),
  db.from('billing_account_members').select('billing_account_id,member_role').eq('user_id',uid)
 ]);
 if(accountRes.error)throw accountRes.error;if(memberRes.error)throw memberRes.error;
 var memberMap={};(memberRes.data||[]).forEach(function(m){memberMap[m.billing_account_id]=m.member_role});
 accounts=(accountRes.data||[]).filter(function(a){return a.owner_user_id===uid||['owner','billing_admin'].includes(memberMap[a.id])});
 if(ensuredPersonal&&ensuredPersonal.billing_account_id&&!accounts.some(function(a){return a.id===ensuredPersonal.billing_account_id})){
  var personalRes=await db.from('billing_accounts').select('id,account_name,account_type,company_id,owner_user_id').eq('id',ensuredPersonal.billing_account_id).single();
  if(personalRes.error)throw personalRes.error;
  accounts.push(personalRes.data);
 }
 if(!accounts.length){show('No billing account is available to your user, or you do not have Billing Owner / Billing Admin access.',true);el('sfb-account').innerHTML='<option value="">No eligible billing account</option>';return;}
 el('sfb-account').innerHTML=accounts.map(function(a){return '<option value="'+esc(a.id)+'">'+esc(a.account_name)+' · '+esc(a.account_type)+'</option>'}).join('');
 el('sfb-account').addEventListener('change',function(){loadAccount(el('sfb-account').value).catch(function(e){show(e.message||'Unable to load billing account.',true)})});
 var defaultAccount=accounts.find(function(a){return a.account_type==='personal'})||accounts[0];
 await loadAccount(defaultAccount.id);
 var conversionResult=await db.rpc('sf_billing_get_my_pending_company_conversion');
 if(conversionResult.error)throw conversionResult.error;
 pendingCompanyConversion=conversionResult.data||null;
 if(pendingCompanyConversion&&currentAccount&&currentAccount.id===pendingCompanyConversion.billing_account_id){
  var countInput=el('sfb-property-count');
  var requiredUnits=Math.max(1,Number(pendingCompanyConversion.required_unit_count)||1);
  if(countInput){countInput.min=String(requiredUnits);countInput.value=String(requiredUnits);}
  renderPersonalQuote();
 }
}
async function loadAccount(id){
 currentAccount=accounts.find(function(a){return a.id===id});if(!currentAccount)return;
 el('sfb-invoice-rows').innerHTML='<tr><td colspan="6" class="sfb-empty">Loading…</td></tr>';
 var [invRes,payRes,subRes]=await Promise.all([
  db.from('invoices').select('id,invoice_number,status,currency,total_amount,amount_paid,issued_at,due_at,created_at').eq('billing_account_id',id).in('status',['issued','overdue']).order('created_at',{ascending:false}),
  db.from('payments').select('id,invoice_id,status,amount,currency,payment_method_code').eq('billing_account_id',id).eq('status','pending').in('payment_method_code',['bank_transfer','xpay_card']),
  db.from('bank_transfer_submissions').select('id,payment_id,invoice_id,sender_name,transfer_reference,transfer_date,claimed_amount,currency,status,review_notes,created_at').eq('billing_account_id',id).order('created_at',{ascending:false})
 ]);
 if(invRes.error)throw invRes.error;if(payRes.error)throw payRes.error;if(subRes.error)throw subRes.error;
 invoices=invRes.data||[];payments=payRes.data||[];submissions=subRes.data||[];
 render();
 await loadPersonalSubscription(id);
}
function render(){
 var payByInvoice={};payments.forEach(function(p){payByInvoice[p.invoice_id]=p});
 var due=invoices.reduce(function(s,i){return s+Math.max(0,Number(i.total_amount)-Number(i.amount_paid||0))},0);
 el('sfb-outstanding-count').textContent=invoices.length;
 el('sfb-pending-count').textContent=submissions.filter(function(s){return s.status==='submitted'}).length;
 el('sfb-due-total').textContent=money(due,'EGP');
 var rows=invoices.map(function(i){
  var p=payByInvoice[i.id],amount=Math.max(0,Number(i.total_amount)-Number(i.amount_paid||0));
  var action=p&&p.payment_method_code==='xpay_card'
    ? '<button class="sfb-action" data-xpay="'+esc(p.id)+'">Pay Online</button>'
    : '<button class="sfb-action" data-pay="'+esc(i.id)+'" '+(!p?'disabled title="No pending payment checkout exists"':'')+'>Submit proof</button>';
  return '<tr><td><strong>'+esc(i.invoice_number)+'</strong></td><td>'+date(i.issued_at)+'</td><td>'+date(i.due_at)+'</td><td>'+money(amount,i.currency)+'</td><td>'+status(i.status)+'</td><td>'+action+'</td></tr>';
 }).join('');
 el('sfb-invoice-rows').innerHTML=rows||'<tr><td colspan="6" class="sfb-empty">No invoices currently require payment.</td></tr>';
 el('sfb-invoice-cards').innerHTML=invoices.map(function(i){
  var p=payByInvoice[i.id],amount=Math.max(0,Number(i.total_amount)-Number(i.amount_paid||0));
  var action=p&&p.payment_method_code==='xpay_card'
    ? '<button class="sfb-action" data-xpay="'+esc(p.id)+'">Pay Online</button>'
    : '<button class="sfb-action" data-pay="'+esc(i.id)+'" '+(!p?'disabled':'')+'>Submit proof</button>';
  return '<article class="sfb-mobile-card"><strong>'+esc(i.invoice_number)+' · '+money(amount,i.currency)+'</strong><div class="sfb-mobile-meta"><span>Due '+date(i.due_at)+'</span>'+status(i.status)+'</div>'+action+'</article>';
 }).join('')||'<div class="sfb-empty">No invoices currently require payment.</div>';
 var invoiceMap={};invoices.forEach(function(i){invoiceMap[i.id]=i.invoice_number});
 var transferRows=submissions.map(function(s){return '<tr><td>'+date(s.created_at)+'</td><td>'+esc(s.transfer_reference)+'</td><td>'+money(s.claimed_amount,s.currency)+'</td><td>'+esc(invoiceMap[s.invoice_id]||'—')+'</td><td>'+status(s.status)+'</td><td>'+esc(s.review_notes||'—')+'</td></tr>'}).join('');
 el('sfb-transfer-rows').innerHTML=transferRows||'<tr><td colspan="6" class="sfb-empty">No bank transfer submissions yet.</td></tr>';
 el('sfb-transfer-cards').innerHTML=submissions.map(function(s){return '<article class="sfb-mobile-card"><strong>'+esc(s.transfer_reference)+' · '+money(s.claimed_amount,s.currency)+'</strong><div class="sfb-mobile-meta"><span>'+date(s.created_at)+'</span>'+status(s.status)+'</div><div class="sfb-mobile-meta"><span>'+esc(invoiceMap[s.invoice_id]||'—')+'</span><span>'+esc(s.review_notes||'')+'</span></div></article>'}).join('')||'<div class="sfb-empty">No bank transfer submissions yet.</div>';
 root.querySelectorAll('[data-pay]').forEach(function(b){b.addEventListener('click',function(){openPayment(b.dataset.pay)})});
 root.querySelectorAll('[data-xpay]').forEach(function(b){b.addEventListener('click',async function(){
  b.disabled=true;b.textContent='Opening secure checkout…';
  try{
   if(!window.HostavationXPay)throw new Error('Online payment module is not loaded. Refresh the page.');
   await window.HostavationXPay.startSaas(b.dataset.xpay);
  }catch(e){show(e.message||'Could not start online payment.',true);b.disabled=false;b.textContent='Pay Online';}
 })});
}
async function loadPersonalSubscription(accountId){
 var panel=el('sfb-subscribe-panel');if(!panel)return;
 if(!currentAccount||currentAccount.account_type!=='personal'){panel.hidden=true;return;}
 panel.hidden=false;el('sfb-subscribe-form').hidden=false;el('sfb-subscribe-current').hidden=true;
 var [planRes,priceRes,subRes,methodRes]=await Promise.all([
  db.from('subscription_plans').select('id,plan_code,plan_name,min_units,max_units').eq('account_type','personal').eq('is_active',true).order('min_units'),
  db.from('subscription_prices').select('plan_id,billing_cycle,unit_price,currency').eq('is_active',true).lte('effective_from',(function(){var d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')})()).is('effective_to',null),
  db.from('subscriptions').select('id,status,unit_count,billing_cycle,current_period_end,plan_id').eq('billing_account_id',accountId).order('created_at',{ascending:false}).limit(1),
  db.from('payment_methods').select('id').eq('method_code','xpay_card').eq('provider','xpay').eq('is_active',true).eq('is_customer_visible',true).maybeSingle()
 ]);
 if(planRes.error)throw planRes.error;if(priceRes.error)throw priceRes.error;if(subRes.error)throw subRes.error;if(methodRes.error)throw methodRes.error;
 personalPlans=planRes.data||[];personalPrices=priceRes.data||[];xpayAvailable=!!methodRes.data;
 personalSubscription=(subRes.data||[])[0]||null;
 if(personalSubscription&&!['scheduled','trialing','active','past_due','grace_period','suspended'].includes(personalSubscription.status))personalSubscription=null;
 if(personalSubscription){
  var paymentRes=await db.from('payments').select('id,status,idempotency_key').eq('subscription_id',personalSubscription.id).order('created_at',{ascending:false}).limit(1);
  if(paymentRes.error)throw paymentRes.error;
  var priorPayment=(paymentRes.data||[])[0]||null;
  if(personalSubscription.status==='scheduled'&&priorPayment&&['failed','cancelled'].includes(priorPayment.status)){
   personalSubscription=null;
   try{sessionStorage.removeItem('hv_saas_sub_attempt_'+accountId)}catch(e){}
  }else{
   el('sfb-subscribe-form').hidden=true;
   el('sfb-subscribe-current').hidden=false;
   var plan=personalPlans.find(function(p){return p.id===personalSubscription.plan_id});
   var label=personalSubscription.status==='scheduled'?'Subscription awaiting payment':('Subscription '+personalSubscription.status.replace(/_/g,' '));
   el('sfb-subscribe-current').innerHTML='<strong>'+esc(label)+'</strong><br>'+esc(plan?plan.plan_name:'Individual SaaS')+' · '+esc(personalSubscription.unit_count||0)+' properties · '+esc(personalSubscription.billing_cycle||'')+'<br><span>Period end: '+date(personalSubscription.current_period_end)+'</span>';
   return;
  }
 }
 renderPersonalQuote();
}
function renderPersonalQuote(){
 var count=Number(el('sfb-property-count').value||1),cycle=el('sfb-billing-cycle').value;
 var plan=personalPlans.find(function(p){return count>=Number(p.min_units)&&count<=Number(p.max_units)});
 var price=plan&&personalPrices.find(function(p){return p.plan_id===plan.id&&p.billing_cycle===cycle});
 var summary=el('sfb-price-summary'),button=el('sfb-start-subscription'),note=el('sfb-subscribe-note');
 if(!plan||!price){summary.textContent='Pricing is not configured for this property count and billing cycle.';button.disabled=true;return;}
 var unit=Number(price.unit_price),subtotal=Math.round(unit*count*100)/100,vat=Math.round(subtotal*.14*100)/100,total=subtotal+vat;
 var cycleLabel=cycle==='annual'?'per year':cycle==='semiannual'?'every 6 months':'per month';
 summary.innerHTML='<div class="sfb-price-line"><span>Plan</span><strong>'+esc(plan.plan_name)+'</strong></div>'+
  '<div class="sfb-price-line"><span>Price per property · '+cycleLabel+'</span><strong>'+money(unit,price.currency)+'</strong></div>'+
  '<div class="sfb-price-line"><span>'+count+' properties subtotal</span><strong>'+money(subtotal,price.currency)+'</strong></div>'+
  '<div class="sfb-price-line"><span>VAT (14%)</span><strong>'+money(vat,price.currency)+'</strong></div>'+
  '<div class="sfb-price-line sfb-price-total"><span>Total due now</span><strong>'+money(total,price.currency)+'</strong></div>'+
  '<div class="sfb-price-caption">Prices are shown before VAT. The selected property capacity can be used immediately after successful payment. '+(cycle==='monthly'?'Monthly pricing includes a 20% surcharge.':cycle==='semiannual'?'Semiannual pricing includes a 10% surcharge.':'Annual base pricing.')+'</div>' +
  (pendingCompanyConversion && currentAccount && currentAccount.id===pendingCompanyConversion.billing_account_id
   ? '<div class="sfb-price-caption">This subscription is required to complete your company-to-Individual Host conversion. The recommended capacity includes your company properties.</div>'
   : '');
 button.disabled=!xpayAvailable;
 note.textContent=xpayAvailable?'Your subscription activates only after XPay confirms payment.':'Online card checkout is not enabled yet. XPay Test Mode setup is still required.';
}
function getSubscriptionAttemptKey(accountId){
 var name='hv_saas_sub_attempt_'+accountId;
 try{var key=sessionStorage.getItem(name);if(key&&/^[0-9a-f-]{36}$/i.test(key))return key;key=crypto.randomUUID();sessionStorage.setItem(name,key);return key;}
 catch(e){return crypto.randomUUID();}
}
async function startPersonalSubscription(){
 var button=el('sfb-start-subscription');if(!currentAccount||currentAccount.account_type!=='personal')return;
 var count=Number(el('sfb-property-count').value),cycle=el('sfb-billing-cycle').value;
 if(pendingCompanyConversion&&currentAccount.id===pendingCompanyConversion.billing_account_id){
  var requiredUnits=Math.max(1,Number(pendingCompanyConversion.required_unit_count)||1);
  if(count<requiredUnits)throw new Error('The subscription capacity cannot be lower than the '+requiredUnits+' active properties being transferred.');
 }
 var plan=personalPlans.find(function(p){return count>=Number(p.min_units)&&count<=Number(p.max_units)});
 if(!plan)throw new Error('No plan matches the selected property capacity.');
 if(!xpayAvailable)throw new Error('XPay card checkout is not enabled yet.');
 button.disabled=true;button.textContent='Creating secure invoice…';
 try{
  if(!window.HostavationXPay)throw new Error('XPay payment module is not loaded. Refresh the page.');
  await window.HostavationXPay.startSaasSubscription({
   billing_account_id:currentAccount.id,plan_id:plan.id,billing_cycle:cycle,
   unit_count:count,idempotency_key:getSubscriptionAttemptKey(currentAccount.id)
  });
 }catch(error){if(error&&/already failed|already been used/i.test(error.message||'')){try{sessionStorage.removeItem('hv_saas_sub_attempt_'+currentAccount.id)}catch(e){}}button.textContent='Continue to secure payment';renderPersonalQuote();throw error;}
}
function openPayment(invoiceId){
 var invoice=invoices.find(function(i){return i.id===invoiceId}),payment=payments.find(function(p){return p.invoice_id===invoiceId});if(!invoice||!payment)return;
 el('sfb-payment-id').value=payment.id;
 el('sfb-selected-invoice').textContent=invoice.invoice_number+' · Amount due: '+money(Math.max(0,Number(invoice.total_amount)-Number(invoice.amount_paid||0)),invoice.currency);
 el('sfb-amount').value=(Number(payment.amount)).toFixed(2);
 el('sfb-date').value=new Date().toISOString().slice(0,10);
 el('sfb-sender').value='';el('sfb-bank').value='';el('sfb-reference').value='';el('sfb-proof').value='';el('sfb-payment-id').value=payment.id;el('sfb-amount').value=Number(payment.amount).toFixed(2);el('sfb-date').value=new Date().toISOString().slice(0,10);
 modal(true);
}
el('sfb-submit').addEventListener('click',async function(){
 var button=el('sfb-submit');button.disabled=true;button.textContent='Uploading proof…';
 try{
  var paymentId=el('sfb-payment-id').value,file=el('sfb-proof').files[0];
  var sender=el('sfb-sender').value.trim(),reference=el('sfb-reference').value.trim(),transferDate=el('sfb-date').value,amount=Number(el('sfb-amount').value);
  if(!sender||sender.length<2)throw new Error('Enter the sender name (at least 2 characters).');
  if(!reference||reference.length<3)throw new Error('Enter a valid transfer reference (at least 3 characters).');
  if(!transferDate)throw new Error('Choose the transfer date.');
  if(!Number.isFinite(amount)||amount<=0)throw new Error('Enter a valid transferred amount.');
  if(!file)throw new Error('Choose a proof file.');
  var allowed=['image/jpeg','image/png','image/webp','application/pdf'];if(!allowed.includes(file.type))throw new Error('Unsupported file type.');
  if(file.size>10*1024*1024)throw new Error('File exceeds the 10 MB limit.');
  var safeName=file.name.replace(/[^a-zA-Z0-9._-]/g,'_').slice(-100),path=currentAccount.id+'/'+paymentId+'/'+crypto.randomUUID()+'-'+safeName;
  var upload=await db.storage.from(BUCKET).upload(path,file,{upsert:false,contentType:file.type});if(upload.error)throw upload.error;
  button.textContent='Submitting…';
  var result=await db.rpc('sf_billing_submit_bank_transfer',{
   p_payment_id:paymentId,p_sender_name:sender,
   p_bank_name:el('sfb-bank').value.trim()||null,p_transfer_reference:reference,
   p_transfer_date:transferDate,p_claimed_amount:amount,
   p_proof_storage_path:path
  });if(result.error)throw result.error;
  closeModal();show('Bank transfer submitted successfully. It is awaiting Platform Owner review.',false);await loadAccount(currentAccount.id);
 }catch(error){show(error.message||'Could not submit bank transfer.',true)}
 finally{button.disabled=false;button.textContent='Submit for review'}
});
el('sfb-refresh').addEventListener('click',function(){if(currentAccount)loadAccount(currentAccount.id).catch(function(e){show(e.message,true)})});
el('sfb-property-count').addEventListener('change',renderPersonalQuote);
el('sfb-billing-cycle').addEventListener('change',renderPersonalQuote);
el('sfb-start-subscription').addEventListener('click',function(){
 startPersonalSubscription().catch(function(e){show(e.message||'Could not create subscription checkout.',true)});
});
init().catch(function(e){console.error('StayFlow Billing error:',e);show(e.message||'Unable to initialize Billing & Payments.',true)});
})();