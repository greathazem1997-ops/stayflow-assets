/* =====================================================
   STAYFLOW - FINANCIAL MANAGEMENT
   Phase 1B: RPC-Backed Read-Only Integration
   Phase 1: Hardened RPC-Backed Read-Only Integration
   All aggregation happens in the database (SECURITY DEFINER)
   ===================================================== */

  if (!root || root.dataset.initialized === '1') return;
  root.dataset.initialized = '1';

  // State
  // Client & session state
  var db = null;
  var profile = null;
  var companyId = null;

  var properties = [];          // id, property_name, status
  var dashboardRows = [];       // metric, currency, total
  var performanceRows = [];     // property_id, property_name, property_status, metric, currency, total
  var recentTransactions = [];  // transaction_id, payment_date, payment_method, receipt_number, amount, currency, property_name, notes
  // Cached domain data
  var properties = [];
  var reservationRows = [];
  var dashboardRows = [];
  var performanceRows = [];
  var recentTransactions = [];

  // Independent request sequence guards (prevent stale responses overwriting newer state)
  var reqSeq = {
    resSummary: 0,
    dashboard: 0,
    performance: 0,
    payments: 0,
    properties: 0
  };

  // Independent section state tracking
  var sectionState = {
    resSummary: 'idle',
    dashboard: 'idle',
    performance: 'idle',
    payments: 'idle'
  };

  var METRIC_LABELS = {
    reservations_paid: 'Reservations Collected',
    reservations_unpaid: 'Reservations Outstanding',
    ltr_collected: 'LTR Collected',
    ltr_open: 'LTR Outstanding',
    deposits_held: 'Deposits Held'
  };

  var METRIC_ORDER = {
    reservations_paid: 1,
    reservations_unpaid: 2,
    ltr_collected: 3,
    ltr_open: 4
  };

  // UI Elements
  var noticeBox = document.getElementById('sf-fin-notice');
  }

  function formatNumber(value) {
    var num = Number(value);
    if (!Number.isFinite(num)) num = 0;
    return Number(value || 0).toLocaleString('en-US', {
    return num.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
  }

  function formatMoney(amount, currency) {
    var code = currency ? String(currency).toUpperCase() : '';
    return (currency || 'EGP') + ' ' + formatNumber(amount);
    return (code ? code + ' ' : '') + formatNumber(amount);
  }

  // Aggregate an array of {currency, total} rows into a currency-safe string
  function formatMoneyGroups(rows, amountGetter) {
    var totals = {};

    (rows || []).forEach(function (row) {
      var currency = String(row.currency || 'EGP').toUpperCase();
      var amount = Number(amountGetter(row) || 0);

      if (!Number.isFinite(amount)) amount = 0;
      totals[currency] = (totals[currency] || 0) + amount;
    });

    var currencies = Object.keys(totals).sort();

    if (!currencies.length) return '0.00';
  function setText(id, val) {
    var el = document.getElementById(id);
    if (el) el.textContent = val;
  }

    return currencies.map(function (currency) {
      return currency + ' ' + formatNumber(totals[currency]);
    }).join(' | ');
  function setHidden(id, isHidden) {
    var el = document.getElementById(id);
    if (el) el.hidden = !!isHidden;
  }

  function showNotice(message, type) {
    if (!noticeBox) return;
    noticeBox.textContent = message;
    noticeBox.className = 'sf-fin-notice ' + (type || 'info');
    noticeBox.hidden = false;
  }

    if (type !== 'error') {
      setTimeout(function() { noticeBox.hidden = true; }, 8000);
    }
  function clearNotice() {
    if (!noticeBox) return;
    noticeBox.hidden = true;
    noticeBox.textContent = '';
  }

  function localDateString(date) {
    var y = date.getFullYear();
    var m = String(date.getMonth() + 1).padStart(2, '0');
    var d = String(date.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + d;
  }

  function addDays(date, days) {
    var result = new Date(date);
    result.setDate(result.getDate() + days);
    return result;
  function addDaysLocal(date, days) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
  }

  function isValidIsoDate(str) {
    if (!str || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return false;
    var parts = str.split('-');
    var y = Number(parts[0]);
    var m = Number(parts[1]);
    var d = Number(parts[2]);
    var dt = new Date(y, m - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
  }

  // Group {currency, total} rows by currency without merging different currencies.
  // Returns { hasData: boolean, text: string }.
  function formatCurrencyMetric(rows) {
    var validRows = (rows || []).filter(function (row) {
      return row && row.total !== null && row.total !== undefined && row.currency;
    });

    if (!validRows.length) {
      return { hasData: false, text: '—' };
    }

    var totals = {};
    validRows.forEach(function (row) {
      var code = String(row.currency).toUpperCase();
      var amount = Number(row.total);
      if (!Number.isFinite(amount)) amount = 0;
      totals[code] = (totals[code] || 0) + amount;
    });

    var currencies = Object.keys(totals).sort();
    var text = currencies.map(function (code) {
      return code + ' ' + formatNumber(totals[code]);
    }).join(' | ');

    return { hasData: true, text: text };
  }

  function setSectionState(sectionKey, state, errorMessage) {
    sectionState[sectionKey] = state;

    var prefixMap = {
      resSummary: 'sf-fin-res',
      dashboardLtr: 'sf-fin-ltr',
      dashboardDep: 'sf-fin-dep',
      performance: 'sf-fin-perf',
      payments: 'sf-fin-pay'
    };

    var keys = sectionKey === 'dashboard'
      ? ['dashboardLtr', 'dashboardDep']
      : [sectionKey];

    keys.forEach(function (k) {
      var p = prefixMap[k];
      if (!p) return;
      setHidden(p + '-loading', state !== 'loading');
      setHidden(p + '-error', state !== 'error');
      setHidden(p + '-content', state === 'loading' || state === 'error');
      if (state === 'error') {
        setText(p + '-error-msg', errorMessage || 'Unable to load section data.');
      }
    });
  }

  // =========================================
      var timer = setInterval(function () {
        if (window.StayFlowSupabase && window.StayFlowReady) {
          clearInterval(timer);
          window.StayFlowReady.then(function() {
            resolve(window.StayFlowSupabase);
          Promise.resolve(window.StayFlowReady).then(function (client) {
            resolve(client || window.StayFlowSupabase);
          }).catch(reject);
          return;
        }
      var userResult = await db.auth.getUser();
      if (userResult.error) throw userResult.error;
      var user = userResult.data && userResult.data.user;
      if (!user) throw new Error('Not authenticated');
      if (!user) throw new Error('Not authenticated.');

      var profileResult = await db
        .from('profiles')
        .select('company_id, role, is_active, is_super_admin')
        .select('company_id, role, is_active, is_super_admin, is_platform_admin')
        .eq('id', user.id)
        .maybeSingle();

      if (profileResult.error) throw profileResult.error;
      profile = profileResult.data;

      if (!profile || !profile.company_id || !profile.is_active) {
      if (!profile || !profile.company_id || profile.is_active !== true) {
        throw new Error('Active company profile not found.');
      }

      // Strict role check: owner / admin / super admin only
      if (profile.is_platform_admin === true) {
        throw new Error('Insufficient permissions to access Financial Management.');
      }

      if (
        profile.role !== 'owner' &&
        profile.role !== 'admin' &&

      initTabs();
      initFilters();
      initRetryButtons();
      await loadAllData();

      console.log('StayFlow Financial (RPC mode) Initialized.');

    } catch (error) {
      console.error('Financial Init Error:', error);
      showNotice(error.message || 'Unable to initialize financial module.', 'error');
        var target = tab.getAttribute('data-tab');

        tabs.forEach(function (t) {
          var isSelected = t === tab;
          t.classList.toggle('active', t === tab);
          t.setAttribute('aria-selected', t === tab ? 'true' : 'false');
          t.classList.toggle('active', isSelected);
          t.setAttribute('aria-selected', isSelected ? 'true' : 'false');
        });

        root.querySelectorAll('.sf-fin-panel').forEach(function (panel) {
  }

  // =========================================
  // FILTERS
  // FILTERS & RETRY HANDLERS
  // =========================================

  function syncCustomDateVisibility() {
    var isCustom = datePreset && datePreset.value === 'custom';
    if (customDatesWrap) customDatesWrap.hidden = !isCustom;
    if (customDatesToWrap) customDatesToWrap.hidden = !isCustom;
  }

  function initFilters() {
    if (datePreset) {
      if (!datePreset.value) datePreset.value = 'last30';
      syncCustomDateVisibility();

      datePreset.addEventListener('change', function() {
      datePreset.addEventListener('change', function () {
        var isCustom = datePreset.value === 'custom';
        if (customDatesWrap) customDatesWrap.hidden = !isCustom;
        if (customDatesToWrap) customDatesToWrap.hidden = !isCustom;
        updateDashboard();
        syncCustomDateVisibility();

        if (isCustom && dateFromInput && dateToInput && !dateFromInput.value && !dateToInput.value) {
          var today = new Date();
          dateFromInput.value = localDateString(addDaysLocal(today, -29));
          dateToInput.value = localDateString(today);
        }

        clearNotice();
        loadReservationSummary();
      });
    }

    [propertyFilter, dateFromInput, dateToInput].forEach(function(el) {
      if (el) el.addEventListener('change', updateDashboard);
    [dateFromInput, dateToInput].forEach(function (el) {
      if (el) {
        el.addEventListener('change', function () {
          clearNotice();
          loadReservationSummary();
        });
      }
    });

    if (propertyFilter) {
      propertyFilter.addEventListener('change', function () {
        renderPropertyPerformance();
      });
    }

    if (refreshBtn) {
      refreshBtn.addEventListener('click', loadAllData);
      refreshBtn.addEventListener('click', function () {
        clearNotice();
        loadAllData();
      });
    }
  }

  function initRetryButtons() {
    var bindRetry = function (id, handler) {
      var btn = document.getElementById(id);
      if (btn) btn.addEventListener('click', handler);
    };

    bindRetry('sf-fin-res-retry', loadReservationSummary);
    bindRetry('sf-fin-ltr-retry', loadDashboardSummary);
    bindRetry('sf-fin-dep-retry', loadDashboardSummary);
    bindRetry('sf-fin-perf-retry', loadPropertyPerformance);
    bindRetry('sf-fin-pay-retry', loadRecentTransactions);
  }

  function getDateRange() {
    var preset = datePreset ? datePreset.value : 'last30';
    var today = new Date();
    var start, end;
    var startStr = null;
    var endStr = null;

    switch (datePreset.value) {
    switch (preset) {
      case 'thisMonth':
        start = new Date(today.getFullYear(), today.getMonth(), 1);
        end = today;
        startStr = localDateString(new Date(today.getFullYear(), today.getMonth(), 1));
        endStr = localDateString(today);
        break;
      case 'last30':
        startStr = localDateString(addDaysLocal(today, -29));
        endStr = localDateString(today);
        break;
      case 'lastMonth':
        start = new Date(today.getFullYear(), today.getMonth() - 1, 1);
        end = new Date(today.getFullYear(), today.getMonth(), 0);
        startStr = localDateString(new Date(today.getFullYear(), today.getMonth() - 1, 1));
        endStr = localDateString(new Date(today.getFullYear(), today.getMonth(), 0));
        break;
      case 'thisYear':
        start = new Date(today.getFullYear(), 0, 1);
        end = today;
        startStr = localDateString(new Date(today.getFullYear(), 0, 1));
        endStr = localDateString(today);
        break;
      case 'allTime':
        startStr = null;
        endStr = null;
        break;
      case 'custom':
        start = dateFromInput.value ? new Date(dateFromInput.value) : null;
        end = dateToInput.value ? new Date(dateToInput.value) : null;
        if (start && end && start > end) {
          showNotice('Start date cannot be after end date.', 'error');
          return null;
      case 'custom': {
        var rawFrom = dateFromInput ? dateFromInput.value.trim() : '';
        var rawTo = dateToInput ? dateToInput.value.trim() : '';

        if (rawFrom && !isValidIsoDate(rawFrom)) {
          return { error: 'Invalid start date format. Use YYYY-MM-DD.' };
        }
        if (rawTo && !isValidIsoDate(rawTo)) {
          return { error: 'Invalid end date format. Use YYYY-MM-DD.' };
        }
        if (rawFrom && rawTo && rawFrom > rawTo) {
          return { error: 'Start date cannot be after end date.' };
        }

        startStr = rawFrom || null;
        endStr = rawTo || null;
        break;
      }
      default:
        start = addDays(today, -30);
        end = today;
        startStr = localDateString(addDaysLocal(today, -29));
        endStr = localDateString(today);
    }

    return {
      start: start ? localDateString(start) : null,
      end: end ? localDateString(end) : null
    };
    return { start: startStr, end: endStr, preset: preset };
  }

  function formatRangeBadge(range) {
    if (!range) return 'Selected Period';
    if (!range.start && !range.end) return 'Selected Period: All Time';
    if (range.start && range.end) return 'Selected Period: ' + range.start + ' to ' + range.end;
    if (range.start) return 'Selected Period: From ' + range.start;
    return 'Selected Period: Up to ' + range.end;
  }

  // =========================================
  // DATA LOADING (RPC-BACKED)
  // INDEPENDENT SECTION LOADERS (RPC-BACKED)
  // =========================================

  async function loadAllData() {
    if (!companyId) return;
    if (refreshBtn) refreshBtn.disabled = true;

    try {
      var results = await Promise.all([
        // Properties list (for the filter dropdown)
        db.from('properties')
          .select('id, property_name, status')
          .eq('company_id', companyId)
          .order('property_name')
          .limit(1000),

        // RPC 1: dashboard summary
        db.rpc('sf_fin_dashboard_summary', { p_company_id: companyId }),

        // RPC 2: property performance
        db.rpc('sf_fin_property_performance', { p_company_id: companyId }),

        // RPC 3: recent transactions
        db.rpc('sf_fin_recent_transactions', { p_company_id: companyId, p_limit: 20 })
      await Promise.all([
        loadProperties(),
        loadReservationSummary(),
        loadDashboardSummary(),
        loadPropertyPerformance(),
        loadRecentTransactions()
      ]);
    } finally {
      if (refreshBtn) refreshBtn.disabled = false;
    }
  }

      results.forEach(function(r) { if (r.error) throw r.error; });
  async function loadProperties() {
    var seq = ++reqSeq.properties;
    try {
      var res = await db
        .from('properties')
        .select('id, property_name, status')
        .eq('company_id', companyId)
        .order('property_name')
        .limit(1000);

      properties = results[0].data || [];
      dashboardRows = results[1].data || [];
      performanceRows = results[2].data || [];
      recentTransactions = results[3].data || [];
      if (seq !== reqSeq.properties) return;
      if (res.error) throw res.error;

      properties = res.data || [];
      populatePropertyFilter();
      updateDashboard();
      renderRecentPayments();
      renderPropertyPerformance();

    } catch (error) {
      console.error('Data Load Error:', error);
      showNotice('Error loading financial data: ' + (error.message || 'unknown error'), 'error');
    } finally {
      if (refreshBtn) refreshBtn.disabled = false;
      if (seq !== reqSeq.properties) return;
      console.error('Properties Load Error:', error);
    }
  }

  function populatePropertyFilter() {
    if (!propertyFilter) return;
    var current = propertyFilter.value;
    var html = '<option value="all">All Properties (Company-Wide)</option>';
  async function loadReservationSummary() {
    if (!companyId) return;
    var range = getDateRange();

    properties.forEach(function(p) {
      html += '<option value="' + escapeHtml(p.id) + '">' + escapeHtml(p.property_name) + '</option>';
    });
    if (range.error) {
      reqSeq.resSummary++;
      setSectionState('resSummary', 'error', range.error);
      return;
    }

    propertyFilter.innerHTML = html;
    propertyFilter.value = current || 'all';
  }
    setText('sf-fin-res-period-badge', formatRangeBadge(range));
    var seq = ++reqSeq.resSummary;
    setSectionState('resSummary', 'loading');

  // =========================================
  // DASHBOARD LOGIC
  // =========================================
    try {
      var res = await db.rpc('sf_fin_reservation_totals', {
        p_company_id: companyId,
        p_from: range.start,
        p_to: range.end
      });

  function updateDashboard() {
    var propId = propertyFilter.value;
      if (seq !== reqSeq.resSummary) return;
      if (res.error) throw res.error;

    // When a single property is selected, use the per-property rows.
    // When "all", use the company-wide dashboard rows.
    var sourceRows = dashboardRows;
      reservationRows = res.data || [];
      renderReservationSummary();
      setSectionState('resSummary', 'ready');
    } catch (error) {
      if (seq !== reqSeq.resSummary) return;
      console.error('Reservation Summary RPC Error:', error);
      setSectionState('resSummary', 'error', error.message || 'Failed to load reservation summary.');
    }
  }

    if (propId !== 'all') {
      sourceRows = performanceRows.filter(function(row) {
        return String(row.property_id) === propId;
  async function loadDashboardSummary() {
    if (!companyId) return;
    var seq = ++reqSeq.dashboard;
    setSectionState('dashboard', 'loading');

    try {
      var res = await db.rpc('sf_fin_dashboard_summary', {
        p_company_id: companyId
      });
    }

    function metricRows(metric) {
      return sourceRows.filter(function(row) { return row.metric === metric; });
    }
      if (seq !== reqSeq.dashboard) return;
      if (res.error) throw res.error;

    setText('sf-fin-ops-res-paid',
      formatMoneyGroups(metricRows('reservations_paid'), function(r) { return r.total; }));
      dashboardRows = res.data || [];
      renderDashboardSummarySections();
      setSectionState('dashboard', 'ready');
    } catch (error) {
      if (seq !== reqSeq.dashboard) return;
      console.error('Dashboard Summary RPC Error:', error);
      setSectionState('dashboard', 'error', error.message || 'Failed to load summary data.');
    }
  }

    setText('sf-fin-ops-res-balance',
      formatMoneyGroups(metricRows('reservations_unpaid'), function(r) { return r.total; }));
  async function loadPropertyPerformance() {
    if (!companyId) return;
    var seq = ++reqSeq.performance;
    setSectionState('performance', 'loading');

    setText('sf-fin-ops-ltr-paid',
      formatMoneyGroups(metricRows('ltr_collected'), function(r) { return r.total; }));
    try {
      var res = await db.rpc('sf_fin_property_performance', {
        p_company_id: companyId
      });

    setText('sf-fin-ops-ltr-balance',
      formatMoneyGroups(metricRows('ltr_open'), function(r) { return r.total; }));
      if (seq !== reqSeq.performance) return;
      if (res.error) throw res.error;

    // Deposits are company-wide only (no per-property breakdown in RPC)
    if (propId === 'all') {
      setText('sf-fin-ops-deposits',
        formatMoneyGroups(metricRows('deposits_held'), function(r) { return r.total; }));
    } else {
      setText('sf-fin-ops-deposits', '—');
      performanceRows = res.data || [];
      populatePropertyFilter();
      renderPropertyPerformance();
      setSectionState('performance', 'ready');
    } catch (error) {
      if (seq !== reqSeq.performance) return;
      console.error('Property Performance RPC Error:', error);
      setSectionState('performance', 'error', error.message || 'Failed to load property performance.');
    }
  }

  function setText(id, val) {
    var el = document.getElementById(id);
    if (el) el.textContent = val;
  async function loadRecentTransactions() {
    if (!companyId) return;
    var seq = ++reqSeq.payments;
    setSectionState('payments', 'loading');

    try {
      var res = await db.rpc('sf_fin_recent_transactions', {
        p_company_id: companyId,
        p_limit: 20
      });

      if (seq !== reqSeq.payments) return;
      if (res.error) throw res.error;

      recentTransactions = res.data || [];
      renderRecentPayments();
      setSectionState('payments', 'ready');
    } catch (error) {
      if (seq !== reqSeq.payments) return;
      console.error('Recent Transactions RPC Error:', error);
      setSectionState('payments', 'error', error.message || 'Failed to load long-term rental payments.');
    }
  }

  // =========================================
  // PAYMENTS TAB
  // RENDERERS
  // =========================================

  function renderRecentPayments() {
    var tbody = document.getElementById('sf-fin-payments-tbody');
    if (!tbody) return;
  function populatePropertyFilter() {
    if (!propertyFilter) return;
    var current = propertyFilter.value || 'all';
    var options = [{ id: 'all', name: 'All Properties (Property Performance)' }];
    var seen = { all: true };

    properties.forEach(function (p) {
      var id = String(p.id);
      if (!seen[id]) {
        seen[id] = true;
        options.push({ id: id, name: p.property_name || id });
      }
    });

    if (!recentTransactions.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="sf-fin-empty">No rent transactions found.</td></tr>';
      return;
    }
    performanceRows.forEach(function (row) {
      var id = String(row.property_id);
      if (!seen[id]) {
        seen[id] = true;
        options.push({ id: id, name: row.property_name || id });
      }
    });

    tbody.innerHTML = recentTransactions.map(function(tx) {
      return '<tr>' +
        '<td>' + escapeHtml(tx.payment_date) + '</td>' +
        '<td>' + escapeHtml(tx.payment_method || '—') + '</td>' +
        '<td>' + escapeHtml(tx.receipt_number || '—') + '</td>' +
        '<td>' + escapeHtml(formatMoney(tx.amount, tx.currency)) + '</td>' +
        '<td>' + escapeHtml(tx.notes || '—') + '</td>' +
      '</tr>';
    propertyFilter.innerHTML = options.map(function (opt) {
      return '<option value="' + escapeHtml(opt.id) + '">' + escapeHtml(opt.name) + '</option>';
    }).join('');

    propertyFilter.value = seen[current] ? current : 'all';
  }

  // =========================================
  // REPORTS TAB
  // =========================================
  function applyMetricDisplay(valueId, emptyNoteId, rows) {
    var formatted = formatCurrencyMetric(rows);
    setText(valueId, formatted.text);
    setHidden(emptyNoteId, formatted.hasData);
  }

  function renderReservationSummary() {
    var paidRows = reservationRows.filter(function (r) { return r.metric === 'reservations_paid'; });
    var unpaidRows = reservationRows.filter(function (r) { return r.metric === 'reservations_unpaid'; });

    applyMetricDisplay('sf-fin-ops-res-paid', 'sf-fin-ops-res-paid-empty', paidRows);
    applyMetricDisplay('sf-fin-ops-res-balance', 'sf-fin-ops-res-balance-empty', unpaidRows);
  }

  function renderDashboardSummarySections() {
    var ltrPaidRows = dashboardRows.filter(function (r) { return r.metric === 'ltr_collected'; });
    var ltrOpenRows = dashboardRows.filter(function (r) { return r.metric === 'ltr_open'; });
    var depositsRows = dashboardRows.filter(function (r) { return r.metric === 'deposits_held'; });

    applyMetricDisplay('sf-fin-ops-ltr-paid', 'sf-fin-ops-ltr-paid-empty', ltrPaidRows);
    applyMetricDisplay('sf-fin-ops-ltr-balance', 'sf-fin-ops-ltr-balance-empty', ltrOpenRows);
    applyMetricDisplay('sf-fin-ops-deposits', 'sf-fin-ops-deposits-empty', depositsRows);
  }

  function renderPropertyPerformance() {
    var tbody = document.getElementById('sf-fin-property-perf-tbody');
    if (!tbody) return;

    if (!properties.length) {
      tbody.innerHTML = '<tr><td colspan="6" class="sf-fin-empty">No properties found.</td></tr>';
    var propId = propertyFilter ? propertyFilter.value : 'all';
    var filtered = propId === 'all'
      ? performanceRows.slice()
      : performanceRows.filter(function (row) { return String(row.property_id) === propId; });

    if (!filtered.length) {
      var emptyMsg = propId === 'all'
        ? 'No recorded financial activity returned for properties.'
        : 'No recorded financial activity returned for the selected property.';
      tbody.innerHTML = '<tr><td colspan="5" class="sf-fin-empty">' + escapeHtml(emptyMsg) + '</td></tr>';
      return;
    }

    // Group performance rows by property_id
    var byProperty = {};
    performanceRows.forEach(function(row) {
      var key = String(row.property_id);
      if (!byProperty[key]) {
        byProperty[key] = {
          property_name: row.property_name,
          property_status: row.property_status,
          rows: []
        };
      }
      byProperty[key].rows.push(row);
    filtered.sort(function (a, b) {
      var nameCmp = String(a.property_name || '').localeCompare(String(b.property_name || ''));
      if (nameCmp !== 0) return nameCmp;

      var mA = METRIC_ORDER[a.metric] || 99;
      var mB = METRIC_ORDER[b.metric] || 99;
      if (mA !== mB) return mA - mB;

      return String(a.currency || '').localeCompare(String(b.currency || ''));
    });

    tbody.innerHTML = properties.map(function(p) {
      var entry = byProperty[String(p.id)];
      var rows = entry ? entry.rows : [];
    tbody.innerHTML = filtered.map(function (row) {
      var metricLabel = METRIC_LABELS[row.metric] || row.metric || '—';
      var currencyCode = row.currency ? String(row.currency).toUpperCase() : '—';
      return '<tr>' +
        '<td><strong>' + escapeHtml(row.property_name || '—') + '</strong></td>' +
        '<td>' + escapeHtml(row.property_status || '—') + '</td>' +
        '<td>' + escapeHtml(metricLabel) + '</td>' +
        '<td>' + escapeHtml(currencyCode) + '</td>' +
        '<td>' + escapeHtml(formatNumber(row.total)) + '</td>' +
      '</tr>';
    }).join('');
  }

      function metricRows(metric) {
        return rows.filter(function(r) { return r.metric === metric; });
      }
  function renderRecentPayments() {
    var tbody = document.getElementById('sf-fin-payments-tbody');
    if (!tbody) return;

    if (!recentTransactions.length) {
      tbody.innerHTML = '<tr><td colspan="6" class="sf-fin-empty">No long-term rental payments found.</td></tr>';
      return;
    }

    tbody.innerHTML = recentTransactions.map(function (tx) {
      return '<tr>' +
        '<td><strong>' + escapeHtml(p.property_name) + '</strong></td>' +
        '<td>' + escapeHtml(p.status) + '</td>' +
        '<td>' + formatMoneyGroups(metricRows('reservations_paid'), function(r) { return r.total; }) + '</td>' +
        '<td>' + formatMoneyGroups(metricRows('reservations_unpaid'), function(r) { return r.total; }) + '</td>' +
        '<td>' + formatMoneyGroups(metricRows('ltr_collected'), function(r) { return r.total; }) + '</td>' +
        '<td>' + formatMoneyGroups(metricRows('ltr_open'), function(r) { return r.total; }) + '</td>' +
        '<td>' + escapeHtml(tx.payment_date || '—') + '</td>' +
        '<td>' + escapeHtml(tx.property_name || '—') + '</td>' +
        '<td>' + escapeHtml(tx.payment_method || '—') + '</td>' +
        '<td>' + escapeHtml(tx.receipt_number || '—') + '</td>' +
        '<td>' + escapeHtml(formatMoney(tx.amount, tx.currency)) + '</td>' +
        '<td>' + escapeHtml(tx.notes || '—') + '</td>' +
      '</tr>';
    }).join('');
  }
