/* StayFlow Expenses loader: fetch Create Expense form before starting the RPC module. */
(function () {
  'use strict';

  var root = document.getElementById('sf-financial');
  if (!root || root.dataset.expensesLoaderStarted === '1') return;
  root.dataset.expensesLoaderStarted = '1';

  var rawBase = 'https://raw.githubusercontent.com/greathazem1997-ops/stayflow-assets/main/';
  var coreUrl = 'https://raw.githack.com/greathazem1997-ops/stayflow-assets/main/stayflow-expenses-core.js?v=3';

  var fragments = [
    { mount: '#sf-exp-form-mount, .sf-exp-form-inner', file: 'stayflow-expense-form.html', required: ['id="sf-exp-form"', 'id="sf-exp-submit"'] },
    { mount: '#sf-exp-recurring-form-mount', file: 'stayflow-expense-recurring-form.html', required: ['id="sf-exp-recurring-form"', 'id="sf-exp-recurring-submit"'] },
    { mount: '#sf-exp-payment-form-mount', file: 'stayflow-expense-payment-form.html', required: ['id="sf-exp-payment-form"', 'id="sf-exp-payment-submit"'] }
  ];

  function showLoadError(message) {
    var box = document.getElementById('sf-exp-unavailable');
    if (box) {
      box.hidden = false;
      box.innerHTML = '<strong>Expense form could not be loaded.</strong><span></span>';
      var detail = box.querySelector('span');
      if (detail) detail.textContent = message;
    }
    var button = document.getElementById('sf-exp-submit');
    if (button) button.disabled = true;
    console.error('StayFlow Expenses Loader:', message);
  }

  async function start() {
    for (var i = 0; i < fragments.length; i++) {
      var item = fragments[i];
      var mount = root.querySelector(item.mount);
      if (!mount) {
        if (i === 0) throw new Error('Create Expense modal mount point was not found.');
        continue;
      }

      var response = await fetch(rawBase + item.file + '?v=1', {
        cache: 'no-store',
        credentials: 'omit'
      });
      if (!response.ok) {
        throw new Error(item.file + ' request failed with HTTP ' + response.status + '.');
      }

      var html = await response.text();
      if (!html || item.required.some(function (token) { return html.indexOf(token) === -1; })) {
        throw new Error(item.file + ' failed its content check.');
      }

      mount.innerHTML = html;
    }

    var expenseForm = document.getElementById('sf-exp-form');
    var expenseSubmit = document.getElementById('sf-exp-submit');
    if (!expenseForm || !expenseSubmit || expenseSubmit.form !== expenseForm) {
      throw new Error('Create Expense form was not inserted correctly.');
    }

    var recurringForm = document.getElementById('sf-exp-recurring-form');
    var paymentForm = document.getElementById('sf-exp-payment-form');
    if (root.querySelector('#sf-exp-recurring-form-mount') && !recurringForm) {
      throw new Error('Recurring Expense form was not inserted correctly.');
    }
    if (root.querySelector('#sf-exp-payment-form-mount') && !paymentForm) {
      throw new Error('Record Payment form was not inserted correctly.');
    }

    var script = document.createElement('script');
    script.src = coreUrl;
    script.async = false;
    script.onload = function () {
      root.dataset.expensesLoaderComplete = '1';
      console.info('StayFlow Expenses: all available forms loaded; Expenses core started.');
    };
    script.onerror = function () {
      showLoadError('The Expenses core JavaScript could not be loaded from GitHub.');
    };
    document.body.appendChild(script);
  }
  start().catch(function (error) {
    showLoadError(error && error.message ? error.message : String(error));
  });
})();
