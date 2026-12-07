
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
  var isSaving = false;
  var editingReservationId = null;

  var tableBody = document.getElementById('sf-res-tbody');
  var searchInput = document.getElementById('sf-res-search');
  var statusFilter = document.getElementById('sf-res-status-filter');
  var propertyFilter = document.getElementById('sf-res-property-filter');

  var modal = document.getElementById('sf-res-modal');
  var form = document.getElementById('sf-res-form');
  var newButton = document.getElementById('sf-res-new-btn');
  var closeButton = document.getElementById('sf-res-close-btn');
  var cancelButton = document.getElementById('sf-res-cancel-btn');
  var overlay = document.getElementById('sf-res-modal-overlay');
  var saveButton = document.getElementById('sf-res-save-btn');
    // Check-in Modal Elements
  var checkinModal = document.getElementById('sf-checkin-modal');
  var checkinOverlay = document.getElementById('sf-checkin-modal-overlay');
  var checkinCloseButton = document.getElementById('sf-checkin-close-btn');
  var checkinCancelButton = document.getElementById('sf-checkin-cancel-btn');
  var checkinConfirmButton = document.getElementById('sf-checkin-confirm-btn');

  var checkinReservationId = null;
  
  var formProperty = document.getElementById('sf-res-form-property');
  var formGuest = document.getElementById('sf-res-form-guest');
  var newGuestFields = document.getElementById('sf-res-new-guest-fields');
  var formMessage = document.getElementById('sf-res-form-message');
  var reservationCurrency = document.getElementById('sf-res-currency');
var depositCurrency = document.getElementById('sf-res-deposit-currency');

