
(function () {
  'use strict';

  var root = document.getElementById('sf-dashboard');
  if (!root || root.dataset.initialized === '1') return;
  root.dataset.initialized = '1';

  var db = null;
  var profile = null;
  var billingAccountId = null;
  var isIndividualSaas = false;
  function scopeField(){return isIndividualSaas?'billing_account_id':'company_id';}
  function scopeValue(){return isIndividualSaas?billingAccountId:profile.company_id;}
  var properties = [];
  var reservations = [];
  var guests = [];
  var paymentTransactions = [];
  var rentPaymentTransactions = [];
  var dashboardTasks = [];

var dashboardCharts = {
  reservations: null,
  occupancy: null,
  status: null,
  sources: null
};

var chartLibraryReady = false;
  
  var selector = document.getElementById('sf-dashboard-property');
  var dateRangeSelector = document.getElementById('sf-dashboard-date-range');
  var customDates = document.getElementById('sf-dashboard-custom-dates');
  var dateFromInput = document.getElementById('sf-dashboard-date-from');
  var dateToInput = document.getElementById('sf-dashboard-date-to');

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

  function dateFromString(value) {
    if (!value) return null;

    var parts = String(value).slice(0, 10).split('-');
    if (parts.length !== 3) return null;

    var date = new Date(
      Number(parts[0]),
      Number(parts[1]) - 1,
      Number(parts[2])
    );

    return isNaN(date.getTime()) ? null : date;
  }

  function addDays(date, days) {
    var result = new Date(
      date.getFullYear(),
      date.getMonth(),
      date.getDate()
    );
    result.setDate(result.getDate() + days);
    return result;
  }

  function getToday() {
    return localDateString(new Date());
  }

  function getDateRange() {
    var today = new Date();
    var todayString = localDateString(today);
    var selected = dateRangeSelector ? dateRangeSelector.value : 'last7';

    var start;
    var end;

    if (selected === 'today') {
      start = todayString;
      end = todayString;

    } else if (selected === 'yesterday') {
      start = localDateString(addDays(today, -1));
      end = start;

    } else if (selected === 'last7') {
      start = localDateString(addDays(today, -6));
      end = todayString;

    } else if (selected === 'last30') {
      start = localDateString(addDays(today, -29));
      end = todayString;

    } else if (selected === 'thisMonth') {
      start = localDateString(new Date(
        today.getFullYear(),
        today.getMonth(),
        1
      ));
      end = todayString;

    } else if (selected === 'lastMonth') {
      start = localDateString(new Date(
        today.getFullYear(),
        today.getMonth() - 1,
        1
      ));
      end = localDateString(new Date(
        today.getFullYear(),
        today.getMonth(),
        0
      ));

    } else if (selected === 'thisYear') {
      start = localDateString(new Date(
        today.getFullYear(),
        0,
        1
      ));
      end = todayString;

    } else if (selected === 'custom') {
      start = dateFromInput ? dateFromInput.value : '';
      end = dateToInput ? dateToInput.value : '';

      if (!start || !end || start > end) return null;

    } else {
      start = localDateString(addDays(today, -6));
      end = todayString;
    }

    return {
      start: start,
      end: end
    };
  }

  function updateCustomDateVisibility() {
    if (!customDates || !dateRangeSelector) return;

    var isCustom = dateRangeSelector.value === 'custom';

    customDates.style.display = isCustom ? 'flex' : 'none';
    customDates.classList.toggle('sf-visible', isCustom);
  }

  function isExcludedReservation(reservation) {
    return ['Cancelled', 'No Show'].indexOf(
      reservation.reservation_status
    ) !== -1;
  }

  function isReservationInRange(reservation, range) {
    if (!range || !reservation.check_in) return false;

    var checkIn = String(reservation.check_in).slice(0, 10);

    return checkIn >= range.start && checkIn <= range.end;
  }

  function reservationOverlapsRange(reservation, range) {
    if (!range || !reservation.check_in || !reservation.check_out) {
      return false;
    }

    var checkIn = String(reservation.check_in).slice(0, 10);
    var checkOut = String(reservation.check_out).slice(0, 10);

    return checkIn <= range.end && checkOut > range.start;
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
      return currency + ' ' + totals[currency].toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      });
    }).join(' | ');
  }

  function moneyDifference(items) {
    var totals = {};

    items.forEach(function (item) {
      if (isExcludedReservation(item)) return;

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
      return currency + ' ' + totals[currency].toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      });
    }).join(' | ');
  }

  function averageByCurrency(items) {
    var totals = {};
    var counts = {};

    items.forEach(function (item) {
      if (isExcludedReservation(item)) return;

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

      return currency + ' ' + average.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      });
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
  
/* CHARTS LIBRARY LOADER */
function loadChartLibrary() {
  return new Promise(function (resolve, reject) {
    if (window.Chart) {
      chartLibraryReady = true;
      resolve();
      return;
    }

    var existingScript = document.querySelector(
      'script[data-stayflow-chartjs="1"]'
    );

    if (existingScript) {
      existingScript.addEventListener('load', function () {
        chartLibraryReady = !!window.Chart;
        chartLibraryReady ? resolve() : reject(
          new Error('Chart.js failed to initialize.')
        );
      }, { once: true });

      existingScript.addEventListener('error', function () {
        reject(new Error('Could not load Chart.js.'));
      }, { once: true });

      return;
    }

    var script = document.createElement('script');

    script.src = 'https://cdn.jsdelivr.net/npm/chart.js@4.4.7/dist/chart.umd.min.js';
    script.async = true;
    script.dataset.stayflowChartjs = '1';

    script.onload = function () {
      if (!window.Chart) {
        reject(new Error('Chart.js loaded but is unavailable.'));
        return;
      }

      chartLibraryReady = true;
      resolve();
    };

    script.onerror = function () {
      reject(new Error('Could not load Chart.js.'));
    };

    document.head.appendChild(script);
  });
}
/* CHART.JS LOADER */

function loadChartJs() {
  if (window.Chart) {
    return Promise.resolve(window.Chart);
  }

  return new Promise(function (resolve, reject) {
    var script = document.createElement('script');

    script.src = 'https://cdn.jsdelivr.net/npm/chart.js@4.4.7/dist/chart.umd.min.js';
    script.async = true;

    script.onload = function () {
      if (window.Chart) {
        resolve(window.Chart);
      } else {
        reject(new Error('Chart.js failed to initialize.'));
      }
    };

    script.onerror = function () {
      reject(new Error('Could not load Chart.js library.'));
    };

    document.head.appendChild(script);
  });
}

  /* FILTERS */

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

  function getPropertyReservations() {
    var selectedId = getSelectedPropertyId();

    if (selectedId === 'all') return reservations;

    return reservations.filter(function (reservation) {
      return String(reservation.property_id) === String(selectedId);
    });
  }

  function getSelectedReservations() {
    var range = getDateRange();

    if (!range) return [];

    return getPropertyReservations().filter(function (reservation) {
      return isReservationInRange(reservation, range);
    });
  }

  function getSelectedGuests(selectedReservations) {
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

    var previousValue = selector.value;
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

    var previousExists = Array.prototype.some.call(
      selector.options,
      function (option) {
        return option.value === previousValue;
      }
    );

    selector.value = previousExists ? previousValue : 'all';
  }

  /* PROPERTY STATISTICS */

  function updatePropertyStats(data, propertyReservations, range) {
    var total = data.length;

    var activeProperties = data.filter(function (p) {
      return p.status === 'Active';
    });

    var active = activeProperties.length;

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

    var bookedPropertyIds = {};
    var bookedApartmentIds = {};
    var occupancy = 0;

    if (range && active > 0) {
      var rangeStart = dateFromString(range.start);
      var rangeEnd = dateFromString(range.end);

      if (rangeStart && rangeEnd) {
        function dayNumber(date) {
          return Math.floor(Date.UTC(
            date.getFullYear(),
            date.getMonth(),
            date.getDate()
          ) / 86400000);
        }

        var periodStart = dayNumber(rangeStart);
        var periodEndExclusive = dayNumber(addDays(rangeEnd, 1));
        var periodNights = periodEndExclusive - periodStart;

        var occupiedNights = 0;

        // Merge overlapping reservation intervals per property so one unit-night
        // can never be counted more than once in the KPI.
        activeProperties.forEach(function (property) {
          var intervals = [];

          propertyReservations.forEach(function (reservation) {
            if (
              String(reservation.property_id) !== String(property.id) ||
              isExcludedReservation(reservation) ||
              !reservation.check_in ||
              !reservation.check_out
            ) {
              return;
            }

            var checkIn = dateFromString(reservation.check_in);
            var checkOut = dateFromString(reservation.check_out);
            if (!checkIn || !checkOut) return;

            var intervalStart = Math.max(dayNumber(checkIn), periodStart);
            var intervalEnd = Math.min(dayNumber(checkOut), periodEndExclusive);

            if (intervalEnd > intervalStart) {
              intervals.push({ start: intervalStart, end: intervalEnd });
            }
          });

          intervals.sort(function (a, b) {
            return a.start - b.start;
          });

          var mergedStart = null;
          var mergedEnd = null;

          intervals.forEach(function (interval) {
            if (mergedStart === null) {
              mergedStart = interval.start;
              mergedEnd = interval.end;
            } else if (interval.start <= mergedEnd) {
              mergedEnd = Math.max(mergedEnd, interval.end);
            } else {
              occupiedNights += mergedEnd - mergedStart;
              mergedStart = interval.start;
              mergedEnd = interval.end;
            }
          });

          if (mergedStart !== null) {
            occupiedNights += mergedEnd - mergedStart;
            bookedPropertyIds[String(property.id)] = true;

            if (property.property_type === 'Apartment') {
              bookedApartmentIds[String(property.id)] = true;
            }
          }
        });

        var availableNights = active * periodNights;

        occupancy = availableNights > 0
          ? (occupiedNights / availableNights) * 100
          : 0;
      }
    }

    var bookedApartments = Object.keys(bookedApartmentIds).length;

    setValue('sf-dash-total', total);
    setValue('sf-dash-active', active);
    setValue('sf-dash-inactive', inactive);
    setValue('sf-dash-maintenance', maintenance);
    setValue('sf-dash-apartments', apartments.length);
    setValue('sf-dash-villas', villas.length);
    setValue('sf-dash-booked-apartments', bookedApartments);
    setValue('sf-dash-occupancy', occupancy.toFixed(1) + '%');
  }

  /* RESERVATION STATISTICS */

  function updateReservationStats(data, range) {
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

    var operationalReservations = getPropertyReservations();

var arrivals = operationalReservations.filter(function (r) {
  var checkIn = String(r.check_in || '').slice(0, 10);

  return checkIn >= range.start &&
    checkIn <= range.end &&
    !isExcludedReservation(r);
}).length;

var departures = operationalReservations.filter(function (r) {
  var checkOut = String(r.check_out || '').slice(0, 10);

  return checkOut >= range.start &&
    checkOut <= range.end &&
    !isExcludedReservation(r);
}).length;

    setValue('sf-dash-arrivals', arrivals);
    setValue('sf-dash-departures', departures);
    // UPCOMING RESERVATIONS - NEXT 7 DAYS

    var today = localDateString(new Date());
    var nextWeek = localDateString(addDays(new Date(), 7));

    var upcomingReservations = operationalReservations.filter(function (r) {
      var checkIn = String(r.check_in || '').slice(0, 10);

      return checkIn >= today &&
        checkIn <= nextWeek &&
        (r.reservation_status === 'Confirmed' ||
         r.reservation_status === 'Pending');
    }).length;

    var upcomingCheckouts = operationalReservations.filter(function (r) {
      var checkOut = String(r.check_out || '').slice(0, 10);

      return checkOut >= today &&
        checkOut <= nextWeek &&
        (r.reservation_status === 'Confirmed' ||
         r.reservation_status === 'Checked In');
    }).length;

    setValue('sf-dash-upcoming-reservations', upcomingReservations);

    // UPCOMING RESERVATIONS - NEXT 7 DAYS

    var today = localDateString(new Date());
    var nextWeek = localDateString(addDays(new Date(), 7));

    var upcomingReservations = operationalReservations.filter(function (r) {
      var checkIn = String(r.check_in || '').slice(0, 10);

      return checkIn >= today &&
        checkIn <= nextWeek &&
        (r.reservation_status === 'Confirmed' ||
         r.reservation_status === 'Pending');
    });

    var upcomingCheckouts = operationalReservations.filter(function (r) {
      var checkOut = String(r.check_out || '').slice(0, 10);

      return checkOut >= today &&
        checkOut <= nextWeek &&
        (r.reservation_status === 'Confirmed' ||
         r.reservation_status === 'Checked In');
    });

    setValue('sf-dash-upcoming-reservations', upcomingReservations.length);
    setValue('sf-dash-upcoming-checkout', upcomingCheckouts.length);

    function renderUpcomingList(items, containerId, dateField, dateLabel, emptyText) {
      var container = document.getElementById(containerId);
      if (!container) return;

      if (!items.length) {
        container.innerHTML =
          '<div class="sf-dash-upcoming-empty">' +
          escapeHTML(emptyText) +
          '</div>';
        return;
      }

      var sortedItems = items.slice().sort(function (a, b) {
        return String(a[dateField] || '').localeCompare(
          String(b[dateField] || '')
        );
      });

      var html = '';

      sortedItems.forEach(function (reservation) {
        var guest = guests.find(function (g) {
          return String(g.id) === String(reservation.guest_id);
        });

        var property = properties.find(function (p) {
          return String(p.id) === String(reservation.property_id);
        });

        var guestName = guest ? guest.full_name : 'Guest';
        var propertyName = property ? property.property_name : 'Property';

        var propertyDetails = [];

        if (property && property.building) {
          propertyDetails.push('Building ' + property.building);
        }

        if (property && property.apartment) {
          propertyDetails.push('Unit ' + property.apartment);
        }

        if (propertyDetails.length) {
          propertyName += ' · ' + propertyDetails.join(' · ');
        }

        var rawDate = String(reservation[dateField] || '').slice(0, 10);
        var displayDate = rawDate;

        if (rawDate) {
          var dateParts = rawDate.split('-');

          if (dateParts.length === 3) {
            displayDate = dateParts[2] + '/' +
              dateParts[1] + '/' +
              dateParts[0];
          }
        }

        html +=
          '<div class="sf-dash-upcoming-item">' +
            '<div class="sf-dash-upcoming-guest">' +
              escapeHTML(guestName) +
            '</div>' +
            '<div class="sf-dash-upcoming-property">' +
              escapeHTML(propertyName) +
            '</div>' +
            '<div class="sf-dash-upcoming-date">' +
              '<span>' + escapeHTML(dateLabel) + '</span> ' +
              escapeHTML(displayDate || '—') +
            '</div>' +
          '</div>';
      });

      container.innerHTML = html;
    }

    renderUpcomingList(
      upcomingReservations,
      'sf-dash-upcoming-reservations-list',
      'check_in',
      'Check-in:',
      'No upcoming reservations'
    );

    renderUpcomingList(
      upcomingCheckouts,
      'sf-dash-upcoming-checkout-list',
      'check_out',
      'Check-out:',
      'No upcoming check-outs'
    );
    
    var directBookings = data.filter(function (r) {
      var source = String(r.booking_source || '').toLowerCase();

      return source === 'direct' ||
        source === 'website' ||
        source === 'manual' ||
        source.indexOf('direct') !== -1;
    }).length;

    setValue('sf-dash-direct-bookings', directBookings);
  }

  /* FINANCIAL STATISTICS */

  function updateFinancialStats(data, range) {
    var incomeElement = document.getElementById('sf-dash-income');

    if (incomeElement) {
      var incomeByCurrency = {};
      var selectedPropertyIds = {};

      getSelectedProperties().forEach(function (property) {
        selectedPropertyIds[String(property.id)] = true;
      });

      var reservationsById = {};
      reservations.forEach(function (reservation) {
        reservationsById[String(reservation.id)] = reservation;
      });

      function addCollection(currencyValue, amountValue) {
        var currency = String(currencyValue || 'Unspecified').toUpperCase();
        var amount = Number(amountValue || 0);
        if (!Number.isFinite(amount)) return;
        incomeByCurrency[currency] = (incomeByCurrency[currency] || 0) + amount;
      }

      if (range) {
        // Short-term reservation collections, less refunds actually recorded as paid.
        paymentTransactions.forEach(function (transaction) {
          var reservation = reservationsById[String(transaction.reservation_id)];
          if (!reservation || !selectedPropertyIds[String(reservation.property_id)]) return;

          var type = String(transaction.transaction_type || '').toLowerCase();
          var effectiveDate = transaction.transaction_date
            ? String(transaction.transaction_date).slice(0, 10)
            : '';

          // Legacy imports have no reliable collection date; retain the existing check-in attribution.
          if (type === 'legacy import') {
            effectiveDate = String(reservation.check_in || '').slice(0, 10);
          }

          if (!effectiveDate || effectiveDate < range.start || effectiveDate > range.end) return;

          var amount = Number(transaction.amount || 0);
          if (!Number.isFinite(amount)) return;

          if (type.indexOf('refund') !== -1) {
            amount = -Math.abs(amount);
          } else if (type === 'payment' || type === 'legacy import') {
            amount = Math.abs(amount);
          } else {
            return;
          }

          addCollection(transaction.currency || reservation.currency, amount);
        });

        // Long-term rental collections are dated by the actual receipt/payment date.
        rentPaymentTransactions.forEach(function (transaction) {
          var rentPayment = transaction.rent_payment;
          var contract = rentPayment && rentPayment.contract;
          var propertyId = contract && contract.property_id;
          var effectiveDate = String(transaction.payment_date || '').slice(0, 10);

          if (!propertyId || !selectedPropertyIds[String(propertyId)]) return;
          if (!effectiveDate || effectiveDate < range.start || effectiveDate > range.end) return;

          addCollection(rentPayment.currency, Math.abs(Number(transaction.amount || 0)));
        });
      }

      var currencies = Object.keys(incomeByCurrency).filter(function (currency) {
        return incomeByCurrency[currency] !== 0;
      });

      incomeElement.textContent = '';

      if (!currencies.length) {
        incomeElement.textContent = '0';
      } else {
        currencies.forEach(function (currency) {
          var line = document.createElement('span');
          line.className = 'sf-income-line';
          line.textContent = currency + ' ' +
            incomeByCurrency[currency].toLocaleString('en-US', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2
            });
          incomeElement.appendChild(line);
        });
      }
    }

    setValue('sf-dash-outstanding', moneyDifference(data));
    setValue('sf-dash-average-booking', averageByCurrency(data));
  }
  /* GUEST STATISTICS */

  function updateGuestStats(guestData, reservationData, range) {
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
    var newGuests = guestData.filter(function (guest) {
      var createdDate = String(guest.created_at || '').slice(0, 10);
      return range && createdDate >= range.start && createdDate <= range.end;
    }).length;

    setValue('sf-dash-new-guests', newGuests);
  }

  /* CHECK-IN CHART */

  
