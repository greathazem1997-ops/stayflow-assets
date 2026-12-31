(function () {
  'use strict';
  var root = document.getElementById('sf-platform-app');
  if (!root) return;
  var rows = [];
  var companies = [];
  var searchTimer = null;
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
  function render() {
    var body = el('sfpm-branches-rows');
    if (!body) return;
    var active = rows.filter(function (r) { return r.is_active; }).length;
    var employees = rows.reduce(function (sum,r) { return sum + Number(r.employee_count || 0); },0);
    [['sfpm-branches-total',rows.length],['sfpm-branches-active',active],['sfpm-branches-employees',employees]].forEach(function (pair) {
      var node=el(pair[0]); if(node) node.textContent=pair[1];
    });
    var count=el('sfpm-branches-count'); if(count) count.textContent=rows.length+' branches shown';
    body.innerHTML = rows.length ? rows.map(function (r) {
      return '<tr><td><strong>'+esc(r.branch_name)+'</strong><small class="sfpm-staff-subline">'+esc(r.branch_code || 'No branch code')+'</small></td>'+
        '<td>'+esc(r.company_name)+'</td>'+
        '<td>'+esc(r.address || '—')+'</td>'+
        '<td>'+esc(r.phone || '—')+'</td>'+
        '<td>'+Number(r.employee_count || 0)+'</td>'+
        '<td>'+(r.is_active?'<span class="sfpm-staff-status is-active">Active</span>':'<span class="sfpm-staff-status">Inactive</span>')+'</td>'+
        '<td><button type="button" class="sfpm-staff-action" data-branch-edit="'+esc(r.branch_id)+'">Manage</button></td></tr>';
    }).join('') : '<tr><td colspan="7">No branches found. Create the first branch to start organizing company locations.</td></tr>';
    body.querySelectorAll('[data-branch-edit]').forEach(function (button) {
      button.addEventListener('click',function () {
        var branch=rows.find(function (r) { return r.branch_id===button.getAttribute('data-branch-edit'); });
        if(branch) editBranch(branch);
      });
    });
  }
  async function loadCompanies(client) {
    var result=await client.from('companies').select('id,name,is_active').order('name',{ascending:true});
    if(result.error) throw result.error;
    companies=(result.data||[]).filter(function (c) { return c.is_active; });
  }
  async function loadAudit(client) {
    var body=el('sfpm-branches-audit-rows');
    if(!body) return;
    body.innerHTML='<tr><td colspan="6">Loading branch activity…</td></tr>';
    try {
      var result=await client.rpc('hv_platform_branch_audit_list',{p_limit:100});
      if(result.error) throw result.error;
      var audit=Array.isArray(result.data)?result.data:[];
      body.innerHTML=audit.length?audit.map(function(r){
        var action=(r.action||'updated').replace(/_/g,' ');
        return '<tr><td>'+esc(r.created_at?new Date(r.created_at).toLocaleString():'—')+'</td>'+
          '<td>'+esc(r.actor_name||'Unknown')+'</td><td>'+esc(r.company_name||'—')+'</td>'+
          '<td>'+esc(r.branch_name||'—')+'</td><td>'+esc(action)+'</td><td>'+esc(r.reason||'')+'</td></tr>';
      }).join(''):'<tr><td colspan="6">No branch changes have been recorded yet.</td></tr>';
    } catch(error) {
      body.innerHTML='<tr><td colspan="6">'+esc(error.message||'Could not load branch activity.')+'</td></tr>';
    }
  }
  async function load() {
    var body=el('sfpm-branches-rows');
    if(body) body.innerHTML='<tr><td colspan="7">Loading branches…</td></tr>';
    try {
      var client=await db();
      await loadCompanies(client);
      var search=(el('sfpm-branches-search')||{}).value||'';
      var result=await client.rpc('hv_platform_branches_list',{
        p_search:search.trim()||null,p_company_id:null,p_limit:500,p_offset:0
      });
      if(result.error) throw result.error;
      rows=Array.isArray(result.data)?result.data:[];
      render();
      await loadAudit(client);
    } catch(error) {
      rows=[];
      if(body) body.innerHTML='<tr><td colspan="7">'+esc(error.message||'Could not load branches.')+'</td></tr>';
      var count=el('sfpm-branches-count');if(count)count.textContent='Access unavailable';
      [['sfpm-branches-total','—'],['sfpm-branches-active','—'],['sfpm-branches-employees','—']].forEach(function(pair){var n=el(pair[0]);if(n)n.textContent=pair[1];});
      console.error('Platform branches load error:',error);
    }
  }
  async function editBranch(branch) {
    if(!window.HostavationModal) return;
    if(!companies.length) {
      await window.HostavationModal.alert({title:'No active companies',message:'Create or activate a company before adding a branch.'});
      return;
    }
    var fields=[];
    if(!branch) fields.push({name:'company_id',label:'Company',type:'select',value:companies[0].id,required:true,options:companies.map(function(c){return {value:c.id,label:c.name};})});
    fields=fields.concat([
      {name:'name',label:'Branch name',type:'text',value:branch?branch.branch_name:'',required:true,placeholder:'e.g. Downtown Branch'},
      {name:'code',label:'Branch code',type:'text',value:branch?branch.branch_code||'':'',placeholder:'Optional unique code'},
      {name:'address',label:'Address',type:'textarea',value:branch?branch.address||'':'',rows:2},
      {name:'phone',label:'Phone',type:'text',value:branch?branch.phone||'':''},
      {name:'email',label:'Email',type:'email',value:branch?branch.email||'':''},
      {name:'notes',label:'Internal notes',type:'textarea',value:branch?branch.notes||'':'',rows:2},
      {name:'active',label:'Branch status',type:'select',value:branch?(branch.is_active?'true':'false'):'true',required:true,options:[{value:'true',label:'Active'},{value:'false',label:'Inactive'}]},
      {name:'reason',label:'Reason for this change',type:'textarea',rows:3,required:true,placeholder:'Enter the reason (8–500 characters)'}
    ]);
    var response=await window.HostavationModal.show({
      title:branch?'Manage branch':'Create company branch',
      description:'Branches are owned by one company. Branch names and codes must be unique within that company. Deactivation preserves historical employee records.',
      confirmLabel:branch?'Save branch':'Create branch',
      fields:fields
    });
    if(!response) return;
    var reason=String(response.reason||'').trim();
    if(reason.length<8||reason.length>500) {
      await window.HostavationModal.alert({title:'Reason required',message:'Enter a reason between 8 and 500 characters.'});return;
    }
    if(!String(response.name||'').trim()) {
      await window.HostavationModal.alert({title:'Branch name required',message:'Enter a branch name.'});return;
    }
    var confirmed=await window.HostavationModal.confirm({
      title:branch?'Confirm branch changes':'Create branch',
      description:branch?'Save the branch details and status?':'Create this branch under the selected company?'
    });
    if(!confirmed) return;
    try {
      var client=await db();
      var saved=await client.rpc('hv_platform_branch_save',{
        p_branch_id:branch?branch.branch_id:null,
        p_company_id:branch?null:response.company_id,
        p_name:String(response.name).trim(),
        p_code:String(response.code||'').trim()||null,
        p_address:String(response.address||'').trim()||null,
        p_phone:String(response.phone||'').trim()||null,
        p_email:String(response.email||'').trim()||null,
        p_notes:String(response.notes||'').trim()||null,
        p_is_active:response.active==='true',
        p_reason:reason
      });
      if(saved.error) throw saved.error;
      await window.HostavationModal.alert({title:'Branch saved',message:'Branch details were saved and the change was added to the platform audit log.'});
      await load();
    } catch(error) {
      await window.HostavationModal.alert({title:'Could not save branch',message:error.message||'The request failed.'});
    }
  }
  var refresh=el('sfpm-branches-refresh');if(refresh)refresh.addEventListener('click',load);
  var add=el('sfpm-branches-add');if(add)add.addEventListener('click',function(){editBranch(null);});
  var search=el('sfpm-branches-search');
  if(search)search.addEventListener('input',function(){if(searchTimer)clearTimeout(searchTimer);searchTimer=setTimeout(load,250);});
  window.HostavationPlatformBranches={load:load};
})();