function syncDepositCurrency() {
  if (reservationCurrency && depositCurrency) {
    depositCurrency.value = reservationCurrency.value || 'EGP';
  }
}

  var fieldIds = [
    'sf-res-form-property',
    'sf-res-form-guest',
    'sf-res-guest-name',
    'sf-res-guest-phone',
    'sf-res-guest-email',
    'sf-res-guest-nationality',
    'sf-res-checkin',
    'sf-res-checkout',
    'sf-res-adults',
    'sf-res-children',
    'sf-res-total',
    'sf-res-paid',
    'sf-res-currency',
    'sf-res-status',
    'sf-res-source',
    'sf-res-special',
'sf-res-notes',
'sf-res-deposit-amount',
'sf-res-deposit-notes'
  ];

  function showNotice(message) {
    var box = document.getElementById('sf-res-notice');

    if (!box) {
      console.error(message);
      return;
    }

    box.textContent = message;
    box.style.display = 'block';
  }

  function hideNotice() {
    var box = document.getElementById('sf-res-notice');
    if (box) box.style.display = 'none';
  }

  function showFormMessage(message, type) {
    if (!formMessage) {
      console.log(message);
      return;
    }

    formMessage.textContent = message;
    formMessage.style.display = 'block';
    formMessage.style.padding = '12px';
    formMessage.style.marginTop = '12px';
    formMessage.style.borderRadius = '8px';

    if (type === 'success') {
      formMessage.style.background = '#E7F1E5';
      formMessage.style.color = '#365B32';
    } else {
      formMessage.style.background = '#FCE8E6';
      formMessage.style.color = '#A33A32';
    }
  }

  function hideFormMessage() {
    if (!formMessage) return;

    formMessage.textContent = '';
    formMessage.style.display = 'none';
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

  function getValue(id) {
    var element = document.getElementById(id);
    return element ? String(element.value || '').trim() : '';
  }

  function setValue(id, value) {
    var element = document.getElementById(id);
    if (element) {
      element.value = value == null ? '' : String(value);
    }
  }

  function resetFields() {
    if (form && typeof form.reset === 'function') {
      form.reset();
    }

    fieldIds.forEach(function (id) {
      var element = document.getElementById(id);
      if (!element) return;

      if (element.tagName === 'SELECT') {
        element.selectedIndex = 0;
      } else if (id === 'sf-res-adults') {
        element.value = '1';
      } else if (
        id === 'sf-res-children' ||
        id === 'sf-res-total' ||
        id === 'sf-res-paid'
      ) {
        element.value = '0';
      } else {
        element.value = '';
      }
    });

    if (newGuestFields) {
      newGuestFields.style.display = 'none';
    }

    var checkout = document.getElementById('sf-res-checkout');
    if (checkout) checkout.removeAttribute('min');
    syncDepositCurrency();
  }

  function waitForStayFlowReady(timeoutMs) {
    return new Promise(function (resolve, reject) {
      var started = Date.now();

      var timer = setInterval(function () {
        var client = window.StayFlowSupabase;

        if (client && typeof client.from === 'function' && client.auth) {
          clearInterval(timer);

          var ready = window.StayFlowReady;

          if (ready && typeof ready.then === 'function') {
            Promise.resolve(ready).then(function () {
              var finalClient = window.StayFlowSupabase;

              if (finalClient && typeof finalClient.from === 'function') {
                resolve(finalClient);
              } else {
                reject(new Error('Supabase client was not initialized.'));
              }
            }).catch(reject);
          } else {
            resolve(client);
          }

          return;
        }

        if (Date.now() - started >= timeoutMs) {
          clearInterval(timer);
          reject(new Error(
            'StayFlow authentication did not finish loading. Please refresh the page.'
          ));
        }
      }, 100);
    });
  }

  function formatDate(value) {
    if (!value) return '—';

    var parts = String(value).split('-');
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

  function getProperty(id) {
    return properties.find(function (p) {
      return String(p.id) === String(id);
    });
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
        String(guestName).toLowerCase().includes(search) ||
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
  var values = {
    'sf-res-stat-total': reservations.length,

    'sf-res-stat-confirmed': reservations.filter(function (r) {
      return r.reservation_status === 'Confirmed';
    }).length,

    'sf-res-stat-checkedin': reservations.filter(function (r) {
      return r.reservation_status === 'Checked In';
    }).length,

    'sf-res-stat-pending': reservations.filter(function (r) {
      return r.reservation_status === 'Pending';
    }).length
  };

  Object.keys(values).forEach(function (id) {
    var element = document.getElementById(id);
    if (element) element.textContent = values[id];
  });

  /* Upcoming Reservations & Check-outs */

  function toLocalDateString(date) {
    var year = date.getFullYear();
    var month = String(date.getMonth() + 1).padStart(2, '0');
    var day = String(date.getDate()).padStart(2, '0');

    return year + '-' + month + '-' + day;
  }

  var today = new Date();
  var todayString = toLocalDateString(today);

  var endDate = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate() + 7
  );

  var endDateString = toLocalDateString(endDate);

  var upcomingReservations = reservations.filter(function (r) {
    return (
      (r.reservation_status === 'Pending' ||
       r.reservation_status === 'Confirmed') &&
      r.check_in &&
      r.check_in >= todayString &&
      r.check_in <= endDateString
    );
  });

  var upcomingCheckouts = reservations.filter(function (r) {
    return (
      (r.reservation_status === 'Confirmed' ||
       r.reservation_status === 'Checked In') &&
      r.check_out &&
      r.check_out >= todayString &&
      r.check_out <= endDateString
    );
  });

  var upcomingReservationsElement = document.getElementById(
    'sf-res-upcoming-reservations'
  );

  var upcomingCheckoutsElement = document.getElementById(
    'sf-res-upcoming-checkout'
  );

  if (upcomingReservationsElement) {
    upcomingReservationsElement.textContent = upcomingReservations.length;
  }

  if (upcomingCheckoutsElement) {
    upcomingCheckoutsElement.textContent = upcomingCheckouts.length;
  }

  /* Render Upcoming Reservation Details */

  function renderUpcomingList(list, containerId, dateField, dateLabel) {
    var container = document.getElementById(containerId);
    if (!container) return;

    if (!list.length) {
      container.innerHTML =
        '<div class="sf-res-upcoming-empty">No upcoming reservations.</div>';
      return;
    }

    container.innerHTML = list.map(function (reservation) {
      var guest = getGuest(reservation.guest_id);
      var property = getProperty(reservation.property_id);

      var guestName = guest ? guest.full_name : 'Unknown Guest';
      var propertyName = property
        ? property.property_name
        : 'Unknown Property';

      var date = reservation[dateField];

      return (
        '<div class="sf-res-upcoming-item">' +

          '<div class="sf-res-upcoming-item-main">' +
            '<strong>' + escapeHTML(guestName) + '</strong>' +
            '<span>' + escapeHTML(propertyName) + '</span>' +
          '</div>' +

          '<div class="sf-res-upcoming-item-date">' +
            '<span>' + dateLabel + '</span>' +
            '<strong>' + formatDate(date) + '</strong>' +
          '</div>' +

        '</div>'
      );
    }).join('');
  }

  renderUpcomingList(
    upcomingReservations,
    'sf-res-upcoming-reservations-list',
    'check_in',
    'CHECK-IN'
  );

  renderUpcomingList(
    upcomingCheckouts,
    'sf-res-upcoming-checkout-list',
    'check_out',
    'CHECK-OUT'
  );
}

  /* ==============================
     TABLE ACTIONS COLUMN
  ============================== */

  function ensureActionsHeader() {
    var table = root.querySelector('.sf-res-table');
    if (!table) return;

    var headerRow = table.querySelector('thead tr');
    if (!headerRow) return;

    var hasActions = Array.prototype.some.call(
      headerRow.querySelectorAll('th'),
      function (th) {
        return th.textContent.trim().toLowerCase() === 'actions';
      }
    );

    if (!hasActions) {
      var th = document.createElement('th');
      th.textContent = 'ACTIONS';
      headerRow.appendChild(th);
    }
  }

  function renderTable() {
    if (!tableBody) return;

    ensureActionsHeader();

    var filtered = getFilteredReservations();

    if (!filtered.length) {
      tableBody.innerHTML =
        '<tr><td colspan="9" class="sf-res-empty">' +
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

        '<td><span class="sf-res-guest-name">' +
          escapeHTML(guestName) +
        '</span>' +
        '<span class="sf-res-subtext">' +
          escapeHTML(guestPhone) +
        '</span></td>' +

        '<td>' + escapeHTML(getPropertyName(reservation.property_id)) + '</td>' +
        '<td>' + formatDate(reservation.check_in) + '</td>' +
        '<td>' + formatDate(reservation.check_out) + '</td>' +
        '<td>' + escapeHTML(reservation.booking_source) + '</td>' +

        '<td>' + formatMoney(
          reservation.total_amount,
          reservation.currency
        ) + '</td>' +

        '<td><span class="sf-res-status ' +
          getStatusClass(reservation.reservation_status) + '">' +
          escapeHTML(reservation.reservation_status) +
        '</span></td>' +

        '<td>' + escapeHTML(reservation.payment_status) + '</td>' +

        '<td class="sf-res-actions">' +

  (
    reservation.reservation_status === 'Confirmed'
      ? '<button type="button" class="sf-res-edit-btn" data-action="checkin" data-id="' +
          escapeHTML(reservation.id) + '">Check-in</button> '
      : ''
  ) +

  (
    reservation.reservation_status === 'Checked In'
      ? '<button type="button" class="sf-res-edit-btn" data-action="checkout" data-id="' +
          escapeHTML(reservation.id) + '">Check-out</button> '
      : ''
  ) +

  '<button type="button" class="sf-res-edit-btn" data-action="edit" data-id="' +
    escapeHTML(reservation.id) + '">Edit</button> ' +

  '<button type="button" class="sf-res-delete-btn" data-action="delete" data-id="' +
    escapeHTML(reservation.id) + '">Delete</button>' +

'</td>' +

        '</tr>';
    }).join('');
  }

  /* ==============================
     PROPERTY LISTS
  ============================== */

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

  function populateReservationProperties(selectedPropertyId) {
    if (!formProperty) return;

    var options = '<option value="">Select Property</option>';

    // New reservations can only use operationally Active properties.
    var activeProperties = properties.filter(function (property) {
      return property.status === 'Active';
    });

    activeProperties.forEach(function (property) {
      options += '<option value="' + escapeHTML(property.id) + '">' +
        escapeHTML(property.property_name) +
        '</option>';
    });

    // When editing, retain the current property in the dropdown even if
    // it has since become Inactive or Maintenance.
    // This preserves the existing reservation's property association.
    if (selectedPropertyId) {
      var selectedProperty = getProperty(selectedPropertyId);

      if (
        selectedProperty &&
        selectedProperty.status !== 'Active' &&
        !activeProperties.some(function (property) {
          return String(property.id) === String(selectedPropertyId);
        })
      ) {
        options += '<option value="' +
          escapeHTML(selectedProperty.id) +
          '">' +
          escapeHTML(selectedProperty.property_name) +
          ' — ' + escapeHTML(selectedProperty.status) +
          ' (Existing Reservation)</option>';
      }
    }

    if (!activeProperties.length && !selectedPropertyId) {
      options += '<option value="" disabled>No Active properties available</option>';
    }

    formProperty.innerHTML = options;

    if (selectedPropertyId) {
      formProperty.value = selectedPropertyId;
    }
  }

  function populateGuests() {
    if (!formGuest) return;

    var options =
      '<option value="">Select Existing Guest</option>' +
      '<option value="new">+ Add New Guest</option>';

    guests.forEach(function (guest) {
      options += '<option value="' + escapeHTML(guest.id) + '">' +
        escapeHTML(guest.full_name) +
        ' - ' + escapeHTML(guest.phone) +
        '</option>';
    });

    formGuest.innerHTML = options;
  }

  async function loadProperties() {
    var result = await db
      .from('properties')
      .select(
        'id, property_name, status, occupancy_status, created_at'
      )
      .eq('company_id', profile.company_id)
      .order('created_at', { ascending: false });

    if (result.error) throw result.error;

    properties = result.data || [];

    // The filter shows every property.
    populatePropertyFilter();

    // The booking dropdown is restricted to Active properties.
    populateReservationProperties();
  }

  async function loadGuests() {
    var result = await db
      .from('guests')
      .select('id, full_name, phone, email, nationality')
      .eq('company_id', profile.company_id)
      .order('created_at', { ascending: false });

    if (result.error) throw result.error;

    guests = result.data || [];

    populateGuests();
  }

  async function loadReservations() {
  var result = await db
    .from('reservations')
    .select(
      'id, company_id, property_id, guest_id, check_in, check_out, ' +
      'adults, children, reservation_status, booking_source, ' +
      'total_amount, paid_amount, currency, payment_status, ' +
      'special_requests, internal_notes, created_at'
    )
    .eq('company_id', profile.company_id)
    .order('created_at', { ascending: false });

  if (result.error) throw result.error;

  reservations = result.data || [];

  var reservationIds = reservations.map(function (reservation) {
    return reservation.id;
  });

  var deposits = [];

  if (reservationIds.length > 0) {
    var depositResult = await db
      .from('reservation_security_deposits')
      .select(
  'id, reservation_id, deposit_amount, currency, status, checkin_deposit_status, notes'
)
      .eq('company_id', profile.company_id)
      .in('reservation_id', reservationIds);

    if (depositResult.error) throw depositResult.error;

    deposits = depositResult.data || [];
  }

  reservations.forEach(function (reservation) {
    reservation.security_deposit = deposits.find(function (deposit) {
      return String(deposit.reservation_id) === String(reservation.id);
    }) || null;
  });

  renderStats();
  renderTable();

  hideNotice();
}
  async function refreshPropertyOccupancy() {
    var result = await db.rpc('stayflow_refresh_property_occupancy');

    if (result.error) {
      console.warn(
        'StayFlow occupancy refresh warning:',
        result.error
      );
      return false;
    }

    return true;
  }

  /* ==============================
     MODAL
  ============================== */

  function setModalTitle(isEditing) {
    if (!modal) return;

    var heading = modal.querySelector('.sf-res-modal-header h2');
    var description = modal.querySelector('.sf-res-modal-header p');

    if (heading) {
      heading.textContent = isEditing
        ? 'Edit Reservation'
        : 'New Reservation';
    }

    if (description) {
      description.textContent = isEditing
        ? 'Update reservation details'
        : 'Create a new guest reservation';
    }

    if (saveButton) {
      saveButton.textContent = isEditing
        ? 'Update Reservation'
        : 'Create Reservation';
    }
  }

  function openModal(reservation) {
    if (!modal) {
      showNotice(
        'Reservation form could not be opened: modal element is missing.'
      );
      return;
    }

    resetFields();
    hideFormMessage();

    editingReservationId = reservation ? reservation.id : null;

    // Refresh the dropdown for the selected reservation.
    populateReservationProperties(
      reservation ? reservation.property_id : null
    );

    setModalTitle(!!reservation);

    if (reservation) {
      setValue('sf-res-form-property', reservation.property_id);
      setValue('sf-res-form-guest', reservation.guest_id);

      setValue('sf-res-checkin', reservation.check_in);
      setValue('sf-res-checkout', reservation.check_out);

      setValue('sf-res-adults', reservation.adults);
      setValue('sf-res-children', reservation.children);

      setValue('sf-res-total', reservation.total_amount);
      setValue('sf-res-paid', reservation.paid_amount);

      setValue('sf-res-currency', reservation.currency || 'EGP');
      syncDepositCurrency();
      setValue(
  'sf-res-deposit-amount',
  reservation.security_deposit
    ? reservation.security_deposit.deposit_amount
    : 0
);

setValue(
  'sf-res-deposit-notes',
  reservation.security_deposit
    ? reservation.security_deposit.notes || ''
    : ''
);
      setValue('sf-res-status', reservation.reservation_status || 'Pending');
      setValue('sf-res-source', reservation.booking_source || 'Direct');

      setValue('sf-res-special', reservation.special_requests || '');
      setValue('sf-res-notes', reservation.internal_notes || '');

      var checkIn = document.getElementById('sf-res-checkin');
      var checkOut = document.getElementById('sf-res-checkout');

      if (checkIn && checkOut && checkIn.value) {
        checkOut.min = checkIn.value;
      }
    }

    modal.style.display = 'flex';

    if (saveButton) {
      saveButton.disabled = false;
    }

    isSaving = false;
  }

