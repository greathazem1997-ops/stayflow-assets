
(function () {
  'use strict';

  var root = document.getElementById('sf-guests');

  if (!root || root.dataset.initialized === '1') return;
  root.dataset.initialized = '1';

  var db = null;
  var profile = null;
  var guests = [];
  var returningGuestsCount = 0;

  var tableBody = document.getElementById('sf-guests-table-body');
  var searchInput = document.getElementById('sf-guests-search');

  var totalElement = document.getElementById('sf-guests-total');
  var newElement = document.getElementById('sf-guests-new');
  var returningElement = document.getElementById('sf-guests-returning');

  /* ==============================
     HELPERS
  ============================== */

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

  function showError(message) {
    if (!tableBody) return;

    tableBody.innerHTML =
      '<tr><td colspan="5" class="sf-guests-empty">' +
      escapeHTML(message) +
      '</td></tr>';
  }

  /* ==============================
     STATISTICS
  ============================== */

  function renderStats() {
    if (totalElement) {
      totalElement.textContent = guests.length;
    }

    if (newElement) {
      var now = new Date();
      var firstDay = new Date(now.getFullYear(), now.getMonth(), 1);

      var newGuests = guests.filter(function (guest) {
        if (!guest.created_at) return false;

        return new Date(guest.created_at) >= firstDay;
      }).length;

      newElement.textContent = newGuests;
    }

    if (returningElement) {
      returningElement.textContent = returningGuestsCount;
    }
  }

  /* ==============================
     LOAD RETURNING GUESTS
  ============================== */

  async function loadReturningGuests() {
    var result = await db
      .from('reservations')
      .select('guest_id')
      .eq('company_id', profile.company_id)
      .not('guest_id', 'is', null);

    if (result.error) throw result.error;

    var reservationCounts = {};

    (result.data || []).forEach(function (reservation) {
      var guestId = reservation.guest_id;

      if (!guestId) return;

      reservationCounts[guestId] =
        (reservationCounts[guestId] || 0) + 1;
    });

    returningGuestsCount = Object.keys(reservationCounts).filter(function (guestId) {
      return reservationCounts[guestId] > 1;
    }).length;
  }

  /* ==============================
     TABLE
  ============================== */

  function renderTable() {
    if (!tableBody) return;

    var search = searchInput
      ? searchInput.value.trim().toLowerCase()
      : '';

    var filtered = guests.filter(function (guest) {
      return (
        !search ||
        String(guest.full_name || '').toLowerCase().includes(search) ||
        String(guest.phone || '').toLowerCase().includes(search) ||
        String(guest.email || '').toLowerCase().includes(search) ||
        String(guest.nationality || '').toLowerCase().includes(search)
      );
    });

    if (!filtered.length) {
      var message = guests.length
        ? 'No guests match your search.'
        : 'No guests found yet.';

      tableBody.innerHTML =
        '<tr><td colspan="5" class="sf-guests-empty">' +
        message +
        '</td></tr>';

      return;
    }

    tableBody.innerHTML = filtered.map(function (guest) {
      return '<tr>' +
        '<td><strong>' + escapeHTML(guest.full_name) + '</strong></td>' +
        '<td>' + escapeHTML(guest.phone || '—') + '</td>' +
        '<td>' + escapeHTML(guest.email || '—') + '</td>' +
        '<td>' + escapeHTML(guest.nationality || '—') + '</td>' +
        '<td><span class="sf-guests-action-placeholder">—</span></td>' +
      '</tr>';
    }).join('');
  }

  /* ==============================
     LOAD GUESTS
  ============================== */

  async function loadGuests() {
    var result = await db
      .from('guests')
      .select('id, full_name, phone, email, nationality, created_at')
      .eq('company_id', profile.company_id)
      .order('created_at', { ascending: false });

    if (result.error) throw result.error;

    guests = result.data || [];

    await loadReturningGuests();

    renderStats();
    renderTable();
  }

  /* ==============================
     EVENTS
  ============================== */

  function bindEvents() {
    if (searchInput) {
      searchInput.addEventListener('input', renderTable);
    }
  }

  /* ==============================
     INITIALIZE
  ============================== */

  async function initialize() {
    try {
      showError('Loading guests...');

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
      await loadGuests();

    } catch (error) {
      console.error('StayFlow Guests Error:', error);

      showError(
        'Could not load guests: ' +
        (error.message || 'Unknown error') +
        '. Please refresh the page.'
      );
    }
  }

  initialize();

})();
