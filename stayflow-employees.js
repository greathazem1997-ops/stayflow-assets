
(function () {
  'use strict';

  var root = document.getElementById('sf-employees');
  if (!root || root.dataset.initialized === '1') return;
  root.dataset.initialized = '1';

  var modal = document.getElementById('sf-employee-modal');
  var form = document.getElementById('sf-employee-form');
  var saveButton = document.getElementById('sf-employee-save');
  var notice = document.getElementById('sf-employee-notice');
  var rows = document.getElementById('sf-employee-rows');

  var db = null;
  var currentProfile = null;
  var companies = [];
  var employees = [];
  var companySelect = null;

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

  function addCompanyField() {
    if (!form || !currentProfile || !currentProfile.is_super_admin) {
      return;
    }

    if (document.getElementById('sf-employee-company')) return;

    var grid = form.querySelector('.sf-emp-form-grid');
    if (!grid) return;

    var field = document.createElement('div');
    field.className = 'sf-emp-field full';

    var label = document.createElement('label');
    label.textContent = 'Company *';

    companySelect = document.createElement('select');
    companySelect.id = 'sf-employee-company';
    companySelect.required = true;

    var placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Select a company';
    companySelect.appendChild(placeholder);

    field.appendChild(label);
    field.appendChild(companySelect);

    grid.parentNode.insertBefore(field, grid);
  }

  async function loadCompanies() {
    if (!currentProfile || !currentProfile.is_super_admin) return;

    var result = await db
      .from('companies')
      .select('id, name')
      .eq('is_active', true)
      .order('name');

    if (result.error) throw result.error;

    companies = result.data || [];

    if (!companySelect) addCompanyField();

    if (!companySelect) return;

    companySelect.innerHTML = '';

    var placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Select a company';
    companySelect.appendChild(placeholder);

    companies.forEach(function (company) {
      var option = document.createElement('option');
      option.value = company.id;
      option.textContent = company.name;
      companySelect.appendChild(option);
    });
  }

  function updateStats() {
    var total = employees.length;
    var active = employees.filter(function (employee) {
      return employee.is_active === true;
    }).length;

    var inactive = total - active;

    document.getElementById('sf-emp-total').textContent = total;
    document.getElementById('sf-emp-active').textContent = active;
    document.getElementById('sf-emp-inactive').textContent = inactive;
  }

  function createCell(value, className) {
    var td = document.createElement('td');
    td.textContent = value || '—';

    if (className) td.className = className;

    return td;
  }

  function renderEmployees() {
    if (!rows) return;

    rows.innerHTML = '';

    var search = getValue('sf-employee-search').toLowerCase();

    var filtered = employees.filter(function (employee) {
      var text = [
        employee.full_name,
        employee.phone,
        employee.department,
        employee.job_title,
        employee.role
      ].join(' ').toLowerCase();

      return text.indexOf(search) !== -1;
    });

    if (!filtered.length) {
      var tr = document.createElement('tr');
      var td = document.createElement('td');
      td.colSpan = 8;

      var empty = document.createElement('div');
      empty.className = 'sf-empty';
      empty.textContent = employees.length
        ? 'No matching employees found.'
        : 'No employees found yet.';

      td.appendChild(empty);
      tr.appendChild(td);
      rows.appendChild(tr);
      return;
    }

    filtered.forEach(function (employee) {
      var tr = document.createElement('tr');

      tr.appendChild(createCell(employee.full_name, 'sf-emp-name'));

      // Email is stored in Supabase Auth, not in the profiles table.
      tr.appendChild(createCell('—'));

      tr.appendChild(createCell(employee.phone));
      tr.appendChild(createCell(employee.department));
      tr.appendChild(createCell(employee.job_title));

      var role = document.createElement('td');
      var roleBadge = document.createElement('span');
      roleBadge.className = 'sf-emp-role';
      roleBadge.textContent = employee.role || 'employee';
      role.appendChild(roleBadge);
      tr.appendChild(role);

      var status = document.createElement('td');
      var statusBadge = document.createElement('span');

      statusBadge.className = employee.is_active
        ? 'sf-emp-status sf-emp-active'
        : 'sf-emp-status sf-emp-inactive';

      statusBadge.textContent = employee.is_active
        ? 'Active'
        : 'Inactive';

      status.appendChild(statusBadge);
      tr.appendChild(status);

      tr.appendChild(createCell('—'));

      rows.appendChild(tr);
    });
  }

  async function loadEmployees() {
    var query = db
      .from('profiles')
      .select(
        'id, company_id, full_name, phone, department, job_title, role, is_active'
      )
      .eq('role', 'employee')
      .order('created_at', { ascending: false });

    if (!currentProfile.is_super_admin) {
      query = query.eq('company_id', currentProfile.company_id);
    }

    var result = await query;

    if (result.error) throw result.error;

    employees = result.data || [];

    updateStats();
    renderEmployees();
  }

  async function initialize() {
    db = window.StayFlowSupabase;

    if (!db) {
      showNotice(
        'Supabase connection was not found. Please refresh the page.',
        'error'
      );
      return;
    }

    var authResult = await db.auth.getUser();

    if (authResult.error || !authResult.data.user) {
      showNotice('Please log in again.', 'error');
      return;
    }

    var profileResult = await db
      .from('profiles')
      .select('id, company_id, role, is_active, is_super_admin')
      .eq('id', authResult.data.user.id)
      .maybeSingle();

    if (profileResult.error) throw profileResult.error;

    currentProfile = profileResult.data;

    if (!currentProfile || !currentProfile.is_active) {
      showNotice('Your account is inactive or unavailable.', 'error');
      return;
    }

    var allowed =
      currentProfile.is_super_admin === true ||
      ['owner', 'admin'].includes(currentProfile.role);

    if (!allowed) {
      showNotice('You are not allowed to manage employees.', 'error');
      return;
    }

    if (currentProfile.is_super_admin) {
      addCompanyField();
      await loadCompanies();
    }

    await loadEmployees();
  }

  window.sfOpenEmployeeModal = function () {
    if (!modal) return;

    hideNotice();
    modal.classList.add('open');

    var nameInput = document.getElementById('sf-employee-name');

    if (nameInput) {
      setTimeout(function () {
        nameInput.focus();
      }, 100);
    }
  };

  window.sfCloseEmployeeModal = function () {
    if (!modal) return;

    modal.classList.remove('open');

    if (form) form.reset();
    hideNotice();
  };

  if (modal) {
    modal.addEventListener('click', function (event) {
      if (event.target === modal) {
        window.sfCloseEmployeeModal();
      }
    });
  }

  document.addEventListener('keydown', function (event) {
    if (
      event.key === 'Escape' &&
      modal &&
      modal.classList.contains('open')
    ) {
      window.sfCloseEmployeeModal();
    }
  });

  if (form) {
    form.addEventListener('submit', async function (event) {
      event.preventDefault();

      if (!db || !currentProfile) {
        showNotice('System is not ready. Refresh the page.', 'error');
        return;
      }

      var fullName = getValue('sf-employee-name');
      var email = getValue('sf-employee-email').toLowerCase();
      var password = document.getElementById('sf-employee-password').value;
      var phone = getValue('sf-employee-phone');
      var department = getValue('sf-employee-department');
      var jobTitle = getValue('sf-employee-job-title');

      if (!fullName || !email || !password) {
        showNotice('Please complete all required fields.', 'error');
        return;
      }

      if (password.length < 8) {
        showNotice('Password must be at least 8 characters.', 'error');
        return;
      }

      var body = {
        full_name: fullName,
        email: email,
        password: password,
        phone: phone,
        department: department,
        job_title: jobTitle
      };

      if (currentProfile.is_super_admin) {
        body.company_id = companySelect ? companySelect.value : '';

        if (!body.company_id) {
          showNotice('Please select a company.', 'error');
          return;
        }
      }

      saveButton.disabled = true;
      saveButton.textContent = 'Creating...';

      try {
        var result = await db.functions.invoke('create-employee', {
          body: body
        });

        if (result.error) {
          var message = result.error.message || 'Could not create employee.';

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

        showNotice('Employee created successfully.', 'success');

        await loadEmployees();

        if (form) form.reset();

        if (companySelect) companySelect.value = '';

        setTimeout(function () {
          window.sfCloseEmployeeModal();
        }, 1200);

      } catch (error) {
        console.error('Create employee error:', error);
        showNotice(error.message || 'An unexpected error occurred.', 'error');

      } finally {
        saveButton.disabled = false;
        saveButton.textContent = 'Create Employee';
      }
    });
  }

  var searchInput = document.getElementById('sf-employee-search');

  if (searchInput) {
    searchInput.addEventListener('input', renderEmployees);
  }

  initialize().catch(function (error) {
    console.error('Employees initialization error:', error);
    showNotice(error.message || 'Could not load employees.', 'error');
  });

})();
