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
      '</tr>';
    }).join('') : '<tr><td colspan="7">No company users match this search.</td></tr>';
  }
  async function load() {
    var body = el('sfpm-company-users-rows');
    if (body) body.innerHTML = '<tr><td colspan="7">Loading company users…</td></tr>';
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
    } catch (error) {
      rows = [];
      if (body) body.innerHTML = '<tr><td colspan="7">' + esc(error.message || 'Could not load company users.') + '</td></tr>';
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
  window.HostavationPlatformCompanyUsers = {load:load};
})();