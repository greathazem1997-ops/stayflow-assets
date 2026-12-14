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
  var recurringRules = [];
  var recurringOccurrences = [];
  var recurringPaymentEntries = [];
  var employees = [];
  var employeeNameById = Object.create(null);

  var $ = function (id) { return document.getElementById(id); };
  var form = $('sf-exp-form');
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
  var payAmount = $('sf-exp-pay-amount');
  var payBy = $('sf-exp-pay-by');
  var payDate = $('sf-exp-pay-date');
  var payMethod = $('sf-exp-pay-method');
  var payReference = $('sf-exp-pay-reference');
  var payNotes = $('sf-exp-pay-notes');
  var paySummary = $('sf-exp-pay-summary');
  var payError = $('sf-exp-pay-error');
  var paySubmit = $('sf-exp-pay-submit');
  var selectedPayExpenseId = null;
  var filterStatus = $('sf-exp-filter-status');
  var filterCategory = $('sf-exp-filter-category');
  var filterFrom = $('sf-exp-filter-from');
  var filterTo = $('sf-exp-filter-to');
  var filterProperty = $('sf-exp-filter-property');
  var recurringForm = $('sf-exp-recurring-form');
  var recurringError = $('sf-exp-recurring-error');
  var recurringState = $('sf-exp-recurring-state');
  var recurringTbody = $('sf-exp-recurring-tbody');
  var occurrenceState = $('sf-exp-occurrence-state');
  var occurrenceTbody = $('sf-exp-occurrence-tbody');
  var recurringPayAmount = $('sf-exp-recurring-pay-amount');
  var recurringPayBy = $('sf-exp-recurring-pay-by');
  var recurringPayDate = $('sf-exp-recurring-pay-date');
  var recurringPayMethod = $('sf-exp-recurring-pay-method');
  var recurringPayReference = $('sf-exp-recurring-pay-reference');
  var recurringPayNotes = $('sf-exp-recurring-pay-notes');
  var recurringPaySummary = $('sf-exp-recurring-pay-summary');
  var recurringPayError = $('sf-exp-recurring-pay-error');
  var recurringPaySubmit = $('sf-exp-recurring-pay-submit');
  var selectedRecurringOccurrenceId = null;
  var recurringCategory = $('sf-exp-recurring-category');
  var recurringProperty = $('sf-exp-recurring-property');

  var activeModalId = null;
  var lastModalTrigger = null;

  function openModal(id, trigger) {
    var modal = $(id);
    if (!modal) return;
    if (activeModalId) closeModal(activeModalId);
    activeModalId = id;
    lastModalTrigger = trigger || null;
    modal.hidden = false;
    document.body.style.overflow = 'hidden';
    var firstField = modal.querySelector('input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled])');
    if (firstField) window.setTimeout(function () { firstField.focus(); }, 0);
  }

  function closeModal(id) {
    var modal = $(id);
    if (!modal) return;
    modal.hidden = true;
    if (activeModalId === id) {
      activeModalId = null;
      document.body.style.overflow = '';
      if (lastModalTrigger && document.contains(lastModalTrigger)) lastModalTrigger.focus();
      lastModalTrigger = null;
    }
  }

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
    if (customWrap) customWrap.hidden = !isOther;
    if (customInput) customInput.required = false;
    if (propertySelect) propertySelect.required = false;
    var hint = $('sf-exp-property-hint');
    if (hint) hint.textContent = 'Optional for ordinary expense categories.';
  }
  function updateRecurringCategoryFields() {
    var cat = categoryById(recurringCategory && recurringCategory.value);
    var isOther = !!cat && cat.slug === 'other';
    var isRent = !!cat && cat.slug === 'apartment_rent';
    var recurringCustom = $('sf-exp-recurring-custom');
    var recurringCustomWrap = $('sf-exp-recurring-custom-wrap');
    var propertyLabel = document.querySelector('label[for="sf-exp-recurring-property"]');
    if (recurringCustomWrap) recurringCustomWrap.hidden = !isOther;
    if (recurringCustom) recurringCustom.required = false;
    if (recurringProperty) recurringProperty.required = false;
    if (propertyLabel) propertyLabel.textContent = isRent ? 'Property *' : 'Property';
    var contractWrap = $('sf-exp-recurring-contract-wrap');
    var contractInput = $('sf-exp-recurring-contract-start');
    var increaseWrap = $('sf-exp-recurring-increase-wrap');
    var increaseToggle = $('sf-exp-recurring-increase-enabled');
    var rateWrap = $('sf-exp-recurring-increase-rate-wrap');
    var rateInput = $('sf-exp-recurring-increase-rate');
    if (contractWrap) contractWrap.hidden = !isRent;
    if (increaseWrap) increaseWrap.hidden = !isRent;
    if (contractInput) contractInput.required = isRent;
    if (rateWrap) rateWrap.hidden = !isRent || !increaseToggle || !increaseToggle.checked;
    if (rateInput) rateInput.required = isRent && !!increaseToggle && increaseToggle.checked;
  }
  function populateCategories() {
    var opts = categories.map(function (c) {
      var label = c.label_en || c.slug;
      return '<option value="' + esc(c.id) + '">' + esc(label) + '</option>';
    }).join('');
    var createExpenseOpts = categories.filter(function (c) {
      return c.slug !== 'apartment_rent';
    }).map(function (c) {
      var label = c.label_en || c.slug;
      return '<option value="' + esc(c.id) + '">' + esc(label) + '</option>';
    }).join('');
    if (categorySelect) categorySelect.innerHTML = createExpenseOpts;
    if (filterCategory) filterCategory.innerHTML =
      '<option value="all">All categories</option>' + opts;
    if (recurringCategory) recurringCategory.innerHTML = opts;
    updateRecurringCategoryFields();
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
    if (recurringProperty) recurringProperty.innerHTML = options;
    updateRecurringCategoryFields();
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
      if (entry.paid_by) label += ' · Paid by: ' + esc(employeeNameById[entry.paid_by] || 'Employee');
      if (entry.reference_number) label += ' · ' + esc(entry.reference_number);
      return '<div style="margin:4px 0">' + label +
        (reversed ? ' <strong>(reversed)</strong>' :
          ' <button type="button" class="sf-fin-btn sf-fin-btn-secondary sf-exp-reverse-btn" data-entry-id="' + esc(entry.id) + '" data-amount="' + esc(entry.amount) + '" style="padding:4px 8px;margin-left:6px">Reverse</button>') +
        '</div>';
    }).join('');
  }
  async function loadLedgerEntries() {
    var res = await db.from('expense_ledger_entries')
      .select('id, expense_id, entry_type, amount, entry_date, reference_number, reverses_entry_id, paid_by')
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
      tbody.innerHTML = '<tr><td colspan="10" class="sf-fin-empty">No matching expenses.</td></tr>';
    } else {
      tbody.innerHTML = rows.map(function (e) {
        var category = e.category_slug === 'other' ? e.custom_category_name : e.category_label_en;
        return '<tr>' +
          '<td>' + esc(e.expense_date) + '</td>' +
          '<td>' + esc(e.title) + '</td>' +
          '<td><span class="sf-exp-cat">' + esc(category || '—') + '</span></td>' +
          '<td>' + esc(e.property_name || '—') + '</td>' +
          '<td>' + money(e.amount, e.currency) + '</td>' +
          '<td>' + money(e.paid, e.currency) + '</td>' +
          '<td>' + money(e.outstanding, e.currency) + '</td>' +
          '<td><span class="sf-exp-status sf-exp-status-' + esc(e.status) + '">' + esc(e.status.replace(/_/g, ' ')) + '</span></td>' +
          '<td>' + renderPaymentLedger(e) + '</td>' +
          '<td>' + ((Number(e.outstanding) > 0 && ['paid','cancelled','voided'].indexOf(e.status) < 0) ? '<button type="button" class="sf-fin-btn sf-exp-pay-btn" data-expense-id="' + esc(e.id) + '">Pay</button>' : '<span class="sf-exp-helper">—</span>') + '</td>' +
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

  function recurringMessage(text, isError) {
    if (!recurringState) return;
    recurringState.textContent = text;
    recurringState.classList.toggle('is-error', !!isError);
  }
  function recurringFormError(text) {
    if (!recurringError) return;
    recurringError.textContent = text || '';
    recurringError.hidden = !text;
  }

  function occurrenceMessage(text, isError) {
    if (!occurrenceState) return;
    occurrenceState.textContent = text;
    occurrenceState.classList.toggle('is-error', !!isError);
  }
  async function loadRecurringOccurrences() {
    occurrenceMessage('Loading due occurrences…');
    var res = await db.rpc('sf_exp_get_recurring_occurrences', {
      p_from: null,
      p_to: null,
      p_property_id: null,
      p_status: null
    });
    if (res.error) throw res.error;
    recurringOccurrences = res.data || [];
    var ledgerRes = await db.from('expense_recurring_payment_entries')
      .select('id, occurrence_id, entry_type, amount, entry_date, reference_number, reverses_entry_id, paid_by')
      .order('created_at', { ascending: true }).limit(5000);
    if (ledgerRes.error) throw ledgerRes.error;
    recurringPaymentEntries = ledgerRes.data || [];
    renderRecurringOccurrences();
  }
  function renderRecurringOccurrences() {
    if (!occurrenceTbody) return;
    if (!recurringOccurrences.length) {
      occurrenceTbody.innerHTML = '<tr><td colspan="10" class="sf-fin-empty">No generated occurrences yet. They will appear here after the recurring schedule runs.</td></tr>';
    } else {
      occurrenceTbody.innerHTML = recurringOccurrences.map(function (item) {
        var cat = item.category_slug === 'other' ? item.custom_category_name : item.category_label_en;
        var payments = recurringPaymentEntries.filter(function (entry) {
          return entry.occurrence_id === item.id && entry.entry_type === 'payment';
        });
        var paymentText = payments.length ? payments.map(function (entry) {
          var reversed = recurringPaymentEntries.some(function (candidate) {
            return candidate.entry_type === 'reversal' && candidate.reverses_entry_id === entry.id;
          });
          return '<div class="sf-exp-ledger-line">' + money(entry.amount, item.currency) + ' · ' + esc(entry.entry_date) +
            (entry.paid_by ? ' · Paid by: ' + esc(employeeNameById[entry.paid_by] || 'Employee') : '') +
            (entry.reference_number ? ' · ' + esc(entry.reference_number) : '') +
            (reversed ? ' <strong>(reversed)</strong>' : '') + '</div>';
        }).join('') : '<span class="sf-exp-helper">No payments</span>';
        var canPay = Number(item.outstanding) > 0 && ['paid','cancelled','voided'].indexOf(item.status) < 0;
        return '<tr>' +
          '<td>' + esc(item.due_date) + '</td>' +
          '<td>' + esc(item.title) + '</td>' +
          '<td><span class="sf-exp-cat">' + esc(cat || '—') + '</span></td>' +
          '<td>' + esc(item.property_name || '—') + '</td>' +
          '<td>' + money(item.amount, item.currency) + '</td>' +
          '<td>' + money(item.paid, item.currency) + '</td>' +
          '<td>' + money(item.outstanding, item.currency) + '</td>' +
          '<td><span class="sf-exp-status sf-exp-status-' + esc(item.status) + '">' + esc(item.status.replace(/_/g, ' ')) + '</span></td>' +
          '<td>' + paymentText + '</td>' +
          '<td>' + (canPay ? '<button type="button" class="sf-fin-btn sf-exp-recurring-pay-btn" data-occurrence-id="' + esc(item.id) + '">Pay</button>' : '<span class="sf-exp-helper">—</span>') + '</td>' +
          '</tr>';
      }).join('');
    }
    occurrenceMessage(recurringOccurrences.length + ' due occurrence(s) loaded.');
  }
  function openRecurringOccurrencePayment(occurrenceId, trigger) {
    var item = recurringOccurrences.find(function (row) { return row.id === occurrenceId; });
    if (!item || Number(item.outstanding) <= 0) return;
    selectedRecurringOccurrenceId = item.id;
    if (recurringPayAmount) {
      recurringPayAmount.value = Number(item.outstanding).toFixed(2);
      recurringPayAmount.max = Number(item.outstanding).toFixed(4);
    }
    if (recurringPayDate) recurringPayDate.value = localToday();
    if (recurringPayBy) recurringPayBy.value = '';
    if (recurringPayMethod) recurringPayMethod.value = '';
    if (recurringPayReference) recurringPayReference.value = '';
    if (recurringPayNotes) recurringPayNotes.value = '';
    if (recurringPayError) { recurringPayError.textContent = ''; recurringPayError.hidden = true; }
    if (recurringPaySummary) recurringPaySummary.textContent =
      item.title + ' · Due ' + item.due_date + ' · Remaining: ' + money(item.outstanding, item.currency);
    openModal('sf-exp-modal-recurring-pay', trigger);
  }
  async function submitRecurringOccurrencePayment() {
    var item = recurringOccurrences.find(function (row) { return row.id === selectedRecurringOccurrenceId; });
    if (!item) return;
    var amount = Number(recurringPayAmount && recurringPayAmount.value);
    var paidBy = recurringPayBy && recurringPayBy.value;
    var outstanding = Number(item.outstanding);
    if (!paidBy) {
      if (recurringPayError) { recurringPayError.textContent = 'Select the employee who paid this expense.'; recurringPayError.hidden = false; }
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0 || amount > outstanding + 0.000001) {
      if (recurringPayError) {
        recurringPayError.textContent = 'Enter a valid amount no greater than the outstanding balance of ' + money(outstanding, item.currency) + '.';
        recurringPayError.hidden = false;
      }
      return;
    }
    if (recurringPaySubmit) recurringPaySubmit.disabled = true;
    try {
      var res = await db.rpc('sf_exp_record_recurring_payment', {
        p_occurrence_id: item.id,
        p_amount: amount,
        p_entry_date: (recurringPayDate && recurringPayDate.value) || localToday(),
        p_payment_method: (recurringPayMethod && recurringPayMethod.value) || null,
        p_reference_number: (recurringPayReference && recurringPayReference.value.trim()) || null,
        p_notes: (recurringPayNotes && recurringPayNotes.value.trim()) || null,
        p_paid_by: paidBy
      });
      if (res.error) throw res.error;
      await loadRecurringOccurrences();
      occurrenceMessage('Recurring payment recorded successfully.');
      selectedRecurringOccurrenceId = null;
      closeModal('sf-exp-modal-recurring-pay');
    } catch (error) {
      if (recurringPayError) { recurringPayError.textContent = rpcError(error); recurringPayError.hidden = false; }
      occurrenceMessage(rpcError(error), true);
    } finally {
      if (recurringPaySubmit) recurringPaySubmit.disabled = false;
    }
  }
  async function loadRecurringRules() {
    recurringMessage('Loading recurring rules…');
    var res = await db.from('expense_recurring_rules')
      .select('id,category_id,custom_category_name,title,amount,currency,frequency,property_id,next_due_date,end_date,is_active,contract_start_date,annual_increase_enabled')
      .eq('company_id', companyId)
      .order('next_due_date', { ascending: true }).limit(500);
    if (res.error) throw res.error;
    recurringRules = res.data || [];
    renderRecurringRules();
  }
  function renderRecurringRules() {
    if (!recurringTbody) return;
    if (!recurringRules.length) {
      recurringTbody.innerHTML = '<tr><td colspan="9" class="sf-fin-empty">No recurring rules yet.</td></tr>';
    } else {
      recurringTbody.innerHTML = recurringRules.map(function (rule) {
        var cat = categoryById(rule.category_id);
        var prop = properties.find(function (p) { return p.id === rule.property_id; });
        return '<tr><td>' + esc(rule.title) + '</td>' +
          '<td>' + esc(rule.custom_category_name || (cat && cat.label_en) || '—') + '</td>' +
          '<td>' + esc(prop ? prop.property_name : '—') + '</td>' +
          '<td>' + money(rule.amount, rule.currency) +
            (rule.annual_increase_enabled ? '<div class="sf-exp-helper">Annual increase enabled</div>' : '') + '</td>' +
          '<td>' + esc(rule.frequency) + '</td>' +
          '<td>' + esc(rule.next_due_date) + '</td>' +
          '<td>' + esc(rule.end_date || '—') + '</td>' +
          '<td><span class="sf-exp-status sf-exp-status-' + (rule.is_active ? 'active' : 'stopped') + '">' + (rule.is_active ? 'Active' : 'Stopped') + '</span></td>' +
          '<td><button type="button" class="sf-fin-btn sf-fin-btn-secondary sf-exp-rule-edit" data-id="' + esc(rule.id) + '">Edit</button> ' +
          '<button type="button" class="sf-fin-btn sf-fin-btn-secondary sf-exp-rule-toggle" data-id="' + esc(rule.id) + '">' + (rule.is_active ? 'Stop' : 'Resume') + '</button></td></tr>';
      }).join('');
    }
    recurringMessage(recurringRules.length + ' recurring rule(s) loaded.');
  }
  async function handleCreateRecurring(event) {
    event.preventDefault();
    recurringFormError('');
    var cat = categoryById(recurringCategory.value);
    var title = $('sf-exp-recurring-title').value.trim();
    var amount = Number($('sf-exp-recurring-amount').value);
    var start = $('sf-exp-recurring-start').value;
    var contractStart = $('sf-exp-recurring-contract-start').value || null;
    var increaseEnabled = !!$('sf-exp-recurring-increase-enabled').checked;
    var increaseRate = increaseEnabled ? Number($('sf-exp-recurring-increase-rate').value) : null;
    var end = $('sf-exp-recurring-end').value || null;
    var custom = $('sf-exp-recurring-custom').value.trim();
    if (!cat || !title || !Number.isFinite(amount) || amount <= 0 || !start) return recurringFormError('Complete the required fields with valid values.');
    if (end && end < start) return recurringFormError('End date cannot be earlier than the first due date.');
    if (cat.slug === 'other' && !custom) return recurringFormError('Enter a custom category name for Other.');
    if (cat.slug === 'apartment_rent' && !recurringProperty.value) return recurringFormError('Apartment Rent recurring rules require a property.');
    if (cat.slug === 'apartment_rent' && !contractStart) return recurringFormError('Enter the contract start date.');
    if (increaseEnabled && (!Number.isFinite(increaseRate) || increaseRate <= 0 || increaseRate > 100)) return recurringFormError('Annual increase must be greater than 0 and no more than 100%.');
    var button = $('sf-exp-recurring-submit');
    button.disabled = true;
    try {
      var res = await db.rpc('sf_exp_create_recurring_rule_v2', {
        p_category_id: cat.id, p_title: title, p_amount: amount,
        p_frequency: $('sf-exp-recurring-frequency').value, p_start_date: start,
        p_currency: ($('sf-exp-recurring-currency').value || 'EGP').trim().toUpperCase(),
        p_property_id: recurringProperty.value || null,
        p_custom_category_name: custom || null,
        p_description: $('sf-exp-recurring-description').value.trim() || null,
        p_end_date: end,
        p_contract_start_date: cat.slug === 'apartment_rent' ? contractStart : null,
        p_annual_increase_enabled: cat.slug === 'apartment_rent' ? increaseEnabled : false,
        p_annual_increase_percentage: cat.slug === 'apartment_rent' && increaseEnabled ? increaseRate : null
      });
      if (res.error) throw res.error;
      recurringForm.reset();
      $('sf-exp-recurring-currency').value = 'EGP';
      updateRecurringCategoryFields();
      await loadRecurringRules();
      recurringMessage('Recurring rule created.');
      closeModal('sf-exp-modal-recurring');
    } catch (err) { recurringFormError(rpcError(err)); }
    finally { button.disabled = false; }
  }
  async function editRecurringRule(id) {
    var rule = recurringRules.find(function (r) { return r.id === id; });
    if (!rule) return;
    var amountText = window.prompt('New amount:', String(rule.amount));
    if (amountText === null) return;
    var amount = Number(amountText);
    if (!Number.isFinite(amount) || amount <= 0) return recurringMessage('Amount must be greater than zero.', true);
    var frequency = window.prompt('Frequency: weekly, monthly, yearly', rule.frequency);
    if (frequency === null) return;
    frequency = frequency.trim().toLowerCase();
    if (['weekly','monthly','yearly'].indexOf(frequency) < 0) return recurringMessage('Invalid frequency.', true);
    var nextDue = window.prompt('Next due date (YYYY-MM-DD):', rule.next_due_date);
    if (nextDue === null) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDue)) return recurringMessage('Use YYYY-MM-DD for the next due date.', true);
    var endDate = window.prompt('End date (YYYY-MM-DD), blank for none:', rule.end_date || '');
    if (endDate === null) return;
    endDate = endDate.trim() || null;
    if (endDate && (!/^\d{4}-\d{2}-\d{2}$/.test(endDate) || endDate < nextDue)) return recurringMessage('End date must be on or after next due date.', true);
    var cat = categoryById(rule.category_id);
    var rentSettings = null;
    if (cat && cat.slug === 'apartment_rent') {
      var contractDate = window.prompt('Contract start date (YYYY-MM-DD):', rule.contract_start_date || '');
      if (contractDate === null) return;
      contractDate = contractDate.trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(contractDate)) return recurringMessage('Enter a valid contract start date (YYYY-MM-DD).', true);
      var enabledAnswer = window.prompt('Enable annual increase? Enter yes or no:', rule.annual_increase_enabled ? 'yes' : 'no');
      if (enabledAnswer === null) return;
      var enabled = enabledAnswer.trim().toLowerCase() === 'yes';
      var rate = null;
      if (enabled) {
        var rateText = window.prompt('Annual increase percentage (1 to 100):', '10');
        if (rateText === null) return;
        rate = Number(rateText);
        if (!Number.isFinite(rate) || rate <= 0 || rate > 100) return recurringMessage('Annual increase must be greater than 0 and no more than 100%.', true);
      }
      rentSettings = { contractDate: contractDate, enabled: enabled, rate: rate };
    }
    var res = await db.rpc('sf_exp_update_recurring_rule', {
      p_rule_id: id, p_amount: amount, p_frequency: frequency,
      p_next_due_date: nextDue, p_end_date: endDate, p_is_active: rule.is_active
    });
    if (res.error) throw res.error;
    if (rentSettings) {
      var increaseRes = await db.rpc('sf_exp_update_recurring_rent_increase', {
        p_rule_id: id,
        p_contract_start_date: rentSettings.contractDate,
        p_enabled: rentSettings.enabled,
        p_percentage: rentSettings.rate
      });
      if (increaseRes.error) throw increaseRes.error;
    }
    await loadRecurringRules();
    recurringMessage('Rule updated. Existing generated expenses were not changed.');
  }
  async function toggleRecurringRule(id) {
    var rule = recurringRules.find(function (r) { return r.id === id; });
    if (!rule) return;
    var res = await db.rpc('sf_exp_update_recurring_rule', {
      p_rule_id: id, p_amount: Number(rule.amount), p_frequency: rule.frequency,
      p_next_due_date: rule.next_due_date, p_end_date: rule.end_date,
      p_is_active: !rule.is_active
    });
    if (res.error) throw res.error;
    await loadRecurringRules();
    recurringMessage(rule.is_active ? 'Rule stopped. Generated expenses remain unchanged.' : 'Rule resumed.');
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
  async function loadEmployees() {
    var res = await db.from('profiles')
      .select('id, full_name')
      .eq('company_id', companyId)
      .eq('is_active', true)
      .eq('is_platform_admin', false)
      .order('full_name', { ascending: true });
    if (res.error) throw res.error;
    employees = res.data || [];
    employeeNameById = Object.create(null);
    employees.forEach(function (employee) {
      employeeNameById[employee.id] = employee.full_name || 'Employee';
    });
    function populate(select) {
      if (!select) return;
      select.innerHTML = '<option value="">Select employee</option>' + employees.map(function (employee) {
        var name = employee.full_name || 'Employee';
        return '<option value="' + esc(employee.id) + '">' + esc(name) + '</option>';
      }).join('');
      select.required = true;
      select.disabled = employees.length === 0;
    }
    populate(payBy);
    populate(recurringPayBy);
    if (!employees.length) throw new Error('No active employees were found for this company. Add or activate an employee before recording a payment.');
  }

  async function initialize() {
    try {
      db = await waitForStayFlowReady();
      var userResult = await db.auth.getUser();
      if (userResult.error) throw userResult.error;
      var user = userResult.data && userResult.data.user;
      if (!user) throw new Error('Not authenticated.');

      var profileResult = await db.from('profiles')
        .select('company_id, role, is_active, is_platform_admin, is_super_admin')
        .eq('id', user.id).maybeSingle();
      if (profileResult.error) throw profileResult.error;
      var profile = profileResult.data;
      if (!profile || !profile.company_id || profile.is_active !== true ||
          profile.is_platform_admin === true ||
          (profile.role !== 'owner' && profile.role !== 'admin')) {
        throw new Error('Expenses access requires an active company owner or admin.');
      }
      companyId = profile.company_id;

      await loadEmployees();
      await loadReferenceData();
      await loadExpenses();
      try {
        await loadRecurringOccurrences();
      } catch (occurrenceError) {
        occurrenceMessage('Recurring occurrences could not be loaded: ' + rpcError(occurrenceError), true);
        console.error('Recurring Occurrences Load Error:', occurrenceError);
      }
      var unavailable = $('sf-exp-unavailable');
      if (unavailable) unavailable.hidden = true;
      var subtitle = document.querySelector('.sf-exp-form-card .sf-fin-card-subtitle');
      if (subtitle) subtitle.textContent = 'Company expenses · saved to StayFlow';
      var submit = $('sf-exp-submit');
      if (submit) submit.disabled = false;
      var recurringSubmit = $('sf-exp-recurring-submit');
      if (recurringSubmit) recurringSubmit.disabled = false;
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
    if (cat.slug === 'apartment_rent') return formError('Apartment Rent is available only in Recurring Expenses.');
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
      closeModal('sf-exp-modal-create');
    } catch (error) {
      formError(rpcError(error));
    } finally {
      if (button) button.disabled = false;
    }
  }
  function openExpensePayment(expenseId, trigger) {
    var expense = expenses.find(function (item) { return item.id === expenseId; });
    if (!expense || Number(expense.outstanding) <= 0) return;
    selectedPayExpenseId = expense.id;
    if (payAmount) {
      payAmount.value = Number(expense.outstanding).toFixed(2);
      payAmount.max = Number(expense.outstanding).toFixed(4);
    }
    if (payDate) payDate.value = localToday();
    if (payBy) payBy.value = '';
    if (payMethod) payMethod.value = '';
    if (payReference) payReference.value = '';
    if (payNotes) payNotes.value = '';
    if (payError) { payError.textContent = ''; payError.hidden = true; }
    if (paySummary) paySummary.textContent = expense.title + ' · Remaining balance: ' + money(expense.outstanding, expense.currency);
    openModal('sf-exp-modal-pay', trigger);
  }
  async function submitExpensePayment() {
    var expense = expenses.find(function (item) { return item.id === selectedPayExpenseId; });
    if (!expense) return;
    var amount = Number(payAmount && payAmount.value);
    var paidBy = payBy && payBy.value;
    var outstanding = Number(expense.outstanding);
    if (!paidBy) {
      if (payError) { payError.textContent = 'Select the employee who paid this expense.'; payError.hidden = false; }
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      if (payError) { payError.textContent = 'Enter a valid payment amount.'; payError.hidden = false; }
      return;
    }
    if (amount > outstanding + 0.000001) {
      if (payError) { payError.textContent = 'Payment cannot exceed the outstanding balance of ' + money(outstanding, expense.currency) + '.'; payError.hidden = false; }
      return;
    }
    if (paySubmit) paySubmit.disabled = true;
    try {
      var res = await db.rpc('sf_exp_record_ledger_entry', {
        p_expense_id: expense.id,
        p_entry_type: 'payment',
        p_amount: amount,
        p_entry_date: (payDate && payDate.value) || localToday(),
        p_payment_method: (payMethod && payMethod.value) || null,
        p_reference_number: (payReference && payReference.value.trim()) || null,
        p_adjustment_direction: null,
        p_reason: null,
        p_notes: (payNotes && payNotes.value.trim()) || null,
        p_paid_by: paidBy
      });
      if (res.error) throw res.error;
      await loadExpenses();
      message('Payment recorded successfully.');
      selectedPayExpenseId = null;
      closeModal('sf-exp-modal-pay');
    } catch (error) {
      if (payError) { payError.textContent = rpcError(error); payError.hidden = false; }
      message(rpcError(error), true);
    } finally {
      if (paySubmit) paySubmit.disabled = false;
    }
  }
  async function handleReversePayment(entryId, amount) {
    if (!window.confirm('Reverse this payment of ' + money(amount, 'EGP') + '? The original ledger entry remains in the ledger.')) return;
    var buttons = Array.prototype.slice.call(document.querySelectorAll('.sf-exp-reverse-btn'));
    buttons.forEach(function (button) { button.disabled = true; });
    try {
      var res = await db.rpc('sf_exp_reverse_entry', {
        p_entry_id: entryId, p_entry_date: localToday(),
        p_reason: 'Payment reversal requested by the authorized user'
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

  var manageRulesToggle = $('sf-exp-manage-rules-toggle');
  var rulesManagement = $('sf-exp-rules-management');
  if (manageRulesToggle && rulesManagement) {
    manageRulesToggle.addEventListener('click', function () {
      var willOpen = rulesManagement.hidden;
      rulesManagement.hidden = !willOpen;
      manageRulesToggle.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
      manageRulesToggle.textContent = willOpen ? 'Close Recurring Setup' : 'Create Recurring Expense';
      if (willOpen) {
        loadRecurringRules().catch(function (error) {
          recurringMessage(rpcError(error), true);
        });
      }
    });
  }

  root.addEventListener('click', function (event) {
    var opener = event.target.closest('[data-sf-modal-open]');
    if (opener) {
      openModal(opener.getAttribute('data-sf-modal-open'), opener);
      return;
    }
    var closer = event.target.closest('[data-sf-modal-close]');
    if (closer) {
      var modal = closer.closest('.sf-exp-modal');
      if (modal) closeModal(modal.id);
    }
  });
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && activeModalId) closeModal(activeModalId);
  });

  if (form) form.addEventListener('submit', handleCreate);
  if (recurringForm) recurringForm.addEventListener('submit', handleCreateRecurring);
  if (recurringTbody) recurringTbody.addEventListener('click', function (event) {
    var edit = event.target.closest('.sf-exp-rule-edit');
    var toggle = event.target.closest('.sf-exp-rule-toggle');
    var id = edit ? edit.getAttribute('data-id') : (toggle && toggle.getAttribute('data-id'));
    if (!id) return;
    (edit ? editRecurringRule(id) : toggleRecurringRule(id)).catch(function (err) { recurringMessage(rpcError(err), true); });
  });
  if (categorySelect) categorySelect.addEventListener('change', updateCategoryFields);
  if (recurringCategory) recurringCategory.addEventListener('change', updateRecurringCategoryFields);
  var recurringIncreaseToggle = $('sf-exp-recurring-increase-enabled');
  if (recurringIncreaseToggle) recurringIncreaseToggle.addEventListener('change', updateRecurringCategoryFields);
  if (paySubmit) paySubmit.addEventListener('click', submitExpensePayment);
  if (recurringPaySubmit) recurringPaySubmit.addEventListener('click', submitRecurringOccurrencePayment);
  if (occurrenceTbody) occurrenceTbody.addEventListener('click', function (event) {
    var button = event.target.closest('.sf-exp-recurring-pay-btn');
    if (button) openRecurringOccurrencePayment(button.getAttribute('data-occurrence-id'), button);
  });
  if (tbody) tbody.addEventListener('click', function (event) {
    var payButton = event.target.closest('.sf-exp-pay-btn');
    if (payButton) {
      openExpensePayment(payButton.getAttribute('data-expense-id'), payButton);
      return;
    }
    var button = event.target.closest('.sf-exp-reverse-btn');
    if (button) handleReversePayment(button.getAttribute('data-entry-id'), button.getAttribute('data-amount'));
  });
  [filterStatus, filterCategory, filterFrom, filterTo, filterProperty].forEach(function (el) {
    if (el) el.addEventListener('change', function () {
      loadExpenses().catch(function (error) { message(rpcError(error), true); });
    });
  });
  if (dateInput) dateInput.value = localToday();
  if (payDate) payDate.value = localToday();
  initialize();
})();