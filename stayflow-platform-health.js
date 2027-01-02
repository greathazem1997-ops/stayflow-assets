(function () {
  'use strict';
  var root=document.getElementById('sf-platform-app');
  if(!root)return;
  var auditRows=[],timer=null;
  function el(id){return document.getElementById(id);}
  function esc(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
  function dt(v){if(!v)return '—';var d=new Date(v);return isNaN(d)?'—':d.toLocaleString();}
  function db(){if(!window.StayFlowSupabase)throw new Error('Platform database client is not initialized. Reload and sign in again.');return window.StayFlowSupabase;}
  function n(v){return Number(v||0).toLocaleString();}
  function status(text,kind){return '<span class="sfpm-health-status '+esc(kind||'neutral')+'">'+esc(text)+'</span>';}
  function setCard(id,value){var node=el(id);if(node)node.textContent=value;}
  async function load(){
    var grid=el('sfpm-health-grid');if(!grid)return;
    grid.innerHTML='<div class="sfpm-health-loading">Refreshing Production health snapshot…</div>';
    try{
      var r=await db().rpc('hv_platform_system_health_snapshot');
      if(r.error)throw r.error;
      var d=r.data||{},sync=d.calendar_sync_24h||{},xpay=d.xpay_webhooks_24h||{},support=d.support_queue||{},maintenance=d.maintenance_queue||{},purchase=d.purchase_queue||{},notes=d.notifications_24h||{},subs=d.subscriptions||{};
      var syncState=Number(sync.total||0)===0?'No recent activity':Number(sync.failed||0)>0?'Failures detected':Number(sync.partial||0)>0?'Partial results':'Healthy';
      var syncKind=Number(sync.failed||0)>0?'warning':'success';
      var xpayState=Number(xpay.total||0)===0?'No webhook activity':'Events received';
      var supportStale=!!support.latest_update && (Date.now()-new Date(support.latest_update).getTime())>72*60*60*1000;
      var purchaseStale=!!purchase.oldest_pending_at && (Date.now()-new Date(purchase.oldest_pending_at).getTime())>72*60*60*1000;
      var cards=[
        {icon:'calendar-sync',label:'iCal sync · last 24h',value:n(sync.success)+' / '+n(sync.total),state:syncState,kind:syncKind,detail:'Partial: '+n(sync.partial)+' · Failed: '+n(sync.failed)+' · Latest: '+dt(sync.latest_at)},
        {icon:'credit-card',label:'XPay webhooks · last 24h',value:n(xpay.total),state:xpayState,kind:Number(xpay.failed||0)>0?'warning':'neutral',detail:'Failed events: '+n(xpay.failed)+' · Latest: '+dt(xpay.latest_at)},
        {icon:'life-buoy',label:'Open support tickets',value:n(support.open)+' / '+n(support.total),state:Number(support.urgent_open||0)>0?'Urgent attention':supportStale?'No recent update':'Queue status',kind:Number(support.urgent_open||0)>0||supportStale?'warning':'neutral',detail:'Urgent open: '+n(support.urgent_open)+' · Latest update: '+dt(support.latest_update)},
        {icon:'wrench',label:'Open maintenance work orders',value:n(maintenance.open_work_orders),state:Number(maintenance.urgent_work_orders||0)>0?'Urgent attention':'Operational queue',kind:Number(maintenance.urgent_work_orders||0)>0?'warning':'neutral',detail:'Urgent work orders: '+n(maintenance.urgent_work_orders)},
        {icon:'shopping-cart',label:'Purchase requests',value:n(purchase.open),state:purchaseStale?'Approval overdue':n(purchase.pending_approval)+' pending approval',kind:purchaseStale?'warning':Number(purchase.pending_approval||0)>0?'warning':'neutral',detail:'Pending since: '+dt(purchase.oldest_pending_at)+' · Open purchase requests'},
        {icon:'bell',label:'Notifications · last 24h',value:n(notes.Urgent||0)+' urgent',state:n(notes.Warning||0)+' warnings',kind:Number(notes.Urgent||0)>0?'warning':'neutral',detail:n(notes.Info||0)+' informational notifications'},
        {icon:'badge-check',label:'Subscriptions',value:Object.values(subs).reduce(function(a,b){return a+Number(b||0);},0).toLocaleString(),state:Object.keys(subs).length?Object.keys(subs).map(function(k){return k+': '+n(subs[k]);}).join(' · '):'No subscription records',kind:'neutral',detail:'Current subscription statuses'}
      ];
      grid.innerHTML=cards.map(function(x){return '<article class="sfpm-health-card"><div class="sfpm-health-card-head"><span class="sfpm-health-icon"><i data-lucide="'+esc(x.icon)+'"></i></span>'+status(x.state,x.kind)+'</div><span class="sfpm-health-label">'+esc(x.label)+'</span><strong class="sfpm-health-value">'+esc(x.value)+'</strong><p>'+esc(x.detail)+'</p></article>';}).join('');
      setCard('sfpm-health-generated','Updated '+dt(d.generated_at));
      if(window.lucide&&window.lucide.createIcons)window.lucide.createIcons({attrs:{'stroke-width':1.8}});
    }catch(e){
      grid.innerHTML='<div class="sfpm-health-error">'+esc(e.message||'Could not load the Production health snapshot.')+'</div>';
      setCard('sfpm-health-generated','Health data unavailable');
    }
  }
  function categoryLabel(v){return ({staff_role:'Platform staff',company_user:'Company user',branch:'Branch',billing:'Billing',company:'Company',marketplace_admin:'Marketplace admin',listing_moderation:'Listing moderation',support_ticket:'Support ticket',booking_access:'Booking access'})[v]||v||'—';}
  function renderAudit(){
    var body=el('sfpm-audit-explorer-rows');if(!body)return;
    var category=(el('sfpm-audit-explorer-category')||{}).value||'all';
    var search=String((el('sfpm-audit-explorer-search')||{}).value||'').trim().toLowerCase();
    var filtered=auditRows.filter(function(x){return (category==='all'||x.category===category)&&(!search||[x.actor_name,x.company_name,x.action,x.target,x.reason,x.category].join(' ').toLowerCase().includes(search));});
    setCard('sfpm-audit-explorer-count',filtered.length+' records shown · latest 200 loaded');
    body.innerHTML=filtered.length?filtered.map(function(x){return '<tr><td>'+esc(dt(x.created_at))+'</td><td><span class="sfpm-staff-status">'+esc(categoryLabel(x.category))+'</span></td><td>'+esc(x.actor_name||'—')+'</td><td>'+esc(x.company_name||'—')+'</td><td><strong>'+esc(x.action||'—')+'</strong></td><td>'+esc(x.target||'—')+'</td><td>'+esc(x.reason||'—')+'</td></tr>';}).join(''):'<tr><td colspan="7">No audit records match the selected filters.</td></tr>';
  }
  async function loadAudit(){
    var body=el('sfpm-audit-explorer-rows');if(!body)return;
    body.innerHTML='<tr><td colspan="7">Loading platform audit events…</td></tr>';
    setCard('sfpm-audit-explorer-count','Loading…');
    try{
      var r=await db().rpc('hv_platform_audit_explorer_list',{p_category:'all',p_search:null,p_limit:200,p_offset:0});
      if(r.error)throw r.error;
      auditRows=Array.isArray(r.data)?r.data:[];
      renderAudit();
    }catch(e){
      auditRows=[];
      body.innerHTML='<tr><td colspan="7">'+esc(e.message||'Could not load audit history.')+'</td></tr>';
      setCard('sfpm-audit-explorer-count','Owner access required or data unavailable');
    }
  }
  var refresh=el('sfpm-health-refresh');if(refresh)refresh.addEventListener('click',load);
  var auditRefresh=el('sfpm-audit-explorer-refresh');if(auditRefresh)auditRefresh.addEventListener('click',loadAudit);
  var category=el('sfpm-audit-explorer-category');if(category)category.addEventListener('change',renderAudit);
  var search=el('sfpm-audit-explorer-search');if(search)search.addEventListener('input',function(){if(timer)clearTimeout(timer);timer=setTimeout(renderAudit,200);});
  window.HostavationPlatformHealth={load:load,loadAudit:loadAudit};
})();