function openCheckinModal(reservation) {
  if (!checkinModal || !reservation) return;

  if (!reservation.security_deposit) {
    showNotice(
      'Security deposit record is missing for this reservation. Please review the reservation first.'
    );
    return;
  }

  checkinReservationId = reservation.id;

  document.getElementById('sf-checkin-required-deposit').value =
    Number(reservation.security_deposit.deposit_amount || 0).toFixed(2);

  document.getElementById('sf-checkin-currency').value =
    reservation.security_deposit.currency || reservation.currency || 'EGP';

  document.getElementById('sf-checkin-decision').value = '';
  document.getElementById('sf-checkin-collected-amount').value = '0';
  document.getElementById('sf-checkin-payment-method').value = '';
  document.getElementById('sf-checkin-receipt-number').value = '';
  document.getElementById('sf-checkin-notes').value = '';

  var message = document.getElementById('sf-checkin-message');

  if (message) {
    message.style.display = 'none';
    message.textContent = '';
  }

  checkinModal.style.display = 'flex';
}

function closeCheckinModal() {
  if (!checkinModal) return;

  checkinModal.style.display = 'none';
  checkinReservationId = null;

  document.getElementById('sf-checkin-required-deposit').value = '';
  document.getElementById('sf-checkin-currency').value = '';
  document.getElementById('sf-checkin-decision').value = '';
  document.getElementById('sf-checkin-collected-amount').value = '0';
  document.getElementById('sf-checkin-payment-method').value = '';
  document.getElementById('sf-checkin-receipt-number').value = '';
  document.getElementById('sf-checkin-notes').value = '';

  var message = document.getElementById('sf-checkin-message');

  if (message) {
    message.style.display = 'none';
    message.textContent = '';
  }
}

  function validateCheckinDeposit() {
  var decision = document.getElementById('sf-checkin-decision').value;
  var requiredAmount = Number(
    document.getElementById('sf-checkin-required-deposit').value
  );
  var collectedAmount = Number(
    document.getElementById('sf-checkin-collected-amount').value
  );

  if (!decision) {
    showNotice('Please select a Security Deposit Decision.');
    return false;
  }

  if (!Number.isFinite(collectedAmount) || collectedAmount < 0) {
    showNotice('Collected amount must be zero or greater.');
    return false;
  }

  if (decision === 'Not Required') {
    if (requiredAmount !== 0 || collectedAmount !== 0) {
      showNotice('Not Required is only valid when the required deposit and collected amount are both zero.');
      return false;
    }
  } else if (decision === 'Not Collected') {
    if (requiredAmount <= 0 || collectedAmount !== 0) {
      showNotice('Not Collected requires a deposit greater than zero and no collected amount.');
      return false;
    }
  } else if (decision === 'Partially Collected') {
    if (collectedAmount <= 0 || collectedAmount >= requiredAmount) {
      showNotice('Collected amount must be greater than zero and less than the required deposit.');
      return false;
    }
  } else if (decision === 'Collected') {
    if (requiredAmount <= 0 || collectedAmount !== requiredAmount) {
      showNotice('Collected amount must equal the required deposit.');
      return false;
    }
  }

  return true;
}

  async function confirmCheckin() {
  if (isSaving) return;

  if (!checkinReservationId) {
    showNotice('No reservation selected for Check-in.');
    return;
  }

  if (!validateCheckinDeposit()) return;

  var decision = document.getElementById('sf-checkin-decision').value;
  var collectedAmount = Number(
    document.getElementById('sf-checkin-collected-amount').value
  );

  var paymentMethod =
    document.getElementById('sf-checkin-payment-method').value || null;

  var receiptNumber =
    document.getElementById('sf-checkin-receipt-number').value.trim() || null;

  var notes =
    document.getElementById('sf-checkin-notes').value.trim() || null;

  isSaving = true;

  if (checkinConfirmButton) {
    checkinConfirmButton.disabled = true;
    checkinConfirmButton.textContent = 'Processing...';
  }

  try {
    showNotice('Processing guest Check-in...');

    var result = await db.rpc('checkin_reservation', {
      p_reservation_id: checkinReservationId,
      p_deposit_decision: decision,
      p_collected_amount: collectedAmount,
      p_payment_method: paymentMethod,
      p_receipt_number: receiptNumber,
      p_notes: notes
    });

    if (result.error) throw result.error;

    if (!result.data || result.data.success !== true) {
      throw new Error(
        result.data && result.data.message
          ? result.data.message
          : 'Check-in could not be completed.'
      );
    }

    closeCheckinModal();

    await refreshPropertyOccupancy();
    await loadReservations();

    showNotice('Guest checked in successfully.');

  } catch (error) {
    console.error('StayFlow Check-in Error:', error);

    showNotice(
      'Could not complete Check-in: ' +
      (error.message || 'Unknown error')
    );

  } finally {
    isSaving = false;

    if (checkinConfirmButton) {
      checkinConfirmButton.disabled = false;
      checkinConfirmButton.textContent = 'Confirm Check-in';
    }
  }
}
  
  function closeModal() {
    if (!modal || isSaving) return;

    modal.style.display = 'none';

    resetFields();
    hideFormMessage();

    editingReservationId = null;
    populateReservationProperties();
    setModalTitle(false);
  }

  function toggleNewGuestFields() {
    if (!formGuest || !newGuestFields) return;

    newGuestFields.style.display =
      formGuest.value === 'new' ? 'block' : 'none';
  }

  /* ==============================
     FORM VALIDATION
  ============================== */

  function validateReservationForm() {
    var propertyId = getValue('sf-res-form-property');
    var guestId = getValue('sf-res-form-guest');

    var checkIn = getValue('sf-res-checkin');
    var checkOut = getValue('sf-res-checkout');

    var adults = Number(getValue('sf-res-adults'));
    var children = Number(getValue('sf-res-children') || 0);

    var total = Number(getValue('sf-res-total'));
    var paid = Number(getValue('sf-res-paid') || 0);
    var depositAmount = Number(getValue('sf-res-deposit-amount') || 0);
    
    if (!propertyId) {
      return 'Please select a property.';
    }

    var selectedProperty = getProperty(propertyId);

    if (!selectedProperty) {
      return 'The selected property is not available in your company account.';
    }

    // Do not allow a new reservation or a property change to a
    // property that is Inactive or under Maintenance.
    var isSameExistingProperty =
      editingReservationId &&
      reservations.some(function (reservation) {
        return String(reservation.id) === String(editingReservationId) &&
          String(reservation.property_id) === String(propertyId);
      });

    if (
      selectedProperty.status !== 'Active' &&
      !isSameExistingProperty
    ) {
      return 'This property is ' + selectedProperty.status +
        ' and cannot accept new reservations. Select an Active property.';
    }

    if (!guestId) {
      return 'Please select a guest or add a new guest.';
    }

    if (guestId !== 'new' && !getGuest(guestId)) {
      return 'The selected guest could not be found.';
    }

    if (guestId === 'new') {
      if (!getValue('sf-res-guest-name')) {
        return 'Please enter the guest full name.';
      }

      if (!getValue('sf-res-guest-phone')) {
        return 'Please enter the guest phone number.';
      }
    }

    if (!checkIn || !checkOut) {
      return 'Please select both check-in and check-out dates.';
    }

    if (checkOut <= checkIn) {
      return 'Check-out must be after check-in.';
    }

    if (!Number.isInteger(adults) || adults < 1) {
      return 'At least one adult is required.';
    }

    if (!Number.isInteger(children) || children < 0) {
      return 'Children must be zero or a positive whole number.';
    }

    if (!Number.isFinite(total) || total < 0) {
      return 'Please enter a valid total amount.';
    }

    if (!Number.isFinite(paid) || paid < 0) {
      return 'Please enter a valid paid amount.';
    }

    if (paid > total) {
      return 'Paid amount cannot be greater than total amount.';
    }
if (!Number.isFinite(depositAmount) || depositAmount < 0) {
  return 'Please enter a valid security deposit amount.';
}
    if (!getValue('sf-res-source')) {
      return 'Please select a booking source.';
    }

    return null;
  }

  /* ==============================
     PAYMENT STATUS
  ============================== */

  function calculatePaymentStatus(total, paid) {
    if (paid <= 0) return 'Unpaid';
    if (total > 0 && paid >= total) return 'Paid';
    return 'Partially Paid';
  }

  /* ==============================
     CHECK DATE OVERLAP
  ============================== */

  async function checkDateConflict(propertyId, checkIn, checkOut, excludeId) {
    var query = db
      .from('reservations')
      .select('id, check_in, check_out, reservation_status')
      .eq('company_id', profile.company_id)
      .eq('property_id', propertyId)
      .lt('check_in', checkOut)
      .gt('check_out', checkIn)
      .neq('reservation_status', 'Cancelled')
      .neq('reservation_status', 'No Show')
      .neq('reservation_status', 'Checked Out');

    if (excludeId) {
      query = query.neq('id', excludeId);
    }

    var result = await query.limit(1);

    if (result.error) throw result.error;

    return !!(result.data && result.data.length);
  }

  /* ==============================
     CREATE NEW GUEST
  ============================== */

  async function createGuest() {
    var guestData = {
      company_id: profile.company_id,
      full_name: getValue('sf-res-guest-name'),
      phone: getValue('sf-res-guest-phone'),
      email: getValue('sf-res-guest-email') || null,
      nationality: getValue('sf-res-guest-nationality') || null
    };

    var result = await db
      .from('guests')
      .insert(guestData)
      .select('id')
      .single();

    if (result.error) throw result.error;

    return result.data.id;
  }

  /* ==============================
     BUILD RESERVATION DATA
  ============================== */

  function buildReservationData(guestId) {
    var total = Number(getValue('sf-res-total'));
    var paid = Number(getValue('sf-res-paid') || 0);

    return {
      company_id: profile.company_id,
      property_id: getValue('sf-res-form-property'),
      guest_id: guestId,

      check_in: getValue('sf-res-checkin'),
      check_out: getValue('sf-res-checkout'),

      adults: Number(getValue('sf-res-adults')),
      children: Number(getValue('sf-res-children') || 0),

      reservation_status: getValue('sf-res-status') || 'Pending',
      booking_source: getValue('sf-res-source'),

      total_amount: total,
      paid_amount: paid,
      currency: getValue('sf-res-currency') || 'EGP',
      payment_status: calculatePaymentStatus(total, paid),

      special_requests: getValue('sf-res-special') || null,
      internal_notes: getValue('sf-res-notes') || null
    };
  }

