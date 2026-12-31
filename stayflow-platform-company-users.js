(function () {
  'use strict';
  var root = document.getElementById('sf-platform-app');
  if (!root) return;

  var rows = [];
  var searchTimer = null;
  function el(id) { return document.getElementById(id); }
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];
    });
  }
  function db() {
    if (!window.StayFlowSupabase) throw new Error('Platform database client is not initialized. Reload and sign in again.');
    return window.StayFlowSupabase;
  }
  function roleLabel(role) {
    return ({owner:'Company Owner',admin:'Company Admin',employee:'Employee',pending:'Pending approval'})[role] || (role || 'Unknown');
  }
  function render() {
    var body = el('sfpm-company-users-rows');
    if (!body) return;
    var active = rows.filter(function (r) { return r.is_active; }).length;
    var enabled = rows.filter(function (r) { return r.company_saas_access; }).length;
    var count = el('sfpm-company-users-count');
    if (count) count.textContent = rows.length + ' users shown';
    [['sfpm-company-users-total',rows.length],['sfpm-company-users-active',active],['sfpm-company-users-saas',enabled]].forEach(function (pair) {
      var node = el(pair[0]); if (node) node.textContent = pair[1];
    });
    body.innerHTML = rows.length ? rows.map(function (r) {
      return '<tr>' +
        '<td><strong>' + esc(r.full_name || 'Unnamed user') + '</strong><small class="sfpm-staff-subline">' + esc(r.phone || 'No phone number provided') + '</small></td>' +
        '<td><strong>' + esc(r.company_name || 'Unknown company') + '</strong></td>' +
        '<td>' + esc(roleLabel(r.role)) + '</td>' +
        '<td>' + (r.is_active ? '<span class="sfpm-staff-status is-active">Active</span>' : '<span class="sfpm-staff-status">Inactive</span>') + '</td>' +
        '<td>' + (r.company_saas_access ? '<span class="sfpm-staff-status is-active">Enabled</span>' : '<span class="sfpm-staff-status">Disabled</span>') + '</td>' +
        '<td>' + esc(r.employee_number || '—') + (r.employee_status ? '<small class="sfpm-staff-subline">' + esc(r.employee_status) + '</small>' : '') + '</td>' +
        '<td>' + esc(r.created_at ? new Date(r.created_at).toLocaleDateString() : '—') + '</td>' +
        '<td>' + (r.role === 'owner' ? '<span class="sfpm-staff-status">Owner protected</span>' : '<button type="button" class="sfpm-staff-action" data-company-user-manage="' + esc(r.user_id) + '">Manage</button>') + '</td>' +
      '</tr>';
    }).join('') : '<tr><td colspan="8">No company users match this search.</td></tr>';
    body.querySelectorAll('[data-company-user-manage]').forEach(function (button) {
      button.addEventListener('click', function () {
        var target = rows.find(function (r) { return r.user_id === button.getAttribute('data-company-user-manage'); });
        if (target) manageUser(target);
      });
    });
  }
  async function manageUser(user) {
    if (!window.HostavationModal) return;
    var response = await window.HostavationModal.show({
      title: 'Manage company user',
      description: 'Company owners are protected and must be managed through the dedicated ownership workflow. Every permitted change is audited.',
      confirmLabel: 'Review changes',
      fields: [
        {name:'role',label:'Company role',type:'select',value:user.role || 'employee',required:true,options:[
          {value:'admin',label:'Company Admin'},
          {value:'employee',label:'Employee'},
          {value:'pending',label:'Pending approval'}
        ]},
        {name:'active',label:'Account status',type:'select',value:user.is_active ? 'true' : 'false',required:true,options:[
          {value:'true',label:'Active'},
          {value:'false',label:'Inactive'}
        ]},
        {name:'saas',label:'Company SaaS access',type:'select',value:user.company_saas_access ? 'true' : 'false',required:true,options:[
          {value:'true',label:'Enabled'},
          {value:'false',label:'Disabled'}
        ]},
        {name:'reason',label:'Reason for this change',type:'textarea',rows:3,required:true,placeholder:'Enter the reason (8–500 characters)'}
      ]
    });
    if (!response) return;
    var reason = String(response.reason || '').trim();
    if (reason.length < 8 || reason.length > 500) {
      await window.HostavationModal.alert({title:'Reason required',message:'Enter a reason between 8 and 500 characters.'});
      return;
    }
    var confirmed = await window.HostavationModal.confirm({
      title:'Confirm company user changes',
      description:'Apply the selected role, account status and SaaS access settings?'
    });
    if (!confirmed) return;
    try {
      var result = await db().rpc('hv_platform_company_user_update', {
        p_target_user_id:user.user_id,
        p_new_role:response.role,
        p_is_active:response.active === 'true',
        p_company_saas_access:response.saas === 'true',
        p_reason:reason
      });
      if (result.error) throw result.error;
      await window.HostavationModal.alert({
        title:'Company user updated',
        message:result.data && result.data.changed === false ? 'No changes were required.' : 'The account settings were updated and recorded in the audit log.'
      });
      await load();
      await loadAudit();
    } catch (error) {
      await window.HostavationModal.alert({title:'Could not update company user',message:error.message || 'The request failed.'});
    }
  }
  async function loadAudit() {
    var body = el('sfpm-company-users-audit-rows');
    if (!body) return;
    body.innerHTML = '<tr><td colspan="6">Loading account activity…</td></tr>';
    try {
      var result = await db().rpc('hv_platform_company_user_audit_list',{p_limit:100});
      if (result.error) throw result.error;
      var audit = Array.isArray(result.data) ? result.data : [];
      body.innerHTML = audit.length ? audit.map(function (r) {
        var oldRole = r.old_values && r.old_values.role || '—';
        var newRole = r.new_values && r.new_values.role || '—';
        var oldActive = r.old_values && r.old_values.is_active;
        var newActive = r.new_values && r.new_values.is_active;
        var oldSaas = r.old_values && r.old_values.company_saas_access;
        var newSaas = r.new_values && r.new_values.company_saas_access;
        return '<tr><td>' + esc(r.created_at ? new Date(r.created_at).toLocaleString() : '—') + '</td>' +
          '<td>' + esc(r.actor_name || 'Unknown') + '</td><td>' + esc(r.target_name || 'Unknown') + '</td>' +
          '<td>' + esc(r.company_name || '—') + '</td>' +
          '<td>' + esc(roleLabel(oldRole) + ' → ' + roleLabel(newRole)) + '<small class="sfpm-staff-subline">Account: ' + (oldActive ? 'Active' : 'Inactive') + ' → ' + (newActive ? 'Active' : 'Inactive') + '; SaaS: ' + (oldSaas ? 'On' : 'Off') + ' → ' + (newSaas ? 'On' : 'Off') + '</small></td>' +
          '<td>' + esc(r.reason || '') + '</td></tr>';
      }).join('') : '<tr><td colspan="6">No company user changes have been recorded yet.</td></tr>';
    } catch (error) {
      body.innerHTML = '<tr><td colspan="6">' + esc(error.message || 'Could not load account activity.') + '</td></tr>';
    }
  }
  async function load() {
    var body = el('sfpm-company-users-rows');
    if (body) body.innerHTML = '<tr><td colspan="8">Loading company users…</td></tr>';
    var count = el('sfpm-company-users-count');
    if (count) count.textContent = 'Loading…';
    try {
      var search = (el('sfpm-company-users-search') || {}).value || '';
      var result = await db().rpc('hv_platform_company_users_list', {
        p_search: search.trim() || null,
        p_company_id: null,
        p_limit: 500,
        p_offset: 0
      });
      if (result.error) throw result.error;
      rows = Array.isArray(result.data) ? result.data : [];
      render();
      await loadAudit();
    } catch (error) {
      rows = [];
      if (body) body.innerHTML = '<tr><td colspan="8">' + esc(error.message || 'Could not load company users.') + '</td></tr>';
      if (count) count.textContent = 'Access unavailable';
      [['sfpm-company-users-total','—'],['sfpm-company-users-active','—'],['sfpm-company-users-saas','—']].forEach(function (pair) {
        var node = el(pair[0]); if (node) node.textContent = pair[1];
      });
      console.error('Platform company users load error:', error);
    }
  }
  var refresh = el('sfpm-company-users-refresh');
  if (refresh) refresh.addEventListener('click', load);
  var search = el('sfpm-company-users-search');
  if (search) search.addEventListener('input', function () {
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(load, 250);
  });
  window.HostavationPlatformCompanyUsers = {load:function () { load(); loadAudit(); }};
})();