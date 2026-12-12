(function () {
  'use strict';

  var root = document.getElementById('sf-long-term-rentals');

  if (!root || root.dataset.initialized === '1') return;
  root.dataset.initialized = '1';

  var db = null;
  var companyId = null;
  var currentUserId = null;

  var contracts = [];
  var payments = [];
  var transactions = [];
  var documents = [];
  var properties = [];
  var guests = [];

  var propertyMap = {};
  var guestMap = {};
  var contractMap = {};

  var noticeTimer = null;

  // Looks inside the module first, then anywhere on the page
  // (so a modal placed outside the module root is still found).
  var $ = function (selector) {
    return root.querySelector(selector) || document.querySelector(selector);
  };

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

  function todayString() {
    var d = new Date();

    return [
      d.getFullYear(),
      String(d.getMonth() + 1).padStart(2, '0'),
      String(d.getDate()).padStart(2, '0')
    ].join('-');
  }

  function addDays(dateString, days) {
    var parts = dateString.split('-');

    var date = new Date(
      Number(parts[0]),
      Number(parts[1]) - 1,
      Number(parts[2])
    );

    date.setDate(date.getDate() + days);

    return [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, '0'),
      String(date.getDate()).padStart(2, '0')
    ].join('-');
  }

  function formatDate(value) {
    if (!value) return '—';

    var parts = String(value).substring(0, 10).split('-');

    if (parts.length !== 3) return String(value);

    return parts[2] + '/' + parts[1] + '/' + parts[0];
  }

  function formatNumber(value) {
    return Number(value || 0).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
  }

  function formatFileSize(bytes) {
    var size = Number(bytes || 0);

    if (!size) return '—';
    if (size < 1024) return size + ' B';
    if (size < 1024 * 1024) return (size / 1024).toFixed(1) + ' KB';

    return (size / (1024 * 1024)).toFixed(1) + ' MB';
  }

  // One amount with its currency.
  function formatMoney(amount, currency) {
    return (currency || 'EGP') + ' ' + formatNumber(amount);
  }

  // A list of items grouped by currency.
  function formatMoneyGroups(items, amountGetter) {
    var totals = {};

    (items || []).forEach(function (item) {
      var currency = item.currency || 'EGP';
      totals[currency] = (totals[currency] || 0) + Number(amountGetter(item) || 0);
    });

    return Object.keys(totals)
      .sort()
      .map(function (currency) {
        return currency + ' ' + formatNumber(totals[currency]);
      })
      .join(' · ') || '0.00';
  }

  function getBalance(payment) {
    return Math.max(
      0,
      Number(payment.amount_due || 0) -
      Number(payment.amount_paid || 0)
    );
  }

  function getPaymentStatus(payment) {
    if (payment.payment_status === 'Cancelled') return 'Cancelled';

    var balance = getBalance(payment);

    if (balance <= 0) return 'Paid';

    if (Number(payment.amount_paid || 0) > 0) {
      return 'Partially Paid';
    }

    var today = todayString();
    var dueDate = String(payment.due_date || '').substring(0, 10);

    if (dueDate < today) return 'Overdue';
    if (dueDate === today) return 'Due';

    return 'Upcoming';
  }

  function isWithinContractTerm(payment) {
    var contract = contractMap[payment.contract_id];

    if (!contract || !contract.contract_end_date) return true;

    var endDate = String(contract.contract_end_date).substring(0, 10);
    var periodStart = String(payment.period_start || '').substring(0, 10);

    // End Date is the final included rental day. Keep an installment if
    // its rental period starts on or before that day, even when its due
    // date falls later. Legacy rows without period_start use due_date.
    if (periodStart) return periodStart <= endDate;

    return dueDateOf(payment) <= endDate;
  }

  function isOpenPayment(payment) {
    var status = getPaymentStatus(payment);
    return status !== 'Paid' &&
      status !== 'Cancelled' &&
      isWithinContractTerm(payment);
  }

  function dueDateOf(payment) {
    return String(payment.due_date || '').substring(0, 10);
  }

  function statusClass(status) {
    return String(status || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
  }

  function statusBadge(status) {
    return (
      '<span class="sf-ltr-status sf-ltr-status-' +
      escapeHtml(statusClass(status)) +
      '">' +
      escapeHtml(status || 'Unknown') +
      '</span>'
    );
  }

  function setText(id, value) {
    var element = document.getElementById(id);
    if (!element) return;

    element.textContent = value == null ? '' : String(value);
  }

  function showNotice(message, type) {
    var notice = $('#sf-ltr-notice');

    if (!notice) {
      console.log('StayFlow Rentals:', message);
      return;
    }

    notice.textContent = message;
    notice.className = 'sf-ltr-notice sf-ltr-notice-' + (type || 'info');
    notice.classList.add('is-visible');

    if (noticeTimer) window.clearTimeout(noticeTimer);

    noticeTimer = window.setTimeout(function () {
      notice.classList.remove('is-visible');
    }, 5000);
  }

  function setLoadingMessage(selector, message, colspan) {
    var body = $(selector);
    if (!body) return;

    body.innerHTML =
      '<tr><td colspan="' + colspan + '" class="sf-ltr-empty">' +
      escapeHtml(message) +
      '</td></tr>';
  }

  function setErrorMessage(selector, message, colspan) {
    setLoadingMessage(selector, message, colspan);
  }

  // =========================================
  // TABS
  // =========================================

  function initTabs() {
    var tabs = root.querySelectorAll('.sf-ltr-tab');

    tabs.forEach(function (tab) {
      tab.addEventListener('click', function () {
        var target = tab.getAttribute('data-tab');

        tabs.forEach(function (item) {
          item.classList.toggle('active', item === tab);
        });

        ['contracts', 'payments', 'documents'].forEach(function (name) {
          var section = $('#sf-ltr-' + name);
          if (!section) return;

          section.style.display = name === target ? '' : 'none';
          section.classList.toggle('active', name === target);
        });
      });
    });
  }

  // =========================================
  // SEARCH
  // =========================================

  function initSearch() {
    var contractSearch = $('#sf-ltr-contract-search');
    var paymentSearch = $('#sf-ltr-payment-search');

    if (contractSearch) {
      contractSearch.addEventListener('input', function () {
        renderContracts(contractSearch.value);
      });
    }

    if (paymentSearch) {
      paymentSearch.addEventListener('input', function () {
        renderPayments(paymentSearch.value);
      });
    }
  }

  // =========================================
  // LOOKUP HELPERS
  // =========================================

  function getPropertyName(propertyId) {
    var property = propertyMap[propertyId];

    return property
      ? property.property_name || 'Unnamed Property'
      : '—';
  }

  function getGuestName(guestId) {
    var guest = guestMap[guestId];

    return guest
      ? guest.full_name || 'Unnamed Tenant'
      : '—';
  }

  function getContractNumber(contract) {
    return contract.contract_number || (
      contract.id
        ? String(contract.id).substring(0, 8).toUpperCase()
        : '—'
    );
  }

  function getContractLabel(contractId) {
    var contract = contractMap[contractId];
    if (!contract) return '—';

    var guestName = getGuestName(contract.guest_id);

    return getContractNumber(contract) +
      (guestName !== '—' ? ' · ' + guestName : '');
  }

  function buildMaps() {
    propertyMap = {};
    guestMap = {};
    contractMap = {};

    properties.forEach(function (property) {
      propertyMap[property.id] = property;
    });

    guests.forEach(function (guest) {
      guestMap[guest.id] = guest;
    });

    contracts.forEach(function (contract) {
      contractMap[contract.id] = contract;
    });
  }

  // =========================================
  // LOAD DATABASE
  // =========================================

  async function loadReferenceData() {
    var results = await Promise.all([
      db.from('properties')
        .select(
          'id, property_name, status, location, property_group, building, apartment'
        )
        .eq('company_id', companyId),

      db.from('guests')
        .select(
          'id, full_name, phone, email, nationality, ' +
          'document_type, document_number, notes'
        )
        .eq('company_id', companyId)
        .order('full_name', { ascending: true })
    ]);

    if (results[0].error) throw results[0].error;
    if (results[1].error) throw results[1].error;

    properties = results[0].data || [];
    guests = results[1].data || [];
  }

  async function loadContracts() {
    var result = await db
      .from('long_term_contracts')
      .select(
        'id, company_id, property_id, guest_id, contract_number, ' +
        'contract_start_date, contract_end_date, signing_date, ' +
        'rent_amount, security_deposit, currency, rent_frequency, ' +
        'custom_frequency_days, first_due_date, due_day, ' +
        'grace_period_days, payment_method, contract_status, ' +
        'occupants_count, included_utilities, contract_terms, ' +
        'internal_notes, created_at'
      )
      .eq('company_id', companyId)
      .order('created_at', { ascending: false });

    if (result.error) throw result.error;

    contracts = result.data || [];
  }

  // Fetch every matching row in bounded pages. This is important for
  // financial-history checks: a truncated result must never make a
  // contract appear eligible for deletion.
  async function fetchAllRows(queryFactory) {
    var pageSize = 1000;
    var maxPages = 1000;
    var offset = 0;
    var rows = [];

    for (var page = 0; page < maxPages; page += 1) {
      var result = await queryFactory().range(offset, offset + pageSize - 1);

      if (result.error) throw result.error;

      var pageRows = result.data || [];
      rows = rows.concat(pageRows);

      if (pageRows.length < pageSize) return rows;

      offset += pageSize;
    }

    throw new Error('Unable to load all financial records: pagination safety limit reached.');
  }

  async function loadPayments() {
    payments = await fetchAllRows(function () {
      return db
        .from('rent_payments')
        .select(
          'id, company_id, contract_id, period_start, period_end, ' +
          'due_date, amount_due, amount_paid, currency, payment_status, ' +
          'payment_date, payment_method, receipt_number, created_at'
        )
        .eq('company_id', companyId)
        .order('due_date', { ascending: true })
        .order('id', { ascending: true });
    });
  }

  async function loadPaymentTransactions() {
    transactions = await fetchAllRows(function () {
      return db
        .from('rent_payment_transactions')
        .select(
          'id, company_id, rent_payment_id, amount, payment_date, ' +
          'payment_method, receipt_number, receipt_url, notes, ' +
          'received_by, created_at'
        )
        .eq('company_id', companyId)
        .order('payment_date', { ascending: false })
        .order('created_at', { ascending: false })
        .order('id', { ascending: true });
    });
  }

  async function loadDocuments() {
    var result = await db
      .from('rental_documents')
      .select(
        'id, company_id, contract_id, document_type, file_name, ' +
        'file_path, file_type, file_size, notes, uploaded_by, created_at'
      )
      .eq('company_id', companyId)
      .order('created_at', { ascending: false });

    if (result.error) throw result.error;

    documents = result.data || [];
  }

  async function loadAllData() {
    await Promise.all([
      loadReferenceData(),
      loadContracts(),
      loadPayments(),
      loadPaymentTransactions(),
      loadDocuments()
    ]);

    buildMaps();
    renderAll();
  }

  // =========================================
  // OVERVIEW STATS
  // =========================================

  
function renderStats() {
  var today = todayString();
  var monthStart = today.substring(0, 7) + '-01';

  var dateParts = today.split('-');
  var monthEndDate = new Date(
    Number(dateParts[0]),
    Number(dateParts[1]),
    0
  );

  var monthEnd = [
    monthEndDate.getFullYear(),
    String(monthEndDate.getMonth() + 1).padStart(2, '0'),
    String(monthEndDate.getDate()).padStart(2, '0')
  ].join('-');

  // Active contracts
  var activeContracts = contracts.filter(function (contract) {
    return contract.contract_status === 'Active';
  });

  // Total monthly rent, grouped by currency
  var monthlyRentItems = [];

  activeContracts.forEach(function (contract) {
    var amount = Number(contract.rent_amount || 0);
    var frequency = contract.rent_frequency;
    var monthlyAmount = 0;

    if (frequency === 'Monthly') {
      monthlyAmount = amount;
    } else if (frequency === 'Quarterly') {
      monthlyAmount = amount / 3;
    } else if (frequency === 'Semiannual') {
      monthlyAmount = amount / 6;
    } else if (frequency === 'Annual') {
      monthlyAmount = amount / 12;
    } else if (frequency === 'Custom') {
      var days = Number(contract.custom_frequency_days || 0);
      monthlyAmount = days > 0 ? amount * 30 / days : 0;
    }

    monthlyRentItems.push({
      currency: contract.currency || 'EGP',
      amount: monthlyAmount
    });
  });

  // Outstanding payments due during the current month
  var dueThisMonth = payments.filter(function (payment) {
    var dueDate = dueDateOf(payment);

    return isOpenPayment(payment) &&
      dueDate >= today &&
      dueDate <= monthEnd;
  });

  // Overdue outstanding payments
  var overduePayments = payments.filter(function (payment) {
    return isOpenPayment(payment) &&
      dueDateOf(payment) < today;
  });

  // Actual rent collections during the current month
  var collectedThisMonth = [];

  transactions.forEach(function (transaction) {
    var paymentDate = String(
      transaction.payment_date || ''
    ).substring(0, 10);

    if (paymentDate < monthStart || paymentDate > today) {
      return;
    }

    var relatedPayment = payments.find(function (payment) {
      return payment.id === transaction.rent_payment_id;
    });

    if (!relatedPayment) return;

    collectedThisMonth.push({
      currency: relatedPayment.currency || 'EGP',
      amount: Number(transaction.amount || 0)
    });
  });

  // Active contracts expiring within the next 30 days
  var expiryLimit = addDays(today, 30);

  var expiringContracts = activeContracts.filter(function (contract) {
    var endDate = String(
      contract.contract_end_date || ''
    ).substring(0, 10);

    return endDate &&
      endDate >= today &&
      endDate <= expiryLimit;
  });

  // Render statistics
  setText('sf-ltr-stat-active', activeContracts.length);

  setText(
    'sf-ltr-stat-monthly-rent',
    formatMoneyGroups(monthlyRentItems, function (item) {
      return item.amount;
    })
  );

  setText(
    'sf-ltr-stat-collected-month',
    formatMoneyGroups(collectedThisMonth, function (item) {
      return item.amount;
    })
  );

  setText(
    'sf-ltr-stat-due-month',
    formatMoneyGroups(dueThisMonth, getBalance)
  );

  setText(
    'sf-ltr-stat-overdue',
    formatMoneyGroups(overduePayments, getBalance)
  );

  setText('sf-ltr-stat-expiring', expiringContracts.length);

  setText(
    'sf-ltr-stat-deposits',
    formatMoneyGroups(activeContracts, function (contract) {
      return contract.security_deposit;
    })
  );
}

function renderDueCenter() {
  var today = todayString();

  var overdue = payments.filter(function (payment) {
    return isOpenPayment(payment) && dueDateOf(payment) < today;
  });

  var dueToday = payments.filter(function (payment) {
    return isOpenPayment(payment) && dueDateOf(payment) === today;
  });

  var upcoming = payments.filter(function (payment) {
    return isOpenPayment(payment) && dueDateOf(payment) > today;
  }).sort(function (a, b) {
    return dueDateOf(a).localeCompare(dueDateOf(b));
  });

  setText('sf-ltr-overdue-count', overdue.length);
  setText('sf-ltr-overdue-amount', formatMoneyGroups(overdue, getBalance));

  setText('sf-ltr-today-count', dueToday.length);
  setText('sf-ltr-today-amount', formatMoneyGroups(dueToday, getBalance));

  setText('sf-ltr-upcoming-count', upcoming.length);
  setText('sf-ltr-upcoming-amount', formatMoneyGroups(upcoming, getBalance));

  renderDueList('sf-ltr-overdue-list', overdue);
  renderDueList('sf-ltr-today-list', dueToday);
  renderDueList('sf-ltr-upcoming-list', upcoming);

  var nextPayment = upcoming.length ? upcoming[0] : null;

  if (nextPayment) {
    setText('sf-ltr-next-due-date', formatDate(nextPayment.due_date));
    setText(
      'sf-ltr-next-due-info',
      getContractLabel(nextPayment.contract_id) +
      ' · ' + formatMoney(getBalance(nextPayment), nextPayment.currency)
    );
  } else {
    setText('sf-ltr-next-due-date', 'No upcoming payments');
    setText('sf-ltr-next-due-info', '');
  }
}

  function renderDueList(elementId, list) {
  var element = document.getElementById(elementId);
  if (!element) return;

  if (!list.length) {
    element.innerHTML = '<div class="sf-ltr-empty-small">No payments</div>';
    return;
  }

  element.innerHTML = list.slice(0, 5).map(function (payment) {
    var contract = contractMap[payment.contract_id];
    var property = contract ? propertyMap[contract.property_id] : null;

    var unitName = property
      ? [
          property.property_name,
          property.building,
          property.apartment
        ].filter(Boolean).join(' · ')
      : '—';

    var guest = contract ? guestMap[contract.guest_id] : null;

    return '<div class="sf-ltr-due-item">' +
      '<div class="sf-ltr-due-item-main">' +
        '<strong>' + escapeHtml(guest ? guest.full_name : '—') + '</strong>' +
        '<span>' + escapeHtml(unitName) + ' · ' +
          escapeHtml(formatDate(payment.due_date)) + '</span>' +
      '</div>' +
      '<strong>' + escapeHtml(formatMoney(getBalance(payment), payment.currency)) + '</strong>' +
    '</div>';
  }).join('');
}

  // =========================================
  // CONTRACTS TABLE
  // =========================================

  
function renderContracts(searchTerm) {
  var element = document.getElementById('sf-ltr-contract-rows');
  if (!element) return;

  var term = String(searchTerm || '').trim().toLowerCase();

  var filtered = contracts.filter(function (contract) {
    var property = propertyMap[contract.property_id];
    var guest = guestMap[contract.guest_id];

    var propertyName = property
      ? [
          property.property_name,
          property.building,
          property.apartment,
          property.location
        ].filter(Boolean).join(' ')
      : '';

    var searchable = [
      contract.contract_number,
      guest ? guest.full_name : '',
      guest ? guest.phone : '',
      propertyName,
      contract.contract_status,
      contract.rent_frequency
    ].join(' ').toLowerCase();

    return searchable.indexOf(term) !== -1;
  });

  if (!filtered.length) {
    element.innerHTML =
      '<tr><td colspan="9" class="sf-ltr-empty">No contracts found</td></tr>';
    return;
  }

  element.innerHTML = filtered.map(function (contract) {
    var property = propertyMap[contract.property_id];
    var guest = guestMap[contract.guest_id];

    var propertyName = property
      ? [
          property.property_name,
          property.building,
          property.apartment
        ].filter(Boolean).join(' · ')
      : '—';

    return '<tr>' +
      '<td>' + escapeHtml(getContractNumber(contract)) + '</td>' +
      '<td>' + escapeHtml(guest ? guest.full_name : '—') + '</td>' +
      '<td>' + escapeHtml(propertyName) + '</td>' +
      '<td>' + escapeHtml(formatDate(contract.contract_start_date)) + '</td>' +
      '<td>' + escapeHtml(formatDate(contract.contract_end_date)) + '</td>' +
      '<td>' + escapeHtml(formatMoney(contract.rent_amount, contract.currency)) + '</td>' +
      '<td>' + escapeHtml(contract.rent_frequency || '—') + '</td>' +
      '<td>' + statusBadge(contract.contract_status) + '</td>' +
      '<td>' + renderContractActions(contract) + '</td>' +
    '</tr>';
  }).join('');
}

  
function contractHasFinancialHistory(contractId) {
  var contractPayments = payments.filter(function (payment) {
    return payment.contract_id === contractId;
  });

  if (contractPayments.some(function (payment) {
    return Number(payment.amount_paid || 0) > 0;
  })) return true;

  var paymentIds = {};
  contractPayments.forEach(function (payment) {
    paymentIds[payment.id] = true;
  });

  return transactions.some(function (transaction) {
    return Boolean(paymentIds[transaction.rent_payment_id]);
  });
}

function renderContractActions(contract) {
  var actions = '<button type="button" class="sf-ltr-action sf-ltr-edit-contract" data-id="' +
    escapeHtml(contract.id) + '">View / Edit</button>';

  if (contractHasFinancialHistory(contract.id)) {
    if (contract.contract_status === 'Terminated') {
      actions += '<button type="button" class="sf-ltr-action sf-ltr-terminated-contract" disabled>Terminated</button>';
    } else {
      actions += '<button type="button" class="sf-ltr-action sf-ltr-terminate-contract" data-id="' +
        escapeHtml(contract.id) + '">Terminate</button>';
    }
  } else {
    actions += '<button type="button" class="sf-ltr-action sf-ltr-delete-contract" data-id="' +
      escapeHtml(contract.id) + '">Delete</button>';
  }

  return actions;
}

function initContractActions() {
  var element = document.getElementById('sf-ltr-contract-rows');
  if (!element) return;

  element.addEventListener('click', async function (event) {
    var terminateButton = event.target.closest('.sf-ltr-terminate-contract');

    if (terminateButton) {
      var terminateContractId = terminateButton.getAttribute('data-id');
      var terminateContract = contractMap[terminateContractId];

      if (!terminateContract) return;

      var confirmedTermination = window.confirm(
        'TERMINATE THIS RENTAL CONTRACT?\n\n' +
        'This contract has recorded financial history.\n' +
        'Its payment records and collected payment history will be preserved.\n\n' +
        'The contract status will be changed to Terminated.\n' +
        'No financial records will be deleted.\n\n' +
        'Continue?'
      );

      if (!confirmedTermination) return;

      terminateButton.disabled = true;
      terminateButton.textContent = 'Terminating...';

      try {
        var terminateResult = await db
          .from('long_term_contracts')
          .update({ contract_status: 'Terminated' })
          .eq('id', terminateContractId)
          .eq('company_id', companyId)
          .select('id')
          .single();

        if (terminateResult.error) throw terminateResult.error;

        showNotice('Contract terminated. Financial history has been preserved.', 'success');
        await loadAllData();

      } catch (error) {
        console.error('Terminate rental contract error:', error);
        showNotice(error.message || 'Unable to terminate the rental contract.', 'error');
        terminateButton.disabled = false;
        terminateButton.textContent = 'Terminate';
      }

      return;
    }

    var deleteButton = event.target.closest('.sf-ltr-delete-contract');

    if (deleteButton) {
      var contractId = deleteButton.getAttribute('data-id');
      var contract = contractMap[contractId];

      if (!contract) return;

      if (contractHasFinancialHistory(contractId)) {
        showNotice(
          'This contract has financial history. Use Terminate instead of Delete.',
          'error'
        );
        return;
      }

      var confirmed = window.confirm(
        'DELETE THIS RENTAL CONTRACT?\n\n' +
        'This will delete the contract and its unpaid rent payment schedules.\n' +
        'The contract has no recorded payments or payment transactions.\n\n' +
        'This action cannot be undone.\n\n' +
        'Are you sure you want to continue?'
      );

      if (!confirmed) return;

      deleteButton.disabled = true;
      deleteButton.textContent = 'Deleting...';

      try {
        var result = await db.rpc(
          'stayflow_delete_long_term_contract',
          { p_contract_id: contractId }
        );

        if (result.error) {
          throw result.error;
        }

        showNotice('Rental contract deleted successfully.', 'success');

        await loadAllData();

      } catch (error) {
        console.error('Delete rental contract error:', error);

        showNotice(
          error.message || 'Unable to delete the rental contract.',
          'error'
        );

        deleteButton.disabled = false;
        deleteButton.textContent = 'Delete';
      }

      return;
    }

    var editButton = event.target.closest('.sf-ltr-edit-contract');
    if (!editButton) return;

    var editContractId = editButton.getAttribute('data-id');
    var editContract = contractMap[editContractId];

    if (!editContract) return;

    renderContractForm(editContract);
  });
  }

  // =========================================
  // PAYMENTS TABLE
  // =========================================

  

function renderPayments(searchTerm) {
  var element = document.getElementById('sf-ltr-payment-rows');
  if (!element) return;

  var term = String(searchTerm || '').trim().toLowerCase();

  var filterElement = document.getElementById('sf-ltr-payment-filter');
  var filterValue = filterElement ? filterElement.value : 'Outstanding';

  // Bind filter change event only once
  if (filterElement && filterElement.dataset.bound !== '1') {
    filterElement.addEventListener('change', function () {
      var searchElement = document.getElementById('sf-ltr-payment-search');

      renderPayments(searchElement ? searchElement.value : '');
    });

    filterElement.dataset.bound = '1';
  }

  var filtered = payments.filter(function (payment) {
    var contract = contractMap[payment.contract_id];
    var property = contract
      ? propertyMap[contract.property_id]
      : null;
    var guest = contract
      ? guestMap[contract.guest_id]
      : null;

    var status = getPaymentStatus(payment);
    var balance = getBalance(payment);

    // Paid history remains visible. Operational outstanding excludes
    // installments whose rental period begins after the contract end date.
    if (filterValue === 'Outstanding' &&
        (status === 'Paid' || balance <= 0 || !isWithinContractTerm(payment))) {
      return false;
    }

    if (filterValue === 'Paid' && status !== 'Paid') {
      return false;
    }

    var searchable = [
      contract ? contract.contract_number : '',
      property ? property.property_name : '',
      guest ? guest.full_name : '',
      payment.period_start,
      payment.period_end,
      payment.due_date,
      status,
      payment.payment_method,
      payment.receipt_number
    ].join(' ').toLowerCase();

    return searchable.indexOf(term) !== -1;
  });

  if (!filtered.length) {
    element.innerHTML =
      '<tr><td colspan="10" class="sf-ltr-empty">No payments found</td></tr>';
    return;
  }

  element.innerHTML = filtered.map(function (payment) {
    var contract = contractMap[payment.contract_id];

var guest = contract
  ? guestMap[contract.guest_id]
  : null;

var property = contract
  ? propertyMap[contract.property_id]
  : null;

var propertyName = property
  ? property.property_name || 'Unnamed Property'
  : '—';

    var period = payment.period_start && payment.period_end
      ? formatDate(payment.period_start) + ' - ' +
        formatDate(payment.period_end)
      : '—';

    return '<tr>' +

      '<td>' +
  escapeHtml(guest ? guest.full_name : '—') +
'</td>' +

       '<td>' +
  escapeHtml(propertyName) +
      '</td>' +

       '<td>' +
  escapeHtml(contract ? contract.contract_number || '—' : '—') +
     '</td>' +
      
      '<td>' +
        escapeHtml(period) +
      '</td>' +

      '<td>' +
        escapeHtml(formatDate(payment.due_date)) +
      '</td>' +

      '<td>' +
        escapeHtml(formatMoney(payment.amount_due, payment.currency)) +
      '</td>' +

      '<td>' +
        escapeHtml(formatMoney(payment.amount_paid, payment.currency)) +
      '</td>' +

      '<td>' +
        escapeHtml(formatMoney(getBalance(payment), payment.currency)) +
      '</td>' +

      '<td>' +
        statusBadge(getPaymentStatus(payment)) +
      '</td>' +

      '<td>' +
        renderPaymentAction(payment) +
      '</td>' +

    '</tr>';
  }).join('');
}



  // =========================================
  // DOCUMENTS TABLE
  // =========================================

  function renderDocuments() {
    var element = document.getElementById('sf-ltr-document-rows');
    if (!element) return;

    if (!documents.length) {
      element.innerHTML =
        '<tr><td colspan="6" class="sf-ltr-empty">No documents found</td></tr>';
      return;
    }

    element.innerHTML = documents.map(function (doc) {
      return '<tr>' +
        '<td>' + escapeHtml(getContractLabel(doc.contract_id)) + '</td>' +
        '<td>' + escapeHtml(doc.document_type || '—') + '</td>' +
        '<td>' + escapeHtml(doc.file_name || '—') + '</td>' +
        '<td>' + escapeHtml(formatFileSize(doc.file_size)) + '</td>' +
        '<td>' + escapeHtml(formatDate(doc.created_at)) + '</td>' +
        '<td>' + escapeHtml(doc.notes || '—') + '</td>' +
      '</tr>';
    }).join('');
  }

  // =========================================
  // MODAL
  // =========================================

  function getModalBody() {
    return $('#sf-ltr-modal-body') || $('#sf-ltr-modal .sf-ltr-modal-body');
  }

  function getModalTitle() {
    return $('#sf-ltr-modal-title') || $('#sf-ltr-modal .sf-ltr-modal-title');
  }

  function openModal(title, html) {
    var modal = $('#sf-ltr-modal');
    var body = getModalBody();
    var titleElement = getModalTitle();

    if (!modal || !body) {
      console.error(
        'StayFlow: modal elements not found ' +
        '(#sf-ltr-modal and #sf-ltr-modal-body are required).'
      );
      showNotice('The form window could not be opened.', 'error');
      return;
    }

    if (titleElement) titleElement.textContent = title;

    body.innerHTML = html;

    modal.hidden = false;
    modal.style.display = '';
    modal.classList.add('is-open', 'is-visible', 'active');
    modal.setAttribute('aria-hidden', 'false');
  }

  function closeModal() {
    var modal = $('#sf-ltr-modal');
    var body = getModalBody();

    if (!modal) return;

    modal.hidden = true;
    modal.classList.remove('is-open', 'is-visible', 'active');
    modal.setAttribute('aria-hidden', 'true');

    if (body) body.innerHTML = '';
  }

  function initModal() {
    var modal = $('#sf-ltr-modal');
    var closeButton = $('#sf-ltr-modal-close');

    if (closeButton) {
      closeButton.addEventListener('click', closeModal);
    }

    // Any element marked data-close-modal (overlay, Cancel buttons) closes it.
    if (modal) {
      modal.addEventListener('click', function (event) {
        var trigger = event.target.closest('[data-close-modal]');
        if (!trigger) return;

        var body = getModalBody();

        // If the marked element wraps the form, only close on a click
        // on the element itself (the backdrop), not on the form.
        if (body && trigger.contains(body) && event.target !== trigger) return;

        closeModal();
      });
    }

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') closeModal();
    });

    var addButton = $('#sf-ltr-add-contract');

    if (addButton) {
      addButton.addEventListener('click', function () {
        renderContractForm();
      });
    }
  }

  // =========================================
  // RECORD RENT PAYMENT
  // =========================================

  function renderPaymentAction(payment) {
    if (
      payment.payment_status === 'Cancelled' ||
      getBalance(payment) <= 0
    ) {
      return '—';
    }

    return '<button type="button" class="sf-ltr-action sf-ltr-record-payment" data-id="' +
      escapeHtml(payment.id) + '">Record Payment</button>';
  }

  function renderRecordPaymentForm(payment) {
    var balance = getBalance(payment);

    var html =
      '<form id="sf-ltr-record-payment-form" class="sf-ltr-form">' +
        '<div class="sf-ltr-form-summary">' +
          '<span>Outstanding Balance</span>' +
          '<strong>' + escapeHtml(formatMoney(balance, payment.currency)) + '</strong>' +
        '</div>' +

        '<div class="sf-ltr-form-grid">' +
          '<label class="sf-ltr-field">' +
            '<span>Payment Amount *</span>' +
            '<input type="number" name="amount" min="0.01" max="' +
              escapeHtml(balance) +
              '" step="0.01" required>' +
          '</label>' +

          '<label class="sf-ltr-field">' +
            '<span>Payment Date *</span>' +
            '<input type="date" name="payment_date" value="' +
              escapeHtml(todayString()) + '" required>' +
          '</label>' +

          '<label class="sf-ltr-field">' +
            '<span>Payment Method</span>' +
            '<input type="text" name="payment_method" placeholder="Cash, Bank Transfer...">' +
          '</label>' +

          '<label class="sf-ltr-field">' +
            '<span>Receipt Number</span>' +
            '<input type="text" name="receipt_number">' +
          '</label>' +

          '<label class="sf-ltr-field sf-ltr-field-full">' +
            '<span>Notes</span>' +
            '<textarea name="notes" rows="3"></textarea>' +
          '</label>' +
        '</div>' +

        '<div class="sf-ltr-form-actions">' +
          '<button type="button" class="sf-ltr-btn sf-ltr-btn-secondary" data-close-modal>Cancel</button>' +
          '<button type="submit" class="sf-ltr-btn sf-ltr-btn-primary">Save Payment</button>' +
        '</div>' +
      '</form>';

    openModal('Record Payment', html);

    var form = document.getElementById('sf-ltr-record-payment-form');
    if (!form) return;

    form.addEventListener('submit', function (event) {
      handleRecordPaymentSubmit(event, payment);
    });
  }

  async function handleRecordPaymentSubmit(event, payment) {
    event.preventDefault();

    var form = event.currentTarget;
    var submitButton = form.querySelector('button[type="submit"]');
    var formData = new FormData(form);

    var amount = Number(formData.get('amount'));
    var paymentDate = formData.get('payment_date');
    var paymentMethod = String(formData.get('payment_method') || '').trim();
    var receiptNumber = String(formData.get('receipt_number') || '').trim();
    var notes = String(formData.get('notes') || '').trim();

    if (!Number.isFinite(amount) || amount <= 0) {
      showNotice('Enter a valid payment amount.', 'error');
      return;
    }

    if (amount > getBalance(payment)) {
      showNotice('Payment amount cannot exceed the outstanding balance.', 'error');
      return;
    }

    if (!paymentDate) {
      showNotice('Select a payment date.', 'error');
      return;
    }

    if (submitButton) {
      if (submitButton.disabled) return;
      submitButton.disabled = true;
    }

    try {
      var latestResult = await db
        .from('rent_payments')
        .select('id, amount_due, amount_paid, currency')
        .eq('id', payment.id)
        .eq('company_id', companyId)
        .single();

      if (latestResult.error) throw latestResult.error;

      var latestBalance =
        Number(latestResult.data.amount_due || 0) -
        Number(latestResult.data.amount_paid || 0);

      if (amount > latestBalance) {
        showNotice('The outstanding balance has changed. Refresh and try again.', 'error');
        closeModal();
        await loadAllData();
        return;
      }

      var result = await db
        .from('rent_payment_transactions')
        .insert({
          company_id: companyId,
          rent_payment_id: payment.id,
          amount: amount,
          payment_date: paymentDate,
          payment_method: paymentMethod || null,
          receipt_number: receiptNumber || null,
          notes: notes || null,
          received_by: currentUserId
        });

      if (result.error) throw result.error;

      closeModal();
      await loadAllData();
      showNotice('Payment recorded successfully.', 'success');

    } catch (error) {
      console.error('StayFlow payment save error:', error);

      showNotice(
        error && error.message
          ? error.message
          : 'Unable to record the payment.',
        'error'
      );

      if (submitButton) submitButton.disabled = false;
    }
  }

  function initPaymentActions() {
    var element = document.getElementById('sf-ltr-payment-rows');
    if (!element) return;

    element.addEventListener('click', function (event) {
      var button = event.target.closest('.sf-ltr-record-payment');
      if (!button) return;

      var paymentId = button.getAttribute('data-id');

      var payment = payments.find(function (item) {
        return String(item.id) === String(paymentId);
      });

      if (!payment) return;

      renderRecordPaymentForm(payment);
    });
  }

  // =========================================
  // CONTRACT FORM
  // =========================================

  function optionList(values, selected) {
    return values.map(function (value) {
      return '<option value="' + escapeHtml(value) + '"' +
        (value === selected ? ' selected' : '') + '>' +
        escapeHtml(value) +
      '</option>';
    }).join('');
  }

  function renderContractForm(contract) {
    var isEdit = Boolean(contract);
    var c = contract || {};

    var selectedProperty = c.property_id || '';
    var selectedGuest = c.guest_id || '';

    var propertyOptions = properties
      .filter(function (property) {
        return property.status === 'Active' ||
          (contract && property.id === contract.property_id);
      })
      .map(function (property) {
        return '<option value="' + escapeHtml(property.id) + '"' +
          (property.id === selectedProperty ? ' selected' : '') + '>' +
          escapeHtml(property.property_name) +
        '</option>';
      }).join('');

   var guestOptions = guests.map(function (guest) {
  return '<option value="' + escapeHtml(guest.id) + '"' +
    (guest.id === selectedGuest ? ' selected' : '') + '>' +
    escapeHtml(guest.full_name) +
  '</option>';
}).join('');

if (!isEdit) {
  guestOptions +=
    '<option value="__add_new_guest__">+ Add New Guest</option>';
}

    // Tenant selector (new tenant is only offered when creating a contract).
    var tenantSection =
      (isEdit
        ? ''
        : '<label class="sf-ltr-field">' +
            '<span>Tenant *</span>' +
            '<select id="sf-ltr-tenant-mode" name="tenant_mode">' +
              '<option value="existing">Existing tenant</option>' +
              '<option value="new">New tenant</option>' +
            '</select>' +
          '</label>'
      ) +

      '<label class="sf-ltr-field" id="sf-ltr-existing-tenant-wrap">' +
        '<span>Guest *</span>' +
        '<select id="sf-ltr-form-guest" name="guest_id" required>' +
          '<option value="">Select Guest</option>' +
          guestOptions +
        '</select>' +
      '</label>' +

      (isEdit
        ? ''
        : '<div id="sf-ltr-new-tenant-wrap" class="sf-ltr-form-grid sf-ltr-field-full" hidden>' +
            '<label class="sf-ltr-field">' +
              '<span>Tenant Full Name *</span>' +
              '<input type="text" id="sf-ltr-new-guest-name" name="new_guest_name">' +
            '</label>' +
            '<label class="sf-ltr-field">' +
              '<span>Tenant Phone *</span>' +
              '<input type="tel" id="sf-ltr-new-guest-phone" name="new_guest_phone">' +
            '</label>' +
            '<label class="sf-ltr-field">' +
              '<span>Email</span>' +
              '<input type="email" name="new_guest_email">' +
            '</label>' +
            '<label class="sf-ltr-field">' +
              '<span>Nationality</span>' +
              '<input type="text" name="new_guest_nationality">' +
            '</label>' +
            '<label class="sf-ltr-field">' +
              '<span>Document Type</span>' +
              '<input type="text" name="new_guest_document_type" placeholder="National ID, Passport...">' +
            '</label>' +
            '<label class="sf-ltr-field">' +
              '<span>Document Number</span>' +
              '<input type="text" name="new_guest_document_number">' +
            '</label>' +
            '<label class="sf-ltr-field sf-ltr-field-full">' +
              '<span>Tenant Notes</span>' +
              '<textarea name="new_guest_notes" rows="2"></textarea>' +
            '</label>' +
          '</div>'
      );

    var html =
      '<form id="sf-ltr-contract-form" class="sf-ltr-form">' +
        '<div class="sf-ltr-form-grid">' +

          '<label class="sf-ltr-field">' +
            '<span>Contract Number</span>' +
            '<input type="text" name="contract_number" value="' +
              escapeHtml(c.contract_number || '') + '">' +
          '</label>' +

          '<label class="sf-ltr-field">' +
            '<span>Property *</span>' +
            '<select name="property_id" required>' +
              '<option value="">Select Property</option>' +
              propertyOptions +
            '</select>' +
          '</label>' +

          tenantSection +

          '<label class="sf-ltr-field">' +
            '<span>Contract Status *</span>' +
            '<select name="contract_status" required>' +
              optionList(
                ['Draft', 'Active', 'Expired', 'Terminated'],
                c.contract_status || 'Draft'
              ) +
            '</select>' +
          '</label>' +

          '<label class="sf-ltr-field">' +
            '<span>Signing Date</span>' +
            '<input type="date" name="signing_date" value="' +
              escapeHtml(c.signing_date || '') + '">' +
          '</label>' +

          '<label class="sf-ltr-field">' +
            '<span>Start Date *</span>' +
            '<input type="date" id="sf-ltr-form-start" name="contract_start_date" value="' +
              escapeHtml(c.contract_start_date || '') + '" required>' +
          '</label>' +

          '<label class="sf-ltr-field">' +
            '<span>End Date</span>' +
            '<input type="date" id="sf-ltr-form-end" name="contract_end_date" value="' +
              escapeHtml(c.contract_end_date || '') + '">' +
          '</label>' +

          '<label class="sf-ltr-field">' +
            '<span>Rent Amount *</span>' +
            '<input type="number" name="rent_amount" min="0" step="0.01" value="' +
              escapeHtml(c.rent_amount || 0) + '" required>' +
          '</label>' +

          '<label class="sf-ltr-field">' +
            '<span>Security Deposit</span>' +
            '<input type="number" name="security_deposit" min="0" step="0.01" value="' +
              escapeHtml(c.security_deposit || 0) + '">' +
          '</label>' +

          '<label class="sf-ltr-field">' +
            '<span>Currency</span>' +
            '<select name="currency">' +
              optionList(
                ['EGP', 'USD', 'EUR', 'GBP', 'SAR', 'AED'],
                c.currency || 'EGP'
              ) +
            '</select>' +
          '</label>' +

          '<label class="sf-ltr-field">' +
            '<span>Rent Frequency *</span>' +
            '<select id="sf-ltr-form-frequency" name="rent_frequency" required>' +
              optionList(
                ['Monthly', 'Quarterly', 'Semiannual', 'Annual', 'Custom'],
                c.rent_frequency || 'Monthly'
              ) +
            '</select>' +
          '</label>' +

          '<label class="sf-ltr-field" id="sf-ltr-custom-frequency-wrap" hidden>' +
            '<span>Custom Frequency (Days)</span>' +
            '<input type="number" id="sf-ltr-form-custom-days" name="custom_frequency_days" min="1" value="' +
              escapeHtml(c.custom_frequency_days || '') + '">' +
          '</label>' +

          '<label class="sf-ltr-field">' +
            '<span>First Due Date</span>' +
            '<input type="date" id="sf-ltr-form-first-due" name="first_due_date" value="' +
              escapeHtml(c.first_due_date || '') + '">' +
          '</label>' +

          '<label class="sf-ltr-field">' +
            '<span>Due Day</span>' +
            '<input type="number" name="due_day" min="1" max="31" value="' +
              escapeHtml(c.due_day || '') + '">' +
          '</label>' +

          '<label class="sf-ltr-field">' +
            '<span>Grace Period (Days)</span>' +
            '<input type="number" name="grace_period_days" min="0" value="' +
              escapeHtml(c.grace_period_days || 0) + '">' +
          '</label>' +

          '<label class="sf-ltr-field">' +
            '<span>Payment Method</span>' +
            '<input type="text" name="payment_method" value="' +
              escapeHtml(c.payment_method || '') + '">' +
          '</label>' +

          '<label class="sf-ltr-field">' +
            '<span>Occupants Count</span>' +
            '<input type="number" name="occupants_count" min="1" value="' +
              escapeHtml(c.occupants_count || 1) + '">' +
          '</label>' +

          '<label class="sf-ltr-field sf-ltr-field-full">' +
            '<span>Included Utilities</span>' +
            '<input type="text" name="included_utilities" value="' +
              escapeHtml(c.included_utilities || '') + '">' +
          '</label>' +

          '<label class="sf-ltr-field sf-ltr-field-full">' +
            '<span>Contract Terms</span>' +
            '<textarea name="contract_terms" rows="3">' +
              escapeHtml(c.contract_terms || '') +
            '</textarea>' +
          '</label>' +

          '<label class="sf-ltr-field sf-ltr-field-full">' +
            '<span>Internal Notes</span>' +
            '<textarea name="internal_notes" rows="3">' +
              escapeHtml(c.internal_notes || '') +
            '</textarea>' +
          '</label>' +

        '</div>' +

        '<div class="sf-ltr-form-actions">' +
          '<button type="button" id="sf-ltr-form-cancel" class="sf-ltr-btn sf-ltr-btn-secondary" data-close-modal>Cancel</button>' +
          '<button type="submit" id="sf-ltr-form-submit" class="sf-ltr-btn sf-ltr-btn-primary">' +
            (isEdit ? 'Save Changes' : 'Create Contract') +
          '</button>' +
        '</div>' +
      '</form>';

    openModal(isEdit ? 'Edit Contract' : 'New Contract', html);

    bindContractForm(contract);
  }

  // =========================================
  // CONTRACT FORM EVENTS
  // =========================================

  function toggleVisible(element, visible) {
    if (!element) return;

    element.hidden = !visible;
    element.style.display = visible ? '' : 'none';
  }

  function setTenantMode(mode) {
    var existingWrap = $('#sf-ltr-existing-tenant-wrap');
    var newWrap = $('#sf-ltr-new-tenant-wrap');
    var guestSelect = $('#sf-ltr-form-guest');

    var isNew = mode === 'new';

    toggleVisible(existingWrap, !isNew);
    toggleVisible(newWrap, isNew);

    if (guestSelect) {
      guestSelect.disabled = isNew;
      guestSelect.required = !isNew;
    }

    var newInputs = newWrap
      ? newWrap.querySelectorAll('input, select, textarea')
      : [];

    Array.prototype.forEach.call(newInputs, function (input) {
      input.disabled = !isNew;

      if (
        input.id === 'sf-ltr-new-guest-name' ||
        input.id === 'sf-ltr-new-guest-phone'
      ) {
        input.required = isNew;
      }
    });
  }

  function setFrequencyMode(frequency) {
    var wrap = $('#sf-ltr-custom-frequency-wrap');
    var input = $('#sf-ltr-form-custom-days');

    var isCustom = frequency === 'Custom';

    toggleVisible(wrap, isCustom);

    if (input) {
      input.disabled = !isCustom;
      input.required = isCustom;
    }
  }

  function bindContractForm(contract) {
    var form = $('#sf-ltr-contract-form');
    if (!form) return;

    var tenantMode = $('#sf-ltr-tenant-mode');
    var frequency = $('#sf-ltr-form-frequency');
    var startInput = $('#sf-ltr-form-start');
    var firstDueInput = $('#sf-ltr-form-first-due');
    var endInput = $('#sf-ltr-form-end');

   if (tenantMode) {
  tenantMode.addEventListener('change', function () {
    setTenantMode(tenantMode.value);
  });
}

var guestSelect = $('#sf-ltr-form-guest');

if (guestSelect) {
  guestSelect.addEventListener('change', function () {
    if (guestSelect.value !== '__add_new_guest__') return;

    guestSelect.value = '';

    if (tenantMode) {
      tenantMode.value = 'new';
    }

    setTenantMode('new');
  });
}

    if (frequency) {
      frequency.addEventListener('change', function () {
        setFrequencyMode(frequency.value);
      });
    }

    if (startInput) {
      startInput.addEventListener('change', function () {
        if (firstDueInput && !firstDueInput.value) {
          firstDueInput.value = startInput.value;
        }

        if (endInput) endInput.min = startInput.value;
        if (firstDueInput) firstDueInput.min = startInput.value;
      });
    }

    if (endInput && firstDueInput) {
      endInput.addEventListener('change', function () {
        if (endInput.value) {
          firstDueInput.max = endInput.value;
        } else {
          firstDueInput.removeAttribute('max');
        }
      });
    }

    // Set the correct initial state.
    setTenantMode(tenantMode ? tenantMode.value : 'existing');
    setFrequencyMode(frequency ? frequency.value : 'Monthly');

    form.addEventListener('submit', function (event) {
      handleContractSubmit(event, contract);
    });
  }

  function getFormValue(form, name) {
    if (name === 'tenant_mode') {
      var tenantMode = $('#sf-ltr-tenant-mode');
      return tenantMode
        ? String(tenantMode.value || '').trim()
        : '';
    }

    var field = form.elements.namedItem(name);

    if (!field) {
      field = form.querySelector('[name="' + name + '"]');
    }

    return field ? String(field.value || '').trim() : '';
  }

  function validateContractForm(form, existingContract) {
    var propertyId = getFormValue(form, 'property_id');
    var status = getFormValue(form, 'contract_status');
    var startDate = getFormValue(form, 'contract_start_date');
    var endDate = getFormValue(form, 'contract_end_date');
    var firstDueDate = getFormValue(form, 'first_due_date');
    var rentAmount = Number(getFormValue(form, 'rent_amount'));
    var deposit = Number(getFormValue(form, 'security_deposit') || 0);
    var gracePeriod = Number(getFormValue(form, 'grace_period_days') || 0);
    var occupants = Number(getFormValue(form, 'occupants_count') || 1);
    var frequency = getFormValue(form, 'rent_frequency');
    var customDays = Number(
      getFormValue(form, 'custom_frequency_days') || 0
    );

    var property = propertyMap[propertyId];

    if (!property) {
      throw new Error('Please select a property.');
    }

    var propertyUnchanged =
      existingContract && existingContract.property_id === propertyId;

    if (property.status !== 'Active' && !propertyUnchanged) {
      throw new Error(
        'This property is not Active and cannot receive a new contract.'
      );
    }

    if (!startDate) {
      throw new Error('Contract start date is required.');
    }

    if (endDate && endDate < startDate) {
      throw new Error('Contract end date cannot be before start date.');
    }

    if (!rentAmount || rentAmount <= 0 || !Number.isFinite(rentAmount)) {
      throw new Error('Rent amount must be greater than zero.');
    }

    if (!Number.isFinite(deposit) || deposit < 0) {
      throw new Error('Security deposit cannot be negative.');
    }

    if (!Number.isInteger(gracePeriod) || gracePeriod < 0) {
      throw new Error('Grace period must be zero or more whole days.');
    }

    if (!Number.isInteger(occupants) || occupants < 1) {
      throw new Error('Number of occupants must be at least 1.');
    }

    if (frequency === 'Custom') {
      if (!Number.isInteger(customDays) || customDays < 1) {
        throw new Error(
          'Custom collection frequency must be at least one day.'
        );
      }
    }

    if (firstDueDate) {
      if (firstDueDate < startDate) {
        throw new Error(
          'First due date cannot be before the contract start date.'
        );
      }

      if (endDate && firstDueDate > endDate) {
        throw new Error(
          'First due date cannot be after the contract end date.'
        );
      }
    }

    var tenantMode = getFormValue(form, 'tenant_mode');

    if (tenantMode === 'new') {
      if (!getFormValue(form, 'new_guest_name')) {
        throw new Error('Tenant full name is required.');
      }

      if (!getFormValue(form, 'new_guest_phone')) {
        throw new Error('Tenant phone number is required.');
      }
    } else if (!getFormValue(form, 'guest_id')) {
      throw new Error('Please select an existing tenant.');
    }

    if (status === 'Active' && !companyId) {
      throw new Error('Unable to verify the property company.');
    }
  }

  // =========================================
  // CREATE OR SELECT TENANT
  // =========================================

  
