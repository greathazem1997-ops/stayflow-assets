/* =====================================================
   STAYFLOW - FINANCIAL MANAGEMENT
   Read-only, RPC-backed. All aggregation happens in the
   database (SECURITY DEFINER); this file only renders.
   ===================================================== */

(function () {
  'use strict';

  var root = document.getElementById('sf-financial');
  if (!root || root.dataset.initialized === '1') return;
  root.dataset.initialized = '1';

  // ---------------------------------------------------------------
  // State
  // ---------------------------------------------------------------

  var db = null;
  var companyId = null;

  var properties = [];
  var reservationRows = [];
  var dashboardRows = [];
  var performanceRows = [];
  var recentTransactions = [];

  // Per-section request sequence guards: a stale response must never
  // overwrite the result of a newer request.
  var seq = {
    resSummary: 0,
    dashboard: 0,
    performance: 0,
    payments: 0,
    properties: 0
  };

  var METRIC_LABELS = {
    reservations_paid: 'Reservations Collected',
    reservations_unpaid: 'Reservations Outstanding',
    ltr_collected: 'LTR Collected',
    ltr_open: 'LTR Outstanding',
    deposits_held: 'Deposits Held'
  };

  var METRIC_NOTES = {
    reservations_paid: 'Sum of paid amounts on non-cancelled reservations.',
    reservations_unpaid: 'Remaining balance on non-cancelled reservations.',
    ltr_collected: 'Sum of recorded rent payment transactions.',
    ltr_open: 'Outstanding balance on unpaid rent schedules.',
    deposits_held: 'Net of deposit collections, refunds and deductions.'
  };

  var METRIC_ORDER = {
    reservations_paid: 1,
    reservations_unpaid: 2,
    ltr_collected: 3,
    ltr_open: 4
  };

  // ---------------------------------------------------------------
  // DOM references
  // ---------------------------------------------------------------

  var noticeBox = document.getElementById('sf-fin-notice');
  var propertyFilter = document.getElementById('sf-fin-property-filter');
  var datePreset = document.getElementById('sf-fin-date-preset');
  var customDatesWrap = document.getElementById('sf-fin-custom-dates');
  var customDatesToWrap = document.getElementById('sf-fin-custom-dates-to');
  var dateFromInput = document.getElementById('sf-fin-date-from');
  var dateToInput = document.getElementById('sf-fin-date-to');
  var refreshBtn = document.getElementById('sf-fin-refresh-btn');

  // ---------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function formatNumber(value) {
    var num = Number(value);
    if (!Number.isFinite(num)) num = 0;
    return num.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
  }

  function formatMoney(amount, currency) {
    var code = currency ? String(currency).toUpperCase() : '';
    return (code ? code + ' ' : '') + formatNumber(amount);
  }

  function setText(id, value) {
    var el = document.getElementById(id);
    if (el) el.textContent = value;
  }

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

  // Group {currency, total} rows by currency without ever merging
  // different currencies into one number.
  function formatCurrencyMetric(rows) {
    var valid = (rows || []).filter(function (row) {
      return row && row.currency && row.total !== null && row.total !== undefined;
    });

    if (!valid.length) return { hasData: false, text: '—' };

    var totals = {};
    valid.forEach(function (row) {
      var code = String(row.currency).toUpperCase();
      var amount = Number(row.total);
      if (!Number.isFinite(amount)) amount = 0;
      totals[code] = (totals[code] || 0) + amount;
    });

    var text = Object.keys(totals).sort().map(function (code) {
      return code + ' ' + formatNumber(totals[code]);
    }).join(' | ');

    return { hasData: true, text: text };
  }

  // Sum the given metrics per currency. Never merges currencies.
  function sumByCurrency(rows, metrics) {
    var wanted = {};
    metrics.forEach(function (m) { wanted[m] = true; });

    var totals = {};
    (rows || []).forEach(function (row) {
      if (!row || !wanted[row.metric]) return;
      var code = String(row.currency || '').toUpperCase();
      if (!code) return;
      var amount = Number(row.total);
      if (!Number.isFinite(amount)) amount = 0;
      totals[code] = (totals[code] || 0) + amount;
    });

    return totals;
  }

  // Render one KPI card: primary currency as the value, any other
  // currencies appended to the sub line so nothing is silently dropped.
  function renderKpi(valueId, subId, totals, subText) {
    var valueEl = document.getElementById(valueId);
    var subEl = document.getElementById(subId);
    if (!valueEl) return;

    var codes = Object.keys(totals).sort(function (a, b) {
      if (a === 'EGP') return -1;
      if (b === 'EGP') return 1;
      return a.localeCompare(b);
    });

    if (!codes.length) {
      valueEl.textContent = '—';
      if (subEl) subEl.textContent = subText;
      return;
    }

    valueEl.textContent = codes[0] + ' ' + formatNumber(totals[codes[0]]);

    if (subEl) {
      var extra = codes.slice(1).map(function (code) {
        return code + ' ' + formatNumber(totals[code]);
      });
      subEl.textContent = extra.length
        ? extra.join(' · ') + ' · ' + subText
        : subText;
    }
  }

  function renderPortfolioKpis() {
    // Reservation metrics come only from the period-filtered RPC;
    // dashboardRows also carries all-time reservation totals, so
    // concatenating the two would double-count them.
    var collected = sumByCurrency(reservationRows, ['reservations_paid']);
    var ltrCollected = sumByCurrency(dashboardRows, ['ltr_collected']);
    Object.keys(ltrCollected).forEach(function (code) {
      collected[code] = (collected[code] || 0) + ltrCollected[code];
    });

    var outstanding = sumByCurrency(reservationRows, ['reservations_unpaid']);
    var ltrOpen = sumByCurrency(dashboardRows, ['ltr_open']);
    Object.keys(ltrOpen).forEach(function (code) {
      outstanding[code] = (outstanding[code] || 0) + ltrOpen[code];
    });

    renderKpi(
      'sf-fin-kpi-collected',
      'sf-fin-kpi-collected-sub',
      collected,
      'Reservations (selected period) + LTR (all time)'
    );

    renderKpi(
      'sf-fin-kpi-outstanding',
      'sf-fin-kpi-outstanding-sub',
      outstanding,
      'Unpaid reservation and rent balances'
    );

    renderKpi(
      'sf-fin-kpi-deposits',
      'sf-fin-kpi-deposits-sub',
      sumByCurrency(dashboardRows, ['deposits_held']),
      'Net of refunds and deductions'
    );

    var propertiesEl = document.getElementById('sf-fin-kpi-properties');
    if (propertiesEl) {
      var seen = {};
      var count = 0;
      performanceRows.forEach(function (row) {
        var id = String(row.property_id || '');
        if (!id || seen[id]) return;
        seen[id] = true;
        count += 1;
      });
      propertiesEl.textContent = count ? String(count) : '—';
    }
  }

  // Toggle loading / error / content for one section.
  function setSectionState(prefix, state, errorMessage) {
    setHidden(prefix + '-loading', state !== 'loading');
    setHidden(prefix + '-error', state !== 'error');
    setHidden(prefix + '-content', state === 'loading' || state === 'error');

    if (state === 'error') {
      setText(prefix + '-error-msg', errorMessage || 'Unable to load this section.');
    }
  }

  // ---------------------------------------------------------------
  // Auth & initialization
  // ---------------------------------------------------------------

  function waitForStayFlowReady() {
    return new Promise(function (resolve, reject) {
      var started = Date.now();
      var timer = setInterval(function () {
        if (window.StayFlowSupabase && window.StayFlowReady) {
          clearInterval(timer);
          Promise.resolve(window.StayFlowReady)
            .then(function (client) { resolve(client || window.StayFlowSupabase); })
            .catch(reject);
          return;
        }
        if (Date.now() - started >= 15000) {
          clearInterval(timer);
          reject(new Error('StayFlow initialization timed out.'));
        }
      }, 100);
    });
  }

  async function init() {
    try {
      db = await waitForStayFlowReady();

      var userResult = await db.auth.getUser();
      if (userResult.error) throw userResult.error;

      var user = userResult.data && userResult.data.user;
      if (!user) throw new Error('Not authenticated.');

      var profileResult = await db
        .from('profiles')
        .select('company_id, role, is_active, is_super_admin, is_platform_admin')
        .eq('id', user.id)
        .maybeSingle();

      if (profileResult.error) throw profileResult.error;

      var profile = profileResult.data;

      if (!profile || !profile.company_id || profile.is_active !== true) {
        throw new Error('Active company profile not found.');
      }

      if (profile.is_platform_admin === true) {
        throw new Error('Insufficient permissions to access Financial Management.');
      }

      if (
        profile.role !== 'owner' &&
        profile.role !== 'admin' &&
        profile.is_super_admin !== true
      ) {
        throw new Error('Insufficient permissions to access Financial Management.');
      }

      companyId = profile.company_id;

      initTabs();
      initFilters();
      initRetryButtons();
      await loadAllData();
    } catch (error) {
      console.error('Financial Init Error:', error);
      showNotice(error.message || 'Unable to initialize financial module.', 'error');
    }
  }

  // ---------------------------------------------------------------
  // Tabs
  // ---------------------------------------------------------------

  function initTabs() {
    var tabs = root.querySelectorAll('.sf-fin-tab');

    tabs.forEach(function (tab) {
      tab.addEventListener('click', function () {
        var target = tab.getAttribute('data-tab');

        tabs.forEach(function (t) {
          var selected = t === tab;
          t.classList.toggle('active', selected);
          t.setAttribute('aria-selected', selected ? 'true' : 'false');
        });

        root.querySelectorAll('.sf-fin-panel').forEach(function (panel) {
          var isTarget = panel.id === 'sf-fin-panel-' + target;
          panel.classList.toggle('active', isTarget);
          panel.hidden = !isTarget;
        });
      });
    });
  }

  // ---------------------------------------------------------------
  // Filters
  // ---------------------------------------------------------------

  function syncCustomDateVisibility() {
    var isCustom = !!datePreset && datePreset.value === 'custom';
    if (customDatesWrap) customDatesWrap.hidden = !isCustom;
    if (customDatesToWrap) customDatesToWrap.hidden = !isCustom;
  }

  function initFilters() {
    if (datePreset) {
      if (!datePreset.value) datePreset.value = 'last30';
      syncCustomDateVisibility();

      datePreset.addEventListener('change', function () {
        syncCustomDateVisibility();

        if (
          datePreset.value === 'custom' &&
          dateFromInput && dateToInput &&
          !dateFromInput.value && !dateToInput.value
        ) {
          var today = new Date();
          dateFromInput.value = localDateString(addDaysLocal(today, -29));
          dateToInput.value = localDateString(today);
        }

        clearNotice();
        loadReservationSummary();
      });
    }

    [dateFromInput, dateToInput].forEach(function (el) {
      if (!el) return;
      el.addEventListener('change', function () {
        clearNotice();
        loadReservationSummary();
      });
    });

    // The property filter only affects the Property Performance table:
    // sf_fin_reservation_totals takes no property parameter.
    if (propertyFilter) {
      propertyFilter.addEventListener('change', renderPropertyPerformance);
    }

    if (refreshBtn) {
      refreshBtn.addEventListener('click', function () {
        clearNotice();
        loadAllData();
      });
    }
  }

  function initRetryButtons() {
    var bind = function (containerId, handler) {
      var container = document.getElementById(containerId);
      if (!container) return;
      var btn = container.querySelector('button');
      if (btn) btn.addEventListener('click', handler);
    };

    bind('sf-fin-res-error', loadReservationSummary);
    bind('sf-fin-ltr-error', loadDashboardSummary);
    bind('sf-fin-dep-error', loadDashboardSummary);
    bind('sf-fin-perf-error', loadPropertyPerformance);
    bind('sf-fin-pay-error', loadRecentTransactions);
  }

  function getDateRange() {
    var preset = datePreset ? datePreset.value : 'last30';
    var today = new Date();
    var start = null;
    var end = null;

    switch (preset) {
      case 'thisMonth':
        start = localDateString(new Date(today.getFullYear(), today.getMonth(), 1));
        end = localDateString(today);
        break;

      case 'last30':
        start = localDateString(addDaysLocal(today, -29));
        end = localDateString(today);
        break;

      case 'lastMonth':
        start = localDateString(new Date(today.getFullYear(), today.getMonth() - 1, 1));
        end = localDateString(new Date(today.getFullYear(), today.getMonth(), 0));
        break;

      case 'thisYear':
        start = localDateString(new Date(today.getFullYear(), 0, 1));
        end = localDateString(today);
        break;

      case 'allTime':
        start = null;
        end = null;
        break;

      case 'custom': {
        var rawFrom = dateFromInput ? dateFromInput.value.trim() : '';
        var rawTo = dateToInput ? dateToInput.value.trim() : '';

        if (rawFrom && !isValidIsoDate(rawFrom)) {
          return { error: 'Invalid start date. Use YYYY-MM-DD.' };
        }
        if (rawTo && !isValidIsoDate(rawTo)) {
          return { error: 'Invalid end date. Use YYYY-MM-DD.' };
        }
        if (rawFrom && rawTo && rawFrom > rawTo) {
          return { error: 'Start date cannot be after end date.' };
        }

        start = rawFrom || null;
        end = rawTo || null;
        break;
      }

      default:
        start = localDateString(addDaysLocal(today, -29));
        end = localDateString(today);
    }

    return { start: start, end: end };
  }

  function formatRangeBadge(range) {
    if (!range.start && !range.end) return 'All Time';
    if (range.start && range.end) return range.start + ' → ' + range.end;
    if (range.start) return 'From ' + range.start;
    return 'Up to ' + range.end;
  }

  // ---------------------------------------------------------------
  // Loaders
  // ---------------------------------------------------------------

  async function loadAllData() {
    if (!companyId) return;
    if (refreshBtn) refreshBtn.disabled = true;

    try {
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

  async function loadProperties() {
    var mySeq = ++seq.properties;

    try {
      var res = await db
        .from('properties')
        .select('id, property_name, status')
        .eq('company_id', companyId)
        .order('property_name')
        .limit(1000);

      if (mySeq !== seq.properties) return;
      if (res.error) throw res.error;

      properties = res.data || [];
      populatePropertyFilter();
    } catch (error) {
      if (mySeq !== seq.properties) return;
      console.error('Properties Load Error:', error);
    }
  }

  async function loadReservationSummary() {
    if (!companyId) return;

    var range = getDateRange();

    if (range.error) {
      seq.resSummary++;
      setSectionState('sf-fin-res', 'error', range.error);
      return;
    }

    setText('sf-fin-res-period-badge', formatRangeBadge(range));

    var mySeq = ++seq.resSummary;
    setSectionState('sf-fin-res', 'loading');

    try {
      var res = await db.rpc('sf_fin_reservation_totals', {
        p_company_id: companyId,
        p_from: range.start,
        p_to: range.end
      });

      if (mySeq !== seq.resSummary) return;
      if (res.error) throw res.error;

      reservationRows = res.data || [];
      renderReservationSummary();
      renderPortfolioKpis();
      setSectionState('sf-fin-res', 'ready');
    } catch (error) {
      if (mySeq !== seq.resSummary) return;
      console.error('Reservation Summary RPC Error:', error);
      setSectionState('sf-fin-res', 'error', error.message || 'Failed to load reservation summary.');
    }
  }

  async function loadDashboardSummary() {
    if (!companyId) return;

    var mySeq = ++seq.dashboard;
    setSectionState('sf-fin-ltr', 'loading');
    setSectionState('sf-fin-dep', 'loading');

    try {
      var res = await db.rpc('sf_fin_dashboard_summary', {
        p_company_id: companyId
      });

      if (mySeq !== seq.dashboard) return;
      if (res.error) throw res.error;

      dashboardRows = res.data || [];
      renderDashboardSummarySections();
      renderPortfolioKpis();
      setSectionState('sf-fin-ltr', 'ready');
      setSectionState('sf-fin-dep', 'ready');
    } catch (error) {
      if (mySeq !== seq.dashboard) return;
      console.error('Dashboard Summary RPC Error:', error);
      var msg = error.message || 'Failed to load summary data.';
      setSectionState('sf-fin-ltr', 'error', msg);
      setSectionState('sf-fin-dep', 'error', msg);
    }
  }

  async function loadPropertyPerformance() {
    if (!companyId) return;

    var mySeq = ++seq.performance;
    setSectionState('sf-fin-perf', 'loading');

    try {
      var res = await db.rpc('sf_fin_property_performance', {
        p_company_id: companyId
      });

      if (mySeq !== seq.performance) return;
      if (res.error) throw res.error;

      performanceRows = res.data || [];
      populatePropertyFilter();
      renderPropertyPerformance();
      renderPortfolioKpis();
      setSectionState('sf-fin-perf', 'ready');
    } catch (error) {
      if (mySeq !== seq.performance) return;
      console.error('Property Performance RPC Error:', error);
      setSectionState('sf-fin-perf', 'error', error.message || 'Failed to load property performance.');
    }
  }

  async function loadRecentTransactions() {
    if (!companyId) return;

    var mySeq = ++seq.payments;
    setSectionState('sf-fin-pay', 'loading');

    try {
      var res = await db.rpc('sf_fin_recent_transactions', {
        p_company_id: companyId,
        p_limit: 20
      });

      if (mySeq !== seq.payments) return;
      if (res.error) throw res.error;

      recentTransactions = res.data || [];
      renderRecentPayments();
      setSectionState('sf-fin-pay', 'ready');
    } catch (error) {
      if (mySeq !== seq.payments) return;
      console.error('Recent Transactions RPC Error:', error);
      setSectionState('sf-fin-pay', 'error', error.message || 'Failed to load long-term rental payments.');
    }
  }

  // ---------------------------------------------------------------
  // Renderers
  // ---------------------------------------------------------------

  function populatePropertyFilter() {
    if (!propertyFilter) return;

    var current = propertyFilter.value || 'all';
    var options = [{ id: 'all', name: 'All Properties (Property Performance)' }];
    var seen = { all: true };

    properties.forEach(function (p) {
      var id = String(p.id);
      if (seen[id]) return;
      seen[id] = true;
      options.push({ id: id, name: p.property_name || id });
    });

    performanceRows.forEach(function (row) {
      var id = String(row.property_id);
      if (seen[id]) return;
      seen[id] = true;
      options.push({ id: id, name: row.property_name || id });
    });

    propertyFilter.innerHTML = options.map(function (opt) {
      return '<option value="' + escapeHtml(opt.id) + '">' + escapeHtml(opt.name) + '</option>';
    }).join('');

    propertyFilter.value = seen[current] ? current : 'all';
  }

  function metricItemHtml(metric, rows) {
    var formatted = formatCurrencyMetric(rows);
    var label = METRIC_LABELS[metric] || metric;
    var note = METRIC_NOTES[metric] || '';

    var valueHtml = formatted.hasData
      ? '<div class="sf-fin-kpi-value">' + escapeHtml(formatted.text) + '</div>'
      : '<div class="sf-fin-kpi-value">—</div>' +
        '<div class="sf-fin-kpi-empty-note">No recorded activity.</div>';

    return '<div class="sf-fin-metric-item">' +
      '<div class="sf-fin-metric-head">' +
        '<span class="sf-fin-kpi-label">' + escapeHtml(label) + '</span>' +
      '</div>' +
      valueHtml +
      (note ? '<div class="sf-fin-kpi-note">' + escapeHtml(note) + '</div>' : '') +
    '</div>';
  }

  function renderMetricStack(containerId, metrics, rows) {
    var container = document.getElementById(containerId);
    if (!container) return;

    container.innerHTML = metrics.map(function (metric) {
      var metricRows = rows.filter(function (r) { return r.metric === metric; });
      return metricItemHtml(metric, metricRows);
    }).join('');
  }

  function renderReservationSummary() {
    renderMetricStack(
      'sf-fin-res-content',
      ['reservations_paid', 'reservations_unpaid'],
      reservationRows
    );
  }

  function renderDashboardSummarySections() {
    renderMetricStack(
      'sf-fin-ltr-content',
      ['ltr_collected', 'ltr_open'],
      dashboardRows
    );

    renderMetricStack(
      'sf-fin-dep-content',
      ['deposits_held'],
      dashboardRows
    );
  }

  function renderPropertyPerformance() {
    var tbody = document.getElementById('sf-fin-property-perf-tbody');
    if (!tbody) return;

    var propId = propertyFilter ? propertyFilter.value : 'all';

    var filtered = propId === 'all'
      ? performanceRows.slice()
      : performanceRows.filter(function (row) {
          return String(row.property_id) === propId;
        });

    if (!filtered.length) {
      var emptyMsg = propId === 'all'
        ? 'No recorded financial activity for any property.'
        : 'No recorded financial activity for the selected property.';
      tbody.innerHTML = '<tr><td colspan="5" class="sf-fin-empty">' +
        escapeHtml(emptyMsg) + '</td></tr>';
      return;
    }

    filtered.sort(function (a, b) {
      var byName = String(a.property_name || '').localeCompare(String(b.property_name || ''));
      if (byName !== 0) return byName;

      var byMetric = (METRIC_ORDER[a.metric] || 99) - (METRIC_ORDER[b.metric] || 99);
      if (byMetric !== 0) return byMetric;

      return String(a.currency || '').localeCompare(String(b.currency || ''));
    });

    tbody.innerHTML = filtered.map(function (row) {
      return '<tr>' +
        '<td><strong>' + escapeHtml(row.property_name || '—') + '</strong></td>' +
        '<td>' + escapeHtml(row.property_status || '—') + '</td>' +
        '<td>' + escapeHtml(METRIC_LABELS[row.metric] || row.metric || '—') + '</td>' +
        '<td>' + escapeHtml(row.currency ? String(row.currency).toUpperCase() : '—') + '</td>' +
        '<td>' + escapeHtml(formatNumber(row.total)) + '</td>' +
      '</tr>';
    }).join('');
  }

  function renderRecentPayments() {
    var tbody = document.getElementById('sf-fin-payments-tbody');
    if (!tbody) return;

    if (!recentTransactions.length) {
      tbody.innerHTML = '<tr><td colspan="6" class="sf-fin-empty">' +
        'No long-term rental payments found.</td></tr>';
      return;
    }

    tbody.innerHTML = recentTransactions.map(function (tx) {
      return '<tr>' +
        '<td>' + escapeHtml(tx.payment_date || '—') + '</td>' +
        '<td>' + escapeHtml(tx.property_name || '—') + '</td>' +
        '<td>' + escapeHtml(tx.payment_method || '—') + '</td>' +
        '<td>' + escapeHtml(tx.receipt_number || '—') + '</td>' +
        '<td>' + escapeHtml(formatMoney(tx.amount, tx.currency)) + '</td>' +
        '<td>' + escapeHtml(tx.notes || '—') + '</td>' +
      '</tr>';
    }).join('');
  }

  init();

})();
