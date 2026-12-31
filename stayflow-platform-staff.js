(function () {
  'use strict';
  var root = document.getElementById('sf-platform-app');
  if (!root) return;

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
  function show(view) {
    root.querySelectorAll('.sfpm-content > .sfpm-overview-view, .sfpm-content > section').forEach(function (section) {
      section.hidden = true;
    });
    var target = el('sfpm-platform-staff-view');
    if (target) target.hidden = view !== 'platform-staff';
    root.querySelectorAll('.sfpm-nav-item').forEach(function (item) { item.classList.remove('active'); });
    var group = root.querySelector('[data-group="staff"]');
    if (group) group.classList.add('active');
    root.querySelectorAll('.sfpm-subnav button').forEach(function (button) {
      button.classList.toggle('active', button.dataset.page === view);
    });
    root.classList.remove('sfpm-mobile-open');
    if (view === 'platform-staff') {
      loadStaff();
      loadAudit();
    }
  }

  async function loadStaff() {
    var body = el('sfpm-platform-staff-rows');
    if (!body) return;
    body.innerHTML = '<tr><td colspan="5">Loading platform staff…</td></tr>';
    try {
      var result = await db().rpc('hv_platform_staff_list');
      if (result.error) throw result.error;
      var rows = Array.isArray(result.data) ? result.data : [];
      body.innerHTML = rows.length ? rows.map(function (row) {
        var role = row.staff_role || 'Not assigned';
        var permissionCount = Array.isArray(row.effective_permissions) ? row.effective_permissions.length : 0;
        return '<tr>' +
          '<td><strong>' + esc(row.full_name || 'Unnamed user') + '</strong><small class="sfpm-staff-subline">' + esc(row.phone || row.user_id) + '</small></td>' +
          '<td>' + (row.is_active ? '<span class="sfpm-staff-status is-active">Active</span>' : '<span class="sfpm-staff-status">Inactive</span>') + '</td>' +
          '<td>' + esc(role.replace(/_/g, ' ')) + '</td>' +
          '<td>' + permissionCount + ' permissions</td>' +
          '<td><button type="button" class="sfpm-staff-action" data-staff-user="' + esc(row.user_id) + '" data-staff-role="' + esc(row.staff_role || '') + '">Manage access</button></td>' +
          '</tr>';
      }).join('') : '<tr><td colspan="5">No platform staff records found.</td></tr>';
      body.querySelectorAll('[data-staff-user]').forEach(function (button) {
        button.addEventListener('click', function () {
          manageStaffRole(button.dataset.staffUser, button.dataset.staffRole || '');
        });
      });
      var count = el('sfpm-platform-staff-count');
      if (count) count.textContent = rows.length + ' staff records';
    } catch (error) {
      body.innerHTML = '<tr><td colspan="5">' + esc(error.message || 'Could not load platform staff.') + '</td></tr>';
      var count = el('sfpm-platform-staff-count');
      if (count) count.textContent = 'Access unavailable';
    }
  }

  async function manageStaffRole(userId, currentRole) {
    if (!window.HostavationModal) {
      window.alert && window.alert('Hostavation modal is unavailable.');
      return;
    }
    var response = await window.HostavationModal.show({
      title: 'Manage platform access',
      description: 'Changing a staff role replaces the user’s direct permission overrides. Every change is recorded with the reason below.',
      confirmLabel: 'Save access',
      fields: [
        {
          name: 'role',
          label: 'Platform role',
          type: 'select',
          value: currentRole || 'platform_super_admin',
          required: true,
          options: [
            {value:'platform_owner',label:'Platform Owner — all platform permissions'},
            {value:'platform_super_admin',label:'Platform Super Admin — operational permissions'},
            {value:'none',label:'Revoke platform access'}
          ]
        },
        {
          name: 'reason',
          label: 'Reason for this change',
          type: 'textarea',
          rows: 3,
          required: true,
          placeholder: 'Enter the reason (8–500 characters)'
        }
      ]
    });
    if (!response) return;
    var reason = String(response.reason || '').trim();
    if (reason.length < 8 || reason.length > 500) {
      await window.HostavationModal.alert({title:'Reason required',message:'Enter a reason between 8 and 500 characters.'});
      return;
    }
    var nextRole = response.role === 'none' ? null : response.role;
    var confirmed = await window.HostavationModal.confirm({
      title: 'Confirm platform access change',
      description: nextRole ? 'Apply the selected platform role to this user?' : 'Revoke this user’s platform access?'
    });
    if (!confirmed) return;
    try {
      var result = await db().rpc('hv_platform_staff_set_role', {
        p_target_user_id: userId,
        p_new_role: nextRole,
        p_reason: reason
      });
      if (result.error) throw result.error;
      await window.HostavationModal.alert({
        title: 'Platform access updated',
        message: result.data && result.data.changed === false ? 'No changes were required.' : 'The role change was saved and recorded in the audit log.'
      });
      await loadStaff();
      await loadAudit();
    } catch (error) {
      await window.HostavationModal.alert({title:'Could not update access',message:error.message || 'The request failed.'});
    }
  }

  async function loadAudit() {
    var body = el('sfpm-platform-staff-audit-rows');
    if (!body) return;
    body.innerHTML = '<tr><td colspan="6">Loading staff activity…</td></tr>';
    try {
      var result = await db().rpc('hv_platform_staff_audit_list', {p_limit:100});
      if (result.error) throw result.error;
      var rows = Array.isArray(result.data) ? result.data : [];
      body.innerHTML = rows.length ? rows.map(function (row) {
        var roleChange = (row.old_role || 'None') + ' → ' + (row.new_role || 'Revoked');
        return '<tr>' +
          '<td>' + esc(new Date(row.created_at).toLocaleString()) + '</td>' +
          '<td>' + esc(row.actor_name || row.actor_user_id) + '</td>' +
          '<td>' + esc(row.target_name || row.target_user_id) + '</td>' +
          '<td>' + esc(row.action.replace(/_/g, ' ')) + '</td>' +
          '<td>' + esc(roleChange) + '</td>' +
          '<td>' + esc(row.reason) + '</td>' +
          '</tr>';
      }).join('') : '<tr><td colspan="6">No platform staff changes have been recorded yet.</td></tr>';
    } catch (error) {
      body.innerHTML = '<tr><td colspan="6">' + esc(error.message || 'Could not load staff activity.') + '</td></tr>';
    }
  }

  root.querySelectorAll('[data-page="platform-staff"]').forEach(function (button) {
    button.addEventListener('click', function () { show('platform-staff'); });
  });
  root.querySelectorAll('[data-page="platform-staff-audit"]').forEach(function (button) {
    button.addEventListener('click', function () { show('platform-staff'); });
  });
  var refresh = el('sfpm-platform-staff-refresh');
  if (refresh) refresh.addEventListener('click', function () { loadStaff(); loadAudit(); });
})();