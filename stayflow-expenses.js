/* =====================================================
   STAYFLOW - EXPENSES MANAGEMENT
   RPC-backed Expenses MVP. Shares the Financial page's
   Supabase session and company context; no local persistence.
   ===================================================== */
(function () {
  'use strict';

  var root = document.getElementById('sf-financial');
  if (!root || root.dataset.expensesInitialized === '1') return;
  root.dataset.expensesInitialized = '1';

  var db = null;
  var companyId = null;
  var categories = [];
  var properties = [];
  var expenses = [];
  var ledgerEntries = [];

  var $ = function (id) { return document.getElementById(id); };
  var form = $('sf-exp-form');
  var paymentForm = $('sf-exp-payment-form');
  var categorySelect = $('sf-exp-category');
  var customWrap = $('sf-exp-custom-category-wrap');
  var customInput = $('sf-exp-custom-category');
  var propertySelect = $('sf-exp-property');
  var dateInput = $('sf-exp-date');
  var amountInput = $('sf-exp-amount');
  var currencyInput = $('sf-exp-currency');
  var titleInput = $('sf-exp-title');
  var descriptionInput = $('sf-exp-description');
  var errorBox = $('sf-exp-form-error');
  var listState = $('sf-exp-list-state');
  var tbody = $('sf-exp-tbody');
  var paymentExpense = $('sf-exp-payment-expense');
  var paymentAmount = $('sf-exp-payment-amount');
  var paymentDate = $('sf-exp-payment-date');
  var paymentMethod = $('sf-exp-payment-method');
  var paymentReference = $('sf-exp-payment-reference');
  var paymentNotes = $('sf-exp-payment-notes');
  var filterStatus = $('sf-exp-filter-status');
  var filterCategory = $('sf-exp-filter-category');
  var filterFrom = $('sf-exp-filter-from');
  var filterTo = $('sf-exp-filter-to');
  var filterProperty = $('sf-exp-filter-property');

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch];
    });
  }
  function money(value, currency) {
    var n = Number(value || 0);
    return esc(currency || 'EGP') + ' ' + n.toLocaleString('en-US', {
      minimumFractionDigits: 2, maximumFractionDigits: 2
    });
  }
  function message(text, isError) {
    if (!listState) return;
    listState.textContent = text;
    listState.classList.toggle('is-error', !!isError);
  }
  function formError(text) {
    if (!errorBox) return;
    errorBox.textContent = text || '';
    errorBox.hidden = !text;
  }
  function rpcError(error) {
    var msg = error && error.message ? error.message : 'The request could not be completed.';
    return msg.replace(/^Error:s*/i, '');
  }
  function categoryById(id) {
    return categories.find(function (c) { return c.id === id; });
  }
  function selectedCategory() {
    return categoryById(categorySelect && categorySelect.value);
  }
  function updateCategoryFields() {
    var cat = selectedCategory();
    var isOther = !!cat && cat.slug === 'other';
    var isRent = !!cat && cat.slug === 'apartment_rent';
    if (customWrap) customWrap.hidden = !isOther;
    if (customInput) customInput.required = isOther;
    if (propertySelect) propertySelect.required = isRent;
    var hint = $('sf-exp-property-hint');
    if (hint) hint.textContent = isRent
      ? 'Required for Apartment Rent paid by Company.'
      : 'Optional for other expense categories.';
  }
  function populateCategories() {
    var opts = categories.map(function (c) {
      var label = c.label_en || c.slug;
      return '<option value="' + esc(c.id) + '">' + esc(label) + '</option>';
    }).join('');
    if (categorySelect) categorySelect.innerHTML = opts;
    if (filterCategory) filterCategory.innerHTML =
      '<option value="all">All categories</option>' + opts;
  }
  function populateProperties() {
    var options = '<option value="">No property (company-wide)</option>' +
      properties.map(function (p) {
        return '<option value="' + esc(p.id) + '">' + esc(p.property_name) + '</option>';
      }).join('');
    if (propertySelect) propertySelect.innerHTML = options;
    if (filterProperty) filterProperty.innerHTML =
      '<option value="all">All properties</option>' +
      properties.map(function (p) {
        return '<option value="' + esc(p.id) + '">' + esc(p.property_name) + '</option>';
      }).join('');
  }
  function populatePaymentExpenses() {
    if (!paymentExpense) return;
    paymentExpense.innerHTML = '<option value="">Select an expense</option>' +
      expenses.filter(function (e) {
        return e.status !== 'paid' && e.status !== 'cancelled' && e.status !== 'voided';
      }).map(function (e) {
        return '<option value="' + esc(e.id) + '">' +
          esc(e.title) + ' · ' + money(e.outstanding, e.currency) + ' outstanding</option>';
      }).join('');
  }
  function renderPaymentLedger(expense) {
    var entries = ledgerEntries.filter(function (entry) {
      return entry.expense_id === expense.id && entry.entry_type === 'payment';
    });
    if (!entries.length) return '<span class="sf-exp-helper">No payments</span>';
    return entries.map(function (entry) {
      var reversed = ledgerEntries.some(function (candidate) {
        return candidate.entry_type === 'reversal' && candidate.reverses_entry_id === entry.id;
      });
      var label = money(entry.amount, expense.currency) + ' · ' + esc(entry.entry_date);
      if (entry.reference_number) label += ' · ' + esc(entry.reference_number);
      return '<div style="margin:4px 0">' + label +
        (reversed ? ' <strong>(reversed)</strong>' :
          ' <button type="button" class="sf-fin-btn sf-fin-btn-secondary sf-exp-reverse-btn" data-entry-id="' + esc(entry.id) + '" data-amount="' + esc(entry.amount) + '" style="padding:4px 8px;margin-left:6px">Reverse</button>') +
        '</div>';
    }).join('');
  }
  async function loadLedgerEntries() {
    var res = await db.from('expense_ledger_entries')
      .select('id, expense_id, entry_type, amount, entry_date, reference_number, reverses_entry_id')
      .order('created_at', { ascending: true }).limit(5000);
    if (res.error) throw res.error;
    ledgerEntries = res.data || [];
  }
  function renderList() {
    var rows = expenses.filter(function (e) {
      if (filterStatus && filterStatus.value !== 'all' && e.status !== filterStatus.value) return false;
      if (filterCategory && filterCategory.value !== 'all' && e.category_id !== filterCategory.value) return false;
      if (filterProperty && filterProperty.value !== 'all' && (e.property_id || '') !== filterProperty.value) return false;
      if (filterFrom && filterFrom.value && e.expense_date < filterFrom.value) return false;
      if (filterTo && filterTo.value && e.expense_date > filterTo.value) return false;
      return true;
    });
    if (!tbody) return;
    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="9" class="sf-fin-empty">No matching expenses.</td></tr>';
    } else {
      tbody.innerHTML = rows.map(function (e) {
        var category = e.category_slug === 'other' ? e.custom_category_name : e.category_label_en;
        return '<tr>' +
          '<td>' + esc(e.expense_date) + '</td>' +
          '<td>' + esc(e.title) + '</td>' +
          '<td>' + esc(category || '—') + '</td>' +
          '<td>' + esc(e.property_name || '—') + '</td>' +
          '<td>' + money(e.amount, e.currency) + '</td>' +
          '<td>' + money(e.paid, e.currency) + '</td>' +
          '<td>' + money(e.outstanding, e.currency) + '</td>' +
          '<td><span class="sf-exp-status sf-exp-status-' + esc(e.status) + '">' + esc(e.status.replace(/_/g, ' ')) + '</span></td>' +
          '<td>' + renderPaymentLedger(e) + '</td>' +
        '</tr>';
      }).join('');
    }
    message(rows.length + ' expense record' + (rows.length === 1 ? '' : 's') + ' loaded.');
  }
  async function loadExpenses() {
    message('Loading expenses…');
    var args = {
      p_from: filterFrom && filterFrom.value || null,
      p_to: filterTo && filterTo.value || null,
      p_property_id: filterProperty && filterProperty.value !== 'all' && filterProperty.value || null,
      p_status: filterStatus && filterStatus.value !== 'all' && filterStatus.value || null
    };
    var res = await db.rpc('sf_exp_get_expenses', args);
    if (res.error) throw res.error;
    expenses = res.data || [];
    await loadLedgerEntries();
    renderList();
    populatePaymentExpenses();
  }
  async function loadReferenceData() {
    var results = await Promise.all([
      db.rpc('sf_exp_get_categories'),
      db.from('properties').select('id, property_name').eq('company_id', companyId).order('property_name').limit(1000)
    ]);
    if (results[0].error) throw results[0].error;
    if (results[1].error) throw results[1].error;
    categories = results[0].data || [];
    properties = results[1].data || [];
    populateCategories();
    populateProperties();
    updateCategoryFields();
  }
  async function waitForStayFlowReady() {
    var started = Date.now();
    while (!(window.StayFlowSupabase && window.StayFlowReady)) {
      if (Date.now() - started > 15000) throw new Error('StayFlow initialization timed out.');
      await new Promise(function (resolve) { window.setTimeout(resolve, 100); });
    }
    return Promise.resolve(window.StayFlowReady).then(function (client) {
      return client || window.StayFlowSupabase;
    });
  }
  async function initialize() {
    try {
      db = await waitForStayFlowReady();
      var userResult = await db.auth.getUser();
      if (userResult.error) throw userResult.error;
      var user = userResult.data && userResult.data.user;
      if (!user) throw new Error('Not authenticated.');

      var profileResult = await db.from('profiles')
        .select('company_id, role, is_active, is_platform_admin')
        .eq('id', user.id).maybeSingle();
      if (profileResult.error) throw profileResult.error;
      var profile = profileResult.data;
      if (!profile || !profile.company_id || profile.is_active !== true ||
          profile.is_platform_admin === true ||
          (profile.role !== 'owner' && profile.role !== 'admin')) {
        throw new Error('Expenses access requires an active company owner or admin.');
      }
      companyId = profile.company_id;

      await loadReferenceData();
      await loadExpenses();
      var unavailable = $('sf-exp-unavailable');
      if (unavailable) unavailable.hidden = true;
      var subtitle = document.querySelector('.sf-exp-form-card .sf-fin-card-subtitle');
      if (subtitle) subtitle.textContent = 'Company expenses · saved to StayFlow';
      var submit = $('sf-exp-submit');
      if (submit) submit.disabled = false;
      if (paymentExpense) paymentExpense.disabled = false;
      if (paymentAmount) paymentAmount.disabled = false;
      if (paymentDate) paymentDate.disabled = false;
      if (paymentMethod) paymentMethod.disabled = false;
      if (paymentReference) paymentReference.disabled = false;
      if (paymentNotes) paymentNotes.disabled = false;
      var paymentButton = $('sf-exp-payment-submit');
      if (paymentButton) paymentButton.disabled = false;
      if (paymentForm) paymentForm.classList.remove('sf-exp-disabled-form');
    } catch (error) {
      console.error('Expenses Init Error:', error);
      message(rpcError(error), true);
      formError(rpcError(error));
    }
  }
  async function handleCreate(event) {
    event.preventDefault();
    formError('');
    var cat = selectedCategory();
    if (!cat) return formError('Choose an expense category.');
    if (!titleInput.value.trim()) return formError('Enter an expense title.');
    if (!dateInput.value) return formError('Choose the expense date.');
    if (!amountInput.value || Number(amountInput.value) <= 0) return formError('Enter a valid amount.');
    if (cat.slug === 'apartment_rent' && !propertySelect.value) return formError('Apartment Rent requires a property.');
    if (cat.slug === 'other' && !customInput.value.trim()) return formError('Enter a custom category name for Other.');

    var button = $('sf-exp-submit');
    if (button) button.disabled = true;
    try {
      var res = await db.rpc('sf_exp_create_expense', {
        p_category_id: cat.id,
        p_title: titleInput.value.trim(),
        p_expense_date: dateInput.value,
        p_amount: Number(amountInput.value),
        p_currency: (currencyInput.value || 'EGP').trim().toUpperCase(),
        p_property_id: propertySelect.value || null,
        p_custom_category_name: customInput.value.trim() || null,
        p_description: descriptionInput.value.trim() || null
      });
      if (res.error) throw res.error;
      form.reset();
      currencyInput.value = 'EGP';
      dateInput.value = localToday();
      updateCategoryFields();
      await loadExpenses();
      formError('');
      message('Expense saved successfully.');
    } catch (error) {
      formError(rpcError(error));
    } finally {
      if (button) button.disabled = false;
    }
  }
  async function handlePayment(event) {
    event.preventDefault();
    var expenseId = paymentExpense.value;
    var amount = Number(paymentAmount.value);
    if (!expenseId) return message('Select an expense before recording payment.', true);
    if (!amount || amount <= 0) return message('Enter a valid payment amount.', true);
    var button = $('sf-exp-payment-submit');
    if (button) button.disabled = true;
    try {
      var res = await db.rpc('sf_exp_record_ledger_entry', {
        p_expense_id: expenseId,
        p_entry_type: 'payment',
        p_amount: amount,
        p_entry_date: paymentDate.value || localToday(),
        p_payment_method: paymentMethod.value || null,
        p_reference_number: paymentReference.value.trim() || null,
        p_adjustment_direction: null,
        p_reason: null,
        p_notes: paymentNotes.value.trim() || null
      });
      if (res.error) throw res.error;
      paymentForm.reset();
      paymentDate.value = localToday();
      await loadExpenses();
      message('Payment recorded successfully.');
    } catch (error) {
      message(rpcError(error), true);
    } finally {
      if (button) button.disabled = false;
    }
  }
  async function handleReversePayment(entryId, amount) {
    if (!window.confirm('Reverse this payment of ' + money(amount, 'EGP') + '? The original ledger entry remains in the ledger.')) return;
    var buttons = Array.prototype.slice.call(document.querySelectorAll('.sf-exp-reverse-btn'));
    buttons.forEach(function (button) { button.disabled = true; });
    try {
      var res = await db.rpc('sf_exp_reverse_entry', {
        p_entry_id: entryId, p_entry_date: localToday(),
        p_reason: 'Local Staging test reversal'
      });
      if (res.error) throw res.error;
      await loadExpenses();
      message('Payment reversed successfully.');
    } catch (error) {
      message(rpcError(error), true);
    } finally {
      buttons.forEach(function (button) { button.disabled = false; });
    }
  }
  function localToday() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' +
      String(d.getDate()).padStart(2, '0');
  }

  if (form) form.addEventListener('submit', handleCreate);
  if (categorySelect) categorySelect.addEventListener('change', updateCategoryFields);
  if (paymentForm) paymentForm.addEventListener('submit', handlePayment);
  if (tbody) tbody.addEventListener('click', function (event) {
    var button = event.target.closest('.sf-exp-reverse-btn');
    if (button) handleReversePayment(button.getAttribute('data-entry-id'), button.getAttribute('data-amount'));
  });
  [filterStatus, filterCategory, filterFrom, filterTo, filterProperty].forEach(function (el) {
    if (el) el.addEventListener('change', function () {
      loadExpenses().catch(function (error) { message(rpcError(error), true); });
    });
  });
  if (dateInput) dateInput.value = localToday();
  if (paymentDate) paymentDate.value = localToday();
  initialize();
})();