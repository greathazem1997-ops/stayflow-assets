/* STAYFLOW Financial Management — secured KPI summary + read-only Overview. */
(function(){
'use strict';
var root=document.getElementById('sf-financial');if(!root||root.dataset.initialized==='1')return;root.dataset.initialized='1';
var db=null,companyId=null,seq=0,overviewSeq=0,notice=document.getElementById('sf-fin-notice');
var preset=document.getElementById('sf-fin-date-preset'),from=document.getElementById('sf-fin-date-from'),to=document.getElementById('sf-fin-date-to'),basis=document.getElementById('sf-fin-basis'),refresh=document.getElementById('sf-fin-refresh-btn');
function tr(key,fallback){return window.StayFlowI18n?window.StayFlowI18n.t(key,fallback):fallback}
function date(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
function shift(d,n){return new Date(d.getFullYear(),d.getMonth(),d.getDate()+n)}
function range(){var n=new Date(),s=null,e=null;switch(preset.value){case'last7':s=date(shift(n,-6));e=date(n);break;case'last30':s=date(shift(n,-29));e=date(n);break;case'thisMonth':s=date(new Date(n.getFullYear(),n.getMonth(),1));e=date(n);break;case'lastMonth':s=date(new Date(n.getFullYear(),n.getMonth()-1,1));e=date(new Date(n.getFullYear(),n.getMonth(),0));break;case'thisYear':s=date(new Date(n.getFullYear(),0,1));e=date(n);break;case'allTime':break;case'custom':s=from.value||null;e=to.value||null;if(s&&e&&s>e)return{error:tr('financial.invalidDateRange','Start date cannot be after end date.')};break;}return{start:s,end:e}}
function noticeText(s,type){notice.textContent=s||'';notice.className='sf-fin-notice '+(type||'info');notice.hidden=!s}
function fmt(v){return (Number(v)||0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})}
function totals(rows,f){var m={};(rows||[]).forEach(function(x){var c=String(x.currency||'').toUpperCase();if(c)m[c]=(m[c]||0)+(Number(x[f])||0)});return m}
function metric(id,sub,rows,f,note){var el=document.getElementById(id),s=document.getElementById(sub),m=totals(rows,f),ks=Object.keys(m).sort(function(a,b){return a==='EGP'?-1:b==='EGP'?1:a.localeCompare(b)});if(el)el.textContent=ks.length?ks.map(function(k){return k+' '+fmt(m[k])}).join(' | '):'—';if(s)s.textContent=note}
function renderKpis(rows){var b=basis.value;metric('sf-fin-kpi-revenue','sf-fin-kpi-revenue-sub',rows,'total_revenue',b==='cash'?tr('financial.cashBasisRevenue','Cash-basis revenue'):tr('financial.accrualRevenue','Accrual revenue'));metric('sf-fin-kpi-expenses','sf-fin-kpi-expenses-sub',rows,'total_expenses',b==='cash'?tr('financial.cashBasisExpenses','Cash-basis expenses'):tr('financial.accrualExpenses','Accrual expenses'));metric('sf-fin-kpi-profit','sf-fin-kpi-profit-sub',rows,'net_profit',tr('financial.revenueMinusExpenses','Revenue minus expenses')+' · '+(b==='cash'?tr('financial.cashBasis','Cash Basis'):tr('financial.accrualBasis','Accrual Basis')));metric('sf-fin-kpi-inflow','sf-fin-kpi-inflow-sub',rows,'cash_inflow',tr('financial.actualReceipts','Actual receipts, net of refunds'));metric('sf-fin-kpi-outflow','sf-fin-kpi-outflow-sub',rows,'cash_outflow',tr('financial.actualExpensePayments','Actual expense and purchase payments'));metric('sf-fin-kpi-cashnet','sf-fin-kpi-cashnet-sub',rows,'net_cash_flow',tr('financial.cashInflowMinusOutflow','Cash inflow minus cash outflow'))}
function applyRange(q,col,r){if(r.start)q=q.gte(col,r.start);if(r.end)q=q.lte(col,r.end);return q}
function cairoDate(value){var parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(value)),p={};parts.forEach(function(x){p[x.type]=x.value});return p.year+'-'+p.month+'-'+p.day}
async function rows(table,cols,col,r,limit){
 if(table==='reservation_payment_transactions'&&companyId==='d9e3db41-42e9-4c5f-bc73-5ed24ea4ad74'){
  var z=await db.from(table).select(cols).eq('company_id',companyId).limit(limit||5000);
  if(z.error)throw z.error;
  var data=z.data||[],ids=Array.from(new Set(data.filter(function(x){return !x.transaction_date&&String(x.transaction_type||'').toLowerCase()==='legacy import'&&x.reservation_id}).map(function(x){return x.reservation_id}))),dates={};
  if(ids.length){
   var rz=await db.from('reservations').select('id,created_at').eq('company_id',companyId).in('id',ids);
   if(rz.error)throw rz.error;
   (rz.data||[]).forEach(function(x){if(x.created_at)dates[x.id]=cairoDate(x.created_at)});
  }
  return data.map(function(x){
   if(!x.transaction_date&&String(x.transaction_type||'').toLowerCase()==='legacy import'&&dates[x.reservation_id])x.transaction_date=dates[x.reservation_id];
   return x;
  }).filter(function(x){return x.transaction_date&&(!r.start||x.transaction_date>=r.start)&&(!r.end||x.transaction_date<=r.end)});
 }
 var q=applyRange(db.from(table).select(cols).eq('company_id',companyId),col,r);var z=await q.order(col,{ascending:false}).limit(limit||5000);if(z.error)throw z.error;return z.data||[];
}
function put(m,k,v){m[k]=(m[k]||0)+(Number(v)||0)}
function month(s){return String(s||'').slice(0,7)}
function signed(t,a,kind){t=String(t||'').toLowerCase();a=Number(a)||0;if(kind==='reservation')return t==='payment'||t==='legacy import'?a:t==='refund'?-a:0;return t==='payment'?a:t==='refund'||t==='reversal'?-a:0}
function node(tag,cls,txt){var x=document.createElement(tag);if(cls)x.className=cls;if(txt!==undefined)x.textContent=String(txt);return x}
function state(id,msg,hide){var x=document.getElementById(id);if(x){x.textContent=msg||'';x.hidden=!!hide}}
function breakdown(id,stateId,data,empty){var host=document.getElementById(id);host.textContent='';var items=Object.keys(data).map(function(k){return{label:k,value:data[k]}}).filter(function(x){return x.value>0}).sort(function(a,b){return b.value-a.value});if(!items.length){state(stateId,empty,false);return}state(stateId,'',true);var max=items[0].value;items.forEach(function(x){var row=node('div','sf-fin-breakdown-row'),top=node('div','sf-fin-breakdown-top'),track=node('div','sf-fin-breakdown-track'),bar=node('div','sf-fin-breakdown-bar');top.appendChild(node('strong','',x.label));top.appendChild(node('span','',fmt(x.value)));bar.style.width=Math.max(1,x.value/max*100)+'%';track.appendChild(bar);row.appendChild(top);row.appendChild(track);host.appendChild(row)})}
function trend(rev,exp){var host=document.getElementById('sf-fin-trend-chart'),legend=document.getElementById('sf-fin-trend-legend');host.textContent='';legend.textContent='';var keys=Array.from(new Set(Object.keys(rev).concat(Object.keys(exp)).map(function(k){return k.split('|')[0]}))).sort().slice(-6),curr=Array.from(new Set(Object.keys(rev).concat(Object.keys(exp)).map(function(k){return k.split('|')[1]}))).sort();if(!keys.length){state('sf-fin-trend-state',tr('financial.noActivity','No financial activity in this period.'),false);return}state('sf-fin-trend-state','',true);var cur=curr[0],max=1;keys.forEach(function(k){max=Math.max(max,rev[k+'|'+cur]||0,exp[k+'|'+cur]||0)});keys.forEach(function(k){var g=node('div','sf-fin-month'),bars=node('div','sf-fin-bars');[['revenue',rev[k+'|'+cur]||0],['expense',exp[k+'|'+cur]||0]].forEach(function(p){var b=node('div','sf-fin-bar '+p[0]);b.style.height=Math.max(2,p[1]/max*100)+'%';b.title=p[0]+': '+cur+' '+fmt(p[1]);bars.appendChild(b)});g.appendChild(bars);g.appendChild(node('span','sf-fin-month-label',new Date(Number(k.slice(0,4)),Number(k.slice(5,7))-1,1).toLocaleDateString(tr('common.locale','en-US'),{month:'short',year:'2-digit'})));host.appendChild(g)});legend.appendChild(node('span','sf-fin-legend-item revenue',tr('financial.revenue','Revenue')));legend.appendChild(node('span','sf-fin-legend-item expense',tr('financial.expenses','Expenses')));legend.appendChild(node('span','sf-fin-legend-note',tr('financial.showing','Showing')+' '+cur+(curr.length>1?' · '+tr('financial.currenciesShownSeparately','currencies shown separately in breakdowns'):'')))}
var activityItems=[],activityPage=1,activityPageSize=20;
function renderActivityPage(){
 var body=document.getElementById('sf-fin-activity-body'),wrap=body&&body.closest('.sf-fin-table-wrap');if(!body||!wrap)return;
 body.textContent='';
 var total=activityItems.length,pages=Math.max(1,Math.ceil(total/activityPageSize));
 activityPage=Math.min(Math.max(1,activityPage),pages);
 var start=(activityPage-1)*activityPageSize,end=Math.min(start+activityPageSize,total);
 activityItems.slice(start,end).forEach(function(x){var row=node('tr');[x.date,x.description,x.type,(x.currency||'')+' '+fmt(x.amount)].forEach(function(v){row.appendChild(node('td','',v||'—'))});body.appendChild(row)});
 var pager=document.getElementById('sf-fin-activity-pagination');
 if(!pager){pager=node('div','sf-fin-activity-pagination');pager.id='sf-fin-activity-pagination';wrap.parentNode.insertBefore(pager,wrap.nextSibling)}
 pager.textContent='';
 var info=node('span','sf-fin-activity-count',total?'Showing '+(start+1)+'–'+end+' of '+total:'No transactions');
 pager.appendChild(info);
 var controls=node('div','sf-fin-activity-controls');
 function addButton(label,page,disabled,active){var b=node('button','sf-fin-page-btn'+(active?' active':''),label);b.type='button';b.disabled=!!disabled;b.addEventListener('click',function(){activityPage=page;renderActivityPage()});controls.appendChild(b)}
 addButton('Previous',activityPage-1,activityPage===1,false);
 var first=Math.max(1,activityPage-2),last=Math.min(pages,first+4);first=Math.max(1,last-4);
 for(var p=first;p<=last;p++)addButton(String(p),p,false,p===activityPage);
 addButton('Next',activityPage+1,activityPage===pages,false);
 pager.appendChild(controls);
}
function activity(items){
 activityItems=(items||[]).slice().sort(function(a,b){return String(b.date||'').localeCompare(String(a.date||''))});
 activityPage=1;
 if(!activityItems.length){state('sf-fin-activity-state',tr('financial.noRecordedActivity','No recorded financial activity in this period.'),false);renderActivityPage();return}
 state('sf-fin-activity-state','',true);renderActivityPage();
}
async function loadOverview(){
var n=++overviewSeq,r=range();if(r.error)return;['sf-fin-trend-state','sf-fin-revenue-state','sf-fin-expense-state','sf-fin-activity-state'].forEach(function(id){state(id,tr('common.loading',tr('common.loading','Loading…')),false)});
try{
var b=basis.value,res,rev={},exp={},src={},cats={},acts=[],expenseMap={},catLabels={};
if(b==='cash'){
res=await Promise.all([rows('reservation_payment_transactions','reservation_id,transaction_date,transaction_type,amount,currency,notes','transaction_date',r),rows('rent_payment_transactions','rent_payment_id,payment_date,amount,receipt_number,notes','payment_date',r),rows('expense_ledger_entries','entry_date,entry_type,amount,currency,notes,expense_id','entry_date',r),rows('expenses','id,title,category_id,custom_category_name','expense_date',{start:null,end:null}),rows('rent_payments','id,currency','due_date',{start:null,end:null}),rows('expense_categories','id,name,label_en','created_at',{start:null,end:null},1000),rows('company_lease_payment_transactions','id,installment_id,amount,payment_date,payment_method,reference_number,notes,company_lease_installments!inner(currency)','payment_date',r)]);
res[3].forEach(function(x){expenseMap[x.id]=x});var rentCurrency={},catNames={};res[4].forEach(function(x){rentCurrency[x.id]=x.currency});res[5].forEach(function(x){catNames[x.id]=x.label_en||x.name});
res[0].forEach(function(x){var v=signed(x.transaction_type,x.amount,'reservation'),c=x.currency||'EGP';put(rev,month(x.transaction_date)+'|'+c,v);put(src,tr('financial.reservations','Reservations')+' ('+c+')',v);acts.push({date:x.transaction_date,description:String(x.transaction_type||'').toLowerCase()==='legacy import'?'Imported receipt · collection date follows booking date':(x.notes||tr('financial.reservationTransaction','Reservation transaction')),type:String(x.transaction_type||'').toLowerCase()==='legacy import'?'Legacy Receipt':tr('financial.'+(String(x.transaction_type||'receipt').toLowerCase()==='payment'?'payment':'receipt'),String(x.transaction_type||'Receipt')),amount:v,currency:c})});
res[1].forEach(function(x){var c=rentCurrency[x.rent_payment_id]||'EGP',v=Number(x.amount)||0;put(rev,month(x.payment_date)+'|'+c,v);put(src,tr('financial.longTermRentals','Long-Term Rentals')+' ('+c+')',v);acts.push({date:x.payment_date,description:x.notes||x.receipt_number||tr('financial.rentalPayment','Rental payment'),type:tr('financial.rentalReceipt','Rental receipt'),amount:v,currency:c})});
res[2].forEach(function(x){var v=signed(x.entry_type,x.amount,'expense'),p=expenseMap[x.expense_id],label=p?(catNames[p.category_id]||tr('financial.uncategorized','Uncategorized')):tr('financial.uncategorized','Uncategorized');put(exp,month(x.entry_date)+'|'+x.currency,v);put(cats,label+' ('+x.currency+')',v);acts.push({date:x.entry_date,description:x.notes||(p&&p.title)||tr('financial.expensePayment','Expense payment'),type:tr('financial.expense','Expense')+' '+(x.entry_type==='payment'?tr('financial.payment','Payment'):tr('financial.expenseEntry','Expense entry')),amount:-v,currency:x.currency})});
 res[6].forEach(function(x){var c=x.company_lease_installments&&x.company_lease_installments.currency||'EGP';put(exp,month(x.payment_date)+'|'+c,Number(x.amount)||0);put(cats,'Company Lease ('+c+')',Number(x.amount)||0);acts.push({date:x.payment_date,description:x.notes||x.reference_number||'Company Lease Payment',type:'Company Lease Payment',amount:-Number(x.amount||0),currency:c})});
}else{
res=await Promise.all([rows('reservations','check_in,total_amount,currency,reservation_status','check_in',r),rows('rent_payments','due_date,amount_due,currency,payment_status','due_date',r),rows('expenses','expense_date,amount,currency,status,deleted_at,category_id,custom_category_name','expense_date',r),rows('expense_categories','id,name,label_en','created_at',{start:null,end:null},1000),rows('company_lease_installments','due_date,amount_due,currency,status,company_id','due_date',r)]);
res[3].forEach(function(x){catLabels[x.id]=x.label_en||x.name});
res[0].forEach(function(x){if(['cancelled','no show'].includes(String(x.reservation_status||'').toLowerCase()))return;var v=Number(x.total_amount)||0;put(rev,month(x.check_in)+'|'+x.currency,v);put(src,'Reservations ('+x.currency+')',v)});
res[1].forEach(function(x){if(String(x.payment_status||'').toLowerCase()==='cancelled')return;var v=Number(x.amount_due)||0;put(rev,month(x.due_date)+'|'+x.currency,v);put(src,'Long-Term Rentals ('+x.currency+')',v)});
res[2].forEach(function(x){if(x.deleted_at||['draft','cancelled','voided'].includes(String(x.status||'').toLowerCase()))return;var v=Number(x.amount)||0;put(exp,month(x.expense_date)+'|'+x.currency,v);put(cats,(catLabels[x.category_id]||tr('financial.uncategorized','Uncategorized'))+' ('+x.currency+')',v)});
 res[4].forEach(function(x){if(String(x.status||'').toLowerCase()==='cancelled')return;var v=Number(x.amount_due)||0;put(exp,month(x.due_date)+'|'+x.currency,v);put(cats,'Company Lease ('+x.currency+')',v)});
var cash=await Promise.all([rows('reservation_payment_transactions','reservation_id,transaction_date,transaction_type,amount,currency,notes','transaction_date',r),rows('rent_payment_transactions','rent_payment_id,payment_date,amount,receipt_number,notes','payment_date',r),rows('expense_ledger_entries','entry_date,entry_type,amount,currency,notes','entry_date',r),rows('rent_payments','id,currency','due_date',{start:null,end:null}),rows('company_lease_payment_transactions','amount,payment_date,notes,reference_number,company_lease_installments!inner(currency)','payment_date',r), (async function(){var q=db.from('maintenance_purchase_payments').select('amount,paid_at,payment_method,reference_number,notes,maintenance_purchase_payment_requests!inner(purchase_request_id,maintenance_purchase_requests!inner(company_id,currency))').eq('maintenance_purchase_payment_requests.maintenance_purchase_requests.company_id',companyId);if(r.start)q=q.gte('paid_at',r.start);if(r.end)q=q.lt('paid_at',date(shift(new Date(r.end+'T00:00:00'),1)));var z=await q.order('paid_at',{ascending:false}).limit(5000);if(z.error)throw z.error;return z.data||[];})()]);
var rc={};cash[3].forEach(function(x){rc[x.id]=x.currency});
cash[0].forEach(function(x){var v=signed(x.transaction_type,x.amount,'reservation');acts.push({date:x.transaction_date,description:String(x.transaction_type||'').toLowerCase()==='legacy import'?'Imported receipt · collection date follows booking date':(x.notes||tr('financial.reservationTransaction','Reservation transaction')),type:String(x.transaction_type||'').toLowerCase()==='legacy import'?'Legacy Receipt':(x.transaction_type||'Receipt'),amount:v,currency:x.currency||'EGP'})});
cash[1].forEach(function(x){acts.push({date:x.payment_date,description:x.notes||x.receipt_number||tr('financial.rentalPayment','Rental payment'),type:tr('financial.rentalReceipt','Rental receipt'),amount:Number(x.amount)||0,currency:rc[x.rent_payment_id]||'EGP'})});
cash[2].forEach(function(x){var v=signed(x.entry_type,x.amount,'expense');acts.push({date:x.entry_date,description:x.notes||tr('financial.expensePayment','Expense payment'),type:tr('financial.expense','Expense')+' '+(x.entry_type==='payment'?tr('financial.payment','Payment'):tr('financial.expenseEntry','Expense entry')),amount:-v,currency:x.currency})});
cash[4].forEach(function(x){var p=x.maintenance_purchase_payment_requests&&x.maintenance_purchase_payment_requests.maintenance_purchase_requests||{},c=p.currency||'EGP';acts.push({date:x.paid_at,description:x.notes||x.reference_number||x.payment_method||'Maintenance purchase payment',type:'Maintenance Purchase Payment',amount:-Number(x.amount||0),currency:c})});\n cash[5].forEach(function(x){acts.push({date:x.payment_date,description:x.notes||x.reference_number||'Company Lease Payment',type:'Company Lease Payment',amount:-Number(x.amount||0),currency:x.company_lease_installments&&x.company_lease_installments.currency||'EGP'})});
}
if(n!==overviewSeq)return;trend(rev,exp);breakdown('sf-fin-revenue-breakdown','sf-fin-revenue-state',src,tr('financial.noRevenue','No revenue recorded in this period.'));breakdown('sf-fin-expense-breakdown','sf-fin-expense-state',cats,tr('financial.noExpenses','No expenses recorded in this period.'));
activity(acts)
document.getElementById('sf-fin-chart-basis').textContent=b==='cash'?tr('financial.cashBasis','Cash Basis'):tr('financial.accrualBasis','Accrual Basis');
}catch(e){if(n!==overviewSeq)return;console.error('Financial Overview Error:',e);['sf-fin-trend-state','sf-fin-revenue-state','sf-fin-expense-state','sf-fin-activity-state'].forEach(function(id){state(id,tr('financial.overviewLoadError','Unable to load this overview section. Check permissions and reload.'),false)})}
}
async function loadKpis(){if(!db||!companyId)return;var n=++seq,r=range();if(r.error){noticeText(r.error,'error');return}noticeText('');if(refresh)refresh.disabled=true;try{var z=await db.rpc('sf_financial_kpi_summary',{p_company_id:companyId,p_from:r.start,p_to:r.end,p_basis:basis.value});if(n!==seq)return;if(z.error)throw z.error;renderKpis(z.data||[]);await loadOverview()}catch(e){if(n!==seq)return;console.error('Financial KPI RPC Error:',e);noticeText(e.message||tr('financial.kpiLoadError','Unable to load financial KPIs.'),'error')}finally{if(n===seq&&refresh)refresh.disabled=false}}
var ppSeq=0;
function ppFmt(v){return (Number(v)||0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})}
function ppCell(row,value){row.appendChild(node('td','',value===null||value===undefined||value===''?'—':value))}
async function loadPropertyPerformance(){
 if(!db||!companyId)return;
 var n=++ppSeq,fromEl=document.getElementById('sf-pp-from'),toEl=document.getElementById('sf-pp-to'),basisEl=document.getElementById('sf-pp-basis'),propertyEl=document.getElementById('sf-pp-property'),body=document.getElementById('sf-pp-rows'),status=document.getElementById('sf-pp-state'),refreshEl=document.getElementById('sf-pp-refresh');
 var start=fromEl.value||null,end=toEl.value||null;
 if(start&&end&&start>end){status.textContent='Start date cannot be after end date.';body.textContent='';return}
 status.textContent='Loading property performance…';body.textContent='';if(refreshEl)refreshEl.disabled=true;
 try{
  var result=await db.rpc('sf_fin_property_performance_v2',{p_company_id:companyId,p_from:start,p_to:end,p_basis:basisEl.value,p_property_id:propertyEl.value||null});
  if(n!==ppSeq)return;if(result.error)throw result.error;
  var data=Array.isArray(result.data)?result.data:[],prior=propertyEl.value,names={};
  data.forEach(function(x){if(x.property_id)names[x.property_id]=x.property_name||x.property_id});
  propertyEl.textContent='';var all=node('option','','All Properties');all.value='';propertyEl.appendChild(all);
  Object.keys(names).sort(function(a,b){return String(names[a]).localeCompare(String(names[b]))}).forEach(function(id){var op=node('option','',names[id]);op.value=id;propertyEl.appendChild(op)});
  if(Object.prototype.hasOwnProperty.call(names,prior))propertyEl.value=prior;
  if(!data.length){status.textContent='No property performance records found for the selected filters.';return}
  data.forEach(function(x){var trEl=node('tr');ppCell(trEl,x.property_name);ppCell(trEl,x.property_type);ppCell(trEl,x.currency);['total_revenue','total_operating_costs','net_operating_profit','cash_inflow','cash_outflow','net_cash_flow','outstanding_receivables','outstanding_payables'].forEach(function(k){ppCell(trEl,ppFmt(x[k]))});ppCell(trEl,x.reservations_count);body.appendChild(trEl)});
  status.textContent=data.length+' property/currency rows. Amounts are kept separate by currency.';
 }catch(e){if(n!==ppSeq)return;console.error('Property Performance Error:',e);status.textContent=e.message||'Unable to load Property Performance.'}
 finally{if(n===ppSeq&&refreshEl)refreshEl.disabled=false}
}
function initTabs(){root.querySelectorAll('.sf-fin-tab').forEach(function(tab){tab.addEventListener('click',function(){var target=tab.getAttribute('data-tab');root.querySelectorAll('.sf-fin-tab').forEach(function(t){var a=t===tab;t.classList.toggle('active',a);t.setAttribute('aria-selected',a?'true':'false')});root.querySelectorAll('.sf-fin-panel').forEach(function(p){var a=p.id==='sf-fin-panel-'+target;p.classList.toggle('active',a);p.hidden=!a})})})}
async function init(){try{var started=Date.now();while(!(window.StayFlowSupabase&&window.StayFlowReady)){if(Date.now()-started>15000)throw Error('StayFlow initialization timed out.');await new Promise(function(ok){setTimeout(ok,100)})}db=await Promise.resolve(window.StayFlowReady)||window.StayFlowSupabase;var u=await db.auth.getUser();if(u.error)throw u.error;if(!u.data||!u.data.user)throw Error(tr('auth.notAuthenticated','Not authenticated.'));var p=await db.from('profiles').select('company_id,role,is_active,is_super_admin,is_platform_admin').eq('id',u.data.user.id).maybeSingle();if(p.error)throw p.error;var x=p.data;if(!x||!x.company_id||x.is_active!==true||x.is_platform_admin===true||(x.role!=='owner'&&x.role!=='admin'&&x.is_super_admin!==true))throw Error(tr('auth.insufficientFinancialPermissions','Insufficient permissions to access Financial Management.'));companyId=x.company_id;initTabs();var ppRange=range(),ppFrom=document.getElementById('sf-pp-from'),ppTo=document.getElementById('sf-pp-to'),ppBasis=document.getElementById('sf-pp-basis'),ppProperty=document.getElementById('sf-pp-property'),ppRefresh=document.getElementById('sf-pp-refresh');if(ppFrom&&ppRange.start)ppFrom.value=ppRange.start;if(ppTo&&ppRange.end)ppTo.value=ppRange.end;if(ppBasis)ppBasis.value=basis.value;if(ppRefresh)ppRefresh.addEventListener('click',loadPropertyPerformance);[ppFrom,ppTo,ppBasis,ppProperty].forEach(function(el){if(el)el.addEventListener('change',loadPropertyPerformance)});root.querySelectorAll('.sf-fin-tab').forEach(function(tab){tab.addEventListener('click',function(){if(tab.getAttribute('data-tab')==='performance')loadPropertyPerformance()})});window.addEventListener('stayflow:languagechange',function(){if(db&&companyId){loadKpis();loadOverview()}});preset.addEventListener('change',function(){var c=preset.value==='custom';document.getElementById('sf-fin-custom-dates').hidden=!c;document.getElementById('sf-fin-custom-dates-to').hidden=!c;if(c&&!from.value&&!to.value){from.value=date(shift(new Date(),-29));to.value=date(new Date())}loadKpis()});[from,to].forEach(function(x){x.addEventListener('change',loadKpis)});basis.addEventListener('change',loadKpis);refresh.addEventListener('click',loadKpis);document.getElementById('sf-fin-custom-dates').hidden=true;document.getElementById('sf-fin-custom-dates-to').hidden=true;await loadKpis()}catch(e){console.error('Financial Init Error:',e);noticeText(e.message||tr('financial.initError','Unable to initialize Financial Management.'),'error')}}
init();
})();