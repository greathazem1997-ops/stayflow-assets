
(function () {
  'use strict';

  var root = document.getElementById('sf-dashboard');
  if (!root || root.dataset.initialized === '1') return;
  root.dataset.initialized = '1';

  var db = null;
  var profile = null;
  var properties = [];

  var selector = document.getElementById('sf-dashboard-property');
  var mobileButton = document.getElementById('sf-mobile-menu-btn');
  var sidebar = document.getElementById('sf-sidebar');

  function showNotice(message) {
    var box = document.getElementById('sf-dashboard-notice');
    if (!box) return;

    box.textContent = message;
    box.style.display = 'block';
  }

  function hideNotice() {
    var box = document.getElementById('sf-dashboard-notice');
    if (box) box.style.display = 'none';
  }

  function setValue(id, value) {
    var element = document.getElementById(id);
    if (element) element.textContent = value;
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

  function waitForStayFlowReady(timeoutMs) {
    return new Promise(function (resolve, reject) {
      var attempts = 0;
      var maxAttempts = Math.ceil(timeoutMs / 100);

      var timer = setInterval(function () {
        attempts++;

        if (window.StayFlowReady) {
          clearInterval(timer);

          Promise.resolve(window.StayFlowReady)
            .then(function (client) {
              var connection = client || window.StayFlowSupabase;

              if (!connection) {
                reject(new Error('Supabase client was not initialized.'));
                return;
              }

              resolve(connection);
            })
            .catch(reject);

        } else if (attempts >= maxAttempts) {
          clearInterval(timer);
          reject(new Error('StayFlow authentication did not finish loading.'));
        }
      }, 100);
    });
  }

  function getSelectedProperties() {
    var selectedId = selector ? selector.value : 'all';

    if (selectedId === 'all') {
      return properties;
    }

    return properties.filter(function (property) {
      return String(property.id) === String(selectedId);
    });
  }

  function updateOverview(data) {
    var total = data.length;

    var active = data.filter(function (p) {
      return p.status === 'Active';
    }).length;

    var inactive = data.filter(function (p) {
      return p.status === 'Inactive';
    }).length;

    var maintenance = data.filter(function (p) {
      return p.status === 'Maintenance';
    }).length;

    setValue('sf-dash-total', total);
    setValue('sf-dash-active', active);

    setValue(
      'sf-dash-apartments',
      data.filter(function (p) {
        return p.property_type === 'Apartment';
      }).length
    );

    setValue(
      'sf-dash-villas',
      data.filter(function (p) {
        return p.property_type === 'Villa';
      }).length
    );

    setValue('sf-dash-inactive', inactive);
    setValue('sf-dash-maintenance', maintenance);

    setValue('sf-overview-active', active);
    setValue('sf-overview-inactive', inactive);
    setValue('sf-overview-maintenance', maintenance);

    function percentage(value) {
      return total ? (value / total) * 100 : 0;
    }

    var activeBar = document.getElementById('sf-bar-active');
    var inactiveBar = document.getElementById('sf-bar-inactive');
    var maintenanceBar = document.getElementById('sf-bar-maintenance');

    if (activeBar) activeBar.style.width = percentage(active) + '%';
    if (inactiveBar) inactiveBar.style.width = percentage(inactive) + '%';
    if (maintenanceBar) maintenanceBar.style.width = percentage(maintenance) + '%';
  }

  function updateDashboard() {
    var selectedProperties = getSelectedProperties();
    updateOverview(selectedProperties);
  }

  function populateSelector() {
    if (!selector) return;

    var options = '<option value="all">All Properties</option>';

    if (!properties.length) {
      options += '<option value="" disabled>No properties found</option>';
    }

    properties.forEach(function (property) {
      var details = [
        property.property_group,
        property.building,
        property.apartment
      ].filter(Boolean).join(' - ');

      var label = property.property_name;

      if (details) {
        label += ' (' + details + ')';
      }

      options +=
        '<option value="' + escapeHTML(property.id) + '">' +
        escapeHTML(label) +
        '</option>';
    });

    selector.innerHTML = options;
    selector.value = 'all';
  }

  async function loadProperties() {
    var result = await db
      .from('properties')
      .select(
        'id, company_id, property_name, property_type, location, property_group, building, apartment, status, created_at'
      )
      .eq('company_id', profile.company_id)
      .order('created_at', { ascending: false });

    if (result.error) throw result.error;

    properties = result.data || [];

    populateSelector();
    updateDashboard();
    hideNotice();
  }

  function bindEvents() {
    if (selector) {
      selector.addEventListener('change', function () {
        updateDashboard();
      });
    }

    if (mobileButton && sidebar) {
      mobileButton.addEventListener('click', function () {
        sidebar.classList.toggle('sf-sidebar-open');
      });
    }

    if (sidebar) {
      sidebar.querySelectorAll('a[href^="/"]').forEach(function (link) {
        link.addEventListener('click', function () {
          sidebar.classList.remove('sf-sidebar-open');
        });
      });
    }
  }

  async function initialize() {
    try {
      db = await waitForStayFlowReady(15000);

      var sessionResult = await db.auth.getSession();

      if (sessionResult.error) throw sessionResult.error;

      var session = sessionResult.data && sessionResult.data.session;

      if (!session) {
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

      if (
        !profile ||
        profile.is_active !== true ||
        !profile.company_id ||
        ['owner', 'admin', 'employee'].indexOf(profile.role) === -1
      ) {
        window.location.replace('/login');
        return;
      }

      bindEvents();
      await loadProperties();

    } catch (error) {
      console.error('StayFlow Dashboard Error:', error);

      showNotice(
        'Could not load dashboard data: ' +
        (error.message || 'Unknown error') +
        ' Please refresh the page.'
      );
    }
  }

  initialize();

})();
