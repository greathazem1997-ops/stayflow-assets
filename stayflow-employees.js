
(function () {
  'use strict';

  var root = document.getElementById('sf-employees');

  if (!root || root.dataset.initialized === '1') return;

  root.dataset.initialized = '1';

  var modal = document.getElementById('sf-employee-modal');
  var form = document.getElementById('sf-employee-form');

  window.sfOpenEmployeeModal = function () {
    if (!modal) return;

    modal.classList.add('open');

    var nameInput = document.getElementById('sf-employee-name');

    if (nameInput) {
      setTimeout(function () {
        nameInput.focus();
      }, 100);
    }
  };

  window.sfCloseEmployeeModal = function () {
    if (!modal) return;

    modal.classList.remove('open');

    if (form) {
      form.reset();
    }
  };

  // Close when clicking outside the modal box.
  if (modal) {
    modal.addEventListener('click', function (event) {
      if (event.target === modal) {
        window.sfCloseEmployeeModal();
      }
    });
  }

  // Close with Escape key.
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && modal && modal.classList.contains('open')) {
      window.sfCloseEmployeeModal();
    }
  });

  // Prevent form submission until database integration is added.
  if (form) {
    form.addEventListener('submit', function (event) {
      event.preventDefault();

      var notice = document.getElementById('sf-employee-notice');

      if (notice) {
        notice.textContent = 'Employee creation will be enabled after database integration.';
        notice.className = 'sf-emp-notice';
        notice.style.display = 'block';
        notice.style.background = '#FFF4DF';
        notice.style.color = '#856404';
      }
    });
  }

})();
