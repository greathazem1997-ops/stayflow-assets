/* =====================================================
   STAYFLOW - FINANCIAL MANAGEMENT
   Phase 1B: RPC-Backed Read-Only Integration
   All aggregation happens in the database (SECURITY DEFINER)
   ===================================================== */

(function () {
  'use strict';

  var root = document.getElementById('sf-financial');
  if (!root || root.dataset.initialized === '1') return;
  root.dataset.initialized = '1';

  // State
  var db = null;
  var profile = null;
  var companyId = null;

  var properties = [];          // id, property_name, status
  var dashboardRows = [];       // metric, currency, total
  var performanceRows = [];     // property_id, property_name, property_status, metric, currency, total
  var recentTransactions = [];  // transaction_id, payment_date, payment_method, receipt_number, amount, currency, property_name, notes

  // UI Elements
  var noticeBox = document.getElementById('sf-fin-notice');
  var propertyFilter = document.getElementById('sf-fin-property-filter');
  var datePreset = document.getElementById('sf-fin-date-preset');
  var customDatesWrap = document.getElementById('sf-fin-custom-dates');
  var customDatesToWrap = document.getElementById('sf-fin-custom-dates-to');
  var dateFromInput = document.getElementById('sf-fin-date-from');
  var dateToInput = document.getElementById('sf-fin-date-to');
  var refreshBtn = document.getElementById('sf-fin-refresh-btn');

  // =========================================
  // HELPERS
  // =========================================

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function formatNumber(value) {
    return Number(value || 0).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
  }

  function formatMoney(amount, currency) {
    return (currency || 'EGP') + ' ' + formatNumber(amount);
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

    return currencies.map(function (currency) {
      return currency + ' ' + formatNumber(totals[currency]);
    }).join(' | ');
  }

  function showNotice(message, type) {
    if (!noticeBox) return;
    noticeBox.textContent = message;
    noticeBox.className = 'sf-fin-notice ' + (type || 'info');
    noticeBox.hidden = false;

    if (type !== 'error') {
      setTimeout(function() { noticeBox.hidden = true; }, 8000);
    }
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
  }

  // =========================================
  // AUTH & INITIALIZATION
  // =========================================

  async function waitForStayFlowReady() {
    return new Promise(function (resolve, reject) {
      var started = Date.now();
      var timer = setInterval(function () {
        if (window.StayFlowSupabase && window.StayFlowReady) {
          clearInterval(timer);
          window.StayFlowReady.then(function() {
            resolve(window.StayFlowSupabase);
          }).catch(reject);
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
      if (!user) throw new Error('Not authenticated');

      var profileResult = await db
        .from('profiles')
        .select('company_id, role, is_active, is_super_admin')
        .eq('id', user.id)
        .maybeSingle();

      if (profileResult.error) throw profileResult.error;
      profile = profileResult.data;

      if (!profile || !profile.company_id || !profile.is_active) {
        throw new Error('Active company profile not found.');
      }

      // Strict role check: owner / admin / super admin only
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
      await loadAllData();

      console.log('StayFlow Financial (RPC mode) Initialized.');

    } catch (error) {
      console.error('Financial Init Error:', error);
      showNotice(error.message || 'Unable to initialize financial module.', 'error');
    }
  }

  // =========================================
  // TABS
  // =========================================

  function initTabs() {
    var tabs = root.querySelectorAll('.sf-fin-tab');
    tabs.forEach(function (tab) {
      tab.addEventListener('click', function () {
        var target = tab.getAttribute('data-tab');

        tabs.forEach(function (t) {
          t.classList.toggle('active', t === tab);
          t.setAttribute('aria-selected', t === tab ? 'true' : 'false');
        });

        root.querySelectorAll('.sf-fin-panel').forEach(function (panel) {
          var isTarget = panel.id === 'sf-fin-panel-' + target;
          panel.classList.toggle('active', isTarget);
          panel.hidden = !isTarget;
        });
      });
    });
  }

  // =========================================
  // FILTERS
  // =========================================

  function initFilters() {
    if (datePreset) {
      datePreset.addEventListener('change', function() {
        var isCustom = datePreset.value === 'custom';
        if (customDatesWrap) customDatesWrap.hidden = !isCustom;
        if (customDatesToWrap) customDatesToWrap.hidden = !isCustom;
        updateDashboard();
      });
    }

    [propertyFilter, dateFromInput, dateToInput].forEach(function(el) {
      if (el) el.addEventListener('change', updateDashboard);
    });

    if (refreshBtn) {
      refreshBtn.addEventListener('click', loadAllData);
    }
  }

  function getDateRange() {
    var today = new Date();
    var start, end;

    switch (datePreset.value) {
      case 'thisMonth':
        start = new Date(today.getFullYear(), today.getMonth(), 1);
        end = today;
        break;
      case 'lastMonth':
        start = new Date(today.getFullYear(), today.getMonth() - 1, 1);
        end = new Date(today.getFullYear(), today.getMonth(), 0);
        break;
      case 'thisYear':
        start = new Date(today.getFullYear(), 0, 1);
        end = today;
        break;
      case 'custom':
        start = dateFromInput.value ? new Date(dateFromInput.value) : null;
        end = dateToInput.value ? new Date(dateToInput.value) : null;
        if (start && end && start > end) {
          showNotice('Start date cannot be after end date.', 'error');
          return null;
        }
        break;
      default:
        start = addDays(today, -30);
        end = today;
    }

    return {
      start: start ? localDateString(start) : null,
      end: end ? localDateString(end) : null
    };
  }

  // =========================================
  // DATA LOADING (RPC-BACKED)
  // =========================================

  async function loadAllData() {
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
      ]);

      results.forEach(function(r) { if (r.error) throw r.error; });

      properties = results[0].data || [];
      dashboardRows = results[1].data || [];
      performanceRows = results[2].data || [];
      recentTransactions = results[3].data || [];

      populatePropertyFilter();
      updateDashboard();
      renderRecentPayments();
      renderPropertyPerformance();

    } catch (error) {
      console.error('Data Load Error:', error);
      showNotice('Error loading financial data: ' + (error.message || 'unknown error'), 'error');
    } finally {
      if (refreshBtn) refreshBtn.disabled = false;
    }
  }

  function populatePropertyFilter() {
    if (!propertyFilter) return;
    var current = propertyFilter.value;
    var html = '<option value="all">All Properties (Company-Wide)</option>';

    properties.forEach(function(p) {
      html += '<option value="' + escapeHtml(p.id) + '">' + escapeHtml(p.property_name) + '</option>';
    });

    propertyFilter.innerHTML = html;
    propertyFilter.value = current || 'all';
  }

  // =========================================
  // DASHBOARD LOGIC
  // =========================================

  function updateDashboard() {
    var propId = propertyFilter.value;

    // When a single property is selected, use the per-property rows.
    // When "all", use the company-wide dashboard rows.
    var sourceRows = dashboardRows;

    if (propId !== 'all') {
      sourceRows = performanceRows.filter(function(row) {
        return String(row.property_id) === propId;
      });
    }

    function metricRows(metric) {
      return sourceRows.filter(function(row) { return row.metric === metric; });
    }

    setText('sf-fin-ops-res-paid',
      formatMoneyGroups(metricRows('reservations_paid'), function(r) { return r.total; }));

    setText('sf-fin-ops-res-balance',
      formatMoneyGroups(metricRows('reservations_unpaid'), function(r) { return r.total; }));

    setText('sf-fin-ops-ltr-paid',
      formatMoneyGroups(metricRows('ltr_collected'), function(r) { return r.total; }));

    setText('sf-fin-ops-ltr-balance',
      formatMoneyGroups(metricRows('ltr_open'), function(r) { return r.total; }));

    // Deposits are company-wide only (no per-property breakdown in RPC)
    if (propId === 'all') {
      setText('sf-fin-ops-deposits',
        formatMoneyGroups(metricRows('deposits_held'), function(r) { return r.total; }));
    } else {
      setText('sf-fin-ops-deposits', '—');
    }
  }

  function setText(id, val) {
    var el = document.getElementById(id);
    if (el) el.textContent = val;
  }

  // =========================================
  // PAYMENTS TAB
  // =========================================

  function renderRecentPayments() {
    var tbody = document.getElementById('sf-fin-payments-tbody');
    if (!tbody) return;

    if (!recentTransactions.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="sf-fin-empty">No rent transactions found.</td></tr>';
      return;
    }

    tbody.innerHTML = recentTransactions.map(function(tx) {
      return '<tr>' +
        '<td>' + escapeHtml(tx.payment_date) + '</td>' +
        '<td>' + escapeHtml(tx.payment_method || '—') + '</td>' +
        '<td>' + escapeHtml(tx.receipt_number || '—') + '</td>' +
        '<td>' + escapeHtml(formatMoney(tx.amount, tx.currency)) + '</td>' +
        '<td>' + escapeHtml(tx.notes || '—') + '</td>' +
      '</tr>';
    }).join('');
  }

  // =========================================
  // REPORTS TAB
  // =========================================

  function renderPropertyPerformance() {
    var tbody = document.getElementById('sf-fin-property-perf-tbody');
    if (!tbody) return;

    if (!properties.length) {
      tbody.innerHTML = '<tr><td colspan="6" class="sf-fin-empty">No properties found.</td></tr>';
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
    });

    tbody.innerHTML = properties.map(function(p) {
      var entry = byProperty[String(p.id)];
      var rows = entry ? entry.rows : [];

      function metricRows(metric) {
        return rows.filter(function(r) { return r.metric === metric; });
      }

      return '<tr>' +
        '<td><strong>' + escapeHtml(p.property_name) + '</strong></td>' +
        '<td>' + escapeHtml(p.status) + '</td>' +
        '<td>' + formatMoneyGroups(metricRows('reservations_paid'), function(r) { return r.total; }) + '</td>' +
        '<td>' + formatMoneyGroups(metricRows('reservations_unpaid'), function(r) { return r.total; }) + '</td>' +
        '<td>' + formatMoneyGroups(metricRows('ltr_collected'), function(r) { return r.total; }) + '</td>' +
        '<td>' + formatMoneyGroups(metricRows('ltr_open'), function(r) { return r.total; }) + '</td>' +
      '</tr>';
    }).join('');
  }

  init();

})();
