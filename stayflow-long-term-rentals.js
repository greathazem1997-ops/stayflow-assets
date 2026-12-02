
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

  function todayString() {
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

    var outstandingPayments = payments.filter(function (payment) {
      return (
        payment.payment_status !== 'Cancelled' &&
        getBalance(payment) > 0
      );
    });

    var overduePayments = payments.filter(function (payment) {
      return getPaymentStatus(payment) === 'Overdue';
    });

    var depositContracts = contracts.filter(function (contract) {
      return contract.contract_status !== 'Terminated';
    });

    var activeEl = $('#sf-ltr-stat-active');
    var dueEl = $('#sf-ltr-stat-due');
    var overdueEl = $('#sf-ltr-stat-overdue');
    var depositsEl = $('#sf-ltr-stat-deposits');

    if (activeEl) activeEl.textContent = activeContracts.length;

    if (dueEl) {
      dueEl.textContent = formatMoneyGroups(
        outstandingPayments,
        getBalance
      );
    }

    if (overdueEl) {
      overdueEl.textContent = overduePayments.length;
    }

    if (depositsEl) {
      depositsEl.textContent = formatMoneyGroups(
        depositContracts,
        function (contract) {
          return Number(contract.security_deposit || 0);
        }
      );
    }
  }

  // =========================================
  // RENT DUE CENTER
  // =========================================

  function renderDueList(selector, items, emptyMessage) {
    var container = $(selector);
    if (!container) return;

    if (!items.length) {
      container.innerHTML =
        '<div class="sf-ltr-due-empty">' +
        escapeHtml(emptyMessage) +
        '</div>';
      return;
    }

    container.innerHTML = items.map(function (payment) {
      var contract = contractMap[payment.contract_id];

      var tenantName = contract
        ? getGuestName(contract.guest_id)
        : '—';

      return (
        '<div class="sf-ltr-due-item">' +
          '<div class="sf-ltr-due-item-info">' +
            '<strong>' + escapeHtml(tenantName) + '</strong>' +
            '<span>' +
              escapeHtml(
                contract
                  ? getPropertyName(contract.property_id)
                  : getContractNumber({ id: payment.contract_id })
              ) +
            '</span>' +
          '</div>' +
          '<div class="sf-ltr-due-item-value">' +
            '<strong>' +
              escapeHtml(payment.currency || 'EGP') + ' ' +
              formatNumber(getBalance(payment)) +
            '</strong>' +
            '<span>' + formatDate(payment.due_date) + '</span>' +
          '</div>' +
        '</div>'
      );
    }).join('');
  }

  function renderDueCenter() {
    var today = todayString();

    var overdue = payments.filter(function (payment) {
      return getPaymentStatus(payment) === 'Overdue';
    });

    var dueToday = payments.filter(function (payment) {
      return getPaymentStatus(payment) === 'Due';
    });

    var upcoming = payments.filter(function (payment) {
      var dueDate = String(payment.due_date || '').substring(0, 10);

      return (
        getBalance(payment) > 0 &&
        payment.payment_status !== 'Cancelled' &&
        dueDate > today &&
        dueDate <= addDays(today, 7)
      );
    });

    var overdueCount = $('#sf-ltr-overdue-count');
    var overdueAmount = $('#sf-ltr-overdue-amount');
    var todayCount = $('#sf-ltr-today-count');
    var todayAmount = $('#sf-ltr-today-amount');
    var upcomingCount = $('#sf-ltr-upcoming-count');
    var upcomingAmount = $('#sf-ltr-upcoming-amount');

    if (overdueCount) overdueCount.textContent = overdue.length;
    if (todayCount) todayCount.textContent = dueToday.length;
    if (upcomingCount) upcomingCount.textContent = upcoming.length;

    if (overdueAmount) {
      overdueAmount.textContent = formatMoneyGroups(overdue, getBalance);
    }

    if (todayAmount) {
      todayAmount.textContent = formatMoneyGroups(dueToday, getBalance);
    }

    if (upcomingAmount) {
      upcomingAmount.textContent = formatMoneyGroups(upcoming, getBalance);
    }

    renderDueList(
      '#sf-ltr-overdue-list',
      overdue,
      'No overdue payments'
    );

    renderDueList(
      '#sf-ltr-today-list',
      dueToday,
      'No payments due today'
    );

    renderDueList(
      '#sf-ltr-upcoming-list',
      upcoming,
      'No upcoming payments'
    );

    var nextDueDate = $('#sf-ltr-next-due-date');
    var nextDueInfo = $('#sf-ltr-next-due-info');

    var nextPayments = payments.filter(function (payment) {
      return (
        getBalance(payment) > 0 &&
        payment.payment_status !== 'Cancelled' &&
        String(payment.due_date || '').substring(0, 10) >= today
      );
    });

    nextPayments.sort(function (a, b) {
      return String(a.due_date).localeCompare(String(b.due_date));
    });

    if (nextPayments.length) {
      var next = nextPayments[0];
      var contract = contractMap[next.contract_id];

      if (nextDueDate) {
        nextDueDate.textContent = formatDate(next.due_date);
      }

      if (nextDueInfo) {
        nextDueInfo.textContent =
          getGuestName(contract ? contract.guest_id : null) +
          ' · ' +
          (next.currency || 'EGP') + ' ' +
          formatNumber(getBalance(next));
      }
    } else {
      if (nextDueDate) nextDueDate.textContent = '--';
      if (nextDueInfo) {
        nextDueInfo.textContent = 'No upcoming payments';
      }
    }
  }

  // =========================================
  // CONTRACTS TABLE
  // =========================================

  function renderContracts(searchTerm) {
    var tbody = $('#sf-ltr-contract-rows');
    if (!tbody) return;

    var term = String(searchTerm || '').trim().toLowerCase();

    var filtered = contracts.filter(function (contract) {
      var tenant = getGuestName(contract.guest_id);
      var property = getPropertyName(contract.property_id);
      var number = getContractNumber(contract);

      var searchable = [
        tenant,
        property,
        number,
        contract.contract_status,
        contract.rent_frequency
      ].join(' ').toLowerCase();

      return searchable.indexOf(term) !== -1;
    });

    if (!filtered.length) {
      tbody.innerHTML =
        '<tr><td colspan="9" class="sf-ltr-empty">' +
        (term
          ? 'No matching contracts found.'
          : 'No rental contracts found yet.') +
        '</td></tr>';
      return;
    }

    tbody.innerHTML = filtered.map(function (contract) {
      return (
        '<tr>' +
          '<td><strong>' +
            escapeHtml(getContractNumber(contract)) +
          '</strong></td>' +
          '<td>' + escapeHtml(getGuestName(contract.guest_id)) + '</td>' +
          '<td>' + escapeHtml(getPropertyName(contract.property_id)) + '</td>' +
          '<td>' + formatDate(contract.contract_start_date) + '</td>' +
          '<td>' + formatDate(contract.contract_end_date) + '</td>' +
          '<td>' +
            escapeHtml(contract.currency || 'EGP') + ' ' +
            formatNumber(contract.rent_amount) +
          '</td>' +
          '<td>' + escapeHtml(contract.rent_frequency || '—') + '</td>' +
          '<td>' + statusBadge(contract.contract_status) + '</td>' +
          '<td>—</td>' +
        '</tr>'
      );
    }).join('');
  }

  // =========================================
  // RENT PAYMENTS TABLE
  // =========================================

  function renderPaymentAction(payment) {
    var balance = getBalance(payment);

    if (
      payment.payment_status === 'Cancelled' ||
      balance <= 0
    ) {
      return '—';
    }

    return (
      '<button type="button" ' +
        'class="sf-ltr-primary-btn sf-ltr-record-payment" ' +
        'data-payment-id="' + escapeHtml(payment.id) + '">' +
        'Record Payment' +
      '</button>'
    );
  }

  function renderPayments(searchTerm) {
    var tbody = $('#sf-ltr-payment-rows');
    if (!tbody) return;

    var term = String(searchTerm || '').trim().toLowerCase();

    var filtered = payments.filter(function (payment) {
      var contract = contractMap[payment.contract_id];

      var tenant = contract
        ? getGuestName(contract.guest_id)
        : '';

      var number = contract
        ? getContractNumber(contract)
        : '';

      return (
        [
          tenant,
          number,
          payment.payment_status,
          payment.receipt_number
        ]
          .join(' ')
          .toLowerCase()
          .indexOf(term) !== -1
      );
    });

    if (!filtered.length) {
      tbody.innerHTML =
        '<tr><td colspan="9" class="sf-ltr-empty">' +
        (term
          ? 'No matching payments found.'
          : 'No rent payment records found yet.') +
        '</td></tr>';
      return;
    }

    tbody.innerHTML = filtered.map(function (payment) {
      var contract = contractMap[payment.contract_id];
      var balance = getBalance(payment);
      var currency = payment.currency || 'EGP';

      var period = '—';

      if (payment.period_start || payment.period_end) {
        period =
          formatDate(payment.period_start) +
          ' - ' +
          formatDate(payment.period_end);
      }

      return (
        '<tr>' +
          '<td>' +
            escapeHtml(contract ? getGuestName(contract.guest_id) : '—') +
          '</td>' +
          '<td>' +
            escapeHtml(contract ? getContractNumber(contract) : '—') +
          '</td>' +
          '<td>' + period + '</td>' +
          '<td>' + formatDate(payment.due_date) + '</td>' +
          '<td>' +
            escapeHtml(currency) + ' ' +
            formatNumber(payment.amount_due) +
          '</td>' +
          '<td>' +
            escapeHtml(currency) + ' ' +
            formatNumber(payment.amount_paid) +
          '</td>' +
          '<td>' +
            escapeHtml(currency) + ' ' +
            formatNumber(balance) +
          '</td>' +
          '<td>' + statusBadge(getPaymentStatus(payment)) + '</td>' +
          '<td>' + renderPaymentAction(payment) + '</td>' +
        '</tr>'
      );
    }).join('');
  }

  // =========================================
  // RECORD RENT PAYMENT
  // =========================================

  function renderRecordPaymentForm(payment) {
    if (!payment) return;

    var balance = getBalance(payment);
    var currency = payment.currency || 'EGP';

    if (payment.payment_status === 'Cancelled' || balance <= 0) {
      showNotice('This payment has no outstanding balance.', 'error');
      return;
    }

    injectFormStyles();

    var title = $('#sf-ltr-modal-title');
    var body = $('#sf-ltr-modal-body');

    if (!body) {
      showNotice('Payment form container was not found.', 'error');
      return;
    }

    if (title) title.textContent = 'Record Rent Payment';

    body.innerHTML = `
      <form id="sf-ltr-record-payment-form" class="sf-ltr-form">
        <div class="sf-ltr-form-grid">

          <div class="sf-ltr-form-field full">
            <label>Outstanding Balance</label>
            <input
              type="text"
              value="${escapeHtml(currency)} ${formatNumber(balance)}"
              disabled>
          </div>

          <div class="sf-ltr-form-field">
            <label for="sf-ltr-payment-amount">Payment Amount *</label>
            <input
              id="sf-ltr-payment-amount"
              name="amount"
              type="number"
              min="0.01"
              max="${balance}"
              step="0.01"
              required>
          </div>

          <div class="sf-ltr-form-field">
            <label for="sf-ltr-payment-date">Payment Date *</label>
            <input
              id="sf-ltr-payment-date"
              name="payment_date"
              type="date"
              value="${todayString()}"
              required>
          </div>

          <div class="sf-ltr-form-field">
            <label for="sf-ltr-payment-method">Payment Method</label>
            <select
              id="sf-ltr-payment-method"
              name="payment_method">
              <option value="">Not specified</option>
              <option value="Cash">Cash</option>
              <option value="Bank Transfer">Bank Transfer</option>
              <option value="Instapay">Instapay</option>
              <option value="Card">Card</option>
              <option value="Cheque">Cheque</option>
              <option value="Other">Other</option>
            </select>
          </div>

          <div class="sf-ltr-form-field">
            <label for="sf-ltr-payment-receipt">Receipt Number</label>
            <input
              id="sf-ltr-payment-receipt"
              name="receipt_number"
              type="text"
              maxlength="100">
          </div>

          <div class="sf-ltr-form-field full">
            <label for="sf-ltr-payment-notes">Notes</label>
            <textarea
              id="sf-ltr-payment-notes"
              name="notes"
              maxlength="2000"></textarea>
          </div>

        </div>

        <div class="sf-ltr-form-actions">
          <button
            type="button"
            class="sf-ltr-secondary-btn"
            id="sf-ltr-payment-cancel">
            Cancel
          </button>

          <button
            type="submit"
            class="sf-ltr-primary-btn"
            id="sf-ltr-payment-submit">
            Save Payment
          </button>
        </div>
      </form>
    `;

    var form = $('#sf-ltr-record-payment-form');
    var cancelButton = $('#sf-ltr-payment-cancel');

    if (cancelButton) {
      cancelButton.addEventListener('click', closeModal);
    }

    if (form) {
      form.addEventListener('submit', function (event) {
        handleRecordPaymentSubmit(event, payment);
      });
    }

    openModal();
  }

  async function handleRecordPaymentSubmit(event, payment) {
    event.preventDefault();

    var form = event.currentTarget;
    var submitButton = $('#sf-ltr-payment-submit');

    if (!form || !submitButton || submitButton.disabled) return;
    if (!form.reportValidity()) return;

    var amount = Number(form.elements.amount.value);
    var paymentDate = form.elements.payment_date.value;

    if (!Number.isFinite(amount) || amount <= 0) {
      showNotice('Payment amount must be greater than zero.', 'error');
      return;
    }

    if (!paymentDate) {
      showNotice('Payment date is required.', 'error');
      return;
    }

    submitButton.disabled = true;
    submitButton.textContent = 'Saving...';

    try {
      // Recheck the latest balance from the database before inserting.
      var latestResult = await db
        .from('rent_payments')
        .select(
          'id, company_id, amount_due, amount_paid, payment_status'
        )
        .eq('id', payment.id)
        .eq('company_id', companyId)
        .single();

      if (latestResult.error) throw latestResult.error;

      var latestPayment = latestResult.data;

      if (!latestPayment) {
        throw new Error('Payment record could not be found.');
      }

      if (latestPayment.payment_status === 'Cancelled') {
        throw new Error('This payment has been cancelled.');
      }

      var latestBalance = getBalance(latestPayment);

      if (latestBalance <= 0) {
        throw new Error('This payment is already fully paid.');
      }

      if (amount > latestBalance + 0.000001) {
        throw new Error(
          'Payment amount cannot exceed the current outstanding balance of ' +
          formatNumber(latestBalance) + '.'
        );
      }

      var transactionData = {
        company_id: companyId,
        rent_payment_id: payment.id,
        amount: amount,
        payment_date: paymentDate,
        payment_method: form.elements.payment_method.value || null,
        receipt_number:
          form.elements.receipt_number.value.trim() || null,
        notes: form.elements.notes.value.trim() || null,
        received_by: currentUserId
      };

      var insertResult = await db
        .from('rent_payment_transactions')
        .insert(transactionData);

      if (insertResult.error) throw insertResult.error;

      closeModal();

      try {
        await loadAllData();

        showNotice(
          'Payment recorded successfully.',
          'success'
        );
      } catch (refreshError) {
        console.error(
          'Payment saved, but refresh failed:',
          refreshError
        );

        showNotice(
          'Payment was saved, but the page could not refresh. Reload the page to see the updated balance.',
          'error'
        );
      }

    } catch (error) {
      console.error(
        'StayFlow payment recording error:',
        error
      );

      showNotice(
        error && error.message
          ? error.message
          : 'Unable to record the payment.',
        'error'
      );

      submitButton.disabled = false;
      submitButton.textContent = 'Save Payment';
    }
  }

  function initPaymentActions() {
    var tbody = $('#sf-ltr-payment-rows');

    if (!tbody || tbody.dataset.paymentActionsInitialized === '1') {
      return;
    }

    tbody.dataset.paymentActionsInitialized = '1';

    tbody.addEventListener('click', function (event) {
      var button = event.target.closest('.sf-ltr-record-payment');

      if (!button || !tbody.contains(button)) return;

      var paymentId = button.getAttribute('data-payment-id');

      var payment = payments.find(function (item) {
        return item.id === paymentId;
      });

      if (!payment) {
        showNotice('Payment record could not be found.', 'error');
        return;
      }

      renderRecordPaymentForm(payment);
    });
  }

  // =========================================
  // DOCUMENTS TABLE
  // =========================================

  function renderDocuments() {
    var tbody = $('#sf-ltr-document-rows');
    if (!tbody) return;

    if (!documents.length) {
      tbody.innerHTML =
        '<tr><td colspan="6" class="sf-ltr-empty">' +
        'No rental documents found yet.' +
        '</td></tr>';
      return;
    }

    tbody.innerHTML = documents.map(function (document) {
      var contract = contractMap[document.contract_id];

      return (
        '<tr>' +
          '<td><strong>' +
            escapeHtml(document.file_name || 'Untitled Document') +
          '</strong></td>' +
          '<td>' +
            escapeHtml(contract ? getGuestName(contract.guest_id) : '—') +
          '</td>' +
          '<td>' +
            escapeHtml(contract ? getContractNumber(contract) : '—') +
          '</td>' +
          '<td>' + escapeHtml(document.document_type || 'Other') + '</td>' +
          '<td>' + formatDate(document.created_at) + '</td>' +
          '<td>—</td>' +
        '</tr>'
      );
    }).join('');
  }

  // =========================================
  // TABS AND SEARCH
  // =========================================

  function initTabs() {
    var tabs = root.querySelectorAll('.sf-ltr-tab');

    tabs.forEach(function (tab) {
      tab.addEventListener('click', function () {
        var target = tab.getAttribute('data-tab');

        tabs.forEach(function (item) {
          item.classList.toggle('active', item === tab);
        });

        root.querySelectorAll('.sf-ltr-section').forEach(function (section) {
          section.classList.toggle(
            'active',
            section.id === 'sf-ltr-' + target
          );
        });
      });
    });
  }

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
  // MODAL STYLES
  // =========================================

  function injectFormStyles() {
    if (document.getElementById('sf-ltr-form-styles')) return;

    var style = document.createElement('style');
    style.id = 'sf-ltr-form-styles';

    style.textContent = `
      .sf-ltr-form {
        padding: 22px 25px 25px;
      }

      .sf-ltr-form-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 16px;
      }

      .sf-ltr-form-field {
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 7px;
      }

      .sf-ltr-form-field.full {
        grid-column: 1 / -1;
      }

      .sf-ltr-form-field label {
        color: #46532E;
        font-size: 12px;
        font-weight: 700;
      }

      .sf-ltr-form-field input,
      .sf-ltr-form-field select,
      .sf-ltr-form-field textarea {
        width: 100%;
        min-height: 42px;
        border: 1px solid #E1E2D9;
        border-radius: 8px;
        padding: 10px 12px;
        background: #fff;
        color: #292B25;
        font: 13px Inter, Arial, sans-serif;
        outline: none;
      }

      .sf-ltr-form-field textarea {
        min-height: 80px;
        resize: vertical;
      }

      .sf-ltr-form-field input:focus,
      .sf-ltr-form-field select:focus,
      .sf-ltr-form-field textarea:focus {
        border-color: #A5AE8B;
        box-shadow: 0 0 0 3px rgba(165,174,139,.15);
      }

      .sf-ltr-form-section-title {
        grid-column: 1 / -1;
        margin: 9px 0 0;
        padding-bottom: 9px;
        border-bottom: 1px solid #E8E7DF;
        color: #59663A;
        font-size: 13px;
        font-weight: 700;
      }

      .sf-ltr-form-help {
        color: #858779;
        font-size: 10px;
        line-height: 1.5;
      }

      .sf-ltr-form-actions {
        display: flex;
        justify-content: flex-end;
        gap: 10px;
        margin-top: 23px;
        padding-top: 17px;
        border-top: 1px solid #E8E7DF;
      }

      .sf-ltr-secondary-btn {
        border: 1px solid #DCDDD3;
        border-radius: 8px;
        padding: 11px 18px;
        background: #fff;
        color: #59663A;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
      }

      .sf-ltr-form .sf-ltr-primary-btn {
        min-width: 135px;
      }

      .sf-ltr-tenant-new {
        grid-column: 1 / -1;
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 14px;
        padding: 15px;
        border: 1px solid #E8E7DF;
        border-radius: 10px;
        background: #FAF9F5;
      }

      .sf-ltr-tenant-new[hidden],
      .sf-ltr-tenant-existing[hidden],
      .sf-ltr-custom-frequency[hidden] {
        display: none !important;
      }

      @media(max-width:650px) {
        .sf-ltr-form {
          padding: 17px;
        }

        .sf-ltr-form-grid,
        .sf-ltr-tenant-new {
          grid-template-columns: 1fr;
        }

        .sf-ltr-form-field.full,
        .sf-ltr-form-section-title,
        .sf-ltr-tenant-new {
          grid-column: 1;
        }

        .sf-ltr-form-actions {
          flex-direction: column-reverse;
        }

        .sf-ltr-form-actions button {
          width: 100%;
        }
      }
    `;

    document.head.appendChild(style);
  }

  // =========================================
  // MODAL
  // =========================================

  function openModal() {
    var modal = $('#sf-ltr-modal');
    if (!modal) {
      showNotice('The contract modal was not found in the page.', 'error');
      return;
    }

    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
  }

  function closeModal() {
    var modal = $('#sf-ltr-modal');
    if (!modal) return;

    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
  }

  function propertyOptionLabel(property) {
    var details = [
      property.location,
      property.building,
      property.apartment
    ].filter(Boolean);

    return property.property_name +
      (details.length ? ' — ' + details.join(' / ') : '');
  }

  function renderPropertyOptions() {
    var activeProperties = properties.filter(function (property) {
      return property.status === 'Active';
    });

    if (!activeProperties.length) {
      return '<option value="">No active properties available</option>';
    }

    return '<option value="">Select property</option>' +
      activeProperties.map(function (property) {
        return (
          '<option value="' + escapeHtml(property.id) + '">' +
          escapeHtml(propertyOptionLabel(property)) +
          '</option>'
        );
      }).join('');
  }

  function renderGuestOptions() {
    if (!guests.length) {
      return '<option value="">No existing tenants — add a new tenant below</option>';
    }

    return '<option value="">Select tenant</option>' +
      guests.map(function (guest) {
        return (
          '<option value="' + escapeHtml(guest.id) + '">' +
          escapeHtml(guest.full_name) +
          ' — ' + escapeHtml(guest.phone || '') +
          '</option>'
        );
      }).join('');
  }

  function renderContractForm() {
    injectFormStyles();

    var title = $('#sf-ltr-modal-title');
    var body = $('#sf-ltr-modal-body');

    if (title) title.textContent = 'Create Long-Term Rental Contract';
    if (!body) {
      showNotice('Contract form container was not found.', 'error');
      return;
    }

    var hasActiveProperties = properties.some(function (property) {
      return property.status === 'Active';
    });

    body.innerHTML = `
      <form id="sf-ltr-contract-form" class="sf-ltr-form">
        <div class="sf-ltr-form-grid">

          <div class="sf-ltr-form-section-title">
            Property & Tenant
          </div>

          <div class="sf-ltr-form-field full">
            <label for="sf-ltr-form-property">Property *</label>
            <select id="sf-ltr-form-property" name="property_id" required>
              ${renderPropertyOptions()}
            </select>
            <span class="sf-ltr-form-help">
              Only properties with operational status Active can be selected.
            </span>
          </div>

          <div class="sf-ltr-form-field full">
            <label for="sf-ltr-tenant-mode">Tenant</label>
            <select id="sf-ltr-tenant-mode" name="tenant_mode">
              <option value="existing">Select an existing tenant</option>
              <option value="new">Add a new tenant</option>
            </select>
          </div>

          <div class="sf-ltr-form-field full sf-ltr-tenant-existing"
               id="sf-ltr-existing-tenant-wrap">
            <label for="sf-ltr-form-guest">Existing Tenant *</label>
            <select id="sf-ltr-form-guest" name="guest_id" required>
              ${renderGuestOptions()}
            </select>
          </div>

          <div class="sf-ltr-tenant-new"
               id="sf-ltr-new-tenant-wrap" hidden>

            <div class="sf-ltr-form-field">
              <label for="sf-ltr-new-guest-name">Full Name *</label>
              <input id="sf-ltr-new-guest-name"
                     name="new_guest_name"
                     type="text"
                     maxlength="200"
                     disabled
                     required>
            </div>

            <div class="sf-ltr-form-field">
              <label for="sf-ltr-new-guest-phone">Phone *</label>
              <input id="sf-ltr-new-guest-phone"
                     name="new_guest_phone"
                     type="tel"
                     maxlength="50"
                     disabled
                     required>
            </div>

            <div class="sf-ltr-form-field">
              <label for="sf-ltr-new-guest-email">Email</label>
              <input id="sf-ltr-new-guest-email"
                     name="new_guest_email"
                     type="email"
                     maxlength="200"
                     disabled>
            </div>

            <div class="sf-ltr-form-field">
              <label for="sf-ltr-new-guest-nationality">Nationality</label>
              <input id="sf-ltr-new-guest-nationality"
                     name="new_guest_nationality"
                     type="text"
                     maxlength="100"
                     disabled>
            </div>

            <div class="sf-ltr-form-field">
              <label for="sf-ltr-new-guest-document-type">Document Type</label>
              <select id="sf-ltr-new-guest-document-type"
                      name="new_guest_document_type"
                      disabled>
                <option value="">Select document type</option>
                <option value="National ID">National ID</option>
                <option value="Passport">Passport</option>
                <option value="Residence Permit">Residence Permit</option>
                <option value="Other">Other</option>
              </select>
            </div>

            <div class="sf-ltr-form-field">
              <label for="sf-ltr-new-guest-document-number">Document Number</label>
              <input id="sf-ltr-new-guest-document-number"
                     name="new_guest_document_number"
                     type="text"
                     maxlength="100"
                     disabled>
            </div>

            <div class="sf-ltr-form-field full">
              <label for="sf-ltr-new-guest-notes">Tenant Notes</label>
              <textarea id="sf-ltr-new-guest-notes"
                        name="new_guest_notes"
                        disabled></textarea>
            </div>
          </div>

          <div class="sf-ltr-form-section-title">
            Contract Information
          </div>

          <div class="sf-ltr-form-field">
            <label for="sf-ltr-form-number">Contract Number</label>
            <input id="sf-ltr-form-number"
                   name="contract_number"
                   type="text"
                   maxlength="100"
                   placeholder="Optional">
          </div>

          <div class="sf-ltr-form-field">
            <label for="sf-ltr-form-status">Contract Status *</label>
            <select id="sf-ltr-form-status" name="contract_status" required>
              <option value="Draft" selected>Draft</option>
              <option value="Active">Active</option>
            </select>
          </div>

          <div class="sf-ltr-form-field">
            <label for="sf-ltr-form-signing-date">Signing Date</label>
            <input id="sf-ltr-form-signing-date"
                   name="signing_date"
                   type="date">
          </div>

          <div class="sf-ltr-form-field">
            <label for="sf-ltr-form-start">Contract Start Date *</label>
            <input id="sf-ltr-form-start"
                   name="contract_start_date"
                   type="date"
                   required>
          </div>

          <div class="sf-ltr-form-field">
            <label for="sf-ltr-form-end">Contract End Date</label>
            <input id="sf-ltr-form-end"
                   name="contract_end_date"
                   type="date">
          </div>

          <div class="sf-ltr-form-section-title">
            Rent & Payment Schedule
          </div>

          <div class="sf-ltr-form-field">
            <label for="sf-ltr-form-rent">Rent Amount *</label>
            <input id="sf-ltr-form-rent"
                   name="rent_amount"
                   type="number"
                   min="0.01"
                   step="0.01"
                   required>
          </div>

          <div class="sf-ltr-form-field">
            <label for="sf-ltr-form-deposit">Security Deposit</label>
            <input id="sf-ltr-form-deposit"
                   name="security_deposit"
                   type="number"
                   min="0"
                   step="0.01"
                   value="0">
          </div>

          <div class="sf-ltr-form-field">
            <label for="sf-ltr-form-currency">Currency *</label>
            <select id="sf-ltr-form-currency" name="currency" required>
              <option value="EGP" selected>EGP</option>
              <option value="USD">USD</option>
              <option value="EUR">EUR</option>
              <option value="GBP">GBP</option>
              <option value="SAR">SAR</option>
              <option value="AED">AED</option>
            </select>
          </div>

          <div class="sf-ltr-form-field">
            <label for="sf-ltr-form-frequency">Rent Collection Frequency *</label>
            <select id="sf-ltr-form-frequency"
                    name="rent_frequency"
                    required>
              <option value="Monthly">Monthly</option>
              <option value="Quarterly">Quarterly</option>
              <option value="Semiannual">Semiannual</option>
              <option value="Annual">Annual</option>
              <option value="Custom">Custom (Days)</option>
            </select>
          </div>

          <div class="sf-ltr-form-field sf-ltr-custom-frequency"
               id="sf-ltr-custom-frequency-wrap"
               hidden>
            <label for="sf-ltr-form-custom-days">Custom Frequency (Days) *</label>
            <input id="sf-ltr-form-custom-days"
                   name="custom_frequency_days"
                   type="number"
                   min="1"
                   step="1"
                   disabled>
          </div>

          <div class="sf-ltr-form-field">
            <label for="sf-ltr-form-first-due">First Due Date</label>
            <input id="sf-ltr-form-first-due"
                   name="first_due_date"
                   type="date">
            <span class="sf-ltr-form-help">
              If empty, the contract start date will be used.
            </span>
          </div>

          <div class="sf-ltr-form-field">
            <label for="sf-ltr-form-grace">Grace Period (Days)</label>
            <input id="sf-ltr-form-grace"
                   name="grace_period_days"
                   type="number"
                   min="0"
                   step="1"
                   value="0">
          </div>

          <div class="sf-ltr-form-field">
            <label for="sf-ltr-form-method">Payment Method</label>
            <select id="sf-ltr-form-method" name="payment_method">
              <option value="">Not specified</option>
              <option value="Cash">Cash</option>
              <option value="Bank Transfer">Bank Transfer</option>
              <option value="Instapay">Instapay</option>
              <option value="Card">Card</option>
              <option value="Cheque">Cheque</option>
              <option value="Other">Other</option>
            </select>
          </div>

          <div class="sf-ltr-form-section-title">
            Additional Details
          </div>

          <div class="sf-ltr-form-field">
            <label for="sf-ltr-form-occupants">Number of Occupants</label>
            <input id="sf-ltr-form-occupants"
                   name="occupants_count"
                   type="number"
                   min="1"
                   step="1"
                   value="1">
          </div>

          <div class="sf-ltr-form-field">
            <label for="sf-ltr-form-utilities">Included Utilities</label>
            <input id="sf-ltr-form-utilities"
                   name="included_utilities"
                   type="text"
                   maxlength="500"
                   placeholder="Water, electricity, internet...">
          </div>

          <div class="sf-ltr-form-field full">
            <label for="sf-ltr-form-terms">Contract Terms</label>
            <textarea id="sf-ltr-form-terms"
                      name="contract_terms"
                      placeholder="Enter contract terms..."></textarea>
          </div>

          <div class="sf-ltr-form-field full">
            <label for="sf-ltr-form-notes">Internal Notes</label>
            <textarea id="sf-ltr-form-notes"
                      name="internal_notes"
                      placeholder="Internal notes (not part of the contract)..."></textarea>
          </div>

        </div>

        <div class="sf-ltr-form-actions">
          <button type="button"
                  class="sf-ltr-secondary-btn"
                  id="sf-ltr-form-cancel">
            Cancel
          </button>

          <button type="submit"
                  class="sf-ltr-primary-btn"
                  id="sf-ltr-form-submit"
                  ${hasActiveProperties ? '' : 'disabled'}>
            Save Contract
          </button>
        </div>
      </form>
    `;

    bindContractForm();
    openModal();

    if (!hasActiveProperties) {
      showNotice(
        'No Active properties are available. Activate a property first.',
        'error'
      );
    }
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