function updateBookingChart(data, range) {
  var canvas = document.getElementById('sf-chart-reservations');
  if (!canvas || !chartLibraryReady || !window.Chart) return;

  if (!range) {
    if (dashboardCharts.reservations) {
      dashboardCharts.reservations.destroy();
      dashboardCharts.reservations = null;
    }
    return;
  }

  var startDate = dateFromString(range.start);
  var endDate = dateFromString(range.end);

  if (!startDate || !endDate) return;

  var totalDays = Math.round(
    (endDate.getTime() - startDate.getTime()) / 86400000
  ) + 1;

  var bucketCount = Math.min(totalDays, 14);
  var buckets = [];

  for (var i = 0; i < bucketCount; i++) {
    var bucketStart = Math.floor(i * totalDays / bucketCount);
    var bucketEnd = Math.floor((i + 1) * totalDays / bucketCount) - 1;
    var fromDate = addDays(startDate, bucketStart);

    buckets.push({
      start: localDateString(fromDate),
      end: localDateString(
        addDays(startDate, Math.max(bucketStart, bucketEnd))
      ),
      label: bucketCount <= 7
        ? fromDate.toLocaleDateString('en-US', { weekday: 'short' })
        : fromDate.toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric'
          }),
      count: 0
    });
  }

  data.forEach(function (reservation) {
    if (!reservation.check_in || isExcludedReservation(reservation)) return;

    var checkIn = String(reservation.check_in).slice(0, 10);

    var bucket = buckets.find(function (item) {
      return checkIn >= item.start && checkIn <= item.end;
    });

    if (bucket) bucket.count++;
  });

  if (dashboardCharts.reservations) {
    dashboardCharts.reservations.destroy();
  }

  dashboardCharts.reservations = new Chart(canvas, {
    type: 'line',
    data: {
      labels: buckets.map(function (item) {
        return item.label;
      }),
      datasets: [{
        label: 'Reservations',
        data: buckets.map(function (item) {
          return item.count;
        }),
        borderColor: '#59663A',
        backgroundColor: 'rgba(89, 102, 58, 0.12)',
        borderWidth: 2.5,
        fill: true,
        tension: 0.35,
        pointRadius: 4,
        pointHoverRadius: 6,
        pointBackgroundColor: '#59663A',
        pointBorderColor: '#FFFFFF',
        pointBorderWidth: 2
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          display: false
        },
        tooltip: {
          backgroundColor: '#292B25',
          padding: 10,
          displayColors: false
        }
      },
      scales: {
        y: {
          beginAtZero: true,
          ticks: {
            precision: 0
          },
          grid: {
            color: '#EEEEEA'
          }
        },
        x: {
          grid: {
            display: false
          }
        }
      }
    }
  });
}

  
function updateReservationStatusChart(data) {
  var canvas = document.getElementById('sf-chart-status');
  if (!canvas || !chartLibraryReady || !window.Chart) return;

  var statuses = [
    'Confirmed',
    'Pending',
    'Checked In',
    'Checked Out',
    'Cancelled',
    'No Show'
  ];

  var counts = statuses.map(function (status) {
    return data.filter(function (reservation) {
      return reservation.reservation_status === status;
    }).length;
  });

  if (dashboardCharts.status) {
    dashboardCharts.status.destroy();
  }

  dashboardCharts.status = new Chart(canvas, {
    type: 'doughnut',
    data: {
      labels: statuses,
      datasets: [{
        data: counts,
        backgroundColor: [
          '#59663A',
          '#D6B56D',
          '#7A9E8E',
          '#8C9AB5',
          '#C77D72',
          '#A5A5A0'
        ],
        borderColor: '#FFFFFF',
        borderWidth: 3,
        hoverOffset: 7
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '66%',
      plugins: {
        legend: {
          position: 'bottom',
          labels: {
            usePointStyle: true,
            pointStyle: 'circle',
            padding: 16,
            color: '#596057',
            font: {
              size: 11
            }
          }
        },
        tooltip: {
          backgroundColor: '#292B25',
          padding: 10
        }
      }
    }
  });
}

  
function updateBookingSourcesChart(data) {
  var canvas = document.getElementById('sf-chart-sources');
  if (!canvas || !chartLibraryReady || !window.Chart) return;

  var sources = {};

  data.forEach(function (reservation) {
    var source = String(reservation.booking_source || 'Unknown').trim();

    if (!source) source = 'Unknown';

    sources[source] = (sources[source] || 0) + 1;
  });

  var labels = Object.keys(sources);
  var counts = labels.map(function (source) {
    return sources[source];
  });

  if (dashboardCharts.sources) {
    dashboardCharts.sources.destroy();
  }

  dashboardCharts.sources = new Chart(canvas, {
    type: 'bar',
    data: {
      labels: labels,
      datasets: [{
        label: 'Reservations',
        data: counts,
        backgroundColor: '#A5AE8B',
        hoverBackgroundColor: '#59663A',
        borderRadius: 7,
        borderSkipped: false,
        barThickness: 24
      }]
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          display: false
        },
        tooltip: {
          backgroundColor: '#292B25',
          padding: 10
        }
      },
      scales: {
        x: {
          beginAtZero: true,
          ticks: {
            precision: 0
          },
          grid: {
            color: '#EEEEEA'
          }
        },
        y: {
          grid: {
            display: false
          }
        }
      }
    }
  });
}

  
function updateOccupancyChart(propertyReservations, selectedProperties, range) {
  var canvas = document.getElementById('sf-chart-occupancy');
  if (!canvas || !chartLibraryReady || !window.Chart) return;

  if (dashboardCharts.occupancy) {
    dashboardCharts.occupancy.destroy();
    dashboardCharts.occupancy = null;
  }

  if (!range) return;

  var activeProperties = selectedProperties.filter(function (property) {
    return property.status === 'Active';
  });

  if (!activeProperties.length) return;

  var startDate = dateFromString(range.start);
  var endDate = dateFromString(range.end);

  if (!startDate || !endDate) return;

  function dayNumber(date) {
    return Math.floor(Date.UTC(
      date.getFullYear(),
      date.getMonth(),
      date.getDate()
    ) / 86400000);
  }

  var totalDays = dayNumber(endDate) - dayNumber(startDate) + 1;
  var bucketCount = Math.min(totalDays, 14);
  var buckets = [];

  for (var i = 0; i < bucketCount; i++) {
    var offsetStart = Math.floor(i * totalDays / bucketCount);
    var offsetEnd = Math.floor((i + 1) * totalDays / bucketCount);

    var bucketStart = dayNumber(addDays(startDate, offsetStart));
    var bucketEnd = dayNumber(addDays(startDate, offsetEnd));

    buckets.push({
      start: bucketStart,
      end: bucketEnd,
      days: bucketEnd - bucketStart,
      label: bucketCount <= 7
        ? addDays(startDate, offsetStart).toLocaleDateString('en-US', {
            weekday: 'short'
          })
        : addDays(startDate, offsetStart).toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric'
          }),
      occupancy: 0
    });
  }

  buckets.forEach(function (bucket) {
    var occupiedNights = 0;

    activeProperties.forEach(function (property) {
      var intervals = [];

      propertyReservations.forEach(function (reservation) {
        if (
          String(reservation.property_id) !== String(property.id) ||
          isExcludedReservation(reservation) ||
          !reservation.check_in ||
          !reservation.check_out
        ) {
          return;
        }

        var checkIn = dateFromString(reservation.check_in);
        var checkOut = dateFromString(reservation.check_out);

        if (!checkIn || !checkOut) return;

        var intervalStart = Math.max(dayNumber(checkIn), bucket.start);
        var intervalEnd = Math.min(dayNumber(checkOut), bucket.end);

        if (intervalEnd > intervalStart) {
          intervals.push({
            start: intervalStart,
            end: intervalEnd
          });
        }
      });

      intervals.sort(function (a, b) {
        return a.start - b.start;
      });

      var mergedStart = null;
      var mergedEnd = null;

      intervals.forEach(function (interval) {
        if (mergedStart === null) {
          mergedStart = interval.start;
          mergedEnd = interval.end;
        } else if (interval.start <= mergedEnd) {
          mergedEnd = Math.max(mergedEnd, interval.end);
        } else {
          occupiedNights += mergedEnd - mergedStart;
          mergedStart = interval.start;
          mergedEnd = interval.end;
        }
      });

      if (mergedStart !== null) {
        occupiedNights += mergedEnd - mergedStart;
      }
    });

    var availableNights = activeProperties.length * bucket.days;

    bucket.occupancy = availableNights > 0
      ? Math.min((occupiedNights / availableNights) * 100, 100)
      : 0;
  });

  dashboardCharts.occupancy = new Chart(canvas, {
    type: 'bar',
    data: {
      labels: buckets.map(function (bucket) {
        return bucket.label;
      }),
      datasets: [{
        label: 'Occupancy',
        data: buckets.map(function (bucket) {
          return Number(bucket.occupancy.toFixed(1));
        }),
        backgroundColor: '#A5AE8B',
        hoverBackgroundColor: '#59663A',
        borderRadius: 7,
        borderSkipped: false,
        maxBarThickness: 42
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          display: false
        },
        tooltip: {
          backgroundColor: '#292B25',
          padding: 10,
          callbacks: {
            label: function (context) {
              return 'Occupancy: ' + context.parsed.y + '%';
            }
          }
        }
      },
      scales: {
        y: {
          beginAtZero: true,
          max: 100,
          ticks: {
            callback: function (value) {
              return value + '%';
            }
          },
          grid: {
            color: '#EEEEEA'
          }
        },
        x: {
          grid: {
            display: false
          }
        }
      }
    }
  });
}


  /* RECENT RESERVATIONS */

  function updateRecentReservations(data) {
    var container = document.getElementById('sf-dashboard-recent-list');
    if (!container) return;

    var latest = data.slice().sort(function (a, b) {
      return String(b.check_in || '').localeCompare(
        String(a.check_in || '')
      );
    }).slice(0, 5);

    if (!latest.length) {
      container.innerHTML =
        '<div class="sf-dashboard-chart-placeholder">No reservations found in this date range</div>';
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

  function updateTaskStats(range, selectedProperties) {
    var selectedPropertyIds = {};
    selectedProperties.forEach(function (property) {
      selectedPropertyIds[String(property.id)] = true;
    });

    var scopedTasks = dashboardTasks.filter(function (task) {
      return !!selectedPropertyIds[String(task.property_id)];
    });

    var openTasks = scopedTasks.filter(function (task) {
      var status = String(task.status || '').trim().toLowerCase();
      return status !== 'completed' && status !== 'cancelled' && status !== 'canceled';
    }).length;

    var completedTasks = scopedTasks.filter(function (task) {
      var status = String(task.status || '').trim().toLowerCase();
      var completedDate = String(task.completed_at || '').slice(0, 10);
      return status === 'completed' && range &&
        completedDate >= range.start && completedDate <= range.end;
    }).length;

    setValue('sf-dash-open-tasks', openTasks);
    setValue('sf-dash-completed-tasks', completedTasks);
  }

  /* DASHBOARD UPDATE */

  function updateDashboard() {
    var range = getDateRange();
    var selectedProperties = getSelectedProperties();
    var propertyReservations = getPropertyReservations();
    var selectedReservations = getSelectedReservations();
    var selectedGuests = getSelectedGuests(selectedReservations);

    if (!range) {
      updatePropertyStats(selectedProperties, propertyReservations, null);
      updateReservationStats([], { start: '', end: '' });
      updateBookingSourcesChart([]);
      updateFinancialStats([]);
      updateGuestStats([], [], null);
      updateTaskStats(null, selectedProperties);
      updateBookingChart([], null);
      updateReservationStatusChart([]);
      updateOccupancyChart(propertyReservations, selectedProperties, null);
      updateRecentReservations([]);
      return;
    }

    updatePropertyStats(
      selectedProperties,
      propertyReservations,
      range
    );

    updateReservationStats(selectedReservations, range);
    updateFinancialStats(selectedReservations, range);
    updateGuestStats(selectedGuests, selectedReservations, range);
    updateTaskStats(range, selectedProperties);
    updateBookingChart(selectedReservations, range);
    updateReservationStatusChart(selectedReservations);
    updateBookingSourcesChart(selectedReservations);
    updateOccupancyChart(propertyReservations, selectedProperties, range);
    updateRecentReservations(selectedReservations);
  }

  /* LOAD DATA */

  async function loadProperties() {
    var result = await db
      .from('properties')
      .select('id, company_id, property_name, property_type, location, property_group, building, apartment, status, created_at')
      .eq(scopeField(), scopeValue())
      .order('created_at', { ascending: false });

    if (result.error) throw result.error;

    properties = result.data || [];

    populateSelector();
    updateDashboard();
  }

  async function loadReservations() {
    var result = await db
      .from('reservations')
      .select('id, company_id, property_id, guest_id, check_in, check_out, adults, children, reservation_status, booking_source, total_amount, paid_amount, currency, payment_status, created_at')
      .eq(scopeField(), scopeValue())
      .order('created_at', { ascending: false });

    if (result.error) throw result.error;

    reservations = result.data || [];

    console.log('StayFlow: Reservations loaded:', reservations.length);

    try {
      updateDashboard();
      console.log('StayFlow: Dashboard reservation statistics updated.');
    } catch (error) {
      console.error('StayFlow: Reservation dashboard update failed:', error);
      throw error;
    }
  }

  async function loadGuests() {
    var result = await db
      .from('guests')
      .select('id, company_id, full_name, created_at')
      .eq(scopeField(), scopeValue());

    if (result.error) throw result.error;

    guests = result.data || [];
  }

  async function loadDashboardTasks() {
    var result = await db
      .from('tasks')
      .select('id, company_id, property_id, status, completed_at')
      .eq(scopeField(), scopeValue());

    if (result.error) throw result.error;

    dashboardTasks = result.data || [];
    updateDashboard();
  }

  async function loadPaymentTransactions() {
    var result = await db
      .from('reservation_payment_transactions')
      .select('id, company_id, reservation_id, transaction_type, amount, currency, transaction_date')
      .eq(scopeField(), scopeValue());

    if (result.error) throw result.error;

    paymentTransactions = result.data || [];
    updateDashboard();
  }

  async function loadRentPaymentTransactions() {
    if (isIndividualSaas) { rentPaymentTransactions=[]; updateDashboard(); return; }
    var result = await db
      .from('rent_payment_transactions')
      .select('id, company_id, rent_payment_id, amount, payment_date, rent_payment:rent_payments!inner(currency, contract:long_term_contracts!inner(property_id))')
      .eq(scopeField(), scopeValue());

    if (result.error) throw result.error;

    rentPaymentTransactions = result.data || [];
    updateDashboard();
  }

  /* EVENTS */

  function bindEvents() {
    if (selector) {
      selector.addEventListener('change', updateDashboard);
    }

    if (dateRangeSelector) {
      dateRangeSelector.addEventListener('change', function () {
        updateCustomDateVisibility();
        updateDashboard();
      });
    }

    if (dateFromInput) {
      dateFromInput.addEventListener('change', updateDashboard);
    }

    if (dateToInput) {
      dateToInput.addEventListener('change', updateDashboard);
    }

    /* UPCOMING CARDS - EXPAND / COLLAPSE */

    var upcomingCards = root.querySelectorAll('.sf-dash-upcoming-card');

    upcomingCards.forEach(function (card) {
      card.setAttribute('role', 'button');
      card.setAttribute('tabindex', '0');
      card.setAttribute('aria-expanded', 'false');
    });

    root.addEventListener('click', function (event) {
      var card = event.target.closest('.sf-dash-upcoming-card');

      if (!card || !root.contains(card)) return;

      var expanded = card.classList.toggle('sf-upcoming-expanded');

      card.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    });

    root.addEventListener('keydown', function (event) {
      var card = event.target.closest('.sf-dash-upcoming-card');

      if (!card || !root.contains(card)) return;

      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();

        var expanded = card.classList.toggle('sf-upcoming-expanded');

        card.setAttribute('aria-expanded', expanded ? 'true' : 'false');
      }
    });
    
    updateCustomDateVisibility();
  }

  /* INITIALIZE */

 async function initialize() {
  try {
    await loadChartJs().catch(function (error) {
      console.error('StayFlow Chart.js Error:', error);
    });

    db = await waitForStayFlowReady(15000);
        await loadChartLibrary();
      var sessionResult = await db.auth.getSession();

      if (sessionResult.error) throw sessionResult.error;

      var session = sessionResult.data && sessionResult.data.session;

      if (!session) {
        window.location.replace('/login');
        return;
      }

      var profileResult = await db
        .from('profiles')
        .select('company_id, company_saas_access, role, is_active, full_name')
        .eq('id', session.user.id)
        .maybeSingle();

      if (profileResult.error) throw profileResult.error;

      profile = profileResult.data;

    // DISPLAY LOGGED-IN USER NAME
var userName = profile && profile.full_name
  ? profile.full_name.trim()
  : 'User';

var topbarUser = root.querySelector('.sf-topbar-user');
if (topbarUser) {
  topbarUser.textContent = userName;
}

var welcomeTitle = root.querySelector('.sf-welcome-text h1');
    if (welcomeTitle) {
  welcomeTitle.textContent = 'Welcome, ' + userName;
}

      if (!profile || profile.is_active !== true) {
        window.location.replace('/login');
        return;
      }
      var roleAccessResult = await db.rpc('hv_current_user_role_access');
      if (roleAccessResult.error) throw roleAccessResult.error;
      var roleAccess = roleAccessResult.data || {};
      isIndividualSaas = roleAccess.is_individual_saas === true;
      if (isIndividualSaas) {
        var accountResult = await db.rpc('sf_pm_current_billing_account_id');
        if (accountResult.error) throw accountResult.error;
        if (!accountResult.data) throw new Error('An active Individual SaaS subscription is required.');
        billingAccountId = accountResult.data;
      } else if (!profile.company_id || ['owner', 'admin', 'employee'].indexOf(profile.role) === -1) {
        window.location.replace('/login');
        return;
      }

      bindEvents();

      await loadProperties();

      var results = await Promise.allSettled([
        loadReservations(),
        loadGuests(),
        loadPaymentTransactions(),
        loadDashboardTasks(),
        loadRentPaymentTransactions()
      ]);

      var errors = [];

      if (results[0].status === 'rejected') {
        console.error('StayFlow Reservations Error:', results[0].reason);
        errors.push('reservations');
      }

      if (results[1].status === 'rejected') {
        console.error('StayFlow Guests Error:', results[1].reason);
        errors.push('guests');
      }

      if (results[3] && results[3].status === 'rejected') {
        console.error('StayFlow Tasks Error:', results[3].reason);
        errors.push('tasks');
      }

      if (results[4] && results[4].status === 'rejected') {
        console.error('StayFlow Rent Collections Error:', results[4].reason);
        errors.push('long-term rental collections');
      }

      updateDashboard();

      if (errors.length) {
        showNotice(
          'Some dashboard data could not be loaded: ' +
          errors.join(' and ') +
          '. Property filter is available. Please refresh the page.'
        );
      } else {
        hideNotice();
      }

    } catch (error) {
      console.error('StayFlow Dashboard Error:', error);

      showNotice(
        'Could not load dashboard data: ' +
        (error.message || 'Unknown error') +
        ' Please refresh the page.'
      );
    }
  }

  var hostavationInitPromise = initialize();
  if (hostavationInitPromise && typeof hostavationInitPromise.then === 'function') {
    hostavationInitPromise.then(function () {
      if (window.HostavationLoader) window.HostavationLoader.ready();
    }, function () {
      if (window.HostavationLoader) window.HostavationLoader.fail();
    });
  }

})();
