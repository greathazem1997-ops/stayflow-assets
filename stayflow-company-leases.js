/* STAYFLOW Company Leases — read-only module */
(function(){
'use strict';
var root=document.getElementById('sf-financial');if(!root||root.dataset.companyLeasesInit==='1')return;root.dataset.companyLeasesInit='1';
var db,companyId,contracts=[],propertyNames={},installments=[],loaded=false,editingContractId=null,modalRestoreDetail=false,currentDetailContract=null,contractView='cards',contractSearch='';
function byId(id){return document.getElementById(id)}
function showDetailModal(){var host=byId('sf-cl-detail-host'),panel=byId('sf-cl-detail');if(!host||!panel)return;host.textContent='';panel.hidden=false;panel.classList.add('sf-cl-modal-panel');panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','true');panel.setAttribute('aria-labelledby','sf-cl-detail-title');host.classList.add('sf-cl-modal-open');host.appendChild(panel)}
function closeDetailModal(){var host=byId('sf-cl-detail-host'),panel=byId('sf-cl-detail');if(host){host.textContent='';host.classList.remove('sf-cl-modal-open')}if(panel){panel.hidden=true;panel.classList.remove('sf-cl-modal-panel')}}
function closeFormModal(restoreDetail){var host=byId('sf-cl-form-host');host.textContent='';host.classList.remove('sf-cl-modal-open');if(restoreDetail||modalRestoreDetail)showDetailModal();modalRestoreDetail=false}
function showFormModal(host,panel,restoreDetail){modalRestoreDetail=!!restoreDetail;panel.classList.add('sf-cl-modal-panel');panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','true');host.classList.add('sf-cl-modal-open');host.appendChild(panel)}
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
function openCreate(existing){
 if(existing)closeDetailModal();
 editingContractId=existing&&existing.status==='draft'?existing.id:null;
 var host=byId('sf-cl-form-host');host.textContent='';host.classList.remove('sf-cl-modal-open');
 var panel=node('section','sf-cl-create-panel');panel.setAttribute('aria-labelledby','sf-cl-modal-title');
 var head=node('div','sf-fin-card-header');var heading=node('div');var modalTitle=node('h2','',editingContractId?'Edit Draft Contract':'Create Company Lease Contract');modalTitle.id='sf-cl-modal-title';heading.appendChild(modalTitle);heading.appendChild(node('p','sf-fin-card-subtitle',editingContractId?'Update this draft before activation.':'Save a draft now. No installments or payments are created.'));head.appendChild(heading);
 var close=node('button','sf-fin-btn sf-fin-btn-secondary','Cancel');close.type='button';close.addEventListener('click',function(){closeFormModal(!!existing)});head.appendChild(close);panel.appendChild(head);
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
 var actions=node('div','sf-cl-form-actions');var save=node('button','sf-fin-btn',editingContractId?'Save Changes':'Save Draft');save.type='button';save.id='sf-cl-save-draft';actions.appendChild(save);panel.appendChild(actions);showFormModal(host,panel,!!existing);
 byId('sf-cl-f-deposit').value=existing?String(existing.security_deposit||0):'0';byId('sf-cl-f-increase-percent').value=existing&&existing.annual_increase_percent!=null?String(existing.annual_increase_percent):'';byId('sf-cl-f-increase-date').disabled=true;
 if(existing){
  var fields={'sf-cl-f-property':existing.property_id,'sf-cl-f-landlord':existing.landlord_name,'sf-cl-f-phone':existing.landlord_phone||'','sf-cl-f-email':existing.landlord_email||'','sf-cl-f-start':existing.start_date,'sf-cl-f-end':existing.end_date,'sf-cl-f-rent':existing.rent_amount,'sf-cl-f-currency':existing.currency,'sf-cl-f-frequency':existing.payment_frequency,'sf-cl-f-first-payment':existing.first_payment_date,'sf-cl-f-increase-enabled':String(!!existing.annual_increase_enabled),'sf-cl-f-increase-percent':existing.annual_increase_percent==null?'':existing.annual_increase_percent,'sf-cl-f-increase-date':existing.first_increase_date||'','sf-cl-f-notes':existing.notes||''};
  Object.keys(fields).forEach(function(id){if(byId(id))byId(id).value=fields[id]});
  byId('sf-cl-f-increase-percent').disabled=!existing.annual_increase_enabled;byId('sf-cl-f-increase-date').disabled=!existing.annual_increase_enabled;
 }
 byId('sf-cl-f-increase-enabled').addEventListener('change',function(){var on=this.value==='true';byId('sf-cl-f-increase-percent').disabled=!on;byId('sf-cl-f-increase-date').disabled=!on});
 byId('sf-cl-save-draft').addEventListener('click',saveDraft);
 var firstField=byId('sf-cl-f-property');if(firstField)firstField.focus();
}
function generatedContractNumber(){
 var d=cairoToday().replace(/-/g,'');var suffix=(window.crypto&&crypto.randomUUID?crypto.randomUUID().replace(/-/g,'').slice(0,6):Math.random().toString(36).slice(2,8)).toUpperCase();
 return 'CL-'+d+'-'+suffix;
}
async function saveDraft(){
 var button=byId('sf-cl-save-draft'),msg=byId('sf-cl-form-message');
 function val(id){return byId(id).value.trim()}
 var start=val('sf-cl-f-start'),end=val('sf-cl-f-end'),first=val('sf-cl-f-first-payment'),rent=Number(val('sf-cl-f-rent')),deposit=Number(val('sf-cl-f-deposit')||0),currency=val('sf-cl-f-currency').trim().toUpperCase(),enabled=val('sf-cl-f-increase-enabled')==='true',pct=Number(val('sf-cl-f-increase-percent')||0),increaseDate=val('sf-cl-f-increase-date');
 msg.textContent='';msg.className='sf-cl-form-message';
 if(!val('sf-cl-f-property')||!val('sf-cl-f-landlord')||!start||!end||!first||!val('sf-cl-f-rent')||!val('sf-cl-f-frequency')){msg.textContent='Complete all required fields.';msg.classList.add('error');return}
 if(!/^[A-Z]{3}$/.test(currency)){msg.textContent='Select a valid 3-letter currency code (for example EGP, USD, EUR or GBP).';msg.classList.add('error');return}
 if(end<start||first<start||first>end){msg.textContent='Check the contract dates and first payment date.';msg.classList.add('error');return}
 if(!Number.isFinite(rent)||rent<=0||!Number.isFinite(deposit)||deposit<0){msg.textContent='Enter a valid rent amount and security deposit.';msg.classList.add('error');return}
 if(enabled&&(!Number.isFinite(pct)||pct<=0||pct>100||!increaseDate||increaseDate<=start||increaseDate>end)){msg.textContent='Enter a valid annual increase percentage and date within the contract period.';msg.classList.add('error');return}
 if(!enabled&&(pct||increaseDate)){msg.textContent='Disable annual increase or clear its percentage and date.';msg.classList.add('error');return}
 var user=(await db.auth.getUser()).data.user;
 var payload={company_id:companyId,property_id:val('sf-cl-f-property'),landlord_name:val('sf-cl-f-landlord'),landlord_phone:val('sf-cl-f-phone')||null,landlord_email:val('sf-cl-f-email')||null,start_date:start,end_date:end,rent_amount:rent,currency:currency,payment_frequency:val('sf-cl-f-frequency'),security_deposit:deposit,first_payment_date:first,annual_increase_enabled:enabled,annual_increase_percent:enabled?pct:null,first_increase_date:enabled?increaseDate:null,notes:val('sf-cl-f-notes')||null,updated_by:user.id};
 if(!editingContractId){payload.contract_number=generatedContractNumber();payload.status='draft';payload.created_by=user.id;}
 button.disabled=true;button.textContent='Saving…';
 try{
  var result=editingContractId?await db.from('company_lease_contracts').update(payload).eq('id',editingContractId).eq('company_id',companyId).eq('status','draft').select('id').single():await db.from('company_lease_contracts').insert(payload).select('id').single();
  if(result.error)throw result.error;
  msg.textContent=editingContractId?'Draft updated successfully.':'Draft saved successfully. Contract '+payload.contract_number;msg.classList.add('success');
  var savedId=editingContractId||result.data.id;editingContractId=null;
  await load();
  window.setTimeout(function(){closeFormModal(false);var fresh=contracts.find(function(x){return x.id===savedId});if(fresh)loadDetail(fresh)},900);
 }catch(e){console.error('Company Lease draft save error:',e);msg.textContent=e.message||'Unable to save draft. Check permissions and required fields.';msg.classList.add('error');button.disabled=false;button.textContent=editingContractId?'Save Changes':'Save Draft'}
}
function openContract(c){
 if(!c)return;
 loadDetail(c);
}
function visibleContracts(){
 var q=String(contractSearch||'').trim().toLowerCase();
 return contracts.filter(function(c){
  if(!q)return true;
  return [c.contract_number,propertyNames[c.property_id],c.landlord_name,c.status,c.currency].join(' ').toLowerCase().includes(q);
 });
}
function renderContracts(){
 var body=byId('sf-cl-contract-rows'),cards=byId('sf-cl-contract-cards'),list=byId('sf-cl-contract-list');
 body.textContent='';cards.textContent='';
 var shown=visibleContracts();
 if(!contracts.length){emptyRow(body,6,'No Company Lease contracts found for this company.');cards.appendChild(node('div','sf-cl-empty-card','No Company Lease contracts found for this company.'));return}
 if(!shown.length){emptyRow(body,6,'No contracts match your search.');cards.appendChild(node('div','sf-cl-empty-card','No contracts match your search.'));return}
 shown.forEach(function(c){
  var tr=node('tr','sf-cl-contract-row');tr.tabIndex=0;tr.setAttribute('role','button');
  cell(tr,c.contract_number||c.id.slice(0,8),true);cell(tr,propertyNames[c.property_id]||'Property '+c.property_id.slice(0,8));cell(tr,c.landlord_name);cell(tr,date(c.start_date)+' – '+date(c.end_date));cell(tr,money(c.rent_amount,c.currency));var td=node('td');td.appendChild(status(c.status));tr.appendChild(td);
  tr.addEventListener('click',function(){openContract(c)});tr.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' '){e.preventDefault();openContract(c)}});body.appendChild(tr);
  var card=node('button','sf-cl-contract-card');card.type='button';card.setAttribute('aria-label','Open contract '+(c.contract_number||c.id.slice(0,8)));
  var top=node('div','sf-cl-card-top'),identity=node('div','sf-cl-card-identity');
  identity.appendChild(node('span','sf-cl-card-eyebrow','LEASE CONTRACT'));
  identity.appendChild(node('strong','sf-cl-card-number',c.contract_number||c.id.slice(0,8)));
  top.appendChild(identity);top.appendChild(status(c.status));card.appendChild(top);
  card.appendChild(node('div','sf-cl-card-property',propertyNames[c.property_id]||'Property '+c.property_id.slice(0,8)));
  card.appendChild(node('div','sf-cl-card-landlord',c.landlord_name||'Landlord not specified'));
  var meta=node('div','sf-cl-card-meta');
  var period=node('div');period.appendChild(node('span','','LEASE PERIOD'));period.appendChild(node('strong','',date(c.start_date)+' – '+date(c.end_date)));meta.appendChild(period);
  var rent=node('div');rent.appendChild(node('span','','RENT / '+String(c.payment_frequency||'period').replace(/_/g,' ').toUpperCase()));rent.appendChild(node('strong','',money(c.rent_amount,c.currency)));meta.appendChild(rent);
  card.appendChild(meta);
  var related=installments.filter(function(x){return x.contract_id===c.id&&x.status!=='cancelled'});
  var due=related.reduce(function(sum,x){return sum+Math.max(0,Number(x.amount_due)-Number(x.amount_paid||0))},0);
  var paid=related.reduce(function(sum,x){return sum+Number(x.amount_paid||0)},0);
  var bar=node('div','sf-cl-card-balance');
  var balanceRow=node('div','sf-cl-card-balance-row');balanceRow.appendChild(node('span','','Paid to date'));balanceRow.appendChild(node('strong','',money(paid,c.currency)));bar.appendChild(balanceRow);
  var track=node('div','sf-cl-progress');var fill=node('span');var total=related.reduce(function(sum,x){return sum+Number(x.amount_due||0)},0);fill.style.width=(total>0?Math.min(100,Math.max(0,paid/total*100)):0)+'%';track.appendChild(fill);bar.appendChild(track);
  var outstanding=node('div','sf-cl-card-balance-row sf-cl-card-outstanding');outstanding.appendChild(node('span','','Outstanding'));outstanding.appendChild(node('strong','',money(due,c.currency)));bar.appendChild(outstanding);card.appendChild(bar);
  var footer=node('div','sf-cl-card-footer');footer.appendChild(node('span','','View contract details'));footer.appendChild(node('span','sf-cl-card-arrow','→'));card.appendChild(footer);
  card.addEventListener('click',function(){openContract(c)});cards.appendChild(card);
 });
 if(list)list.hidden=contractView!=='list';
 cards.hidden=contractView!=='cards';
 document.querySelectorAll('[data-cl-view]').forEach(function(btn){var active=btn.getAttribute('data-cl-view')===contractView;btn.classList.toggle('active',active);btn.setAttribute('aria-pressed',active?'true':'false')});
}
function openActiveEdit(c){
 closeDetailModal();
 var host=byId('sf-cl-form-host');host.textContent='';host.classList.remove('sf-cl-modal-open');
 var panel=node('section','sf-cl-create-panel');panel.setAttribute('aria-labelledby','sf-cl-active-modal-title');
 var head=node('div','sf-fin-card-header'),heading=node('div'),activeTitle=node('h2','','Edit Contract Details');activeTitle.id='sf-cl-active-modal-title';heading.appendChild(activeTitle);
 heading.appendChild(node('p','sf-fin-card-subtitle','Only contact details and internal notes can be changed after activation.'));
 head.appendChild(heading);
 var cancel=node('button','sf-fin-btn sf-fin-btn-secondary','Cancel');cancel.type='button';cancel.addEventListener('click',function(){closeFormModal(true)});head.appendChild(cancel);panel.appendChild(head);
 var grid=node('div','sf-cl-form-grid');
 var name=makeField('Landlord Name','sf-cl-active-name','text',true);grid.appendChild(name);
 var phone=makeField('Landlord Phone','sf-cl-active-phone','tel',false);grid.appendChild(phone);
 var email=makeField('Landlord Email','sf-cl-active-email','email',false);grid.appendChild(email);
 panel.appendChild(grid);
 var notes=node('label','sf-cl-field sf-cl-notes-field');notes.appendChild(node('span','','Internal Notes'));var ta=node('textarea','sf-fin-input');ta.id='sf-cl-active-notes';ta.rows=3;notes.appendChild(ta);panel.appendChild(notes);
 var msg=node('div','sf-cl-form-message');msg.id='sf-cl-active-message';msg.setAttribute('role','status');panel.appendChild(msg);
 var actions=node('div','sf-cl-form-actions'),save=node('button','sf-fin-btn','Save Details');save.type='button';actions.appendChild(save);panel.appendChild(actions);showFormModal(host,panel,true);
 byId('sf-cl-active-name').value=c.landlord_name||'';byId('sf-cl-active-phone').value=c.landlord_phone||'';byId('sf-cl-active-email').value=c.landlord_email||'';byId('sf-cl-active-notes').value=c.notes||'';
 save.addEventListener('click',async function(){
  var name=byId('sf-cl-active-name').value.trim(),email=byId('sf-cl-active-email').value.trim(),phone=byId('sf-cl-active-phone').value.trim(),notesValue=byId('sf-cl-active-notes').value.trim();
  msg.textContent='';msg.className='sf-cl-form-message';
  if(!name){msg.textContent='Landlord name is required.';msg.classList.add('error');return}
  if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){msg.textContent='Enter a valid email address.';msg.classList.add('error');return}
  save.disabled=true;save.textContent='Saving…';
  try{
   var user=(await db.auth.getUser()).data.user;
   var result=await db.from('company_lease_contracts').update({landlord_name:name,landlord_phone:phone||null,landlord_email:email||null,notes:notesValue||null,updated_by:user.id}).eq('id',c.id).eq('company_id',companyId).eq('status','active').select('id').single();
   if(result.error)throw result.error;
   closeFormModal(false);await load();var fresh=contracts.find(function(x){return x.id===c.id});if(fresh)loadDetail(fresh);state('Contract details updated. Financial terms and installments were not changed.',false);
  }catch(e){console.error('Company Lease active details update error:',e);msg.textContent=e.message||'Unable to update contract details.';msg.classList.add('error');save.disabled=false;save.textContent='Save Details'}
 });
 byId('sf-cl-detail').hidden=true;byId('sf-cl-active-name').focus();
}
function openRecordPayment(c,ins){
 closeDetailModal();
 var host=byId('sf-cl-form-host');host.textContent='';host.classList.remove('sf-cl-modal-open');
 var panel=node('section','sf-cl-create-panel'),head=node('div','sf-fin-card-header'),heading=node('div');
 heading.appendChild(node('h2','','Record Company Lease Payment'));
 heading.appendChild(node('p','sf-fin-card-subtitle','Record an actual outgoing payment. The company cash outflow updates automatically.'));
 head.appendChild(heading);var cancel=node('button','sf-fin-btn sf-fin-btn-secondary','Cancel');cancel.type='button';cancel.addEventListener('click',function(){closeFormModal(true)});head.appendChild(cancel);panel.appendChild(head);
 var grid=node('div','sf-cl-form-grid');
 var wrap=node('label','sf-cl-field');wrap.appendChild(node('span','','Installment *'));var select=node('select','sf-fin-select');select.id='sf-cl-pay-installment';
 ins.filter(function(x){return Number(x.amount_due)>Number(x.amount_paid||0)}).forEach(function(x){var op=node('option','', '#'+x.installment_number+' · Due '+date(x.due_date)+' · Remaining '+money(Number(x.amount_due)-Number(x.amount_paid),x.currency));op.value=x.id;select.appendChild(op)});wrap.appendChild(select);grid.appendChild(wrap);
 grid.appendChild(makeField('Amount Paid','sf-cl-pay-amount','number',true));
 grid.appendChild(makeField('Payment Date','sf-cl-pay-date','date',true));
 grid.appendChild(makeField('Payment Method','sf-cl-pay-method','select',true,[{value:'cash',label:'Cash'},{value:'bank_transfer',label:'Bank Transfer'},{value:'check',label:'Check'},{value:'other',label:'Other'}]));
 grid.appendChild(makeField('Reference Number','sf-cl-pay-reference','text',false));panel.appendChild(grid);
 var notes=node('label','sf-cl-field sf-cl-notes-field');notes.appendChild(node('span','','Notes'));var ta=node('textarea','sf-fin-input');ta.id='sf-cl-pay-notes';ta.rows=3;notes.appendChild(ta);panel.appendChild(notes);
 var msg=node('div','sf-cl-form-message');msg.id='sf-cl-pay-message';msg.setAttribute('role','status');panel.appendChild(msg);
 var actions=node('div','sf-cl-form-actions'),save=node('button','sf-fin-btn','Save Payment');save.type='button';actions.appendChild(save);panel.appendChild(actions);
 showFormModal(host,panel,true);
 var first=ins.filter(function(x){return Number(x.amount_due)>Number(x.amount_paid||0)})[0];if(first){select.value=first.id;byId('sf-cl-pay-amount').value=(Number(first.amount_due)-Number(first.amount_paid||0)).toFixed(2)}
 byId('sf-cl-pay-date').value=cairoToday();
 select.addEventListener('change',function(){var x=ins.find(function(v){return v.id===select.value});if(x)byId('sf-cl-pay-amount').value=(Number(x.amount_due)-Number(x.amount_paid||0)).toFixed(2)});
 save.addEventListener('click',async function(){
  var installmentId=select.value,amount=Number(byId('sf-cl-pay-amount').value),paymentDate=byId('sf-cl-pay-date').value,method=byId('sf-cl-pay-method').value,ref=byId('sf-cl-pay-reference').value.trim(),note=byId('sf-cl-pay-notes').value.trim(),chosen=ins.find(function(x){return x.id===installmentId}),remaining=chosen?Number(chosen.amount_due)-Number(chosen.amount_paid||0):0;
  msg.textContent='';msg.className='sf-cl-form-message';
  if(!chosen||!paymentDate||!method||!Number.isFinite(amount)||amount<=0){msg.textContent='Complete the required payment fields with a valid amount.';msg.classList.add('error');return}
  if(amount>remaining+0.0001){msg.textContent='Payment exceeds the remaining installment balance ('+money(remaining,c.currency)+').';msg.classList.add('error');return}
  save.disabled=true;save.textContent='Saving…';
  try{
   var user=(await db.auth.getUser()).data.user;
   var result=await db.from('company_lease_payment_transactions').insert({company_id:companyId,installment_id:installmentId,amount:amount,payment_date:paymentDate,payment_method:method,reference_number:ref||null,notes:note||null,paid_by:user.id,created_by:user.id}).select('id').single();
   if(result.error)throw result.error;
   closeFormModal(false);await load();var fresh=contracts.find(function(x){return x.id===c.id});if(fresh)await loadDetail(fresh);
   state('Payment recorded. Company cash outflow and financial totals have been refreshed.',false);
  }catch(e){console.error('Company Lease payment error:',e);msg.textContent=e.message||'Unable to record payment.';msg.classList.add('error');save.disabled=false;save.textContent='Save Payment'}
 });
 byId('sf-cl-pay-amount').focus();
}
function configureDetailActions(c){
 var header=byId('sf-cl-detail').querySelector('.sf-fin-card-header');
 header.querySelectorAll('[data-sf-cl-action]').forEach(function(x){x.remove()});
 var close=byId('sf-cl-detail-close');
 function action(label,fn,secondary){var b=node('button','sf-fin-btn'+(secondary?' sf-fin-btn-secondary':''),label);b.type='button';b.setAttribute('data-sf-cl-action','1');b.addEventListener('click',fn);header.insertBefore(b,close)}
 if(c.status==='draft'){
  action('Edit Draft',function(){openCreate(c);byId('sf-cl-detail').hidden=true});
  action('Activate Contract',async function(){
   if(!window.confirm('Activate this lease contract? The contract will become active and its installment schedule will be generated. Financial terms will be locked after activation.'))return;
   try{
    var r=await db.rpc('stayflow_company_lease_activate',{p_contract_id:c.id});if(r.error)throw r.error;
    await load();var fresh=contracts.find(function(x){return x.id===c.id});if(fresh)loadDetail(fresh);
    state('Contract activated successfully. Installment schedule generated.',false);
   }catch(e){console.error('Company Lease activation error:',e);state(e.message||'Unable to activate this contract.',true)}
  });
  action('Delete Draft',async function(){
   if(!window.confirm('Delete this draft contract? This action cannot be undone.'))return;
   try{var r=await db.rpc('stayflow_company_lease_delete_draft',{p_contract_id:c.id});if(r.error)throw r.error;closeDetailModal();closeFormModal(false);await load();state('Draft contract deleted.',false)}
   catch(e){console.error('Company Lease draft delete error:',e);state(e.message||'Unable to delete draft contract.',true)}
  },true);
 }else{
  action('Record Payment',async function(){
   try{
    var q=await db.from('company_lease_installments').select('id,installment_number,due_date,amount_due,amount_paid,currency').eq('company_id',companyId).eq('contract_id',c.id).order('installment_number');
    if(q.error)throw q.error;
    var available=(q.data||[]).filter(function(x){return Number(x.amount_due)>Number(x.amount_paid||0)});
    if(!available.length){state('There is no remaining balance to pay on this contract.',false);return}
    openRecordPayment(c,q.data||[]);
   }catch(e){state(e.message||'Unable to load installments.',true)}
  });
  if(c.status==='active'){
   action('Edit Details',function(){openActiveEdit(c)});
   action('Terminate Contract',async function(){
    if(!window.confirm('Terminate this active contract? Existing installments, payments and documents will be preserved.'))return;
    try{var r=await db.rpc('stayflow_company_lease_terminate',{p_contract_id:c.id});if(r.error)throw r.error;await load();var fresh=contracts.find(function(x){return x.id===c.id});if(fresh)loadDetail(fresh);state('Contract terminated. Financial history was preserved.',false)}
    catch(e){console.error('Company Lease termination error:',e);state(e.message||'Unable to terminate contract.',true)}
   },true);
  }
 }

}
async function loadDetail(c){
 currentDetailContract=c;
 configureDetailActions(c);
 showDetailModal();byId('sf-cl-detail-title').textContent='Contract '+(c.contract_number||c.id.slice(0,8));
 byId('sf-cl-detail-subtitle').textContent=(propertyNames[c.property_id]||'Property')+' · '+date(c.start_date)+' – '+date(c.end_date)+' · '+money(c.rent_amount,c.currency);
 byId('sf-cl-phone').textContent=c.landlord_phone||'—';byId('sf-cl-email').textContent=c.landlord_email||'—';byId('sf-cl-frequency').textContent=c.payment_frequency||'—';byId('sf-cl-deposit').textContent=money(c.security_deposit,c.currency);byId('sf-cl-notes').textContent=c.notes||'—';
 var ids=['sf-cl-installment-rows','sf-cl-payment-rows','sf-cl-increase-rows'];ids.forEach(function(id){byId(id).textContent='Loading…'});byId('sf-cl-documents').textContent='Loading…';
 try{
  var a=await db.from('company_lease_installments').select('id,installment_number,period_start,period_end,due_date,amount_due,amount_paid,currency,status').eq('company_id',companyId).eq('contract_id',c.id).order('installment_number');
  if(a.error)throw a.error;var ins=a.data||[],iid=ins.map(function(x){return x.id});
  var results=await Promise.all([
   iid.length?db.from('company_lease_payment_transactions').select('id,installment_id,amount,payment_date,payment_method,reference_number,paid_by,notes').eq('company_id',companyId).in('installment_id',iid).order('payment_date',{ascending:false}):Promise.resolve({data:[]}),
   db.from('company_lease_documents').select('id,file_name,file_path,document_type,created_at').eq('company_id',companyId).eq('contract_id',c.id).order('created_at',{ascending:false}),
   db.from('company_lease_increase_history').select('id,increase_number,effective_date,increase_percent,previous_rent_amount,new_rent_amount').eq('company_id',companyId).eq('contract_id',c.id).order('increase_number'),
   db.from('company_lease_audit_log').select('id,action,performed_by,created_at').eq('company_id',companyId).eq('contract_id',c.id).order('created_at',{ascending:false})
  ]);results.forEach(function(x){if(x.error)throw x.error});
  var ib=byId(ids[0]);ib.textContent='';if(!ins.length)emptyRow(ib,7,'No installments generated.');
  ins.forEach(function(x){var tr=node('tr');cell(tr,x.installment_number);cell(tr,date(x.period_start)+' – '+date(x.period_end));cell(tr,date(x.due_date));cell(tr,money(x.amount_due,x.currency));cell(tr,money(x.amount_paid,x.currency));cell(tr,money(Math.max(0,Number(x.amount_due)-Number(x.amount_paid)),x.currency));var td=node('td');td.appendChild(status(x.status));tr.appendChild(td);ib.appendChild(tr)});
  var pb=byId(ids[1]);pb.textContent='';var pays=results[0].data||[];if(!pays.length)emptyRow(pb,5,'No payment records.');
  pays.forEach(function(x){var tr=node('tr');cell(tr,date(x.payment_date));cell(tr,money(x.amount,c.currency));cell(tr,x.payment_method);cell(tr,x.reference_number);cell(tr,x.paid_by?x.paid_by.slice(0,8):'—');pb.appendChild(tr)});
  var docs=byId('sf-cl-documents');docs.textContent='';var ds=results[1].data||[];if(!ds.length)docs.textContent='No documents.';
  ds.forEach(function(x){var item=node('div','sf-cl-record');item.appendChild(node('span','',x.file_name||x.document_type||'Document'));item.appendChild(node('small','',date(String(x.created_at||'').slice(0,10))));docs.appendChild(item)});
  var hb=byId(ids[2]);hb.textContent='';var hs=results[2].data||[];if(!hs.length)emptyRow(hb,5,'No increase records.');
  hs.forEach(function(x){var tr=node('tr');cell(tr,x.increase_number);cell(tr,date(x.effective_date));cell(tr,Number(x.increase_percent)+'%');cell(tr,money(x.previous_rent_amount,c.currency));cell(tr,money(x.new_rent_amount,c.currency));hb.appendChild(tr)});
  var audit=byId('sf-cl-audit');audit.textContent='';var logs=results[3].data||[];if(!logs.length)audit.textContent='No audit records.';
  logs.forEach(function(x){var item=node('div','sf-cl-record');var label=String(x.action||'updated').replace(/_/g,' ');item.appendChild(node('span','',label.charAt(0).toUpperCase()+label.slice(1)));item.appendChild(node('small','',new Date(x.created_at).toLocaleString('en-GB')+(x.performed_by?' · User '+x.performed_by.slice(0,8):'')));audit.appendChild(item)});
  var detailPanel=byId('sf-cl-detail');if(detailPanel)detailPanel.scrollTop=0;
 }catch(e){console.error('Company Lease detail error:',e);byId('sf-cl-detail-subtitle').textContent='Unable to load contract details. Check table permissions and refresh.'}
}
async function load(){
 if(!db||!companyId)return;state('Loading Company Lease records…',false);
 try{
  var r=await Promise.all([
   db.from('company_lease_contracts').select('id,property_id,contract_number,landlord_name,landlord_phone,landlord_email,start_date,end_date,rent_amount,currency,payment_frequency,security_deposit,first_payment_date,annual_increase_enabled,annual_increase_percent,first_increase_date,status,notes').eq('company_id',companyId).order('start_date',{ascending:false}),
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
 companyId=x.company_id;byId('sf-fin-tab-company-leases').addEventListener('click',function(){if(!loaded)load()});byId('sf-cl-refresh').addEventListener('click',load);byId('sf-cl-create').addEventListener('click',openCreate);byId('sf-cl-upcoming-range').addEventListener('change',renderUpcoming);byId('sf-cl-contract-search').addEventListener('input',function(e){contractSearch=e.target.value;renderContracts()});document.querySelectorAll('[data-cl-view]').forEach(function(btn){btn.addEventListener('click',function(){contractView=btn.getAttribute('data-cl-view')==='list'?'list':'cards';renderContracts()})});byId('sf-cl-detail-close').addEventListener('click',closeDetailModal);byId('sf-cl-form-host').addEventListener('click',function(e){if(e.target===this)closeFormModal()});byId('sf-cl-detail-host').addEventListener('click',function(e){if(e.target===this)closeDetailModal()});document.addEventListener('keydown',function(e){if(e.key==='Escape'){if(byId('sf-cl-form-host').classList.contains('sf-cl-modal-open'))closeFormModal();else if(byId('sf-cl-detail-host').classList.contains('sf-cl-modal-open'))closeDetailModal()}})
 }catch(e){console.error('Company Lease init error:',e);state(e.message||'Unable to initialize Company Leases.',true)}
}
init();
})();