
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

  function formatMoney(amount, currency) {
    return (currency || 'EGP') + ' ' + formatNumber(amount);
  }

  function formatMoneyGroups(items, amountGetter) {
    var totals = {};

    if (!Array.isArray(items)) {
      return formatMoney(items, 'EGP');
    }

    items.forEach(function (item) {
      var currency = item && item.currency
        ? item.currency
        : 'EGP';

      var amount = typeof amountGetter === 'function'
        ? Number(amountGetter(item) || 0)
        : Number(item && item.amount || 0);

      totals[currency] = (totals[currency] || 0) + amount;
    });

    return Object.keys(totals)
      .sort()
      .map(function (currency) {
        return formatMoney(totals[currency], currency);
      })
      .join(' · ') || '0.00';
  }

  function setText(elementId, value) {
    var element = document.getElementById(elementId);

    if (element) {
      element.textContent = value == null ? '' : String(value);
    }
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
    if (!contract) return '—';

    return contract.contract_number || (
      contract.id
        ? String(contract.id).substring(0, 8).toUpperCase()
        : '—'
    );
  }

  function getContractLabel(contractId) {
    return getContractNumber(contractMap[contractId]);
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

  function getPaymentMap() {
    var map = {};

    payments.forEach(function (payment) {
      map[payment.id] = payment;
    });

    return map;
  }

  // =========================================
  // DATABASE LOADING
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
      var status = getPaymentStatus(payment);

      return status === 'Due' || status === 'Partially Paid';
    });

    var overduePayments = payments.filter(function (payment) {
      return getPaymentStatus(payment) === 'Overdue';
    });

    setText('sf-ltr-stat-active', activeContracts.length);
    setText('sf-ltr-stat-due', formatMoneyGroups(
      duePayments,
      function (payment) {
        return getBalance(payment);
      }
    ));
    setText('sf-ltr-stat-overdue', overduePayments.length);
    setText('sf-ltr-stat-deposits', formatMoneyGroups(
      activeContracts,
      function (contract) {
        return Number(contract.security_deposit || 0);
      }
    ));
  }

  function renderDueCenter() {
    var today = todayString();

    var overdue = payments.filter(function (payment) {
      return getPaymentStatus(payment) === 'Overdue';
    });

    var dueToday = payments.filter(function (payment) {
      return String(payment.due_date || '').substring(0, 10) === today &&
        getPaymentStatus(payment) !== 'Paid' &&
        getPaymentStatus(payment) !== 'Cancelled';
    });

    var upcoming = payments.filter(function (payment) {
      var dueDate = String(payment.due_date || '').substring(0, 10);

      return dueDate > today &&
        getPaymentStatus(payment) !== 'Paid' &&
        getPaymentStatus(payment) !== 'Cancelled' &&
        dueDate <= addDays(today, 7);
    }).sort(function (a, b) {
      return String(a.due_date).localeCompare(String(b.due_date));
    });

    setText('sf-ltr-overdue-count', overdue.length);
    setText('sf-ltr-overdue-amount', formatMoneyGroups(
      overdue,
      function (payment) {
        return getBalance(payment);
      }
    ));

    setText('sf-ltr-today-count', dueToday.length);
    setText('sf-ltr-today-amount', formatMoneyGroups(
      dueToday,
      function (payment) {
        return getBalance(payment);
      }
    ));

    setText('sf-ltr-upcoming-count', upcoming.length);
    setText('sf-ltr-upcoming-amount', formatMoneyGroups(
      upcoming,
      function (payment) {
        return getBalance(payment);
      }
    ));

    renderDueList('sf-ltr-overdue-list', overdue);
    renderDueList('sf-ltr-today-list', dueToday);
    renderDueList('sf-ltr-upcoming-list', upcoming);

    var nextPayment = upcoming.length ? upcoming[0] : null;

    if (nextPayment) {
      setText('sf-ltr-next-due-date', formatDate(nextPayment.due_date));

      setText(
        'sf-ltr-next-due-info',
        getContractLabel(nextPayment.contract_id) +
        ' · ' +
        formatMoney(
          getBalance(nextPayment),
          nextPayment.currency
        )
      );
    } else {
      setText('sf-ltr-next-due-date', 'No upcoming payments');
      setText('sf-ltr-next-due-info', '');
    }
  }

  function renderDueList(elementId, list) {
    var element = $('#' + elementId);
    if (!element) return;

    if (!list.length) {
      element.innerHTML =
        '<div class="sf-ltr-empty-small">No payments</div>';
      return;
    }

    element.innerHTML = list.slice(0, 5).map(function (payment) {
      return '<div class="sf-ltr-due-item">' +
        '<div class="sf-ltr-due-item-main">' +
          '<strong>' +
            escapeHtml(getContractLabel(payment.contract_id)) +
          '</strong>' +
          '<span>' +
            escapeHtml(formatDate(payment.due_date)) +
          '</span>' +
        '</div>' +
        '<strong>' +
          escapeHtml(formatMoney(
            getBalance(payment),
            payment.currency
          )) +
        '</strong>' +
      '</div>';
    }).join('');
  }

  // =========================================
  // CONTRACTS TABLE
  // =========================================

  function renderContracts(searchTerm) {
    var element = $('#sf-ltr-contract-rows');
    if (!element) return;

    var term = String(searchTerm || '').toLowerCase();

    var filtered = contracts.filter(function (contract) {
      var property = propertyMap[contract.property_id];
      var guest = guestMap[contract.guest_id];

      var searchable = [
        contract.contract_number,
        property ? property.property_name : '',
        guest ? guest.full_name : '',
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
      return '<tr>' +
        '<td>' + escapeHtml(getGuestName(contract.guest_id)) + '</td>' +
        '<td>' + escapeHtml(getContractNumber(contract)) + '</td>' +
        '<td>' + escapeHtml(getPropertyName(contract.property_id)) + '</td>' +
        '<td>' + escapeHtml(formatDate(contract.contract_start_date)) + '</td>' +
        '<td>' + escapeHtml(formatDate(contract.contract_end_date)) + '</td>' +
        '<td>' + escapeHtml(formatMoney(
          contract.rent_amount,
          contract.currency
        )) + '</td>' +
        '<td>' + escapeHtml(contract.rent_frequency || '—') + '</td>' +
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
  // RENT PAYMENTS TABLE
  // =========================================

  function renderPayments(searchTerm) {
    var element = $('#sf-ltr-payment-rows');
    if (!element) return;

    var term = String(searchTerm || '').toLowerCase();

    var filtered = payments.filter(function (payment) {
      var contract = contractMap[payment.contract_id];
      var property = contract
        ? propertyMap[contract.property_id]
        : null;

      var guest = contract
        ? guestMap[contract.guest_id]
        : null;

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
        '<tr><td colspan="9" class="sf-ltr-empty">No payments found</td></tr>';
      return;
    }

    element.innerHTML = filtered.map(function (payment) {
      var contract = contractMap[payment.contract_id];

      var period = payment.period_start
        ? formatDate(payment.period_start) +
          (payment.period_end
            ? ' - ' + formatDate(payment.period_end)
            : '')
        : '—';

      var status = getPaymentStatus(payment);

      return '<tr>' +
        '<td>' + escapeHtml(
          contract ? getGuestName(contract.guest_id) : '—'
        ) + '</td>' +
        '<td>' + escapeHtml(getContractNumber(contract)) + '</td>' +
        '<td>' + escapeHtml(period) + '</td>' +
        '<td>' + escapeHtml(formatDate(payment.due_date)) + '</td>' +
        '<td>' + escapeHtml(formatMoney(
          payment.amount_due,
          payment.currency
        )) + '</td>' +
        '<td>' + escapeHtml(formatMoney(
          payment.amount_paid,
          payment.currency
        )) + '</td>' +
        '<td>' + escapeHtml(formatMoney(
          getBalance(payment),
          payment.currency
        )) + '</td>' +
        '<td>' + statusBadge(status) + '</td>' +
        '<td>' + renderPaymentAction(payment) + '</td>' +
      '</tr>';
    }).join('');
  }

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

  // =========================================
  // PAYMENT TRANSACTIONS
  // =========================================

  function renderTransactions() {
    var element = $('#sf-ltr-transaction-rows');
    if (!element) return;

    var paymentMap = getPaymentMap();

    var totalElement = $('#sf-ltr-total-collected');
    var countElement = $('#sf-ltr-total-transactions');

    if (countElement) {
      countElement.textContent = String(transactions.length);
    }

    var totals = {};

    transactions.forEach(function (transaction) {
      var payment = paymentMap[transaction.rent_payment_id];
      var currency = payment && payment.currency
        ? payment.currency
        : 'EGP';

      totals[currency] = (totals[currency] || 0) +
        Number(transaction.amount || 0);
    });

    if (totalElement) {
      totalElement.textContent = Object.keys(totals)
        .sort()
        .map(function (currency) {
          return formatMoney(totals[currency], currency);
        })
        .join(' · ') || '0.00';
    }

    if (!transactions.length) {
      element.innerHTML =
        '<tr><td colspan="7" class="sf-ltr-empty">' +
        'No payment transactions found' +
        '</td></tr>';
      return;
    }

    element.innerHTML = transactions.map(function (transaction) {
      var payment = paymentMap[transaction.rent_payment_id];
      var contract = payment
        ? contractMap[payment.contract_id]
        : null;

      var guest = contract
        ? guestMap[contract.guest_id]
        : null;

      var currency = payment && payment.currency
        ? payment.currency
        : 'EGP';

      return '<tr>' +
        '<td>' + escapeHtml(formatDate(transaction.payment_date)) + '</td>' +
        '<td>' + escapeHtml(
          guest ? guest.full_name : '—'
        ) + '</td>' +
        '<td>' + escapeHtml(getContractNumber(contract)) + '</td>' +
        '<td>' + escapeHtml(formatMoney(
          transaction.amount,
          currency
        )) + '</td>' +
        '<td>' + escapeHtml(transaction.payment_method || '—') + '</td>' +
        '<td>' + escapeHtml(transaction.receipt_number || '—') + '</td>' +
        '<td>' + escapeHtml(transaction.notes || '—') + '</td>' +
      '</tr>';
    }).join('');
  }

  // =========================================
  // DOCUMENTS TABLE
  // =========================================

  function renderDocuments() {
    var element = $('#sf-ltr-document-rows');
    if (!element) return;

    if (!documents.length) {
      element.innerHTML =
        '<tr><td colspan="6" class="sf-ltr-empty">' +
        'No rental documents found' +
        '</td></tr>';
      return;
    }

    element.innerHTML = documents.map(function (document) {
      var contract = contractMap[document.contract_id];
      var guest = contract
        ? guestMap[contract.guest_id]
        : null;

      var filePath = String(document.file_path || '');
      var action = '—';

      if (/^https?:\/\//i.test(filePath)) {
        action =
          '<a class="sf-ltr-action" href="' +
          escapeHtml(filePath) +
          '" target="_blank" rel="noopener noreferrer">Open</a>';
      }

      return '<tr>' +
        '<td>' + escapeHtml(document.file_name || 'Unnamed document') + '</td>' +
        '<td>' + escapeHtml(guest ? guest.full_name : '—') + '</td>' +
        '<td>' + escapeHtml(getContractNumber(contract)) + '</td>' +
        '<td>' + escapeHtml(document.document_type || '—') + '</td>' +
        '<td>' + escapeHtml(formatDate(document.created_at)) + '</td>' +
        '<td>' + action + '</td>' +
      '</tr>';
    }).join('');
  }

  // =========================================
  // TABS AND SEARCH
  // =========================================

  function initTabs() {
    var tabs = root.querySelectorAll('.sf-ltr-tab');

    tabs.forEach(function (tab) {
      tab.addEventListener('click', function () {
        var tabName = tab.getAttribute('data-tab');

        tabs.forEach(function (item) {
          item.classList.toggle('active', item === tab);
        });

        root.querySelectorAll('.sf-ltr-section').forEach(function (section) {
          section.classList.toggle(
            'active',
            section.id === 'sf-ltr-' + tabName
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
  // MODAL
  // =========================================

  function openModal(title, html) {
    var modal = $('#sf-ltr-modal');
    var titleElement = $('#sf-ltr-modal-title');
    var body = $('#sf-ltr-modal-body');

    if (!modal || !body) {
      showNotice('The form window could not be opened.', 'error');
      return;
    }

    if (titleElement) {
      titleElement.textContent = title;
    }

    body.innerHTML = html;

    modal.style.display = 'flex';
    modal.setAttribute('aria-hidden', 'false');

    document.body.classList.add('sf-ltr-modal-open');
  }

  function closeModal() {
    var modal = $('#sf-ltr-modal');
    var body = $('#sf-ltr-modal-body');

    if (!modal) return;

    modal.style.display = 'none';
    modal.setAttribute('aria-hidden', 'true');

    if (body) body.innerHTML = '';

    document.body.classList.remove('sf-ltr-modal-open');
  }

  function initModal() {
    var closeButton = $('#sf-ltr-modal-close');

    var overlay = $('#sf-ltr-modal')
      ? $('#sf-ltr-modal').querySelector('.sf-ltr-modal-overlay')
      : null;

    if (closeButton) {
      closeButton.addEventListener('click', closeModal);
    }

    if (overlay) {
      overlay.addEventListener('click', closeModal);
    }

    document.addEventListener('keydown', function (event) {
      if (
        event.key === 'Escape' &&
        $('#sf-ltr-modal') &&
        $('#sf-ltr-modal').getAttribute('aria-hidden') === 'false'
      ) {
        closeModal();
      }
    });

    var addButton = $('#sf-ltr-add-contract');

    if (addButton) {
      addButton.addEventListener('click', function () {
        renderContractForm();
      });
    }

    var contractRows = $('#sf-ltr-contract-rows');

    if (contractRows) {
      contractRows.addEventListener('click', function (event) {
        var button = event.target.closest('.sf-ltr-edit-contract');
        if (!button) return;

        var contractId = button.getAttribute('data-id');

        var contract = contracts.find(function (item) {
          return item.id === contractId;
        });

        if (contract) {
          renderContractForm(contract);
        }
      });
    }

    var modalBody = $('#sf-ltr-modal-body');

    if (modalBody) {
      modalBody.addEventListener('click', function (event) {
        if (event.target.closest('[data-close-modal]')) {
          closeModal();
        }
      });
    }
  }

  // =========================================
  // TENANT FORM MODE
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

    if (newWrap) {
      newWrap.querySelectorAll('input, select, textarea').forEach(function (input) {
        input.disabled = !isNew;

        if (
          input.id === 'sf-ltr-new-guest-name' ||
          input.id === 'sf-ltr-new-guest-phone'
        ) {
          input.required = isNew;
        }
      });
    }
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

  function getFormValue(form, name) {
    var field = form.elements.namedItem(name);

    if (!field) {
      field = form.querySelector('[name="' + name + '"]');
    }

    return field ? String(field.value || '').trim() : '';
  }

  // =========================================
  // CONTRACT FORM
  // =========================================

  function renderContractForm(contract) {
    var isEdit = Boolean(contract);

    var propertyOptions = properties
      .filter(function (property) {
        return property.status === 'Active' ||
          (contract && property.id === contract.property_id);
      })
      .map(function (property) {
        return '<option value="' + escapeHtml(property.id) + '"' +
          (contract && property.id === contract.property_id ? ' selected' : '') +
          '>' +
          escapeHtml(property.property_name || 'Unnamed Property') +
        '</option>';
      }).join('');

    var guestOptions = guests.map(function (guest) {
      return '<option value="' + escapeHtml(guest.id) + '"' +
        (contract && guest.id === contract.guest_id ? ' selected' : '') +
        '>' +
          escapeHtml(guest.full_name || 'Unnamed Tenant') +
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
            '<select name="property_id" id="sf-ltr-form-property" required>' +
              '<option value="">Select Property</option>' +
              propertyOptions +
            '</select>' +
          '</label>' +

          '<label class="sf-ltr-field">' +
            '<span>Tenant Type *</span>' +
            '<select name="tenant_mode" id="sf-ltr-tenant-mode">' +
              '<option value="existing">Existing Tenant</option>' +
              '<option value="new">New Tenant</option>' +
            '</select>' +
          '</label>' +

          '<div id="sf-ltr-existing-tenant-wrap" class="sf-ltr-field">' +
            '<label for="sf-ltr-form-guest">Tenant *</label>' +
            '<select name="guest_id" id="sf-ltr-form-guest" required>' +
              '<option value="">Select Tenant</option>' +
              guestOptions +
            '</select>' +
          '</div>' +

          '<div id="sf-ltr-new-tenant-wrap" class="sf-ltr-field sf-ltr-field-full" hidden>' +
            '<div class="sf-ltr-form-grid">' +

              '<label class="sf-ltr-field">' +
                '<span>Tenant Full Name *</span>' +
                '<input type="text" name="new_guest_name" id="sf-ltr-new-guest-name" disabled>' +
              '</label>' +

              '<label class="sf-ltr-field">' +
                '<span>Phone Number *</span>' +
                '<input type="tel" name="new_guest_phone" id="sf-ltr-new-guest-phone" disabled>' +
              '</label>' +

              '<label class="sf-ltr-field">' +
                '<span>Email</span>' +
                '<input type="email" name="new_guest_email" disabled>' +
              '</label>' +

              '<label class="sf-ltr-field">' +
                '<span>Nationality</span>' +
                '<input type="text" name="new_guest_nationality" disabled>' +
              '</label>' +

              '<label class="sf-ltr-field">' +
                '<span>Document Type</span>' +
                '<input type="text" name="new_guest_document_type" disabled>' +
              '</label>' +

              '<label class="sf-ltr-field">' +
                '<span>Document Number</span>' +
                '<input type="text" name="new_guest_document_number" disabled>' +
              '</label>' +

              '<label class="sf-ltr-field sf-ltr-field-full">' +
                '<span>Tenant Notes</span>' +
                '<textarea name="new_guest_notes" rows="2" disabled></textarea>' +
              '</label>' +

            '</div>' +
          '</div>' +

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
            '<span>Signing Date</span>' +
            '<input type="date" name="signing_date" value="' +
              escapeHtml(contract ? contract.signing_date || '' : todayString()) + '">' +
          '</label>' +

          '<label class="sf-ltr-field">' +
            '<span>Start Date *</span>' +
            '<input type="date" name="contract_start_date" id="sf-ltr-form-start" value="' +
              escapeHtml(contract ? contract.contract_start_date || '' : '') +
              '" required>' +
          '</label>' +

          '<label class="sf-ltr-field">' +
            '<span>End Date</span>' +
            '<input type="date" name="contract_end_date" id="sf-ltr-form-end" value="' +
              escapeHtml(contract ? contract.contract_end_date || '' : '') + '">' +
          '</label>' +

          '<label class="sf-ltr-field">' +
            '<span>Rent Amount *</span>' +
            '<input type="number" name="rent_amount" min="0.01" step="0.01" value="' +
              escapeHtml(contract ? contract.rent_amount || '' : '') + '" required>' +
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
            '<select name="rent_frequency" id="sf-ltr-form-frequency" required>' +
              ['Monthly', 'Quarterly', 'Semiannual', 'Annual', 'Custom'].map(function (frequency) {
                return '<option value="' + frequency + '"' +
                  ((contract ? contract.rent_frequency : 'Monthly') === frequency ? ' selected' : '') +
                  '>' + frequency + '</option>';
              }).join('') +
            '</select>' +
          '</label>' +

          '<label class="sf-ltr-field">' +
            '<span>First Due Date</span>' +
            '<input type="date" name="first_due_date" id="sf-ltr-form-first-due" value="' +
              escapeHtml(contract ? contract.first_due_date || '' : '') + '">' +
          '</label>' +

          '<label class="sf-ltr-field">' +
            '<span>Due Day</span>' +
            '<input type="number" name="due_day" min="1" max="31" value="' +
              escapeHtml(contract ? contract.due_day || '' : '') + '">' +
          '</label>' +

          '<div id="sf-ltr-custom-frequency-wrap" class="sf-ltr-field">' +
            '<label for="sf-ltr-form-custom-days">Custom Frequency (Days)</label>' +
            '<input type="number" name="custom_frequency_days" id="sf-ltr-form-custom-days" min="1" value="' +
              escapeHtml(contract ? contract.custom_frequency_days || '' : '') + '">' +
          '</div>' +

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
          '<button type="submit" id="sf-ltr-form-submit" class="sf-ltr-btn sf-ltr-btn-primary">' +
            (isEdit ? 'Save Changes' : 'Create Contract') +
          '</button>' +
        '</div>' +

      '</form>';

    openModal(
      isEdit ? 'Edit Rental Contract' : 'New Rental Contract',
      html
    );

    var form = $('#sf-ltr-contract-form');
    if (!form) return;

    var tenantMode = $('#sf-ltr-tenant-mode');
    var frequency = $('#sf-ltr-form-frequency');
    var startInput = $('#sf-ltr-form-start');
    var endInput = $('#sf-ltr-form-end');
    var firstDueInput = $('#sf-ltr-form-first-due');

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
        firstDueInput.min = startInput.value;

        if (!firstDueInput.value) {
          firstDueInput.value = startInput.value;
        }

        if (endInput) {
          endInput.min = startInput.value;
        }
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

    setTenantMode('existing');
    setFrequencyMode(frequency ? frequency.value : 'Monthly');

    if (contract && tenantMode) {
      tenantMode.value = 'existing';
    }

    form.addEventListener('submit', function (event) {
      handleContractSubmit(event, contract);
    });
  }

  // =========================================
  // CONTRACT VALIDATION
  // =========================================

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

    var sameExistingProperty = existingContract &&
      existingContract.property_id === propertyId;

    if (status === 'Active' && property.status !== 'Active' &&
        !sameExistingProperty) {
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

    if (!Number.isFinite(rentAmount) || rentAmount <= 0) {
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
      document_type: getFormValue(form, 'new_guest_document_type') || null,
      document_number: getFormValue(form, 'new_guest_document_number') || null,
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

  async function handleContractSubmit(event, existingContract) {
    event.preventDefault();

    var form = event.currentTarget;
    var submitButton = $('#sf-ltr-form-submit');

    if (!form || !submitButton || submitButton.disabled) return;
    if (!form.reportValidity()) return;

    submitButton.disabled = true;
    submitButton.textContent = 'Saving...';

    try {
      validateContractForm(form, existingContract);

      var guestId = await getOrCreateTenant(form);
      var frequency = getFormValue(form, 'rent_frequency');

      var contractData = {
        company_id: companyId,
        property_id: getFormValue(form, 'property_id'),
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

        due_day:
          getFormValue(form, 'due_day')
            ? Number(getFormValue(form, 'due_day'))
            : null,

        grace_period_days:
          Number(getFormValue(form, 'grace_period_days') || 0),

        payment_method:
          getFormValue(form, 'payment_method') || null,

        contract_status:
          getFormValue(form, 'contract_status'),

        occupants_count:
          Number(getFormValue(form, 'occupants_count') || 1),

        included_utilities:
          getFormValue(form, 'included_utilities') || null,

        contract_terms:
          getFormValue(form, 'contract_terms') || null,

        internal_notes:
          getFormValue(form, 'internal_notes') || null
      };

      var result;

      if (existingContract) {
        result = await db
          .from('long_term_contracts')
          .update(contractData)
          .eq('id', existingContract.id)
          .eq('company_id', companyId);
      } else {
        contractData.created_by = currentUserId;

        result = await db
          .from('long_term_contracts')
          .insert(contractData);
      }

      if (result.error) throw result.error;

      closeModal();

      await loadAllData();

      showNotice(
        existingContract
          ? 'Contract updated successfully.'
          : 'Contract created successfully.',
        'success'
      );

    } catch (error) {
      console.error('StayFlow contract save error:', error);

      showNotice(
        error && error.message
          ? error.message
          : 'Unable to save the contract.',
        'error'
      );

      submitButton.disabled = false;
      submitButton.textContent = existingContract
        ? 'Save Changes'
        : 'Create Contract';
    }
  }

  // =========================================
  // RECORD RENT PAYMENT
  // =========================================

  function renderRecordPaymentForm(payment) {
    var balance = getBalance(payment);

    var html =
      '<form id="sf-ltr-record-payment-form" class="sf-ltr-form">' +

        '<div class="sf-ltr-form-summary">' +
          '<span>Outstanding Balance</span>' +
          '<strong>' +
            escapeHtml(formatMoney(balance, payment.currency)) +
          '</strong>' +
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
          '<button type="submit" id="sf-ltr-payment-submit" class="sf-ltr-btn sf-ltr-btn-primary">Save Payment</button>' +
        '</div>' +

      '</form>';

    openModal('Record Payment', html);

    var form = $('#sf-ltr-record-payment-form');
    if (!form) return;

    form.addEventListener('submit', function (event) {
      handleRecordPaymentSubmit(event, payment);
    });
  }

  async function handleRecordPaymentSubmit(event, payment) {
    event.preventDefault();

    var form = event.currentTarget;
    var submitButton = $('#sf-ltr-payment-submit');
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
      showNotice(
        'Payment amount cannot exceed the outstanding balance.',
        'error'
      );
      return;
    }

    if (!paymentDate) {
      showNotice('Select a payment date.', 'error');
      return;
    }

    if (submitButton) {
      submitButton.disabled = true;
      submitButton.textContent = 'Saving...';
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
        throw new Error(
          'The outstanding balance has changed. Refresh and try again.'
        );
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
      console.error('StayFlow payment error:', error);

      showNotice(
        error && error.message
          ? error.message
          : 'Unable to record payment.',
        'error'
      );

      if (submitButton) {
        submitButton.disabled = false;
        submitButton.textContent = 'Save Payment';
      }
    }
  }

  function initPaymentActions() {
    var element = $('#sf-ltr-payment-rows');
    if (!element) return;

    element.addEventListener('click', function (event) {
      var button = event.target.closest('.sf-ltr-record-payment');
      if (!button) return;

      var paymentId = button.getAttribute('data-id');

      var payment = payments.find(function (item) {
        return item.id === paymentId;
      });

      if (payment) {
        renderRecordPaymentForm(payment);
      }
    });
  }

  // =========================================
  // RENDER ALL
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

    renderTransactions();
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

      setLoadingMessage(
        '#sf-ltr-transaction-rows',
        'Loading payment transactions...',
        7
      );

      initTabs();
      initSearch();
      initModal();
      initPaymentActions();

      var modal = $('#sf-ltr-modal');

      if (modal) {
        modal.style.display = 'none';
        modal.setAttribute('aria-hidden', 'true');
      }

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
          transactions: transactions.length,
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

      setErrorMessage(
        '#sf-ltr-transaction-rows',
        'Unable to load payment transactions.',
        7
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
