(function () {
  'use strict';

  var root = document.getElementById('sf-host-dashboard');
  if (!root || root.dataset.payoutsInitialized === '1') return;
  root.dataset.payoutsInitialized = '1';

  var earningsCache = [];
  var payoutsCache = [];
  var payoutWorkflowReady = false;
  var loading = false;
  var lastLoadedAt = 0;

  function node(id) { return root.querySelector('#' + id); }
  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch];
    });
  }
  function showNotice(message) {
    var notice = node('sfh-notice');
    if (!notice) return;
    notice.textContent = message;
    notice.hidden = false;
  }
  function loadClient() {
    if (window.StayFlowClientPromise) return window.StayFlowClientPromise;
    if (window.StayFlowSupabase && window.StayFlowSupabase.auth) return Promise.resolve(window.StayFlowSupabase);
    if (window.StayFlowReady && typeof window.StayFlowReady.then === 'function') return window.StayFlowReady;
    return Promise.reject(new Error('Hostavation authentication service is not initialized.'));
  }
  function money(amount, currency) {
    var value = Number(amount || 0);
    try {
      return new Intl.NumberFormat(undefined, { style: 'currency', currency: currency || 'EGP', maximumFractionDigits: 2 }).format(value);
    } catch (_) {
      return (currency || 'EGP') + ' ' + value.toFixed(2);
    }
  }
  function date(value) {
    if (!value) return '—';
    var d = new Date(value);
    return isNaN(d.getTime()) ? '—' : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(d);
  }
  function sumByCurrency(rows, predicate, field) {
    var totals = {};
    rows.forEach(function (row) {
      if (!predicate(row)) return;
      var code = row.currency_code || 'EGP';
      totals[code] = (totals[code] || 0) + Number(row[field] || 0);
    });
    return Object.keys(totals).sort().map(function (code) { return money(totals[code], code); }).join(' · ') || '—';
  }
  function render() {
    var available = node('sfh-payout-available');
    var pending = node('sfh-payout-pending');
    var paid = node('sfh-payout-paid');
    var inReview = node('sfh-payout-in-review');
    if (available) available.textContent = sumByCurrency(earningsCache, function (x) { return x.status === 'available'; }, 'host_net_amount');
    if (pending) pending.textContent = sumByCurrency(earningsCache, function (x) { return x.status === 'pending'; }, 'host_net_amount');
    if (paid) paid.textContent = sumByCurrency(earningsCache, function (x) { return x.status === 'paid'; }, 'host_net_amount');
    if (inReview) inReview.textContent = sumByCurrency(earningsCache, function (x) { return x.status === 'pending_payout'; }, 'host_net_amount');

    var earningRows = node('sfh-payout-earnings-rows');
    if (earningRows) {
      earningRows.innerHTML = earningsCache.length ? earningsCache.map(function (e) {
        var statusLabel = ({pending:'Pending release',available:'Available',pending_payout:'Under payout review',paid:'Paid',held:'On hold'})[e.status] || e.status;
        return '<tr><td>' + escapeHtml(String(e.booking_id || '').slice(0, 8).toUpperCase()) + '</td>' +
          '<td>' + escapeHtml(money(e.accommodation_net, e.currency_code)) + '</td>' +
          '<td>' + escapeHtml((Number(e.commission_rate || 0) * 100).toFixed(2) + '% · ' + money(e.commission_amount, e.currency_code)) + '</td>' +
          '<td><strong>' + escapeHtml(money(e.host_net_amount, e.currency_code)) + '</strong></td>' +
          '<td>' + escapeHtml(date(e.release_at)) + '</td>' +
          '<td><span class="sfh-payout-status">' + escapeHtml(statusLabel) + '</span></td></tr>';
      }).join('') : '<tr><td colspan="6">No confirmed booking earnings yet.</td></tr>';
    }

    var payoutRows = node('sfh-payout-history-rows');
    if (payoutRows) {
      payoutRows.innerHTML = payoutsCache.length ? payoutsCache.map(function (p) {
        return '<tr><td>' + escapeHtml(date(p.requested_at)) + '</td>' +
          '<td><strong>' + escapeHtml(money(p.amount, p.currency_code)) + '</strong></td>' +
          '<td>' + escapeHtml(p.payout_method === 'manual_bank' ? 'Bank transfer' : p.payout_method) + '</td>' +
          '<td><span class="sfh-payout-status">' + escapeHtml(p.status) + '</span></td>' +
          '<td>' + escapeHtml(p.bank_reference || '—') + '</td></tr>';
      }).join('') : '<tr><td colspan="5">No payout requests yet.</td></tr>';
    }

    var currencies = Array.from(new Set(earningsCache.filter(function (x) { return x.status === 'available' && Number(x.host_net_amount) > 0; }).map(function (x) { return x.currency_code; })));
    var currencySelect = node('sfh-payout-currency');
    if (currencySelect) {
      var current = currencySelect.value;
      currencySelect.innerHTML = currencies.map(function (code) { return '<option value="' + escapeHtml(code) + '">' + escapeHtml(code) + '</option>'; }).join('') || '<option value="">No released balance</option>';
      if (currencies.indexOf(current) !== -1) currencySelect.value = current;
    }
    var requestButton = node('sfh-payout-request-toggle');
    if (requestButton) requestButton.disabled = currencies.length === 0 || !payoutWorkflowReady;
  }
  async function load(force) {
    if (loading || (!force && Date.now() - lastLoadedAt < 15000)) return;
    loading = true;
    var status = node('sfh-payout-status');
    if (status) status.textContent = 'Refreshing verified booking earnings…';
    try {
      var db = await loadClient();
      var refresh = await db.rpc('hv_host_refresh_earnings');
      if (refresh.error) throw refresh.error;
      var results = await Promise.all([
        db.from('host_earnings').select('id,booking_id,currency_code,accommodation_net,commission_rate,commission_amount,host_net_amount,release_at,status,created_at').order('created_at', { ascending: false }).limit(200),
        db.from('host_payouts').select('id,currency_code,amount,payout_method,status,bank_reference,requested_at,executed_at').order('requested_at', { ascending: false }).limit(100),
        db.rpc('hv_host_payouts_workflow_ready')
      ]);
      if (results[0].error) throw results[0].error;
      if (results[1].error) throw results[1].error;
      if (results[2].error) throw results[2].error;
      earningsCache = results[0].data || [];
      payoutsCache = results[1].data || [];
      payoutWorkflowReady = results[2].data === true;
      render();
      lastLoadedAt = Date.now();
      if (status) status.textContent = payoutWorkflowReady
        ? 'Earnings are based on verified XPay payments. Released after checkout + 3 days.'
        : 'Earnings are visible, but payout requests are disabled until Finance assigns separate approver and executor roles.';
    } catch (error) {
      if (status) status.textContent = error.message || 'Could not load earnings and payouts.';
      var earningsRows = node('sfh-payout-earnings-rows');
      if (earningsRows) earningsRows.innerHTML = '<tr><td colspan="6">Earnings are temporarily unavailable.</td></tr>';
    } finally {
      loading = false;
    }
  }

  var refreshButton = node('sfh-payout-refresh');
  if (refreshButton) refreshButton.addEventListener('click', function () { load(true); });

  var toggleButton = node('sfh-payout-request-toggle');
  var requestForm = node('sfh-payout-request-form');
  if (toggleButton && requestForm) toggleButton.addEventListener('click', function () {
    requestForm.hidden = !requestForm.hidden;
  });
  var cancelButton = node('sfh-payout-request-cancel');
  if (cancelButton && requestForm) cancelButton.addEventListener('click', function () { requestForm.hidden = true; });

  var submitButton = node('sfh-payout-request-submit');
  if (submitButton) submitButton.addEventListener('click', async function () {
    var currency = node('sfh-payout-currency').value;
    var destination = {
      bank_name: (node('sfh-payout-bank-name').value || '').trim(),
      account_holder: (node('sfh-payout-account-holder').value || '').trim(),
      account_number_or_iban: (node('sfh-payout-account-number').value || '').trim(),
      country: (node('sfh-payout-country').value || '').trim(),
      swift_code: (node('sfh-payout-swift').value || '').trim()
    };
    if (!currency || destination.bank_name.length < 2 || destination.account_holder.length < 2 ||
        destination.account_number_or_iban.length < 8 || destination.country.length < 2) {
      showNotice('Enter valid bank details and select a currency with released earnings.');
      return;
    }
    submitButton.disabled = true;
    submitButton.textContent = 'Submitting…';
    try {
      var db = await loadClient();
      var result = await db.rpc('hv_host_request_payout', {
        p_currency_code: currency,
        p_payout_destination: destination,
        p_notes: ''
      });
      if (result.error) throw result.error;
      requestForm.hidden = true;
      ['sfh-payout-bank-name','sfh-payout-account-holder','sfh-payout-account-number','sfh-payout-country','sfh-payout-swift'].forEach(function (id) {
        var field = node(id); if (field) field.value = '';
      });
      showNotice('Your bank transfer request was submitted for Finance review.');
      await load(true);
    } catch (error) {
      showNotice(error.message || 'Payout request could not be submitted.');
    } finally {
      submitButton.disabled = false;
      submitButton.textContent = 'Submit payout request';
    }
  });

  root.addEventListener('click', function (event) {
    var button = event.target.closest('[data-panel="earnings"]');
    if (button) load(true);
  });
  window.addEventListener('hashchange', function () {
    if (window.location.hash === '#earnings') load(true);
  });
  if (window.location.hash === '#earnings') load(true);
})();
