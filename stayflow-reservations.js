
(function () {
  'use strict';

  var root = document.getElementById('sf-reservations');
  if (!root || root.dataset.initialized === '1') return;
  root.dataset.initialized = '1';

  var db = null;
  var profile = null;
  var isIndividualSaas = false;
  var billingAccountId = null;
  function scopeField(){return isIndividualSaas?'billing_account_id':'company_id';}
  function scopeValue(){return isIndividualSaas?billingAccountId:profile.company_id;}
  function tenantPayload(){return isIndividualSaas?{company_id:null,billing_account_id:billingAccountId}:{company_id:profile.company_id};}
  var reservations = [];
  var properties = [];
  var guests = [];
  var isSaving = false;
  var editingReservationId = null;
  var detailReservationId = null;
  var activeReservationTab = 'all';
  var showArchivedReservations = false;
  var activeReservationView = 'board';
  var reservationsPage = 1;
  var reservationsPageSize = 3;

  var tableBody = document.getElementById('sf-res-tbody');
  var searchInput = document.getElementById('sf-res-search');
  var statusFilter = document.getElementById('sf-res-status-filter');
  var propertyFilter = document.getElementById('sf-res-property-filter');
  var sourceFilter = document.getElementById('sf-res-source-filter');
  var dateFilter = document.getElementById('sf-res-date-filter');
  var boardElement = document.getElementById('sf-res-board');
  var listViewElement = document.getElementById('sf-res-list-view');
  var detailDrawer = document.getElementById('sf-res-detail-drawer');

  var modal = document.getElementById('sf-res-modal');
  var form = document.getElementById('sf-res-form');
  var newButton = document.getElementById('sf-res-new-btn');
  var closeButton = document.getElementById('sf-res-close-btn');
  var cancelButton = document.getElementById('sf-res-cancel-btn');
  var overlay = document.getElementById('sf-res-modal-overlay');
  var saveButton = document.getElementById('sf-res-save-btn');
  var revertCheckinButton = document.getElementById('sf-res-revert-checkin-btn');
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
  var guestDocumentsInput = document.getElementById('sf-res-guest-documents-input');
  var guestDocumentsList = document.getElementById('sf-res-guest-documents-list');
  var GUEST_DOCUMENTS_BUCKET = 'guest-documents';
  var GUEST_DOCUMENTS_MAX_FILES = 10;
  var GUEST_DOCUMENTS_MAX_SIZE = 10 * 1024 * 1024;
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
    'sf-res-initial-payment-amount',
    'sf-res-initial-payment-date',
    'sf-res-initial-payment-method',
    'sf-res-initial-receipt-number',
    'sf-res-initial-payment-notes',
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

  function reservationDialog(message, mode, defaultValue, confirmLabel) {
    return new Promise(function(resolve) {
      var overlay=document.createElement('div');
      overlay.style.cssText='position:fixed;inset:0;z-index:100000;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(20,24,16,.48);backdrop-filter:blur(8px);';
      var dialog=document.createElement('div');
      dialog.style.cssText='width:min(460px,100%);background:#F7F4EC;color:#27301D;border:1px solid rgba(89,102,58,.25);border-radius:18px;padding:22px;box-shadow:0 18px 60px rgba(0,0,0,.22);';
      var textNode=document.createElement('p');textNode.textContent=message;textNode.style.cssText='margin:0;line-height:1.55';dialog.appendChild(textNode);
      var field=null;
      if(mode==='prompt'){field=document.createElement('textarea');field.value=defaultValue||'';field.rows=4;field.maxLength=1000;field.style.cssText='width:100%;box-sizing:border-box;margin-top:14px;padding:12px;border:1px solid #C8CDBB;border-radius:10px;background:#fff;color:#27301D;resize:vertical';dialog.appendChild(field);}
      var actions=document.createElement('div');actions.style.cssText='display:flex;justify-content:flex-end;gap:10px;margin-top:18px';
      var cancel=document.createElement('button');cancel.type='button';cancel.textContent='Cancel';cancel.style.cssText='padding:10px 16px;border:1px solid #C8CDBB;border-radius:10px;background:transparent;color:#27301D';
      var confirm=document.createElement('button');confirm.type='button';confirm.textContent=confirmLabel||'Continue';confirm.style.cssText='padding:10px 16px;border:0;border-radius:10px;background:#59663A;color:#F7F4EC;font-weight:600';
      actions.appendChild(cancel);actions.appendChild(confirm);dialog.appendChild(actions);overlay.appendChild(dialog);document.body.appendChild(overlay);
      function finish(value){if(overlay.parentNode)overlay.parentNode.removeChild(overlay);resolve(value);}
      cancel.addEventListener('click',function(){finish(mode==='prompt'?null:false);});
      confirm.addEventListener('click',function(){finish(mode==='prompt'?field.value:true);});
      overlay.addEventListener('click',function(event){if(event.target===overlay)finish(mode==='prompt'?null:false);});
      if(field)field.focus();
    });
  }
  function confirmReservationAction(message){return reservationDialog(message,'confirm',null,'Continue');}
  function promptReservationReason(message){return reservationDialog(message,'prompt',null,'Save reason');}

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

  function requestPriceAdjustmentReason() {
    return new Promise(function (resolve) {
      var overlay = document.createElement('div');
      overlay.className = 'sf-modal-overlay sf-price-reason-overlay';
      overlay.style.cssText = 'position:fixed;inset:0;z-index:1000006;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(20,24,17,.62);backdrop-filter:blur(3px);isolation:isolate;pointer-events:auto;';
      var panel = document.createElement('div');
      panel.className = 'sf-modal-content sf-price-reason-modal';
      panel.style.cssText = 'width:min(520px,100%);background:#F7F4EC;color:#30352A;border:1px solid rgba(89,102,58,.2);border-radius:16px;box-shadow:0 24px 70px rgba(0,0,0,.28);padding:26px;';
      panel.innerHTML =
        '<div style="display:flex;align-items:center;gap:12px;margin-bottom:8px;">' +
          '<div style="width:40px;height:40px;display:flex;align-items:center;justify-content:center;border-radius:12px;background:rgba(89,102,58,.12);color:#59663A;font-size:20px;">↗</div>' +
          '<div><div style="font-size:18px;font-weight:700;color:#30352A;">Reservation Amount Adjustment</div>' +
          '<div style="font-size:13px;color:#737866;margin-top:3px;">This reason will be saved in the reservation audit history.</div></div>' +
        '</div>' +
        '<label for="sf-price-adjustment-reason" style="display:block;font-size:14px;font-weight:600;margin:18px 0 8px;">Adjustment reason <span style="color:#A33A32;">*</span></label>' +
        '<textarea id="sf-price-adjustment-reason" maxlength="1000" rows="4" placeholder="Enter why the reservation amount is being changed..." style="box-sizing:border-box;width:100%;min-height:112px;resize:vertical;border:1px solid #C9CDBD;border-radius:10px;background:#fff;color:#30352A;padding:12px 14px;font:inherit;outline:none;"></textarea>' +
        '<div class="sf-price-reason-error" role="alert" style="display:none;color:#A33A32;font-size:12px;margin-top:7px;"></div>' +
        '<div style="display:flex;justify-content:flex-end;gap:10px;margin-top:22px;">' +
          '<button type="button" data-action="cancel" style="border:1px solid #D5D8CC;background:#fff;color:#59663A;border-radius:10px;padding:10px 18px;font-weight:600;cursor:pointer;">إلغاء</button>' +
          '<button type="button" data-action="confirm" style="border:1px solid #59663A;background:#59663A;color:#fff;border-radius:10px;padding:10px 20px;font-weight:600;cursor:pointer;">تأكيد التعديل</button>' +
        '</div>';
      overlay.appendChild(panel);
      document.body.appendChild(overlay);
      var input = panel.querySelector('#sf-price-adjustment-reason');
      var error = panel.querySelector('.sf-price-reason-error');
      var finished = false;
      function close(value) {
        if (finished) return;
        finished = true;
        document.removeEventListener('keydown', onKeydown);
        if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
        resolve(value);
      }
      function onKeydown(event) {
        if (event.key === 'Escape') close(null);
        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) confirm();
      }
      function confirm() {
        var value = String(input.value || '').trim();
        if (!value) {
          error.textContent = 'Please enter a reason for changing the reservation amount.';
          error.style.display = 'block';
          input.focus();
          return;
        }
        if (value.length > 1000) {
          error.textContent = 'The reason must be 1,000 characters or fewer.';
          error.style.display = 'block';
          input.focus();
          return;
        }
        close(value);
      }
      panel.querySelector('[data-action="cancel"]').addEventListener('click', function () { close(null); });
      panel.querySelector('[data-action="confirm"]').addEventListener('click', confirm);
      overlay.addEventListener('click', function (event) { if (event.target === overlay) close(null); });
      document.addEventListener('keydown', onKeydown);
      input.addEventListener('input', function () { error.style.display = 'none'; });
      window.setTimeout(function () { input.focus(); }, 0);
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
        id === 'sf-res-initial-payment-amount'
      ) {
        element.value = '0';
      } else {
        element.value = '';
      }
    });

    if (newGuestFields) {
      newGuestFields.style.display = 'none';
    }
    if(guestDocumentsInput)guestDocumentsInput.value='';
    if(guestDocumentsList)guestDocumentsList.innerHTML='';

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
    var source = sourceFilter ? sourceFilter.value : 'all';
    var dateRange = dateFilter ? dateFilter.value : 'all';
    var today = new Date();
    today.setHours(0,0,0,0);
    var todayString = [today.getFullYear(), String(today.getMonth()+1).padStart(2,'0'), String(today.getDate()).padStart(2,'0')].join('-');
    var end7 = new Date(today); end7.setDate(end7.getDate()+7);
    var end30 = new Date(today); end30.setDate(end30.getDate()+30);
    function dateString(d){return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');}

    return reservations.filter(function (reservation) {
      var guest = getGuest(reservation.guest_id);
      var guestName = guest ? guest.full_name : '';

      var matchesSearch =
        !search ||
        String(guestName).toLowerCase().includes(search) ||
        getPropertyName(reservation.property_id).toLowerCase().includes(search) ||
        String(reservation.booking_source || '').toLowerCase().includes(search);

      var state = reservation.reservation_status;
      var matchesStatus = status === 'all' || state === status;
      if (activeReservationTab === 'confirmed') matchesStatus = state === 'Confirmed';
      else if (activeReservationTab === 'checkedin') matchesStatus = state === 'Checked In';
      else if (activeReservationTab === 'upcoming') {
        var tabToday = new Date();
        var tabTodayKey = [tabToday.getFullYear(),String(tabToday.getMonth()+1).padStart(2,'0'),String(tabToday.getDate()).padStart(2,'0')].join('-');
        matchesStatus = state === 'Pending' || (state === 'Confirmed' && reservation.check_in && reservation.check_in > tabTodayKey);
      }
      else if (activeReservationTab === 'completed') matchesStatus = state === 'Checked Out';
      else if (activeReservationTab === 'cancelled') matchesStatus = state === 'Cancelled' || state === 'No Show';
      else if (activeReservationTab === 'outstanding') {
        var outstandingBalance = Math.max(0, Number(reservation.total_amount || 0) - Number(reservation.paid_amount || 0));
        matchesStatus = ['Cancelled', 'No Show'].indexOf(state) === -1 && outstandingBalance > 0.009;
      }
      else if (activeReservationTab === 'all') matchesStatus = true;

      var matchesProperty = propertyId === 'all' || String(reservation.property_id) === String(propertyId);
      var matchesSource = source === 'all' || String(reservation.booking_source || '').toLowerCase() === source.toLowerCase();
      var matchesDate = true;
      if (dateRange === 'next7') matchesDate = !!reservation.check_in && reservation.check_in >= todayString && reservation.check_in <= dateString(end7);
      else if (dateRange === 'next30') matchesDate = !!reservation.check_in && reservation.check_in >= todayString && reservation.check_in <= dateString(end30);
      else if (dateRange === 'current') matchesDate = state === 'Checked In';
      else if (dateRange === 'past') matchesDate = !!reservation.check_out && reservation.check_out < todayString;

      return matchesSearch && matchesStatus && matchesProperty && matchesSource && matchesDate;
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


  function reservationCategory(reservation) {
    var status = reservation.reservation_status;
    if (status === 'Confirmed') {
      var today = new Date();
      var todayKey = [today.getFullYear(),String(today.getMonth()+1).padStart(2,'0'),String(today.getDate()).padStart(2,'0')].join('-');
      return reservation.check_in && reservation.check_in > todayKey ? 'upcoming' : 'confirmed';
    }
    if (status === 'Checked In') return 'checkedin';
    if (status === 'Pending') return 'upcoming';
    if (status === 'Checked Out') return 'completed';
    if (status === 'Cancelled' || status === 'No Show') return 'cancelled';
    return 'upcoming';
  }

  function stayNights(reservation) {
    if (!reservation.check_in || !reservation.check_out) return '—';
    var a = new Date(reservation.check_in + 'T00:00:00Z');
    var b = new Date(reservation.check_out + 'T00:00:00Z');
    return Math.max(0, Math.round((b-a)/86400000));
  }

  function sourceMark(source) {
    var value = String(source || 'Direct').toLowerCase();
    if (value.indexOf('airbnb') !== -1) return 'AB';
    if (value.indexOf('booking') !== -1) return 'B';
    if (value.indexOf('whatsapp') !== -1) return 'WA';
    if (value.indexOf('phone') !== -1) return 'PH';
    return 'DIR';
  }

  function renderReservationCard(reservation) {
    var guest = getGuest(reservation.guest_id);
    var guestName = guest ? guest.full_name : 'Unknown Guest';
    var propertyName = getPropertyName(reservation.property_id);
    var nights = stayNights(reservation);
    var guestsCount = Number(reservation.adults || 0) + Number(reservation.children || 0);
    var status = reservation.reservation_status || 'Pending';
    var category = reservationCategory(reservation);
    var statusClass = category === 'checkedin' ? 'checked' : category === 'completed' ? 'done' : category === 'cancelled' ? 'cancelled' : category === 'upcoming' ? 'pending' : '';
    var actions = '';
    if (status === 'Confirmed') actions += '<button type="button" data-action="checkin" data-id="' + escapeHTML(reservation.id) + '">Check-in</button>';
    if (status === 'Checked In') actions += '<button type="button" data-action="checkout" data-id="' + escapeHTML(reservation.id) + '">Check-out</button>';
    if (status === 'Confirmed' || status === 'Checked In') actions += '<button type="button" data-action="extend" data-id="' + escapeHTML(reservation.id) + '">Extend</button>';
    actions += '<button type="button" data-action="payments" data-id="' + escapeHTML(reservation.id) + '">Payments</button>';
    var coverMarkup = reservation.cover_photo_url
      ? '<img class="sf-res-card-cover-image" src="' + escapeHTML(reservation.cover_photo_url) + '" alt="' + escapeHTML(propertyName) + ' cover" loading="lazy">'
      : '<div class="sf-res-card-cover-placeholder" aria-label="No unit cover photo"><span>▧</span></div>';
    return '<article class="sf-res-booking-card" tabindex="0" role="button" data-reservation-card="' + escapeHTML(reservation.id) + '" aria-label="View reservation for ' + escapeHTML(guestName) + '">' +
      '<div class="sf-res-card-cover">' + coverMarkup + '</div><div class="sf-res-card-content">' +
      '<div class="sf-res-card-top"><span class="sf-res-source-mark" title="' + escapeHTML(reservation.booking_source || 'Direct') + '">' + sourceMark(reservation.booking_source) + '</span>' +
      '<div class="sf-res-card-guest"><strong>' + escapeHTML(guestName) + '</strong><span class="sf-res-card-unit">' + escapeHTML(propertyName) + '</span></div></div>' +
      '<div class="sf-res-card-meta"><span>▣ ' + formatDate(reservation.check_in) + ' – ' + formatDate(reservation.check_out) + '</span><span>◷ ' + nights + ' nights</span><span>♙ ' + guestsCount + ' guests</span></div>' +
      '<div class="sf-res-card-footer"><span class="sf-res-card-amount">' + formatMoney(reservation.total_amount, reservation.currency) + '</span><span class="sf-res-card-status ' + statusClass + '">' + escapeHTML(status) + '</span><span class="sf-res-card-payment">' + escapeHTML(reservation.payment_status || 'Unpaid') + '</span></div>' +
      '<div class="sf-res-card-actions">' + actions + '</div></div></article>';
  }

  function renderBoard(filteredItems) {
    if (!boardElement) return;
    var filtered = filteredItems || getFilteredReservations();
    var groups = {confirmed:[],checkedin:[],upcoming:[],completed:[],cancelled:[]};
    filtered.forEach(function (r) { groups[reservationCategory(r)].push(r); });
    Object.keys(groups).forEach(function (key) {
      var list = groups[key];
      var container = document.getElementById('sf-res-board-' + key);
      var count = document.getElementById('sf-res-board-' + key + '-count');
      if (count) count.textContent = list.length;
      var latestItems = list.slice((reservationsPage - 1) * 3, reservationsPage * 3);
      if (container) container.innerHTML = latestItems.length ? latestItems.map(renderReservationCard).join('') : '<div class="sf-res-board-empty">No reservations</div>';
    });
    var counts = {
      all: reservations.length,
      confirmed: reservations.filter(function(r){return r.reservation_status==='Confirmed';}).length,
      checkedin: reservations.filter(function(r){return r.reservation_status==='Checked In';}).length,
      upcoming: reservations.filter(function(r){
        if(r.reservation_status==='Pending')return true;
        var d=new Date();var key=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
        return r.reservation_status==='Confirmed'&&r.check_in&&r.check_in>key;
      }).length,
      completed: reservations.filter(function(r){return r.reservation_status==='Checked Out';}).length,
      cancelled: reservations.filter(function(r){return r.reservation_status==='Cancelled'||r.reservation_status==='No Show';}).length,
      outstanding: reservations.filter(function(r){return ['Cancelled','No Show'].indexOf(r.reservation_status)===-1 && Number(r.total_amount||0)-Number(r.paid_amount||0)>0.009;}).length
    };
    Object.keys(counts).forEach(function(key){var el=document.getElementById('sf-res-count-'+key);if(el)el.textContent=counts[key];});
    var summary=document.getElementById('sf-res-results-summary');
    if(summary)summary.textContent=filtered.length+' reservation'+(filtered.length===1?'':'s')+' shown';
  }

  function renderOutstandingPayments(items, allItems) {
    var section = document.getElementById('sf-res-outstanding');
    var tbody = document.getElementById('sf-res-outstanding-tbody');
    var mobile = document.getElementById('sf-res-outstanding-mobile');
    if (!section || !tbody || !mobile) return;
    var eligible = items || getFilteredReservations();
    var summaryItems = allItems || eligible;
    var currencyTotals = {};
    summaryItems.forEach(function(r) {
      var currency = String(r.currency || 'EGP').trim().toUpperCase();
      var remaining = Math.max(0, Number(r.total_amount || 0) - Number(r.paid_amount || 0));
      currencyTotals[currency] = (currencyTotals[currency] || 0) + remaining;
    });
    var countEl = document.getElementById('sf-res-outstanding-count');
    var egpEl = document.getElementById('sf-res-outstanding-egp');
    var usdEl = document.getElementById('sf-res-outstanding-usd');
    var otherEl = document.getElementById('sf-res-outstanding-other');
    if (countEl) countEl.textContent = String(summaryItems.length);
    if (egpEl) egpEl.textContent = formatMoney(currencyTotals.EGP || 0, 'EGP');
    if (usdEl) usdEl.textContent = formatMoney(currencyTotals.USD || 0, 'USD');
    if (otherEl) {
      var otherCurrencies = Object.keys(currencyTotals).filter(function(currency) {
        return currency !== 'EGP' && currency !== 'USD' && currencyTotals[currency] > 0.009;
      }).sort();
      otherEl.hidden = !otherCurrencies.length;
      otherEl.textContent = otherCurrencies.length
        ? 'Other currencies (kept separate): ' + otherCurrencies.map(function(currency) {
            return formatMoney(currencyTotals[currency], currency);
          }).join(' · ')
        : '';
    }
    function row(r) {
      var guest = getGuest(r.guest_id);
      var remaining = Math.max(0, Number(r.total_amount || 0) - Number(r.paid_amount || 0));
      var paid = Number(r.paid_amount || 0);
      var guestName = guest ? guest.full_name : 'Unknown Guest';
      var paymentState = paid > 0.009 ? 'Partially paid' : 'Unpaid';
      return '<tr><td><strong>' + escapeHTML(guestName) + '</strong><small>' + escapeHTML(getPropertyName(r.property_id)) + '</small></td>' +
        '<td>' + formatDate(r.check_in) + ' – ' + formatDate(r.check_out) + '</td>' +
        '<td><span class="sf-res-outstanding-status">' + escapeHTML(r.reservation_status) + '</span><small>' + paymentState + '</small></td>' +
        '<td>' + formatMoney(r.total_amount, r.currency) + '</td><td>' + formatMoney(paid, r.currency) + '</td>' +
        '<td class="sf-res-outstanding-balance">' + formatMoney(remaining, r.currency) + '</td>' +
        '<td><button type="button" data-action="payments" data-id="' + escapeHTML(r.id) + '">Record payment</button></td></tr>';
    }
    tbody.innerHTML = eligible.length ? eligible.map(row).join('') :
      '<tr><td colspan="7" class="sf-res-empty">No outstanding payments for confirmed, checked-in, or checked-out reservations.</td></tr>';
    mobile.innerHTML = eligible.length ? eligible.map(function(r) {
      var guest = getGuest(r.guest_id);
      var remaining = Math.max(0, Number(r.total_amount || 0) - Number(r.paid_amount || 0));
      var paid = Number(r.paid_amount || 0);
      return '<article class="sf-res-outstanding-card"><header><div><strong>' + escapeHTML(guest ? guest.full_name : 'Unknown Guest') + '</strong><small>' + escapeHTML(getPropertyName(r.property_id)) + '</small></div><span>' + escapeHTML(r.reservation_status) + '</span></header>' +
        '<div class="sf-res-outstanding-dates">' + formatDate(r.check_in) + ' – ' + formatDate(r.check_out) + '</div>' +
        '<div class="sf-res-outstanding-card-values"><div><small>Total</small><strong>' + formatMoney(r.total_amount,r.currency) + '</strong></div><div><small>Paid</small><strong>' + formatMoney(paid,r.currency) + '</strong></div><div><small>Remaining</small><strong class="sf-res-outstanding-balance">' + formatMoney(remaining,r.currency) + '</strong></div></div>' +
        '<button type="button" data-action="payments" data-id="' + escapeHTML(r.id) + '">Record payment</button></article>';
    }).join('') : '<div class="sf-res-board-empty">No outstanding payments for confirmed, checked-in, or checked-out reservations.</div>';
  }

  function renderReservationViews(resetPage) {
    if (resetPage === true) reservationsPage = 1;
    var isPaymentVerificationTab = activeReservationTab === 'payment_verification';
    var verificationSection = document.getElementById('sf-res-payment-verification');
    if (verificationSection) {
      verificationSection.hidden = !isPaymentVerificationTab;
      verificationSection.style.display = isPaymentVerificationTab ? 'block' : 'none';
    }
    var filterBar = root.querySelector('.sf-res-filters');
    if (filterBar) filterBar.style.display = isPaymentVerificationTab ? 'none' : '';
    var pagination = root.querySelector('.sf-res-pagination');
    if (pagination) pagination.style.display = isPaymentVerificationTab ? 'none' : '';
    if (isPaymentVerificationTab) {
      if (boardElement) boardElement.style.display = 'none';
      if (listViewElement) listViewElement.style.display = 'none';
      var outstandingPanel = document.getElementById('sf-res-outstanding');
      if (outstandingPanel) outstandingPanel.style.display = 'none';
      var switcher = root.querySelector('.sf-res-view-switch');
      if (switcher) switcher.style.display = 'none';
      return;
    }
    var filtered = getFilteredReservations();
    var totalPages;

    if (activeReservationTab === 'outstanding') {
      reservationsPageSize = 5;
      totalPages = Math.max(1, Math.ceil(filtered.length / 5));
      if (reservationsPage > totalPages) reservationsPage = totalPages;
      if (reservationsPage < 1) reservationsPage = 1;
      var outstandingStart = (reservationsPage - 1) * 5;
      renderOutstandingPayments(filtered.slice(outstandingStart, outstandingStart + 5), filtered);
      renderBoard([]);
      renderTable([]);
    } else if (activeReservationView === 'board') {
      // Each board column paginates independently in groups of three.
      reservationsPageSize = 3;
      var groupedCounts = {confirmed:0,checkedin:0,upcoming:0,completed:0,cancelled:0};
      filtered.forEach(function (r) { groupedCounts[reservationCategory(r)]++; });
      totalPages = Math.max(1, ...Object.keys(groupedCounts).map(function (key) {
        return Math.ceil(groupedCounts[key] / 3);
      }));
      if (reservationsPage > totalPages) reservationsPage = totalPages;
      if (reservationsPage < 1) reservationsPage = 1;
      renderBoard(filtered);
      renderTable([]);
    } else {
      reservationsPageSize = 5;
      totalPages = Math.max(1, Math.ceil(filtered.length / 5));
      if (reservationsPage > totalPages) reservationsPage = totalPages;
      if (reservationsPage < 1) reservationsPage = 1;
      var start = (reservationsPage - 1) * 5;
      renderTable(filtered.slice(start, start + 5));
      renderBoard([]);
    }

    var isOutstandingTab = activeReservationTab === 'outstanding';
    var outstandingSection = document.getElementById('sf-res-outstanding');
    if (outstandingSection) {
      outstandingSection.hidden = !isOutstandingTab;
      outstandingSection.style.display = isOutstandingTab ? 'block' : 'none';
    }
    if (boardElement) {
      boardElement.hidden = isOutstandingTab || activeReservationView !== 'board';
      boardElement.style.display = !isOutstandingTab && activeReservationView === 'board' ? 'grid' : 'none';
    }
    if (listViewElement) {
      listViewElement.hidden = isOutstandingTab || activeReservationView !== 'list';
      listViewElement.style.display = !isOutstandingTab && activeReservationView === 'list' ? 'block' : 'none';
    }
    var viewSwitch = root.querySelector('.sf-res-view-switch');
    if (viewSwitch) { viewSwitch.style.visibility = isOutstandingTab ? 'hidden' : 'visible'; viewSwitch.style.display = isOutstandingTab ? 'none' : ''; }

    root.querySelectorAll('[data-res-view]').forEach(function(button){
      var active=button.getAttribute('data-res-view')===activeReservationView;
      button.classList.toggle('active',active);
      button.setAttribute('aria-pressed',active?'true':'false');
    });

    var summary = document.getElementById('sf-res-results-summary');
    var pageLabel = document.getElementById('sf-res-page-label');
    var prev = document.getElementById('sf-res-page-prev');
    var next = document.getElementById('sf-res-page-next');
    var paginationControls = root.querySelector('.sf-res-pagination-controls');
    if (summary) {
      summary.textContent = activeReservationTab === 'outstanding'
        ? 'Showing ' + (filtered.length ? (reservationsPage - 1) * 5 + 1 : 0) + '–' + Math.min(reservationsPage * 5, filtered.length) + ' of ' + filtered.length + ' outstanding reservations'
        : activeReservationView === 'board'
        ? 'Showing 3 per status · ' + filtered.length + ' matching reservations'
        : 'Showing ' + (filtered.length ? (reservationsPage - 1) * 5 + 1 : 0) + '–' + Math.min(reservationsPage * 5, filtered.length) + ' of ' + filtered.length + ' reservations';
    }
    if (pageLabel) pageLabel.textContent = 'Page ' + reservationsPage + ' of ' + totalPages;
    if (prev) prev.disabled = reservationsPage <= 1;
    if (next) next.disabled = reservationsPage >= totalPages;
    if (paginationControls) paginationControls.style.display = '';
  }

  function openReservationDetails(id) {
    var reservation=reservations.find(function(r){return String(r.id)===String(id);});
    var drawer=document.getElementById('sf-res-detail-drawer');
    var content=document.getElementById('sf-res-detail-content');
    var actions=document.getElementById('sf-res-detail-actions');
    if(!reservation||!drawer||!content||!actions)return;
    detailReservationId=reservation.id;
    var guest=getGuest(reservation.guest_id);
    var detailCover = reservation.cover_photo_url
      ? '<img class="sf-res-detail-cover" src="' + escapeHTML(reservation.cover_photo_url) + '" alt="' + escapeHTML(getPropertyName(reservation.property_id)) + ' cover">'
      : '<div class="sf-res-detail-cover-placeholder">▧ No cover photo</div>';
    var fields=[
      ['Guest',guest?guest.full_name:'Unknown Guest'],
      ['Phone',guest&&guest.phone?guest.phone:'—'],
      ['Property / Unit',getPropertyName(reservation.property_id)],
      ['Check-in',formatDate(reservation.check_in)],
      ['Check-out',formatDate(reservation.check_out)],
      ['Length of stay',stayNights(reservation)+' nights'],
      ['Guests',Number(reservation.adults||0)+' adults · '+Number(reservation.children||0)+' children'],
      ['Booking source',reservation.booking_source||'Direct'],
      ['Reservation status',reservation.reservation_status||'—'],
      ['Payment status',reservation.payment_status||'Unpaid'],
      ['Total amount',formatMoney(reservation.total_amount,reservation.currency)],
      ['Paid amount',formatMoney(reservation.paid_amount,reservation.currency)],
      ['Balance',formatMoney(Math.max(0,Number(reservation.total_amount||0)-Number(reservation.paid_amount||0)),reservation.currency)],
      ['Special requests',reservation.special_requests||'—'],
      ['Internal notes',reservation.internal_notes||'—']
    ];
    content.innerHTML=detailCover + '<div class="sf-res-detail-fields">' + fields.map(function(f,i){return '<div class="sf-res-detail-field '+(i>=13?'wide':'')+'"><small>'+escapeHTML(f[0])+'</small><strong>'+escapeHTML(String(f[1]))+'</strong></div>';}).join('') + '</div>';
    var buttons='';
    if(reservation.reservation_status==='Confirmed')buttons+='<button type="button" class="primary" data-action="checkin" data-id="'+escapeHTML(reservation.id)+'">Check-in</button>';
    if(reservation.reservation_status==='Checked In')buttons+='<button type="button" class="primary" data-action="checkout" data-id="'+escapeHTML(reservation.id)+'">Check-out</button>';
    if(['Confirmed','Checked In'].indexOf(reservation.reservation_status)!==-1)buttons+='<button type="button" data-action="extend" data-id="'+escapeHTML(reservation.id)+'">Extend stay</button>';
    if((profile.role==='owner'||profile.role==='admin') && ['Confirmed','Checked In'].indexOf(reservation.reservation_status)!==-1)buttons+='<button type="button" class="danger" data-action="cancel-start" data-id="'+escapeHTML(reservation.id)+'">Cancel reservation</button>';
    buttons+='<button type="button" data-action="payments" data-id="'+escapeHTML(reservation.id)+'">Payments</button>';
    var registrationSource=String(reservation.booking_source||'').toLowerCase();
    var canRegisterGuest=
      (registrationSource.indexOf('airbnb')!==-1 || registrationSource.indexOf('booking.com')!==-1) &&
      ['Cancelled','No Show'].indexOf(reservation.reservation_status)===-1;
    if(canRegisterGuest)buttons+='<button type="button" class="primary" data-action="guest-registration" data-id="'+escapeHTML(reservation.id)+'">Generate Guest Registration Link</button>';
    buttons+='<button type="button" class="primary sf-res-detail-edit" data-action="edit" data-id="'+escapeHTML(reservation.id)+'">Edit reservation</button>';
    if((profile.role==='owner'||profile.role==='admin') && ['Cancelled','No Show','Checked Out'].indexOf(reservation.reservation_status)!==-1)buttons+='<button type="button" class="danger sf-res-detail-delete" data-action="delete" data-id="'+escapeHTML(reservation.id)+'">Archive reservation</button>';
    actions.innerHTML=buttons;
    document.getElementById('sf-res-detail-title').textContent=guest?guest.full_name:'Reservation details';
    document.getElementById('sf-res-detail-subtitle').textContent=getPropertyName(reservation.property_id)+' · '+formatDate(reservation.check_in)+' – '+formatDate(reservation.check_out);
    drawer.classList.add('open');drawer.setAttribute('aria-hidden','false');document.body.style.overflow='hidden';
  }

  function closeReservationDetails() {
    var drawer=document.getElementById('sf-res-detail-drawer');
    if(drawer){drawer.classList.remove('open');drawer.setAttribute('aria-hidden','true');}
    document.body.style.overflow='';detailReservationId=null;
  }

  var latestGuestRegistrationUrl = '';

  async function createGuestRegistrationLink(id) {
    var reservation=reservations.find(function(r){return String(r.id)===String(id);});
    if(!reservation||!db)return;
    var button=root.querySelector('#sf-res-detail-actions [data-action="guest-registration"]');
    if(button){button.disabled=true;button.textContent='Generating link…';}
    try{
      var result=await db.rpc('sf_create_guest_registration_link',{p_reservation_id:id});
      if(result.error)throw result.error;
      var data=result.data||{};
      if(!data.success||!data.url)throw new Error('The registration link was not returned.');
      latestGuestRegistrationUrl=data.url;
      var content=document.getElementById('sf-res-detail-content');
      if(content){
        var oldCard=content.querySelector('.sf-guest-reg-link-card');
        if(oldCard)oldCard.remove();
        var card=document.createElement('section');
        card.className='sf-guest-reg-link-card';
        card.innerHTML='<div class="sf-guest-reg-link-head"><span>✓</span><div><strong>Registration link created</strong><small>Share this secure link with your guest.</small></div></div><input class="sf-guest-reg-link-value" type="text" readonly aria-label="Guest registration link"><div class="sf-guest-reg-link-foot"><small>Expires: '+escapeHTML(new Date(data.expires_at).toLocaleString())+'</small><button type="button" class="sf-guest-reg-copy" data-action="copy-guest-registration">Copy link</button></div>';
        content.appendChild(card);
        card.querySelector('input').value=data.url;
      }
      try{await navigator.clipboard.writeText(data.url);var copyBtn=content&&content.querySelector('.sf-guest-reg-copy');if(copyBtn)copyBtn.textContent='Copied';}catch(copyError){}
    }catch(error){
      showNotice(error.message||'Could not create the Guest Registration link.');
    }finally{
      if(button){button.disabled=false;button.textContent='Generate Guest Registration Link';}
    }
  }

  async function submitReservationCancellation(id) {
    var editor=root.querySelector('.sf-res-cancel-editor');
    var reasonField=editor&&editor.querySelector('textarea');
    var reason=reasonField?reasonField.value.trim():'';
    if(!reason){showNotice('Enter a cancellation reason before continuing.');if(reasonField)reasonField.focus();return;}
    if(reason.length>1000){showNotice('The cancellation reason cannot exceed 1000 characters.');return;}
    var submit=editor.querySelector('[data-action="cancel-confirm"]');
    if(submit){submit.disabled=true;submit.textContent='Cancelling…';}
    try{
      var result=await db.rpc(isIndividualSaas?'sf_cancel_reservation_personal':'sf_cancel_reservation',{p_reservation_id:id,p_reason:reason});
      if(result.error)throw result.error;
      if(!result.data||result.data.success!==true)throw new Error('Reservation cancellation was not confirmed.');
      closeReservationDetails();
      await loadReservations();
      if (!isIndividualSaas) await refreshPropertyOccupancy();
      showNotice('Reservation cancelled. The reason was saved in the audit log.');
    }catch(error){
      showNotice('Could not cancel reservation: '+(error.message||'Unknown error'));
      if(submit){submit.disabled=false;submit.textContent='Confirm cancellation';}
    }
  }

  function startReservationCancellation(id) {
    var actions=root.querySelector('#sf-res-detail-actions');
    if(!actions||actions.querySelector('.sf-res-cancel-editor'))return;
    var editor=document.createElement('div');
    editor.className='sf-res-cancel-editor';
    editor.innerHTML='<label for="sf-res-cancel-reason">Cancellation reason</label><textarea id="sf-res-cancel-reason" maxlength="1000" rows="3" placeholder="Explain why this reservation is being cancelled"></textarea><div><button type="button" data-action="cancel-dismiss">Keep reservation</button><button type="button" class="danger" data-action="cancel-confirm" data-id="'+escapeHTML(id)+'">Confirm cancellation</button></div>';
    actions.appendChild(editor);
    var field=editor.querySelector('textarea');if(field)field.focus();
  }

  function handleReservationAction(action,id) {
    if(!id||isSaving)return;
    if(action==='guest-registration'){createGuestRegistrationLink(id);return;}
    if(action==='cancel-start'){startReservationCancellation(id);return;}
    if(action==='cancel-confirm'){submitReservationCancellation(id);return;}
    if(action==='cancel-dismiss'){var cancelEditor=root.querySelector('.sf-res-cancel-editor');if(cancelEditor)cancelEditor.remove();return;}
    if(action==='copy-guest-registration'){if(latestGuestRegistrationUrl){navigator.clipboard.writeText(latestGuestRegistrationUrl).then(function(){var b=root.querySelector('.sf-guest-reg-copy');if(b)b.textContent='Copied';}).catch(function(){showNotice('Copy was blocked by your browser. Select and copy the link manually.');});}return;}
    if(action==='extend'){closeReservationDetails();openExtendModal(id);}
    else if(action==='payments'){closeReservationDetails();openPaymentModal(id);}
    else if(action==='edit'){closeReservationDetails();editReservation(id);}
    else if(action==='delete'){closeReservationDetails();deleteReservation(id);}
    else if(action==='checkin'){closeReservationDetails();updateReservationStatus(id,'checkin');}
    else if(action==='checkout'){closeReservationDetails();updateReservationStatus(id,'checkout');}
  }

  function renderTable(pageItems) {
    if (!tableBody) return;

    ensureActionsHeader();

    var filtered = pageItems || getFilteredReservations();

    if (!filtered.length) {
      tableBody.innerHTML =
        '<tr><td colspan="10" class="sf-res-empty">' +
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

        '<td class="sf-res-table-cover-cell">' +
          (reservation.cover_photo_url
            ? '<img class="sf-res-table-cover" src="' + escapeHTML(reservation.cover_photo_url) + '" alt="' + escapeHTML(getPropertyName(reservation.property_id)) + ' cover" loading="lazy">'
            : '<span class="sf-res-table-cover-placeholder" aria-label="No cover photo">▧</span>') +
        '</td>' +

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

  (['Confirmed','Checked In'].indexOf(reservation.reservation_status)!==-1
    ? '<button type="button" class="sf-res-edit-btn" data-action="extend" data-id="' + escapeHTML(reservation.id) + '">Extend</button> ' : '') +
  '<button type="button" class="sf-res-edit-btn" data-action="payments" data-id="' +
    escapeHTML(reservation.id) + '">Payments</button> ' +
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


  function populateSourceFilter() {
    if (!sourceFilter) return;
    var sources=[];
    reservations.forEach(function(r){var source=String(r.booking_source||'Direct');if(sources.indexOf(source)===-1)sources.push(source);});
    sources.sort();
    var current=sourceFilter.value||'all';
    sourceFilter.innerHTML='<option value="all">All Sources</option>'+sources.map(function(source){return '<option value="'+escapeHTML(source)+'">'+escapeHTML(source)+'</option>';}).join('');
    if(sources.indexOf(current)!==-1)sourceFilter.value=current;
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
      .eq(scopeField(), scopeValue())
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
      .eq(scopeField(), scopeValue())
      .order('created_at', { ascending: false });

    if (result.error) throw result.error;

    guests = result.data || [];

    populateGuests();
  }

  async function loadReservationCoverPhotos(items) {
    if (!items || !items.length) return;
    items.forEach(function (reservation) { reservation.cover_photo_url = null; });
    var propertyIds = [];
    items.forEach(function (reservation) {
      var id = reservation.property_id ? String(reservation.property_id) : '';
      if (id && propertyIds.indexOf(id) === -1) propertyIds.push(id);
    });
    if (!propertyIds.length) return;
    try {
      var mediaResult = await db.from('property_media')
        .select('id,property_id,storage_path,display_order,is_cover')
        .eq(scopeField(), scopeValue())
        .in('property_id', propertyIds)
        .order('display_order', { ascending: true });
      if (mediaResult.error) throw mediaResult.error;
      var mediaByProperty = {};
      (mediaResult.data || []).forEach(function (media) {
        var key = String(media.property_id);
        if (!mediaByProperty[key]) mediaByProperty[key] = [];
        mediaByProperty[key].push(media);
      });
      var covers = [];
      propertyIds.forEach(function (propertyId) {
        var list = mediaByProperty[propertyId] || [];
        list.sort(function (a, b) {
          if (a.is_cover !== b.is_cover) return a.is_cover ? -1 : 1;
          return Number(a.display_order || 0) - Number(b.display_order || 0);
        });
        if (list.length) covers.push(list[0]);
      });
      var nextIndex = 0;
      async function signWorker() {
        while (nextIndex < covers.length) {
          var media = covers[nextIndex++];
          try {
            var signed = await db.storage.from('property-media')
              .createSignedUrl(media.storage_path, 3600);
            media._reservation_signed_url =
              !signed.error && signed.data ? signed.data.signedUrl : null;
          } catch (error) {
            media._reservation_signed_url = null;
            console.warn('Reservation cover image could not be signed:', error);
          }
        }
      }
      await Promise.all(Array.from({ length: Math.min(3, covers.length) }, signWorker));
      var coverByProperty = {};
      covers.forEach(function (media) {
        coverByProperty[String(media.property_id)] = media._reservation_signed_url || null;
      });
      items.forEach(function (reservation) {
        reservation.cover_photo_url = coverByProperty[String(reservation.property_id)] || null;
      });
    } catch (error) {
      console.warn('Reservation cover photos are temporarily unavailable:', error);
    }
  }

  async function loadReservations() {
  var query = db
    .from('reservations')
    .select(
      'id, company_id, property_id, guest_id, check_in, check_out, ' +
      'adults, children, reservation_status, booking_source, ' +
      'total_amount, paid_amount, currency, payment_status, ' +
      'special_requests, internal_notes, created_at, archived_at'
    )
    .eq(scopeField(), scopeValue());

  query = showArchivedReservations
    ? query.not('archived_at', 'is', null)
    : query.is('archived_at', null);

  var result = await query.order('created_at', { ascending: false });

  if (result.error) throw result.error;

  reservations = result.data || [];
  await loadReservationCoverPhotos(reservations);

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
      .eq(scopeField(), scopeValue())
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
  populateSourceFilter();
  renderReservationViews();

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
    var initialSection = document.getElementById('sf-res-initial-payment-section');
    var existingSummary = document.getElementById('sf-res-existing-payment-summary');
    if (initialSection) initialSection.style.display = reservation ? 'none' : 'block';
    if (existingSummary) existingSummary.style.display = reservation ? 'block' : 'none';

    // Refresh the dropdown for the selected reservation.
    populateReservationProperties(
      reservation ? reservation.property_id : null
    );

    setModalTitle(!!reservation);

    if (revertCheckinButton) {
      var canRevertCheckinRole = !!profile && (
        profile.role === 'owner' ||
        profile.role === 'admin' ||
        profile.role === 'super_admin' ||
        profile.is_super_admin === true
      );
      var showRevertCheckin = !!reservation &&
        reservation.reservation_status === 'Checked In' &&
        canRevertCheckinRole;
      revertCheckinButton.hidden = !showRevertCheckin;
      revertCheckinButton.style.display = showRevertCheckin ? 'inline-flex' : 'none';
      revertCheckinButton.disabled = false;
      revertCheckinButton.textContent = 'Revert Check-in';
    }

    if (reservation) {
      setValue('sf-res-form-property', reservation.property_id);
      setValue('sf-res-form-guest', reservation.guest_id);

      setValue('sf-res-checkin', reservation.check_in);
      setValue('sf-res-checkout', reservation.check_out);

      setValue('sf-res-adults', reservation.adults);
      setValue('sf-res-children', reservation.children);

      setValue('sf-res-total', reservation.total_amount);
      var paidSummary = document.getElementById('sf-res-existing-paid');
      var statusSummary = document.getElementById('sf-res-existing-payment-status');
      if (paidSummary) paidSummary.textContent = formatMoney(reservation.paid_amount, reservation.currency);
      if (statusSummary) statusSummary.textContent = ' · ' + (reservation.payment_status || 'Unpaid');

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

    var result = await db.rpc(isIndividualSaas?'checkin_reservation_personal':'checkin_reservation', {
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
  
  async function revertReservationCheckin() {
    if (isSaving || !editingReservationId) return;

    var reservation = reservations.find(function (item) {
      return String(item.id) === String(editingReservationId);
    });

    if (!reservation || reservation.reservation_status !== 'Checked In') {
      showNotice('Only a Checked In reservation can be reverted. Refresh the page and try again.');
      return;
    }

    var canRevert = !!profile && (
      profile.role === 'owner' ||
      profile.role === 'admin' ||
      profile.role === 'super_admin' ||
      profile.is_super_admin === true
    );
    if (!canRevert) {
      showNotice('You do not have permission to revert this check-in.');
      return;
    }

    var reason = await promptReservationReason('Enter the reason for reverting this check-in (at least 8 characters):');
    if (reason === null) return;
    reason = String(reason).trim();
    if (reason.length < 8 || reason.length > 1000) {
      showNotice('Please enter a reason between 8 and 1000 characters.');
      return;
    }

    if (!(await confirmReservationAction('Revert this reservation from Checked In to Confirmed?'))) return;

    var reservationId = editingReservationId;
    isSaving = true;
    if (revertCheckinButton) {
      revertCheckinButton.disabled = true;
      revertCheckinButton.textContent = 'Processing...';
    }

    try {
      var result = await db.rpc(isIndividualSaas?'sf_revert_reservation_checkin_personal':'sf_revert_reservation_checkin', {
        p_reservation_id: reservationId,
        p_reason: reason
      });
      if (result.error) throw result.error;
      if (!result.data || result.data.success !== true || result.data.new_status !== 'Confirmed') {
        throw new Error('The reservation status was not reverted. Please refresh and verify its current status.');
      }

      if (modal) modal.style.display = 'none';
      resetFields();
      hideFormMessage();
      editingReservationId = null;
      setModalTitle(false);
      showNotice('Check-in reverted. Reservation is now Confirmed.');

      try {
        if (!isIndividualSaas) await refreshPropertyOccupancy();
        await loadReservations();
      } catch (refreshError) {
        console.error('Check-in was reverted, but reservation refresh failed:', refreshError);
        showNotice('Check-in was reverted successfully. Refresh the page to update the reservation list.');
      }
    } catch (error) {
      console.error('Hostavation Revert Check-in Error:', error);
      showNotice('Could not revert Check-in: ' + (error.message || 'Unknown error'));
    } finally {
      isSaving = false;
      if (revertCheckinButton) {
        revertCheckinButton.disabled = false;
        revertCheckinButton.textContent = 'Revert Check-in';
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
    var initialPayment = Number(getValue('sf-res-initial-payment-amount') || 0);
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

    if (!Number.isFinite(initialPayment) || initialPayment < 0) return 'Please enter a valid initial payment amount.';
    if (!editingReservationId && initialPayment > total) return 'Initial payment cannot be greater than total amount.';
    if (!editingReservationId && initialPayment > 0 && !getValue('sf-res-initial-payment-date')) return 'Please enter the actual payment date for the initial payment.';
    if (editingReservationId) {
      var currentReservation = reservations.find(function (item) { return String(item.id) === String(editingReservationId); });
      if (currentReservation && total < Number(currentReservation.paid_amount || 0)) return 'Total amount cannot be lower than the amount already collected.';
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
      .eq(scopeField(), scopeValue())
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


  function getGuestDocumentExtension(file) {
    var mime=String(file.type||'').toLowerCase(),name=String(file.name||'').toLowerCase();
    if(mime==='application/pdf'&&name.endsWith('.pdf'))return 'pdf';
    if(mime==='image/jpeg'&&(name.endsWith('.jpg')||name.endsWith('.jpeg')))return 'jpg';
    if(mime==='image/png'&&name.endsWith('.png'))return 'png';
    if(mime==='image/webp'&&name.endsWith('.webp'))return 'webp';
    return null;
  }
  function guestDocumentFiles(){return guestDocumentsInput&&guestDocumentsInput.files?Array.prototype.slice.call(guestDocumentsInput.files):[];}
  function formatGuestDocumentSize(bytes){return bytes>=1048576?(bytes/1048576).toFixed(1)+' MB':Math.max(1,Math.round(bytes/1024))+' KB';}
  function renderGuestDocumentFiles(){
    if(!guestDocumentsList)return;
    guestDocumentsList.innerHTML=guestDocumentFiles().map(function(file,index){
      return '<div class="sf-res-guest-document-row"><span aria-hidden="true">📄</span><span class="sf-res-guest-document-name">'+escapeHTML(file.name)+'</span><span class="sf-res-guest-document-size">'+formatGuestDocumentSize(file.size)+'</span><button type="button" class="sf-res-guest-document-remove" data-file-index="'+index+'" aria-label="Remove '+escapeHTML(file.name)+'">×</button></div>';
    }).join('');
  }
  function validateGuestDocumentFiles(){
    var files=guestDocumentFiles();
    if(files.length>GUEST_DOCUMENTS_MAX_FILES)return 'You can attach up to 10 guest documents.';
    for(var i=0;i<files.length;i++){
      if(files[i].size>GUEST_DOCUMENTS_MAX_SIZE)return 'Each guest document must not exceed 10 MB: '+files[i].name;
      if(!getGuestDocumentExtension(files[i]))return 'Unsupported document: '+files[i].name+'. Use PDF, JPG, PNG or WEBP.';
    }
    return '';
  }
  async function uploadGuestDocuments(guestId){
    var files=guestDocumentFiles();if(!files.length)return;
    var validation=validateGuestDocumentFiles();if(validation)throw new Error(validation);
    var uploaded=[];
    try{
      for(var i=0;i<files.length;i++){
        var file=files[i],ext=getGuestDocumentExtension(file);
        var unique=(window.crypto&&typeof window.crypto.randomUUID==='function')?window.crypto.randomUUID():(Date.now().toString(36)+'-'+Math.random().toString(36).slice(2));
        var path=scopeValue()+'/'+guestId+'/'+unique+'.'+ext;
        var result=await db.storage.from(GUEST_DOCUMENTS_BUCKET).upload(path,file,{cacheControl:'3600',upsert:false,contentType:file.type});
        if(result.error)throw new Error('Could not upload '+file.name+': '+result.error.message);
        uploaded.push({path:path,file:file});
      }
      var rows=uploaded.map(function(item){return Object.assign({},tenantPayload(),{guest_id:guestId,file_name:item.file.name,storage_path:item.path,mime_type:item.file.type||null,file_size:item.file.size});});
      var insertResult=await db.from('guest_documents').insert(rows);
      if(insertResult.error)throw insertResult.error;
    }catch(error){
      if(uploaded.length){var paths=uploaded.map(function(item){return item.path;});var cleanup=await db.storage.from(GUEST_DOCUMENTS_BUCKET).remove(paths);if(cleanup.error)console.error('Guest document cleanup failed:',cleanup.error);}
      throw error;
    }
  }
  function removeGuestDocumentFile(index){
    if(!guestDocumentsInput||typeof DataTransfer==='undefined')return;
    var transfer=new DataTransfer();
    guestDocumentFiles().forEach(function(file,i){if(i!==index)transfer.items.add(file);});
    guestDocumentsInput.files=transfer.files;renderGuestDocumentFiles();
  }

  /* ==============================
     CREATE NEW GUEST
  ============================== */

  async function createGuest() {
    var guestData = {
      ...tenantPayload(),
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

    return {
      ...tenantPayload(),
      property_id: getValue('sf-res-form-property'),
      guest_id: guestId,

      check_in: getValue('sf-res-checkin'),
      check_out: getValue('sf-res-checkout'),

      adults: Number(getValue('sf-res-adults')),
      children: Number(getValue('sf-res-children') || 0),

      reservation_status: getValue('sf-res-status') || 'Pending',
      booking_source: getValue('sf-res-source'),

      total_amount: total,
      currency: getValue('sf-res-currency') || 'EGP',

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
    .eq(scopeField(), scopeValue())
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
      .eq(scopeField(), scopeValue());
  } else {
    result = await db
      .from('reservation_security_deposits')
      .insert({
        reservation_id: reservationId,
        ...tenantPayload(),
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

    var wasEditing = !!editingReservationId;
    var editingRecord = wasEditing ? reservations.find(function (item) {
      return String(item.id) === String(editingReservationId);
    }) : null;
    var establishedStatuses = ['Confirmed', 'Checked In', 'Checked Out', 'Cancelled'];
    var priceOnlyEdit = !!(editingRecord && establishedStatuses.indexOf(editingRecord.reservation_status) !== -1);
    var currencyChanged = !!(editingRecord && String(getValue('sf-res-currency') || 'EGP').toUpperCase() !== String(editingRecord.currency || 'EGP').toUpperCase());
    var amountChanged = !!(editingRecord && Number(getValue('sf-res-total')) !== Number(editingRecord.total_amount));
    var priceAdjustmentReason = null;

    if (currencyChanged && amountChanged) {
      showFormMessage('Save the currency change separately from the reservation amount adjustment.', 'error');
      return;
    }

    if (priceOnlyEdit && amountChanged) {
      priceAdjustmentReason = await requestPriceAdjustmentReason();
      if (priceAdjustmentReason === null) return;
      priceAdjustmentReason = String(priceAdjustmentReason).trim();
      if (!priceAdjustmentReason) {
        showFormMessage('A reason is required to adjust the reservation amount.', 'error');
        return;
      }
      if (priceAdjustmentReason.length > 1000) {
        showFormMessage('The adjustment reason must be 1000 characters or fewer.', 'error');
        return;
      }
    }

    var propertyId = getValue('sf-res-form-property');
    var guestSelection = getValue('sf-res-form-guest');
    if(guestSelection==='new' && !priceOnlyEdit){
      var documentError=validateGuestDocumentFiles();
      if(documentError){showFormMessage(documentError,'error');return;}
    }

    isSaving = true;

    var guestWasCreated = false;

    if (saveButton) {
      saveButton.disabled = true;
      saveButton.textContent = wasEditing ? 'Updating...' : 'Saving...';
    }

    try {
      if (!priceOnlyEdit) {
        showFormMessage('Checking property availability...', 'success');

        var conflict = await checkDateConflict(
          propertyId,
          getValue('sf-res-checkin'),
          getValue('sf-res-checkout'),
          editingReservationId
        );

        if (conflict) {
          throw new Error('This property already has a reservation during the selected dates.');
        }
      }

      var guestId = priceOnlyEdit ? null : guestSelection;

      if (!priceOnlyEdit && guestSelection === 'new') {
        showFormMessage('Creating guest record...', 'success');

        guestId = await createGuest();
        guestWasCreated = true;
        if(guestDocumentFiles().length){
          showFormMessage('Uploading guest documents...', 'success');
          await uploadGuestDocuments(guestId);
        }
      }

      var reservationData = buildReservationData(guestId);
      var initialPaymentAmount = Number(getValue('sf-res-initial-payment-amount') || 0);

      showFormMessage(
        wasEditing ? 'Updating reservation...' : 'Saving reservation...',
        'success'
      );

      var result;

      if (wasEditing && currencyChanged) {
          result = await db.rpc(isIndividualSaas?'sf_change_reservation_currency_personal':'sf_change_reservation_currency', {
            p_reservation_id: editingReservationId,
            p_new_currency: reservationData.currency
          });
          if (!result.error) result.data = { id: editingReservationId, currency_change: result.data };
      } else if (wasEditing && priceOnlyEdit) {
        if (amountChanged) {
          result = await db.rpc(isIndividualSaas?'sf_adjust_reservation_amount_personal':'sf_adjust_reservation_amount', {
            p_reservation_id: editingReservationId,
            p_new_amount: reservationData.total_amount,
            p_reason: priceAdjustmentReason
          });
          if (!result.error) result.data = { id: editingReservationId, adjustment: result.data };
        } else {
          result = { data: { id: editingReservationId }, error: null };
        }
      } else if (wasEditing && isIndividualSaas) {
        result = await db.rpc('sf_update_reservation_personal', {
          p_reservation_id: editingReservationId,
          p_property_id: reservationData.property_id,
          p_guest_id: reservationData.guest_id,
          p_check_in: reservationData.check_in,
          p_check_out: reservationData.check_out,
          p_adults: reservationData.adults,
          p_children: reservationData.children,
          p_reservation_status: reservationData.reservation_status,
          p_booking_source: reservationData.booking_source,
          p_total_amount: reservationData.total_amount,
          p_currency: reservationData.currency,
          p_special_requests: reservationData.special_requests,
          p_internal_notes: reservationData.internal_notes
        });
        if (!result.error && result.data && result.data.reservation_id) result.data = { id: result.data.reservation_id };
      } else if (wasEditing) {
        result = await db
          .from('reservations')
          .update(reservationData)
          .eq('id', editingReservationId)
          .eq(scopeField(), scopeValue())
          .select('id')
          .single();
      } else if (isIndividualSaas) {
        var personalReservation = Object.assign({}, reservationData, {
          paid_amount: initialPaymentAmount,
          payment_status: calculatePaymentStatus(reservationData.total_amount, initialPaymentAmount),
          created_by: profile.id,
          created_via: 'individual_saas'
        });
        result = await db.from('reservations').insert(personalReservation).select('id').single();
        if (!result.error && initialPaymentAmount > 0) {
          var paymentInsert = await db.from('reservation_payment_transactions').insert(Object.assign({}, tenantPayload(), {
            reservation_id: result.data.id,
            transaction_type: 'Payment',
            amount: initialPaymentAmount,
            currency: reservationData.currency,
            transaction_date: getValue('sf-res-initial-payment-date') || new Date().toISOString().slice(0,10),
            payment_method: getValue('sf-res-initial-payment-method') || null,
            receipt_number: getValue('sf-res-initial-receipt-number') || null,
            notes: getValue('sf-res-initial-payment-notes') || null,
            created_by: profile.id
          }));
          if (paymentInsert.error) {
            await db.from('reservations').delete().eq('id', result.data.id).eq('billing_account_id', billingAccountId);
            throw paymentInsert.error;
          }
        }
      } else {
        result = await db.rpc('sf_create_reservation_with_initial_payment', {
          p_property_id: reservationData.property_id, p_guest_id: reservationData.guest_id,
          p_check_in: reservationData.check_in, p_check_out: reservationData.check_out,
          p_adults: reservationData.adults, p_children: reservationData.children,
          p_reservation_status: reservationData.reservation_status, p_booking_source: reservationData.booking_source,
          p_external_booking_id: null, p_total_amount: reservationData.total_amount,
          p_currency: reservationData.currency, p_special_requests: reservationData.special_requests,
          p_internal_notes: reservationData.internal_notes, p_initial_payment_amount: initialPaymentAmount,
          p_initial_payment_date: initialPaymentAmount > 0 ? getValue('sf-res-initial-payment-date') : null,
          p_initial_payment_method: getValue('sf-res-initial-payment-method') || null,
          p_initial_receipt_number: getValue('sf-res-initial-receipt-number') || null,
          p_initial_payment_notes: getValue('sf-res-initial-payment-notes') || null
        });
        if (!result.error && result.data && result.data.reservation_id) result.data = { id: result.data.reservation_id };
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
if (!priceOnlyEdit) {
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
        if (!isIndividualSaas) await refreshPropertyOccupancy();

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

    if (!(await confirmReservationAction(confirmationMessage))) return;

    isSaving = true;

    try {
      showNotice('Updating reservation status...');

      var result = await db
        .from('reservations')
        .update({
          reservation_status: nextStatus
        })
        .eq('id', id)
        .eq(scopeField(), scopeValue())
        .eq('reservation_status', expectedStatus)
        .select('id')
        .maybeSingle();

      if (result.error) throw result.error;

      if (!result.data) {
        throw new Error(
          'Reservation status was not updated. Please refresh the page.'
        );
      }

      if (!isIndividualSaas) await refreshPropertyOccupancy();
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

  if (['Confirmed','Checked In'].indexOf(reservation.reservation_status) !== -1) {
    showNotice('Cancel the active reservation first. Active reservations cannot be archived.');
    return;
  }

  var guest = getGuest(reservation.guest_id);
  var guestName = guest ? guest.full_name : 'this guest';
  var confirmed = await confirmReservationAction(
    'Archive the reservation for ' + guestName +
    '? It will be removed from the active Reservations list, while its records and audit history are retained.'
  );
  if (!confirmed) return;

  isSaving = true;
  try {
    showNotice('Archiving reservation...');
    var result = await db.rpc(isIndividualSaas?'sf_archive_reservation_personal':'delete_reservation_safely', {
      p_reservation_id: id
    });
    if (result.error) throw result.error;
    if (!result.data || result.data.success !== true) {
      throw new Error(result.data && result.data.message
        ? result.data.message
        : 'Reservation could not be archived.');
    }

    closeReservationDetails();
    await loadReservations();
    if (!isIndividualSaas) await refreshPropertyOccupancy();
    showNotice('Reservation archived. Its financial and audit records were retained.');
  } catch (error) {
    console.error('StayFlow Archive Reservation Error:', error);
    showNotice('Could not archive reservation: ' + (error.message || 'Unknown error'));
  } finally {
    isSaving = false;
  }
}

  /* ==============================
     EVENTS
  ============================== */


  var extendModal = document.getElementById('sf-res-extend-modal');
  var extendReservationId = null;
  var extendBusy = false;
  function extendDateAdd(v,n){var d=new Date(v+'T00:00:00');d.setDate(d.getDate()+n);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
  function extendDays(a,b){return Math.round((new Date(b+'T00:00:00')-new Date(a+'T00:00:00'))/86400000);}
  function extendText(id,v){var e=document.getElementById(id);if(e)e.textContent=v;}
  function extendMessage(m,err){var e=document.getElementById('sf-res-extend-message');if(e){e.textContent=m;e.className=err?'sf-res-extend-message is-error':'sf-res-extend-message';e.style.display='block';}}
  function updateExtendPreview(){
    var r=reservations.find(function(x){return String(x.id)===String(extendReservationId);});if(!r)return;
    var d=getValue('sf-res-extend-checkout'),rate=Number(getValue('sf-res-extend-rate')),n=d?extendDays(r.check_out,d):0;
    var amount=n>0&&Number.isFinite(rate)&&rate>0?Math.round(n*rate*100)/100:0,total=Math.round((Number(r.total_amount||0)+amount)*100)/100;
    extendText('sf-res-extend-nights',n>0?String(n):'—');extendText('sf-res-extend-amount',formatMoney(amount,r.currency));
    extendText('sf-res-extend-new-total',formatMoney(total,r.currency));extendText('sf-res-extend-paid',formatMoney(r.paid_amount,r.currency));
    extendText('sf-res-extend-remaining',formatMoney(Math.max(0,total-Number(r.paid_amount||0)),r.currency));
  }
  async function loadExtendHistory(r){
    var b=document.getElementById('sf-res-extend-history');if(!b)return;
    var q=await db.from('reservation_extensions').select('old_check_out,new_check_out,additional_nights,nightly_rate,extension_amount').eq(scopeField(),scopeValue()).eq('reservation_id',r.id).order('created_at',{ascending:false});
    if(q.error)throw q.error;
    b.innerHTML=q.data&&q.data.length?q.data.map(function(x){return '<tr><td>'+formatDate(x.old_check_out)+'</td><td>'+formatDate(x.new_check_out)+'</td><td>'+x.additional_nights+'</td><td>'+formatMoney(x.nightly_rate,r.currency)+'</td><td>'+formatMoney(x.extension_amount,r.currency)+'</td></tr>';}).join(''):'<tr><td colspan="5">No extensions recorded.</td></tr>';
  }
  async function openExtendModal(id){
    var r=reservations.find(function(x){return String(x.id)===String(id);});if(!r||!extendModal)return;
    if(['Confirmed','Checked In'].indexOf(r.reservation_status)===-1)return;
    var prop=getProperty(r.property_id);if(!prop||prop.status!=='Active'){showNotice('This property is not Active. Reservation extension is not allowed.');return;}
    var nights=extendDays(r.check_in,r.check_out);if(nights<=0||Number(r.total_amount||0)<=0){showNotice('Cannot calculate the default nightly rate. Check the original dates and total amount.');return;}
    extendReservationId=r.id;extendText('sf-res-extend-property',getPropertyName(r.property_id));extendText('sf-res-extend-current-checkout',formatDate(r.check_out));
    extendText('sf-res-extend-original-rate',formatMoney(Number(r.total_amount)/nights,r.currency));extendText('sf-res-extend-original-total',formatMoney(r.total_amount,r.currency));
    setValue('sf-res-extend-checkout','');setValue('sf-res-extend-rate',(Number(r.total_amount)/nights).toFixed(2));
    var di=document.getElementById('sf-res-extend-checkout');if(di)di.min=extendDateAdd(r.check_out,1);
    var ota=document.getElementById('sf-res-extend-ota-note');if(ota)ota.style.display=['Airbnb','Booking.com'].indexOf(r.booking_source)!==-1?'block':'none';
    var msg=document.getElementById('sf-res-extend-message');if(msg)msg.style.display='none';
    updateExtendPreview();extendModal.style.display='flex';try{await loadExtendHistory(r);}catch(e){extendMessage('Could not load extension history: '+e.message,true);}
  }
  function closeExtendModal(){if(extendBusy||!extendModal)return;extendModal.style.display='none';extendReservationId=null;}
  async function confirmExtendReservation(){
    if(extendBusy||!extendReservationId)return;var r=reservations.find(function(x){return String(x.id)===String(extendReservationId);});if(!r)return;
    var d=getValue('sf-res-extend-checkout'),rateInput=getValue('sf-res-extend-rate'),rate=Number(rateInput),n=d?extendDays(r.check_out,d):0;
    if(!d||n<=0){extendMessage('Select a new check-out date after the current check-out date.',true);return;}
    if(!rateInput||!Number.isFinite(rate)||rate<=0){extendMessage('Enter a nightly rate greater than zero.',true);return;}
    rate=Math.round((rate+Number.EPSILON)*100)/100;
    var b=document.getElementById('sf-res-extend-confirm');extendBusy=true;if(b){b.disabled=true;b.textContent='Checking availability...';}
    try{
      var prop=getProperty(r.property_id);if(!prop||prop.status!=='Active')throw new Error('This property is not Active and cannot accept an extension.');
      if(await checkDateConflict(r.property_id,r.check_out,d,r.id))throw new Error('This property already has a reservation during the extension dates.');
      if(b)b.textContent='Saving extension...';
      var q=await db.rpc(isIndividualSaas?'sf_extend_reservation_personal':'sf_extend_reservation',{p_reservation_id:r.id,p_new_check_out:d,p_nightly_rate:rate});if(q.error)throw q.error;
      await loadReservations();extendMessage('Reservation extended successfully. No payment was recorded.',false);
      if(b)b.textContent='Done';setTimeout(function(){if(extendModal)extendModal.style.display='none';extendReservationId=null;},900);
    }catch(e){extendMessage(e.message||'Could not extend reservation.',true);}
    finally{extendBusy=false;if(b){b.disabled=false;b.textContent='Confirm Extension';}}
  }

  var canManagePaymentVerification = false;
  var paymentVerificationItems = [];
  var paymentVerificationBusy = false;

  function paymentVerificationMessage(message, isError) {
    var el = document.getElementById('sf-res-payment-verification-message');
    if (!el) return;
    el.textContent = message;
    el.hidden = false;
    el.className = 'sf-res-payment-verification-message ' + (isError ? 'is-error' : 'is-success');
  }

  function paymentReviewCountdown(deadline) {
    var ms = new Date(deadline).getTime() - Date.now();
    if (!Number.isFinite(ms) || ms <= 0) return 'Review deadline passed';
    var hours = Math.floor(ms / 3600000);
    var minutes = Math.floor((ms % 3600000) / 60000);
    return hours + 'h ' + minutes + 'm remaining';
  }

  async function loadPaymentVerification() {
    var list = document.getElementById('sf-res-payment-verification-list');
    var count = document.getElementById('sf-res-count-payment-verification');
    if (!canManagePaymentVerification || !list) return;
    list.innerHTML = '<div class="sf-res-payment-verification-empty">Loading payment requests…</div>';
    try {
      var result = await db.from('reservation_payment_verifications')
        .select('id,company_id,reservation_id,payment_method_id,submitted_amount,currency,receipt_storage_path,status,submitted_at,review_deadline,attempt_number')
        .eq('company_id', profile.company_id)
        .eq('status', 'pending')
        .order('submitted_at', { ascending: true });
      if (result.error) throw result.error;
      paymentVerificationItems = result.data || [];
      if (count) count.textContent = String(paymentVerificationItems.length);
      var methodIds = Array.from(new Set(paymentVerificationItems.map(function(x){return x.payment_method_id;}).filter(Boolean)));
      var methodsById = {};
      if (methodIds.length) {
        var methodsResult = await db.from('company_payment_methods').select('id,display_name').in('id', methodIds);
        if (methodsResult.error) throw methodsResult.error;
        (methodsResult.data || []).forEach(function(m){methodsById[String(m.id)] = m.display_name;});
      }
      if (!paymentVerificationItems.length) {
        list.innerHTML = '<div class="sf-res-payment-verification-empty">No payment receipts are waiting for review.</div>';
        return;
      }
      list.innerHTML = paymentVerificationItems.map(function(item) {
        var reservation = reservations.find(function(r){return String(r.id)===String(item.reservation_id);}) || {};
        var guest = getGuest(reservation.guest_id) || {};
        var property = getProperty(reservation.property_id) || {};
        var amount = formatMoney(item.submitted_amount,item.currency);
        var dates = formatDate(reservation.check_in) + ' – ' + formatDate(reservation.check_out);
        return '<article class="sf-res-payment-review-card" data-verification-id="' + escapeHTML(item.id) + '">' +
          '<div class="sf-res-payment-review-main"><div class="sf-res-payment-review-title"><div><strong>' + escapeHTML(guest.full_name || 'Guest') + '</strong><small>' + escapeHTML(property.property_name || 'Property') + '</small></div><span class="sf-res-payment-review-status">Pending Review</span></div>' +
          '<div class="sf-res-payment-review-meta"><span><small>Stay</small><strong>' + escapeHTML(dates) + '</strong></span><span><small>Payment method</small><strong>' + escapeHTML(methodsById[String(item.payment_method_id)] || 'Transfer') + '</strong></span><span><small>Submitted</small><strong>' + escapeHTML(new Date(item.submitted_at).toLocaleString()) + '</strong></span><span><small>Review deadline</small><strong class="sf-res-payment-review-countdown">' + escapeHTML(paymentReviewCountdown(item.review_deadline)) + '</strong></span></div></div>' +
          '<div class="sf-res-payment-review-amount"><small>Amount submitted</small><strong>' + escapeHTML(amount) + '</strong></div>' +
          '<div class="sf-res-payment-review-actions"><button type="button" class="sf-res-payment-view-receipt" data-review-action="receipt" data-id="' + escapeHTML(item.id) + '">View Receipt</button><button type="button" class="sf-res-payment-approve" data-review-action="approve" data-id="' + escapeHTML(item.id) + '">Approve Payment</button><button type="button" class="sf-res-payment-reject" data-review-action="reject" data-id="' + escapeHTML(item.id) + '">Reject Payment</button></div></article>';
      }).join('');
    } catch (error) {
      list.innerHTML = '<div class="sf-res-payment-verification-empty is-error">' + escapeHTML(error.message || 'Could not load payment requests.') + '</div>';
    }
  }

  async function reviewDirectBookingPayment(id, decision, reason) {
    if (paymentVerificationBusy) return;
    if (decision === 'reject') {
      reason = String(reason || '').trim();
      if (!reason) {
        paymentVerificationMessage('A rejection reason is required.', true);
        return;
      }
    }
    var card = root.querySelector('[data-verification-id="' + CSS.escape(String(id)) + '"]');
    var buttons = card ? card.querySelectorAll('button') : [];
    paymentVerificationBusy = true;
    buttons.forEach(function(b){b.disabled=true;});
    try {
      var result = await db.rpc('sf_review_direct_booking_payment', {
        p_verification_id: id,
        p_decision: decision,
        p_rejection_reason: reason
      });
      if (result.error) throw result.error;
      paymentVerificationMessage(decision === 'approve' ? 'Payment approved. The reservation is now confirmed.' : 'Receipt rejected. The pending reservation was cancelled and dates released.', false);
      await loadReservations();
      await loadPaymentVerification();
    } catch (error) {
      paymentVerificationMessage(error.message || 'Payment review failed.', true);
    } finally {
      paymentVerificationBusy = false;
      buttons.forEach(function(b){b.disabled=false;});
    }
  }

  async function openDirectBookingReceipt(id) {
    try {
      var result = await db.functions.invoke('direct-booking-receipt-view', { body: { verification_id: id } });
      if (result.error) throw result.error;
      if (!result.data || !result.data.url) throw new Error('Receipt link was not returned.');
      window.open(result.data.url, '_blank', 'noopener,noreferrer');
    } catch (error) {
      paymentVerificationMessage(error.message || 'Could not open the receipt.', true);
    }
  }

  function bindPaymentVerificationEvents() {
    var list = document.getElementById('sf-res-payment-verification-list');
    if (list) list.addEventListener('click', function(event) {
      var button = event.target.closest('button[data-review-action]');
      if (!button || paymentVerificationBusy) return;
      var action = button.getAttribute('data-review-action');
      var id = button.getAttribute('data-id');
      if (action === 'receipt') openDirectBookingReceipt(id);
      if (action === 'approve') reviewDirectBookingPayment(id, 'approve');
      if (action === 'reject') {
        var card = button.closest('.sf-res-payment-review-card');
        if (!card) return;
        var existing = card.querySelector('.sf-res-payment-reject-editor');
        if (existing) { existing.remove(); return; }
        var editor = document.createElement('div');
        editor.className = 'sf-res-payment-reject-editor';
        editor.innerHTML = '<label>Reason for rejection <textarea rows="3" maxlength="1000" placeholder="Explain why this transfer receipt is being rejected"></textarea></label><div><button type="button" data-review-action="reject-cancel">Cancel</button><button type="button" data-review-action="reject-confirm" data-id="' + escapeHTML(id) + '">Confirm Rejection</button></div>';
        card.appendChild(editor);
        editor.querySelector('textarea').focus();
      }
      if (action === 'reject-cancel') {
        var editorToClose = button.closest('.sf-res-payment-reject-editor');
        if (editorToClose) editorToClose.remove();
      }
      if (action === 'reject-confirm') {
        var editorCard = button.closest('.sf-res-payment-review-card');
        var reasonField = editorCard && editorCard.querySelector('.sf-res-payment-reject-editor textarea');
        reviewDirectBookingPayment(id, 'reject', reasonField ? reasonField.value : '');
      }
    });
    var refresh = document.getElementById('sf-res-payment-verification-refresh');
    if (refresh) refresh.addEventListener('click', loadPaymentVerification);
  }

  async function checkPaymentVerificationPermission(userId) {
    if (!profile || isIndividualSaas || !profile.company_id) return false;
    var result = await db.rpc('sf_can_manage_payment_verification');
    if (result.error) {
      console.warn('Payment verification permission check failed:', result.error);
      return false;
    }
    return result.data === true;
  }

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
      searchInput.addEventListener('input', function(){renderReservationViews(true);});
    }
    
if (reservationCurrency) {
  reservationCurrency.addEventListener('change', syncDepositCurrency);
}
    if (statusFilter) {
      statusFilter.addEventListener('change', function(){renderReservationViews(true);});
    }

    if (propertyFilter) propertyFilter.addEventListener('change', function(){renderReservationViews(true);});
    if (sourceFilter) sourceFilter.addEventListener('change', function(){renderReservationViews(true);});
    if (dateFilter) dateFilter.addEventListener('change', function(){renderReservationViews(true);});

    root.querySelectorAll('[data-res-tab]').forEach(function(button){
      button.addEventListener('click',function(){
        activeReservationTab=button.getAttribute('data-res-tab');
        root.querySelectorAll('[data-res-tab]').forEach(function(item){
          var active=item===button;item.classList.toggle('active',active);item.setAttribute('aria-selected',active?'true':'false');
        });
        if(statusFilter)statusFilter.value='all';
        renderReservationViews(true);
        if (activeReservationTab === 'payment_verification') loadPaymentVerification();
      });
    });
    root.querySelectorAll('[data-res-view]').forEach(function(button){
      button.addEventListener('click',function(){activeReservationView=button.getAttribute('data-res-view');reservationsPage=1;renderReservationViews();});
    });
    var prevPageButton=document.getElementById('sf-res-page-prev');
    var nextPageButton=document.getElementById('sf-res-page-next');
    if(prevPageButton)prevPageButton.addEventListener('click',function(){if(reservationsPage>1){reservationsPage--;renderReservationViews();}});
    if(nextPageButton)nextPageButton.addEventListener('click',function(){var total=Math.max(1,Math.ceil(getFilteredReservations().length/reservationsPageSize));if(reservationsPage<total){reservationsPage++;renderReservationViews();}});

    var archiveViewButton=document.getElementById('sf-res-archive-view');
    if(archiveViewButton)archiveViewButton.addEventListener('click',async function(){
      if(isSaving)return;
      showArchivedReservations=!showArchivedReservations;
      archiveViewButton.textContent=showArchivedReservations?'Show Active Reservations':'Show Archived';
      archiveViewButton.setAttribute('aria-pressed',showArchivedReservations?'true':'false');
      activeReservationTab='all';reservationsPage=1;
      try{await loadReservations();}catch(error){showArchivedReservations=!showArchivedReservations;archiveViewButton.textContent=showArchivedReservations?'Show Active Reservations':'Show Archived';archiveViewButton.setAttribute('aria-pressed',showArchivedReservations?'true':'false');showNotice('Could not load reservations: '+(error.message||'Unknown error'));}
    });
    var clearFiltersButton=document.getElementById('sf-res-clear-filters');
    if(clearFiltersButton)clearFiltersButton.addEventListener('click',function(){
      if(searchInput)searchInput.value='';
      if(propertyFilter)propertyFilter.value='all';
      if(sourceFilter)sourceFilter.value='all';
      if(dateFilter)dateFilter.value='all';
      activeReservationTab='all';
      reservationsPage=1;
      root.querySelectorAll('[data-res-tab]').forEach(function(item){var active=item.getAttribute('data-res-tab')==='all';item.classList.toggle('active',active);item.setAttribute('aria-selected',active?'true':'false');});
      renderReservationViews();
    });

    if(boardElement)boardElement.addEventListener('click',function(event){
      var actionButton=event.target.closest('button[data-action]');
      if(actionButton){event.stopPropagation();handleReservationAction(actionButton.getAttribute('data-action'),actionButton.getAttribute('data-id'));return;}
      var card=event.target.closest('[data-reservation-card]');
      if(card)openReservationDetails(card.getAttribute('data-reservation-card'));
    });
    if(boardElement)boardElement.addEventListener('keydown',function(event){
      if(event.target.matches('[data-reservation-card]')&&(event.key==='Enter'||event.key===' ')){event.preventDefault();openReservationDetails(event.target.getAttribute('data-reservation-card'));}
    });
    var detailDrawer=document.getElementById('sf-res-detail-drawer');
    if(detailDrawer){
      detailDrawer.addEventListener('click',function(event){
        if(event.target.closest('[data-res-detail-close]')){closeReservationDetails();return;}
        var actionButton=event.target.closest('button[data-action]');
        if(actionButton)handleReservationAction(actionButton.getAttribute('data-action'),actionButton.getAttribute('data-id'));
      });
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

    if (revertCheckinButton) {
      revertCheckinButton.addEventListener('click', function (event) {
        event.preventDefault();
        event.stopPropagation();
        revertReservationCheckin();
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
    
    var pc = document.getElementById('sf-res-payment-close');
    var po = document.getElementById('sf-res-payment-overlay');
    if (pc) pc.addEventListener('click', function () {
      if (paymentOperationInProgress) return;
      paymentModal.style.display = 'none';
      paymentViewToken++;
    });
    if (po) po.addEventListener('click', function () {
      if (paymentOperationInProgress) return;
      paymentModal.style.display = 'none';
      paymentViewToken++;
    });
    var adjustToggle = document.getElementById('sf-res-adjust-toggle');
    if (adjustToggle) adjustToggle.addEventListener('click', openPaymentAdjustment);
    var adjustAmount = document.getElementById('sf-res-adjust-amount');
    if (adjustAmount) adjustAmount.addEventListener('input', updatePaymentAdjustmentPreview);
    var adjustSave = document.getElementById('sf-res-adjust-save');
    if (adjustSave) adjustSave.addEventListener('click', savePaymentAdjustment);
    var adjustConfirmSave = document.getElementById('sf-res-adjust-confirm-save');
    if (adjustConfirmSave) adjustConfirmSave.addEventListener('click', executePaymentAdjustment);
    var adjustConfirmCancel = document.getElementById('sf-res-adjust-confirm-cancel');
    if (adjustConfirmCancel) adjustConfirmCancel.addEventListener('click', function () {
      document.getElementById('sf-res-adjust-confirmation').hidden = true;
    });
    var adjustCancel = document.getElementById('sf-res-adjust-cancel');
    if (adjustCancel) adjustCancel.addEventListener('click', function () {
      document.getElementById('sf-res-adjust-section').hidden = true;
    });
    var paymentSaveButton = document.getElementById('sf-res-payment-save');
    if (paymentSaveButton) paymentSaveButton.addEventListener('click', recordLedgerPayment);
    var refundSaveButton = document.getElementById('sf-res-refund-save');
    if (refundSaveButton) refundSaveButton.addEventListener('click', recordLedgerRefund);
    function closeRefundDialog() {
      if (paymentOperationInProgress) return;
      refundPaymentId = null;
      document.getElementById('sf-res-refund-section').style.display = 'none';
    }
    var refundCancelButton = document.getElementById('sf-res-refund-cancel');
    var refundCloseButton = document.getElementById('sf-res-refund-close');
    var refundBackdrop = document.querySelector('#sf-res-refund-section .sf-res-refund-backdrop');
    if (refundCancelButton) refundCancelButton.addEventListener('click', closeRefundDialog);
    if (refundCloseButton) refundCloseButton.addEventListener('click', closeRefundDialog);
    if (refundBackdrop) refundBackdrop.addEventListener('click', closeRefundDialog);
    var historyBody = document.getElementById('sf-res-payment-history');
    if (historyBody) historyBody.addEventListener('click', function (event) {
      var button = event.target.closest('button[data-action="refund"]');
      if (!button || paymentOperationInProgress) return;
      prepareRefund(button.getAttribute('data-id'), Number(button.getAttribute('data-amount') || 0));
    });
    if (formGuest) {
      formGuest.addEventListener('change', toggleNewGuestFields);
    }
    if(guestDocumentsInput){
      guestDocumentsInput.addEventListener('change',function(){
        var validation=validateGuestDocumentFiles();
        if(validation){showFormMessage(validation,'error');guestDocumentsInput.value='';}
        renderGuestDocumentFiles();
      });
    }
    if(guestDocumentsList){
      guestDocumentsList.addEventListener('click',function(event){
        var remove=event.target.closest('[data-file-index]');
        if(remove)removeGuestDocumentFile(Number(remove.getAttribute('data-file-index')));
      });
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

    // Reservation list action buttons
    function bindReservationActionContainer(container) {
      if (!container || container.dataset.reservationActionsBound === '1') return;
      container.dataset.reservationActionsBound = '1';

      container.addEventListener('click', function (event) {
        var button = event.target.closest('button[data-action]');
        if (!button || !container.contains(button)) return;

        event.preventDefault();
        event.stopPropagation();

        handleReservationAction(
          button.getAttribute('data-action'),
          button.getAttribute('data-id')
        );
      });
    }

    // Standard reservations table.
    bindReservationActionContainer(tableBody);

    // Outstanding Payments has its own dynamically-rendered desktop and
    // mobile containers; bind both so Record payment opens the payment modal.
    bindReservationActionContainer(
      document.getElementById('sf-res-outstanding-tbody')
    );
    bindReservationActionContainer(
      document.getElementById('sf-res-outstanding-mobile')
    );

    var ed=document.getElementById('sf-res-extend-checkout'), er=document.getElementById('sf-res-extend-rate');
    var eb=document.getElementById('sf-res-extend-confirm');
    if(ed)ed.addEventListener('change',updateExtendPreview);if(er)er.addEventListener('input',updateExtendPreview);
    if(eb)eb.addEventListener('click',confirmExtendReservation);
    ['sf-res-extend-close','sf-res-extend-cancel','sf-res-extend-overlay'].forEach(function(id){
      var el=document.getElementById(id);if(el)el.addEventListener('click',closeExtendModal);
    });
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
      if(event.key==='Escape'&&document.getElementById('sf-res-detail-drawer')&&document.getElementById('sf-res-detail-drawer').classList.contains('open')){closeReservationDetails();return;}
      if(event.key==='Escape'&&extendModal&&extendModal.style.display!=='none'){closeExtendModal();return;}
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

    var paymentReservationId = null, refundPaymentId = null;
    var paymentOperationInProgress = false;
    var paymentViewToken = 0;
    var paymentModal = document.getElementById('sf-res-payment-modal');

    function paymentNotice(message, error) {
      var e = document.getElementById('sf-res-payment-message');
      if (!e) return;
      e.textContent = message;
      e.style.display = 'block';
      e.style.padding = '10px';
      e.style.background = error ? '#FCE8E6' : '#E7F1E5';
    }

    function localDateValue() {
      var now = new Date();
      var year = now.getFullYear();
      var month = String(now.getMonth() + 1).padStart(2, '0');
      var day = String(now.getDate()).padStart(2, '0');
      return year + '-' + month + '-' + day;
    }

    async function loadPaymentHistory(reservation, viewToken) {
      var q = await db.from('reservation_payment_transactions')
        .select('id,transaction_type,amount,currency,transaction_date,payment_method,receipt_number,notes,original_payment_id,created_at')
        .eq(scopeField(), scopeValue())
        .eq('reservation_id', reservation.id)
        .order('transaction_date', { ascending: false, nullsFirst: false })
        .order('created_at', { ascending: false });

      if (q.error) throw q.error;
      if (viewToken !== paymentViewToken || String(paymentReservationId) !== String(reservation.id)) return;

      var rows = q.data || [];
      var isLavaCompany = String(profile.company_id) === 'd9e3db41-42e9-4c5f-bc73-5ed24ea4ad74';
      var legacyBookingDate = '';
      if (isLavaCompany && reservation.created_at) {
        var dateParts = new Intl.DateTimeFormat('en-CA', {
          timeZone: 'Africa/Cairo',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit'
        }).formatToParts(new Date(reservation.created_at));
        var dateValues = {};
        dateParts.forEach(function (part) { dateValues[part.type] = part.value; });
        legacyBookingDate = dateValues.year + '-' + dateValues.month + '-' + dateValues.day;
      }
      rows.forEach(function (t) {
        if (isLavaCompany && !t.transaction_date &&
            String(t.transaction_type || '').toLowerCase() === 'legacy import' &&
            legacyBookingDate) {
          t.transaction_date = legacyBookingDate;
          t._displayLegacyImport = true;
        }
      });
      var refundedByPayment = {};
      rows.forEach(function (t) {
        if (t.transaction_type === 'Refund' && t.original_payment_id) {
          refundedByPayment[t.original_payment_id] =
            (refundedByPayment[t.original_payment_id] || 0) + Number(t.amount || 0);
        }
      });

      var body = document.getElementById('sf-res-payment-history');
      body.innerHTML = rows.length ? rows.map(function (t) {
        var act = '—';
        if (t.transaction_type === 'Payment' &&
            (profile.role === 'owner' || profile.role === 'admin' || profile.is_super_admin === true)) {
          var refunded = refundedByPayment[t.id] || 0;
          var remainingRefund = Math.max(0, Number(t.amount || 0) - refunded);
          act = remainingRefund > 0.000001
            ? '<button type="button" data-action="refund" data-id="' + escapeHTML(t.id) +
              '" data-amount="' + remainingRefund + '">Refund ' + formatMoney(remainingRefund, t.currency) + '</button>'
            : '<span class="sf-res-refunded-label">Fully refunded</span>';
        }
        return '<tr><td>' + (t.transaction_date ? formatDate(t.transaction_date) : 'Unknown date') +
          '</td><td>' + escapeHTML(t._displayLegacyImport ? 'Legacy Receipt' : t.transaction_type) +
          '</td><td>' + formatMoney(t.amount, t.currency) +
          '</td><td>' + escapeHTML(t.payment_method || '—') +
          '</td><td>' + escapeHTML(t.receipt_number || '—') +
          '</td><td>' + escapeHTML(t._displayLegacyImport ? 'Imported receipt · collection date follows booking date' : (t.notes || '—')) +
          '</td><td>' + act + '</td></tr>';
      }).join('') : '<tr><td colspan="7">No payment transactions recorded.</td></tr>';

      var total = Number(reservation.total_amount || 0);
      var paid = Number(reservation.paid_amount || 0);
      document.getElementById('sf-res-payment-summary').textContent =
        'Total: ' + formatMoney(total, reservation.currency) +
        ' | Net collected: ' + formatMoney(paid, reservation.currency) +
        ' | Remaining: ' + formatMoney(Math.max(0, total - paid), reservation.currency) +
        ' | Status: ' + (reservation.payment_status || 'Unpaid');
    }

    async function openPaymentModal(id) {
      if (paymentOperationInProgress) return;
      var r = reservations.find(function (x) { return String(x.id) === String(id); });
      if (!r || !paymentModal) return;

      paymentReservationId = r.id;
      refundPaymentId = null;
      var viewToken = ++paymentViewToken;
      document.getElementById('sf-res-payment-subtitle').textContent = 'Reservation payment history';
      ['sf-res-payment-amount', 'sf-res-payment-method', 'sf-res-payment-receipt', 'sf-res-payment-notes']
        .forEach(function (k) { setValue(k, ''); });
      setValue('sf-res-payment-date', localDateValue());
      document.getElementById('sf-res-payment-message').style.display = 'none';
      document.getElementById('sf-res-refund-section').style.display = 'none';
      var adjustAccess = document.getElementById('sf-res-adjust-access');
      var adjustSection = document.getElementById('sf-res-adjust-section');
      if (adjustAccess) adjustAccess.hidden = !(profile && profile.is_super_admin === true);
      if (adjustSection) adjustSection.hidden = true;
      paymentModal.style.display = 'flex';

      try {
        await loadPaymentHistory(r, viewToken);
      } catch (e) {
        if (viewToken === paymentViewToken) {
          paymentNotice('Could not load payment history: ' + e.message, true);
        }
      }
    }

    function updatePaymentAdjustmentPreview() {
      var amount = Number(getValue('sf-res-adjust-amount'));
      var r = reservations.find(function (x) { return String(x.id) === String(paymentReservationId); });
      var total = r ? Number(r.total_amount || 0) : 0;
      var status = !Number.isFinite(amount) || amount <= 0 ? 'Unpaid' :
        (amount >= total ? 'Paid' : 'Partially Paid');
      var label = document.getElementById('sf-res-adjust-status');
      if (label) label.textContent = status;
    }

    function openPaymentAdjustment() {
      if (!profile || profile.is_super_admin !== true || !paymentReservationId) return;
      var r = reservations.find(function (x) { return String(x.id) === String(paymentReservationId); });
      if (!r) return;
      setValue('sf-res-adjust-amount', Number(r.paid_amount || 0).toFixed(2));
      setValue('sf-res-adjust-reason', '');
      document.getElementById('sf-res-adjust-confirmation').hidden = true;
      var msg = document.getElementById('sf-res-adjust-message');
      if (msg) msg.style.display = 'none';
      document.getElementById('sf-res-adjust-section').hidden = false;
      updatePaymentAdjustmentPreview();
    }

    async function savePaymentAdjustment() {
      if (!profile || profile.is_super_admin !== true || !paymentReservationId || paymentOperationInProgress) return;
      var amountText = getValue('sf-res-adjust-amount');
      var amount = Number(amountText);
      var reason = getValue('sf-res-adjust-reason');
      var r = reservations.find(function (x) { return String(x.id) === String(paymentReservationId); });
      if (!r || !Number.isFinite(amount) || amount < 0 || !/^\d+(?:\.\d{1,2})?$/.test(amountText) ||
          amount > Number(r.total_amount || 0) || !reason) {
        paymentNotice('Enter a valid paid amount between zero and the reservation total, and provide a reason.', true);
        return;
      }
      var confirmation = document.getElementById('sf-res-adjust-confirmation');
      var confirmationText = document.getElementById('sf-res-adjust-confirmation-text');
      if (confirmationText) confirmationText.textContent =
        'Confirm changing the paid balance from ' + formatMoney(r.paid_amount, r.currency) +
        ' to ' + formatMoney(amount, r.currency) + '. This does not create a payment or refund transaction.';
      if (confirmation) confirmation.hidden = false;
    }

    async function executePaymentAdjustment() {
      if (!profile || profile.is_super_admin !== true || !paymentReservationId || paymentOperationInProgress) return;
      var amountText = getValue('sf-res-adjust-amount');
      var amount = Number(amountText);
      var reason = getValue('sf-res-adjust-reason');
      var r = reservations.find(function (x) { return String(x.id) === String(paymentReservationId); });
      if (!r || !Number.isFinite(amount) || amount < 0 || !/^\d+(?:\.\d{1,2})?$/.test(amountText) ||
          amount > Number(r.total_amount || 0) || !reason) return;
      var b = document.getElementById('sf-res-adjust-confirm-save');
      paymentOperationInProgress = true;
      if (b) b.disabled = true;
      try {
        var q = await db.rpc('sf_adjust_reservation_payment_balance', {
          p_reservation_id: paymentReservationId,
          p_new_paid_amount: amount,
          p_reason: reason
        });
        if (q.error) throw q.error;
        await loadReservations();
        var updated = reservations.find(function (x) { return String(x.id) === String(paymentReservationId); });
        if (updated && paymentModal.style.display !== 'none') {
          await loadPaymentHistory(updated, paymentViewToken);
          document.getElementById('sf-res-adjust-section').hidden = true;
          document.getElementById('sf-res-adjust-confirmation').hidden = true;
          paymentNotice('Payment balance adjusted and audit record created.', false);
        }
      } catch (e) {
        paymentNotice(e.message || 'Payment adjustment failed.', true);
      } finally {
        paymentOperationInProgress = false;
        if (b) b.disabled = false;
      }
    }

    async function recordLedgerPayment() {
      var reservationId = paymentReservationId;
      var amount = Number(getValue('sf-res-payment-amount'));
      var date = getValue('sf-res-payment-date');
      if (!reservationId || !Number.isFinite(amount) || amount <= 0 || !date) {
        paymentNotice('Enter a valid payment amount and actual date.', true);
        return;
      }
      if (paymentOperationInProgress) return;

      var b = document.getElementById('sf-res-payment-save');
      paymentOperationInProgress = true;
      b.disabled = true;
      try {
        var q = await db.rpc('sf_record_reservation_payment', {
          p_reservation_id: reservationId,
          p_amount: amount,
          p_transaction_date: date,
          p_payment_method: getValue('sf-res-payment-method') || null,
          p_receipt_number: getValue('sf-res-payment-receipt') || null,
          p_notes: getValue('sf-res-payment-notes') || null
        });
        if (q.error) throw q.error;

        await loadReservations();
        var r = reservations.find(function (x) { return String(x.id) === String(reservationId); });
        if (r && String(paymentReservationId) === String(reservationId) && paymentModal.style.display !== 'none') {
          await loadPaymentHistory(r, paymentViewToken);
          setValue('sf-res-payment-amount', '');
          paymentNotice('Payment recorded successfully.', false);
        }
      } catch (e) {
        if (String(paymentReservationId) === String(reservationId)) {
          paymentNotice(e.message || 'Payment could not be recorded.', true);
        }
      } finally {
        paymentOperationInProgress = false;
        b.disabled = false;
      }
    }

    function prepareRefund(id, remainingAmount) {
      if (paymentOperationInProgress) return;
      refundPaymentId = id;
      var r = reservations.find(function (x) { return String(x.id) === String(paymentReservationId); });
      document.getElementById('sf-res-refund-section').style.display = 'flex';
      document.getElementById('sf-res-refund-original').textContent =
        'Remaining refundable amount: ' + formatMoney(remainingAmount, r ? r.currency : '');
      setValue('sf-res-refund-amount', remainingAmount);
      setValue('sf-res-refund-date', localDateValue());
      setValue('sf-res-refund-method', '');
      setValue('sf-res-refund-receipt', '');
      setValue('sf-res-refund-notes', '');
    }

    async function recordLedgerRefund() {
      var reservationId = paymentReservationId;
      var originalPaymentId = refundPaymentId;
      var amount = Number(getValue('sf-res-refund-amount'));
      var date = getValue('sf-res-refund-date');
      var method = getValue('sf-res-refund-method');
      var receipt = getValue('sf-res-refund-receipt').trim();
      var notes = getValue('sf-res-refund-notes').trim();

      if (!reservationId || !originalPaymentId || !Number.isFinite(amount) ||
          amount <= 0 || !date || !method || !receipt || !notes) {
        paymentNotice('Refund amount, date, method, receipt number and notes are required.', true);
        return;
      }
      if (paymentOperationInProgress) return;

      var b = document.getElementById('sf-res-refund-save');
      paymentOperationInProgress = true;
      b.disabled = true;
      try {
        var q = await db.rpc('sf_refund_reservation_payment', {
          p_original_payment_id: originalPaymentId,
          p_amount: amount,
          p_transaction_date: date,
          p_payment_method: method,
          p_receipt_number: receipt,
          p_notes: notes
        });
        if (q.error) throw q.error;

        refundPaymentId = null;
        document.getElementById('sf-res-refund-section').style.display = 'none';
        await loadReservations();
        var r = reservations.find(function (x) { return String(x.id) === String(reservationId); });
        if (r && String(paymentReservationId) === String(reservationId) && paymentModal.style.display !== 'none') {
          await loadPaymentHistory(r, paymentViewToken);
          paymentNotice('Refund recorded successfully.', false);
        }
      } catch (e) {
        if (String(paymentReservationId) === String(reservationId)) {
          paymentNotice(e.message || 'Refund could not be recorded.', true);
        }
      } finally {
        paymentOperationInProgress = false;
        b.disabled = false;
      }
    }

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
        .select('company_id, role, is_active, is_super_admin')
        .eq('id', session.user.id)
        .maybeSingle();

      if (profileResult.error) {
        throw profileResult.error;
      }

      profile = profileResult.data;

      if (!profile || profile.is_active !== true) {
        window.location.replace('/login');
        return;
      }

      // Match the shared auth and Calendar account classification.
      // Individual SaaS must be identified by role access, not by a null company_id alone.
      var roleAccessResult = await db.rpc('hv_current_user_role_access');
      if (roleAccessResult.error) throw roleAccessResult.error;
      var roleAccess = roleAccessResult.data || {};
      isIndividualSaas = roleAccess.is_individual_saas === true;

      if (isIndividualSaas) {
        var accountResult = await db.rpc('sf_pm_current_billing_account_id');
        if (accountResult.error) throw accountResult.error;
        if (!accountResult.data) throw new Error('An active Individual SaaS subscription is required.');
        billingAccountId = accountResult.data;
      } else if (!profile.company_id || (['owner', 'admin', 'employee', 'super_admin'].indexOf(profile.role) === -1 && profile.is_super_admin !== true)) {
        window.location.replace('/login');
        return;
      }

      canManagePaymentVerification = await checkPaymentVerificationPermission(session.user.id);
      var verificationTab = document.getElementById('sf-res-tab-payment-verification');
      if (verificationTab) verificationTab.hidden = !canManagePaymentVerification;
      if (canManagePaymentVerification) bindPaymentVerificationEvents();
      bindEvents();

      // Recalculate date-dependent occupancy statuses.
      if (!isIndividualSaas) await refreshPropertyOccupancy();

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

  window.setInterval(function() {
    if (activeReservationTab !== 'payment_verification') return;
    root.querySelectorAll('.sf-res-payment-review-card').forEach(function(card) {
      var item = paymentVerificationItems.find(function(x){return String(x.id)===String(card.getAttribute('data-verification-id'));});
      var label = card.querySelector('.sf-res-payment-review-countdown');
      if (item && label) label.textContent = paymentReviewCountdown(item.review_deadline);
    });
  }, 30000);

  var hostavationInitPromise = initialize();
  if (hostavationInitPromise && typeof hostavationInitPromise.then === 'function') {
    hostavationInitPromise.then(function () {
      if (window.HostavationLoader) window.HostavationLoader.ready();
    }, function () {
      if (window.HostavationLoader) window.HostavationLoader.fail();
    });
  }

})();
