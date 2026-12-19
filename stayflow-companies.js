
(function () {
  'use strict';

  // Define modal handlers before initialization guards for Ucoz inline onclick.
  window.sfOpenCompanyModal = function () {
    var modal = document.getElementById('sf-company-modal');
    if (!modal) return;
    ['sf-company-name', 'sf-company-email', 'sf-company-phone', 'sf-company-address', 'sf-company-logo'].forEach(function (id) {
      var field = document.getElementById(id);
      if (field) field.value = '';
    });
    var title = document.getElementById('sf-company-modal-title');
    var save = document.getElementById('sf-company-save');
    if (title) title.textContent = 'Add New Company';
    if (save) { save.textContent = 'Add Company'; save.disabled = false; }
    modal.classList.add('open');
  };

  window.sfCloseCompanyModal = function () {
    var modal = document.getElementById('sf-company-modal');
    if (modal) modal.classList.remove('open');
    ['sf-company-name', 'sf-company-email', 'sf-company-phone', 'sf-company-address', 'sf-company-logo'].forEach(function (id) {
      var field = document.getElementById(id);
      if (field) field.value = '';
    });
    var title = document.getElementById('sf-company-modal-title');
    var save = document.getElementById('sf-company-save');
    if (title) title.textContent = 'Add New Company';
    if (save) { save.textContent = 'Add Company'; save.disabled = false; }
  };

  var root = document.getElementById('sf-companies');
  if (!root || root.dataset.initialized === '1') return;
  root.dataset.initialized = '1';

  var db = null;
  var companies = [];
  var editingId = null;

  var rows = null;
  var saveButton = null;
  var eventsBound = false;

  function waitForPageElements() {
    return new Promise(function (resolve, reject) {
      var attempts = 0;
      var timer = setInterval(function () {
        attempts++;

        rows = document.getElementById('sf-company-rows');
        saveButton = document.getElementById('sf-company-save');

        if (rows && saveButton) {
          clearInterval(timer);
          resolve();
        } else if (attempts >= 100) {
          clearInterval(timer);
          reject(new Error('Companies page elements did not load. Refresh the page.'));
        }
      }, 100);
    });
  }

  function notice(message, type) {
    var box = document.getElementById('sf-company-notice');
    if (!box) return;

    box.textContent = message;
    box.className = 'sf-notice ' + (type || '');
    box.style.display = 'block';
  }

  function escapeHTML(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
      }[c];
    });
  }

  function waitForSupabase() {
    return new Promise(function (resolve, reject) {
      var attempts = 0;

      var timer = setInterval(function () {
        attempts++;

        if (window.StayFlowSupabase) {
          clearInterval(timer);
          resolve(window.StayFlowSupabase);
        } else if (attempts >= 100) {
          clearInterval(timer);
          reject(new Error('Supabase client not loaded. Refresh the page.'));
        }
      }, 100);
    });
  }

  async function verifyAdmin() {
    var sessionResult = await db.auth.getSession();
    var session = sessionResult.data && sessionResult.data.session;

    if (sessionResult.error || !session) {
      window.location.replace('/login');
      return false;
    }

    var result = await db
      .from('profiles')
      .select('is_active, is_super_admin')
      .eq('id', session.user.id)
      .maybeSingle();

    if (result.error) throw result.error;

    if (
      !result.data ||
      result.data.is_active !== true ||
      result.data.is_super_admin !== true
    ) {
      window.location.replace('/dashboard');
      return false;
    }

    return true;
  }

  function updateStats() {
    var active = companies.filter(function (c) {
      return c.is_active === true;
    }).length;

    document.getElementById('sf-comp-total').textContent = companies.length;
    document.getElementById('sf-comp-active').textContent = active;
    document.getElementById('sf-comp-inactive').textContent =
      companies.length - active;
  }

  function renderCompanies() {
    var search = document.getElementById('sf-company-search');
    var q = search ? search.value.toLowerCase().trim() : '';

    var filtered = companies.filter(function (c) {
      var value = [
        c.name, c.email, c.phone, c.address
      ].join(' ').toLowerCase();

      return value.indexOf(q) !== -1;
    });

    updateStats();

    if (!filtered.length) {
      rows.innerHTML =
        '<tr><td colspan="6"><div class="sf-empty">' +
        (companies.length ? 'No matching companies found.' :
          'No companies found. Add your first company.') +
        '</div></td></tr>';
      return;
    }

    rows.innerHTML = filtered.map(function (c) {
      var active = c.is_active === true;

      return '<tr>' +
        '<td><span class="sf-company-name">' +
        escapeHTML(c.name) + '</span></td>' +
        '<td>' + escapeHTML(c.email || '—') + '</td>' +
        '<td>' + escapeHTML(c.phone || '—') + '</td>' +
        '<td>' + escapeHTML(c.address || '—') + '</td>' +
        '<td><span class="sf-status ' +
        (active ? 'sf-active' : 'sf-inactive') + '">' +
        (active ? 'Active' : 'Inactive') + '</span></td>' +
        '<td>' +
        '<button type="button" class="sf-edit-btn" data-action="edit" data-id="' +
        escapeHTML(c.id) + '">Edit</button>' +
        '<button type="button" class="sf-toggle-btn" data-action="toggle" data-id="' +
        escapeHTML(c.id) + '">' +
        (active ? 'Deactivate' : 'Activate') +
        '</button></td></tr>';
    }).join('');
  }

  async function loadCompanies() {
    var result = await db
      .from('companies')
      .select('id, name, email, phone, address, logo_url, is_active, created_at')
      .order('created_at', { ascending: false });

    if (result.error) throw result.error;

    companies = result.data || [];
    renderCompanies();
  }

  function resetForm() {
    ['sf-company-name', 'sf-company-email', 'sf-company-phone', 'sf-company-address', 'sf-company-logo'].forEach(function (id) {
      var field = document.getElementById(id);
      if (field) field.value = '';
    });
    editingId = null;

    document.getElementById('sf-company-modal-title').textContent =
      'Add New Company';

    saveButton.textContent = 'Add Company';
    saveButton.disabled = false;
  }

  function editCompany(id) {
    var c = companies.find(function (item) {
      return item.id === id;
    });

    if (!c) return;

    editingId = id;

    document.getElementById('sf-company-name').value = c.name || '';
    document.getElementById('sf-company-email').value = c.email || '';
    document.getElementById('sf-company-phone').value = c.phone || '';
    document.getElementById('sf-company-address').value = c.address || '';
    document.getElementById('sf-company-logo').value = c.logo_url || '';

    document.getElementById('sf-company-modal-title').textContent =
      'Edit Company';

    saveButton.textContent = 'Save Changes';

    document.getElementById('sf-company-modal').classList.add('open');
  }

  async function toggleCompany(id) {
    var c = companies.find(function (item) {
      return item.id === id;
    });

    if (!c) return;

    var nextStatus = !c.is_active;

    var action = nextStatus ? 'activate' : 'deactivate';

    if (!confirm('Are you sure you want to ' + action + ' ' + c.name + '?')) {
      return;
    }

    try {
      var result = await db
        .from('companies')
        .update({
          is_active: nextStatus,
          updated_at: new Date().toISOString()
        })
        .eq('id', id);

      if (result.error) throw result.error;

      await loadCompanies();

      notice(
        'Company ' + (nextStatus ? 'activated' : 'deactivated') +
        ' successfully.',
        'success'
      );

    } catch (error) {
      notice('Could not update company: ' + error.message, 'error');
    }
  }

  function bindEvents() {
    if (eventsBound) return;
    eventsBound = true;

    rows.addEventListener('click', function (event) {
      var button = event.target.closest('button[data-action]');
      if (!button) return;
  
      var id = button.getAttribute('data-id');
      var action = button.getAttribute('data-action');
  
      if (action === 'edit') editCompany(id);
      if (action === 'toggle') toggleCompany(id);
    });
  
    saveButton.addEventListener('click', async function (event) {
      event.preventDefault();
  
      var wasEditing = !!editingId;
  
      var company = {
        name: document.getElementById('sf-company-name').value.trim(),
        email: document.getElementById('sf-company-email').value.trim() || null,
        phone: document.getElementById('sf-company-phone').value.trim() || null,
        address: document.getElementById('sf-company-address').value.trim() || null,
        logo_url: document.getElementById('sf-company-logo').value.trim() || null,
        updated_at: new Date().toISOString()
      };
  
      if (!company.name) {
        notice('Company name is required.', 'error');
        return;
      }
  
      saveButton.disabled = true;
      saveButton.textContent = wasEditing ? 'Saving...' : 'Adding...';
  
      try {
        var result;
  
        if (wasEditing) {
          result = await db
            .from('companies')
            .update(company)
            .eq('id', editingId);
        } else {
          result = await db
            .from('companies')
            .insert(company);
        }
  
        if (result.error) throw result.error;
  
        window.sfCloseCompanyModal();
  
        await loadCompanies();
  
        notice(
          wasEditing ?
            'Company updated successfully.' :
            'Company added successfully.',
          'success'
        );
  
      } catch (error) {
        notice('Could not save company: ' + error.message, 'error');
        saveButton.disabled = false;
        saveButton.textContent = wasEditing ? 'Save Changes' : 'Add Company';
      }
    });
  
    var searchInput = document.getElementById('sf-company-search');
    if (searchInput) {
      searchInput.addEventListener('input', renderCompanies);
    }
  
  }

  async function initialize() {
    try {
      await waitForPageElements();
      bindEvents();
      db = await waitForSupabase();

      var allowed = await verifyAdmin();
      if (!allowed) return;

      await loadCompanies();

    } catch (error) {
      notice(
        'Could not load companies: ' + (error.message || 'Unknown error'),
        'error'
      );
    }
  }

  initialize();

})();
