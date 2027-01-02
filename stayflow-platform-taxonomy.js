(function(){
  'use strict';
  if(window.HostavationPlatformTaxonomy)return;
  var rows=[],busy=false,loaded=false;
  function el(id){return document.getElementById(id);}
  function esc(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
  function render(){
    var q=(el('sfpm-taxonomy-search').value||'').trim().toLowerCase(),kind=el('sfpm-taxonomy-kind').value;
    var filtered=rows.filter(function(x){return (kind==='all'||x.taxonomy_kind===kind)&&(!q||x.taxonomy_value.toLowerCase().includes(q));});
    var cats=rows.filter(function(x){return x.taxonomy_kind==='category';}),amenities=rows.filter(function(x){return x.taxonomy_kind==='amenity';});
    el('sfpm-taxonomy-categories').textContent=cats.length;
    el('sfpm-taxonomy-amenities').textContent=amenities.length;
    el('sfpm-taxonomy-listings').textContent=rows.reduce(function(n,x){return n+Number(x.published_listing_count||0);},0);
    el('sfpm-taxonomy-count').textContent=filtered.length+' values';
    el('sfpm-taxonomy-rows').innerHTML=filtered.length?filtered.map(function(x){
      return '<tr><td><span class="sfpm-review-status '+(x.taxonomy_kind==='category'?'visible':'active')+'">'+esc(x.taxonomy_kind)+'</span></td><td><strong>'+esc(x.taxonomy_value)+'</strong></td><td>'+Number(x.listing_count||0)+'</td><td>'+Number(x.published_listing_count||0)+'</td></tr>';
    }).join(''):'<tr><td colspan="4" class="sfpm-company-empty">No taxonomy values match these filters.</td></tr>';
  }
  async function load(force){
    if(busy||(!force&&loaded))return;busy=true;
    var body=el('sfpm-taxonomy-rows');if(body)body.innerHTML='<tr><td colspan="4" class="sfpm-company-empty">Loading listing categories and amenities…</td></tr>';
    try{
      var db=window.StayFlowSupabase;if(!db||typeof db.rpc!=='function')throw new Error('Production connection is not available.');
      var r=await db.rpc('hv_platform_listing_taxonomy_admin_list',{p_kind:'all',p_search:null});if(r.error)throw r.error;
      rows=Array.isArray(r.data)?r.data:[];loaded=true;render();
    }catch(e){console.error('Marketplace taxonomy inventory failed:',e);body.innerHTML='<tr><td colspan="4" class="sfpm-company-empty">Could not load taxonomy inventory: '+esc(e.message||'Unknown error')+'</td></tr>';}
    finally{busy=false;}
  }
  function init(){
    if(el('sfpm-taxonomy-search'))el('sfpm-taxonomy-search').addEventListener('input',render);
    if(el('sfpm-taxonomy-kind'))el('sfpm-taxonomy-kind').addEventListener('change',render);
    if(el('sfpm-taxonomy-refresh'))el('sfpm-taxonomy-refresh').addEventListener('click',function(){load(true);});
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
  window.HostavationPlatformTaxonomy={load:load};
})();