/* STAYFLOW Financial Management — secured KPI summary and read-only Overview analytics. */
(function () {
  'use strict';
  var root=document.getElementById('sf-financial');
  if(!root || root.dataset.initialized==='1') return;
  root.dataset.initialized='1';
  var db=null,companyId=null,requestSeq=0,overviewSeq=0;
  var notice=document.getElementById('sf-fin-notice');
  var datePreset=document.getElementById('sf-fin-date-preset'),dateFrom=document.getElementById('sf-fin-date-from'),dateTo=document.getElementById('sf-fin-date-to');
  var customFrom=document.getElementById('sf-fin-custom-dates'),customTo=document.getElementById('sf-fin-custom-dates-to');
  var basis=document.getElementById('sf-fin-basis'),refresh=document.getElementById('sf-fin-refresh-btn');
  function localDate(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
  function shift(d,n){return new Date(d.getFullYear(),d.getMonth(),d.getDate()+n);}
  function validDate(s){if(!/^\\d{4}-\\d{2}-\\d{2}$/.test(s||''))return false;var p=s.split('-').map(Number),d=new Date(p[0],p[1]-1,p[2]);return d.getFullYear()===p[0]&&d.getMonth()===p[1]-1&&d.getDate()===p[2];}
  function getRange(){
    var now=new Date(),start=null,end=null,p=datePreset?datePreset.value:'last30';
    switch(p){
      case 'last7':start=localDate(shift(now,-6));end=localDate(now);break;
      case 'last30':start=localDate(shift(now,-29));end=localDate(now);break;
      case 'thisMonth':start=localDate(new Date(now.getFullYear(),now.getMonth(),1));end=localDate(now);break;
      case 'lastMonth':start=localDate(new Date(now.getFullYear(),now.getMonth()-1,1));end=localDate(new Date(now.getFullYear(),now.getMonth(),0));break;
      case 'thisYear':start=localDate(new Date(now.getFullYear(),0,1));end=localDate(now);break;
      case 'allTime':break;
      case 'custom':start=dateFrom&&dateFrom.value?dateFrom.value:null;end=dateTo&&dateTo.value?dateTo.value:null;if(start&&!validDate(start))return{error:'Invalid start date.'};if(end&&!validDate(end))return{error:'Invalid end date.'};if(start&&end&&start>end)return{error:'Start date cannot be after end date.'};break;
      default:start=localDate(shift(now,-29));end=localDate(now);
    }
    return{start:start,end:end};
  }
  function setNotice(msg,type){if(!notice)return;notice.textContent=msg||'';notice.className='sf-fin-notice '+(type||'info');notice.hidden=!msg;}
  function showCustomDates(){var custom=!!datePreset&&datePreset.value==='custom';if(customFrom)customFrom.hidden=!custom;if(customTo)customTo.hidden=!custom;}
  function fmt(v){var n=Number(v);if(!Number.isFinite(n))n=0;return n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});}
  function sumByCurrency(rows,field){var out={};(rows||[]).forEach(function(r){var c=String(r.currency||'').toUpperCase();if(!c)return;var n=Number(r[field]);if(Number.isFinite(n))out[c]=(out[c]||0)+n;});return out;}
  function currencyText(amount,currency){return String(currency||'').toUpperCase()+' '+fmt(amount);}
  function renderMetric(id,subId,rows,field,note){
    var value=document.getElementById(id),sub=document.getElementById(subId);if(!value)return;
    var totals=sumByCurrency(rows,field),codes=Object.keys(totals).sort(function(a,b){if(a==='EGP')return-1;if(b==='EGP')return 1;return a.localeCompare(b);});
    value.textContent=codes.length?codes.map(function(c){return currencyText(totals[c],c);}).join(' | '):'—';if(sub)sub.textContent=note;
  }
  function render(rows){
    var b=basis?basis.value:'cash';
    renderMetric('sf-fin-kpi-revenue','sf-fin-kpi-revenue-sub',rows,'total_revenue',b==='cash'?'Cash-basis revenue':'Accrual revenue');
    renderMetric('sf-fin-kpi-expenses','sf-fin-kpi-expenses-sub',rows,'total_expenses',b==='cash'?'Cash-basis expenses':'Accrual expenses');
    renderMetric('sf-fin-kpi-profit','sf-fin-kpi-profit-sub',rows,'net_profit','Revenue minus expenses · '+b+' basis');
    renderMetric('sf-fin-kpi-inflow','sf-fin-kpi-inflow-sub',rows,'cash_inflow','Actual receipts, net of refunds');
    renderMetric('sf-fin-kpi-outflow','sf-fin-kpi-outflow-sub',rows,'cash_outflow','Actual expense payments');
    renderMetric('sf-fin-kpi-cashnet','sf-fin-kpi-cashnet-sub',rows,'net_cash_flow','Cash inflow minus cash outflow');
  }
  function applyRange(q,col,range){if(range.start)q=q.gte(col,range.start);if(range.end)q=q.lte(col,range.end);return q;}
  async function fetchRows(table,columns,dateCol,range,limit){
    var q=db.from(table).select(columns).eq('company_id',companyId);
    q=applyRange(q,dateCol,range);
    var r=await q.order(dateCol,{ascending:false}).limit(limit||5000);
    if(r.error)throw r.error;return r.data||[];
  }
  function monthKey(s){return String(s||'').slice(0,7);}
  function monthLabel(k){var p=k.split('-');return new Date(Number(p[0]),Number(p[1])-1,1).toLocaleDateString('en-US',{month:'short',year:'2-digit'});}
  function add(map,key,currency,value){if(!key||!currency)return;var id=key+'|'+String(currency).toUpperCase();map[id]=(map[id]||0)+Number(value||0);}
  function signForExpense(type,amount){var t=String(type||'').toLowerCase(),n=Number(amount)||0;if(t==='payment')return n;if(t==='refund'||t==='reversal')return -n;return 0;}
  function signForReservation(type,amount){var t=String(type||'').toLowerCase(),n=Number(amount)||0;if(t==='payment'||t==='legacy import')return n;if(t==='refund')return -n;return 0;}
  function el(tag,cls,text){var node=document.createElement(tag);if(cls)node.className=cls;if(text!==undefined)node.textContent=String(text);return node;}
  function setState(id,msg,hide){var n=document.getElementById(id);if(n){n.textContent=msg||'';n.hidden=!!hide;}}
  function renderTrend(revenue,expenses){
    var host=document.getElementById('sf-fin-trend-chart'),legend=document.getElementById('sf-fin-trend-legend'),state=document.getElementById('sf-fin-trend-state');
    if(!host)return;host.textContent='';legend.textContent='';
    var currencies=Array.from(new Set(Object.keys(revenue).concat(Object.keys(expenses)).map(function(k){return k.split('|')[1];}))).sort();
    var keys=Array.from(new Set(Object.keys(revenue).concat(Object.keys(expenses)).map(function(k){return k.split('|')[0];}))).sort();
    if(!keys.length||!currencies.length){state.textContent='No financial activity in this period.';return;}
    state.hidden=true;
    var cur=currencies[0],vals=keys.map(function(k){return{key:k,r:revenue[k+'|'+cur]||0,e:expenses[k+'|'+cur]||0};});
    var max=Math.max(1,...vals.map(function(v){return Math.max(v.r,v.e);}));
    vals.forEach(function(v){var group=el('div','sf-fin-month');var bars=el('div','sf-fin-bars');[['revenue',v.r],['expense',v.e]].forEach(function(pair){var bar=el('div','sf-fin-bar '+pair[0]);bar.style.height=Math.max(2,(Math.max(0,pair[1])/max)*100)+'%';bar.title=pair[0]==='revenue'?'Revenue: '+currencyText(pair[1],cur):'Expenses: '+currencyText(pair[1],cur);bars.appendChild(bar);});group.appendChild(bars);group.appendChild(el('span','sf-fin-month-label',monthLabel(v.key)));host.appendChild(group);});
    legend.appendChild(el('span','sf-fin-legend-item revenue','Revenue'));
    legend.appendChild(el('span','sf-fin-legend-item expense','Expenses'));
    legend.appendChild(el('span','sf-fin-legend-note','Showing '+cur+' · '+(currencies.length>1?'other currencies remain separate in the breakdowns':''));
  }
  function renderBreakdown(id,stateId,items,empty){
    var host=document.getElementById(id),state=document.getElementById(stateId);if(!host)return;host.textContent='';
    var entries=Object.keys(items).map(function(k){return{label:k,value:items[k]};}).filter(function(x){return x.value>0;}).sort(function(a,b){return b.value-a.value;});
    if(!entries.length){if(state){state.hidden=false;state.textContent=empty;}return;}if(state)state.hidden=true;
    var max=entries[0].value;
    entries.forEach(function(item){var row=el('div','sf-fin-breakdown-row');var top=el('div','sf-fin-breakdown-top');top.appendChild(el('strong','',item.label));top.appendChild(el('span','',fmt(item.value)));var track=el('div','sf-fin-breakdown-track');var bar=el('div','sf-fin-breakdown-bar');bar.style.width=Math.max(1,item.value/max*100)+'%';track.appendChild(bar);row.appendChild(top);row.appendChild(track);host.appendChild(row);});
  }
  function renderActivity(items){
    var body=document.getElementById('sf-fin-activity-body'),state=document.getElementById('sf-fin-activity-state');if(!body)return;body.textContent='';
    if(!items.length){state.textContent='No recorded financial activity in this period.';return;}state.hidden=true;
    items.sort(function(a,b){return String(b.date).localeCompare(String(a.date));}).slice(0,12).forEach(function(x){
      var tr=document.createElement('tr');[x.date,x.description,x.type,currencyText(x.amount,x.currency)].forEach(function(v){var td=document.createElement('td');td.textContent=String(v||'—');tr.appendChild(td);});body.appendChild(tr);
    });
  }
  async function loadOverview(){
    if(!db||!companyId)return;var seq=++overviewSeq,range=getRange();if(range.error)return;
    ['sf-fin-trend-state','sf-fin-revenue-state','sf-fin-expense-state','sf-fin-activity-state'].forEach(function(id){setState(id,'Loading…',false);});
    try{
      var b=basis?basis.value:'cash';
      var results;
      if(b==='cash'){
        results=await Promise.all([
          fetchRows('reservation_payment_transactions','transaction_date,transaction_type,amount,currency,notes','transaction_date',range,5000),
          fetchRows('rent_payment_transactions','payment_date,amount,payment_method,receipt_number,notes','payment_date',range,5000),
          fetchRows('expense_ledger_entries','entry_date,entry_type,amount,currency,notes,expense_id','entry_date',range,5000),
          fetchRows('expense_recurring_payment_entries','entry_date,entry_type,amount,currency,notes,occurrence_id','entry_date',range,5000),
          fetchRows('expenses','id,title,category_id,custom_category_name,currency','expense_date',{start:null,end:null},5000),
          fetchRows('expense_recurring_occurrences','id,title,category_id,custom_category_name,currency','due_date',{start:null,end:null},5000)
        ]);
      }else{
        results=await Promise.all([
          fetchRows('reservations','check_in,total_amount,currency,reservation_status','check_in',range,5000),
          fetchRows('rent_payments','due_date,amount_due,currency,payment_status','due_date',range,5000),
          fetchRows('expenses','expense_date,amount,currency,status,deleted_at,category_id,custom_category_name,title','expense_date',range,5000),
          fetchRows('expense_recurring_occurrences','due_date,amount,currency,status,category_id,custom_category_name,title','due_date',range,5000),
          fetchRows('expense_categories','id,name,label_en','created_at',{start:null,end:null},1000)
        ]);
      }
      if(seq!==overviewSeq)return;
      var rev={},exp={},revSource={},expCats={},activities=[],categories=[];
      if(b==='cash'){
        var res=results[0],rent=results[1],led=results[2],rec=results[3],expenseRows=results[4],occ=results[5];
        var catMap={};expenseRows.forEach(function(x){catMap[x.id]=x;});var occMap={};occ.forEach(function(x){occMap[x.id]=x;});
        res.forEach(function(x){var v=signForReservation(x.transaction_type,x.amount);add(rev,monthKey(x.transaction_date),x.currency,v);if(v>0)add(revSource,'Reservations|'+x.currency,'value',v);else if(v<0)add(revSource,'Reservations|'+x.currency,'value',v);activities.push({date:x.transaction_date,description:x.notes||'Reservation transaction',type:x.transaction_type||'Receipt',amount:v,currency:x.currency});});
        rent.forEach(function(x){var v=Number(x.amount)||0;var cur='EGP';add(rev,monthKey(x.payment_date),cur,v);add(revSource,'Long-Term Rentals|'+cur,'value',v);activities.push({date:x.payment_date,description:x.notes||x.receipt_number||'Rental payment',type:'Rental receipt',amount:v,currency:cur});});
        led.concat(rec).forEach(function(x){var v=signForExpense(x.entry_type,x.amount);add(exp,monthKey(x.entry_date),x.currency,v);var parent=x.expense_id?catMap[x.expense_id]:occMap[x.occurrence_id];var label=parent?(parent.custom_category_name||parent.title||'Uncategorized'):'Recurring / uncategorized';add(expCats,label+'|'+x.currency,'value',v);activities.push({date:x.entry_date,description:x.notes||parent&&parent.title||'Expense payment',type:'Expense '+(x.entry_type||'entry'),amount:-v,currency:x.currency});});
        Object.keys(revSource).forEach(function(k){var p=k.split('|');categories.push({label:p[0],currency:p[1],value:revSource[k]});});
        Object.keys(expCats).forEach(function(k){var p=k.split('|');categories.push({label:p[0],currency:p[1],value:expCats[k]});});
      }else{
        var reservations=results[0],rentals=results[1],expenses=results[2],occurrences=results[3],cats=results[4],labels={};
        cats.forEach(function(x){labels[x.id]=x.label_en||x.name;});
        reservations.forEach(function(x){if(['cancelled','no show'].includes(String(x.reservation_status||'').toLowerCase()))return;var v=Number(x.total_amount)||0;add(rev,monthKey(x.check_in),x.currency,v);add(revSource,'Reservations|'+x.currency,'value',v);});
        rentals.forEach(function(x){if(String(x.payment_status||'').toLowerCase()==='cancelled')return;var v=Number(x.amount_due)||0;add(rev,monthKey(x.due_date),x.currency,v);add(revSource,'Long-Term Rentals|'+x.currency,'value',v);});
        expenses.concat(occurrences).forEach(function(x){if(x.status&&['draft','cancelled','voided'].includes(String(x.status).toLowerCase()))return;if(x.deleted_at)return;var v=Number(x.amount)||0;add(exp,monthKey(x.expense_date||x.due_date),x.currency,v);var label=x.custom_category_name||labels[x.category_id]||'Uncategorized';add(expCats,label+'|'+x.currency,'value',v);});
        activities=[];
      }
      if(seq!==overviewSeq)return;
      var revTotals={},expTotals={};Object.keys(revSource).forEach(function(k){var p=k.split('|');revTotals[p[0]+' ('+p[1]+')']=(revTotals[p[0]+' ('+p[1]+')']||0)+revSource[k];});
      Object.keys(expCats).forEach(function(k){var p=k.split('|');expTotals[p[0]+' ('+p[1]+')']=(expTotals[p[0]+' ('+p[1]+')']||0)+expCats[k];});
      renderTrend(rev,exp);renderBreakdown('sf-fin-revenue-breakdown','sf-fin-revenue-state',revTotals,'No revenue recorded in this period.');renderBreakdown('sf-fin-expense-breakdown','sf-fin-expense-state',expTotals,'No expenses recorded in this period.');
      if(b==='cash')renderActivity(activities);else{var body=document.getElementById('sf-fin-activity-body');if(body)body.innerHTML='<tr><td colspan="4" class="sf-fin-empty">Recent Activity shows actual cash transactions regardless of accounting basis. Switch to Cash Basis to view activity.</td></tr>';setState('sf-fin-activity-state','',true);}
      var chip=document.getElementById('sf-fin-chart-basis');if(chip)chip.textContent=b==='cash'?'Cash Basis':'Accrual Basis';
    }catch(e){if(seq!==overviewSeq)return;console.error('Financial Overview Error:',e);['sf-fin-trend-state','sf-fin-revenue-state','sf-fin-expense-state','sf-fin-activity-state'].forEach(function(id){setState(id,'Unable to load this overview section. Check table permissions and reload.',false);});}
  }
  async function loadKpis(){
    if(!db||!companyId)return;var seq=++requestSeq,range=getRange();if(range.error){setNotice(range.error,'error');return;}setNotice('');if(refresh)refresh.disabled=true;
    ['revenue','expenses','profit','inflow','outflow','cashnet'].forEach(function(k){var el=document.getElementById('sf-fin-kpi-'+k);if(el)el.textContent='Loading…';});
    try{var result=await db.rpc('sf_financial_kpi_summary',{p_company_id:companyId,p_from:range.start,p_to:range.end,p_basis:basis?basis.value:'cash'});if(seq!==requestSeq)return;if(result.error)throw result.error;render(result.data||[]);await loadOverview();}
    catch(e){if(seq!==requestSeq)return;console.error('Financial KPI RPC Error:',e);setNotice(e&&e.message?e.message:'Unable to load financial KPIs.','error');['revenue','expenses','profit','inflow','outflow','cashnet'].forEach(function(k){var el=document.getElementById('sf-fin-kpi-'+k);if(el)el.textContent='—';});}
    finally{if(seq===requestSeq&&refresh)refresh.disabled=false;}
  }
  function initTabs(){var tabs=root.querySelectorAll('.sf-fin-tab');tabs.forEach(function(tab){tab.addEventListener('click',function(){var target=tab.getAttribute('data-tab');tabs.forEach(function(t){var active=t===tab;t.classList.toggle('active',active);t.setAttribute('aria-selected',active?'true':'false');});root.querySelectorAll('.sf-fin-panel').forEach(function(panel){var active=panel.id==='sf-fin-panel-'+target;panel.classList.toggle('active',active);panel.hidden=!active;});});});}
  async function init(){
    try{var started=Date.now();while(!(window.StayFlowSupabase&&window.StayFlowReady)){if(Date.now()-started>15000)throw new Error('StayFlow initialization timed out.');await new Promise(function(resolve){setTimeout(resolve,100);});}
      db=await Promise.resolve(window.StayFlowReady)||window.StayFlowSupabase;var ur=await db.auth.getUser();if(ur.error)throw ur.error;var user=ur.data&&ur.data.user;if(!user)throw new Error('Not authenticated.');
      var pr=await db.from('profiles').select('company_id, role, is_active, is_super_admin, is_platform_admin').eq('id',user.id).maybeSingle();if(pr.error)throw pr.error;var profile=pr.data;
      if(!profile||!profile.company_id||profile.is_active!==true)throw new Error('Active company profile not found.');
      if(profile.is_platform_admin===true)throw new Error('Insufficient permissions to access Financial Management.');
      if(profile.role!=='owner'&&profile.role!=='admin'&&profile.is_super_admin!==true)throw new Error('Insufficient permissions to access Financial Management.');
      companyId=profile.company_id;initTabs();
      if(datePreset)datePreset.addEventListener('change',function(){showCustomDates();if(datePreset.value==='custom'&&dateFrom&&dateTo&&!dateFrom.value&&!dateTo.value){var today=new Date();dateFrom.value=localDate(shift(today,-29));dateTo.value=localDate(today);}loadKpis();});
      [dateFrom,dateTo].forEach(function(x){if(x)x.addEventListener('change',loadKpis);});if(basis)basis.addEventListener('change',loadKpis);if(refresh)refresh.addEventListener('click',loadKpis);
      showCustomDates();await loadKpis();
    }catch(e){console.error('Financial Init Error:',e);setNotice(e&&e.message?e.message:'Unable to initialize Financial Management.','error');}
  }
  init();
})();