(function () {
  'use strict';

  var root = document.getElementById('sf-calendar-page');
  if (!root || window.StayFlowCalendarInitialized) return;
  window.StayFlowCalendarInitialized = true;

  var db = null;
  var companyId = null;
  var properties = [];
  var reservations = [];
  var contracts = [];
  var guests = [];
  var view = window.matchMedia && window.matchMedia('(max-width: 620px)').matches ? 'month' : 'week';
  var selectedUnitIds = new Set();
  var shortTermOnly = false;
  var anchorDate = new Date();
  var filteredProperties = [];
  var visibleDays = [];
  var mobileSelectedDate = dateKey(new Date());
  var mobileAgendaPage = 1;
  var mobileAgendaSignature = '';
  document.querySelectorAll('#sf-calendar-page [data-view]').forEach(function (button) {
    var active = button.dataset.view === view;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', active ? 'true' : 'false');
  });

  function $(id) { return document.getElementById(id); }
  function pad(value) { return String(value).padStart(2, '0'); }
  function dateKey(date) {
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
  }
  function parseDate(value) {
    var parts = String(value || '').slice(0, 10).split('-').map(Number);
    return new Date(parts[0], parts[1] - 1, parts[2]);
  }
  function addDays(date, amount) {
    var copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    copy.setDate(copy.getDate() + amount);
    return copy;
  }
  function startOfWeek(date) {
    var copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    copy.setDate(copy.getDate() - ((copy.getDay() + 6) % 7));
    return copy;
  }
  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (char) {
      return ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[char];
    });
  }
  function propertyLabel(property) {
    return [property.property_name, property.property_group, property.building, property.apartment]
      .filter(Boolean).join(' · ');
  }
  function guestName(id) {
    var guest = guests.find(function (item) { return item.id === id; });
    return guest ? guest.full_name : 'Guest details unavailable';
  }
  function showNotice(message, type) {
    var box = $('sf-cal-notice');
    if (!box) return;
    box.textContent = message || '';
    box.className = 'sf-cal-notice' + (message ? ' is-visible is-' + (type || 'info') : '');
  }
  function periodDays() {
    if (view === 'day') return [new Date(anchorDate.getFullYear(), anchorDate.getMonth(), anchorDate.getDate())];
    if (view === 'timeline') {
      var timelineStart = startOfWeek(anchorDate);
      return Array.from({ length: 14 }, function (_, i) { return addDays(timelineStart, i); });
    }
    if (view === 'week') {
      var start = startOfWeek(anchorDate);
      return Array.from({ length: 7 }, function (_, i) { return addDays(start, i); });
    }
    var first = new Date(anchorDate.getFullYear(), anchorDate.getMonth(), 1);
    var startMonth = startOfWeek(first);
    return Array.from({ length: 42 }, function (_, i) { return addDays(startMonth, i); });
  }
  function rangeLabel(days) {
    if (view === 'timeline') return days[0].toLocaleDateString('en-GB', { day:'numeric', month:'short' }) + ' – ' + days[13].toLocaleDateString('en-GB', { day:'numeric', month:'short', year:'numeric' });
    if (view === 'day') return days[0].toLocaleDateString('en-GB', { weekday:'long', day:'numeric', month:'long', year:'numeric' });
    if (view === 'week') {
      return days[0].toLocaleDateString('en-GB', { day:'numeric', month:'short' }) + ' – ' +
        days[6].toLocaleDateString('en-GB', { day:'numeric', month:'short', year:'numeric' });
    }
    return anchorDate.toLocaleDateString('en-GB', { month:'long', year:'numeric' });
  }
  function buildStayItems() {
    var items = [];
    reservations.forEach(function (reservation) {
      if (['Cancelled', 'No Show'].includes(reservation.reservation_status)) return;
      items.push({
        id: reservation.id,
        kind: 'reservation',
        property_id: reservation.property_id,
        guest_id: reservation.guest_id,
        title: guestName(reservation.guest_id),
        start: reservation.check_in,
        end: reservation.check_out,
        status: reservation.reservation_status,
        source: reservation.booking_source || 'Direct',
        total: reservation.total_amount,
        paid: reservation.paid_amount,
        currency: reservation.currency || 'EGP'
      });
    });
    contracts.forEach(function (contract) {
      if (contract.contract_status !== 'Active') return;
      items.push({
        id: contract.id,
        kind: 'long-term',
        property_id: contract.property_id,
        guest_id: contract.guest_id,
        title: guestName(contract.guest_id),
        start: contract.contract_start_date,
        end: contract.contract_end_date || null,
        status: 'Active contract',
        source: 'Long-term rental',
        total: contract.rent_amount,
        paid: null,
        currency: contract.currency || 'EGP'
      });
    });
    return items;
  }
  function itemOverlaps(item, first, lastExclusive) {
    var start = parseDate(item.start);
    var end = item.end ? parseDate(item.end) : new Date(9999, 0, 1);
    return start < lastExclusive && end > first;
  }
  function getTodayPropertyState(propertyId, items, today) {
    var propertyItems = items.filter(function (item) {
      return item.property_id === propertyId;
    });
    var isOccupied = propertyItems.some(function (item) {
      var coversToday = item.start <= today && (!item.end || item.end > today);
      if (!coversToday) return false;
      return item.kind === 'long-term' ||
        (item.kind === 'reservation' && item.status === 'Checked In');
    });
    if (isOccupied) return 'Occupied';

    var isReserved = propertyItems.some(function (item) {
      return item.kind === 'reservation' &&
        ['Pending', 'Confirmed'].indexOf(item.status) !== -1 &&
        item.end > today;
    });
    return isReserved ? 'Reserved' : 'Available';
  }

  function updateKpis(items) {
    var today = dateKey(new Date());
    var total = properties.length;
    var occupiedIds = new Set(properties.filter(function (property) {
      return property.status === 'Active' &&
        getTodayPropertyState(property.id, items, today) === 'Occupied';
    }).map(function (property) { return property.id; }));
    var available = properties.filter(function (property) {
      return property.status === 'Active' &&
        getTodayPropertyState(property.id, items, today) === 'Available';
    }).length;
    var upcoming = items.filter(function (item) {
      return item.kind === 'reservation' && item.start >= today && item.start <= dateKey(addDays(new Date(), view === 'day' ? 1 : view === 'week' ? 7 : view === 'timeline' ? 14 : 35));
    }).length;
    $('sf-cal-total').textContent = total;
    $('sf-cal-occupied').textContent = occupiedIds.size;
    $('sf-cal-available').textContent = available;
    $('sf-cal-checkins').textContent = upcoming;
  }
  function matchesFilters(property, items) {
    var search = ($('sf-cal-search').value || '').trim().toLowerCase();
    var propertyFilter = $('sf-cal-property-filter').value;
    var statusFilter = $('sf-cal-status-filter').value;
    var sourceFilter = $('sf-cal-source-filter').value;
    if (selectedUnitIds.size && !selectedUnitIds.has(property.id)) return false;
    if (propertyFilter !== 'all' && property.id !== propertyFilter) return false;
    if (statusFilter === 'maintenance' && property.status !== 'Maintenance') return false;
    if (statusFilter === 'pending' && !items.some(function (item) { return item.property_id === property.id && item.status === 'Pending'; })) return false;
    if (sourceFilter !== 'all' && !items.some(function (item) { return item.property_id === property.id && item.source === sourceFilter; })) return false;
    if (statusFilter === 'available' || statusFilter === 'occupied') {
      var today = dateKey(new Date());
      var todayState = getTodayPropertyState(property.id, items, today);
      if (statusFilter === 'available' && (todayState !== 'Available' || property.status !== 'Active')) return false;
      if (statusFilter === 'occupied' && todayState !== 'Occupied') return false;
    }
    if (search) {
      var haystack = [property.property_name, property.location, property.property_group, property.building, property.apartment]
        .join(' ').toLowerCase();
      var stayMatch = items.some(function (item) {
        return item.property_id === property.id && (item.title + ' ' + item.source).toLowerCase().includes(search);
      });
      if (!haystack.includes(search) && !stayMatch) return false;
    }
    return true;
  }
  function openDrawer(item, property) {
    var title = item.kind === 'long-term' ? 'Long-term rental' : 'Reservation';
    $('sf-cal-drawer-title').textContent = title;
    var rows = [
      ['Property', property.property_name],
      ['Guest', item.title],
      ['Check-in / Start', item.start],
      ['Check-out / End', item.end || 'Open-ended contract'],
      ['Status', item.status],
      ['Source', item.source]
    ];
    if (item.total != null) rows.push([item.kind === 'long-term' ? 'Rent amount' : 'Total amount', Number(item.total).toLocaleString('en-GB') + ' ' + item.currency]);
    if (item.paid != null) rows.push(['Paid amount', Number(item.paid).toLocaleString('en-GB') + ' ' + item.currency]);
    $('sf-cal-drawer-content').innerHTML =
      '<div class="sf-cal-detail-property"><strong>' + escapeHtml(property.property_name) +
      '</strong><small>' + escapeHtml(propertyLabel(property)) + '</small></div>' +
      '<div class="sf-cal-detail-list">' + rows.map(function (row) {
        return '<div class="sf-cal-detail-row"><span>' + escapeHtml(row[0]) +
          '</span><strong>' + escapeHtml(row[1] == null ? '—' : row[1]) + '</strong></div>';
      }).join('') + '</div>';
    $('sf-cal-drawer').classList.add('is-open');
    $('sf-cal-drawer').setAttribute('aria-hidden', 'false');
    $('sf-cal-drawer-backdrop').classList.add('is-open');
  }
  function closeDrawer() {
    $('sf-cal-drawer').classList.remove('is-open');
    $('sf-cal-drawer').setAttribute('aria-hidden', 'true');
    $('sf-cal-drawer-backdrop').classList.remove('is-open');
  }
  function mobileDateLabel(value, options) {
    return parseDate(value).toLocaleDateString('en-GB', options || { weekday:'long', day:'numeric', month:'short' });
  }
  function itemIsOnDate(item, key) {
    return item.start <= key && (!item.end || item.end > key);
  }
  function renderMobileCalendar(items, days) {
    var monthMode = view === 'month';
    var dayMode = view === 'day';
    var selectedKey = mobileSelectedDate;
    if (monthMode) {
      var monthStart = new Date(anchorDate.getFullYear(), anchorDate.getMonth(), 1);
      var monthEnd = new Date(anchorDate.getFullYear(), anchorDate.getMonth() + 1, 0);
      if (selectedKey.slice(0, 7) !== dateKey(monthStart).slice(0, 7)) {
        selectedKey = dateKey(new Date(anchorDate.getFullYear(), anchorDate.getMonth(), Math.min(new Date().getDate(), monthEnd.getDate())));
      }
      mobileSelectedDate = selectedKey;
    } else if (dayMode) {
      selectedKey = dateKey(anchorDate);
      mobileSelectedDate = selectedKey;
    }

    function statusClass(item) {
      return item.kind === 'long-term' ? 'long-term' : item.status === 'Pending' ? 'pending' : 'confirmed';
    }
    function statusLabel(item) {
      return item.kind === 'long-term' ? 'Long-term rent' : (item.status || 'Confirmed');
    }
    function sourceLabel(item) {
      return item.source === 'Booking.com' ? 'Booking.com' : item.source === 'Airbnb' ? 'Airbnb' : item.source;
    }
    function bookingCard(item) {
      var property = properties.find(function (p) { return p.id === item.property_id; });
      return '<button type="button" class="sf-cal-mobile-booking ' + statusClass(item) +
        '" data-stay-id="' + escapeHtml(item.id) + '" data-stay-kind="' + item.kind + '">' +
        '<span class="sf-cal-mobile-booking-icon">' + (item.source === 'Airbnb' ? 'A' : item.source === 'Booking.com' ? 'B.' : '⌂') + '</span>' +
        '<span class="sf-cal-mobile-booking-copy"><strong>' + escapeHtml(item.title) + '</strong>' +
        '<span>' + escapeHtml(property ? property.property_name : 'Property') + '</span><small>' +
        (item.kind === 'long-term' ? 'Long-term stay · ' : '') +
        escapeHtml(item.start) + ' – ' + escapeHtml(item.end || 'Ongoing') + ' · ' + escapeHtml(sourceLabel(item)) +
        '</small></span><span class="sf-cal-mobile-status">' + escapeHtml(statusLabel(item)) +
        '</span><span class="sf-cal-mobile-chevron">›</span></button>';
    }

    var selectedItems = items.filter(function (item) {
      return itemIsOnDate(item, selectedKey) &&
        filteredProperties.some(function (property) { return property.id === item.property_id; });
    });
    var html = '<div class="sf-cal-mobile-agenda">' +
      '<div class="sf-cal-mobile-controls">' +
        '<label class="sf-cal-mobile-select-wrap"><span>PROPERTY</span><select id="sf-cal-mobile-property"><option value="all">All properties</option>' +
        properties.map(function (p) { return '<option value="' + escapeHtml(p.id) + '">' + escapeHtml(p.property_name) + '</option>'; }).join('') +
        '</select></label>' +
        '<label class="sf-cal-mobile-select-wrap"><span>UNITS</span><select id="sf-cal-mobile-units"><option value="all">All units (' + properties.length + ')</option>' +
        properties.map(function (p) { return '<option value="' + escapeHtml(p.id) + '">' + escapeHtml(propertyLabel(p)) + '</option>'; }).join('') +
        '</select></label>' +
      '</div>' +
      '<div class="sf-cal-mobile-quick-row">' +
        '<button type="button" class="sf-cal-mobile-shortcut ' + (shortTermOnly ? 'is-active' : '') + '" id="sf-cal-mobile-short-term">✓ Short-term only</button>' +
        '<span class="sf-cal-mobile-filter-hint">' + filteredProperties.length + ' units</span>' +
      '</div>';

    if (monthMode) {
      html += '<div class="sf-cal-mobile-month-head"><strong>' + escapeHtml(anchorDate.toLocaleDateString('en-GB',{month:'long',year:'numeric'})) +
        '</strong><span>Choose a date to see stays</span></div><div class="sf-cal-mobile-month-grid">';
      ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].forEach(function (name) {
        html += '<div class="sf-cal-mobile-weekday">' + name + '</div>';
      });
      days.forEach(function (day) {
        var key = dateKey(day);
        var inMonth = day.getMonth() === anchorDate.getMonth();
        var dayItems = items.filter(function (item) {
          return itemIsOnDate(item,key) && filteredProperties.some(function (p) { return p.id === item.property_id; });
        });
        var dots = dayItems.slice(0,3).map(function (item) { return '<b class="' + statusClass(item) + '"></b>'; }).join('');
        html += '<button type="button" class="sf-cal-mobile-date ' + (!inMonth ? 'is-outside ' : '') +
          (key === dateKey(new Date()) ? 'is-today ' : '') + (key === selectedKey ? 'is-selected' : '') +
          '" data-mobile-date="' + key + '"><span>' + day.getDate() + '</span><i class="sf-cal-mobile-dots">' + dots + '</i></button>';
      });
      html += '</div><div class="sf-cal-mobile-agenda-heading"><div><small>SELECTED DATE</small><h3>' +
        escapeHtml(mobileDateLabel(selectedKey,{weekday:'long',day:'numeric',month:'long',year:'numeric'})) +
        '</h3></div><span>' + selectedItems.length + ' stays</span></div>';
      if (selectedItems.length) selectedItems.forEach(function (item) { html += bookingCard(item); });
      else html += '<div class="sf-cal-mobile-empty">No stays on this date.</div>';
    } else if (dayMode) {
      html += '<div class="sf-cal-mobile-agenda-heading"><div><small>DAILY SCHEDULE</small><h3>' +
        escapeHtml(mobileDateLabel(selectedKey,{weekday:'long',day:'numeric',month:'long',year:'numeric'})) +
        '</h3></div><span>' + selectedItems.length + ' stays</span></div>';
      if (selectedItems.length) selectedItems.forEach(function (item) { html += bookingCard(item); });
      else html += '<div class="sf-cal-mobile-empty">No stays scheduled for this day.</div>';
    } else {
      var weekDays = days.slice(0,7);
      html += '<div class="sf-cal-mobile-agenda-heading"><div><small>WEEKLY CALENDAR</small><h3>' +
        escapeHtml(rangeLabel(weekDays)) + '</h3></div><span>' + filteredProperties.length + ' units</span></div>';
      html += '<div class="sf-cal-mobile-week-legend"><span><i class="confirmed"></i> Confirmed</span><span><i class="pending"></i> Pending</span><span><i class="long-term"></i> Long-term</span></div>';
      html += '<div class="sf-cal-mobile-week-scroll"><div class="sf-cal-mobile-week-grid">';
      html += '<div class="sf-cal-mobile-week-header"><span>UNIT</span>';
      weekDays.forEach(function (day) {
        html += '<span class="' + (dateKey(day) === dateKey(new Date()) ? 'is-today' : '') + '">' +
          day.toLocaleDateString('en-GB',{weekday:'short'}) + '<b>' + day.getDate() + '</b></span>';
      });
      html += '</div>';
      if (!filteredProperties.length) html += '<div class="sf-cal-mobile-empty">No units match these filters.</div>';
      filteredProperties.forEach(function (property) {
        var rowItems = items.filter(function (item) {
          return item.property_id === property.id && itemOverlaps(item,weekDays[0],addDays(weekDays[6],1));
        });
        html += '<div class="sf-cal-mobile-week-row"><div class="sf-cal-mobile-week-unit" title="' +
          escapeHtml(propertyLabel(property)) + '">' + escapeHtml(property.apartment || property.property_name) + '</div>';
        weekDays.forEach(function (day) {
          html += '<span class="sf-cal-mobile-week-cell ' + (dateKey(day) === dateKey(new Date()) ? 'is-today' : '') + '"></span>';
        });
        rowItems.forEach(function (item) {
          var itemStart = parseDate(item.start), itemEnd = item.end ? parseDate(item.end) : addDays(weekDays[6],1);
          var startIndex = Math.max(0,Math.floor((itemStart-weekDays[0])/86400000));
          var endIndex = Math.min(7,Math.ceil((itemEnd-weekDays[0])/86400000));
          if (endIndex <= startIndex) return;
          var left = 'calc(78px + (100% - 78px) * ' + (startIndex/7) + ')';
          var width = 'calc((100% - 78px) * ' + ((endIndex-startIndex)/7) + ' - 4px)';
          html += '<button type="button" class="sf-cal-mobile-week-booking ' + statusClass(item) +
            '" style="left:' + left + ';width:' + width + '" data-stay-id="' + escapeHtml(item.id) +
            '" data-stay-kind="' + item.kind + '" title="' + escapeHtml(item.title + ' · ' + item.source) + '">' +
            escapeHtml(item.title) + '</button>';
        });
        html += '</div>';
      });
      html += '</div></div>';
      var checkins = items.filter(function (item) { return item.kind === 'reservation' && item.start === dateKey(new Date()); }).length;
      var checkouts = items.filter(function (item) { return item.kind === 'reservation' && item.end === dateKey(new Date()); }).length;
      var ongoing = items.filter(function (item) { return item.start <= dateKey(new Date()) && (!item.end || item.end > dateKey(new Date())); }).length;
      html += '<div class="sf-cal-mobile-summary">' +
        '<div><strong>' + checkins + '</strong><span>Check-ins</span></div>' +
        '<div><strong>' + checkouts + '</strong><span>Check-outs</span></div>' +
        '<div><strong>' + ongoing + '</strong><span>Ongoing</span></div></div>' +
        '<button type="button" class="sf-cal-mobile-full-list" id="sf-cal-mobile-full-list">View full list (' + rowItemsCount(items,weekDays) + ' stays) ›</button>';
    }

    html += '</div>';
    $('sf-cal-timeline').innerHTML = html;

    var mobileProperty = $('sf-cal-mobile-property');
    if (mobileProperty) {
      mobileProperty.value = $('sf-cal-property-filter').value;
      mobileProperty.addEventListener('change',function () {
        $('sf-cal-property-filter').value = mobileProperty.value;
        selectedUnitIds.clear();
        $('sf-cal-unit-options').querySelectorAll('input').forEach(function (input) { input.checked = false; });
        updateUnitSummary(); refreshMobileFilterCount(); render();
      });
    }
    var mobileUnits = $('sf-cal-mobile-units');
    if (mobileUnits) {
      mobileUnits.value = selectedUnitIds.size === 1 ? Array.from(selectedUnitIds)[0] : 'all';
      mobileUnits.addEventListener('change',function () {
        selectedUnitIds.clear();
        if (mobileUnits.value !== 'all') selectedUnitIds.add(mobileUnits.value);
        $('sf-cal-unit-options').querySelectorAll('input').forEach(function (input) { input.checked = selectedUnitIds.has(input.value); });
        updateUnitSummary(); refreshMobileFilterCount(); render();
      });
    }
    var shortTermButton = $('sf-cal-mobile-short-term');
    if (shortTermButton) shortTermButton.addEventListener('click',function () {
      shortTermOnly = !shortTermOnly;
      updateShortTermOnlyButton(); refreshMobileFilterCount(); render();
    });
    var fullListButton = $('sf-cal-mobile-full-list');
    if (fullListButton) fullListButton.addEventListener('click',function () {
      view = 'day'; anchorDate = new Date(); mobileSelectedDate = dateKey(anchorDate);
      setView('day');
    });
    $('sf-cal-timeline').querySelectorAll('[data-mobile-date]').forEach(function (button) {
      button.addEventListener('click',function () {
        mobileSelectedDate = button.dataset.mobileDate;
        anchorDate = parseDate(mobileSelectedDate);
        render();
      });
    });
    $('sf-cal-timeline').querySelectorAll('[data-stay-id]').forEach(function (button) {
      button.addEventListener('click',function () {
        var item = items.find(function (stay) { return stay.id === button.dataset.stayId && stay.kind === button.dataset.stayKind; });
        var property = item && properties.find(function (p) { return p.id === item.property_id; });
        if (item && property) openDrawer(item,property);
      });
    });
  }
  function rowItemsCount(items, days) {
    var first = dateKey(days[0]), last = dateKey(addDays(days[6],1));
    return items.filter(function (item) { return itemOverlaps(item,parseDate(first),parseDate(last)); }).length;
  }


  function render() {
    visibleDays = periodDays();
    var items = buildStayItems();
    if (shortTermOnly) {
      items = items.filter(function (item) { return item.kind === 'reservation'; });
    }
    updateKpis(items);
    $('sf-cal-period-label').textContent = rangeLabel(visibleDays);
    var lastExclusive = addDays(visibleDays[visibleDays.length - 1], 1);
    filteredProperties = properties.filter(function (property) {
      return matchesFilters(property, items);
    });
    if (window.matchMedia && window.matchMedia('(max-width: 620px)').matches) {
      renderMobileCalendar(items, visibleDays);
      renderDailyActivity(items);
      return;
    }
    var count = visibleDays.length;
    var timelineWidth = Math.max(900, 235 + 42 * count, $('sf-cal-timeline-shell').clientWidth) - 235;
    var html = '<div class="sf-cal-grid-row is-header" style="--sf-cal-days:' + count + '">' +
      '<div class="sf-cal-property-cell"><div class="sf-cal-property-name"><strong>PROPERTY / UNIT</strong><small>' + filteredProperties.length + ' units</small></div></div>';
    visibleDays.forEach(function (day) {
      var key = dateKey(day);
      html += '<div class="sf-cal-day-cell ' + (key === dateKey(new Date()) ? 'is-today ' : '') +
        (day.getDay() === 5 || day.getDay() === 6 ? 'is-weekend' : '') + '">' +
        '<span>' + day.toLocaleDateString('en-GB', { weekday:'short' }) + '</span><strong>' + day.getDate() + '</strong></div>';
    });
    html += '</div>';

    if (!filteredProperties.length) {
      html += '<div class="sf-cal-empty">No properties match these filters.</div>';
    } else {
      filteredProperties.forEach(function (property) {
        var rowItems = items.filter(function (item) {
          return item.property_id === property.id && itemOverlaps(item, visibleDays[0], lastExclusive);
        });
        var rowStyle = '--sf-cal-days:' + count;
        html += '<div class="sf-cal-grid-row is-data" style="' + rowStyle + '">' +
          '<div class="sf-cal-property-cell" title="' + escapeHtml(propertyLabel(property)) + '">' +
          '<div class="sf-cal-property-avatar">' + (property.property_type === 'Villa' ? 'V' : 'A') + '</div>' +
          '<div class="sf-cal-property-name"><strong>' + escapeHtml(property.property_name) + '</strong>' +
          '<small>' + escapeHtml([property.location, property.property_group, property.building, property.apartment].filter(Boolean).join(' · ')) +
          (property.status === 'Maintenance' ? ' · Maintenance' : '') + '</small></div></div>';
        visibleDays.forEach(function (day) {
          var key = dateKey(day);
          html += '<div class="sf-cal-day-cell ' + (key === dateKey(new Date()) ? 'is-today ' : '') +
            (day.getDay() === 5 || day.getDay() === 6 ? 'is-weekend' : '') + '">' + (key === dateKey(new Date()) ? 'Today' : '') + '</div>';
        });
        rowItems.forEach(function (item) {
          var itemStart = parseDate(item.start);
          var itemEnd = item.end ? parseDate(item.end) : addDays(visibleDays[visibleDays.length - 1], 1);
          var startIndex = Math.max(0, Math.floor((itemStart - visibleDays[0]) / 86400000));
          var endIndex = Math.min(count, Math.ceil((itemEnd - visibleDays[0]) / 86400000));
          if (endIndex <= startIndex) return;
          var cssClass = item.kind === 'long-term' ? 'long-term' :
            (item.status === 'Pending' ? 'pending' : 'confirmed');
          var bookingLeft = 235 + timelineWidth * (startIndex / count);
          var bookingWidth = timelineWidth * ((endIndex - startIndex) / count) - 6;
          html += '<button type="button" class="sf-cal-booking ' + cssClass + '" style="left:' + bookingLeft + 'px;width:' + bookingWidth + 'px" data-stay-id="' +
            escapeHtml(item.id) + '" data-stay-kind="' + item.kind + '" title="' +
            escapeHtml(item.title + ' · ' + item.source) + '"><span>' +
            escapeHtml(item.kind === 'long-term' ? 'LEASE · ' : '') + escapeHtml(item.title) +
            '<small>' + escapeHtml(item.source) + '</small></span></button>';
        });
        var todayIndex = visibleDays.findIndex(function (day) { return dateKey(day) === dateKey(new Date()); });
        if (todayIndex >= 0) {
          html += '<div class="sf-cal-today-line" style="left:' + (235 + timelineWidth * (todayIndex / count)) + 'px"></div>';
        }
        html += '</div>';
      });
    }
    $('sf-cal-timeline').innerHTML = html;
    renderDailyActivity(items);
    $('sf-cal-timeline').querySelectorAll('[data-stay-id]').forEach(function (button) {
      button.addEventListener('click', function () {
        var item = items.find(function (stay) { return stay.id === button.dataset.stayId && stay.kind === button.dataset.stayKind; });
        if (!item) return;
        var property = properties.find(function (p) { return p.id === item.property_id; });
        if (property) openDrawer(item, property);
      });
    });
  }
  function populatePropertyFilter() {
    var select = $('sf-cal-property-filter');
    select.innerHTML = '<option value="all">All Properties</option>' + properties.map(function (p) {
      return '<option value="' + escapeHtml(p.id) + '">' + escapeHtml(p.property_name) + '</option>';
    }).join('');
    $('sf-cal-unit-options').innerHTML = properties.map(function (p) {
      return '<label><input type="checkbox" value="' + escapeHtml(p.id) + '"><span>' + escapeHtml(p.property_name) +
        '</span><small>' + escapeHtml([p.property_group,p.building,p.apartment].filter(Boolean).join(' · ')) + '</small></label>';
    }).join('');
    updateUnitSummary();
  }
  function updateUnitSummary() {
    var summary = $('sf-cal-unit-summary');
    if (!selectedUnitIds.size) { summary.textContent = 'All units'; return; }
    summary.textContent = selectedUnitIds.size + ' unit' + (selectedUnitIds.size === 1 ? '' : 's') + ' selected';
  }
  function renderDailyActivity(items) {
    var today = dateKey(new Date());
    var arrivals = items.filter(function (item) { return item.kind === 'reservation' && item.start === today; });
    var departures = items.filter(function (item) { return item.kind === 'reservation' && item.end === today; });
    $('sf-cal-activity-date').textContent = new Date().toLocaleDateString('en-GB', { weekday:'short', day:'numeric', month:'short', year:'numeric' });
    $('sf-cal-arrival-count').textContent = arrivals.length;
    $('sf-cal-departure-count').textContent = departures.length;
    function rows(list, emptyText) {
      if (!list.length) return '<p class="sf-cal-activity-empty">' + emptyText + '</p>';
      return list.map(function (item) {
        var property = properties.find(function (p) { return p.id === item.property_id; });
        return '<button type="button" class="sf-cal-activity-item" data-activity-id="' + escapeHtml(item.id) + '">' +
          '<strong>' + escapeHtml(item.title) + '</strong><span>' + escapeHtml(property ? property.property_name : 'Property') +
          '</span><small>' + escapeHtml(item.source) + '</small></button>';
      }).join('');
    }
    $('sf-cal-arrivals').innerHTML = rows(arrivals, 'No check-ins today');
    $('sf-cal-departures').innerHTML = rows(departures, 'No check-outs today');
    root.querySelectorAll('[data-activity-id]').forEach(function (button) {
      button.addEventListener('click', function () {
        var item = items.find(function (stay) { return stay.id === button.dataset.activityId; });
        var property = item && properties.find(function (p) { return p.id === item.property_id; });
        if (item && property) openDrawer(item, property);
      });
    });
  }
  function formatSyncTime(value) {
    if (!value) return 'Never synced';
    var date = new Date(value);
    if (Number.isNaN(date.getTime())) return 'Date unavailable';
    return date.toLocaleString('en-GB', { day:'2-digit', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit' });
  }
  function syncStatusLabel(status) {
    return ({ success:'Successful', partial:'Completed with issues', failed:'Failed', running:'In progress' })[status] || 'Not synced yet';
  }
  function renderCalendarSyncStatus(connections, errorMessage) {
    var host = $('sf-cal-sync-list');
    if (!host) return;
    if (errorMessage) {
      host.innerHTML = '<div class="sf-cal-sync-empty">Synchronization status is temporarily unavailable. ' + escapeHtml(errorMessage) + '</div>';
      return;
    }
    if (!connections.length) {
      host.innerHTML = '<div class="sf-cal-sync-empty">No active Airbnb or Booking.com iCal imports are connected to this company.</div>';
      return;
    }
    host.innerHTML = connections.map(function (connection) {
      var property = properties.find(function (item) { return item.id === connection.property_id; });
      var propertyName = property ? propertyLabel(property) : 'Property unavailable';
      var status = connection.last_sync_status || 'never';
      var statusClass = ['success','partial','failed','running'].includes(status) ? status : 'never';
      var detail = connection.last_sync_error ? '<p class="sf-cal-sync-error" title="' + escapeHtml(connection.last_sync_error) + '">' + escapeHtml(connection.last_sync_error) + '</p>' : '';
      return '<article class="sf-cal-sync-card">' +
        '<div class="sf-cal-sync-card-top"><strong>' + escapeHtml(connection.provider) + '</strong>' +
        '<span class="sf-cal-sync-status is-' + statusClass + '"><i></i>' + escapeHtml(syncStatusLabel(status)) + '</span></div>' +
        '<div class="sf-cal-sync-property">' + escapeHtml(propertyName) + '</div>' +
        '<div class="sf-cal-sync-time"><span>Last sync</span><strong>' + escapeHtml(formatSyncTime(connection.last_sync_at)) + '</strong></div>' +
        detail + '</article>';
    }).join('');
  }
  async function loadCalendarSyncStatus() {
    try {
      var result = await db.from('calendar_connections')
        .select('id,property_id,provider,last_sync_at,last_sync_status,last_sync_error,import_enabled,inbound_ical_url')
        .eq('company_id', companyId)
        .eq('import_enabled', true)
        .not('inbound_ical_url', 'is', null)
        .order('provider');
      if (result.error) throw result.error;
      var connections = (result.data || []).filter(function (item) {
        return ['Airbnb','Booking.com'].includes(item.provider) && String(item.inbound_ical_url || '').trim();
      });
      renderCalendarSyncStatus(connections);
    } catch (error) {
      console.warn('Calendar sync status could not be loaded:', error);
      renderCalendarSyncStatus([], error.message || 'Please refresh the page.');
    }
  }

  async function loadData() {
    showNotice('', 'info');
    $('sf-cal-timeline').innerHTML = '<div class="sf-cal-loading">Loading properties and stays…</div>';
    var userResult = await db.auth.getUser();
    if (userResult.error) throw userResult.error;
    if (!userResult.data || !userResult.data.user) throw new Error('No authenticated user was found.');
    var profileResult = await db.from('profiles').select('company_id,role,is_active').eq('id', userResult.data.user.id).maybeSingle();
    if (profileResult.error) throw profileResult.error;
    var profile = profileResult.data;
    if (!profile || !profile.is_active || !profile.company_id || !['owner','admin','employee'].includes(profile.role)) {
      throw new Error('Your active company profile could not be verified.');
    }
    companyId = profile.company_id;
    var results = await Promise.all([
      db.from('properties').select('id,company_id,property_name,property_type,location,property_group,building,apartment,status').eq('company_id', companyId).order('property_name'),
      db.from('reservations').select('id,company_id,property_id,guest_id,check_in,check_out,reservation_status,booking_source,total_amount,paid_amount,currency').eq('company_id', companyId).order('check_in'),
      db.from('long_term_contracts').select('id,company_id,property_id,guest_id,contract_number,contract_start_date,contract_end_date,contract_status,rent_amount,currency').eq('company_id', companyId).order('contract_start_date'),
      db.from('guests').select('id,full_name').eq('company_id', companyId)
    ]);
    results.forEach(function (result) { if (result.error) throw result.error; });
    properties = results[0].data || [];
    reservations = results[1].data || [];
    contracts = results[2].data || [];
    guests = results[3].data || [];
    populatePropertyFilter();
    render();
    await loadCalendarSyncStatus();
  }
  function movePeriod(direction) {
    if (view === 'day') anchorDate = addDays(anchorDate, direction);
    else if (view === 'week') anchorDate = addDays(anchorDate, direction * 7);
    else if (view === 'timeline') anchorDate = addDays(anchorDate, direction * 14);
    else anchorDate = new Date(anchorDate.getFullYear(), anchorDate.getMonth() + direction, 1);
    render();
  }
  function setView(nextView) {
    view = nextView;
    document.querySelectorAll('#sf-calendar-page [data-view]').forEach(function (button) {
      var active = button.dataset.view === view;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    render();
  }
  async function initialize() {
    try {
      if (!window.StayFlowReady) throw new Error('StayFlow authentication is not available.');
      await window.StayFlowReady;
      db = window.StayFlowSupabase;
      if (!db) throw new Error('StayFlow Supabase client is not available.');
      await loadData();
      console.log('StayFlow Calendar initialized.', { properties:properties.length, reservations:reservations.length, contracts:contracts.length });
    } catch (error) {
      console.error('StayFlow Calendar initialization error:', error);
      $('sf-cal-timeline').innerHTML = '<div class="sf-cal-empty">Unable to load Calendar. Please refresh the page or contact your administrator.</div>';
      showNotice(error.message || 'Unable to initialize Calendar.', 'error');
    }
  }


  var activityToggle = $('sf-cal-activity-toggle');
  if (activityToggle) {
    activityToggle.addEventListener('click', function () {
      var layout = $('sf-cal-timeline-shell').parentElement;
      var collapsed = layout.classList.toggle('is-activity-collapsed');
      activityToggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      activityToggle.setAttribute('aria-label', collapsed ? 'Expand arrivals and departures panel' : 'Collapse arrivals and departures panel');
      activityToggle.setAttribute('title', collapsed ? 'Expand panel' : 'Collapse panel');
      activityToggle.textContent = collapsed ? '›' : '‹';
    });
  }

  /* Mobile filter sheet controls */
  var mobileFilterButton = document.createElement('button');
  mobileFilterButton.type = 'button';
  mobileFilterButton.className = 'sf-cal-mobile-filter-trigger';
  mobileFilterButton.innerHTML = '☷ <span>Filters</span>';
  mobileFilterButton.setAttribute('aria-expanded', 'false');
  var activeFilterCount = document.createElement('b');
  activeFilterCount.className = 'sf-cal-mobile-filter-count';
  mobileFilterButton.appendChild(activeFilterCount);
  root.querySelector('.sf-cal-toolbar').appendChild(mobileFilterButton);

  var filterSheetBackdrop = document.createElement('button');
  filterSheetBackdrop.type = 'button';
  filterSheetBackdrop.className = 'sf-cal-filter-backdrop';
  filterSheetBackdrop.setAttribute('aria-label', 'Close filters');
  root.querySelector('.sf-cal-workspace').appendChild(filterSheetBackdrop);

  var filterSheetActions = document.createElement('div');
  filterSheetActions.className = 'sf-cal-mobile-filter-actions';
  filterSheetActions.innerHTML = '<button type="button" class="sf-cal-filter-cancel">Close</button><button type="button" class="sf-cal-filter-apply">Apply filters</button>';
  root.querySelector('.sf-cal-filters').appendChild(filterSheetActions);

  function updateShortTermOnlyButton() {
    var button = $('sf-cal-short-term-only');
    if (!button) return;
    button.classList.toggle('is-active', shortTermOnly);
    button.setAttribute('aria-pressed', shortTermOnly ? 'true' : 'false');
  }

  function refreshMobileFilterCount() {
    var count = 0;
    if ($('sf-cal-property-filter').value !== 'all') count++;
    if (selectedUnitIds.size) count++;
    if ($('sf-cal-status-filter').value !== 'all') count++;
    if ($('sf-cal-source-filter').value !== 'all') count++;
    if ($('sf-cal-search').value.trim()) count++;
    if (shortTermOnly) count++;
    activeFilterCount.textContent = count ? String(count) : '';
    activeFilterCount.hidden = !count;
  }
  var shortTermOnlyButton = $('sf-cal-short-term-only');
  if (shortTermOnlyButton) {
    shortTermOnlyButton.addEventListener('click', function () {
      shortTermOnly = !shortTermOnly;
      updateShortTermOnlyButton();
      refreshMobileFilterCount();
      render();
    });
  }

  function closeMobileFilters() {
    root.classList.remove('sf-cal-filters-open');
    mobileFilterButton.setAttribute('aria-expanded', 'false');
  }
  mobileFilterButton.addEventListener('click', function () {
    root.classList.add('sf-cal-filters-open');
    mobileFilterButton.setAttribute('aria-expanded', 'true');
    refreshMobileFilterCount();
  });
  filterSheetBackdrop.addEventListener('click', closeMobileFilters);
  filterSheetActions.querySelector('.sf-cal-filter-cancel').addEventListener('click', closeMobileFilters);
  filterSheetActions.querySelector('.sf-cal-filter-apply').addEventListener('click', function () {
    closeMobileFilters();
    refreshMobileFilterCount();
    render();
  });
  ['sf-cal-property-filter','sf-cal-status-filter','sf-cal-source-filter','sf-cal-search'].forEach(function (id) {
    $(id).addEventListener('change', refreshMobileFilterCount);
    $(id).addEventListener('input', refreshMobileFilterCount);
  });
  var mobileOriginalRender = render;
  window.addEventListener('resize', function () {
    if (window.matchMedia && window.matchMedia('(max-width: 620px)').matches) mobileOriginalRender();
  });

  var syncToggle = $('sf-cal-sync-toggle');
  if (syncToggle) {
    syncToggle.addEventListener('click', function () {
      var panel = syncToggle.closest('.sf-cal-sync-panel');
      var list = $('sf-cal-sync-list');
      var expanded = syncToggle.getAttribute('aria-expanded') === 'true';
      syncToggle.setAttribute('aria-expanded', String(!expanded));
      panel.classList.toggle('is-collapsed', expanded);
      if (list) list.setAttribute('aria-hidden', String(expanded));
    });
  }

  $('sf-cal-prev').addEventListener('click', function () { movePeriod(-1); });
  $('sf-cal-next').addEventListener('click', function () { movePeriod(1); });
  $('sf-cal-today').addEventListener('click', function () { anchorDate = new Date(); mobileSelectedDate = dateKey(anchorDate); render(); });
  $('sf-cal-refresh').addEventListener('click', function () { loadData().catch(function (error) { showNotice(error.message, 'error'); }); });
  $('sf-cal-search').addEventListener('input', render);
  ['sf-cal-property-filter','sf-cal-status-filter','sf-cal-source-filter'].forEach(function (id) { $(id).addEventListener('change', render); });
  $('sf-cal-unit-options').addEventListener('change', function (event) {
    if (event.target.type !== 'checkbox') return;
    if (event.target.checked) selectedUnitIds.add(event.target.value); else selectedUnitIds.delete(event.target.value);
    updateUnitSummary(); refreshMobileFilterCount(); render();
  });
  $('sf-cal-clear-filters').addEventListener('click', function () {
    $('sf-cal-property-filter').value = 'all';
    shortTermOnly = false;
    updateShortTermOnlyButton();
    refreshMobileFilterCount();
    $('sf-cal-status-filter').value = 'all';
    $('sf-cal-source-filter').value = 'all';
    $('sf-cal-search').value = '';
    selectedUnitIds.clear();
    $('sf-cal-unit-options').querySelectorAll('input').forEach(function (input) { input.checked = false; });
    updateUnitSummary(); render();
  });
  document.addEventListener('click', function (event) {
    var picker = $('sf-cal-unit-picker');
    if (picker && !picker.contains(event.target)) picker.removeAttribute('open');
  });
  document.querySelectorAll('#sf-calendar-page [data-view]').forEach(function (button) { button.addEventListener('click', function () { setView(button.dataset.view); }); });
  $('sf-cal-drawer-close').addEventListener('click', closeDrawer);
  $('sf-cal-drawer-backdrop').addEventListener('click', closeDrawer);
  document.addEventListener('keydown', function (event) { if (event.key === 'Escape') closeDrawer(); });

  initialize();
})();
