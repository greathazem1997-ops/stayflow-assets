
(function () {
  'use strict';

  var root = document.getElementById('sf-long-term-rentals');

  if (!root || root.dataset.initialized === '1') return;
  root.dataset.initialized = '1';

  var db = null;
  var companyId = null;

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
    var year = d.getFullYear();
    var month = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');

    return year + '-' + month + '-' + day;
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
    if (payment.payment_status === 'Cancelled') {
      return 'Cancelled';
    }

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

    if (!notice) return;

    notice.textContent = message;
    notice.className = 'sf-ltr-notice sf-ltr-notice-' + (type || 'info');
    notice.classList.add('is-visible');

    window.setTimeout(function () {
      notice.classList.remove('is-visible');
    }, 4000);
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
    return contract.contract_number || (
      contract.id ? String(contract.id).substring(0, 8).toUpperCase() : '—'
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
        .select('id, property_name')
        .eq('company_id', companyId),

      db.from('guests')
        .select('id, full_name, phone, email')
        .eq('company_id', companyId)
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
        'contract_status, created_at'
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
      return payment.payment_status !== 'Cancelled';
    });

    outstandingPayments = outstandingPayments.filter(function (payment) {
      return getBalance(payment) > 0;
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
      if (nextDueInfo) nextDueInfo.textContent = 'No upcoming payments';
    }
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
        (term ? 'No matching contracts found.' : 'No rental contracts found yet.') +
        '</td></tr>';
      return;
    }

    tbody.innerHTML = filtered.map(function (contract) {
      return (
        '<tr>' +
          '<td><strong>' + escapeHtml(getContractNumber(contract)) + '</strong></td>' +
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
        [tenant, number, payment.payment_status, payment.receipt_number]
          .join(' ')
          .toLowerCase()
          .indexOf(term) !== -1
      );
    });

    if (!filtered.length) {
      tbody.innerHTML =
        '<tr><td colspan="9" class="sf-ltr-empty">' +
        (term ? 'No matching payments found.' : 'No rent payment records found yet.') +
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
          '<td>' + escapeHtml(currency) + ' ' + formatNumber(payment.amount_due) + '</td>' +
          '<td>' + escapeHtml(currency) + ' ' + formatNumber(payment.amount_paid) + '</td>' +
          '<td>' + escapeHtml(currency) + ' ' + formatNumber(balance) + '</td>' +
          '<td>' + statusBadge(getPaymentStatus(payment)) + '</td>' +
          '<td>—</td>' +
        '</tr>'
      );
    }).join('');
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
          '<td><strong>' + escapeHtml(document.file_name || 'Untitled Document') + '</strong></td>' +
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
  // MODAL BASE
  // =========================================

  function closeModal() {
    var modal = $('#sf-ltr-modal');
    if (!modal) return;

    modal.classList.remove('is-open');
    modal.setAttribute('aria-hidden', 'true');
  }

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
        showNotice(
          'Contract creation will be enabled in the next implementation step.',
          'info'
        );
      });
    }
  }

  // =========================================
  // RENDER
  // =========================================

  function renderAll() {
    renderStats();
    renderDueCenter();
    renderContracts($('#sf-ltr-contract-search')?.value || '');
    renderPayments($('#sf-ltr-payment-search')?.value || '');
    renderDocuments();
  }

  // =========================================
  // INITIALIZATION
  // =========================================

  async function init() {
    try {
      setLoadingMessage('#sf-ltr-contract-rows', 'Loading rental contracts...', 9);
      setLoadingMessage('#sf-ltr-payment-rows', 'Loading rent payments...', 9);
      setLoadingMessage('#sf-ltr-document-rows', 'Loading rental documents...', 6);

      initTabs();
      initSearch();
      initModal();

      if (!window.StayFlowReady) {
        throw new Error('StayFlow authentication is not available.');
      }

      await window.StayFlowReady;

      db = window.StayFlowSupabase;

      if (!db) {
        throw new Error('StayFlow Supabase client is not available.');
      }

      var userResult = await db.auth.getUser();

      if (userResult.error) throw userResult.error;

      var user = userResult.data && userResult.data.user;

      if (!user) {
        throw new Error('No authenticated user was found.');
      }

      var profileResult = await db
        .from('profiles')
        .select('company_id, role, is_active')
        .eq('id', user.id)
        .maybeSingle();

      if (profileResult.error) throw profileResult.error;

      var profile = profileResult.data;

      if (!profile || !profile.company_id || !profile.is_active) {
        throw new Error('Your active company profile could not be verified.');
      }

      if (['owner', 'admin', 'employee'].indexOf(profile.role) === -1) {
        throw new Error('You do not have permission to access this module.');
      }

      companyId = profile.company_id;

      await loadAllData();

      console.log('StayFlow Long-Term Rentals initialized successfully.', {
        contracts: contracts.length,
        payments: payments.length,
        documents: documents.length
      });

    } catch (error) {
      console.error('StayFlow Long-Term Rentals error:', error);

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
