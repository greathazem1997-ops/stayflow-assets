
(function () {
  'use strict';

  var root = document.getElementById('sf-properties');

  if (!root || root.dataset.dbInitialized === '1') return;
  root.dataset.dbInitialized = '1';

  var db = null;
  var profile = null;
  var properties = [];

  var form = document.getElementById('sf-property-form');
  var saveButton = document.getElementById('sf-save-button');

  function notice(message, type, target) {
    var box = document.getElementById(target || 'sf-page-notice');
    if (!box) {
      alert(message);
      return;
    }

    box.textContent = message;
    box.className = 'sf-notice' + (type ? ' ' + type : '');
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
    document.getElementById('sf-total-units').textContent = properties.length;

    document.getElementById('sf-apartments').textContent =
      properties.filter(function (p) {
        return p.property_type === 'Apartment';
      }).length;

    document.getElementById('sf-villas').textContent =
      properties.filter(function (p) {
        return p.property_type === 'Villa';
      }).length;

    document.getElementById('sf-active').textContent =
      properties.filter(function (p) {
        return p.status === 'Active';
      }).length;
  }

  function renderProperties() {
    var search = document.getElementById('sf-search');
    var filter = document.getElementById('sf-filter');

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

    var rows = document.getElementById('sf-property-rows');

    if (!filtered.length) {
      rows.innerHTML =
        '<tr><td colspan="7"><div class="sf-empty">' +
        '<strong>No units found</strong>' +
        (properties.length ? 'Try another search or filter.' :
          'Add your first unit to start managing your portfolio.') +
        '</div></td></tr>';
      return;
    }

    rows.innerHTML = filtered.map(function (p) {
      return '<tr>' +
        '<td><span class="sf-property-name">' + escapeHTML(p.property_name) + '</span></td>' +
        '<td>' + escapeHTML(p.property_type) + '</td>' +
        '<td>' + escapeHTML(p.location) + '</td>' +
        '<td>' + escapeHTML(p.property_group) + '</td>' +
        '<td>' + escapeHTML(p.building) + '</td>' +
        '<td>' + escapeHTML(p.apartment) + '</td>' +
        '<td><span class="sf-tag">' + escapeHTML(p.status) + '</span></td>' +
        '</tr>';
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

    var box = document.getElementById('sf-page-notice');
    if (box) box.style.display = 'none';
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

  window.sfOpenModal = function () {
    var modal = document.getElementById('sf-add-modal');
    var box = document.getElementById('sf-notice');

    if (box) box.style.display = 'none';
    if (modal) modal.classList.add('open');
  };

  window.sfCloseModal = function () {
    var modal = document.getElementById('sf-add-modal');
    var box = document.getElementById('sf-notice');

    if (modal) modal.classList.remove('open');
    if (box) box.style.display = 'none';
  };

  window.sfRender = renderProperties;

  if (form) {
    form.addEventListener('submit', async function (event) {
      event.preventDefault();

      if (!db || !profile || !profile.company_id) {
        notice('Database connection is not ready. Refresh the page.', 'error', 'sf-notice');
        return;
      }

      var property = {
        company_id: profile.company_id,
        property_name: document.getElementById('sf-name').value.trim(),
        property_type: document.getElementById('sf-type').value,
        location: document.getElementById('sf-location').value.trim(),
        property_group: document.getElementById('sf-group').value.trim(),
        building: document.getElementById('sf-building').value.trim(),
        apartment: document.getElementById('sf-apartment').value.trim(),
        status: document.getElementById('sf-status').value
      };

      if (!property.property_name || !property.property_type ||
          !property.location || !property.property_group ||
          !property.building || !property.apartment) {
        notice('Please complete all required fields.', 'error', 'sf-notice');
        return;
      }

      if (saveButton) {
        saveButton.disabled = true;
        saveButton.textContent = 'Saving...';
      }

      try {
        var result = await db
          .from('properties')
          .insert(property)
          .select()
          .single();

        if (result.error) throw result.error;

        form.reset();
        document.getElementById('sf-status').value = 'Active';

        window.sfCloseModal();

        await loadProperties();
        notice('Property added successfully.', 'success');

      } catch (error) {
        notice('Could not save property: ' + (error.message || 'Unknown error'), 'error', 'sf-notice');
      } finally {
        if (saveButton) {
          saveButton.disabled = false;
          saveButton.textContent = 'Add Property';
        }
      }
    });
  }

  var searchInput = document.getElementById('sf-search');
  var filterInput = document.getElementById('sf-filter');

  if (searchInput) searchInput.addEventListener('input', renderProperties);
  if (filterInput) filterInput.addEventListener('change', renderProperties);

  initialize();
})();
