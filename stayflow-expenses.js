/* StayFlow Expenses loader: fetch Create Expense form before starting the RPC module. */
(function () {
  'use strict';

  var root = document.getElementById('sf-financial');
  if (!root || root.dataset.expensesLoaderStarted === '1') return;
  root.dataset.expensesLoaderStarted = '1';

  var rawBase = 'https://raw.githubusercontent.com/greathazem1997-ops/stayflow-assets/main/';
  var fragmentUrl = rawBase + 'stayflow-expense-form.html?v=1';
  var coreUrl = rawBase + 'stayflow-expenses-core.js?v=1';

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
    var mount = root.querySelector('.sf-exp-form-inner');
    if (!mount) throw new Error('Create Expense mount point .sf-exp-form-inner was not found.');

    var response = await fetch(fragmentUrl, { cache: 'no-store', credentials: 'omit' });
    if (!response.ok) throw new Error('GitHub form request failed with HTTP ' + response.status + '.');
    var html = await response.text();
    if (!html || html.indexOf('id="sf-exp-form"') === -1 ||
        html.indexOf('id="sf-exp-submit"') === -1) {
      throw new Error('The downloaded form fragment failed its content check.');
    }

    mount.innerHTML = html;
    var form = document.getElementById('sf-exp-form');
    var submit = document.getElementById('sf-exp-submit');
    if (!form || !submit || submit.form !== form) {
      throw new Error('Create Expense form was inserted but its submit button is not associated with it.');
    }

    var script = document.createElement('script');
    script.src = coreUrl;
    script.async = false;
    script.onload = function () {
      root.dataset.expensesLoaderComplete = '1';
      console.info('StayFlow Expenses: form loaded from GitHub; Expenses core started.');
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
