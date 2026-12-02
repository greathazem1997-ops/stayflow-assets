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

  var $ = function (selector) {
    return root.querySelector(selector);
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

  function todayString() {function addDays(dateString, days) {
  var date = new Date(dateString + 'T00:00:00');

  date.setDate(date.getDate() + days);

  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')
  ].join('-');
}
    var d = new Date();

    return [
      d.getFullYear(),
      String(d.getMonth() + 1).padStart(2, '0'),
      String(d.getDate()).padStart(2, '0')
    ].join('-');
  }

  function formatDate(value) {
    if (!value) return '—';

    var parts = String(value).substring(0, 10).split('-');

    if (parts.length !== 3) return escapeHtml(value);

    return parts[2] + '/' + parts[1] + '/' + parts[0];
  }

  function formatNumber(value) {
    return Number(value || 0).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
  }

  function formatMoneyGroups(items, amountGetter) {
    var totals = {};

    items.forEach(function (item) {
      var currency = item.currency || 'EGP';
      totals[currency] = (totals[currency] || 0) + amountGetter(item);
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

  function showNotice(message, type) {
    var notice = $('#sf-ltr-notice');

    if (!notice) {
      console.log('StayFlow Rentals:', message);
      return;
    }

    notice.textContent = message;
    notice.className = 'sf-ltr-notice sf-ltr-notice-' + (type || 'info');
    notice.classList.add('is-visible');

    window.setTimeout(function () {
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
    var searches = [
      {
        input: '#sf-ltr-contract-search',
        rows: '#sf-ltr-contract-rows'
      },
      {
        input: '#sf-ltr-payment-search',
        rows: '#sf-ltr-payment-rows'
      }
    ];

    searches.forEach(function (item) {
      var input = $(item.input);
      var tbody = $(item.rows);

      if (!input || !tbody) return;

      input.addEventListener('input', function () {
        var query = input.value.trim().toLowerCase();

        Array.prototype.forEach.call(tbody.querySelectorAll('tr'), function (row) {
          row.style.display = row.textContent.toLowerCase().indexOf(query) !== -1
            ? ''
            : 'none';
        });
      });
    });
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

  async function loadPayments() {
    var result = await db
      .from('rent_payments')
      .select(
        'id, company_id, contract_id, period_start, period_end, ' +
        'due_date, amount_due, amount_paid, currency, payment_status, ' +
        'payment_date, payment_method, receipt_number, created_at'
      )
      .eq('company_id', companyId)
      .order('due_date', { ascending: true });

    if (result.error) throw result.error;

    payments = result.data || [];
  }

  async function loadPaymentTransactions() {
    var result = await db
      .from('rent_payment_transactions')
      .select(
        'id, company_id, rent_payment_id, amount, payment_date, ' +
        'payment_method, receipt_number, receipt_url, notes, ' +
        'received_by, created_at'
      )
      .eq('company_id', companyId)
      .order('payment_date', { ascending: false })
      .order('created_at', { ascending: false });

    if (result.error) throw result.error;

    transactions = result.data || [];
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
    var activeContracts = contracts.filter(function (contract) {
      return contract.contract_status === 'Active';
    });

    var duePayments = payments.filter(function (payment) {
      return payment.payment_status === 'Due' ||
        payment.payment_status === 'Partially Paid';
    });

    var overduePayments = payments.filter(function (payment) {
      return payment.payment_status === 'Overdue';
    });

    var totalDeposits = activeContracts.reduce(function (total, contract) {
      return total + Number(contract.security_deposit || 0);
    }, 0);

    setText('sf-ltr-stat-active', activeContracts.length);
    setText('sf-ltr-stat-due', duePayments.length);
    setText('sf-ltr-stat-overdue', overduePayments.length);
    setText('sf-ltr-stat-deposits', formatMoneyGroups(totalDeposits));
  }

  function renderDueCenter() {
    var today = todayString();

    var overdue = payments.filter(function (payment) {
      return payment.payment_status === 'Overdue';
    });

    var dueToday = payments.filter(function (payment) {
      return payment.due_date === today &&
        payment.payment_status !== 'Paid' &&
        payment.payment_status !== 'Cancelled';
    });

    var upcoming = payments.filter(function (payment) {
      return payment.due_date > today &&
        payment.payment_status !== 'Paid' &&
        payment.payment_status !== 'Cancelled';
    }).sort(function (a, b) {
      return a.due_date.localeCompare(b.due_date);
    });

    setText('sf-ltr-overdue-count', overdue.length);
    setText('sf-ltr-overdue-amount', formatMoneyGroups(
      overdue.reduce(function (sum, payment) {
        return sum + getBalance(payment);
      }, 0)
    ));

    setText('sf-ltr-today-count', dueToday.length);
    setText('sf-ltr-today-amount', formatMoneyGroups(
      dueToday.reduce(function (sum, payment) {
        return sum + getBalance(payment);
      }, 0)
    ));

    setText('sf-ltr-upcoming-count', upcoming.length);
    setText('sf-ltr-upcoming-amount', formatMoneyGroups(
      upcoming.reduce(function (sum, payment) {
        return sum + getBalance(payment);
      }, 0)
    ));

    renderDueList('sf-ltr-overdue-list', overdue);
    renderDueList('sf-ltr-today-list', dueToday);
    renderDueList('sf-ltr-upcoming-list', upcoming);

    var nextPayment = upcoming.length ? upcoming[0] : null;

    if (nextPayment) {
      setText('sf-ltr-next-due-date', formatDate(nextPayment.due_date));
      setText('sf-ltr-next-due-info',
        getContractLabel(nextPayment.contract_id) +
        ' · ' + formatMoneyGroups(getBalance(nextPayment))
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
      return '<div class="sf-ltr-due-item">' +
        '<div class="sf-ltr-due-item-main">' +
          '<strong>' + escapeHtml(getContractLabel(payment.contract_id)) + '</strong>' +
          '<span>' + escapeHtml(formatDate(payment.due_date)) + '</span>' +
        '</div>' +
        '<strong>' + escapeHtml(formatMoneyGroups(getBalance(payment))) + '</strong>' +
      '</div>';
    }).join('');
  }

  // =========================================
  // CONTRACTS TABLE
  // =========================================

  function renderContracts(searchTerm) {
    var element = document.getElementById('sf-ltr-contract-rows');
    if (!element) return;

    var term = String(searchTerm || '').toLowerCase();

    var filtered = contracts.filter(function (contract) {
      var property = propertyMap[contract.property_id];
      var guest = guestMap[contract.guest_id];

      var searchable = [
        contract.contract_number,
        property ? property.property_name : '',
        guest ? guest.full_name : '',
        contract.contract_status
      ].join(' ').toLowerCase();

      return searchable.indexOf(term) !== -1;
    });

    if (!filtered.length) {
      element.innerHTML =
        '<tr><td colspan="8" class="sf-ltr-empty">No contracts found</td></tr>';
      return;
    }

    element.innerHTML = filtered.map(function (contract) {
      var property = propertyMap[contract.property_id];
      var guest = guestMap[contract.guest_id];

      return '<tr>' +
        '<td>' + escapeHtml(contract.contract_number || '—') + '</td>' +
        '<td>' + escapeHtml(property ? property.property_name : '—') + '</td>' +
        '<td>' + escapeHtml(guest ? guest.full_name : '—') + '</td>' +
        '<td>' + escapeHtml(formatDate(contract.contract_start_date)) + '</td>' +
        '<td>' + escapeHtml(formatDate(contract.contract_end_date)) + '</td>' +
        '<td>' + escapeHtml(formatMoneyGroups(contract.rent_amount)) + '</td>' +
        '<td>' + statusBadge(contract.contract_status) + '</td>' +
        '<td>' + renderContractActions(contract) + '</td>' +
      '</tr>';
    }).join('');
  }

  function renderContractActions(contract) {
    return '<button type="button" class="sf-ltr-action sf-ltr-edit-contract" data-id="' +
      escapeHtml(contract.id) + '">View / Edit</button>';
  }

  // =========================================
  // PAYMENTS TABLE
  // =========================================

  function renderPayments(searchTerm) {
    var element = document.getElementById('sf-ltr-payment-rows');
    if (!element) return;

    var term = String(searchTerm || '').toLowerCase();

    var filtered = payments.filter(function (payment) {
      var contract = contractMap[payment.contract_id];
      var property = contract ? propertyMap[contract.property_id] : null;
      var guest = contract ? guestMap[contract.guest_id] : null;

      var searchable = [
        contract ? contract.contract_number : '',
        property ? property.property_name : '',
        guest ? guest.full_name : '',
        payment.payment_status,
        payment.payment_method,
        payment.receipt_number
      ].join(' ').toLowerCase();

      return searchable.indexOf(term) !== -1;
    });

    if (!filtered.length) {
      element.innerHTML =
        '<tr><td colspan="8" class="sf-ltr-empty">No payments found</td></tr>';
      return;
    }

    element.innerHTML = filtered.map(function (payment) {
      var contract = contractMap[payment.contract_id];
      var guest = contract ? guestMap[contract.guest_id] : null;

      return '<tr>' +
        '<td>' + escapeHtml(contract ? contract.contract_number || '—' : '—') + '</td>' +
        '<td>' + escapeHtml(guest ? guest.full_name : '—') + '</td>' +
        '<td>' + escapeHtml(formatDate(payment.due_date)) + '</td>' +
        '<td>' + escapeHtml(formatMoneyGroups(payment.amount_due)) + '</td>' +
        '<td>' + escapeHtml(formatMoneyGroups(payment.amount_paid)) + '</td>' +
        '<td>' + escapeHtml(formatMoneyGroups(getBalance(payment))) + '</td>' +
        '<td>' + statusBadge(payment.payment_status) + '</td>' +
        '<td>' + renderPaymentAction(payment) + '</td>' +
      '</tr>';
    }).join('');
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
          '<strong>' + escapeHtml(formatMoneyGroups(balance)) + '</strong>' +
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

    var latestResult = await db
      .from('rent_payments')
      .select('id, amount_due, amount_paid, currency')
      .eq('id', payment.id)
      .eq('company_id', companyId)
      .single();

    if (latestResult.error) {
      showNotice(latestResult.error.message, 'error');
      return;
    }

    var latestBalance =
      Number(latestResult.data.amount_due || 0) -
      Number(latestResult.data.amount_paid || 0);

    if (amount > latestBalance) {
      showNotice('The outstanding balance has changed. Refresh and try again.', 'error');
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

    if (result.error) {
      showNotice(result.error.message, 'error');
      return;
    }

    closeModal();
    await loadAllData();
    showNotice('Payment recorded successfully.', 'success');
  }

  function initPaymentActions() {
    var element = document.getElementById('sf-ltr-payment-rows');
    if (!element) return;

    element.addEventListener('click', function (event) {
      var button = event.target.closest('.sf-ltr-record-payment');
      if (!button) return;

      var paymentId = button.getAttribute('data-id');

      var payment = payments.find(function (item) {
        return item.id === paymentId;
      });

      if (!payment) return;

      renderRecordPaymentForm(payment);
    });
  }

  // =========================================
  // CONTRACT FORM
  // =========================================

  function renderContractForm(contract) {
    var isEdit = Boolean(contract);

    var selectedProperty = contract ? contract.property_id : '';
    var selectedGuest = contract ? contract.guest_id : '';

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

    var html =
      '<form id="sf-ltr-contract-form" class="sf-ltr-form">' +
        '<div class="sf-ltr-form-grid">' +

          '<label class="sf-ltr-field">' +
            '<span>Contract Number</span>' +
            '<input type="text" name="contract_number" value="' +
              escapeHtml(contract ? contract.contract_number || '' : '') + '">' +
          '</label>' +

          '<label class="sf-ltr-field">' +
            '<span>Property *</span>' +
            '<select name="property_id" required>' +
              '<option value="">Select Property</option>' +
              propertyOptions +
            '</select>' +
          '</label>' +

          '<label class="sf-ltr-field">' +
            '<span>Guest *</span>' +
            '<select name="guest_id" required>' +
              '<option value="">Select Guest</option>' +
              guestOptions +
            '</select>' +
          '</label>' +

          '<label class="sf-ltr-field">' +
            '<span>Contract Status *</span>' +
            '<select name="contract_status" required>' +
              ['Draft', 'Active', 'Expired', 'Terminated'].map(function (status) {
                return '<option value="' + status + '"' +
                  ((contract ? contract.contract_status : 'Draft') === status ? ' selected' : '') +
                  '>' + status + '</option>';
              }).join('') +
            '</select>' +
          '</label>' +

          '<label class="sf-ltr-field">' +
            '<span>Start Date *</span>' +
            '<input type="date" name="contract_start_date" value="' +
              escapeHtml(contract ? contract.contract_start_date || '' : '') +
              '" required>' +
          '</label>' +

          '<label class="sf-ltr-field">' +
            '<span>End Date</span>' +
            '<input type="date" name="contract_end_date" value="' +
              escapeHtml(contract ? contract.contract_end_date || '' : '') + '">' +
          '</label>' +

          '<label class="sf-ltr-field">' +
            '<span>Rent Amount *</span>' +
            '<input type="number" name="rent_amount" min="0" step="0.01" value="' +
              escapeHtml(contract ? contract.rent_amount || 0 : 0) + '" required>' +
          '</label>' +

          '<label class="sf-ltr-field">' +
            '<span>Security Deposit</span>' +
            '<input type="number" name="security_deposit" min="0" step="0.01" value="' +
              escapeHtml(contract ? contract.security_deposit || 0 : 0) + '">' +
          '</label>' +

          '<label class="sf-ltr-field">' +
            '<span>Currency</span>' +
            '<select name="currency">' +
              ['EGP', 'USD', 'EUR', 'GBP', 'SAR', 'AED'].map(function (currency) {
                return '<option value="' + currency + '"' +
                  ((contract ? contract.currency : 'EGP') === currency ? ' selected' : '') +
                  '>' + currency + '</option>';
              }).join('') +
            '</select>' +
          '</label>' +

          '<label class="sf-ltr-field">' +
            '<span>Rent Frequency *</span>' +
            '<select name="rent_frequency" required>' +
              ['Monthly', 'Quarterly', 'Semiannual', 'Annual', 'Custom'].map(function (frequency) {
                return '<option value="' + frequency + '"' +
                  ((contract ? contract.rent_frequency : 'Monthly') === frequency ? ' selected' : '') +
                  '>' + frequency + '</option>';
              }).join('') +
            '</select>' +
          '</label>' +

          '<label class="sf-ltr-field">' +
            '<span>First Due Date</span>' +
            '<input type="date" name="first_due_date" value="' +
              escapeHtml(contract ? contract.first_due_date || '' : '') + '">' +
          '</label>' +

          '<label class="sf-ltr-field">' +
            '<span>Due Day</span>' +
            '<input type="number" name="due_day" min="1" max="31" value="' +
              escapeHtml(contract ? contract.due_day || '' : '') + '">' +
          '</label>' +

          '<label class="sf-ltr-field">' +
            '<span>Custom Frequency (Days)</span>' +
            '<input type="number" name="custom_frequency_days" min="1" value="' +
              escapeHtml(contract ? contract.custom_frequency_days || '' : '') + '">' +
          '</label>' +

          '<label class="sf-ltr-field">' +
            '<span>Grace Period (Days)</span>' +
            '<input type="number" name="grace_period_days" min="0" value="' +
              escapeHtml(contract ? contract.grace_period_days || 0 : 0) + '">' +
          '</label>' +

          '<label class="sf-ltr-field">' +
            '<span>Payment Method</span>' +
            '<input type="text" name="payment_method" value="' +
              escapeHtml(contract ? contract.payment_method || '' : '') + '">' +
          '</label>' +

          '<label class="sf-ltr-field">' +
            '<span>Occupants Count</span>' +
            '<input type="number" name="occupants_count" min="1" value="' +
              escapeHtml(contract ? contract.occupants_count || 1 : 1) + '">' +
          '</label>' +

          '<label class="sf-ltr-field sf-ltr-field-full">' +
            '<span>Included Utilities</span>' +
            '<input type="text" name="included_utilities" value="' +
              escapeHtml(contract ? contract.included_utilities || '' : '') + '">' +
          '</label>' +

          '<label class="sf-ltr-field sf-ltr-field-full">' +
            '<span>Contract Terms</span>' +
            '<textarea name="contract_terms" rows="3">' +
              escapeHtml(contract ? contract.contract_terms || '' : '') +
            '</textarea>' +
          '</label>' +

          '<label class="sf-ltr-field sf-ltr-field-full">' +
            '<span>Internal Notes</span>' +
            '<textarea name="internal_notes" rows="3">' +
              escapeHtml(contract ? contract.internal_notes || '' : '') +
            '</textarea>' +
          '</label>' +

        '</div>' +

        '<div class="sf-ltr-form-actions">' +
          '<button type="button" class="sf-ltr-btn sf-ltr-btn-secondary" data-close-modal>Cancel</button>' +
          '<button type="submit" class="sf-ltr-btn sf-ltr-btn-primary">' +
            (isEdit ? 'Save Changes' : 'Create Contract') +
          '</button>' +
        '</div>' +
      '</form>';

    openModal(isEdit ? 'Edit Contract' : 'New Contract', html);

    var form = document.getElementById('sf-ltr-contract-form');
    if (!form) return;

    form.addEventListener('submit', function (event) {
      handleContractSubmit(event, contract);
    });
  }
    // =========================================
  // CONTRACT FORM EVENTS
  // =========================================

  function setTenantMode(mode) {
    var existingWrap = $('#sf-ltr-existing-tenant-wrap');
    var newWrap = $('#sf-ltr-new-tenant-wrap');
    var guestSelect = $('#sf-ltr-form-guest');

    var isNew = mode === 'new';

    if (existingWrap) existingWrap.hidden = isNew;
    if (newWrap) newWrap.hidden = !isNew;

    if (guestSelect) {
      guestSelect.disabled = isNew;
      guestSelect.required = !isNew;
    }

    var newInputs = newWrap
      ? newWrap.querySelectorAll('input, select, textarea')
      : [];

    newInputs.forEach(function (input) {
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

    if (wrap) wrap.hidden = !isCustom;

    if (input) {
      input.disabled = !isCustom;
      input.required = isCustom;
    }
  }

  function bindContractForm() {
    var form = $('#sf-ltr-contract-form');
    if (!form) return;

    var tenantMode = $('#sf-ltr-tenant-mode');
    var frequency = $('#sf-ltr-form-frequency');
    var cancelButton = $('#sf-ltr-form-cancel');
    var startInput = $('#sf-ltr-form-start');
    var firstDueInput = $('#sf-ltr-form-first-due');
    var endInput = $('#sf-ltr-form-end');

    if (tenantMode) {
      tenantMode.addEventListener('change', function () {
        setTenantMode(tenantMode.value);
      });
    }

    if (frequency) {
      frequency.addEventListener('change', function () {
        setFrequencyMode(frequency.value);
      });
    }

    if (startInput && firstDueInput) {
      startInput.addEventListener('change', function () {
        if (!firstDueInput.value) {
          firstDueInput.value = startInput.value;
        }

        if (endInput) {
          endInput.min = startInput.value;
        }

        firstDueInput.min = startInput.value;
      });
    }

    if (endInput && startInput) {
      endInput.addEventListener('change', function () {
        if (endInput.value) {
          firstDueInput.max = endInput.value;
        } else {
          firstDueInput.removeAttribute('max');
        }
      });
    }

    if (cancelButton) {
      cancelButton.addEventListener('click', closeModal);
    }

    // Set the correct initial state.
    setTenantMode(tenantMode ? tenantMode.value : 'existing');
    setFrequencyMode(frequency ? frequency.value : 'Monthly');

    form.addEventListener('submit', handleContractSubmit);
  }

  function getFormValue(form, name) {
    // Read tenant mode directly by its element ID.
    // This prevents the new-tenant selection from being
    // misread as an empty value.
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

  function validateContractForm(form) {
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

    if (property.status !== 'Active') {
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
  // SAVE CONTRACT
  // =========================================

  async function handleContractSubmit(event) {
    event.preventDefault();

    var form = event.currentTarget;
    var submitButton = $('#sf-ltr-form-submit');

    if (!form || !submitButton || submitButton.disabled) return;

    if (!form.reportValidity()) return;

    submitButton.disabled = true;
    submitButton.textContent = 'Saving...';

    try {
      validateContractForm(form);

      var propertyId = getFormValue(form, 'property_id');
      var contractStatus = getFormValue(form, 'contract_status');

      var guestId = await getOrCreateTenant(form);
      var frequency = getFormValue(form, 'rent_frequency');

      var contractData = {
        company_id: companyId,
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
          getFormValue(form, 'internal_notes') || null,

        created_by: currentUserId
      };

      // Database trigger validates property/guest company,
      // Active property status and overlapping Active contracts.
      var insertResult = await db
        .from('long_term_contracts')
        .insert(contractData)
        .select('*')
        .single();

      if (insertResult.error) throw insertResult.error;

      var savedContract = insertResult.data;

      closeModal();

      var scheduleError = null;

      if (contractStatus === 'Active') {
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
      } else if (contractStatus === 'Active') {
        showNotice(
          'Contract created and rent schedule generated successfully.',
          'success'
        );
      } else {
        showNotice(
          'Draft contract created successfully.',
          'success'
        );
      }

    } catch (error) {
      console.error('StayFlow contract save error:', error);

      showNotice(
        error && error.message
          ? error.message
          : 'Unable to save the contract.',
        'error'
      );

      submitButton.disabled = false;
      submitButton.textContent = 'Save Contract';
    }
  }

  // =========================================
  // MODAL INITIALIZATION
  // =========================================

  function initModal() {
    var modal = $('#sf-ltr-modal');

    var closeButton = $('#sf-ltr-modal-close');

    var overlay = modal
      ? modal.querySelector('[data-close-modal]')
      : null;

    if (closeButton) {
      closeButton.addEventListener('click', closeModal);
    }

    if (overlay) {
      overlay.addEventListener('click', closeModal);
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
        9
      );

      setLoadingMessage(
        '#sf-ltr-payment-rows',
        'Loading rent payments...',
        9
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
        9
      );

      setErrorMessage(
        '#sf-ltr-payment-rows',
        'Unable to load rent payments.',
        9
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
