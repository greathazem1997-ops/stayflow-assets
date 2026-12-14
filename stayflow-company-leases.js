/* STAYFLOW Company Leases — read-only module */
(function(){
'use strict';
var root=document.getElementById('sf-financial');if(!root||root.dataset.companyLeasesInit==='1')return;root.dataset.companyLeasesInit='1';
var db,companyId,contracts=[],propertyNames={},installments=[],loaded=false;
function byId(id){return document.getElementById(id)}
function node(tag,cls,text){var n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=String(text);return n}
function date(v){return v?new Date(v+'T00:00:00').toLocaleDateString('en-GB'):'—'}
function fmt(v){return (Number(v)||0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})}
function money(v,c){return (c||'')+' '+fmt(v)}
function cell(tr,v,strong){var td=node('td');td.appendChild(strong?node('strong','',v||'—'):document.createTextNode(v===null||v===undefined||v===''?'—':String(v)));tr.appendChild(td)}
function emptyRow(body,cols,msg){body.textContent='';var tr=node('tr'),td=node('td','sf-fin-empty',msg);td.colSpan=cols;tr.appendChild(td);body.appendChild(tr)}
function state(msg,error){var n=byId('sf-cl-state');n.textContent=msg||'';n.className=error?'sf-fin-state-error':'sf-fin-state-box';n.hidden=!msg}
function status(v){return node('span','sf-cl-status sf-cl-status-'+String(v||'unknown').toLowerCase(),v||'Unknown')}
function totals(rows){var m={};rows.forEach(function(x){var c=x.currency||'EGP';m[c]=(m[c]||0)+Math.max(0,Number(x.amount_due)-Number(x.amount_paid))});return Object.keys(m).sort().map(function(c){return c+' '+fmt(m[c])}).join(' | ')||'—'}
function renderKpis(ins){
 var today=new Date().toISOString().slice(0,10),limit=new Date();limit.setDate(limit.getDate()+30);var end=limit.toISOString().slice(0,10);
 var active=contracts.filter(function(x){return x.status==='active'}).length;
 var upcoming=ins.filter(function(x){return !['paid','cancelled'].includes(x.status)&&x.due_date>=today&&x.due_date<=end});
 var overdue=ins.filter(function(x){return !['paid','cancelled'].includes(x.status)&&x.due_date<today});
 var outstanding=ins.filter(function(x){return x.status!=='cancelled'});
 byId('sf-cl-kpi-active').textContent=active;
 byId('sf-cl-kpi-upcoming').textContent=upcoming.length+' · '+totals(upcoming);
 byId('sf-cl-kpi-overdue').textContent=overdue.length+' · '+totals(overdue);
 byId('sf-cl-kpi-outstanding').textContent=totals(outstanding);
}
function cairoToday(){var parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());var m={};parts.forEach(function(p){m[p.type]=p.value});return m.year+'-'+m.month+'-'+m.day}
function plusDays(iso,days){var p=iso.split('-').map(Number),d=new Date(Date.UTC(p[0],p[1]-1,p[2]+days));return d.toISOString().slice(0,10)}
function renderUpcoming(){
 var body=byId('sf-cl-upcoming-rows'),stateBox=byId('sf-cl-upcoming-state'),range=Number(byId('sf-cl-upcoming-range').value)||7,today=cairoToday(),end=plusDays(today,range);
 var rows=installments.filter(function(x){return ['unpaid','partially_paid'].includes(String(x.status||'').toLowerCase())&&Number(x.amount_due)>Number(x.amount_paid||0)&&x.due_date>=today&&x.due_date<=end}).sort(function(a,b){return a.due_date.localeCompare(b.due_date)});
 body.textContent='';
 if(!rows.length){emptyRow(body,9,'No unpaid or partially paid installments due within the selected period.');stateBox.textContent='No upcoming payments in this period.';stateBox.hidden=false;return}
 stateBox.hidden=true;
 rows.forEach(function(x){var c=contracts.find(function(v){return v.id===x.contract_id})||{},tr=node('tr');
 cell(tr,c.contract_number||(c.id&&c.id.slice(0,8))||'—',true);
 cell(tr,propertyNames[c.property_id]||'—');cell(tr,c.landlord_name||'—');cell(tr,x.installment_number||'—');cell(tr,date(x.due_date));cell(tr,money(x.amount_due,x.currency));cell(tr,money(x.amount_paid,x.currency));cell(tr,money(Math.max(0,Number(x.amount_due)-Number(x.amount_paid)),x.currency));
 var td=node('td');td.appendChild(status(x.status));tr.appendChild(td);body.appendChild(tr)
 })
}

