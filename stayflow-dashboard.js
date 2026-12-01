
(function () {
  'use strict';

  var root = document.getElementById('sf-dashboard');
  if (!root || root.dataset.initialized === '1') return;
  root.dataset.initialized = '1';

  var db = null;
  var profile = null;
  var properties = [];
  var reservations = [];
  var guests = [];

  var selector = document.getElementById('sf-dashboard-property');

  /* ========================================
     HELPERS
  ======================================== */

  function setValue(id, value) {
    var element = document.getElementById(id);
    if (element) element.textContent = value;
  }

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

  function localDateString(date) {
    var y = date.getFullYear();
    var m = String(date.getMonth() + 1).padStart(2, '0');
    var d = String(date.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + d;
  }

  function getToday() {
    return localDateString(new Date());
  }

  function isExcludedReservation(reservation) {
    return ['Cancelled', 'No Show'].indexOf(
      reservation.reservation_status
    ) !== -1;
  }

  function moneyByCurrency(items, amountField) {
    var totals = {};

    items.forEach(function (item) {
      var currency = String(item.currency || 'Unspecified').toUpperCase();
      var amount = Number(item[amountField] || 0);

      if (!Number.isFinite(amount)) amount = 0;

      totals[currency] = (totals[currency] || 0) + amount;
    });

    var currencies = Object.keys(totals).filter(function (currency) {
      return totals[currency] !== 0;
    });

    if (!currencies.length) return '0';

    return currencies.map(function (currency) {
      return currency + ' ' + totals[currency].toLocaleString(
        'en-US',
        { minimumFractionDigits: 2, maximumFractionDigits: 2 }
      );
    }).join(' | ');
  }

  function moneyDifference(items) {
    var totals = {};

    items.forEach(function (item) {
      var currency = String(item.currency || 'Unspecified').toUpperCase();
      var total = Number(item.total_amount || 0);
      var paid = Number(item.paid_amount || 0);
      var remaining = Math.max(total - paid, 0);

      totals[currency] = (totals[currency] || 0) + remaining;
    });

    var currencies = Object.keys(totals).filter(function (currency) {
      return totals[currency] !== 0;
    });

    if (!currencies.length) return '0';

    return currencies.map(function (currency) {
      return currency + ' ' + totals[currency].toLocaleString(
        'en-US',
        { minimumFractionDigits: 2, maximumFractionDigits: 2 }
      );
    }).join(' | ');
  }

  function averageByCurrency(items) {
    var totals = {};
    var counts = {};

    items.forEach(function (item) {
      var currency = String(item.currency || 'Unspecified').toUpperCase();
      var amount = Number(item.total_amount || 0);

      if (!Number.isFinite(amount)) amount = 0;

      totals[currency] = (totals[currency] || 0) + amount;
      counts[currency] = (counts[currency] || 0) + 1;
    });

    var currencies = Object.keys(totals);

    if (!currencies.length) return '0';

    return currencies.map(function (currency) {
      var average = totals[currency] / counts[currency];

      return currency + ' ' + average.toLocaleString(
        'en-US',
        { minimumFractionDigits: 2, maximumFractionDigits: 2 }
      );
    }).join(' | ');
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


  /* ========================================
     PROPERTY FILTER
  ======================================== */

  function getSelectedPropertyId() {
    return selector ? selector.value : 'all';
  }

  function getSelectedProperties() {
    var selectedId = getSelectedPropertyId();

    if (selectedId === 'all') return properties;

    return properties.filter(function (property) {
      return String(property.id) === String(selectedId);
    });
  }

  function getSelectedReservations() {
    var selectedId = getSelectedPropertyId();

    if (selectedId === 'all') return reservations;

    return reservations.filter(function (reservation) {
      return String(reservation.property_id) === String(selectedId);
    });
  }

  function getSelectedGuests(selectedReservations) {
    if (getSelectedPropertyId() === 'all') {
      return guests;
    }

    var guestIds = {};

    selectedReservations.forEach(function (reservation) {
      if (reservation.guest_id) {
        guestIds[String(reservation.guest_id)] = true;
      }
    });

    return guests.filter(function (guest) {
      return !!guestIds[String(guest.id)];
    });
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

      var label = property.property_name || 'Unnamed Property';

      if (details) label += ' (' + details + ')';

      options += '<option value="' + escapeHTML(property.id) + '">' +
        escapeHTML(label) +
        '</option>';
    });

    selector.innerHTML = options;
    selector.value = 'all';
  }


  /* ========================================
     PROPERTY STATISTICS
  ======================================== */

  function updatePropertyStats(data, selectedReservations) {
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

    var apartments = data.filter(function (p) {
      return p.property_type === 'Apartment';
    });

    var villas = data.filter(function (p) {
      return p.property_type === 'Villa';
    });

    var today = getToday();

    var activeReservations = selectedReservations.filter(function (r) {
      return !isExcludedReservation(r) &&
        r.check_in &&
        r.check_out &&
        r.check_in <= today &&
        r.check_out > today;
    });

    var bookedPropertyIds = {};

    activeReservations.forEach(function (reservation) {
      if (reservation.property_id) {
        bookedPropertyIds[String(reservation.property_id)] = true;
      }
    });

    var bookedApartmentIds = {};

    activeReservations.forEach(function (reservation) {
      var property = properties.find(function (p) {
        return String(p.id) === String(reservation.property_id);
      });

      if (property && property.property_type === 'Apartment') {
        bookedApartmentIds[String(property.id)] = true;
      }
    });

    var bookedUnits = Object.keys(bookedPropertyIds).length;
    var bookedApartments = Object.keys(bookedApartmentIds).length;

    var occupancy = active
      ? (bookedUnits / active) * 100
      : 0;

    setValue('sf-dash-total', total);
    setValue('sf-dash-active', active);
    setValue('sf-dash-inactive', inactive);
    setValue('sf-dash-maintenance', maintenance);
    setValue('sf-dash-apartments', apartments.length);
    setValue('sf-dash-villas', villas.length);
    setValue('sf-dash-booked-apartments', bookedApartments);

    setValue('sf-dash-occupancy', occupancy.toFixed(1) + '%');
  }


  /* ========================================
     RESERVATION STATISTICS
  ======================================== */

  function updateReservationStats(data) {
    var statuses = {
      confirmed: 0,
      pending: 0,
      checkedin: 0,
      checkedout: 0,
      cancelled: 0,
      noshow: 0
    };

    data.forEach(function (reservation) {
      var status = reservation.reservation_status;

      if (status === 'Confirmed') statuses.confirmed++;
      if (status === 'Pending') statuses.pending++;
      if (status === 'Checked In') statuses.checkedin++;
      if (status === 'Checked Out') statuses.checkedout++;
      if (status === 'Cancelled') statuses.cancelled++;
      if (status === 'No Show') statuses.noshow++;
    });

    setValue('sf-dash-reservations', data.length);
    setValue('sf-dash-confirmed', statuses.confirmed);
    setValue('sf-dash-pending', statuses.pending);
    setValue('sf-dash-checkedin', statuses.checkedin);
    setValue('sf-dash-checkedout', statuses.checkedout);
    setValue('sf-dash-cancelled', statuses.cancelled);
    setValue('sf-dash-noshow', statuses.noshow);

    var today = getToday();

    var arrivals = data.filter(function (r) {
      return r.check_in === today && !isExcludedReservation(r);
    }).length;

    var departures = data.filter(function (r) {
      return r.check_out === today && !isExcludedReservation(r);
    }).length;

    setValue('sf-dash-arrivals', arrivals);
    setValue('sf-dash-departures', departures);

    var directBookings = data.filter(function (r) {
      var source = String(r.booking_source || '').toLowerCase();

      return source === 'direct' ||
        source === 'website' ||
        source === 'manual' ||
        source.indexOf('direct') !== -1;
    }).length;

    setValue('sf-dash-direct-bookings', directBookings);
  }


  /* ========================================
     FINANCIAL STATISTICS
  ======================================== */

  function updateFinancialStats(data) {
    setValue('sf-dash-income', moneyByCurrency(data, 'paid_amount'));
    setValue('sf-dash-outstanding', moneyDifference(data));
    setValue('sf-dash-average-booking', averageByCurrency(data));
  }


  /* ========================================
     GUEST STATISTICS
  ======================================== */

  function updateGuestStats(guestData, reservationData) {
    setValue('sf-dash-guests', guestData.length);

    var reservationCounts = {};

    reservationData.forEach(function (reservation) {
      if (!reservation.guest_id || isExcludedReservation(reservation)) return;

      var id = String(reservation.guest_id);
      reservationCounts[id] = (reservationCounts[id] || 0) + 1;
    });

    var returning = Object.keys(reservationCounts).filter(function (id) {
      return reservationCounts[id] > 1;
    }).length;

    setValue('sf-dash-returning-guests', returning);

    /*
      New Guests requires a reliable guest registration date.
      It will remain unavailable until that field is confirmed.
    */
    setValue('sf-dash-new-guests', '—');
  }


  /* ========================================
     WEEKLY BOOKING CHART
  ======================================== */

  function updateBookingChart(data) {
    var chart = document.getElementById('sf-booking-chart');
    if (!chart) return;

    var days = [];
    var today = new Date();

    for (var i = 6; i >= 0; i--) {
      var date = new Date(
        today.getFullYear(),
        today.getMonth(),
        today.getDate() - i
      );

      days.push({
        date: localDateString(date),
        label: date.toLocaleDateString('en-US', { weekday: 'short' }),
        count: 0
      });
    }

    data.forEach(function (reservation) {
      if (!reservation.created_at) return;

      var createdDate = String(reservation.created_at).slice(0, 10);

      var day = days.find(function (item) {
        return item.date === createdDate;
      });

      if (day) day.count++;
    });

    var max = Math.max.apply(null, days.map(function (d) {
      return d.count;
    }));

    if (max === 0) max = 1;

    var html = '<div style="display:flex;align-items:flex-end;gap:12px;height:175px;padding:10px 4px 0;">';

    days.forEach(function (day) {
      var height = Math.max((day.count / max) * 125, 4);

      html += '<div style="flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%;gap:7px;">' +
        '<span style="font-size:11px;color:#59663A;font-weight:600;">' +
        day.count +
        '</span>' +
        '<div style="width:100%;max-width:38px;height:' + height + 'px;background:#A5AE8B;border-radius:6px 6px 2px 2px;"></div>' +
        '<span style="font-size:10px;color:#85877B;">' +
        day.label +
        '</span>' +
        '</div>';
    });

    html += '</div>';

    chart.innerHTML = html;
  }


  /* ========================================
     RECENT RESERVATIONS
  ======================================== */

  function updateRecentReservations(data) {
    var container = document.getElementById('sf-dashboard-recent-list');
    if (!container) return;

    var latest = data.slice().sort(function (a, b) {
      return String(b.created_at || '').localeCompare(
        String(a.created_at || '')
      );
    }).slice(0, 5);

    if (!latest.length) {
      container.innerHTML =
        '<div class="sf-dashboard-chart-placeholder">No reservations found yet</div>';
      return;
    }

    var html = '<div style="display:flex;flex-direction:column;gap:0;">';

    latest.forEach(function (reservation) {
      var guest = guests.find(function (g) {
        return String(g.id) === String(reservation.guest_id);
      });

      var property = properties.find(function (p) {
        return String(p.id) === String(reservation.property_id);
      });

      var guestName = guest ? guest.full_name : 'Guest';
      var propertyName = property ? property.property_name : 'Property';
      var status = reservation.reservation_status || 'Unknown';

      html += '<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:13px 2px;border-bottom:1px solid #EEEEEA;flex-wrap:wrap;">' +
        '<div style="min-width:120px;flex:1;">' +
        '<div style="font-size:13px;font-weight:650;color:#292B25;">' +
        escapeHTML(guestName) +
        '</div>' +
        '<div style="font-size:11px;color:#85877B;margin-top:4px;">' +
        escapeHTML(propertyName) +
        '</div>' +
        '</div>' +
        '<div style="font-size:11px;color:#777B6E;">' +
        escapeHTML(reservation.check_in || '—') +
        ' → ' +
        escapeHTML(reservation.check_out || '—') +
        '</div>' +
        '<div style="font-size:11px;font-weight:650;color:#59663A;">' +
        escapeHTML(status) +
        '</div>' +
        '</div>';
    });

    html += '</div>';

    container.innerHTML = html;
  }


  /* ========================================
     DASHBOARD UPDATE
  ======================================== */

  function updateDashboard() {
    var selectedProperties = getSelectedProperties();
    var selectedReservations = getSelectedReservations();
    var selectedGuests = getSelectedGuests(selectedReservations);

    updatePropertyStats(selectedProperties, selectedReservations);
    updateReservationStats(selectedReservations);
    updateFinancialStats(selectedReservations);
    updateGuestStats(selectedGuests, selectedReservations);
    updateBookingChart(selectedReservations);
    updateRecentReservations(selectedReservations);
  }


  /* ========================================
     LOAD DATA
  ======================================== */

  async function loadProperties() {
    var result = await db
      .from('properties')
      .select('id, company_id, property_name, property_type, location, property_group, building, apartment, status, created_at')
      .eq('company_id', profile.company_id)
      .order('created_at', { ascending: false });

    if (result.error) throw result.error;

    properties = result.data || [];
  }

  async function loadReservations() {
    var result = await db
      .from('reservations')
      .select('id, company_id, property_id, guest_id, check_in, check_out, adults, children, reservation_status, booking_source, total_amount, paid_amount, currency, payment_status, created_at')
      .eq('company_id', profile.company_id)
      .order('created_at', { ascending: false });

    if (result.error) throw result.error;

    reservations = result.data || [];
  }

  async function loadGuests() {
    var result = await db
      .from('guests')
      .select('id, company_id, full_name')
      .eq('company_id', profile.company_id);

    if (result.error) throw result.error;

    guests = result.data || [];
  }


  /* ========================================
     EVENTS
  ======================================== */

  function bindEvents() {
    if (selector) {
      selector.addEventListener('change', function () {
        updateDashboard();
      });
    }
  }


  /* ========================================
     INITIALIZE
  ======================================== */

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

      await Promise.all([
        loadProperties(),
        loadReservations(),
        loadGuests()
      ]);

      populateSelector();
      updateDashboard();
      hideNotice();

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
