
(function () {
  'use strict';

  var root = document.getElementById('sf-employees');
  if (!root || root.dataset.initialized === '1') return;
  root.dataset.initialized = '1';

  var db = null;
  var currentProfile = null;
  var companies = [];
  var employees = [];
  var departmentLoadToken = 0;
  var editingDepartmentId = null;
  var departmentManagerCompanyId = '';
  var employeeCurrentPage = 1;
  var employeePageSize = 8;
  var companySelect = null;

  var modal = null;
  var saveButton = null;
  var notice = null;
  var rows = null;
  var editingEmployee = null;
  var maintenancePermissionEmployee = null;

  function getElements() {
    modal = document.getElementById('sf-employee-modal');
    saveButton = document.getElementById('sf-employee-save');
    notice = document.getElementById('sf-employee-notice');
    rows = document.getElementById('sf-employee-rows');
  }

  function showNotice(message, type) {
    if (!notice) return;

    notice.textContent = message;
    notice.style.display = 'block';

    if (type === 'error') {
      notice.style.background = '#FBEDED';
      notice.style.color = '#A44848';
    } else if (type === 'success') {
      notice.style.background = '#EDF5E9';
      notice.style.color = '#477044';
    } else {
      notice.style.background = '#FFF4DF';
      notice.style.color = '#856404';
    }
  }

  function hideNotice() {
    if (notice) notice.style.display = 'none';
  }

  function getValue(id) {
    var el = document.getElementById(id);
    return el ? el.value.trim() : '';
  }

  function getInput(id) {
    return document.getElementById(id);
  }

  function getField(id) {
    var el = getInput(id);
    return el ? el.closest('.sf-emp-field') : null;
  }

  function addCompanyField() {
    if (!currentProfile || currentProfile.is_platform_admin !== true) return;

    var grid = root.querySelector('.sf-emp-form-grid');

    if (!grid) {
      console.error('Employees: form grid was not found.');
      return;
    }

    var existing = getInput('sf-employee-company');

    if (existing) {
      companySelect = existing;
      return;
    }

    var field = document.createElement('div');
    field.className = 'sf-emp-field full';

    var label = document.createElement('label');
    label.textContent = 'Company *';

    companySelect = document.createElement('select');
    companySelect.id = 'sf-employee-company';

    var placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Select a company';

    companySelect.appendChild(placeholder);
    companySelect.addEventListener('change', function () {
      loadDepartments(companySelect.value, '').catch(function (error) {
        console.error('Load departments error:', error);
        showNotice(error.message || 'Could not load departments.', 'error');
      });
    });
    field.appendChild(label);
    field.appendChild(companySelect);

    grid.insertBefore(field, grid.firstChild);
  }

  function getCompanyName(companyId) {
    if (!companyId) return '—';

    var company = companies.find(function (item) {
      return item.id === companyId;
    });

    return company ? company.name : '—';
  }

  async function loadCompanies() {
    if (!currentProfile) return;

    if (currentProfile.is_platform_admin === true) {
      addCompanyField();
    }

    var query = db
      .from('companies')
      .select('id, name, is_active')
      .order('name');

    if (currentProfile.is_platform_admin !== true) {
      query = query.eq('id', currentProfile.company_id);
    }

    var result = await query;

    if (result.error) throw result.error;

    companies = result.data || [];
    var filter=getInput('sf-employee-company-filter');
    if(filter){filter.innerHTML='<option value="">All Companies</option>';companies.forEach(function(c){var o=document.createElement('option');o.value=c.id;o.textContent=c.name;filter.appendChild(o);});}

    if (currentProfile.is_platform_admin === true && companySelect) {
      companySelect.innerHTML = '';

      var placeholder = document.createElement('option');
      placeholder.value = '';
      placeholder.textContent = 'Select a company';
      companySelect.appendChild(placeholder);

      companies.forEach(function (company) {
        if (company.is_active !== true) return;

        var option = document.createElement('option');
        option.value = company.id;
        option.textContent = company.name;
        companySelect.appendChild(option);
      });
    }
  }

  async function loadDepartments(companyId, selectedName) {
    var select = getInput('sf-employee-department');
    if (!select) return;

    var requestToken = ++departmentLoadToken;
    select.disabled = true;
    select.innerHTML = '';

    var placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = companyId ? 'Loading departments...' : 'Select a company first';
    select.appendChild(placeholder);

    if (!companyId) {
      select.disabled = true;
      return;
    }

    var result;
    try {
      result = await db
        .from('employee_departments')
        .select('id, name')
        .eq('company_id', companyId)
        .eq('is_active', true)
        .order('name', { ascending: true });
    } catch (error) {
      if (requestToken === departmentLoadToken) {
        select.innerHTML = '';
        var failedOption = document.createElement('option');
        failedOption.value = '';
        failedOption.textContent = 'Unable to load departments. Reopen to retry.';
        select.appendChild(failedOption);
        select.disabled = true;
      }
      throw error;
    }

    if (requestToken !== departmentLoadToken) return;
    if (result.error) {
      select.innerHTML = '';
      var failedOption = document.createElement('option');
      failedOption.value = '';
      failedOption.textContent = 'Unable to load departments. Reopen to retry.';
      select.appendChild(failedOption);
      select.disabled = true;
      throw result.error;
    }

    var rows = result.data || [];
    select.innerHTML = '';

    var emptyOption = document.createElement('option');
    emptyOption.value = '';
    emptyOption.textContent = 'Select department';
    select.appendChild(emptyOption);

    rows.forEach(function (department) {
      var option = document.createElement('option');
      option.value = department.name;
      option.textContent = department.name;
      select.appendChild(option);
    });

    // Keep a legacy profile value visible while editing, without adding it
    // to the company's department catalog or changing existing employee data.
    if (selectedName && !rows.some(function (item) { return item.name === selectedName; })) {
      var legacyOption = document.createElement('option');
      legacyOption.value = selectedName;
      legacyOption.textContent = selectedName + ' (existing value)';
      legacyOption.selected = true;
      select.appendChild(legacyOption);
    } else if (selectedName) {
      select.value = selectedName;
    }

    if (!rows.length && !selectedName) {
      emptyOption.textContent = 'No departments configured';
    }

    select.disabled = false;
  }

  function updateStats() {
    var count=function(fn){return employees.filter(fn).length;};
    var values={
      'sf-emp-total':employees.length,
      'sf-emp-owners':count(function(e){return e.role==='owner';}),
      'sf-emp-admins':count(function(e){return e.role==='admin'&&e.is_super_admin!==true;}),
      'sf-emp-superadmins':count(function(e){return e.is_super_admin===true;}),
      'sf-emp-employees':count(function(e){return e.role==='employee';})
    };
    Object.keys(values).forEach(function(id){var el=getInput(id);if(el)el.textContent=values[id];});
  }
  function createCell(value, className) {
    var td = document.createElement('td');
    td.textContent = value || '—';

    if (className) td.className = className;

    return td;
  }

  function createActionButton(label, className, background) {
    var button = document.createElement('button');
    var icons = {
      'sf-employee-edit': '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z"/>',
      'sf-employee-toggle': '<path d="M12 2v10"/><path d="M5.6 5.6a8 8 0 1 0 12.8 0"/>',
      'sf-employee-delete': '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="m19 6-1 14H6L5 6"/><path d="M10 11v5M14 11v5"/>',
      'sf-super-admin-promote': '<path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z"/><path d="m9 12 2 2 4-4"/>',
      'sf-super-admin-remove': '<path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z"/><path d="m9 9 6 6m0-6-6 6"/>',
      'sf-employee-permissions': '<path d="M12 3v2m0 14v2M3 12h2m14 0h2"/><circle cx="12" cy="12" r="7"/><path d="m9 12 2 2 4-4"/>',
      'sf-maintenance-permissions': '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-1.8 3.1-.2-.1a1.7 1.7 0 0 0-1.8 0l-.2.1h-3.6l-.1-.2a1.7 1.7 0 0 0-1.5-1l-.2-.1-1.8-3.1.1-.2a1.7 1.7 0 0 0 0-1.7l-.1-.2 1.8-3.1.2.1a1.7 1.7 0 0 0 1.8 0l.2-.1h3.6l.1.2a1.7 1.7 0 0 0 1.5 1l.2.1 1.8 3.1-.1.2Z"/>'
    };
    button.type = 'button';
    button.className = className + ' sf-emp-icon-button';
    button.setAttribute('aria-label', label);
    button.title = label;
    button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + (icons[className] || '<circle cx="12" cy="12" r="8"/>') + '</svg>';
    button.style.background = background;
    return button;
  }
  // Role permissions:
  // Super Admin: Employee, Admin and Owner.
  // Owner: Employee, Admin and Owner within own company.
  // Admin: Employee and Admin only.
  
  

function createRoleActions(employee) {
  var td = document.createElement('td');

  if (!currentProfile) {
    td.textContent = '—';
    return td;
  }

  var roleBadge = document.createElement('span');
  roleBadge.className = 'sf-emp-role';

  roleBadge.textContent = employee.is_platform_admin
    ? 'Platform Admin'
    : employee.is_super_admin
      ? 'Super Admin'
      : (employee.role || 'employee');

  td.appendChild(roleBadge);

  // Platform Admin: cross-company role management
  if (currentProfile.is_platform_admin === true) {
    var canChangeRole =
      employee.id !== currentProfile.id &&
      ['employee', 'admin'].includes(employee.role) &&
      employee.is_super_admin !== true &&
      employee.is_platform_admin !== true &&
      !!employee.company_id;

    if (!canChangeRole) return td;

    var select = document.createElement('select');
    select.className = 'sf-role-select';
    select.style.padding = '7px';
    select.style.border = '1px solid #D9DCCF';
    select.style.borderRadius = '6px';
    select.style.background = '#FFFFFF';
    select.style.maxWidth = '110px';
    select.style.marginTop = '6px';

    ['employee', 'admin'].forEach(function (roleName) {
      var option = document.createElement('option');
      option.value = roleName;
      option.textContent =
        roleName.charAt(0).toUpperCase() + roleName.slice(1);
      option.selected = employee.role === roleName;
      select.appendChild(option);
    });

    var button = createActionButton(
      'Save Role',
      'sf-role-save',
      '#59663A'
    );

    button.dataset.userId = employee.id;
    button.dataset.currentRole = employee.role;
    button.disabled = true;
    button.style.opacity = '0.5';

    select.addEventListener('change', function () {
      var unchanged = select.value === button.dataset.currentRole;
      button.disabled = unchanged;
      button.style.opacity = unchanged ? '0.5' : '1';
    });

    td.appendChild(document.createElement('br'));
    td.appendChild(select);
    td.appendChild(button);

    return td;
  }

  // Existing company-level permissions
  var isSuperAdmin = currentProfile.is_super_admin === true;
  var isOwner = currentProfile.role === 'owner';
  var isAdmin = currentProfile.role === 'admin';

  if (!isSuperAdmin && !isOwner && !isAdmin) return td;

  if (
    employee.id === currentProfile.id ||
    employee.is_super_admin === true ||
    employee.is_platform_admin === true ||
    employee.company_id !== currentProfile.company_id
  ) {
    return td;
  }

  if (isAdmin && !['employee', 'admin'].includes(employee.role)) {
    return td;
  }

  var options = isAdmin
    ? ['employee', 'admin']
    : ['employee', 'admin', 'owner'];

  var localSelect = document.createElement('select');
  localSelect.className = 'sf-role-select';
  localSelect.style.padding = '7px';
  localSelect.style.border = '1px solid #D9DCCF';
  localSelect.style.borderRadius = '6px';
  localSelect.style.background = '#FFFFFF';
  localSelect.style.maxWidth = '105px';

  options.forEach(function (roleName) {
    var option = document.createElement('option');
    option.value = roleName;
    option.textContent =
      roleName.charAt(0).toUpperCase() + roleName.slice(1);
    option.selected = employee.role === roleName;
    localSelect.appendChild(option);
  });

  var localButton = createActionButton(
    'Save Role',
    'sf-role-save',
    '#59663A'
  );

  localButton.dataset.userId = employee.id;
  localButton.dataset.currentRole = employee.role || 'employee';
  localButton.disabled = true;
  localButton.style.opacity = '0.5';

  localSelect.addEventListener('change', function () {
    var unchanged =
      localSelect.value === localButton.dataset.currentRole;

    localButton.disabled = unchanged;
    localButton.style.opacity = unchanged ? '0.5' : '1';
  });

  td.appendChild(document.createElement('br'));
  td.appendChild(localSelect);
  td.appendChild(localButton);

  return td;
}

  
function createEmployeeActions(employee) {
  var td = document.createElement('td');

  if (!currentProfile) {
    td.textContent = '—';
    return td;
  }

  var isPlatformAdmin = currentProfile.is_platform_admin === true;
  var isSuperAdmin = currentProfile.is_super_admin === true;
  var isOwner = currentProfile.role === 'owner';
  var isAdmin = currentProfile.role === 'admin';

  var isOwnAccount = employee.id === currentProfile.id;
  var isSuperAdminTarget = employee.is_super_admin === true;
  var isPlatformAdminTarget = employee.is_platform_admin === true;

  if (isOwnAccount || isPlatformAdminTarget) {
    td.textContent = '—';
    return td;
  }

  // Platform Admin can manage eligible accounts across all companies.
  if (isPlatformAdmin) {

    if (isSuperAdminTarget) {
      var removeButton = createActionButton(
        'Remove Super Admin',
        'sf-super-admin-remove',
        '#9B3030'
      );

      removeButton.dataset.userId = employee.id;
      td.appendChild(removeButton);

      var deleteSuperAdminButton = createActionButton(
        'Delete',
        'sf-employee-delete',
        '#9B3030'
      );

      deleteSuperAdminButton.dataset.userId = employee.id;
      td.appendChild(deleteSuperAdminButton);

      return td;
    }

    var platformEditButton = createActionButton(
      'Edit',
      'sf-employee-edit',
      '#59663A'
    );

    platformEditButton.dataset.userId = employee.id;
    td.appendChild(platformEditButton);

    var platformStatusButton = createActionButton(
      employee.is_active ? 'Deactivate' : 'Activate',
      'sf-employee-toggle',
      employee.is_active ? '#A44848' : '#477044'
    );

    platformStatusButton.dataset.userId = employee.id;
    td.appendChild(platformStatusButton);

    var platformDeleteButton = createActionButton(
      'Delete',
      'sf-employee-delete',
      '#9B3030'
    );

    platformDeleteButton.dataset.userId = employee.id;
    td.appendChild(platformDeleteButton);

    if (
      ['owner', 'admin'].includes(employee.role) &&
      employee.is_active === true
    ) {
      var platformPromoteButton = createActionButton(
        'Make Super Admin',
        'sf-super-admin-promote',
        '#46522D'
      );

      platformPromoteButton.dataset.userId = employee.id;
      td.appendChild(platformPromoteButton);
    }

    return td;
  }

  // Company Super Admin can edit employee details and configure granular permissions
  // for standard employees within the company.
  if (isSuperAdmin) {
    if (employee.role === 'employee' && employee.is_active === true &&
        employee.is_super_admin !== true && employee.is_platform_admin !== true) {
      var superAdminEditButton = createActionButton(
        'Edit Employee',
        'sf-employee-edit',
        '#59663A'
      );
      superAdminEditButton.dataset.userId = employee.id;
      td.appendChild(superAdminEditButton);

      var superAdminPermissionsButton = createActionButton(
        'Manage Permissions',
        'sf-employee-permissions',
        '#59663A'
      );
      superAdminPermissionsButton.dataset.userId = employee.id;
      td.appendChild(superAdminPermissionsButton);
    }
    return td;
  }

  // Existing company-level restrictions.
  if (employee.company_id !== currentProfile.company_id) {
    td.textContent = '—';
    return td;
  }

  if (isSuperAdmin) {
    if (isSuperAdminTarget) {
      var removeSuperButton = createActionButton(
        'Remove Super Admin',
        'sf-super-admin-remove',
        '#9B3030'
      );

      removeSuperButton.dataset.userId = employee.id;
      td.appendChild(removeSuperButton);

      return td;
    }

    var editButton = createActionButton(
      'Edit',
      'sf-employee-edit',
      '#59663A'
    );

    editButton.dataset.userId = employee.id;
    td.appendChild(editButton);

    var statusButton = createActionButton(
      employee.is_active ? 'Deactivate' : 'Activate',
      'sf-employee-toggle',
      employee.is_active ? '#A44848' : '#477044'
    );

    statusButton.dataset.userId = employee.id;
    td.appendChild(statusButton);

    var deleteButton = createActionButton(
      'Delete',
      'sf-employee-delete',
      '#9B3030'
    );

    deleteButton.dataset.userId = employee.id;
    td.appendChild(deleteButton);

    if (
      ['owner', 'admin'].includes(employee.role) &&
      employee.is_active === true
    ) {
      var promoteButton = createActionButton(
        'Make Super Admin',
        'sf-super-admin-promote',
        '#46522D'
      );

      promoteButton.dataset.userId = employee.id;
      td.appendChild(promoteButton);
    }

    return td;
  }

  var canManageEmployee =
    (isOwner || isAdmin) &&
    employee.role === 'employee' &&
    employee.is_super_admin !== true;

  if (!canManageEmployee) {
    td.textContent = '—';
    return td;
  }

  var employeeEditButton = createActionButton(
    'Edit',
    'sf-employee-edit',
    '#59663A'
  );

  employeeEditButton.dataset.userId = employee.id;
  td.appendChild(employeeEditButton);

  var employeeStatusButton = createActionButton(
    employee.is_active ? 'Deactivate' : 'Activate',
    'sf-employee-toggle',
    employee.is_active ? '#A44848' : '#477044'
  );

  employeeStatusButton.dataset.userId = employee.id;
  td.appendChild(employeeStatusButton);

  if (isOwner) {
    var employeeDeleteButton = createActionButton(
      'Delete',
      'sf-employee-delete',
      '#9B3030'
    );

    employeeDeleteButton.dataset.userId = employee.id;
    td.appendChild(employeeDeleteButton);
  }

  var allPermissionsButton = createActionButton('Manage Permissions', 'sf-employee-permissions', '#59663A');
  allPermissionsButton.dataset.userId = employee.id;
  td.appendChild(allPermissionsButton);

  if ((isOwner || isAdmin) && employee.role === 'employee' &&
      String(employee.department || '').trim().toLowerCase() === 'maintenance') {
    var permissionButton = createActionButton('Status Permissions', 'sf-maintenance-permissions', '#46532E');
    permissionButton.dataset.userId = employee.id;
    td.appendChild(permissionButton);
  }

  return td;
}


  var permissionsEmployee = null;
  var permissionsCatalog = [];

  async function openEmployeePermissions(employee) {
    if (!currentProfile || !['owner','admin'].includes(currentProfile.role) ||
        employee.company_id !== currentProfile.company_id || employee.role !== 'employee') {
      showNotice('Only company Owner/Admin can manage permissions for employees in their company.','error');
      return;
    }
    permissionsEmployee = employee;
    var modal = document.getElementById('sf-employee-permissions-modal');
    var list = document.getElementById('sf-employee-permissions-list');
    if (!modal || !list) { showNotice('Employee permissions panel is missing.','error'); return; }
    document.getElementById('sf-employee-permissions-title').textContent = 'Permissions · ' + (employee.full_name || 'Employee');
    list.innerHTML = '<div class="sf-empty">Loading permissions...</div>';
    modal.classList.add('open');
    try {
      var result = await db.rpc('sf_get_employee_permissions',{p_employee_id:employee.id});
      if (result.error) throw result.error;
      permissionsCatalog = Array.isArray(result.data) ? result.data : [];
      renderEmployeePermissions();
    } catch(error) {
      list.innerHTML = '';
      modal.classList.remove('open');
      showNotice(error.message || 'Could not load employee permissions.','error');
    }
  }

  function renderEmployeePermissions() {
    var list = document.getElementById('sf-employee-permissions-list');
    if (!list) return;
    list.innerHTML = '';

    var moduleLabels = {
      dashboard:'Dashboard',internal_chat:'Internal Chat',properties:'Properties & Units',
      booking_links:'Direct Booking Links',calendar:'Calendar',reservations:'Reservations',
      guest_registration_links:'Guest Registration Links',guests:'Guests',
      long_term_rentals:'Long-Term Rentals',housekeeping:'Housekeeping',
      maintenance:'Maintenance',tasks:'Tasks',employees:'Employees',
      purchasing:'Purchasing Management',financial_management:'Financial Management',
      reports:'Reports',payment_methods:'Payment & Transfer Methods',
      payment_verification:'Payment Verification',plugins:'Plugins'
    };
    var moduleOrder = Object.keys(moduleLabels);
    var actionOrder = ['view','create','edit','status','financial_close','delete','manage'];
    var actionLabels = {
      view:'View',create:'Create',edit:'Edit',status:'Change Assigned Task Status',financial_close:'Close Assigned Tasks Financially',delete:'Delete',manage:'Manage',
      'manage_payment_verification':'Manage Payment Verification'
    };
    var grouped = {};
    permissionsCatalog.forEach(function(item) {
      if (!item || !item.module_key || !item.action_key) return;
      (grouped[item.module_key] = grouped[item.module_key] || []).push(item);
    });

    Object.keys(grouped).sort(function(a,b) {
      var ai=moduleOrder.indexOf(a), bi=moduleOrder.indexOf(b);
      if (ai<0) ai=999;
      if (bi<0) bi=999;
      return ai-bi || a.localeCompare(b);
    }).forEach(function(moduleKey) {
      var section = document.createElement('section');
      section.className = 'sf-emp-permission-section';
      section.dataset.module = moduleKey;

      var heading = document.createElement('div');
      heading.className = 'sf-emp-permission-section-title';
      heading.textContent = moduleLabels[moduleKey] || moduleKey.replace(/_/g,' ').replace(/\\b\\w/g,function(x){return x.toUpperCase();});
      section.appendChild(heading);

      grouped[moduleKey].sort(function(a,b) {
        var ai=actionOrder.indexOf(a.action_key), bi=actionOrder.indexOf(b.action_key);
        if (ai<0) ai=999;
        if (bi<0) bi=999;
        return ai-bi || String(a.action_key).localeCompare(String(b.action_key));
      }).forEach(function(item) {
        var label = document.createElement('label');
        label.className = 'sf-emp-permission-row';
        var copy = document.createElement('span');
        var title = document.createElement('strong');
        title.textContent = item.display_name || actionLabels[item.action_key] || item.action_key;
        var desc = document.createElement('small');
        desc.textContent = item.description || '';
        copy.appendChild(title);
        if (desc.textContent) copy.appendChild(desc);

        var input = document.createElement('input');
        input.type = 'checkbox';
        input.checked = item.is_allowed === true;
        input.dataset.module = item.module_key;
        input.dataset.action = item.action_key;
        input.setAttribute('aria-label', (moduleLabels[moduleKey] || moduleKey) + ' - ' + title.textContent);

        label.appendChild(copy);
        label.appendChild(input);
        section.appendChild(label);
      });
      list.appendChild(section);
    });
  }

  async function saveEmployeePermissions() {
    if (!permissionsEmployee || !currentProfile || !(currentProfile.is_super_admin === true || ['owner','admin'].includes(currentProfile.role))) return;
    var button = document.getElementById('sf-employee-permissions-save');
    button.disabled = true; button.textContent = 'Saving...';
    try {
      var list = document.getElementById('sf-employee-permissions-list');
      var payload = Array.from(list.querySelectorAll('input[type="checkbox"]')).map(function(input) {
        return {module_key:input.dataset.module,action_key:input.dataset.action,is_allowed:input.checked};
      });
      var result = await db.rpc('sf_set_employee_permissions',{p_employee_id:permissionsEmployee.id,p_permissions:payload});
      if (result.error) throw result.error;
      document.getElementById('sf-employee-permissions-modal').classList.remove('open');
      showNotice('Employee permissions saved successfully.','success');
    } catch(error) {
      showNotice(error.message || 'Could not save employee permissions.','error');
    } finally {
      button.disabled = false; button.textContent = 'Save Permissions';
    }
  }

  async function openMaintenancePermissions(employee) {
    if (!currentProfile || !['owner', 'admin'].includes(currentProfile.role) ||
        employee.company_id !== currentProfile.company_id ||
        employee.role !== 'employee' ||
        String(employee.department || '').trim().toLowerCase() !== 'maintenance') {
      showNotice('Only company Owner/Admin can manage permissions for Maintenance employees.', 'error');
      return;
    }
    maintenancePermissionEmployee = employee;
    var modal = document.getElementById('sf-maintenance-permissions-modal');
    if (!modal) { showNotice('Permissions panel is missing from this page.', 'error'); return; }
    document.getElementById('sf-maintenance-permissions-title').textContent =
      'Status Permissions · ' + (employee.full_name || 'Employee');
    ['operational','occupancy','cleaning'].forEach(function(key) {
      document.getElementById('sf-permission-' + key).checked = false;
    });
    modal.classList.add('open');
    try {
      var result = await db.from('maintenance_employee_permissions')
        .select('can_change_operational_status,can_change_occupancy_status,can_change_cleaning_status')
        .eq('company_id', currentProfile.company_id).eq('employee_id', employee.id).maybeSingle();
      if (result.error) throw result.error;
      var row = result.data || {};
      document.getElementById('sf-permission-operational').checked = row.can_change_operational_status === true;
      document.getElementById('sf-permission-occupancy').checked = row.can_change_occupancy_status === true;
      document.getElementById('sf-permission-cleaning').checked = row.can_change_cleaning_status === true;
    } catch (error) {
      modal.classList.remove('open');
      showNotice(error.message || 'Could not load maintenance permissions.', 'error');
    }
  }

  async function saveMaintenancePermissions() {
    if (!maintenancePermissionEmployee || !currentProfile ||
        !['owner', 'admin'].includes(currentProfile.role)) return;
    var button = document.getElementById('sf-maintenance-permissions-save');
    button.disabled = true; button.textContent = 'Saving...';
    try {
      var result = await db.rpc('sf_set_maintenance_employee_permissions', {
        p_employee_id: maintenancePermissionEmployee.id,
        p_can_change_operational_status: document.getElementById('sf-permission-operational').checked,
        p_can_change_occupancy_status: document.getElementById('sf-permission-occupancy').checked,
        p_can_change_cleaning_status: document.getElementById('sf-permission-cleaning').checked
      });
      if (result.error) throw result.error;
      document.getElementById('sf-maintenance-permissions-modal').classList.remove('open');
      showNotice('Maintenance status permissions saved.', 'success');
    } catch (error) {
      showNotice(error.message || 'Could not save permissions.', 'error');
    } finally {
      button.disabled = false; button.textContent = 'Save Permissions';
    }
  }

  function renderEmployees() {
    if(!rows)return;
    rows.innerHTML='';
    var search=getValue('sf-employee-search').toLowerCase();
    var companyFilter=getValue('sf-employee-company-filter');
    var roleFilter=getValue('sf-employee-role-filter');
    var statusFilter=getValue('sf-employee-status-filter');
    var filtered=employees.filter(function(e){
      var company=getCompanyName(e.company_id);
      var roleKey=e.is_platform_admin?'platform_admin':e.is_super_admin?'super_admin':(e.role||'employee');
      var hay=[e.full_name,e.phone,e.department,e.job_title,e.role,company,roleKey].join(' ').toLowerCase();
      return hay.indexOf(search)!==-1&&(!companyFilter||e.company_id===companyFilter)&&(!roleFilter||roleKey===roleFilter)&&(!statusFilter||(statusFilter==='active'?e.is_active===true:e.is_active!==true));
    });
    var pages=Math.max(1,Math.ceil(filtered.length/employeePageSize));
    employeeCurrentPage=Math.min(employeeCurrentPage,pages);
    var offset=(employeeCurrentPage-1)*employeePageSize;
    var visible=filtered.slice(offset,offset+employeePageSize);
    if(!visible.length){var tr=document.createElement('tr'),td=document.createElement('td'),empty=document.createElement('div');td.colSpan=9;empty.className='sf-empty';empty.textContent=employees.length?'No matching employees found.':'No employees found yet.';td.appendChild(empty);tr.appendChild(td);rows.appendChild(tr);}
    visible.forEach(function(e,i){
      var tr=document.createElement('tr');tr.appendChild(createCell(String(offset+i+1),'sf-emp-number'));
      var nameCell=document.createElement('td');nameCell.className='sf-emp-name-cell';
      var initials=(e.full_name||'?').trim().split(/\\s+/).slice(0,2).map(function(x){return x.charAt(0).toUpperCase();}).join('');
      var avatar=document.createElement('span');avatar.className='sf-emp-avatar';avatar.textContent=initials||'?';
      var name=document.createElement('strong');name.textContent=e.full_name||'—';nameCell.appendChild(avatar);nameCell.appendChild(name);tr.appendChild(nameCell);
      var companyCell=createCell(getCompanyName(e.company_id),'sf-emp-company');var companyIcon=document.createElement('span');companyIcon.className='sf-emp-company-icon';companyIcon.textContent='▦';companyCell.insertBefore(companyIcon,companyCell.firstChild);tr.appendChild(companyCell);
      tr.appendChild(createCell(e.phone,'sf-emp-phone'));tr.appendChild(createCell(e.department,'sf-emp-department'));tr.appendChild(createCell(e.job_title,'sf-emp-job'));
      var roleCell=document.createElement('td');roleCell.className='sf-emp-role-cell';
      var roleBadge=document.createElement('span');roleBadge.className='sf-emp-role';
      var roleKey=e.is_platform_admin?'platform-admin':e.is_super_admin?'super-admin':(e.role||'employee');
      roleBadge.classList.add('sf-role-'+roleKey.replace(/_/g,'-'));
      roleBadge.textContent=e.is_platform_admin?'Platform Admin':e.is_super_admin?'Super Admin':(e.role||'employee');
      roleCell.appendChild(roleBadge);tr.appendChild(roleCell);
      var statusCell=document.createElement('td'),badge=document.createElement('span');badge.className=e.is_active?'sf-emp-status sf-emp-active':'sf-emp-status sf-emp-inactive';badge.textContent=e.is_active?'● Active':'● Inactive';statusCell.appendChild(badge);tr.appendChild(statusCell);
      var actions=document.createElement('td');actions.className='sf-emp-actions-cell';
      var roleTools=createRoleActions(e);while(roleTools.children.length>1)actions.appendChild(roleTools.children[1]);
      var employeeTools=createEmployeeActions(e);while(employeeTools.firstChild)actions.appendChild(employeeTools.firstChild);
      if(!actions.children.length)actions.textContent='—';tr.appendChild(actions);rows.appendChild(tr);
    });
    var info=getInput('sf-employee-page-info');if(info)info.textContent=filtered.length?'Showing '+(offset+1)+'–'+Math.min(offset+employeePageSize,filtered.length)+' of '+filtered.length+' employees':'Showing 0 employees';
    var controls=getInput('sf-employee-page-controls');if(controls){controls.innerHTML='';function add(label,p,disabled,active){var b=document.createElement('button');b.type='button';b.textContent=label;b.disabled=disabled;if(active)b.className='active';b.addEventListener('click',function(){employeeCurrentPage=p;renderEmployees();});controls.appendChild(b);}add('‹',Math.max(1,employeeCurrentPage-1),employeeCurrentPage===1,false);for(var p=1;p<=pages;p++)add(String(p),p,false,p===employeeCurrentPage);add('›',Math.min(pages,employeeCurrentPage+1),employeeCurrentPage===pages,false);}
  }

  async function loadEmployees() {
  var query = db
    .from('profiles')
    .select(
      'id, company_id, full_name, phone, department, job_title, role, is_active, is_super_admin, is_platform_admin, created_at'
    )
    .order('created_at', { ascending: false });

  // Only Platform Admin can load profiles across all companies.
  if (currentProfile.is_platform_admin !== true) {
    query = query.eq('company_id', currentProfile.company_id);
  }

  var result = await query;

  if (result.error) throw result.error;

  employees = (result.data || []).filter(function (employee) {
    return (
      ['employee', 'admin', 'owner'].includes(employee.role) ||
      employee.is_super_admin === true ||
      employee.is_platform_admin === true
    );
  });

  updateStats();
  renderEmployees();
}

  async function invokeFunction(name, body) {
    var result = await db.functions.invoke(name, { body: body });

    if (result.error) {
      var message = result.error.message || 'Request failed.';

      if (result.error.context) {
        try {
          var details = await result.error.context.json();
          if (details.error) message = details.error;
        } catch (e) {}
      }

      throw new Error(message);
    }

    if (result.data && result.data.error) {
      throw new Error(result.data.error);
    }

    return result.data;
  }

  
async function updateEmployeeRole(userId, newRole, button) {
  if (!currentProfile) {
    showNotice('Your profile is not available.', 'error');
    return;
  }

  var target = employees.find(function (employee) {
    return employee.id === userId;
  });

  if (!target) {
    showNotice('Employee not found.', 'error');
    return;
  }

  if (target.id === currentProfile.id) {
    showNotice('You cannot change your own role.', 'error');
    return;
  }

  var isPlatformAdmin = currentProfile.is_platform_admin === true;

  if (isPlatformAdmin) {
    if (
      !['employee', 'admin'].includes(newRole) ||
      !['employee', 'admin'].includes(target.role) ||
      target.is_super_admin === true ||
      target.is_platform_admin === true ||
      !target.company_id
    ) {
      showNotice('This account cannot be modified.', 'error');
      return;
    }
  } else {
    var isSuperAdmin = currentProfile.is_super_admin === true;
    var isOwner = currentProfile.role === 'owner';
    var isAdmin = currentProfile.role === 'admin';

    if (!isSuperAdmin && !isOwner && !isAdmin) {
      showNotice('You are not allowed to change employee roles.', 'error');
      return;
    }

    if (
      target.is_super_admin === true ||
      target.is_platform_admin === true
    ) {
      showNotice('This account cannot be modified here.', 'error');
      return;
    }

    if (target.company_id !== currentProfile.company_id) {
      showNotice('You cannot manage employees from another company.', 'error');
      return;
    }

    if (
      isAdmin &&
      (
        !['employee', 'admin'].includes(target.role) ||
        !['employee', 'admin'].includes(newRole)
      )
    ) {
      showNotice('Admin can only assign Employee or Admin roles.', 'error');
      return;
    }

    if (!['employee', 'admin', 'owner'].includes(newRole)) {
      showNotice('Invalid role.', 'error');
      return;
    }
  }

  if (button) {
    button.disabled = true;
    button.textContent = 'Saving...';
  }

  try {
    if (isPlatformAdmin) {
      var result = await db.rpc(
        'platform_admin_update_employee_role',
        {
          p_target_user_id: userId,
          p_new_role: newRole
        }
      );

      if (result.error) throw result.error;

      if (!result.data || result.data.success !== true) {
        throw new Error(
          result.data && result.data.message
            ? result.data.message
            : 'Could not update employee role.'
        );
      }
    } else {
      await invokeFunction('update-employee-role', {
        user_id: userId,
        role: newRole
      });
    }

    showNotice('Employee role updated successfully.', 'success');

    await loadEmployees();

  } catch (error) {
    console.error('Update employee role error:', error);

    showNotice(
      error.message || 'Could not update employee role.',
      'error'
    );

  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = 'Save Role';
    }
  }
}


  async function manageSuperAdmin(employee, makeSuperAdmin, button) {
    if (!employee || !currentProfile ||
        (currentProfile.is_super_admin !== true && currentProfile.is_platform_admin !== true)) {
      showNotice('Only Platform Admin or Super Admin can manage this permission.', 'error');
      return;
    }

    if (employee.id === currentProfile.id) {
      showNotice('You cannot change your own Super Admin permission.', 'error');
      return;
    }

    var actionText = makeSuperAdmin
      ? 'grant Super Admin permission to'
      : 'remove Super Admin permission from';

    var confirmed = window.confirm(
      'Are you sure you want to ' + actionText + ' ' +
      (employee.full_name || 'this user') + '?'
    );

    if (!confirmed) return;

    if (button) {
      button.disabled = true;
      button.textContent = 'Updating...';
    }

    try {
      await invokeFunction('manage-super-admin', {
        user_id: employee.id,
        is_super_admin: makeSuperAdmin
      });

      showNotice(
        makeSuperAdmin
          ? 'Super Admin permission granted successfully.'
          : 'Super Admin permission removed successfully.',
        'success'
      );

      await loadEmployees();

    } catch (error) {
      console.error('Manage Super Admin error:', error);

      showNotice(
        error.message || 'Could not update Super Admin permission.',
        'error'
      );

      if (button) {
        button.disabled = false;
        button.textContent = makeSuperAdmin
          ? 'Make Super Admin'
          : 'Remove Super Admin';
      }
    }
  }

  function setModalMode(mode) {
    var title = getInput('sf-employee-modal-title');

    var emailField = getField('sf-employee-email');
    var passwordField = getField('sf-employee-password');
    var companyField = getInput('sf-employee-company');
    var companyWrapper = companyField
      ? companyField.closest('.sf-emp-field')
      : null;

    if (mode === 'edit') {
      if (title) title.textContent = 'Edit Employee Details';
      if (saveButton) saveButton.textContent = 'Save Changes';

      if (emailField) emailField.style.display = 'none';
      if (passwordField) passwordField.style.display = 'none';

      if (companyWrapper) {
        companyWrapper.style.display =
          currentProfile && currentProfile.is_platform_admin === true
            ? ''
            : 'none';
      }
    } else {
      if (title) title.textContent = 'Add New Employee';
      if (saveButton) saveButton.textContent = 'Create Employee';

      if (emailField) emailField.style.display = '';
      if (passwordField) passwordField.style.display = '';

      if (companyWrapper) {
        companyWrapper.style.display =
          currentProfile && currentProfile.is_platform_admin === true
            ? ''
            : 'none';
      }
    }
  }

  function openAddModal() {
    getElements();

    if (!modal) return;

    editingEmployee = null;
    hideNotice();

    var fields = [
      'sf-employee-name',
      'sf-employee-email',
      'sf-employee-password',
      'sf-employee-phone',
      'sf-employee-department',
      'sf-employee-job-title'
    ];

    fields.forEach(function (id) {
      var el = getInput(id);
      if (el) el.value = '';
    });

    if (companySelect) companySelect.value = '';

    setModalMode('add');
    modal.classList.add('open');

    var addCompanyId = currentProfile && currentProfile.is_platform_admin === true
      ? (companySelect ? companySelect.value : '')
      : (currentProfile ? currentProfile.company_id : '');
    loadDepartments(addCompanyId, '').catch(function (error) {
      console.error('Load departments error:', error);
      showNotice(error.message || 'Could not load departments.', 'error');
    });

    var nameInput = getInput('sf-employee-name');
    if (nameInput) nameInput.focus();
  }

  function openEditModal(employee) {
    getElements();

    if (!modal || !employee) return;

    editingEmployee = employee;
    hideNotice();

    var values = {
      'sf-employee-name': employee.full_name || '',
      'sf-employee-phone': employee.phone || '',
      'sf-employee-department': employee.department || '',
      'sf-employee-job-title': employee.job_title || ''
    };

    Object.keys(values).forEach(function (id) {
      var el = getInput(id);
      if (el) el.value = values[id];
    });

    if (companySelect) {
      companySelect.value = employee.company_id || '';
    }

    loadDepartments(employee.company_id, employee.department || '').catch(function (error) {
      console.error('Load departments error:', error);
      showNotice(error.message || 'Could not load departments.', 'error');
    });

    setModalMode('edit');
    modal.classList.add('open');

    var nameInput = getInput('sf-employee-name');
    if (nameInput) nameInput.focus();
  }

  function closeModal() {
    getElements();

    if (!modal) return;

    modal.classList.remove('open');
    editingEmployee = null;

    setModalMode('add');
    hideNotice();

    [
      'sf-employee-name',
      'sf-employee-email',
      'sf-employee-password',
      'sf-employee-phone',
      'sf-employee-department',
      'sf-employee-job-title'
    ].forEach(function (id) {
      var el = getInput(id);
      if (el) el.value = '';
    });

    if (companySelect) companySelect.value = '';
  }

  window.sfOpenEmployeeModal = openAddModal;
  window.sfCloseEmployeeModal = closeModal;

  async function saveEmployee() {
    if (!db || !currentProfile) {
      showNotice('System is not ready. Refresh the page.', 'error');
      return;
    }

    var fullName = getValue('sf-employee-name');
    var phone = getValue('sf-employee-phone');
    var department = getValue('sf-employee-department');
    var jobTitle = getValue('sf-employee-job-title');

    if (!fullName) {
      showNotice('Please enter the employee name.', 'error');
      return;
    }

    if (saveButton) {
      saveButton.disabled = true;
      saveButton.textContent = editingEmployee ? 'Saving...' : 'Creating...';
    }

    try {
      if (editingEmployee) {
        var updateBody = {
          user_id: editingEmployee.id,
          full_name: fullName,
          phone: phone,
          department: department,
          job_title: jobTitle
        };

        if (currentProfile.is_platform_admin === true) {
          var selectedCompany = getInput('sf-employee-company');

          if (!selectedCompany || !selectedCompany.value) {
            throw new Error('Please select a company.');
          }

          updateBody.company_id = selectedCompany.value;
        }

        await invokeFunction('update-employee-details', updateBody);

        showNotice(
          'Employee details updated successfully.',
          'success'
        );

      } else {
        var email = getValue('sf-employee-email').toLowerCase();
        var passwordEl = getInput('sf-employee-password');
        var password = passwordEl ? passwordEl.value : '';

        if (!email || !password) {
          throw new Error('Please complete all required fields.');
        }

        if (password.length < 8) {
          throw new Error('Password must be at least 8 characters.');
        }

        var body = {
          full_name: fullName,
          email: email,
          password: password,
          phone: phone,
          department: department,
          job_title: jobTitle
        };

        if (currentProfile.is_platform_admin === true) {
          var companyElement = getInput('sf-employee-company');
          body.company_id = companyElement ? companyElement.value : '';

          if (!body.company_id) {
            throw new Error('Please select a company.');
          }
        }

        await invokeFunction('create-employee', body);

        showNotice('Employee created successfully.', 'success');
      }

      await loadEmployees();

      setTimeout(function () {
        closeModal();
      }, 1000);

    } catch (error) {
      console.error('Save employee error:', error);
      showNotice(error.message || 'Could not save employee.', 'error');

    } finally {
      if (saveButton) {
        saveButton.disabled = false;
        saveButton.textContent = editingEmployee
          ? 'Save Changes'
          : 'Create Employee';
      }
    }
  }

  async function toggleEmployeeStatus(employee, button) {
    var nextStatus = !employee.is_active;
    var action = nextStatus ? 'activate' : 'deactivate';

    var confirmed = window.confirm(
      'Are you sure you want to ' + action + ' ' +
      (employee.full_name || 'this employee') + '?'
    );

    if (!confirmed) return;

    if (button) {
      button.disabled = true;
      button.textContent = 'Updating...';
    }

    try {
      await invokeFunction('update-employee-details', {
        user_id: employee.id,
        is_active: nextStatus
      });

      showNotice(
        nextStatus
          ? 'Employee account activated successfully.'
          : 'Employee account deactivated successfully.',
        'success'
      );

      await loadEmployees();

    } catch (error) {
      console.error('Toggle employee status error:', error);
      showNotice(
        error.message || 'Could not update employee status.',
        'error'
      );

    } finally {
      if (button) {
        button.disabled = false;
        button.textContent = nextStatus ? 'Activate' : 'Deactivate';
      }
    }
  }

  async function deleteEmployee(employee, button) {
    if (!employee) return;

    var confirmed = window.confirm(
      'WARNING: This will permanently delete the account of ' +
      (employee.full_name || 'this user') +
      ' and cannot be undone.\n\nAre you sure you want to continue?'
    );

    if (!confirmed) return;

    if (button) {
      button.disabled = true;
      button.textContent = 'Deleting...';
    }

    try {
      await invokeFunction('delete-employee', {
        user_id: employee.id
      });

      showNotice('User deleted successfully.', 'success');
      await loadEmployees();

    } catch (error) {
      console.error('Delete employee error:', error);

      showNotice(
        error.message || 'Could not delete this user.',
        'error'
      );

      if (button) {
        button.disabled = false;
        button.textContent = 'Delete';
      }
    }
  }

  function getDepartmentManagerCompanyId() {
    if (currentProfile && currentProfile.is_platform_admin === true) {
      var selector = getInput('sf-department-company');
      return selector ? selector.value : '';
    }
    return currentProfile ? currentProfile.company_id : '';
  }

  function resetDepartmentEditor() {
    editingDepartmentId = null;
    var nameInput = getInput('sf-department-name');
    var save = getInput('sf-department-save');
    var cancel = getInput('sf-department-cancel-edit');
    if (nameInput) nameInput.value = '';
    if (save) save.textContent = '＋ Add Department';
    if (cancel) cancel.style.display = 'none';
  }

  async function loadDepartmentManager() {
    var companyId = getDepartmentManagerCompanyId();
    var list = getInput('sf-department-list');
    if (!list) return;

    departmentManagerCompanyId = companyId;
    resetDepartmentEditor();

    if (!companyId) {
      list.innerHTML = '<div class="sf-empty">Select a company to load departments.</div>';
      return;
    }

    list.innerHTML = '<div class="sf-empty">Loading departments...</div>';
    var result = await db.from('employee_departments')
      .select('id, name, is_active')
      .eq('company_id', companyId)
      .order('name', { ascending: true });

    if (result.error) throw result.error;
    list.innerHTML = '';

    (result.data || []).forEach(function (department) {
      var row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;padding:11px 12px;border:1px solid #E5E5DC;border-radius:8px;background:#fff;';

      var info = document.createElement('div');
      info.style.cssText = 'min-width:0;display:flex;flex-direction:column;gap:3px;';
      var name = document.createElement('strong');
      name.textContent = department.name;
      name.style.cssText = 'font-size:12px;color:#303328;';
      var status = document.createElement('span');
      status.textContent = department.is_active ? 'Active' : 'Inactive';
      status.style.cssText = 'font-size:10px;color:' + (department.is_active ? '#59663A' : '#9A6A42') + ';';
      info.appendChild(name);
      info.appendChild(status);

      var actions = document.createElement('div');
      actions.style.cssText = 'display:flex;gap:6px;flex-shrink:0;';
      var edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'sf-emp-secondary-btn';
      edit.textContent = 'Edit';
      edit.dataset.departmentAction = 'edit';
      edit.dataset.departmentId = department.id;
      var toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'sf-emp-secondary-btn';
      toggle.textContent = department.is_active ? 'Deactivate' : 'Activate';
      toggle.dataset.departmentAction = 'toggle';
      toggle.dataset.departmentId = department.id;
      toggle.dataset.isActive = department.is_active ? 'true' : 'false';
      actions.appendChild(edit);
      actions.appendChild(toggle);
      row.appendChild(info);
      row.appendChild(actions);
      list.appendChild(row);
    });

    if (!result.data || !result.data.length) {
      list.innerHTML = '<div class="sf-empty">No departments found.</div>';
    }
  }

  async function saveDepartment() {
    var companyId = getDepartmentManagerCompanyId();
    var name = getValue('sf-department-name');
    var save = getInput('sf-department-save');
    var wasEditing = !!editingDepartmentId;
    var targetDepartmentId = editingDepartmentId;
    if (!companyId) {
      showNotice('Please select a company.', 'error');
      return;
    }
    if (!name) {
      showNotice('Enter a department name.', 'error');
      return;
    }

    if (save) { save.disabled = true; save.textContent = 'Saving...'; }
    try {
      await invokeFunction('manage-employee-departments', {
        action: wasEditing ? 'rename' : 'create',
        company_id: companyId,
        department_id: targetDepartmentId,
        name: name
      });
      resetDepartmentEditor();
      await loadDepartmentManager();
      await loadDepartments(companyId, '');
      showNotice(wasEditing ? 'Department updated.' : 'Department added.', 'success');
    } catch (error) {
      showNotice(error.message || 'Could not save department.', 'error');
    } finally {
      if (save) { save.disabled = false; save.textContent = editingDepartmentId ? 'Save Changes' : '＋ Add Department'; }
    }
  }

  async function toggleDepartment(departmentId, isActive, button) {
    var actionText = isActive ? 'deactivate' : 'activate';
    if (!window.confirm('Are you sure you want to ' + actionText + ' this department?')) return;
    if (button) { button.disabled = true; button.textContent = 'Updating...'; }
    try {
      await invokeFunction('manage-employee-departments', {
        action: 'set_active',
        company_id: departmentManagerCompanyId,
        department_id: departmentId,
        is_active: !isActive
      });
      await loadDepartmentManager();
      await loadDepartments(departmentManagerCompanyId, '');
      showNotice('Department status updated.', 'success');
    } catch (error) {
      showNotice(error.message || 'Could not update department.', 'error');
    } finally {
      if (button) button.disabled = false;
    }
  }

  function openDepartmentManager() {
    var modal = getInput('sf-departments-modal');
    if (!modal) return;
    var companyField = getInput('sf-department-company-field');
    var companySelect = getInput('sf-department-company');

    if (currentProfile && currentProfile.is_platform_admin === true) {
      if (companyField) companyField.style.display = '';
      if (companySelect) {
        companySelect.innerHTML = '<option value="">Select a company</option>';
        companies.filter(function (company) { return company.is_active === true; }).forEach(function (company) {
          var option = document.createElement('option');
          option.value = company.id;
          option.textContent = company.name;
          companySelect.appendChild(option);
        });
        companySelect.value = getInput('sf-employee-company-filter')?.value || '';
      }
    } else if (companyField) {
      companyField.style.display = 'none';
    }

    modal.classList.add('open');
    loadDepartmentManager().catch(function (error) {
      showNotice(error.message || 'Could not load departments.', 'error');
    });
  }

  async function initialize() {
    getElements();

    if (!db) {
      db = window.StayFlowSupabase;
    }

    if (!db || !db.auth) {
      throw new Error('Supabase client is not available.');
    }

    var authResult = await db.auth.getUser();

    if (authResult.error || !authResult.data.user) {
      showNotice('Please log in again.', 'error');
      return;
    }

    var profileResult = await db
      .from('profiles')
      .select('id, company_id, role, is_active, is_super_admin, is_platform_admin')
      .eq('id', authResult.data.user.id)
      .maybeSingle();

    if (profileResult.error) throw profileResult.error;

    currentProfile = profileResult.data;

    if (!currentProfile || !currentProfile.is_active) {
      showNotice('Your account is inactive or unavailable.', 'error');
      return;
    }

    var allowed =
      currentProfile.is_platform_admin === true ||
      currentProfile.is_super_admin === true ||
      ['owner', 'admin'].includes(currentProfile.role);

    if (!allowed) {
      showNotice('You are not allowed to manage employees.', 'error');
      return;
    }

    await loadCompanies();
    if (currentProfile.is_platform_admin !== true) {
      await loadDepartments(currentProfile.company_id, '');
    }
    await loadEmployees();

    console.log('Employees: Initialization completed.');
  }

  function bindEvents() {
    getElements();

    if (modal) {
      modal.addEventListener('click', function (event) {
        if (event.target === modal) closeModal();
      });
    }

    document.addEventListener('keydown', function (event) {
      if (
        event.key === 'Escape' &&
        modal &&
        modal.classList.contains('open')
      ) {
        closeModal();
      }
    });

    if (saveButton) {
      saveButton.addEventListener('click', function (event) {
        event.preventDefault();
        saveEmployee();
      });
    }

    if (rows) {
      rows.addEventListener('click', function (event) {
        var allPermissionsButton = event.target.closest('.sf-employee-permissions');
        if (allPermissionsButton) {
          var allPermissionsEmployee = employees.find(function(item){return item.id===allPermissionsButton.dataset.userId;});
          if (allPermissionsEmployee) openEmployeePermissions(allPermissionsEmployee);
          return;
        }

        var permissionButton = event.target.closest('.sf-maintenance-permissions');
        if (permissionButton) {
          var permissionEmployee = employees.find(function(item) { return item.id === permissionButton.dataset.userId; });
          if (permissionEmployee) openMaintenancePermissions(permissionEmployee);
          return;
        }

        var roleButton = event.target.closest('.sf-role-save');

        if (roleButton && !roleButton.disabled) {
          var select = roleButton.parentElement.querySelector('.sf-role-select');
          if (!select) return;

          var newRole = select.value;
          var currentRole = roleButton.dataset.currentRole;

          if (newRole === currentRole) return;

          var confirmed = window.confirm(
            'Are you sure you want to change this employee role to ' +
            newRole.toUpperCase() + '?'
          );

          if (confirmed) {
            updateEmployeeRole(
              roleButton.dataset.userId,
              newRole,
              roleButton
            );
          }

          return;
        }

        var promoteButton = event.target.closest('.sf-super-admin-promote');

        if (promoteButton) {
          var employeeToPromote = employees.find(function (item) {
            return item.id === promoteButton.dataset.userId;
          });

          if (employeeToPromote) {
            manageSuperAdmin(
              employeeToPromote,
              true,
              promoteButton
            );
          }

          return;
        }

        var removeSuperAdminButton = event.target.closest('.sf-super-admin-remove');

        if (removeSuperAdminButton) {
          var employeeToDemote = employees.find(function (item) {
            return item.id === removeSuperAdminButton.dataset.userId;
          });

          if (employeeToDemote) {
            manageSuperAdmin(
              employeeToDemote,
              false,
              removeSuperAdminButton
            );
          }

          return;
        }

        var editButton = event.target.closest('.sf-employee-edit');

        if (editButton) {
          var employeeToEdit = employees.find(function (item) {
            return item.id === editButton.dataset.userId;
          });

          if (employeeToEdit) openEditModal(employeeToEdit);
          return;
        }

        var toggleButton = event.target.closest('.sf-employee-toggle');

        if (toggleButton) {
          var employeeToToggle = employees.find(function (item) {
            return item.id === toggleButton.dataset.userId;
          });

          if (employeeToToggle) {
            toggleEmployeeStatus(employeeToToggle, toggleButton);
          }

          return;
        }

        var deleteButton = event.target.closest('.sf-employee-delete');

        if (deleteButton) {
          var employeeToDelete = employees.find(function (item) {
            return item.id === deleteButton.dataset.userId;
          });

          if (employeeToDelete) {
            deleteEmployee(employeeToDelete, deleteButton);
          }
        }
      });
    }

    ['sf-maintenance-permissions-close','sf-maintenance-permissions-cancel'].forEach(function(id) {
      var closeButton = document.getElementById(id);
      if (closeButton) closeButton.addEventListener('click', function() {
        document.getElementById('sf-maintenance-permissions-modal').classList.remove('open');
      });
    });
    ['sf-employee-permissions-close','sf-employee-permissions-cancel'].forEach(function(id){
      var close=getInput(id); if(close) close.addEventListener('click',function(){
        var m=getInput('sf-employee-permissions-modal'); if(m)m.classList.remove('open');
      });
    });
    var allPermissionSave=getInput('sf-employee-permissions-save');
    if(allPermissionSave) allPermissionSave.addEventListener('click',saveEmployeePermissions);

    var permissionSave = document.getElementById('sf-maintenance-permissions-save');
    if (permissionSave) permissionSave.addEventListener('click', saveMaintenancePermissions);

    var manageDepartmentsButton = getInput('sf-manage-departments-btn');
    if (manageDepartmentsButton) manageDepartmentsButton.addEventListener('click', openDepartmentManager);

    var departmentsModal = getInput('sf-departments-modal');
    if (departmentsModal) departmentsModal.addEventListener('click', function (event) {
      if (event.target === departmentsModal) departmentsModal.classList.remove('open');
    });

    ['sf-departments-close'].forEach(function (id) {
      var button = getInput(id);
      if (button) button.addEventListener('click', function () {
        if (departmentsModal) departmentsModal.classList.remove('open');
      });
    });

    var departmentSave = getInput('sf-department-save');
    if (departmentSave) departmentSave.addEventListener('click', saveDepartment);

    var departmentCancel = getInput('sf-department-cancel-edit');
    if (departmentCancel) departmentCancel.addEventListener('click', resetDepartmentEditor);

    var departmentCompany = getInput('sf-department-company');
    if (departmentCompany) departmentCompany.addEventListener('change', function () {
      loadDepartmentManager().catch(function (error) { showNotice(error.message || 'Could not load departments.', 'error'); });
    });

    var departmentList = getInput('sf-department-list');
    if (departmentList) departmentList.addEventListener('click', function (event) {
      var button = event.target.closest('[data-department-action]');
      if (!button) return;
      var id = button.dataset.departmentId;
      if (button.dataset.departmentAction === 'edit') {
        var rowName = button.closest('div').parentElement.querySelector('strong');
        editingDepartmentId = id;
        var input = getInput('sf-department-name');
        var save = getInput('sf-department-save');
        var cancel = getInput('sf-department-cancel-edit');
        if (input) { input.value = rowName ? rowName.textContent : ''; input.focus(); }
        if (save) save.textContent = 'Save Changes';
        if (cancel) cancel.style.display = '';
        return;
      }
      if (button.dataset.departmentAction === 'toggle') {
        toggleDepartment(id, button.dataset.isActive === 'true', button);
      }
    });

    var searchInput = getInput('sf-employee-search');

    ['sf-employee-search','sf-employee-company-filter','sf-employee-role-filter','sf-employee-status-filter'].forEach(function(id){
      var filter=getInput(id);if(filter)filter.addEventListener(id==='sf-employee-search'?'input':'change',function(){employeeCurrentPage=1;renderEmployees();});
    });
  }

  function waitForStayFlowReady(timeoutMs) {
    return new Promise(function (resolve, reject) {
      var attempts = 0;
      var maxAttempts = Math.ceil(timeoutMs / 100);

      var timer = setInterval(function () {
        attempts++;

        if (
          window.StayFlowReady &&
          typeof window.StayFlowReady.then === 'function'
        ) {
          clearInterval(timer);

          window.StayFlowReady.then(function (client) {
            var supabaseClient = client || window.StayFlowSupabase;

            if (!supabaseClient || !supabaseClient.auth) {
              reject(new Error(
                'Supabase client is not available after authentication initialization.'
              ));
              return;
            }

            resolve(supabaseClient);
          }).catch(function (error) {
            reject(error);
          });

          return;
        }

        if (attempts >= maxAttempts) {
          clearInterval(timer);

          reject(new Error(
            'Authentication service did not initialize. Check stayflow-auth.js loading.'
          ));
        }
      }, 100);
    });
  }

  async function start() {
    bindEvents();

    try {
      db = await waitForStayFlowReady(15000);
      await initialize();

    } catch (error) {
      console.error('Employees initialization error:', error);

      showNotice(
        error.message || 'Could not load employees.',
        'error'
      );
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }

})();