async function getOrCreateTenant(form) {

    var mode = getFormValue(form, 'tenant_mode');

    if (mode !== 'new') {
      var guestId = getFormValue(form, 'guest_id');
      var existingGuest = guestMap[guestId];

      if (!existingGuest) {
        throw new Error('The selected tenant could not be found.');
      }

      return guestId;
    }

    var phone = getFormValue(form, 'new_guest_phone');

    // Prevent accidental duplicate tenant creation by phone.
    var normalizedPhone = phone.replace(/[\s()-]/g, '');

    var duplicate = guests.find(function (guest) {
      return String(guest.phone || '').replace(/[\s()-]/g, '') === normalizedPhone;
    });

    if (duplicate) {
      throw new Error(
        'A tenant with this phone number already exists. ' +
        'Select the existing tenant instead.'
      );
    }

    var guestData = {
      company_id: companyId,
      full_name: getFormValue(form, 'new_guest_name'),
      phone: phone,
      email: getFormValue(form, 'new_guest_email') || null,
      nationality: getFormValue(form, 'new_guest_nationality') || null,
      document_type:
        getFormValue(form, 'new_guest_document_type') || null,
      document_number:
        getFormValue(form, 'new_guest_document_number') || null,
      notes: getFormValue(form, 'new_guest_notes') || null
    };

    var result = await db
      .from('guests')
      .insert(guestData)
      .select('id, full_name, phone, email, nationality')
      .single();

    if (result.error) throw result.error;

    var newGuest = result.data;

    guests.push(newGuest);
    guestMap[newGuest.id] = newGuest;

    return newGuest.id;
  }

  // =========================================
  // SAVE CONTRACT (CREATE OR UPDATE)
  // =========================================

  async function handleContractSubmit(event, existingContract) {
    event.preventDefault();

    var form = event.currentTarget;
    var submitButton = $('#sf-ltr-form-submit');

    if (!form || !submitButton || submitButton.disabled) return;

    if (!form.reportValidity()) return;

    var originalLabel = submitButton.textContent;

    submitButton.disabled = true;
    submitButton.textContent = 'Saving...';

    try {
      validateContractForm(form, existingContract);

      var propertyId = getFormValue(form, 'property_id');
      var contractStatus = getFormValue(form, 'contract_status');

      var guestId = await getOrCreateTenant(form);
      var frequency = getFormValue(form, 'rent_frequency');

      var dueDay = getFormValue(form, 'due_day');

      var contractData = {
        property_id: propertyId,
        guest_id: guestId,

        contract_number:
          getFormValue(form, 'contract_number') || null,

        contract_start_date:
          getFormValue(form, 'contract_start_date'),

        contract_end_date:
          getFormValue(form, 'contract_end_date') || null,

        signing_date:
          getFormValue(form, 'signing_date') || null,

        rent_amount:
          Number(getFormValue(form, 'rent_amount')),

        security_deposit:
          Number(getFormValue(form, 'security_deposit') || 0),

        currency:
          getFormValue(form, 'currency') || 'EGP',

        rent_frequency: frequency,

        custom_frequency_days:
          frequency === 'Custom'
            ? Number(getFormValue(form, 'custom_frequency_days'))
            : null,

        first_due_date:
          getFormValue(form, 'first_due_date') || null,

        due_day: dueDay ? Number(dueDay) : null,

        grace_period_days:
          Number(getFormValue(form, 'grace_period_days') || 0),

        payment_method:
          getFormValue(form, 'payment_method') || null,

        contract_status: contractStatus,

        occupants_count:
          Number(getFormValue(form, 'occupants_count') || 1),

        included_utilities:
          getFormValue(form, 'included_utilities') || null,

        contract_terms:
          getFormValue(form, 'contract_terms') || null,

        internal_notes:
          getFormValue(form, 'internal_notes') || null
      };

      var saveResult;
      var wasActive = Boolean(
        existingContract && existingContract.contract_status === 'Active'
      );

      // Database trigger validates property/guest company,
      // Active property status and overlapping Active contracts.
      if (existingContract) {
        saveResult = await db
          .from('long_term_contracts')
          .update(contractData)
          .eq('id', existingContract.id)
          .eq('company_id', companyId)
          .select('*')
          .single();
      } else {
        contractData.company_id = companyId;
        contractData.created_by = currentUserId;

        saveResult = await db
          .from('long_term_contracts')
          .insert(contractData)
          .select('*')
          .single();
      }

      if (saveResult.error) throw saveResult.error;

      var savedContract = saveResult.data;

      closeModal();

      var scheduleError = null;

      // Generate the rent schedule when a contract becomes Active
      // (new Active contract, or a Draft that was just activated).
      var shouldGenerateSchedule = contractStatus === 'Active' && !wasActive;

      if (shouldGenerateSchedule) {
        var scheduleResult = await db.rpc(
          'stayflow_generate_rent_schedule',
          {
            p_contract_id: savedContract.id
          }
        );

        if (scheduleResult.error) {
          scheduleError = scheduleResult.error;

          console.error(
            'Rent schedule generation error:',
            scheduleResult.error
          );
        }
      }

      await loadAllData();

      if (scheduleError) {
        showNotice(
          'Contract saved successfully, but the rent schedule could not be generated: ' +
          scheduleError.message,
          'error'
        );
      } else if (existingContract) {
        showNotice(
          shouldGenerateSchedule
            ? 'Contract updated and rent schedule generated successfully.'
            : 'Contract updated successfully.',
          'success'
        );
      } else if (contractStatus === 'Active') {
        showNotice(
          'Contract created and rent schedule generated successfully.',
          'success'
        );
      } else {
        showNotice(
          'Contract created successfully.',
          'success'
        );
      }

    } catch (error) {
console.error('StayFlow contract save error:', {
  message: error.message,
  details: error.details,
  hint: error.hint,
  code: error.code
});
      showNotice(
        error && error.message
          ? error.message
          : 'Unable to save the contract.',
        'error'
      );

      submitButton.disabled = false;
      submitButton.textContent = originalLabel;
    }
  }

  // =========================================
  // RENDER
  // =========================================

  function renderAll() {
    renderStats();
    renderDueCenter();

    renderContracts(
      $('#sf-ltr-contract-search')
        ? $('#sf-ltr-contract-search').value
        : ''
    );

    renderPayments(
      $('#sf-ltr-payment-search')
        ? $('#sf-ltr-payment-search').value
        : ''
    );

    renderDocuments();
  }

  // =========================================
  // INITIALIZATION
  // =========================================

  async function init() {
    try {
      setLoadingMessage(
        '#sf-ltr-contract-rows',
        'Loading rental contracts...',
        8
      );

      setLoadingMessage(
        '#sf-ltr-payment-rows',
        'Loading rent payments...',
        10
      );

      setLoadingMessage(
        '#sf-ltr-document-rows',
        'Loading rental documents...',
        6
      );

      initTabs();
      initSearch();
      initModal();
      initPaymentActions();
      initContractActions();

      if (!window.StayFlowReady) {
        throw new Error(
          'StayFlow authentication is not available.'
        );
      }

      await window.StayFlowReady;

      db = window.StayFlowSupabase;

      if (!db) {
        throw new Error(
          'StayFlow Supabase client is not available.'
        );
      }

      var userResult = await db.auth.getUser();

      if (userResult.error) throw userResult.error;

      var user = userResult.data && userResult.data.user;

      if (!user) {
        throw new Error('No authenticated user was found.');
      }

      currentUserId = user.id;

      var profileResult = await db
        .from('profiles')
        .select('company_id, role, is_active')
        .eq('id', user.id)
        .maybeSingle();

      if (profileResult.error) throw profileResult.error;

      var profile = profileResult.data;

      if (
        !profile ||
        !profile.company_id ||
        !profile.is_active
      ) {
        throw new Error(
          'Your active company profile could not be verified.'
        );
      }

      if (
        ['owner', 'admin', 'employee'].indexOf(profile.role) === -1
      ) {
        throw new Error(
          'You do not have permission to access this module.'
        );
      }

      companyId = profile.company_id;

      await loadAllData();

      console.log(
        'StayFlow Long-Term Rentals initialized successfully.',
        {
          contracts: contracts.length,
          payments: payments.length,
          documents: documents.length,
          properties: properties.length,
          guests: guests.length
        }
      );

    } catch (error) {
      console.error(
        'StayFlow Long-Term Rentals error:',
        error
      );

      setErrorMessage(
        '#sf-ltr-contract-rows',
        'Unable to load rental contracts. Check the console for details.',
        8
      );

      setErrorMessage(
        '#sf-ltr-payment-rows',
        'Unable to load rent payments.',
        10
      );

      setErrorMessage(
        '#sf-ltr-document-rows',
        'Unable to load rental documents.',
        6
      );

      showNotice(
        error && error.message
          ? error.message
          : 'Unable to initialize Long-Term Rentals.',
        'error'
      );
    }
  }

  init();

})();