async function saveSecurityDeposit(reservationId, reservationCurrency) {
  var amount = Number(getValue('sf-res-deposit-amount') || 0);
  var notes = getValue('sf-res-deposit-notes') || null;

  if (!Number.isFinite(amount) || amount < 0) {
    throw new Error('Please enter a valid security deposit amount.');
  }

  var existingResult = await db
    .from('reservation_security_deposits')
    .select('id')
    .eq('reservation_id', reservationId)
    .eq('company_id', profile.company_id)
    .maybeSingle();

  if (existingResult.error) throw existingResult.error;

  var existingDeposit = existingResult.data;


  var depositData = {
    deposit_amount: amount,
    currency: reservationCurrency,
    notes: notes
  };

  var result;

  if (existingDeposit) {
    result = await db
      .from('reservation_security_deposits')
      .update(depositData)
      .eq('id', existingDeposit.id)
      .eq('company_id', profile.company_id);
  } else {
    result = await db
      .from('reservation_security_deposits')
      .insert({
        reservation_id: reservationId,
        company_id: profile.company_id,
        deposit_amount: amount,
        currency: reservationCurrency,
        notes: notes
      });
  }

  if (result.error) throw result.error;
}
  
  /* ==============================
     SAVE RESERVATION
     CREATE OR UPDATE
  ============================== */

  async function saveReservation(event) {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }

    if (isSaving) return;

    hideFormMessage();

    var validationError = validateReservationForm();

    if (validationError) {
      showFormMessage(validationError, 'error');
      return;
    }

    var propertyId = getValue('sf-res-form-property');
    var guestSelection = getValue('sf-res-form-guest');

    isSaving = true;

    var wasEditing = !!editingReservationId;
    var guestWasCreated = false;

    if (saveButton) {
      saveButton.disabled = true;
      saveButton.textContent = wasEditing ? 'Updating...' : 'Saving...';
    }

    try {
      showFormMessage(
        'Checking property availability...',
        'success'
      );

      var conflict = await checkDateConflict(
        propertyId,
        getValue('sf-res-checkin'),
        getValue('sf-res-checkout'),
        editingReservationId
      );

      if (conflict) {
        throw new Error(
          'This property already has a reservation during the selected dates.'
        );
      }

      var guestId = guestSelection;

      if (guestSelection === 'new') {
        showFormMessage('Creating guest record...', 'success');

        guestId = await createGuest();
        guestWasCreated = true;
      }

      var reservationData = buildReservationData(guestId);

      showFormMessage(
        wasEditing ? 'Updating reservation...' : 'Saving reservation...',
        'success'
      );

      var result;

      if (wasEditing) {
        result = await db
          .from('reservations')
          .update(reservationData)
          .eq('id', editingReservationId)
          .eq('company_id', profile.company_id)
          .select('id')
          .single();
      } else {
        result = await db
          .from('reservations')
          .insert(reservationData)
          .select('id')
          .single();
      }

      if (result.error) {
        if (guestWasCreated) {
          throw new Error(
            'The guest was created, but the reservation could not be saved. ' +
            'The guest record remains in your Guests list. Details: ' +
            result.error.message
          );
        }

        throw result.error;
      }
try {
  await saveSecurityDeposit(
    result.data.id,
    reservationData.currency
  );
} catch (depositError) {
  throw new Error(
    'Reservation was saved, but the Security Deposit could not be saved: ' +
    depositError.message +
    '. Please try saving again.'
  );
}
      showFormMessage(
        wasEditing
          ? 'Reservation updated successfully.'
          : 'Reservation created successfully.',
        'success'
      );

      try {
        if (guestWasCreated) {
          await loadGuests();
        }

        await loadReservations();

        // The database trigger syncs occupancy after reservation changes.
        // Refresh also recalculates date-dependent occupancy statuses.
        await refreshPropertyOccupancy();

      } catch (refreshError) {
        console.error(
          'Reservation saved, but list refresh failed:',
          refreshError
        );

        showFormMessage(
          'Reservation saved successfully. Refresh the page to update the list.',
          'success'
        );
      }

      window.setTimeout(function () {
        if (modal) modal.style.display = 'none';

        resetFields();
        hideFormMessage();

        editingReservationId = null;
        populateReservationProperties();
        setModalTitle(false);
      }, 900);

    } catch (error) {
      console.error('StayFlow Save Reservation Error:', error);

      showFormMessage(
        error.message || 'Could not save reservation.',
        'error'
      );

    } finally {
      isSaving = false;

      if (saveButton) {
        saveButton.disabled = false;
        saveButton.textContent = editingReservationId
          ? 'Update Reservation'
          : 'Create Reservation';
      }
    }
  }

  /* ==============================
     EDIT RESERVATION
  ============================== */

  function editReservation(id) {
    var reservation = reservations.find(function (item) {
      return String(item.id) === String(id);
    });

    if (!reservation) {
      showNotice('The selected reservation could not be found.');
      return;
    }

    openModal(reservation);
  }
  /* ==============================
     CHECK-IN / CHECK-OUT
  ============================== */

  async function updateReservationStatus(id, action) {
    if (isSaving) return;

    var reservation = reservations.find(function (item) {
      return String(item.id) === String(id);
    });

    if (!reservation) {
      showNotice('The selected reservation could not be found.');
      return;
    }

        if (action === 'checkin') {
      openCheckinModal(reservation);
      return;
    }

    var nextStatus;
    var expectedStatus;
    var confirmationMessage;
    var successMessage;

    if (action === 'checkin') {
      expectedStatus = 'Confirmed';
      nextStatus = 'Checked In';

      confirmationMessage =
        'Confirm that the guest has actually checked in?';

      successMessage = 'Guest checked in successfully.';

    } else if (action === 'checkout') {
      expectedStatus = 'Checked In';
      nextStatus = 'Checked Out';

      confirmationMessage =
        'Confirm that the guest has actually checked out?';

      successMessage = 'Guest checked out successfully.';

    } else {
      return;
    }

    if (reservation.reservation_status !== expectedStatus) {
      showNotice(
        'This reservation status has changed. Please refresh the page.'
      );
      return;
    }

    if (!window.confirm(confirmationMessage)) return;

    isSaving = true;

    try {
      showNotice('Updating reservation status...');

      var result = await db
        .from('reservations')
        .update({
          reservation_status: nextStatus
        })
        .eq('id', id)
        .eq('company_id', profile.company_id)
        .eq('reservation_status', expectedStatus)
        .select('id')
        .maybeSingle();

      if (result.error) throw result.error;

      if (!result.data) {
        throw new Error(
          'Reservation status was not updated. Please refresh the page.'
        );
      }

      await refreshPropertyOccupancy();
      await loadReservations();

      showNotice(successMessage);

    } catch (error) {
      console.error('StayFlow Check-in/Check-out Error:', error);

      showNotice(
        'Could not update reservation status: ' +
        (error.message || 'Unknown error')
      );

    } finally {
      isSaving = false;
    }
  }
 
