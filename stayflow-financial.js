/* =====================================================
   STAYFLOW - FINANCIAL MANAGEMENT
   Phase 1A: Foundation Logic
   Safe Read-Only Integration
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

  var properties = [];
  var reservations = [];
  var ltrContracts = [];
  var ltrPayments = [];
  var ltrTransactions = [];
  var securityDeposits = [];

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

  function formatMoneyGroups(items, amountGetter) {
    var totals = {};

    (items || []).forEach(function (item) {
      var currency = String(item.currency || 'EGP').toUpperCase();
      var amount = Number(amountGetter(item) || 0);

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

      console.log('StayFlow Financial Foundation Initialized.');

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
  // DATA LOADING (READ-ONLY)
  // =========================================

  async function loadAllData() {
    if (refreshBtn) refreshBtn.disabled = true;

    try {
      var results = await Promise.all([
        db.from('properties').select('id, property_name, status').eq('company_id', companyId).limit(1000),
        db.from('reservations').select('id, property_id, total_amount, paid_amount, currency, check_in, reservation_status').eq('company_id', companyId),
        db.from('long_term_contracts').select('id, property_id, currency, contract_status').eq('company_id', companyId),
        db.from('rent_payments').select('id, contract_id, amount_due, amount_paid, currency, payment_status').eq('company_id', companyId),
        db.from('rent_payment_transactions').select('id, rent_payment_id, amount, payment_date, payment_method, receipt_number, notes').eq('company_id', companyId),
        db.from('reservation_security_deposits').select('id, currency, deposit_amount, status').eq('company_id', companyId)
      ]);

      results.forEach(function(r) { if (r.error) throw r.error; });

      properties = results[0].data || [];
      reservations = results[1].data || [];
      ltrContracts = results[2].data || [];
      ltrPayments = results[3].data || [];
      ltrTransactions = results[4].data || [];
      securityDeposits = results[5].data || [];

      populatePropertyFilter();
      updateDashboard();
      renderRecentPayments();
      renderPropertyPerformance();

    } catch (error) {
      console.error('Data Load Error:', error);
      showNotice('Error loading operational data: ' + (error.message || 'unknown error'), 'error');
    } finally {
      if (refreshBtn) refreshBtn.disabled = false;
    }
  }

  function populatePropertyFilter() {
    if (!propertyFilter) return;
    var current = propertyFilter.value;
    var html = '<option value="all">All Properties (Company-Wide)</option>';

    properties.sort(function(a, b) { return a.property_name.localeCompare(b.property_name); });
    properties.forEach(function(p) {
      html += '<option value="' + escapeHtml(p.id) + '">' + escapeHtml(p.property_name) + '</option>';
    });

    propertyFilter.innerHTML = html;
    propertyFilter.value = current || 'all';
  }

  // =========================================
  // RELATIONSHIP HELPERS
  // =========================================

  // Map a rent_payment to its property_id via contract_id -> long_term_contracts.property_id
  function paymentPropertyId(payment) {
    if (!payment) return null;
    var contract = ltrContracts.find(function(c) { return c.id === payment.contract_id; });
    return contract ? contract.property_id : null;
  }

  // Currency of a rent_payment_transaction = currency of its rent_payment (which carries currency)
  function txCurrency(tx) {
    var payment = ltrPayments.find(function(p) { return p.id === tx.rent_payment_id; });
    return payment ? payment.currency : 'EGP';
  }

  // =========================================
  // DASHBOARD LOGIC
  // =========================================

  function updateDashboard() {
    var range = getDateRange();
    if (!range) return;
    var propId = propertyFilter.value;

    // Reservations: snapshot totals, filtered by property only
    var filteredRes = reservations.filter(function(r) {
      var inProp = propId === 'all' || String(r.property_id) === propId;
      var active = r.reservation_status !== 'Cancelled' && r.reservation_status !== 'No Show';
      return inProp && active;
    });

    // LTR Transactions: period-based, filtered by property via contract
    var filteredLtrTx = ltrTransactions.filter(function(tx) {
      var payment = ltrPayments.find(function(p) { return p.id === tx.rent_payment_id; });
      if (!payment) return false;
      var inProp = propId === 'all' || String(paymentPropertyId(payment)) === propId;
      var inDate = !range.start || !range.end || (tx.payment_date >= range.start && tx.payment_date <= range.end);
      return inProp && inDate;
    });

    // LTR Open Balances: snapshot, ignore date range
    var filteredLtrOpen = ltrPayments.filter(function(p) {
      var inProp = propId === 'all' || String(paymentPropertyId(p)) === propId;
      var open = p.payment_status !== 'Paid' && p.payment_status !== 'Cancelled';
      return inProp && open;
    });

    // Deposits: snapshot
    var filteredDeposits = securityDeposits.filter(function(d) {
      return d.status === 'collected' || d.status === 'held';
    });

    setText('sf-fin-ops-res-paid', formatMoneyGroups(filteredRes, function(r) { return r.paid_amount; }));
    setText('sf-fin-ops-res-balance', formatMoneyGroups(filteredRes, function(r) { return Math.max(0, r.total_amount - r.paid_amount); }));

    setText('sf-fin-ops-ltr-paid', formatMoneyGroups(filteredLtrTx, function(tx) {
      tx.currency = txCurrency(tx);
      return tx.amount;
    }));

    setText('sf-fin-ops-ltr-balance', formatMoneyGroups(filteredLtrOpen, function(p) { return Math.max(0, p.amount_due - p.amount_paid); }));
    setText('sf-fin-ops-deposits', formatMoneyGroups(filteredDeposits, function(d) { return d.deposit_amount; }));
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

    var sorted = ltrTransactions.slice().sort(function(a, b) {
      return b.payment_date.localeCompare(a.payment_date);
    }).slice(0, 20);

    if (!sorted.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="sf-fin-empty">No rent transactions found.</td></tr>';
      return;
    }

    tbody.innerHTML = sorted.map(function(tx) {
      return '<tr>' +
        '<td>' + escapeHtml(tx.payment_date) + '</td>' +
        '<td>' + escapeHtml(tx.payment_method || '—') + '</td>' +
        '<td>' + escapeHtml(tx.receipt_number || '—') + '</td>' +
        '<td>' + escapeHtml(formatMoney(tx.amount, txCurrency(tx))) + '</td>' +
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

    tbody.innerHTML = properties.map(function(p) {
      var res = reservations.filter(function(r) {
        return String(r.property_id) === String(p.id) && r.reservation_status !== 'Cancelled';
      });

      // Payments belonging to this property via contract
      var propPayments = ltrPayments.filter(function(pay) {
        return String(paymentPropertyId(pay)) === String(p.id);
      });

      var ltrTx = ltrTransactions.filter(function(tx) {
        return propPayments.some(function(lp) { return lp.id === tx.rent_payment_id; });
      });

      return '<tr>' +
        '<td><strong>' + escapeHtml(p.property_name) + '</strong></td>' +
        '<td>' + escapeHtml(p.status) + '</td>' +
        '<td>' + formatMoneyGroups(res, function(r) { return r.paid_amount; }) + '</td>' +
        '<td>' + formatMoneyGroups(res, function(r) { return Math.max(0, r.total_amount - r.paid_amount); }) + '</td>' +
        '<td>' + formatMoneyGroups(ltrTx, function(tx) {
          tx.currency = txCurrency(tx);
          return tx.amount;
        }) + '</td>' +
        '<td>' + formatMoneyGroups(propPayments.filter(function(lp) { return lp.payment_status !== 'Paid'; }), function(lp) { return Math.max(0, lp.amount_due - lp.amount_paid); }) + '</td>' +
      '</tr>';
    }).join('');
  }

  init();

})();