function makeField(label,id,type,required,options){
 var wrap=node('label','sf-cl-field');wrap.appendChild(node('span','',label+(required?' *':'')));
 var input;
 if(type==='select'){input=node('select','sf-fin-select');(options||[]).forEach(function(o){var op=node('option','',o.label);op.value=o.value;input.appendChild(op)})}
 else {input=node('input','sf-fin-input');input.type=type||'text'}
 input.id=id;if(required)input.required=true;wrap.appendChild(input);return wrap
}
function openCreate(){
 var host=byId('sf-cl-form-host');host.textContent='';
 var panel=node('section','sf-cl-create-panel');panel.setAttribute('aria-labelledby','sf-cl-create-title');
 var head=node('div','sf-fin-card-header');var heading=node('div');heading.appendChild(node('h2','', 'Create Company Lease Contract'));heading.appendChild(node('p','sf-fin-card-subtitle','Save a draft now. No installments or payments are created.'));head.appendChild(heading);
 var close=node('button','sf-fin-btn sf-fin-btn-secondary','Cancel');close.type='button';close.addEventListener('click',function(){host.textContent=''});head.appendChild(close);panel.appendChild(head);
 var grid=node('div','sf-cl-form-grid');
 var property=makeField('Property','sf-cl-f-property','select',true,[{value:'',label:'Select property'}]);
 Object.keys(propertyNames).sort(function(a,b){return propertyNames[a].localeCompare(propertyNames[b])}).forEach(function(id){var op=node('option','',propertyNames[id]);op.value=id;byId;property.querySelector('select').appendChild(op)});
 grid.appendChild(property);
 grid.appendChild(makeField('Landlord Name','sf-cl-f-landlord','text',true));
 grid.appendChild(makeField('Landlord Phone','sf-cl-f-phone','tel',false));
 grid.appendChild(makeField('Landlord Email','sf-cl-f-email','email',false));
 grid.appendChild(makeField('Start Date','sf-cl-f-start','date',true));
 grid.appendChild(makeField('End Date','sf-cl-f-end','date',true));
 grid.appendChild(makeField('Rent Amount','sf-cl-f-rent','number',true));
 grid.appendChild(makeField('Currency','sf-cl-f-currency','select',true,[{value:'EGP',label:'EGP'},{value:'USD',label:'USD'},{value:'EUR',label:'EUR'},{value:'GBP',label:'GBP'}]));
 grid.appendChild(makeField('Payment Frequency','sf-cl-f-frequency','select',true,[{value:'monthly',label:'Monthly'},{value:'quarterly',label:'Quarterly'},{value:'semi_annual',label:'Semi-Annual'},{value:'annual',label:'Annual'}]));
 grid.appendChild(makeField('Security Deposit','sf-cl-f-deposit','number',false));
 grid.appendChild(makeField('First Payment Date','sf-cl-f-first-payment','date',true));
 var increase=makeField('Annual Increase','sf-cl-f-increase-enabled','select',true,[{value:'false',label:'No'},{value:'true',label:'Yes'}]);grid.appendChild(increase);
 grid.appendChild(makeField('Increase Percentage (%)','sf-cl-f-increase-percent','number',false));
 grid.appendChild(makeField('First Increase Date','sf-cl-f-increase-date','date',false));
 panel.appendChild(grid);
 var notes=node('label','sf-cl-field sf-cl-notes-field');notes.appendChild(node('span','','Internal Notes'));var ta=node('textarea','sf-fin-input');ta.id='sf-cl-f-notes';ta.rows=3;notes.appendChild(ta);panel.appendChild(notes);
 var msg=node('div','sf-cl-form-message');msg.id='sf-cl-form-message';msg.setAttribute('role','status');panel.appendChild(msg);
 var actions=node('div','sf-cl-form-actions');var save=node('button','sf-fin-btn','Save Draft');save.type='button';save.id='sf-cl-save-draft';actions.appendChild(save);panel.appendChild(actions);host.appendChild(panel);
 byId('sf-cl-f-deposit').value='0';byId('sf-cl-f-increase-percent').value='';byId('sf-cl-f-increase-date').disabled=true;
 byId('sf-cl-f-increase-enabled').addEventListener('change',function(){var on=this.value==='true';byId('sf-cl-f-increase-percent').disabled=!on;byId('sf-cl-f-increase-date').disabled=!on});
 byId('sf-cl-save-draft').addEventListener('click',saveDraft);
 panel.scrollIntoView({behavior:'smooth',block:'start'});
}
function generatedContractNumber(){
 var d=cairoToday().replace(/-/g,'');var suffix=(window.crypto&&crypto.randomUUID?crypto.randomUUID().replace(/-/g,'').slice(0,6):Math.random().toString(36).slice(2,8)).toUpperCase();
 return 'CL-'+d+'-'+suffix;
}
async function saveDraft(){
 var button=byId('sf-cl-save-draft'),msg=byId('sf-cl-form-message');
 function val(id){return byId(id).value.trim()}
 var start=val('sf-cl-f-start'),end=val('sf-cl-f-end'),first=val('sf-cl-f-first-payment'),rent=Number(val('sf-cl-f-rent')),deposit=Number(val('sf-cl-f-deposit')||0),enabled=val('sf-cl-f-increase-enabled')==='true',pct=Number(val('sf-cl-f-increase-percent')||0),increaseDate=val('sf-cl-f-increase-date');
 msg.textContent='';msg.className='sf-cl-form-message';
 if(!val('sf-cl-f-property')||!val('sf-cl-f-landlord')||!start||!end||!first||!val('sf-cl-f-rent')||!val('sf-cl-f-frequency')){msg.textContent='Complete all required fields.';msg.classList.add('error');return}
 if(end<start||first<start||first>end){msg.textContent='Check the contract dates and first payment date.';msg.classList.add('error');return}
 if(!Number.isFinite(rent)||rent<=0||!Number.isFinite(deposit)||deposit<0){msg.textContent='Enter a valid rent amount and security deposit.';msg.classList.add('error');return}
 if(enabled&&(!Number.isFinite(pct)||pct<=0||pct>100||!increaseDate||increaseDate<=start||increaseDate>end)){msg.textContent='Enter a valid annual increase percentage and date within the contract period.';msg.classList.add('error');return}
 if(!enabled&&(pct||increaseDate)){msg.textContent='Disable annual increase or clear its percentage and date.';msg.classList.add('error');return}
 var payload={company_id:companyId,property_id:val('sf-cl-f-property'),contract_number:generatedContractNumber(),landlord_name:val('sf-cl-f-landlord'),landlord_phone:val('sf-cl-f-phone')||null,landlord_email:val('sf-cl-f-email')||null,start_date:start,end_date:end,rent_amount:rent,currency:val('sf-cl-f-currency'),payment_frequency:val('sf-cl-f-frequency'),security_deposit:deposit,first_payment_date:first,annual_increase_enabled:enabled,annual_increase_percent:enabled?pct:null,first_increase_date:enabled?increaseDate:null,notes:val('sf-cl-f-notes')||null,status:'draft',created_by:(await db.auth.getUser()).data.user.id};
 button.disabled=true;button.textContent='Saving…';
 try{
  var result=await db.from('company_lease_contracts').insert(payload).select('id').single();
  if(result.error)throw result.error;
  msg.textContent='Draft saved successfully. Contract '+payload.contract_number;msg.classList.add('success');
  await load();
  window.setTimeout(function(){byId('sf-cl-form-host').textContent=''},900);
 }catch(e){console.error('Company Lease draft save error:',e);msg.textContent=e.message||'Unable to save draft. Check permissions and required fields.';msg.classList.add('error');button.disabled=false;button.textContent='Save Draft'}
}
function renderContracts(){
 var body=byId('sf-cl-contract-rows');body.textContent='';
 if(!contracts.length){emptyRow(body,6,'No Company Lease contracts found for this company.');return}
 contracts.forEach(function(c){var tr=node('tr','sf-cl-contract-row');tr.tabIndex=0;tr.setAttribute('role','button');
 cell(tr,c.contract_number||c.id.slice(0,8),true);cell(tr,propertyNames[c.property_id]||'Property '+c.property_id.slice(0,8));cell(tr,c.landlord_name);cell(tr,date(c.start_date)+' – '+date(c.end_date));cell(tr,money(c.rent_amount,c.currency));var td=node('td');td.appendChild(status(c.status));tr.appendChild(td);
 tr.addEventListener('click',function(){loadDetail(c)});tr.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' '){e.preventDefault();loadDetail(c)}});body.appendChild(tr)})
}
async function loadDetail(c){
 byId('sf-cl-detail').hidden=false;byId('sf-cl-detail-title').textContent='Contract '+(c.contract_number||c.id.slice(0,8));
 byId('sf-cl-detail-subtitle').textContent=(propertyNames[c.property_id]||'Property')+' · '+date(c.start_date)+' – '+date(c.end_date)+' · '+money(c.rent_amount,c.currency);
 byId('sf-cl-phone').textContent=c.landlord_phone||'—';byId('sf-cl-email').textContent=c.landlord_email||'—';byId('sf-cl-frequency').textContent=c.payment_frequency||'—';byId('sf-cl-deposit').textContent=money(c.security_deposit,c.currency);byId('sf-cl-notes').textContent=c.notes||'—';
 var ids=['sf-cl-installment-rows','sf-cl-payment-rows','sf-cl-increase-rows'];ids.forEach(function(id){byId(id).textContent='Loading…'});byId('sf-cl-documents').textContent='Loading…';
 try{
  var a=await db.from('company_lease_installments').select('id,installment_number,period_start,period_end,due_date,amount_due,amount_paid,currency,status').eq('company_id',companyId).eq('contract_id',c.id).order('installment_number');
  if(a.error)throw a.error;var ins=a.data||[],iid=ins.map(function(x){return x.id});
  var results=await Promise.all([
   iid.length?db.from('company_lease_payment_transactions').select('id,installment_id,amount,payment_date,payment_method,reference_number,paid_by').eq('company_id',companyId).in('installment_id',iid).order('payment_date',{ascending:false}):Promise.resolve({data:[]}),
   db.from('company_lease_documents').select('id,file_name,file_path,document_type,created_at').eq('company_id',companyId).eq('contract_id',c.id).order('created_at',{ascending:false}),
   db.from('company_lease_increase_history').select('id,increase_number,effective_date,increase_percent,previous_rent_amount,new_rent_amount').eq('company_id',companyId).eq('contract_id',c.id).order('increase_number')
  ]);results.forEach(function(x){if(x.error)throw x.error});
  var ib=byId(ids[0]);ib.textContent='';if(!ins.length)emptyRow(ib,7,'No installments generated.');
  ins.forEach(function(x){var tr=node('tr');cell(tr,x.installment_number);cell(tr,date(x.period_start)+' – '+date(x.period_end));cell(tr,date(x.due_date));cell(tr,money(x.amount_due,x.currency));cell(tr,money(x.amount_paid,x.currency));cell(tr,money(Math.max(0,Number(x.amount_due)-Number(x.amount_paid)),x.currency));var td=node('td');td.appendChild(status(x.status));tr.appendChild(td);ib.appendChild(tr)});
  var pb=byId(ids[1]);pb.textContent='';var pays=results[0].data||[];if(!pays.length)emptyRow(pb,5,'No payment records.');
  pays.forEach(function(x){var tr=node('tr');cell(tr,date(x.payment_date));cell(tr,money(x.amount,c.currency));cell(tr,x.payment_method);cell(tr,x.reference_number);cell(tr,x.paid_by?x.paid_by.slice(0,8):'—');pb.appendChild(tr)});
  var docs=byId('sf-cl-documents');docs.textContent='';var ds=results[1].data||[];if(!ds.length)docs.textContent='No documents.';
  ds.forEach(function(x){var item=node('div','sf-cl-record');item.appendChild(node('span','',x.file_name||x.document_type||'Document'));item.appendChild(node('small','',date(String(x.created_at||'').slice(0,10))));docs.appendChild(item)});
  var hb=byId(ids[2]);hb.textContent='';var hs=results[2].data||[];if(!hs.length)emptyRow(hb,5,'No increase records.');
  hs.forEach(function(x){var tr=node('tr');cell(tr,x.increase_number);cell(tr,date(x.effective_date));cell(tr,Number(x.increase_percent)+'%');cell(tr,money(x.previous_rent_amount,c.currency));cell(tr,money(x.new_rent_amount,c.currency));hb.appendChild(tr)});
  byId('sf-cl-detail').scrollIntoView({behavior:'smooth',block:'start'});
 }catch(e){console.error('Company Lease detail error:',e);byId('sf-cl-detail-subtitle').textContent='Unable to load contract details. Check table permissions and refresh.'}
}
async function load(){
 if(!db||!companyId)return;state('Loading Company Lease records…',false);
 try{
  var r=await Promise.all([
   db.from('company_lease_contracts').select('id,property_id,contract_number,landlord_name,landlord_phone,landlord_email,start_date,end_date,rent_amount,currency,payment_frequency,security_deposit,status,notes').eq('company_id',companyId).order('start_date',{ascending:false}),
   db.from('properties').select('id,property_name').eq('company_id',companyId),
   db.from('company_lease_installments').select('id,contract_id,installment_number,due_date,amount_due,amount_paid,currency,status').eq('company_id',companyId)
  ]);r.forEach(function(x){if(x.error)throw x.error});
  contracts=r[0].data||[];installments=r[2].data||[];propertyNames={};(r[1].data||[]).forEach(function(x){propertyNames[x.id]=x.property_name});
  renderContracts();renderKpis(installments);renderUpcoming();loaded=true;state(contracts.length?'':'No Company Lease contracts found for this company.',false);
 }catch(e){console.error('Company Lease load error:',e);state('Unable to load Company Lease records. Check company access and table permissions, then refresh.',true)}
}
async function init(){
 try{var start=Date.now();while(!(window.StayFlowSupabase&&window.StayFlowReady)){if(Date.now()-start>15000)throw Error('StayFlow initialization timed out.');await new Promise(function(ok){setTimeout(ok,100)})}
 db=await Promise.resolve(window.StayFlowReady)||window.StayFlowSupabase;var u=await db.auth.getUser();if(u.error)throw u.error;if(!u.data||!u.data.user)throw Error('Not authenticated.');
 var p=await db.from('profiles').select('company_id,role,is_active,is_super_admin,is_platform_admin').eq('id',u.data.user.id).maybeSingle();if(p.error)throw p.error;var x=p.data;
 if(!x||!x.company_id||x.is_active!==true||x.is_platform_admin===true||(x.role!=='owner'&&x.role!=='admin'&&x.is_super_admin!==true))throw Error('Insufficient permissions to access Company Leases.');
 companyId=x.company_id;byId('sf-fin-tab-company-leases').addEventListener('click',function(){if(!loaded)load()});byId('sf-cl-refresh').addEventListener('click',load);byId('sf-cl-create').addEventListener('click',openCreate);byId('sf-cl-upcoming-range').addEventListener('change',renderUpcoming);byId('sf-cl-detail-close').addEventListener('click',function(){byId('sf-cl-detail').hidden=true})
 }catch(e){console.error('Company Lease init error:',e);state(e.message||'Unable to initialize Company Leases.',true)}
}
init();
})();