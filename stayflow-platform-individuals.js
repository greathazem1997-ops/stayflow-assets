(function(){
'use strict';
var root=document.getElementById('sf-platform-app');
if(!root)return;
var cache=[];
function el(id){return document.getElementById(id);}
function esc(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function date(v){if(!v)return '—';var d=new Date(v);return isNaN(d)?'—':d.toLocaleDateString();}
function money(v,c){if(v==null)return '—';try{return new Intl.NumberFormat(undefined,{style:'currency',currency:(c||'EGP').trim()}).format(Number(v));}catch(e){return String(v)+' '+(c||'');}}
function client(){if(!window.StayFlowSupabase)throw new Error('Platform database client is not initialized. Reload and sign in again.');return window.StayFlowSupabase;}
function render(){
 var q=(el('sfpm-individuals-search').value||'').trim().toLowerCase();
 var status=el('sfpm-individuals-status').value;
 var rows=cache.filter(function(x){
  var text=[x.account_name,x.owner_name,x.owner_email,x.owner_phone].join(' ').toLowerCase();
  return (!q||text.includes(q))&&(status==='all'||x.status===status);
 });
 el('sfpm-individuals-count').textContent=rows.length+' accounts';
 el('sfpm-individuals-total').textContent=cache.length;
 el('sfpm-individuals-active').textContent=cache.filter(function(x){return x.status==='active';}).length;
 el('sfpm-individuals-units').textContent=cache.reduce(function(n,x){return n+Number(x.active_property_count||0);},0);
 var body=el('sfpm-individuals-rows');
 body.innerHTML=rows.length?rows.map(function(x){
  var sub=x.subscription_status?esc(x.plan_name||'Subscription')+' · '+esc(x.subscription_status.replace(/_/g,' ')):'No subscription';
  return '<tr><td><strong>'+esc(x.owner_name||x.account_name||'Individual')+'</strong><small>'+esc(x.account_name||'Personal account')+'</small></td><td>'+esc(x.owner_email||'—')+'<small>'+esc(x.owner_phone||'')+'</small></td><td>'+Number(x.property_count||0)+' total <small>'+Number(x.active_property_count||0)+' active</small></td><td>'+sub+'<small>'+ (x.current_period_end?'Until '+date(x.current_period_end):'')+'</small></td><td>'+money(x.total_snapshot,x.currency)+'</td><td><span class="sfpm-company-status '+(x.status==='active'?'active':'inactive')+'">'+esc(x.status||'unknown')+'</span></td><td>'+date(x.created_at)+'</td></tr>';
 }).join(''):'<tr><td colspan="7" class="sfpm-company-empty">No individual accounts found.</td></tr>';
}
async function load(){
 var body=el('sfpm-individuals-rows');
 if(!body)return;
 body.innerHTML='<tr><td colspan="7" class="sfpm-company-empty">Loading individual accounts…</td></tr>';
 try{
  var r=await client().rpc('sf_billing_admin_list_personal_accounts',{p_search:null,p_status:'all',p_limit:500});
  if(r.error)throw r.error;
  cache=Array.isArray(r.data)?r.data:[];
  render();
 }catch(e){
  cache=[];
  body.innerHTML='<tr><td colspan="7" class="sfpm-company-empty">Could not load individual accounts: '+esc(e.message||'Unknown error')+'</td></tr>';
  el('sfpm-individuals-count').textContent='Access unavailable';
  el('sfpm-individuals-total').textContent='—';
  el('sfpm-individuals-active').textContent='—';
  el('sfpm-individuals-units').textContent='—';
 }
}
var refresh=el('sfpm-individuals-refresh');
if(refresh)refresh.addEventListener('click',load);
['sfpm-individuals-search','sfpm-individuals-status'].forEach(function(id){var node=el(id);if(node)node.addEventListener(id==='sfpm-individuals-search'?'input':'change',render);});
window.HostavationPlatformIndividuals={load:load};
})();