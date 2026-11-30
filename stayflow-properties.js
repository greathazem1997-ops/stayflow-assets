
(function () {
  'use strict';

  var root = document.getElementById('sf-properties');
  if (!root || root.dataset.dbInitialized === '1') return;
  root.dataset.dbInitialized = '1';

  var db = null;
  var profile = null;
  var properties = [];
  var editingId = null;
  var isSaving = false;

  var saveButton = document.getElementById('sf-save-button');
  var rows = document.getElementById('sf-property-rows');

  function get(id) {
    return root.querySelector('#' + id) || document.getElementById(id);
  }

  function notice(message, type, target) {
    var box = get(target || 'sf-page-notice');
    if (!box) {
      alert(message);
      return;
    }

    box.textContent = message;
    box.className = 'sf-notice ' + (type || '');
    box.style.display = 'block';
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
          reject(new Error('Supabase client did not load. Refresh the page.'));
        }
      }, 100);
    });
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

  function updateStats() {
    var count = function (status) {
      return properties.filter(function (p) {
        return p.status === status;
      }).length;
    };

    var set = function (id, value) {
      var el = get(id);
      if (el) el.textContent = value;
    };

    set('sf-total-units', properties.length);

    set('sf-apartments', properties.filter(function (p) {
      return p.property_type === 'Apartment';
    }).length);

    set('sf-villas', properties.filter(function (p) {
      return p.property_type === 'Villa';
    }).length);

    set('sf-active', count('Active'));
    set('sf-inactive', count('Inactive'));
    set('sf-maintenance', count('Maintenance'));
  }

  function renderProperties() {
    var search = get('sf-search');
    var filter = get('sf-filter');

    var q = search ? search.value.toLowerCase().trim() : '';
    var type = filter ? filter.value : '';

    var filtered = properties.filter(function (p) {
      var searchable = [
        p.property_name,
        p.property_type,
        p.location,
        p.property_group,
        p.building,
        p.apartment,
        p.status
      ].join(' ').toLowerCase();

      return searchable.indexOf(q) !== -1 &&
        (!type || p.property_type === type);
    });

    updateStats();

    if (!rows) return;

    if (!filtered.length) {
      rows.innerHTML =
        '<tr><td colspan="8"><div class="sf-empty">' +
        '<strong>No units found</strong>' +
        (properties.length ? 'Try another search or filter.' :
          'Add your first unit to start managing your portfolio.') +
        '</div></td></tr>';
      return;
    }

    rows.innerHTML = filtered.map(function (p) {
      var statusClass = p.status === 'Active' ? 'active' :
        (p.status === 'Maintenance' ? 'maintenance' : 'inactive');

      return '<tr>' +
        '<td><span class="sf-property-name">' + escapeHTML(p.property_name) + '</span></td>' +
        '<td>' + escapeHTML(p.property_type) + '</td>' +
        '<td>' + escapeHTML(p.location) + '</td>' +
        '<td>' + escapeHTML(p.property_group) + '</td>' +
        '<td>' + escapeHTML(p.building) + '</td>' +
        '<td>' + escapeHTML(p.apartment) + '</td>' +
        '<td><span class="sf-tag sf-status-' + statusClass + '">' +
        escapeHTML(p.status) + '</span></td>' +
        '<td class="sf-actions">' +
        '<button type="button" class="sf-edit-btn" data-action="edit" data-id="' +
        escapeHTML(p.id) + '">Edit</button> ' +
        '<button type="button" class="sf-delete-btn" data-action="delete" data-id="' +
        escapeHTML(p.id) + '">Delete</button>' +
        '</td></tr>';
    }).join('');
  }

  async function loadProperties() {
    var result = await db
      .from('properties')
      .select('id, property_name, property_type, location, property_group, building, apartment, status, created_at')
      .order('created_at', { ascending: false });

    if (result.error) throw result.error;

    properties = result.data || [];
    renderProperties();

    var box = get('sf-page-notice');
    if (box) box.style.display = 'none';
  }

  function resetForm() {
    var form = get('sf-property-form');

    if (form) form.reset();

    editingId = null;
    isSaving = false;

    var title = root.querySelector('#sf-add-modal .sf-modal-header h2');

    if (title) title.textContent = 'Add New Property';

    if (saveButton) {
      saveButton.disabled = false;
      saveButton.textContent = 'Add Property';
    }

    var status = get('sf-status');
    if (status) status.value = 'Active';
  }

  window.sfOpenModal = function () {
    resetForm();

    var modal = get('sf-add-modal');
    var box = get('sf-notice');

    if (box) box.style.display = 'none';
    if (modal) modal.classList.add('open');
  };

  window.sfCloseModal = function () {
    var modal = get('sf-add-modal');

    if (modal) modal.classList.remove('open');

    resetForm();

    var box = get('sf-notice');
    if (box) box.style.display = 'none';
  };

  async function editProperty(id) {
    var p = properties.find(function (item) {
      return String(item.id) === String(id);
    });

    if (!p) return;

    editingId = id;

    get('sf-name').value = p.property_name || '';
    get('sf-type').value = p.property_type || '';
    get('sf-location').value = p.location || '';
    get('sf-group').value = p.property_group || '';
    get('sf-building').value = p.building || '';
    get('sf-apartment').value = p.apartment || '';
    get('sf-status').value = p.status || 'Active';

    var title = root.querySelector('#sf-add-modal .sf-modal-header h2');

    if (title) title.textContent = 'Edit Property';

    if (saveButton) saveButton.textContent = 'Save Changes';

    var box = get('sf-notice');
    if (box) box.style.display = 'none';

    get('sf-add-modal').classList.add('open');
  }

  async function deleteProperty(id) {
    var p = properties.find(function (item) {
      return String(item.id) === String(id);
    });

    if (!p) return;

    if (!confirm('Are you sure you want to delete "' + p.property_name + '"?')) {
      return;
    }

    try {
      var result = await db
        .from('properties')
        .delete()
        .eq('id', id);

      if (result.error) throw result.error;

      await loadProperties();

      notice('Property deleted successfully.', 'success');

    } catch (error) {
      notice('Could not delete property: ' + (error.message || 'Unknown error'), 'error');
    }
  }

  async function saveProperty() {
    if (isSaving) return;

    if (!db || !profile || !profile.company_id) {
      notice('Database connection is not ready. Refresh the page.', 'error', 'sf-notice');
      return;
    }

    var name = get('sf-name');
    var type = get('sf-type');
    var location = get('sf-location');
    var group = get('sf-group');
    var building = get('sf-building');
    var apartment = get('sf-apartment');
    var status = get('sf-status');

    if (!name || !type || !location || !group ||
        !building || !apartment || !status) {
      notice('Some form fields are missing from the page. Please check the HTML.', 'error', 'sf-notice');
      return;
    }

    var property = {
      company_id: profile.company_id,
      property_name: name.value.trim(),
      property_type: type.value,
      location: location.value.trim(),
      property_group: group.value.trim(),
      building: building.value.trim(),
      apartment: apartment.value.trim(),
      status: status.value
    };

    if (!property.property_name || !property.property_type ||
        !property.location || !property.property_group ||
        !property.building || !property.apartment) {
      notice('Please complete all required fields.', 'error', 'sf-notice');
      return;
    }

    isSaving = true;

    if (saveButton) {
      saveButton.disabled = true;
      saveButton.textContent = editingId ? 'Saving...' : 'Adding...';
    }

    var wasEditing = !!editingId;

    try {
      var result;

      if (wasEditing) {
        result = await db
          .from('properties')
          .update(property)
          .eq('id', editingId);
      } else {
        result = await db
          .from('properties')
          .insert(property);
      }

      if (result.error) throw result.error;

      await loadProperties();

      window.sfCloseModal();

      notice(
        wasEditing ? 'Property updated successfully.' : 'Property added successfully.',
        'success'
      );

    } catch (error) {
      notice(
        'Could not save property: ' + (error.message || 'Unknown error'),
        'error',
        'sf-notice'
      );

    } finally {
      isSaving = false;

      if (saveButton) {
        saveButton.disabled = false;
        saveButton.textContent = editingId ? 'Save Changes' : 'Add Property';
      }
    }
  }

  if (saveButton) {
    saveButton.addEventListener('click', function (event) {
      event.preventDefault();
      saveProperty();
    });
  }

  if (rows) {
    rows.addEventListener('click', function (event) {
      var button = event.target.closest('button[data-action]');
      if (!button) return;

      var id = button.getAttribute('data-id');
      var action = button.getAttribute('data-action');

      if (action === 'edit') editProperty(id);
      if (action === 'delete') deleteProperty(id);
    });
  }

  var searchInput = get('sf-search');
  var filterInput = get('sf-filter');

  if (searchInput) {
    searchInput.addEventListener('input', renderProperties);
  }

  if (filterInput) {
    filterInput.addEventListener('change', renderProperties);
  }

  async function initialize() {
    try {
      db = await waitForSupabase();

      var sessionResult = await db.auth.getSession();
      var session = sessionResult.data && sessionResult.data.session;

      if (sessionResult.error || !session) {
        window.location.replace('/login');
        return;
      }

      var profileResult = await db
        .from('profiles')
        .select('company_id, role, is_active')
        .eq('id', session.user.id)
        .maybeSingle();

      if (profileResult.error) throw profileResult.error;

      profile = profileResult.data;

      if (!profile || !profile.is_active || !profile.company_id ||
          ['owner', 'admin', 'employee'].indexOf(profile.role) === -1) {
        await db.auth.signOut();
        window.location.replace('/login');
        return;
      }

      await loadProperties();

    } catch (error) {
      notice('Could not load properties: ' + (error.message || 'Unknown error'), 'error');
    }
  }

  initialize();

})();
