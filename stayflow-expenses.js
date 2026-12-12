/* =====================================================
   STAYFLOW - EXPENSES MANAGEMENT (LOCAL MVP)
   Isolated UI controller. No Supabase calls. Validates input,
   drives filters, and shows unavailable states.
   ===================================================== */

(function () {
  'use strict';

  // ---------------------------------------------------------------
  // State
  // ---------------------------------------------------------------

  var expenses = [];
  var activeCategoryId = 'apartment_rent';
  var propertyFilter = '';
  var dateRange = { from: '', to: '' };
  var statusFilter = 'all';

  // ---------------------------------------------------------------
  // DOM
  // ---------------------------------------------------------------

  var form = document.getElementById('sf-exp-form');
  var categorySelect = document.getElementById('sf-exp-category');
  var customCategoryWrap = document.getElementById('sf-exp-custom-category-wrap');
  var propertySelect = document.getElementById('sf-exp-property');
  var dateInput = document.getElementById('sf-exp-date');
  var amountInput = document.getElementById('sf-exp-amount');
  var currencyInput = document.getElementById('sf-exp-currency');
  var descriptionInput = document.getElementById('sf-exp-description');
  var titleInput = document.getElementById('sf-exp-title');
  var errorBox = document.getElementById('sf-exp-form-error');
  var listState = document.getElementById('sf-exp-list-state');
  var filterStatus = document.getElementById('sf-exp-filter-status');
  var filterCategory = document.getElementById('sf-exp-filter-category');
  var filterFrom = document.getElementById('sf-exp-filter-from');
  var filterTo = document.getElementById('sf-exp-filter-to');

  // ---------------------------------------------------------------
  // Category definitions (mirrors future expense_categories table)
  // ---------------------------------------------------------------

  var CATEGORIES = [
    { id: 'apartment_rent', name: 'Apartment Rent', requiredProperty: true },
    { id: 'maintenance', name: 'Maintenance', requiredProperty: false },
    { id: 'utilities', name: 'Utilities', requiredProperty: false },
    { id: 'supplies', name: 'Supplies', requiredProperty: false },
    { id: 'marketing', name: 'Marketing', requiredProperty: false },
    { id: 'other', name: 'Other', requiredProperty: false }
  ];

  var PROPERTIES = [
    { id: 'prop-1', name: 'Apartment 101' },
    { id: 'prop-2', name: 'Apartment 102' },
    { id: 'prop-3', name: 'Office Space' },
    { id: 'prop-4', name: 'Warehouse' }
  ];

  // ---------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------

  function showError(message) {
    if (!errorBox) return;
    errorBox.textContent = message;
    errorBox.hidden = false;
  }

  function clearError() {
    if (!errorBox) return;
    errorBox.hidden = true;
    errorBox.textContent = '';
  }

  function getCategory(id) {
    return CATEGORIES.find(function (c) { return c.id === id; });
  }

  function renderCategoryOptions() {
    var html = '';
    CATEGORIES.forEach(function (cat) {
      html += '<option value="' + cat.id + '">' + cat.name + '</option>';
    });
    categorySelect.innerHTML = html;
  }

  function updateCustomCategoryVisibility() {
    var cat = getCategory(activeCategoryId);
    if (cat && cat.id === 'other') {
      customCategoryWrap.hidden = false;
    } else {
      customCategoryWrap.hidden = true;
    }
  }

  function renderPropertyOptions() {
    var html = '<option value="">No property (company-wide)</option>';
    PROPERTIES.forEach(function (p) {
      html += '<option value="' + p.id + '">' + p.name + '</option>';
    });
    propertySelect.innerHTML = html;
  }

  function validate() {
    if (!dateInput.value) {
      showError('Please choose the expense date.');
      return false;
    }
    if (!categorySelect.value) {
      showError('Please choose a category.');
      return false;
    }
    var cat = getCategory(activeCategoryId);
    if (cat && cat.requiredProperty && !propertySelect.value) {
      showError('Apartment Rent requires a property.');
      return false;
    }
    if (!amountInput.value || isNaN(amountInput.value) || Number(amountInput.value) <= 0) {
      showError('Amount must be a positive number.');
      return false;
    }
    return true;
  }

  function formatAmount(value) {
    var num = Number(value);
    return num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  // ---------------------------------------------------------------
  // Form handling
  // ---------------------------------------------------------------

  function handleSubmit(event) {
    event.preventDefault();
    clearError();
    if (!validate()) return;

    var cat = getCategory(activeCategoryId);
    var expense = {
      id: 'exp-' + Date.now(),
      date: dateInput.value,
      categoryId: cat.id,
      categoryName: cat.name,
      propertyId: propertySelect.value || null,
      amount: Number(amountInput.value),
      currency: currencyInput.value || 'EGP',
      description: descriptionInput.value.trim() || '',
      status: 'draft',
      createdAt: new Date().toISOString()
    };

    expenses.push(expense);
    showNotice('Expense added locally: ' + expense.categoryName + ' · ' + expense.currency + ' ' + formatAmount(expense.amount));
    renderList();
    resetForm();
  }

  function resetForm() {
    if (form) form.reset();
    dateInput.value = new Date().toISOString().split('T')[0];
    categorySelect.value = activeCategoryId;
    updateCustomCategoryVisibility();
    clearError();
  }

  // ---------------------------------------------------------------
  // List rendering and filtering
  // ---------------------------------------------------------------

  function renderList() {
    var filtered = expenses.filter(function (e) {
      if (statusFilter !== 'all' && e.status !== statusFilter) return false;
      if (activeCategoryId && e.categoryId !== activeCategoryId) return false;
      if (propertyFilter && e.propertyId !== propertyFilter) return false;
      if (dateRange.from && e.date < dateRange.from) return false;
      if (dateRange.to && e.date > dateRange.to) return false;
      return true;
    });

    var html = '';
    if (!filtered.length) {
      html = '<tr><td colspan="8" class="sf-fin-empty">No matching expenses.</td></tr>';
    } else {
      filtered.forEach(function (exp) {
        var statusClass = exp.status === 'draft' ? ' sf-exp-status-draft' : '';
        html += '<tr>' +
          '<td>' + exp.date + '</td>' +
          '<td>' + exp.categoryName + '</td>' +
          '<td>' + (exp.propertyId ? PROPERTIES.find(function(p){return p.id===exp.propertyId;}).name : '—') + '</td>' +
          '<td>' + (exp.description || '—') + '</td>' +
          '<td>' + exp.currency + ' ' + formatAmount(exp.amount) + '</td>' +
          '<td>' + (exp.paidAmount || 0) + '/' + formatAmount(exp.amount) + '</td>' +
          '<td>' + formatAmount(exp.amount - (exp.paidAmount || 0)) + '</td>' +
          '<td><span class="sf-exp-status' + statusClass + '">' + exp.status + '</span></td>' +
        '</tr>';
      });
    }
    var tbody = document.getElementById('sf-exp-tbody');
    if (tbody) tbody.innerHTML = html;
    if (listState) listState.textContent = filtered.length + ' local records';
  }

  // ---------------------------------------------------------------
  // Event listeners
  // ---------------------------------------------------------------

  if (form) {
    form.addEventListener('submit', handleSubmit);
    form.addEventListener('reset', function() {
      window.setTimeout(resetForm, 0);
    });
  }

  if (categorySelect) {
    categorySelect.addEventListener('change', function(e) {
      activeCategoryId = e.target.value;
      updateCustomCategoryVisibility();
      clearError();
    });
  }

  if (propertySelect) {
    propertySelect.addEventListener('change', clearError);
  }

  if (filterStatus) {
    filterStatus.addEventListener('change', function(e) {
      statusFilter = e.target.value;
      renderList();
    });
  }

  if (filterCategory) {
    filterCategory.addEventListener('change', function(e) {
      var val = e.target.value === 'all' ? '' : e.target.value;
      propertyFilter = val;
      renderList();
    });
  }

  if (filterFrom) {
    filterFrom.addEventListener('change', function(e) {
      dateRange.from = e.target.value;
      renderList();
    });
  }

  if (filterTo) {
    filterTo.addEventListener('change', function(e) {
      dateRange.to = e.target.value;
      renderList();
    });
  }

  // ---------------------------------------------------------------
  // Initialization
  // ---------------------------------------------------------------

  renderCategoryOptions();
  renderPropertyOptions();
  activeCategoryId = categorySelect.value;
  updateCustomCategoryVisibility();
  dateInput.value = new Date().toISOString().split('T')[0];
  renderList();
})();