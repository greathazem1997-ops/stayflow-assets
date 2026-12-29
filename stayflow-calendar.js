(function () {
  'use strict';

  var root = document.getElementById('sf-calendar-page');
  if (!root || window.StayFlowCalendarInitialized) return;
  window.StayFlowCalendarInitialized = true;

  var db = null;
  var companyId = null;
  var billingAccountId = null;
  var isIndividualSaas = false;
  function scopeField(){return isIndividualSaas?'billing_account_id':'company_id';}
  function scopeValue(){return isIndividualSaas?billingAccountId:companyId;}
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
  var mobileSelectedUnitId = null;
  var mobileUnitExplicitlyChosen = false;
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
      if (item.kind === 'long-term') return 'Long-term';
      return item.status === 'Checked In' ? 'Checked-in' : (item.status || 'Confirmed');
    }
    function sourceLabel(item) {
      return item.source === 'Booking.com' ? 'Booking.com' : item.source === 'Airbnb' ? 'Airbnb' : item.source;
    }
    function dateShort(value) {
      return parseDate(value).toLocaleDateString('en-GB',{day:'numeric',month:'short'});
    }
    function bookingCard(item) {
      var property = properties.find(function (p) { return p.id === item.property_id; });
      return '<button type="button" class="sf-cal-mobile-booking ' + statusClass(item) +
        '" data-stay-id="' + escapeHtml(item.id) + '" data-stay-kind="' + item.kind + '">' +
        (property && property.calendar_cover_url ? '<img class="sf-cal-mobile-booking-photo" src="' + escapeHtml(property.calendar_cover_url) + '" alt="' + escapeHtml(property.property_name) + '">' :
          '<span class="sf-cal-mobile-booking-photo sf-cal-mobile-photo-placeholder">⌂</span>') +
        '<span class="sf-cal-mobile-booking-copy"><strong>' + escapeHtml(item.title) + '</strong>' +
        '<span>' + escapeHtml(property ? property.property_name : 'Property') + '</span><small>' +
        dateShort(item.start) + ' – ' + dateShort(item.end || item.start) + ' · ' + escapeHtml(sourceLabel(item)) +
        '</small></span><span class="sf-cal-mobile-status">' + escapeHtml(statusLabel(item)) +
        '</span><span class="sf-cal-mobile-chevron">›</span></button>';
    }

    var unit = mobileSelectedUnitId && mobileSelectedUnitId !== 'all'
      ? properties.find(function (p) { return p.id === mobileSelectedUnitId; }) : null;
    var scopedItems = items.filter(function (item) {
      return filteredProperties.some(function (property) { return property.id === item.property_id; });
    });
    var selectedItems = scopedItems.filter(function (item) { return itemIsOnDate(item, selectedKey); });
    var html = '<div class="sf-cal-mobile-agenda">' +
      '<div class="sf-cal-mobile-unit-head">' +
      (unit && unit.calendar_cover_url ? '<img class="sf-cal-mobile-unit-photo" src="' + escapeHtml(unit.calendar_cover_url) + '" alt="' + escapeHtml(unit.property_name) + '">' :
        '<div class="sf-cal-mobile-unit-photo sf-cal-mobile-photo-placeholder">⌂</div>') +
      '<div class="sf-cal-mobile-unit-copy"><small>UNIT CALENDAR</small><strong>' +
      escapeHtml(unit ? propertyLabel(unit) : 'All units') + '</strong><span>' +
      escapeHtml(unit ? [unit.property_type,unit.location].filter(Boolean).join(' · ') : scopedItems.length + ' stays across selected units') +
      '</span></div><div class="sf-cal-mobile-unit-picker-wrap"><button type="button" class="sf-cal-mobile-unit-picker" id="sf-cal-mobile-unit-picker" aria-expanded="false">' +
      '<span>Change unit</span><b>⌄</b></button><div class="sf-cal-mobile-unit-menu" id="sf-cal-mobile-unit-menu" hidden>' +
      '<button type="button" class="sf-cal-mobile-unit-option" data-mobile-unit="all"><span class="sf-cal-mobile-unit-option-photo">▦</span><span><strong>All units</strong><small>Combined calendar</small></span>' +
      (mobileSelectedUnitId === 'all' ? '<b>✓</b>' : '') + '</button>' +
      properties.map(function(p) {
        return '<button type="button" class="sf-cal-mobile-unit-option ' + (unit && p.id === unit.id ? 'is-selected' : '') +
          '" data-mobile-unit="' + escapeHtml(p.id) + '">' +
          (p.calendar_cover_url ? '<img class="sf-cal-mobile-unit-option-photo" src="' + escapeHtml(p.calendar_cover_url) + '" alt="">' :
            '<span class="sf-cal-mobile-unit-option-photo">⌂</span>') +
          '<span><strong>' + escapeHtml(p.property_name) + '</strong><small>' +
          escapeHtml([p.property_group,p.building,p.apartment].filter(Boolean).join(' · ') || p.property_type || 'Unit') +
          '</small></span>' + (unit && p.id === unit.id ? '<b>✓</b>' : '') + '</button>';
      }).join('') + '</div></div></div>';

    if (monthMode) {
      html += '<div class="sf-cal-mobile-month-nav"><strong>' +
        escapeHtml(anchorDate.toLocaleDateString('en-GB',{month:'long',year:'numeric'})) +
        '</strong><span>Select a date to view its reservations</span></div>';
      html += '<div class="sf-cal-mobile-month-grid"><div class="sf-cal-mobile-weekdays">';
      ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].forEach(function (name) { html += '<span>' + name + '</span>'; });
      html += '</div>';
      for (var weekIndex=0; weekIndex<6; weekIndex++) {
        var weekDays = days.slice(weekIndex*7,weekIndex*7+7);
        if (!weekDays.length) continue;
        html += '<div class="sf-cal-mobile-month-week"><div class="sf-cal-mobile-month-dates">';
        weekDays.forEach(function(day) {
          var key=dateKey(day), inMonth=day.getMonth()===anchorDate.getMonth();
          var count=scopedItems.filter(function(item){return itemIsOnDate(item,key);}).length;
          html += '<button type="button" class="sf-cal-mobile-date ' + (!inMonth?'is-outside ':'') +
            (key===dateKey(new Date())?'is-today ':'') + (key===selectedKey?'is-selected':'') +
            '" data-mobile-date="' + key + '"><span>' + day.getDate() + '</span>' +
            (count ? '<i>' + count + '</i>' : '') + '</button>';
        });
        html += '</div><div class="sf-cal-mobile-month-bars">';
        var weekStart=dateKey(weekDays[0]), weekEnd=dateKey(addDays(weekDays[6],1));
        var weekItems=scopedItems.filter(function(item){
          return item.start < weekEnd && (!item.end || item.end > weekStart);
        }).sort(function(a,b){return a.start.localeCompare(b.start);});
        var lanes=[];
        weekItems.forEach(function(item){
          var startKey=item.start<weekStart?weekStart:item.start;
          var endKey=!item.end||item.end>weekEnd?weekEnd:item.end;
          var startIndex=Math.max(0,Math.round((parseDate(startKey)-weekDays[0])/86400000));
          var endIndex=Math.min(7,Math.round((parseDate(endKey)-weekDays[0])/86400000));
          if(endIndex<=startIndex) return;
          var lane=0;
          while(lanes[lane]!==undefined && lanes[lane]>startIndex) lane++;
          lanes[lane]=endIndex;
          html += '<button type="button" class="sf-cal-mobile-month-bar ' + statusClass(item) +
            '" style="grid-column:' + (startIndex+1) + ' / ' + (endIndex+1) + ';grid-row:' + (lane+1) +
            '" data-stay-id="' + escapeHtml(item.id) + '" data-stay-kind="' + item.kind + '">' +
            escapeHtml(item.title) + '</button>';
        });
        html += '</div></div>';
      }
      html += '</div><div class="sf-cal-mobile-legend">' +
        '<span><i class="confirmed"></i> Booked</span><span><i class="pending"></i> Pending</span>' +
        '<span><i class="long-term"></i> Long-term</span></div>';
      html += '<section class="sf-cal-mobile-selected-day"><div class="sf-cal-mobile-section-head"><div><small>SELECTED DATE</small><h3>' +
        escapeHtml(mobileDateLabel(selectedKey,{weekday:'short',day:'numeric',month:'long',year:'numeric'})) +
        '</h3></div><b>' + selectedItems.length + ' stays</b></div>';
      if (selectedItems.length) selectedItems.forEach(function(item){html+=bookingCard(item);});
      else html += '<div class="sf-cal-mobile-empty">No reservation or rental on this date.</div>';
      html += '</section>';
    } else if (dayMode) {
      html += '<div class="sf-cal-mobile-period-title"><small>DAY VIEW</small><h3>' +
        escapeHtml(mobileDateLabel(selectedKey,{weekday:'long',day:'numeric',month:'long',year:'numeric'})) +
        '</h3></div>';
      if (selectedItems.length) selectedItems.forEach(function(item){html+=bookingCard(item);});
      else html += '<div class="sf-cal-mobile-empty">No stays scheduled for this day.</div>';
    } else {
      html += '<div class="sf-cal-mobile-period-title"><small>WEEK VIEW</small><h3>' +
        escapeHtml(rangeLabel(days.slice(0,7))) + '</h3></div>';
      html += '<div class="sf-cal-mobile-week-strip">';
      days.slice(0,7).forEach(function(day){
        var key=dateKey(day), count=scopedItems.filter(function(item){return itemIsOnDate(item,key);}).length;
        html += '<button type="button" class="' + (key===selectedKey?'is-selected ':'') +
          (key===dateKey(new Date())?'is-today':'') + '" data-mobile-date="' + key + '">' +
          '<small>' + day.toLocaleDateString('en-GB',{weekday:'short'}) + '</small><strong>' + day.getDate() + '</strong>' +
          (count?'<i>'+count+'</i>':'') + '</button>';
      });
      html += '</div><div class="sf-cal-mobile-section-head"><div><small>SELECTED DATE</small><h3>' +
        escapeHtml(mobileDateLabel(selectedKey)) + '</h3></div><b>' + selectedItems.length + ' stays</b></div>';
      if (selectedItems.length) selectedItems.forEach(function(item){html+=bookingCard(item);});
      else html += '<div class="sf-cal-mobile-empty">No stays scheduled for this date.</div>';
    }

    var nextReservations=scopedItems.filter(function(item){return item.kind==='reservation' && item.start>=dateKey(new Date());})
      .sort(function(a,b){return a.start.localeCompare(b.start);});
    var nextItem=nextReservations[0];
    var activeLongTerm=scopedItems.filter(function(item){return item.kind==='long-term' && item.start<=dateKey(new Date()) && (!item.end || item.end>dateKey(new Date()));});
    html += '<div class="sf-cal-mobile-upcoming"><div class="sf-cal-mobile-section-title">Upcoming</div>';
    if(nextItem) html += '<button type="button" class="sf-cal-mobile-upcoming-card" data-stay-id="' + escapeHtml(nextItem.id) +
      '" data-stay-kind="' + nextItem.kind + '"><span class="sf-cal-mobile-upcoming-source">' +
      (nextItem.source==='Airbnb'?'A':nextItem.source==='Booking.com'?'B.':'⌂') + '</span><span><strong>' +
      escapeHtml(nextItem.title) + '</strong><small>' + dateShort(nextItem.start) + ' · ' + escapeHtml(nextItem.source) +
      '</small></span><b>Next check-in</b></button>';
    else html += '<div class="sf-cal-mobile-empty">No upcoming short-term check-ins.</div>';
    if(activeLongTerm.length) {
      html += '<div class="sf-cal-mobile-section-title">Active long-term rental</div>';
      activeLongTerm.forEach(function(item){html+=bookingCard(item);});
    }
    html += '</div><a class="sf-cal-mobile-add-reservation" href="/reservations">＋ Add Reservation</a>';
    html += '</div>';
    $('sf-cal-timeline').innerHTML = html;

    var unitPicker=$('sf-cal-mobile-unit-picker');
    var unitMenu=$('sf-cal-mobile-unit-menu');
    if(unitPicker && unitMenu) {
      unitPicker.addEventListener('click',function(){
        var opening=unitMenu.hidden;
        unitMenu.hidden=!opening;
        unitPicker.setAttribute('aria-expanded',String(opening));
      });
      unitMenu.querySelectorAll('[data-mobile-unit]').forEach(function(option){
        option.addEventListener('click',function(){
          mobileSelectedUnitId=option.dataset.mobileUnit;
          mobileUnitExplicitlyChosen=true;
          mobileAgendaSignature='';
          render();
        });
      });
    }
    $('sf-cal-timeline').querySelectorAll('[data-mobile-date]').forEach(function(button){
      button.addEventListener('click',function(){
        mobileSelectedDate=button.dataset.mobileDate;
        anchorDate=parseDate(mobileSelectedDate);
        render();
      });
    });
    $('sf-cal-timeline').querySelectorAll('[data-stay-id]').forEach(function(button){
      button.addEventListener('click',function(){
        var item=items.find(function(stay){return stay.id===button.dataset.stayId && stay.kind===button.dataset.stayKind;});
        var property=item && properties.find(function(p){return p.id===item.property_id;});
        if(item && property) openDrawer(item,property);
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
    var isMobileCalendar = window.matchMedia && window.matchMedia('(max-width: 620px)').matches;
    filteredProperties = properties.filter(function (property) { return matchesFilters(property, items); });
    if (isMobileCalendar) {
      if (!mobileUnitExplicitlyChosen || !mobileSelectedUnitId) {
        var firstActiveUnit = properties.find(function (property) { return String(property.status || '').toLowerCase() === 'active'; }) || properties[0];
        mobileSelectedUnitId = firstActiveUnit ? firstActiveUnit.id : 'all';
      }
      if (mobileSelectedUnitId !== 'all') filteredProperties = filteredProperties.filter(function (property) { return property.id === mobileSelectedUnitId; });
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
        .eq(scopeField(), scopeValue())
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

  async function loadPropertyCalendarPhotos(propertyList) {
    propertyList.forEach(function(property) { property.calendar_cover_url = null; });
    if (!propertyList.length) return;
    try {
      var ids = propertyList.map(function(property) { return property.id; });
      var mediaResult = await db.from('property_media')
        .select('id,property_id,storage_path,display_order,is_cover')
        .eq(scopeField(), scopeValue())
        .in('property_id', ids)
        .order('display_order', {ascending:true});
      if (mediaResult.error) throw mediaResult.error;
      var media = mediaResult.data || [];
      var covers = [];
      propertyList.forEach(function(property) {
        var candidates = media.filter(function(item) {
          return String(item.property_id) === String(property.id);
        }).sort(function(a,b) {
          if (a.is_cover !== b.is_cover) return a.is_cover ? -1 : 1;
          return (a.display_order || 0) - (b.display_order || 0);
        });
        if (candidates.length) covers.push({property:property,media:candidates[0]});
      });
      var next = 0;
      async function signWorker() {
        while (next < covers.length) {
          var entry = covers[next++];
          try {
            var signed = await db.storage.from('property-media').createSignedUrl(entry.media.storage_path, 3600);
            if (!signed.error && signed.data && signed.data.signedUrl) {
              entry.property.calendar_cover_url = signed.data.signedUrl;
            }
          } catch (error) {
            console.warn('Calendar property cover could not be loaded:', entry.property.id, error);
          }
        }
      }
      await Promise.all(Array.from({length:Math.min(3,covers.length)},signWorker));
    } catch (error) {
      console.warn('Calendar property photos are unavailable:', error);
    }
  }

  async function loadData() {
    showNotice('', 'info');
    $('sf-cal-timeline').innerHTML = '<div class="sf-cal-loading">Loading properties and stays…</div>';
    var userResult = await db.auth.getUser();
    if (userResult.error) throw userResult.error;
    if (!userResult.data || !userResult.data.user) throw new Error('No authenticated user was found.');
    var profileResult = await db.from('profiles').select('company_id,role,is_active,is_platform_admin').eq('id', userResult.data.user.id).maybeSingle();
    if (profileResult.error) throw profileResult.error;
    var profile = profileResult.data;
    if (!profile || profile.is_active !== true) throw new Error('Your active profile could not be verified.');

    // Use the same authoritative account classification as the shared auth layer.
    // Do not infer Individual SaaS from company_saas_access: legacy profiles may
    // retain that flag while their actual role access is Individual SaaS.
    var roleAccessResult = await db.rpc('hv_current_user_role_access');
    if (roleAccessResult.error) throw roleAccessResult.error;
    var roleAccess = roleAccessResult.data || {};
    isIndividualSaas = roleAccess.is_individual_saas === true;

    companyId = profile.company_id || null;
    if (isIndividualSaas) {
      var accountResult = await db.rpc('sf_pm_current_billing_account_id');
      if (accountResult.error) throw accountResult.error;
      if (!accountResult.data) throw new Error('An active Individual SaaS subscription is required.');
      billingAccountId = accountResult.data;
    } else if (!companyId || !['owner','admin','employee'].includes(profile.role)) {
      throw new Error('Your active company profile could not be verified.');
    }
    var results = await Promise.all([
      db.from('properties').select('id,company_id,billing_account_id,property_name,property_type,location,property_group,building,apartment,status').eq(scopeField(), scopeValue()).order('property_name'),
      db.from('reservations').select('id,company_id,billing_account_id,property_id,guest_id,check_in,check_out,reservation_status,booking_source,total_amount,paid_amount,currency').eq(scopeField(), scopeValue()).order('check_in'),
      isIndividualSaas ? Promise.resolve({data:[],error:null}) : db.from('long_term_contracts').select('id,company_id,property_id,guest_id,contract_number,contract_start_date,contract_end_date,contract_status,rent_amount,currency').eq('company_id', companyId).order('contract_start_date'),
      db.from('guests').select('id,full_name').eq(scopeField(), scopeValue())
    ]);
    results.forEach(function (result) { if (result.error) throw result.error; });
    properties = results[0].data || [];
    await loadPropertyCalendarPhotos(properties);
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
    mobileSelectedUnitId = null;
    mobileUnitExplicitlyChosen = false;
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
