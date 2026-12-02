
(function () {
  'use strict';

  var root = document.getElementById('sf-guests');

  if (!root || root.dataset.initialized === '1') return;
  root.dataset.initialized = '1';

  var db = null;
  var profile = null;
  var guests = [];
  var returningGuestsCount = 0;
  var guestReservationCounts = {};

  var tableBody = document.getElementById('sf-guests-table-body');
  var searchInput = document.getElementById('sf-guests-search');
  var addButton = document.getElementById('sf-guest-add-btn');

  var totalElement = document.getElementById('sf-guests-total');
  var newElement = document.getElementById('sf-guests-new');
  var returningElement = document.getElementById('sf-guests-returning');

  var modal = null;
  var isSaving = false;

  /* ==============================
     HELPERS
  ============================== */

  function escapeHTML(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
      }[c];
    });
  }

  function waitForStayFlowReady(timeoutMs) {
    return new Promise(function (resolve, reject) {
      var attempts = 0;
      var maxAttempts = Math.ceil(timeoutMs / 100);

      var timer = setInterval(function () {
        attempts++;

        var client = window.StayFlowSupabase;

        if (
          client &&
          typeof client.from === 'function' &&
          client.auth
        ) {
          clearInterval(timer);

          Promise.resolve(window.StayFlowReady)
            .then(function () {
              var readyClient = window.StayFlowSupabase;

              if (
                !readyClient ||
                typeof readyClient.from !== 'function' ||
                !readyClient.auth
              ) {
                reject(new Error('Supabase client was not initialized correctly.'));
                return;
              }

              resolve(readyClient);
            })
            .catch(reject);

        } else if (attempts >= maxAttempts) {
          clearInterval(timer);
          reject(new Error('StayFlow authentication did not finish loading.'));
        }
      }, 100);
    });
  }

  function showError(message) {
    if (!tableBody) return;

    tableBody.innerHTML =
      '<tr><td colspan="5" class="sf-guests-empty">' +
      escapeHTML(message) +
      '</td></tr>';
  }

  function isValidReservation(status) {
    var normalized = String(status || '').toLowerCase().trim();

    return normalized !== 'cancelled' &&
           normalized !== 'no show';
  }

  function showNotice(message, type) {
    var notice = modal && modal.querySelector('.sf-guest-modal-notice');

    if (!notice) return;

    notice.textContent = message;
    notice.className = 'sf-guest-modal-notice ' + (type || '');
    notice.style.display = 'block';
  }

  /* ==============================
     MODAL
  ============================== */

  function createModal() {
    if (modal) return;

    modal = document.createElement('div');
    modal.id = 'sf-guest-modal';

    modal.innerHTML = `
      <div class="sf-guest-modal-overlay"></div>

      <div class="sf-guest-modal-dialog" role="dialog" aria-modal="true" aria-labelledby="sf-guest-modal-title">

        <div class="sf-guest-modal-header">
          <div>
            <h2 id="sf-guest-modal-title">Add New Guest</h2>
            <p>Enter the guest's information below</p>
          </div>
          <button type="button" class="sf-guest-modal-close" aria-label="Close">&times;</button>
        </div>

        <div class="sf-guest-modal-notice" style="display:none"></div>

        <form id="sf-guest-form">

          <div class="sf-guest-form-grid">

            <div class="sf-guest-field">
              <label for="sf-guest-full-name">Full Name *</label>
              <input id="sf-guest-full-name" name="full_name" type="text" required maxlength="200" placeholder="Guest full name">
            </div>

            <div class="sf-guest-field">
              <label for="sf-guest-phone">Phone Number *</label>
              <input id="sf-guest-phone" name="phone" type="tel" required maxlength="40" placeholder="+20...">
            </div>

            <div class="sf-guest-field">
              <label for="sf-guest-email">Email Address</label>
              <input id="sf-guest-email" name="email" type="email" maxlength="254" placeholder="guest@example.com">
            </div>

            <div class="sf-guest-field">
              <label for="sf-guest-nationality">Nationality</label>
              <input id="sf-guest-nationality" name="nationality" type="text" maxlength="100" placeholder="Nationality">
            </div>

            <div class="sf-guest-field">
              <label for="sf-guest-document-type">Document Type</label>
              <select id="sf-guest-document-type" name="document_type">
                <option value="">Select document type</option>
                <option value="National ID">National ID</option>
                <option value="Passport">Passport</option>
                <option value="Other">Other</option>
              </select>
            </div>

            <div class="sf-guest-field">
              <label for="sf-guest-document-number">Document Number</label>
              <input id="sf-guest-document-number" name="document_number" type="text" maxlength="100" placeholder="Document number">
            </div>
<div class="sf-guest-field sf-guest-field-full">
  <label for="sf-guest-document-file">Upload ID Document</label>
  <input
    id="sf-guest-document-file"
    name="document_file"
    type="file"
    accept="image/*,.pdf"
  >
  <small style="color:#77786e;font-size:11px;">
    Upload a guest ID image or PDF document.
  </small>
</div>
            <div class="sf-guest-field sf-guest-field-full">
              <label for="sf-guest-notes">Notes</label>
              <textarea id="sf-guest-notes" name="notes" rows="3" maxlength="2000" placeholder="Additional information..."></textarea>
            </div>

          </div>

          <div class="sf-guest-modal-actions">
            <button type="button" class="sf-guest-cancel-btn">Cancel</button>
            <button type="submit" class="sf-guest-save-btn">Save Guest</button>
          </div>

        </form>
      </div>
    `;

    document.body.appendChild(modal);

    var style = document.createElement('style');

    style.id = 'sf-guest-modal-styles';

    style.textContent = `
      #sf-guest-modal {
        position: fixed;
        inset: 0;
        z-index: 99999;
        display: none;
        align-items: center;
        justify-content: center;
        padding: 20px;
        font-family: Arial, sans-serif;
      }

      #sf-guest-modal.sf-guest-modal-open {
        display: flex;
      }

      #sf-guest-modal .sf-guest-modal-overlay {
        position: absolute;
        inset: 0;
        background: rgba(20, 22, 16, .55);
      }

      #sf-guest-modal .sf-guest-modal-dialog {
        position: relative;
        width: 100%;
        max-width: 650px;
        max-height: 90vh;
        overflow-y: auto;
        background: #F7F4EC;
        border-radius: 12px;
        padding: 26px;
        box-shadow: 0 15px 50px rgba(0,0,0,.2);
        color: #292B25;
      }

      #sf-guest-modal .sf-guest-modal-header {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        gap: 15px;
        margin-bottom: 22px;
      }

      #sf-guest-modal .sf-guest-modal-header h2 {
        margin: 0 0 6px;
        color: #59663A;
        font-size: 22px;
      }

      #sf-guest-modal .sf-guest-modal-header p {
        margin: 0;
        color: #77786e;
        font-size: 13px;
      }

      #sf-guest-modal .sf-guest-modal-close {
        border: 0;
        background: transparent;
        color: #59663A;
        font-size: 28px;
        cursor: pointer;
      }

      #sf-guest-modal .sf-guest-form-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 17px;
      }

      #sf-guest-modal .sf-guest-field {
        display: flex;
        flex-direction: column;
        gap: 7px;
        min-width: 0;
      }

      #sf-guest-modal .sf-guest-field-full {
        grid-column: 1 / -1;
      }

      #sf-guest-modal .sf-guest-field label {
        color: #46532E;
        font-size: 12px;
        font-weight: 700;
      }

      #sf-guest-modal .sf-guest-field input,
      #sf-guest-modal .sf-guest-field select,
      #sf-guest-modal .sf-guest-field textarea {
        width: 100%;
        min-height: 43px;
        box-sizing: border-box;
        padding: 10px 12px;
        border: 1px solid #dddccd;
        border-radius: 7px;
        background: #fff;
        color: #292B25;
        font: inherit;
        font-size: 13px;
      }

      #sf-guest-modal .sf-guest-field textarea {
        resize: vertical;
      }

      #sf-guest-modal .sf-guest-field input:focus,
      #sf-guest-modal .sf-guest-field select:focus,
      #sf-guest-modal .sf-guest-field textarea:focus {
        outline: none;
        border-color: #59663A;
        box-shadow: 0 0 0 2px rgba(89,102,58,.12);
      }

      #sf-guest-modal .sf-guest-modal-actions {
        display: flex;
        justify-content: flex-end;
        gap: 10px;
        margin-top: 25px;
      }

      #sf-guest-modal .sf-guest-modal-actions button {
        min-height: 42px;
        padding: 10px 20px;
        border-radius: 7px;
        font-weight: 700;
        cursor: pointer;
      }

      #sf-guest-modal .sf-guest-cancel-btn {
        border: 1px solid #d8d6ca;
        background: #fff;
        color: #59663A;
      }

      #sf-guest-modal .sf-guest-save-btn {
        border: 1px solid #59663A;
        background: #59663A;
        color: #fff;
      }

      #sf-guest-modal .sf-guest-save-btn:disabled {
        opacity: .6;
        cursor: wait;
      }

      #sf-guest-modal .sf-guest-modal-notice {
        margin-bottom: 16px;
        padding: 11px 13px;
        border-radius: 7px;
        font-size: 13px;
      }

      #sf-guest-modal .sf-guest-modal-notice.error {
        display: block;
        background: #f8e6e3;
        color: #8d3028;
      }

      #sf-guest-modal .sf-guest-modal-notice.success {
        display: block;
        background: #e8eddf;
        color: #46532e;
      }

      @media(max-width:600px) {
        #sf-guest-modal {
          padding: 10px;
        }

        #sf-guest-modal .sf-guest-modal-dialog {
          padding: 20px 16px;
          max-height: 94vh;
        }

        #sf-guest-modal .sf-guest-form-grid {
          grid-template-columns: 1fr;
        }

        #sf-guest-modal .sf-guest-field-full {
          grid-column: auto;
        }
      }
    `;

    document.head.appendChild(style);

    modal.querySelector('.sf-guest-modal-overlay')
      .addEventListener('click', closeModal);

    modal.querySelector('.sf-guest-modal-close')
      .addEventListener('click', closeModal);

    modal.querySelector('.sf-guest-cancel-btn')
      .addEventListener('click', closeModal);

    modal.querySelector('#sf-guest-form')
      .addEventListener('submit', saveGuest);
  }

  function openModal() {
    createModal();

    modal.classList.add('sf-guest-modal-open');
    document.body.style.overflow = 'hidden';

    var nameInput = modal.querySelector('#sf-guest-full-name');

    if (nameInput) {
      setTimeout(function () {
        nameInput.focus();
      }, 50);
    }
  }

  function closeModal() {
    if (!modal || isSaving) return;

    modal.classList.remove('sf-guest-modal-open');
    document.body.style.overflow = '';

    var form = modal.querySelector('#sf-guest-form');

    if (form) form.reset();

    var notice = modal.querySelector('.sf-guest-modal-notice');

    if (notice) {
      notice.style.display = 'none';
      notice.textContent = '';
    }
  }

  /* ==============================
     SAVE GUEST
  ============================== */

  async function saveGuest(event) {
    event.preventDefault();

    if (isSaving) return;

    var form = event.currentTarget;

    if (!form.reportValidity()) return;

    var fullName = form.elements.full_name.value.trim();
    var phone = form.elements.phone.value.trim();
    var email = form.elements.email.value.trim();
    var nationality = form.elements.nationality.value.trim();
    var documentType = form.elements.document_type.value;
    var documentNumber = form.elements.document_number.value.trim();
    var notes = form.elements.notes.value.trim();

    if (!fullName || !phone) {
      showNotice('Full name and phone number are required.', 'error');
      return;
    }

    isSaving = true;

    var saveButton = modal.querySelector('.sf-guest-save-btn');
    saveButton.disabled = true;
    saveButton.textContent = 'Saving...';

    try {
      var duplicateQuery = await db
        .from('guests')
        .select('id')
        .eq('company_id', profile.company_id)
        .eq('phone', phone)
        .limit(1);

      if (duplicateQuery.error) throw duplicateQuery.error;

      if (duplicateQuery.data && duplicateQuery.data.length) {
        showNotice('A guest with this phone number already exists in your company.', 'error');
        return;
      }

      var insertResult = await db
        .from('guests')
        .insert({
          company_id: profile.company_id,
          full_name: fullName,
          phone: phone,
          email: email || null,
          nationality: nationality || null,
          document_type: documentType || null,
          document_number: documentNumber || null,
          notes: notes || null
        })
        .select('id, full_name, phone, email, nationality, created_at')
        .single();

      if (insertResult.error) throw insertResult.error;

      showNotice('Guest added successfully.', 'success');

      await loadGuests();

      setTimeout(function () {
        closeModal();
      }, 700);

    } catch (error) {
      console.error('StayFlow Add Guest Error:', error);

      showNotice(
        error.message || 'Could not save guest. Please try again.',
        'error'
      );

    } finally {
      isSaving = false;

      if (saveButton) {
        saveButton.disabled = false;
        saveButton.textContent = 'Save Guest';
      }
    }
  }

  /* ==============================
     STATISTICS
  ============================== */

  function renderStats() {
    if (totalElement) {
      totalElement.textContent = guests.length;
    }

    if (newElement) {
      var now = new Date();
      var firstDay = new Date(
        now.getFullYear(),
        now.getMonth(),
        1
      );

      var newGuests = guests.filter(function (guest) {
        if (!guest.created_at) return false;

        return new Date(guest.created_at) >= firstDay;
      }).length;

      newElement.textContent = newGuests;
    }

    if (returningElement) {
      returningElement.textContent = returningGuestsCount;
    }
  }

  /* ==============================
     LOAD RESERVATION COUNTS
  ============================== */

  async function loadReturningGuests() {
    var allReservations = [];
    var pageSize = 1000;
    var offset = 0;

    guestReservationCounts = {};

    while (true) {
      var result = await db
        .from('reservations')
        .select('guest_id, reservation_status')
        .eq('company_id', profile.company_id)
        .not('guest_id', 'is', null)
        .range(offset, offset + pageSize - 1);

      if (result.error) throw result.error;

      var batch = result.data || [];

      allReservations = allReservations.concat(batch);

      if (batch.length < pageSize) break;

      offset += pageSize;
    }

    allReservations.forEach(function (reservation) {
      if (!reservation.guest_id) return;

      if (!isValidReservation(reservation.reservation_status)) {
        return;
      }

      var guestId = String(reservation.guest_id);

      guestReservationCounts[guestId] =
        (guestReservationCounts[guestId] || 0) + 1;
    });

    returningGuestsCount = guests.filter(function (guest) {
      return (guestReservationCounts[String(guest.id)] || 0) >= 2;
    }).length;
  }

  /* ==============================
     GUEST TYPE BADGE
  ============================== */

  function getGuestTypeBadge(guest) {
    var count = guestReservationCounts[String(guest.id)] || 0;

    if (count >= 2) {
      return '<span style="' +
        'display:inline-block;' +
        'margin-top:5px;' +
        'padding:3px 9px;' +
        'border-radius:20px;' +
        'background:#e8eddf;' +
        'color:#46532e;' +
        'font-size:10px;' +
        'font-weight:600;' +
        '">' +
        'Returning Guest' +
        '</span>';
    }

    return '<span style="' +
      'display:inline-block;' +
      'margin-top:5px;' +
      'padding:3px 9px;' +
      'border-radius:20px;' +
      'background:#f0eee7;' +
      'color:#777467;' +
      'font-size:10px;' +
      'font-weight:600;' +
      '">' +
      'New Guest' +
      '</span>';
  }

  /* ==============================
     TABLE
  ============================== */

  function renderTable() {
    if (!tableBody) return;

    var search = searchInput
      ? searchInput.value.trim().toLowerCase()
      : '';

    var filtered = guests.filter(function (guest) {
      return (
        !search ||
        String(guest.full_name || '').toLowerCase().includes(search) ||
        String(guest.phone || '').toLowerCase().includes(search) ||
        String(guest.email || '').toLowerCase().includes(search) ||
        String(guest.nationality || '').toLowerCase().includes(search)
      );
    });

    if (!filtered.length) {
      var message = guests.length
        ? 'No guests match your search.'
        : 'No guests found yet.';

      tableBody.innerHTML =
        '<tr><td colspan="5" class="sf-guests-empty">' +
        escapeHTML(message) +
        '</td></tr>';

      return;
    }

    tableBody.innerHTML = filtered.map(function (guest) {
      return '<tr>' +

        '<td>' +
          '<strong>' + escapeHTML(guest.full_name) + '</strong>' +
          '<br>' +
          getGuestTypeBadge(guest) +
        '</td>' +

        '<td>' + escapeHTML(guest.phone || '—') + '</td>' +

        '<td>' + escapeHTML(guest.email || '—') + '</td>' +

        '<td>' + escapeHTML(guest.nationality || '—') + '</td>' +

        '<td><span class="sf-guests-action-placeholder">—</span></td>' +

      '</tr>';
    }).join('');
  }

  /* ==============================
     LOAD GUESTS
  ============================== */

  async function loadGuests() {
    var result = await db
      .from('guests')
      .select('id, full_name, phone, email, nationality, created_at')
      .eq('company_id', profile.company_id)
      .order('created_at', { ascending: false });

    if (result.error) throw result.error;

    guests = result.data || [];

    await loadReturningGuests();

    renderStats();
    renderTable();
  }

  /* ==============================
     EVENTS
  ============================== */

  function bindEvents() {
    if (searchInput) {
      searchInput.addEventListener('input', renderTable);
    }

    if (addButton) {
      addButton.addEventListener('click', openModal);
    }
  }

  /* ==============================
     INITIALIZE
  ============================== */

  async function initialize() {
    try {console.log('[Guests Debug] Initialize started');
      showError('Loading guests...');

      db = await waitForStayFlowReady(15000);

      var sessionResult = await db.auth.getSession();

      if (sessionResult.error) throw sessionResult.error;

      var session = sessionResult.data && sessionResult.data.session;

      if (!session) {
        window.location.replace('/login');
        return;
      }

      var profileResult = await db
        .from('profiles')
        .select('company_id, role, is_active')
        .eq('id', session.user.id)
        .maybeSingle();

      if (profileResult.error) throw profileResult.error;

      profile = profileResult.data;
console.log('[Guests Debug] Profile loaded:', profile);
      if (
        !profile ||
        profile.is_active !== true ||
        !profile.company_id ||
        ['owner', 'admin', 'employee'].indexOf(profile.role) === -1
      ) {
        window.location.replace('/login');
        return;
      }

      createModal();
         console.log('[Guests Debug] Modal created:', !!document.getElementById('sf-guest-modal'));
      bindEvents();
console.log('[Guests Debug] Button found:', !!addButton);
      await loadGuests();

    } catch (error) {
      console.error('StayFlow Guests Error:', error);

      showError(
        'Could not load guests: ' +
        (error.message || 'Unknown error') +
        '. Please refresh the page.'
      );
    }
  }

  initialize();

})();