/* ==============================
   DELETE RESERVATION
============================== */

async function deleteReservation(id) {
  if (isSaving) return;

  var reservation = reservations.find(function (item) {
    return String(item.id) === String(id);
  });

  if (!reservation) {
    showNotice('The selected reservation could not be found.');
    return;
  }

  var guest = getGuest(reservation.guest_id);
  var guestName = guest ? guest.full_name : 'this guest';

  var confirmed = window.confirm(
    'Are you sure you want to delete the reservation for ' +
    guestName +
    '?\n\nThis action cannot be undone.'
  );

  if (!confirmed) return;

  isSaving = true;

  try {
    showNotice('Deleting reservation...');

    var result = await db.rpc('delete_reservation_safely', {
      p_reservation_id: id
    });

    if (result.error) throw result.error;

    if (!result.data || result.data.success !== true) {
      if (
        result.data &&
        result.data.code === 'DEPOSIT_TRANSACTIONS_EXIST'
      ) {
        showNotice(
          'This reservation cannot be permanently deleted because it has security deposit transactions. It must be retained for financial records.'
        );
        return;
      }

      throw new Error(
        result.data && result.data.message
          ? result.data.message
          : 'Reservation could not be deleted.'
      );
    }

    await loadReservations();
    await refreshPropertyOccupancy();

    showNotice('Reservation deleted successfully.');

  } catch (error) {
    console.error('StayFlow Delete Reservation Error:', error);

    showNotice(
      'Could not delete reservation: ' +
      (error.message || 'Unknown error')
    );

  } finally {
    isSaving = false;
  }
}

  /* ==============================
     EVENTS
  ============================== */

  function bindEvents() {


    /* Upcoming Cards - Expand / Collapse */

    var upcomingCards = root.querySelectorAll(
      '.sf-res-upcoming-card'
    );

    upcomingCards.forEach(function (card) {

      function toggleCard() {
        var isExpanded = card.classList.toggle(
          'sf-upcoming-expanded'
        );

        card.setAttribute(
          'aria-expanded',
          isExpanded ? 'true' : 'false'
        );
      }

      card.addEventListener('click', toggleCard);

      card.addEventListener('keydown', function (event) {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          toggleCard();
        }
      });

    });

    
    if (searchInput) {
      searchInput.addEventListener('input', renderTable);
    }
    
