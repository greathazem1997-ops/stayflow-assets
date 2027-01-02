(function () {
  'use strict';
  var root = document.getElementById('sf-platform-app');
  if (!root) return;
  var timer = null;
  var rows = [];
  function el(id) { return document.getElementById(id); }
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];
    });
  }
  function db() {
    if (window.StayFlowSupabase) return Promise.resolve(window.StayFlowSupabase);
    if (window.StayFlowClientPromise) return window.StayFlowClientPromise;
    return Promise.reject(new Error('Platform database client is not initialized. Reload and sign in again.'));
  }
  function statusLabel(value) { return String(value || 'unknown').replace(/_/g,' ').replace(/\b\w/g,function(c){return c.toUpperCase();}); }
  function render() {
    var body = el('sfpm-maintenance-rows');
    if (!body) return;
    var maintenance = rows.filter(function(r){return r.request_kind==='maintenance';});
    var purchases = rows.filter(function(r){return r.request_kind==='purchase';});
    var open = rows.filter(function(r){return !['completed','closed','cancelled','received','rejected'].includes(r.status);});
    [['sfpm-maintenance-total',rows.length],['sfpm-maintenance-open',open.length],['sfpm-maintenance-workorders',maintenance.length],['sfpm-maintenance-purchases',purchases.length]].forEach(function(pair){var n=el(pair[0]);if(n)n.textContent=pair[1];});
    var count=el('sfpm-maintenance-count');if(count)count.textContent=rows.length+' records shown';
    body.innerHTML = rows.length ? rows.map(function(r){
      var type=r.request_kind==='purchase'?'Purchase':'Maintenance';
      var amount=r.requested_amount==null?'—':esc(Number(r.requested_amount).toLocaleString(undefined,{maximumFractionDigits:2})+' '+(r.currency||''));
      var approved=r.approved_amount==null?'': '<small class="sfpm-staff-subline">Actual/approved: '+esc(Number(r.approved_amount).toLocaleString(undefined,{maximumFractionDigits:2})+' '+(r.currency||''))+'</small>';
      return '<tr><td><span class="sfpm-staff-status">'+type+'</span></td>'+
        '<td><strong>'+esc(r.title)+'</strong><small class="sfpm-staff-subline">'+esc(r.category||'—')+'</small></td>'+
        '<td>'+esc(r.company_name||'—')+'<small class="sfpm-staff-subline">'+esc(r.property_name||'—')+'</small></td>'+
        '<td><span class="sfpm-staff-status '+(['completed','closed','received'].includes(r.status)?'is-active':'')+'">'+esc(statusLabel(r.status))+'</span></td>'+
        '<td>'+esc(r.priority?statusLabel(r.priority):'—')+'</td>'+
        '<td>'+amount+approved+'</td>'+
        '<td>'+esc(r.updated_at?new Date(r.updated_at).toLocaleString():'—')+'</td>'+
        '<td>'+Number(r.activity_count||0)+'</td></tr>';
    }).join('') : '<tr><td colspan="8">No maintenance or purchase requests match the selected filters.</td></tr>';
  }
  async function load() {
    var body=el('sfpm-maintenance-rows');
    if(body)body.innerHTML='<tr><td colspan="8">Loading operational requests…</td></tr>';
    var count=el('sfpm-maintenance-count');if(count)count.textContent='Loading…';
    try {
      var client=await db();
      var result=await client.rpc('hv_platform_maintenance_admin_list',{
        p_kind:(el('sfpm-maintenance-kind')||{}).value||'all',
        p_status:(el('sfpm-maintenance-status')||{}).value||null,
        p_search:String((el('sfpm-maintenance-search')||{}).value||'').trim()||null,
        p_limit:500,p_offset:0
      });
      if(result.error)throw result.error;
      rows=Array.isArray(result.data)?result.data:[];
      render();
    } catch(error) {
      rows=[];
      if(body)body.innerHTML='<tr><td colspan="8">'+esc(error.message||'Could not load maintenance requests.')+'</td></tr>';
      if(count)count.textContent='Access unavailable';
      [['sfpm-maintenance-total','—'],['sfpm-maintenance-open','—'],['sfpm-maintenance-workorders','—'],['sfpm-maintenance-purchases','—']].forEach(function(pair){var n=el(pair[0]);if(n)n.textContent=pair[1];});
      console.error('Platform maintenance load error:',error);
    }
  }
  var refresh=el('sfpm-maintenance-refresh');if(refresh)refresh.addEventListener('click',load);
  ['sfpm-maintenance-kind','sfpm-maintenance-status'].forEach(function(id){var node=el(id);if(node)node.addEventListener('change',load);});
  var search=el('sfpm-maintenance-search');
  if(search)search.addEventListener('input',function(){if(timer)clearTimeout(timer);timer=setTimeout(load,250);});
  window.HostavationPlatformMaintenance={load:load};
})();