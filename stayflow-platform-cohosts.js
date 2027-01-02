(function(){
  'use strict';
  if(window.HostavationPlatformCohosts)return;
  var cache=[],loaded=false,busy=false;
  function el(id){return document.getElementById(id);}
  function esc(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
  function date(v){if(!v)return '—';var d=new Date(v);return isNaN(d)?'—':d.toLocaleDateString(undefined,{year:'numeric',month:'short',day:'numeric'});}
  function render(){
    var q=(el('sfpm-cohosts-search').value||'').trim().toLowerCase(),status=el('sfpm-cohosts-status').value;
    var rows=cache.filter(function(x){return (status==='all'||x.cohost_status===status)&&(!q||[x.listing_title,x.host_name,x.host_email,x.cohost_name,x.cohost_email].join(' ').toLowerCase().includes(q));});
    el('sfpm-cohosts-total').textContent=cache.length;
    el('sfpm-cohosts-active').textContent=cache.filter(function(x){return x.cohost_status==='active';}).length;
    el('sfpm-cohosts-invited').textContent=cache.filter(function(x){return x.cohost_status==='invited';}).length;
    el('sfpm-cohosts-revoked').textContent=cache.filter(function(x){return x.cohost_status==='revoked';}).length;
    el('sfpm-cohosts-count').textContent=rows.length+' shown';
    el('sfpm-cohosts-rows').innerHTML=rows.length?rows.map(function(x){
      var perms=(x.permissions||[]).map(function(p){return '<span class="sfpm-cohost-permission">'+esc(p.replace(/_/g,' '))+'</span>';}).join('')||'<span class="sfpm-muted">No permissions</span>';
      return '<tr><td><strong>'+esc(x.listing_title||'Untitled listing')+'</strong><small>'+esc(x.publication_status||'—')+'</small></td><td><strong>'+esc(x.host_name||'Host')+'</strong><small>'+esc(x.host_email||'—')+'</small></td><td><strong>'+esc(x.cohost_name||'Co-host')+'</strong><small>'+esc(x.cohost_email||'—')+'</small></td><td><span class="sfpm-review-status '+esc(x.cohost_status)+'">'+esc(x.cohost_status)+'</span></td><td class="sfpm-cohost-permissions">'+perms+'</td><td>'+esc(date(x.created_at))+'</td></tr>';
    }).join(''):'<tr><td colspan="6" class="sfpm-company-empty">'+(cache.length?'No co-hosts match these filters.':'No co-host relationships have been created yet.')+'</td></tr>';
  }
  async function load(force){
    if(busy||(!force&&loaded))return;busy=true;
    var body=el('sfpm-cohosts-rows');if(body)body.innerHTML='<tr><td colspan="6" class="sfpm-company-empty">Loading marketplace co-hosts…</td></tr>';
    try{
      var db=window.StayFlowSupabase;if(!db||typeof db.rpc!=='function')throw new Error('Production connection is not available.');
      var r=await db.rpc('hv_platform_cohosts_admin_list',{p_search:null,p_status:'all',p_limit:500});if(r.error)throw r.error;
      cache=Array.isArray(r.data)?r.data:[];loaded=true;render();
    }catch(e){console.error('Platform co-host directory failed:',e);body.innerHTML='<tr><td colspan="6" class="sfpm-company-empty">Could not load co-hosts: '+esc(e.message||'Unknown error')+'</td></tr>';}
    finally{busy=false;}
  }
  function init(){
    var search=el('sfpm-cohosts-search'),status=el('sfpm-cohosts-status'),refresh=el('sfpm-cohosts-refresh');
    if(search)search.addEventListener('input',render);if(status)status.addEventListener('change',render);if(refresh)refresh.addEventListener('click',function(){load(true);});
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
  window.HostavationPlatformCohosts={load:load};
})();