if (reservationCurrency) {
  reservationCurrency.addEventListener('change', syncDepositCurrency);
}
    if (statusFilter) {
      statusFilter.addEventListener('change', renderTable);
    }

    if (propertyFilter) {
      propertyFilter.addEventListener('change', renderTable);
    }

    if (newButton) {
      newButton.addEventListener('click', function (event) {
        event.preventDefault();
        openModal(null);
      });
    }

    if (closeButton) {
      closeButton.addEventListener('click', function (event) {
        event.preventDefault();
        closeModal();
      });
    }

    if (cancelButton) {
      cancelButton.addEventListener('click', function (event) {
        event.preventDefault();
        closeModal();
      });
    }

    if (overlay) {
      overlay.addEventListener('click', closeModal);
    }
if (checkinCloseButton) {
  checkinCloseButton.addEventListener('click', closeCheckinModal);
}

if (checkinCancelButton) {
  checkinCancelButton.addEventListener('click', closeCheckinModal);
}

if (checkinOverlay) {
  checkinOverlay.addEventListener('click', closeCheckinModal);
}

if (checkinConfirmButton) {
  checkinConfirmButton.addEventListener('click', confirmCheckin);
}
    
    if (formGuest) {
      formGuest.addEventListener('change', toggleNewGuestFields);
    }

    if (form) {
      form.noValidate = true;
      form.addEventListener('submit', saveReservation);
    }

    if (saveButton) {
      saveButton.addEventListener('click', function (event) {
        event.preventDefault();

        if (!form || saveButton.type !== 'submit') {
          saveReservation(event);
        }
      });
    }

    // Table action buttons
    if (tableBody) {
      tableBody.addEventListener('click', function (event) {
        var button = event.target.closest('button[data-action]');
        if (!button) return;

        event.preventDefault();

        var action = button.getAttribute('data-action');
        var id = button.getAttribute('data-id');

        if (!id || isSaving) return;

                if (action === 'edit') {
          editReservation(id);

        } else if (action === 'delete') {
          deleteReservation(id);

        } else if (action === 'checkin') {
          updateReservationStatus(id, 'checkin');

        } else if (action === 'checkout') {
          updateReservationStatus(id, 'checkout');
        }
      });
    }

    var checkInInput = document.getElementById('sf-res-checkin');
    var checkOutInput = document.getElementById('sf-res-checkout');

    if (checkInInput && checkOutInput) {
      checkInInput.addEventListener('change', function () {
        checkOutInput.min = checkInInput.value;

        if (
          checkOutInput.value &&
          checkOutInput.value <= checkInInput.value
        ) {
          checkOutInput.value = '';
        }
      });
    }

    document.addEventListener('keydown', function (event) {
      if (
        event.key === 'Escape' &&
        modal &&
        modal.style.display !== 'none'
      ) {
        closeModal();
      }
    });
  }

  /* ==============================
     INITIALIZE
  ============================== */

  async function initialize() {
    try {
      db = await waitForStayFlowReady(15000);

      var sessionResult = await db.auth.getSession();

      if (sessionResult.error) {
        throw sessionResult.error;
      }

      var session =
        sessionResult.data && sessionResult.data.session;

      if (!session) {
        window.location.replace('/login');
        return;
      }

      var profileResult = await db
        .from('profiles')
        .select('company_id, role, is_active')
        .eq('id', session.user.id)
        .maybeSingle();

      if (profileResult.error) {
        throw profileResult.error;
      }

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

      // Recalculate date-dependent occupancy statuses.
      await refreshPropertyOccupancy();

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
