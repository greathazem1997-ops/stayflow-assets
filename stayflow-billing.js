(function(){
'use strict';
var root=document.getElementById('sf-billing-app');if(!root||root.dataset.ready==='1')return;root.dataset.ready='1';
var URL='https://lgqqdtbctaabhvokztmh.supabase.co',KEY='sb_publishable_nPws8wXK9aHSvI9b2oHl6Q_6yGLpFkh',BUCKET='billing-payment-proofs';
var db=window.StayFlowSupabase||(window.supabase&&window.supabase.createClient(URL,KEY));
if(!db){show('Could not initialize StayFlow. Refresh the page and try again.',true);return;}
window.StayFlowSupabase=db;
var accounts=[],currentAccount=null,invoices=[],payments=[],submissions=[];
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
 var [accountRes,memberRes]=await Promise.all([
  db.from('billing_accounts').select('id,account_name,account_type,company_id,owner_user_id').eq('status','active'),
  db.from('billing_account_members').select('billing_account_id,member_role').eq('user_id',uid)
 ]);
 if(accountRes.error)throw accountRes.error;if(memberRes.error)throw memberRes.error;
 var memberMap={};(memberRes.data||[]).forEach(function(m){memberMap[m.billing_account_id]=m.member_role});
 accounts=(accountRes.data||[]).filter(function(a){return a.owner_user_id===uid||['owner','billing_admin'].includes(memberMap[a.id])});
 if(!accounts.length){show('No billing account is available to your user, or you do not have Billing Owner / Billing Admin access.',true);el('sfb-account').innerHTML='<option value="">No eligible billing account</option>';return;}
 el('sfb-account').innerHTML=accounts.map(function(a){return '<option value="'+esc(a.id)+'">'+esc(a.account_name)+' · '+esc(a.account_type)+'</option>'}).join('');
 el('sfb-account').addEventListener('change',function(){loadAccount(el('sfb-account').value).catch(function(e){show(e.message||'Unable to load billing account.',true)})});
 await loadAccount(accounts[0].id);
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
init().catch(function(e){console.error('StayFlow Billing error:',e);show(e.message||'Unable to initialize Billing & Payments.',true)});
})();