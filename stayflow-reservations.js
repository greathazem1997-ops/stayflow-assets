
(function () {
  'use strict';

  var root = document.getElementById('sf-reservations');
  if (!root || root.dataset.initialized === '1') return;
  root.dataset.initialized = '1';

  var db = null;
  var profile = null;
  var reservations = [];
  var properties = [];
  var guests = [];

  var tableBody = document.getElementById('sf-res-tbody');
  var searchInput = document.getElementById('sf-res-search');
  var statusFilter = document.getElementById('sf-res-status-filter');
  var propertyFilter = document.getElementById('sf-res-property-filter');

  function showNotice(message) {
    var box = document.getElementById('sf-res-notice');
    if (!box) return;
    box.textContent = message;
    box.style.display = 'block';
  }

  function hideNotice() {
    var box = document.getElementById('sf-res-notice');
    if (box) box.style.display = 'none';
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

  function formatDate(value) {
    if (!value) return '—';

    var parts = value.split('-');
    if (parts.length !== 3) return value;

    return parts[2] + '/' + parts[1] + '/' + parts[0];
  }

  function formatMoney(value, currency) {
    var amount = Number(value || 0);

    return new Intl.NumberFormat('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(amount) + ' ' + (currency || 'EGP');
  }

  function getStatusClass(status) {
    var classes = {
      'Confirmed': 'sf-status-confirmed',
      'Pending': 'sf-status-pending',
      'Checked In': 'sf-status-checkedin',
      'Checked Out': 'sf-status-checkedout',
      'Cancelled': 'sf-status-cancelled',
      'No Show': 'sf-status-cancelled'
    };

    return classes[status] || 'sf-status-pending';
  }

  function getPropertyName(id) {
    var property = properties.find(function (p) {
      return String(p.id) === String(id);
    });

    return property ? property.property_name : 'Unknown Property';
  }

  function getGuest(id) {
    return guests.find(function (g) {
      return String(g.id) === String(id);
    });
  }

  function getFilteredReservations() {
    var search = searchInput ? searchInput.value.trim().toLowerCase() : '';
    var status = statusFilter ? statusFilter.value : 'all';
    var propertyId = propertyFilter ? propertyFilter.value : 'all';

    return reservations.filter(function (reservation) {
      var guest = getGuest(reservation.guest_id);
      var guestName = guest ? guest.full_name : '';

      var matchesSearch =
        !search ||
        guestName.toLowerCase().includes(search) ||
        getPropertyName(reservation.property_id).toLowerCase().includes(search) ||
        String(reservation.booking_source || '').toLowerCase().includes(search);

      var matchesStatus =
        status === 'all' || reservation.reservation_status === status;

      var matchesProperty =
        propertyId === 'all' ||
        String(reservation.property_id) === String(propertyId);

      return matchesSearch && matchesStatus && matchesProperty;
    });
  }

  function renderStats() {
    var total = reservations.length;

    var confirmed = reservations.filter(function (r) {
      return r.reservation_status === 'Confirmed';
    }).length;

    var checkedIn = reservations.filter(function (r) {
      return r.reservation_status === 'Checked In';
    }).length;

    var pending = reservations.filter(function (r) {
      return r.reservation_status === 'Pending';
    }).length;

    var ids = {
      'sf-res-stat-total': total,
      'sf-res-stat-confirmed': confirmed,
      'sf-res-stat-checkedin': checkedIn,
      'sf-res-stat-pending': pending
    };

    Object.keys(ids).forEach(function (id) {
      var element = document.getElementById(id);
      if (element) element.textContent = ids[id];
    });
  }

  function renderTable() {
    if (!tableBody) return;

    var filtered = getFilteredReservations();

    if (!filtered.length) {
      tableBody.innerHTML =
        '<tr><td colspan="8" class="sf-res-empty">' +
        (reservations.length
          ? 'No reservations match your filters.'
          : 'No reservations found yet.') +
        '</td></tr>';
      return;
    }

    tableBody.innerHTML = filtered.map(function (reservation) {
      var guest = getGuest(reservation.guest_id);
      var guestName = guest ? guest.full_name : 'Unknown Guest';
      var guestPhone = guest ? guest.phone : '';

      return '<tr>' +
        '<td>' +
          '<span class="sf-res-guest-name">' +
            escapeHTML(guestName) +
          '</span>' +
          '<span class="sf-res-subtext">' +
            escapeHTML(guestPhone) +
          '</span>' +
        '</td>' +
        '<td>' + escapeHTML(getPropertyName(reservation.property_id)) + '</td>' +
        '<td>' + formatDate(reservation.check_in) + '</td>' +
        '<td>' + formatDate(reservation.check_out) + '</td>' +
        '<td>' + escapeHTML(reservation.booking_source) + '</td>' +
        '<td>' + formatMoney(reservation.total_amount, reservation.currency) + '</td>' +
        '<td><span class="sf-res-status ' +
          getStatusClass(reservation.reservation_status) + '">' +
          escapeHTML(reservation.reservation_status) +
        '</span></td>' +
        '<td>' + escapeHTML(reservation.payment_status) + '</td>' +
      '</tr>';
    }).join('');
  }

  function populatePropertyFilter() {
    if (!propertyFilter) return;

    var options = '<option value="all">All Properties</option>';

    properties.forEach(function (property) {
      options += '<option value="' + escapeHTML(property.id) + '">' +
        escapeHTML(property.property_name) +
      '</option>';
    });

    propertyFilter.innerHTML = options;
  }

  async function loadProperties() {
    var result = await db
      .from('properties')
      .select('id, property_name')
      .eq('company_id', profile.company_id)
      .order('created_at', { ascending: false });

    if (result.error) throw result.error;

    properties = result.data || [];
    populatePropertyFilter();
  }

  async function loadGuests() {
    var result = await db
      .from('guests')
      .select('id, full_name, phone')
      .eq('company_id', profile.company_id)
      .order('created_at', { ascending: false });

    if (result.error) throw result.error;

    guests = result.data || [];
  }

  async function loadReservations() {
    var result = await db
      .from('reservations')
      .select(
        'id, company_id, property_id, guest_id, check_in, check_out, ' +
        'adults, children, reservation_status, booking_source, ' +
        'total_amount, paid_amount, currency, payment_status, created_at'
      )
      .eq('company_id', profile.company_id)
      .order('created_at', { ascending: false });

    if (result.error) throw result.error;

    reservations = result.data || [];

    renderStats();
    renderTable();
    hideNotice();
  }

  function bindEvents() {
    if (searchInput) {
      searchInput.addEventListener('input', renderTable);
    }

    if (statusFilter) {
      statusFilter.addEventListener('change', renderTable);
    }

    if (propertyFilter) {
      propertyFilter.addEventListener('change', renderTable);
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

      if (!profile || profile.is_active !== true || !profile.company_id ||
          ['owner', 'admin', 'employee'].indexOf(profile.role) === -1) {
        window.location.replace('/login');
        return;
      }

      bindEvents();

      await loadProperties();
      await loadGuests();
      await loadReservations();

    } catch (error) {
      console.error('StayFlow Reservations Error:', error);

      showNotice(
        'Could not load reservations: ' +
        (error.message || 'Unknown error') +
        '. Please refresh the page.'
      );
    }
  }

  initialize();
})();
