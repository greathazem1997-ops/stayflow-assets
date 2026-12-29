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
  var billingAccountId = null;
  var isIndividualSaas = false;
  function scopeField(){return isIndividualSaas?'billing_account_id':'company_id';}
  function scopeValue(){return isIndividualSaas?billingAccountId:companyId;}
  var categories = [];
  var properties = [];
  var expenses = [];
  var ledgerEntries = [];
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
  var expensePaidBy = $('sf-exp-paid-by');
  var payDate = $('sf-exp-pay-date');
  var payMethod = $('sf-exp-pay-method');
  var payReference = $('sf-exp-pay-reference');
  var payNotes = $('sf-exp-pay-notes');
  var paySummary = $('sf-exp-pay-summary');
  var payError = $('sf-exp-pay-error');
  var paySubmit = $('sf-exp-pay-submit');
  var selectedPayExpenseId = null;
  var selectedEditExpenseId = null;
  var filterStatus = $('sf-exp-filter-status');
  var filterCategory = $('sf-exp-filter-category');
  var filterFrom = $('sf-exp-filter-from');
  var filterTo = $('sf-exp-filter-to');
  var filterProperty = $('sf-exp-filter-property');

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
      .eq(scopeField(),scopeValue())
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
          '<td data-label="Date">' + esc(e.expense_date) + '</td>' +
          '<td data-label="Title">' + esc(e.title) + '</td>' +
          '<td data-label="Category"><span class="sf-exp-cat">' + esc(category || '—') + '</span></td>' +
          '<td data-label="Property">' + esc(e.property_name || '—') + '</td>' +
          '<td data-label="Amount">' + money(e.amount, e.currency) + '</td>' +
          '<td data-label="Paid">' + money(e.paid, e.currency) + '</td>' +
          '<td data-label="Outstanding">' + money(e.outstanding, e.currency) + '</td>' +
          '<td data-label="Status"><span class="sf-exp-status sf-exp-status-' + esc(e.status) + '">' + esc(e.status.replace(/_/g, ' ')) + '</span></td>' +
          '<td data-label="Payment ledger">' + renderPaymentLedger(e) + '</td>' +
          '<td data-label="Actions" class="sf-exp-actions-cell">' +
            (['cancelled','voided'].indexOf(e.status) < 0 ? '<button type="button" class="sf-fin-btn sf-fin-btn-secondary sf-exp-edit-btn" data-expense-id="' + esc(e.id) + '">Edit</button> ' : '') +
            ((Number(e.outstanding) > 0 && ['paid','cancelled','voided'].indexOf(e.status) < 0) ? '<button type="button" class="sf-fin-btn sf-exp-pay-btn" data-expense-id="' + esc(e.id) + '">Pay</button>' : '') +
            (['cancelled','voided'].indexOf(e.status) >= 0 ? '<span class="sf-exp-helper">—</span>' : '') +
          '</td>' +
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
    var res = await db.rpc(isIndividualSaas?'sf_exp_get_expenses_personal':'sf_exp_get_expenses', args);
    if (res.error) throw res.error;
    expenses = res.data || [];
    await loadLedgerEntries();
    renderList();
  }
  async function loadReferenceData() {
    var results = await Promise.all([
      db.rpc(isIndividualSaas?'sf_exp_get_categories_personal':'sf_exp_get_categories'),
      db.from('properties').select('id, property_name').eq(scopeField(),scopeValue()).order('property_name').limit(1000)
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
  async function loadEmployees() {
    if(isIndividualSaas){employees=[];employeeNameById=Object.create(null);var paidByWrap=expensePaidBy&&expensePaidBy.closest('label');if(paidByWrap)paidByWrap.style.display='none';return;}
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
    if (expensePaidBy) {
      expensePaidBy.innerHTML = '<option value="">Not specified</option>' + employees.map(function (employee) {
        return '<option value="' + esc(employee.id) + '">' + esc(employee.full_name || 'Employee') + '</option>';
      }).join('');
      expensePaidBy.required = false;
      expensePaidBy.disabled = false;
    }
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
        .select('company_id, company_saas_access, role, is_active, is_platform_admin, is_super_admin')
        .eq('id', user.id).maybeSingle();
      if (profileResult.error) throw profileResult.error;
      var profile = profileResult.data;
      if (!profile || profile.is_active !== true || profile.is_platform_admin === true) {
        throw new Error('An active account is required to access Expenses.');
      }
      companyId = profile.company_id || null;
      isIndividualSaas = !companyId && profile.company_saas_access !== true;
      if (isIndividualSaas) {
        var accountResult=await db.rpc('sf_pm_current_billing_account_id');
        if(accountResult.error)throw accountResult.error;
        if(!accountResult.data)throw new Error('An active Individual SaaS subscription is required.');
        billingAccountId=accountResult.data;
      } else if (!companyId || (profile.role !== 'owner' && profile.role !== 'admin')) {
        throw new Error('Expenses access requires an active company owner or admin.');
      }

      await loadEmployees();
      await loadReferenceData();
      await loadExpenses();
      var unavailable = $('sf-exp-unavailable');
      if (unavailable) unavailable.hidden = true;
      var subtitle = document.querySelector('.sf-exp-form-card .sf-fin-card-subtitle');
      if (subtitle) subtitle.textContent = isIndividualSaas ? 'Personal account expenses · saved to Hostavation' : 'Company expenses · saved to StayFlow';
      var submit = $('sf-exp-submit');
      if (submit) submit.disabled = false;
    } catch (error) {
      console.error('Expenses Init Error:', error);
      message(rpcError(error), true);
      formError(rpcError(error));
    }
  }
  function resetExpenseEditor() {
    selectedEditExpenseId = null;
    var title = $('sf-exp-modal-create-title');
    var submit = $('sf-exp-submit');
    var reset = $('sf-exp-reset');
    if (title) title.textContent = 'Create Expense';
    if (submit) submit.textContent = 'Save Expense';
    if (reset) reset.hidden = false;
  }
  function openExpenseEdit(expenseId, trigger) {
    var expense = expenses.find(function (item) { return item.id === expenseId; });
    if (!expense || ['cancelled','voided'].indexOf(expense.status) >= 0) return;
    selectedEditExpenseId = expense.id;
    formError('');
    titleInput.value = expense.title || '';
    categorySelect.value = expense.category_id || '';
    updateCategoryFields();
    customInput.value = expense.custom_category_name || '';
    propertySelect.value = expense.property_id || '';
    dateInput.value = expense.expense_date || '';
    amountInput.value = String(Number(expense.amount || 0));
    currencyInput.value = (expense.currency || 'EGP').toUpperCase();
    descriptionInput.value = expense.description || '';
    if (expensePaidBy) expensePaidBy.value = expense.paid_by || '';
    var hasLedger = ledgerEntries.some(function (entry) { return entry.expense_id === expense.id; });
    currencyInput.disabled = hasLedger;
    var title = $('sf-exp-modal-create-title');
    var submit = $('sf-exp-submit');
    var reset = $('sf-exp-reset');
    if (title) title.textContent = 'Edit Expense';
    if (submit) submit.textContent = 'Save Changes';
    if (reset) reset.hidden = true;
    if (hasLedger) formError('This expense has payment history. Currency is locked, and the amount cannot be reduced below the net paid amount.');
    openModal('sf-exp-modal-create', trigger);
  }
  async function handleCreate(event) {
    event.preventDefault();
    formError('');
    var cat = selectedCategory();
    if (!cat) return formError('Choose an expense category.');
    if (!titleInput.value.trim()) return formError('Enter an expense title.');
    if (!dateInput.value) return formError('Choose the expense date.');
    if (!amountInput.value || Number(amountInput.value) <= 0) return formError('Enter a valid amount.');
    if (cat.slug === 'apartment_rent') return formError('Apartment Rent will be managed through Company Leases.');
    if (cat.slug === 'other' && !customInput.value.trim()) return formError('Enter a custom category name for Other.');

    var button = $('sf-exp-submit');
    if (button) button.disabled = true;
    try {
      var payload = {
        p_category_id: cat.id,
        p_title: titleInput.value.trim(),
        p_expense_date: dateInput.value,
        p_amount: Number(amountInput.value),
        p_currency: (currencyInput.value || 'EGP').trim().toUpperCase(),
        p_property_id: propertySelect.value || null,
        p_custom_category_name: customInput.value.trim() || null,
        p_description: descriptionInput.value.trim() || null,
        p_paid_by: expensePaidBy && expensePaidBy.value || null
      };
      var isEditing = !!selectedEditExpenseId;
      var res = isEditing
        ? await db.rpc(isIndividualSaas?'sf_exp_update_expense_personal':'sf_exp_update_expense', Object.assign({ p_expense_id: selectedEditExpenseId }, payload))
        : await db.rpc(isIndividualSaas?'sf_exp_create_expense_personal':'sf_exp_create_expense', payload);
      if (res.error) throw res.error;
      form.reset();
      currencyInput.disabled = false;
      currencyInput.value = 'EGP';
      dateInput.value = localToday();
      updateCategoryFields();
      await loadExpenses();
      formError('');
      message(isEditing ? 'Expense updated successfully.' : 'Expense saved successfully.');
      resetExpenseEditor();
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
      var res = await db.rpc(isIndividualSaas?'sf_exp_record_ledger_entry_personal':'sf_exp_record_ledger_entry', {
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
  function confirmExpenseAction(messageText) {
    return new Promise(function(resolve) {
      var overlay=document.createElement('div');
      overlay.style.cssText='position:fixed;inset:0;z-index:100000;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(20,24,16,.48);backdrop-filter:blur(8px);';
      var dialog=document.createElement('div');
      dialog.style.cssText='width:min(420px,100%);background:#F7F4EC;color:#27301D;border:1px solid rgba(89,102,58,.25);border-radius:18px;padding:22px;box-shadow:0 18px 60px rgba(0,0,0,.22);';
      var messageNode=document.createElement('p');messageNode.textContent=messageText;messageNode.style.cssText='margin:0;line-height:1.55';
      var actions=document.createElement('div');actions.style.cssText='display:flex;justify-content:flex-end;gap:10px;margin-top:20px';
      var cancel=document.createElement('button');cancel.type='button';cancel.textContent='Cancel';cancel.style.cssText='padding:10px 16px;border:1px solid #C8CDBB;border-radius:10px;background:transparent;color:#27301D';
      var confirm=document.createElement('button');confirm.type='button';confirm.textContent='Continue';confirm.style.cssText='padding:10px 16px;border:0;border-radius:10px;background:#59663A;color:#F7F4EC;font-weight:600';
      actions.appendChild(cancel);actions.appendChild(confirm);dialog.appendChild(messageNode);dialog.appendChild(actions);overlay.appendChild(dialog);document.body.appendChild(overlay);
      function finish(value){if(overlay.parentNode)overlay.parentNode.removeChild(overlay);resolve(value);}
      cancel.addEventListener('click',function(){finish(false);});
      confirm.addEventListener('click',function(){finish(true);});
      overlay.addEventListener('click',function(event){if(event.target===overlay)finish(false);});
    });
  }
  async function handleReversePayment(entryId, amount) {
    if (!(await confirmExpenseAction('Reverse this payment of ' + money(amount, 'EGP') + '? The original ledger entry remains in the ledger.'))) return;
    var buttons = Array.prototype.slice.call(document.querySelectorAll('.sf-exp-reverse-btn'));
    buttons.forEach(function (button) { button.disabled = true; });
    try {
      var res = await db.rpc(isIndividualSaas?'sf_exp_reverse_entry_personal':'sf_exp_reverse_entry', {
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

  root.addEventListener('click', function (event) {
    var opener = event.target.closest('[data-sf-modal-open]');
    if (opener) {
      if (opener.getAttribute('data-sf-modal-open') === 'sf-exp-modal-create') {
        resetExpenseEditor();
        if (form) form.reset();
        if (currencyInput) currencyInput.disabled = false;
        if (currencyInput) currencyInput.value = 'EGP';
        if (dateInput) dateInput.value = localToday();
        updateCategoryFields();
        formError('');
      }
      openModal(opener.getAttribute('data-sf-modal-open'), opener);
      return;
    }
    var closer = event.target.closest('[data-sf-modal-close]');
    if (closer) {
      var modal = closer.closest('.sf-exp-modal');
      if (modal) {
        closeModal(modal.id);
        if (modal.id === 'sf-exp-modal-create') {
          resetExpenseEditor();
          if (currencyInput) currencyInput.disabled = false;
        }
      }
    }
  });
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && activeModalId) closeModal(activeModalId);
  });

  if (form) form.addEventListener('submit', handleCreate);
  if (categorySelect) categorySelect.addEventListener('change', updateCategoryFields);
  if (paySubmit) paySubmit.addEventListener('click', submitExpensePayment);
  if (tbody) tbody.addEventListener('click', function (event) {
    var editButton = event.target.closest('.sf-exp-edit-btn');
    if (editButton) {
      openExpenseEdit(editButton.getAttribute('data-expense-id'), editButton);
      return;
    }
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