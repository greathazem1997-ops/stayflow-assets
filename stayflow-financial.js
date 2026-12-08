/* =====================================================
   STAYFLOW - FINANCIAL MANAGEMENT
   Revision 2: Final Logic & Integration
   ===================================================== */

(function () {
  'use strict';

  var root = document.getElementById('sf-financial');
  if (!root || root.dataset.initialized === '1') return;
  root.dataset.initialized = '1';

  // State
  var db = null;
  var companyId = null;
  var userRole = null;

  var properties = [];
  var reservations = [];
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

  function formatNumber(v) { return Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function formatMoney(a, c) { return (c || 'EGP') + ' ' + formatNumber(a); }

  function formatMoneyGroups(items, amountGetter) {
    var totals = {};
    (items || []).forEach(function (item) {
      var c = String(item.currency || 'EGP').toUpperCase();
      var a = Number(amountGetter(item) || 0);
      totals[c] = (totals[c] || 0) + a;
    });
    var keys = Object.keys(totals).sort();
    if (!keys.length) return '0.00';
    return keys.map(function (k) { return k + ' ' + formatNumber(totals[k]); }).join(' | ');
  }

  function showNotice(msg, type) {
    if (!noticeBox) return;
    noticeBox.textContent = msg;
    noticeBox.className = 'sf-fin-notice ' + (type || 'info');
    noticeBox.hidden = false;
    if (type !== 'error') setTimeout(function() { noticeBox.hidden = true; }, 8000);
  }

  function localDateString(d) {
    var y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  // =========================================
  // AUTH & INITIALIZATION
  // =========================================

  async function init() {
    try {
      if (!window.StayFlowReady) throw new Error('StayFlow Auth not found.');
      db = await window.StayFlowReady;

      var { data: { user } } = await db.auth.getUser();
      if (!user) throw new Error('Not authenticated.');

      var { data: profile, error: pErr } = await db.from('profiles').select('company_id, role, is_active, is_super_admin').eq('id', user.id).maybeSingle();
      if (pErr || !profile || !profile.is_active) throw new Error('Unauthorized or inactive profile.');

      companyId = profile.company_id;
      userRole = profile.role;

      // Strict Role Check
      if (profile.role !== 'owner' && profile.role !== 'admin' && !profile.is_super_admin) {
        throw new Error('Insufficient permissions to access Financial Management.');
      }

      initTabs();
      initFilters();
      await loadAllData();

    } catch (e) {
      console.error('Fin Init Error:', e);
      showNotice(e.message, 'error');
    }
  }

  // =========================================
  // DATA LOADING (PAGINATED & SAFE)
  // =========================================

  async function loadAllData() {
    if (refreshBtn) refreshBtn.disabled = true;
    showNotice('Refreshing financial data...', 'info');

    try {
      // 1. Properties (Paginated for up to 1000)
      var { data: pData, error: pErr } = await db.from('properties').select('id, property_name, status').eq('company_id', companyId).limit(1000);
      if (pErr) throw pErr;
      properties = pData || [];

      // 2. Reservations (Snapshot Data)
      var { data: rData, error: rErr } = await db.from('reservations').select('id, property_id, total_amount, paid_amount, currency, check_in, reservation_status').eq('company_id', companyId).neq('reservation_status', 'Cancelled').neq('reservation_status', 'No Show');
      if (rErr) throw rErr;
      reservations = rData || [];

      // 3. LTR Payments & Transactions (Period-Based)
      var { data: ltrP, error: ltrPErr } = await db.from('rent_payments').select('id, property_id, amount_due, amount_paid, currency, payment_status').eq('company_id', companyId);
      var { data: ltrT, error: ltrTErr } = await db.from('rent_payment_transactions').select('id, rent_payment_id, amount, payment_date, payment_method, receipt_number').eq('company_id', companyId);
      if (ltrPErr || ltrTErr) throw (ltrPErr || ltrTErr);
      ltrPayments = ltrP || [];
      ltrTransactions = ltrT || [];

      // 4. Security Deposits (Snapshot)
      var { data: dData, error: dErr } = await db.from('reservation_security_deposits').select('id, currency, deposit_amount, status').eq('company_id', companyId);
      if (dErr) throw dErr;
      securityDeposits = dData || [];

      populatePropertyFilter();
      updateDashboard();
      renderRecentPayments();
      renderPropertyPerformance();

    } catch (e) {
      console.error('Data Load Error:', e);
      showNotice('Failed to load some data sources. Check console.', 'error');
    } finally {
      if (refreshBtn) refreshBtn.disabled = false;
    }
  }

  // =========================================
  // LOGIC & FILTERS
  // =========================================

  function getDateRange() {
    var today = new Date(), start, end;
    switch (datePreset.value) {
      case 'thisMonth': start = new Date(today.getFullYear(), today.getMonth(), 1); end = today; break;
      case 'lastMonth': start = new Date(today.getFullYear(), today.getMonth() - 1, 1); end = new Date(today.getFullYear(), today.getMonth(), 0); break;
      case 'thisYear': start = new Date(today.getFullYear(), 0, 1); end = today; break;
      case 'custom': 
        start = dateFromInput.value ? new Date(dateFromInput.value) : null;
        end = dateToInput.value ? new Date(dateToInput.value) : null;
        if (start && end && start > end) { showNotice('Start date cannot be after end date.', 'error'); return null; }
        break;
      default: start = new Date(today.setDate(today.getDate() - 30)); end = new Date();
    }
    return { start: start ? localDateString(start) : null, end: end ? localDateString(end) : null };
  }

  function updateDashboard() {
    var range = getDateRange();
    if (!range && datePreset.value === 'custom') return;
    var propId = propertyFilter.value;

    // 1. Reservations (Snapshot - Filters apply to check_in for visibility but totals are snapshots)
    var fRes = reservations.filter(function(r) {
      return (propId === 'all' || String(r.property_id) === propId);
    });

    // 2. LTR Transactions (Period-Based)
    var fLtrTx = ltrTransactions.filter(function(tx) {
      var p = ltrPayments.find(function(pay) { return pay.id === tx.rent_payment_id; });
      if (!p) return false;
      var inProp = propId === 'all' || String(p.property_id) === propId;
      var inDate = (!range.start || tx.payment_date >= range.start) && (!range.end || tx.payment_date <= range.end);
      return inProp && inDate;
    });

    // 3. LTR Open Balance (Snapshot)
    var fLtrOpen = ltrPayments.filter(function(p) {
      return (propId === 'all' || String(p.property_id) === propId) && p.payment_status !== 'Paid' && p.payment_status !== 'Cancelled';
    });

    // 4. Deposits (Snapshot)
    var fDep = securityDeposits.filter(function(d) { return d.status === 'Collected' || d.status === 'Held'; });

    // Update UI
    document.getElementById('sf-fin-ops-res-paid').textContent = formatMoneyGroups(fRes, function(r) { return r.paid_amount; });
    document.getElementById('sf-fin-ops-res-balance').textContent = formatMoneyGroups(fRes, function(r) { return Math.max(0, r.total_amount - r.paid_amount); });
    document.getElementById('sf-fin-ops-ltr-paid').textContent = formatMoneyGroups(fLtrTx, function(tx) { 
      var p = ltrPayments.find(function(pay) { return pay.id === tx.rent_payment_id; });
      tx.currency = p ? p.currency : 'EGP';
      return tx.amount; 
    });
    document.getElementById('sf-fin-ops-ltr-balance').textContent = formatMoneyGroups(fLtrOpen, function(p) { return Math.max(0, p.amount_due - p.amount_paid); });
    document.getElementById('sf-fin-ops-deposits').textContent = formatMoneyGroups(fDep, function(d) { return d.deposit_amount; });
  }

  function renderPropertyPerformance() {
    var tbody = document.getElementById('sf-fin-property-perf-tbody');
    if (!tbody) return;
    var range = getDateRange();
    var propId = propertyFilter.value;

    var filteredProps = properties.filter(function(p) { return propId === 'all' || String(p.id) === propId; });

    tbody.innerHTML = filteredProps.map(function(p) {
      var res = reservations.filter(function(r) { return String(r.property_id) === String(p.id); });
      var ltrP = ltrPayments.filter(function(lp) { return String(lp.property_id) === String(p.id); });
      var ltrT = ltrTransactions.filter(function(tx) {
        var isMyPay = ltrP.some(function(lp) { return lp.id === tx.rent_payment_id; });
        var inDate = (!range || !range.start || tx.payment_date >= range.start) && (!range || !range.end || tx.payment_date <= range.end);
        return isMyPay && inDate;
      });

      return '<tr>' +
        '<td><strong>' + p.property_name + '</strong></td>' +
        '<td>' + p.status + '</td>' +
        '<td>' + formatMoneyGroups(res, function(r) { return r.paid_amount; }) + '</td>' +
        '<td>' + formatMoneyGroups(res, function(r) { return Math.max(0, r.total_amount - r.paid_amount); }) + '</td>' +
        '<td>' + formatMoneyGroups(ltrT, function(tx) { 
          var pay = ltrP.find(function(lp) { return lp.id === tx.rent_payment_id; });
          tx.currency = pay ? pay.currency : 'EGP';
          return tx.amount; 
        }) + '</td>' +
        '<td>' + formatMoneyGroups(ltrP.filter(function(lp) { return lp.payment_status !== 'Paid'; }), function(lp) { return Math.max(0, lp.amount_due - lp.amount_paid); }) + '</td>' +
      '</tr>';
    }).join('');
  }

  function renderRecentPayments() {
    var tbody = document.getElementById('sf-fin-payments-tbody');
    if (!tbody) return;
    var sorted = ltrTransactions.slice().sort(function(a, b) { return b.payment_date.localeCompare(a.payment_date); }).slice(0, 20);
    if (!sorted.length) { tbody.innerHTML = '<tr><td colspan="5" class="sf-fin-empty">No transactions found.</td></tr>'; return; }
    tbody.innerHTML = sorted.map(function(tx) {
      var p = ltrPayments.find(function(pay) { return pay.id === tx.rent_payment_id; });
      return '<tr><td>' + tx.payment_date + '</td><td>' + (tx.payment_method || '—') + '</td><td>' + (tx.receipt_number || '—') + '</td><td>' + formatMoney(tx.amount, p ? p.currency : 'EGP') + '</td><td>' + (tx.notes || '—') + '</td></tr>';
    }).join('');
  }

  function populatePropertyFilter() {
    if (!propertyFilter) return;
    var html = '<option value="all">All Properties (Company-Wide)</option>';
    properties.forEach(function(p) { html += '<option value="' + p.id + '">' + p.property_name + '</option>'; });
    propertyFilter.innerHTML = html;
  }

  function initTabs() {
    root.querySelectorAll('.sf-fin-tab').forEach(function(tab) {
      tab.addEventListener('click', function() {
        var target = tab.getAttribute('data-tab');
        root.querySelectorAll('.sf-fin-tab').forEach(function(t) { t.classList.toggle('active', t === tab); });
        root.querySelectorAll('.sf-fin-panel').forEach(function(p) { p.classList.toggle('active', p.id === 'sf-fin-panel-' + target); p.hidden = p.id !== 'sf-fin-panel-' + target; });
      });
    });
  }

  function initFilters() {
    datePreset.addEventListener('change', function() {
      var isCustom = datePreset.value === 'custom';
      customDatesWrap.hidden = !isCustom; customDatesToWrap.hidden = !isCustom;
      updateDashboard(); renderPropertyPerformance();
    });
    [propertyFilter, dateFromInput, dateToInput].forEach(function(el) { el.addEventListener('change', function() { updateDashboard(); renderPropertyPerformance(); }); });
    refreshBtn.addEventListener('click', loadAllData);
  }

  init();
})();
