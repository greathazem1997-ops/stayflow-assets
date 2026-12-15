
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
  var guestReservations = {};

  var tableBody = document.getElementById('sf-guests-table-body');
  var searchInput = document.getElementById('sf-guests-search');
  var addButton = document.getElementById('sf-guest-add-btn');

  var totalElement = document.getElementById('sf-guests-total');
  var newElement = document.getElementById('sf-guests-new');
  var inHouseElement = document.getElementById('sf-guests-inhouse');
  var upcomingElement = document.getElementById('sf-guests-upcoming');
  var checkedOutElement = document.getElementById('sf-guests-checkedout');
  var statusFilter = document.getElementById('sf-guests-status-filter');
  var nationalityFilter = document.getElementById('sf-guests-nationality-filter');
  var resetFiltersButton = document.getElementById('sf-guests-reset');
  var guestsCountElement = document.getElementById('sf-guests-count');
  var paginationElement = document.getElementById('sf-guests-pagination');
  var currentPage = 1;
  var pageSize = 10;
  var guestDocumentCounts = {};

  var modal = null;
var isSaving = false;
var editingGuestId = null;
var currentGuestDocuments = [];

  var STORAGE_BUCKET = 'guest-documents';
  var MAX_FILE_SIZE = 10 * 1024 * 1024;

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

  function getAllowedFileExtension(file) {
    var mime = String(file.type || '').toLowerCase();
    var name = String(file.name || '').toLowerCase();

    if (mime === 'application/pdf' && name.endsWith('.pdf')) {
      return 'pdf';
    }

    if (
      mime === 'image/jpeg' &&
      (name.endsWith('.jpg') || name.endsWith('.jpeg'))
    ) {
      return name.endsWith('.png') ? null : 'jpg';
    }

    if (mime === 'image/png' && name.endsWith('.png')) {
      return 'png';
    }

    if (mime === 'image/webp' && name.endsWith('.webp')) {
      return 'webp';
    }

    return null;
  }

  function createUniqueFileName(extension) {
    var uniqueId = '';

    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      uniqueId = window.crypto.randomUUID();
    } else {
      uniqueId =
        Date.now().toString(36) +
        '-' +
        Math.random().toString(36).slice(2);
    }

    return uniqueId + '.' + extension;
  }

  async function removeUploadedFile(path) {
    if (!path || !db || !db.storage) return;

    var result = await db.storage
      .from(STORAGE_BUCKET)
      .remove([path]);

    if (result.error) {
      console.error('StayFlow document cleanup error:', result.error);
    }
  }

  async function removeGuestRecord(guestId) {
    if (!guestId) return;

    var result = await db
      .from('guests')
      .delete()
      .eq('id', guestId)
      .eq('company_id', profile.company_id);

    if (result.error) {
      console.error('StayFlow guest cleanup error:', result.error);
    }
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
              <div class="sf-guest-phone-control">
                <span class="sf-guest-form-field-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 3h4l2 5-2.5 1.5a15 15 0 0 0 6 6L16 13l5 2v4c0 1.1-.9 2-2 2C10 21 3 14 3 5c0-1.1.9-2 2-2Z"/></svg></span>
                <select id="sf-guest-phone-code" name="phone_country_code" aria-label="Country calling code"><option value="">No code</option>
                  <option value="+20" data-flag="🇪🇬">🇪🇬 +20</option><option value="+966" data-flag="🇸🇦">🇸🇦 +966</option><option value="+971" data-flag="🇦🇪">🇦🇪 +971</option><option value="+98" data-flag="🇮🇷">🇮🇷 +98</option><option value="+249" data-flag="🇸🇩">🇸🇩 +249</option><option value="+965" data-flag="🇰🇼">🇰🇼 +965</option><option value="+974" data-flag="🇶🇦">🇶🇦 +974</option><option value="+962" data-flag="🇯🇴">🇯🇴 +962</option><option value="+961" data-flag="🇱🇧">🇱🇧 +961</option><option value="+44" data-flag="🇬🇧">🇬🇧 +44</option><option value="+1" data-flag="🇺🇸">🇺🇸 +1</option>
                </select>
                <input id="sf-guest-phone" name="phone" type="tel" required maxlength="40" placeholder="Phone number">
              </div>
            </div>

            <div class="sf-guest-field">
              <label for="sf-guest-email">Email Address</label>
              <input id="sf-guest-email" name="email" type="email" maxlength="254" placeholder="guest@example.com">
            </div>

            <div class="sf-guest-field">
              <label for="sf-guest-nationality">Nationality</label>
              <div class="sf-guest-nationality-control">
                <span id="sf-guest-nationality-flag" class="sf-guest-nationality-preview" aria-hidden="true">🌐</span>
                <select id="sf-guest-nationality" name="nationality">
                  <option value="">Select nationality</option>
                  <option>Egyptian</option><option>Saudi</option><option>Iranian</option><option>Sudanese</option><option>Emirati</option><option>Kuwaiti</option><option>Qatari</option><option>Jordanian</option><option>Lebanese</option><option>British</option><option>American</option><option>Other</option>
                </select>
              </div>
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
                multiple
                accept="image/jpeg,image/png,image/webp,application/pdf"
              >
              <small style="color:#77786e;font-size:11px;">Select multiple JPG, PNG, WEBP or PDF files. Maximum 10 MB each.</small>
              <div id="sf-guest-existing-documents" class="sf-guest-documents-list"></div>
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

      /* Prevent global SVG/input rules from distorting modal controls. */
      #sf-guest-modal .sf-guest-form-field-icon {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 25px;
        height: 25px;
        min-width: 25px;
        max-width: 25px;
        flex: 0 0 25px;
        overflow: hidden;
      }

      #sf-guest-modal .sf-guest-form-field-icon svg {
        display: block;
        width: 18px !important;
        height: 18px !important;
        min-width: 18px !important;
        max-width: 18px !important;
        min-height: 18px !important;
        max-height: 18px !important;
        flex: 0 0 18px;
        fill: none !important;
        stroke: currentColor;
        stroke-width: 1.9;
      }

      #sf-guest-modal .sf-guest-phone-control {
        display: flex;
        align-items: center;
        gap: 7px;
        width: 100%;
        min-width: 0;
        min-height: 44px;
        box-sizing: border-box;
        padding: 4px 9px;
      }

      #sf-guest-modal .sf-guest-phone-control select {
        display: block;
        flex: 0 1 112px;
        width: 112px;
        min-width: 82px;
        max-width: 112px;
        min-height: 34px;
        height: 34px;
        box-sizing: border-box;
      }

      #sf-guest-modal .sf-guest-phone-control input {
        display: block;
        flex: 1 1 0;
        width: 0;
        min-width: 0;
        min-height: 34px;
        height: 34px;
        box-sizing: border-box;
      }

      #sf-guest-modal .sf-guest-nationality-control select {
        flex: 1 1 0;
        width: 0;
        min-width: 0;
      }

      #sf-guest-modal .sf-guest-modal-dialog,
      #sf-guest-modal .sf-guest-modal-dialog * {
        box-sizing: border-box;
      }

      #sf-guest-modal .sf-guest-field input:focus,
      #sf-guest-modal .sf-guest-field select:focus,
      #sf-guest-modal .sf-guest-field textarea:focus {
        outline: none;
        border-color: #59663A;
        box-shadow: 0 0 0 2px rgba(89,102,58,.12);
      }

      #sf-guest-modal .sf-guest-documents-list { display:flex; flex-direction:column; gap:8px; margin-top:8px; }
      #sf-guest-modal .sf-guest-document-item { display:flex; align-items:center; justify-content:space-between; gap:10px; padding:9px; border:1px solid #dddccd; border-radius:7px; background:#fff; font-size:12px; }
      #sf-guest-modal .sf-guest-document-name { min-width:0; overflow-wrap:anywhere; color:#46532e; }
      #sf-guest-modal .sf-guest-document-actions { display:flex; flex-shrink:0; gap:6px; }
      #sf-guest-modal .sf-guest-document-actions button { border:1px solid #d8d6ca; border-radius:5px; padding:5px 8px; background:#f7f4ec; color:#46532e; cursor:pointer; font-size:11px; }
      #sf-guest-modal .sf-guest-document-remove { color:#963c32 !important; }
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
function openModal(guest) {
  createModal();

  editingGuestId = guest && guest.id ? guest.id : null;
  currentGuestDocuments = [];
  renderGuestDocuments();

  var form = modal.querySelector('#sf-guest-form');

  form.reset();

  var title = modal.querySelector('#sf-guest-modal-title');
  var saveButton = modal.querySelector('.sf-guest-save-btn');
  var description = modal.querySelector('.sf-guest-modal-header p');

  if (editingGuestId) {
    title.textContent = 'Edit Guest';
    saveButton.textContent = 'Update Guest';
    description.textContent = 'Update the guest information below';

    form.elements.full_name.value = guest.full_name || '';
    var storedPhone=String(guest.phone||'').trim();
    var codeSelect=form.elements.phone_country_code;
    var matchedCode=Array.prototype.find.call(codeSelect.options,function(o){return o.value&&storedPhone.indexOf(o.value)===0;});
    if(matchedCode){codeSelect.value=matchedCode.value;form.elements.phone.value=storedPhone.slice(matchedCode.value.length).trim();}
    else {codeSelect.value='';form.elements.phone.value=storedPhone;}
    form.elements.email.value = guest.email || '';
    var nationalitySelect=form.elements.nationality;
    var storedNationality=guest.nationality||'';
    if(storedNationality&&!Array.prototype.some.call(nationalitySelect.options,function(o){return o.value===storedNationality;})){
      var legacyOption=document.createElement('option');legacyOption.value=storedNationality;legacyOption.textContent=storedNationality;nationalitySelect.add(legacyOption);
    }
    nationalitySelect.value=storedNationality;
    updateGuestNationalityFlag();
    form.elements.document_type.value = guest.document_type || '';
    form.elements.document_number.value = guest.document_number || '';
    form.elements.notes.value = guest.notes || '';

  } else {
    title.textContent = 'Add New Guest';
    saveButton.textContent = 'Save Guest';
    description.textContent = "Enter the guest's information below";
  }

  var notice = modal.querySelector('.sf-guest-modal-notice');

  notice.style.display = 'none';
  notice.textContent = '';

  modal.classList.add('sf-guest-modal-open');
  document.body.style.overflow = 'hidden';
  if (editingGuestId) loadGuestDocuments(editingGuestId).catch(function(e){ showNotice('Could not load documents: '+e.message,'error'); });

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

  editingGuestId = null;
  currentGuestDocuments = [];
  renderGuestDocuments();

  modal.querySelector('#sf-guest-modal-title').textContent = 'Add New Guest';

  modal.querySelector('.sf-guest-save-btn').textContent = 'Save Guest';

  modal.querySelector('.sf-guest-modal-header p').textContent =
    "Enter the guest's information below";

  var notice = modal.querySelector('.sf-guest-modal-notice');

  if (notice) {
    notice.style.display = 'none';
    notice.textContent = '';
  }
}
  /* ==============================
     SAVE GUEST + DOCUMENT
  ============================== */

  function renderGuestDocuments() {
    var el = modal && modal.querySelector('#sf-guest-existing-documents');
    if (!el) return;
    if (!currentGuestDocuments.length) {
      el.innerHTML = '<span class="sf-guest-documents-empty">No documents uploaded yet.</span>';
      return;
    }
    el.innerHTML = currentGuestDocuments.map(function(d) {
      return '<div class="sf-guest-document-item"><span class="sf-guest-document-name">'+escapeHTML(d.file_name || 'Document')+'</span><span class="sf-guest-document-actions"><button type="button" class="sf-guest-document-download" data-document-id="'+escapeHTML(d.id)+'">Download</button><button type="button" class="sf-guest-document-remove" data-document-id="'+escapeHTML(d.id)+'">Remove</button></span></div>';
    }).join('');
  }

  async function loadGuestDocuments(guestId) {
    var r = await db.from('guest_documents').select('id,guest_id,file_name,storage_path,mime_type,file_size,created_at')
      .eq('company_id',profile.company_id).eq('guest_id',guestId).order('created_at',{ascending:true});
    if (r.error) throw r.error;
    if (String(editingGuestId) !== String(guestId)) return;
    currentGuestDocuments = r.data || [];
    renderGuestDocuments();
  }

  async function downloadGuestDocumentById(id) {
    var d = currentGuestDocuments.find(function(x){return String(x.id)===String(id);});
    if (!d) throw new Error('Document not found.');
    if (d.storage_path.indexOf(profile.company_id+'/'+d.guest_id+'/') !== 0) throw new Error('Unauthorized document access.');
    var r = await db.storage.from(STORAGE_BUCKET).createSignedUrl(d.storage_path,60,{download:true});
    if (r.error) throw r.error;
    var a=document.createElement('a'); a.href=r.data.signedUrl; a.target='_blank'; a.rel='noopener noreferrer';
    document.body.appendChild(a); a.click(); a.remove();
  }

  async function deleteGuestDocument(id) {
    if (isSaving) return;
    var d=currentGuestDocuments.find(function(x){return String(x.id)===String(id);});
    if (!d || !window.confirm('Remove "'+d.file_name+'" from this guest?')) return;
    var r=await db.from('guest_documents').delete().eq('id',d.id).eq('company_id',profile.company_id).select('id').maybeSingle();
    if(r.error) throw r.error;
    if(!r.data) throw new Error('Document record was not removed.');
    var sr=await db.storage.from(STORAGE_BUCKET).remove([d.storage_path]);
    if(sr.error) { console.error(sr.error); showNotice('Document record removed, but storage cleanup failed.','error'); }
    currentGuestDocuments=currentGuestDocuments.filter(function(x){return String(x.id)!==String(id);});
    renderGuestDocuments();
    await loadGuests();
  }




function updateGuestNationalityFlag() {
  var select=document.getElementById('sf-guest-nationality');
  var flag=document.getElementById('sf-guest-nationality-flag');
  if(!select||!flag)return;
  var map={'Egyptian':'🇪🇬','Saudi':'🇸🇦','Iranian':'🇮🇷','Sudanese':'🇸🇩','Emirati':'🇦🇪','Kuwaiti':'🇰🇼','Qatari':'🇶🇦','Jordanian':'🇯🇴','Lebanese':'🇱🇧','British':'🇬🇧','American':'🇺🇸'};
  flag.textContent=map[select.value]||'🌐';
}
document.addEventListener('change',function(event){
  if(event.target&&event.target.id==='sf-guest-nationality')updateGuestNationalityFlag();
});
async function saveGuest(event) {
  event.preventDefault();

  if (isSaving) return;

  var form = event.currentTarget;

  if (!form.reportValidity()) return;

  var fullName = form.elements.full_name.value.trim();
  var rawPhone = form.elements.phone.value.trim();
  var phoneCode = form.elements.phone_country_code.value;
  var phone = rawPhone.charAt(0)==='+' || !phoneCode ? rawPhone : (phoneCode + rawPhone.replace(/^0+/,''));
  var email = form.elements.email.value.trim();
  var nationality = form.elements.nationality.value.trim();
  var documentType = form.elements.document_type.value;
  var documentNumber = form.elements.document_number.value.trim();
  var notes = form.elements.notes.value.trim();
  var fileInput = form.elements.document_file;

  var selectedFiles = fileInput && fileInput.files ? Array.prototype.slice.call(fileInput.files) : [];

  var isEditing = Boolean(editingGuestId);

  if (!fullName || !phone) {
    showNotice('Full name and phone number are required.', 'error');
    return;
  }

  var fileExtensions = [];
  if (selectedFiles.length > 10) {
    showNotice('You can upload a maximum of 10 files at a time.', 'error');
    return;
  }
  for (var fi=0; fi<selectedFiles.length; fi++) {
    if (selectedFiles[fi].size > MAX_FILE_SIZE) {
      showNotice('Each document must not exceed 10 MB.', 'error'); return;
    }
    var ext=getAllowedFileExtension(selectedFiles[fi]);
    if(!ext) { showNotice('Unsupported file: '+selectedFiles[fi].name+'. Use JPG, PNG, WEBP or PDF.','error'); return; }
    fileExtensions.push(ext);
  }
  if(selectedFiles.length && (!db.storage || typeof db.storage.from !== 'function')) {
    showNotice('Storage is not available. Please refresh and try again.','error'); return;
  }

  var currentGuest = isEditing
    ? guests.find(function (guest) {
        return String(guest.id) === String(editingGuestId);
      })
    : null;

  if (isEditing && !currentGuest) {
    showNotice('Guest record was not found. Please refresh the page.', 'error');
    return;
  }

  isSaving = true;

  var saveButton = modal.querySelector('.sf-guest-save-btn');

  saveButton.disabled = true;
  saveButton.textContent = selectedFiles.length ? 'Saving & Uploading...' : 'Saving...';
  var createdGuestId = null;
  var uploadedFiles = [];

  try {
    // Check duplicate phone number within the same company.
    var duplicateQuery = db
      .from('guests')
      .select('id')
      .eq('company_id', profile.company_id)
      .eq('phone', phone);

    if (isEditing) {
      duplicateQuery = duplicateQuery.neq('id', editingGuestId);
    }

    var duplicateResult = await duplicateQuery.limit(1);

    if (duplicateResult.error) throw duplicateResult.error;

    if (duplicateResult.data && duplicateResult.data.length) {
      showNotice(
        'A guest with this phone number already exists in your company.',
        'error'
      );
      return;
    }

    var guestData = {
      full_name: fullName,
      phone: phone,
      email: email || null,
      nationality: nationality || null,
      document_type: documentType || null,
      document_number: documentNumber || null,
      notes: notes || null
    };

    var guestId;

    if (isEditing) {
      guestId = editingGuestId;

    } else {
      var insertResult = await db
        .from('guests')
        .insert({
          company_id: profile.company_id,
          ...guestData
        })
        .select('id')
        .single();

      if (insertResult.error) throw insertResult.error;

      guestId = insertResult.data.id;
      createdGuestId = guestId;
    }

    // Update guest details without replacing existing document references.
    if (isEditing) {
      var updateResult = await db.from('guests').update(guestData)
        .eq('id',guestId).eq('company_id',profile.company_id).select('id').maybeSingle();
      if(updateResult.error) throw updateResult.error;
      if(!updateResult.data) throw new Error('Guest update was not completed. Please refresh and try again.');
    }

    // Upload and register each selected file independently.
    for (var ui=0; ui<selectedFiles.length; ui++) {
      var file=selectedFiles[ui];
      var path=profile.company_id+'/'+guestId+'/'+createUniqueFileName(fileExtensions[ui]);
      var upload=await db.storage.from(STORAGE_BUCKET).upload(path,file,{
        cacheControl:'3600',upsert:false,contentType:file.type
      });
      if(upload.error) throw new Error('Upload failed for '+file.name+': '+upload.error.message);
      uploadedFiles.push({path:path,file:file});
    }
    if(uploadedFiles.length) {
      var rows=uploadedFiles.map(function(x){return {
        company_id:profile.company_id,guest_id:guestId,file_name:x.file.name,
        storage_path:x.path,mime_type:x.file.type||null,file_size:x.file.size
      };});
      var ins=await db.from('guest_documents').insert(rows);
      if(ins.error) throw ins.error;
    }

    showNotice(isEditing
      ? (uploadedFiles.length ? 'Guest updated and documents uploaded successfully.' : 'Guest updated successfully.')
      : (uploadedFiles.length ? 'Guest and documents saved successfully.' : 'Guest added successfully.'),'success');

    await loadGuests();

    setTimeout(function () {
      closeModal();
    }, 900);

  } catch (error) {
    console.error('StayFlow Save Guest Error:', error);

    // Remove any document rows created by this failed save, then clean up uploaded files.
    if (uploadedFiles.length && !createdGuestId) {
      var failedPaths = uploadedFiles.map(function (item) { return item.path; });
      var cleanupRows = await db.from('guest_documents').delete()
        .eq('company_id', profile.company_id).in('storage_path', failedPaths);
      if (cleanupRows.error) console.error('StayFlow document row cleanup error:', cleanupRows.error);
    }
    for (var ci=0; ci<uploadedFiles.length; ci++) {
      await removeUploadedFile(uploadedFiles[ci].path);
    }

    // Roll back a newly created guest if adding failed.
    if (createdGuestId) {
      await removeGuestRecord(createdGuestId);
    }

    showNotice(
      error.message || 'Could not save guest. Please try again.',
      'error'
    );

  } finally {
    isSaving = false;

    if (saveButton) {
      saveButton.disabled = false;
      saveButton.textContent = editingGuestId
        ? 'Update Guest'
        : 'Save Guest';
    }
  }
}

  /* ==============================
     STATISTICS
  ============================== */

  function getGuestStayState(guest) {
    var stays = guestReservations[String(guest.id)] || [];
    if (!stays.length) return {state:'nostay',label:'No Stay',stay:null};
    var now = new Date(); now.setHours(0,0,0,0);
    var ranked = stays.slice().sort(function(a,b){return String(b.check_in||'').localeCompare(String(a.check_in||''));});
    var stay = ranked[0];
    var start = stay.check_in ? new Date(String(stay.check_in).substring(0,10)+'T00:00:00') : null;
    var end = stay.check_out ? new Date(String(stay.check_out).substring(0,10)+'T00:00:00') : null;
    var raw = String(stay.reservation_status||'').toLowerCase();
    if(raw.indexOf('cancel')!==-1||raw.indexOf('no show')!==-1)return {state:'nostay',label:'No Stay',stay:stay};
    if(start&&start>now)return {state:'upcoming',label:'Upcoming',stay:stay};
    if(start&&start<=now&&(!end||now<end))return {state:'inhouse',label:'In-House',stay:stay};
    if(end&&now>=end)return {state:'checkedout',label:'Checked Out',stay:stay};
    return {state:'nostay',label:'No Stay',stay:stay};
  }
  function renderStats() {
    var counts={inhouse:0,upcoming:0,checkedout:0};
    guests.forEach(function(g){var s=getGuestStayState(g).state;if(counts[s]!==undefined)counts[s]++;});
    if(totalElement)totalElement.textContent=guests.length;
    if(inHouseElement)inHouseElement.textContent=counts.inhouse;
    if(upcomingElement)upcomingElement.textContent=counts.upcoming;
    if(checkedOutElement)checkedOutElement.textContent=counts.checkedout;
  }
  function renderNationalityFilter() {
    if(!nationalityFilter)return;
    var selected=nationalityFilter.value;
    var values=Array.from(new Set(guests.map(function(g){return String(g.nationality||'').trim();}).filter(Boolean))).sort();
    nationalityFilter.innerHTML='<option value="">All Nationalities</option>'+values.map(function(v){return '<option value="'+escapeHTML(v)+'">'+escapeHTML(v)+'</option>';}).join('');
    nationalityFilter.value=values.indexOf(selected)!==-1?selected:'';
  }
  /* ==============================
     LOAD RESERVATION COUNTS
  ============================== */

async function loadReturningGuests() {
  var allReservations = [];
  var pageSize = 1000;
  var offset = 0;

  guestReservationCounts = {};
  guestReservations = {};

  while (true) {
    var result = await db
      .from('reservations')
      .select(`
        guest_id,
        reservation_status,
        check_in,
        check_out,
        property_id,
        properties (
          property_name,
          building,
          apartment
        )
      `)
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

    if (!guestReservations[guestId]) {
      guestReservations[guestId] = [];
    }

    guestReservations[guestId].push(reservation);
  });

  var contractsResult = await db
    .from('long_term_contracts')
    .select(`
      guest_id,
      contract_status,
      contract_start_date,
      contract_end_date,
      property_id,
      properties (
        property_name,
        building,
        apartment
      )
    `)
    .eq('company_id', profile.company_id)
    .not('guest_id', 'is', null);

  if (contractsResult.error) throw contractsResult.error;

  (contractsResult.data || []).forEach(function (contract) {
    var guestId = String(contract.guest_id);

    if (!guestReservations[guestId]) {
      guestReservations[guestId] = [];
    }

    guestReservations[guestId].push({
      properties: contract.properties,
      check_in: contract.contract_start_date,
      check_out: contract.contract_end_date,
      reservation_status: 'Long-Term Rental — ' +
        (contract.contract_status || 'Unknown')
    });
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
async function downloadGuestDocument(guestId) {
  try {
    if (modal) {
      var g=guests.find(function(x){return String(x.id)===String(guestId);});
      if(g) openModal(g);
      await loadGuestDocuments(guestId);
      showNotice('Select a document below to download it.','success');
    }
  } catch(e) { console.error(e); alert(e.message || 'Could not load documents.'); }
}

  /* ==============================
     TABLE
  ============================== */
async function deleteGuest(guestId) {
  if (!guestId || !profile || !profile.company_id) return;

  var guest = guests.find(function (item) {
    return String(item.id) === String(guestId);
  });

  if (!guest) {
    window.alert('Guest not found.');
    return;
  }

  var confirmed = window.confirm(
    'Are you sure you want to permanently delete "' +
    guest.full_name +
    '"?\n\n' +
    'The guest record and its ID document will be deleted.\n' +
    'Guests linked to reservations or long-term rental contracts cannot be deleted.'
  );

  if (!confirmed) return;

  try {
    // Check linked reservations
    var reservationCheck = await db
      .from('reservations')
      .select('id')
      .eq('company_id', profile.company_id)
      .eq('guest_id', guestId)
      .limit(1);

    if (reservationCheck.error) {
      throw reservationCheck.error;
    }

    if (reservationCheck.data && reservationCheck.data.length > 0) {
      window.alert(
        'This guest cannot be deleted because they are linked to a reservation.'
      );
      return;
    }

    // Check linked long-term rental contracts
    var contractCheck = await db
      .from('long_term_contracts')
      .select('id')
      .eq('company_id', profile.company_id)
      .eq('guest_id', guestId)
      .limit(1);

    if (contractCheck.error) {
      throw contractCheck.error;
    }

    if (contractCheck.data && contractCheck.data.length > 0) {
      window.alert(
        'This guest cannot be deleted because they are linked to a long-term rental contract.'
      );
      return;
    }

    // Collect every document path before the guest row cascades its document records.
    var guestDocsResult = await db.from('guest_documents')
      .select('storage_path')
      .eq('company_id', profile.company_id)
      .eq('guest_id', guestId);
    if (guestDocsResult.error) throw guestDocsResult.error;

    var documentPaths = (guestDocsResult.data || []).map(function (doc) {
      return doc.storage_path;
    });
    if (guest.id_document_path && documentPaths.indexOf(guest.id_document_path) === -1) {
      documentPaths.push(guest.id_document_path);
    }

    // Delete guest record
    var deleteResult = await db
      .from('guests')
      .delete()
      .eq('id', guestId)
      .eq('company_id', profile.company_id)
      .select('id')
      .maybeSingle();

    if (deleteResult.error) {
      if (deleteResult.error.code === '23503') {
        window.alert(
          'This guest is linked to another record and cannot be deleted.'
        );
        return;
      }

      throw deleteResult.error;
    }

    if (!deleteResult.data) {
      window.alert(
        'Guest was not deleted. The record may no longer exist or you may not have permission.'
      );
      return;
    }

    // Delete all guest documents from Storage after the guest row is deleted.
    if (documentPaths.length) {
      var storageResult = await db.storage.from(STORAGE_BUCKET).remove(documentPaths);
      if (storageResult.error) {
        console.error('StayFlow guest document deletion error:', storageResult.error);
        await loadGuests();
        window.alert('Guest deleted successfully, but one or more documents could not be removed from storage.');
        return;
      }
    }

    await loadGuests();

    window.alert('Guest deleted successfully.');

  } catch (error) {
    console.error('StayFlow delete guest error:', error);

    window.alert(
      'Unable to delete guest. Please check the console for details.'
    );
  }
}
  
function renderTable() {
  if(!tableBody)return;
  var search=searchInput?searchInput.value.trim().toLowerCase():'';
  var statusValue=statusFilter?statusFilter.value:'';
  var nationalityValue=nationalityFilter?nationalityFilter.value:'';
  var filtered=guests.filter(function(g){
    var stays=guestReservations[String(g.id)]||[];
    var state=getGuestStayState(g);
    var propertyText=stays.map(function(s){var p=Array.isArray(s.properties)?(s.properties[0]||{}):(s.properties||{});return [p.property_name,p.building,p.apartment].join(' ');}).join(' ').toLowerCase();
    var matches=!search||String(g.full_name||'').toLowerCase().includes(search)||String(g.phone||'').toLowerCase().includes(search)||String(g.email||'').toLowerCase().includes(search)||propertyText.includes(search);
    return matches&&(!statusValue||state.state===statusValue)&&(!nationalityValue||String(g.nationality||'')===nationalityValue);
  });
  var totalPages=Math.max(1,Math.ceil(filtered.length/pageSize));currentPage=Math.min(currentPage,totalPages);
  var offset=(currentPage-1)*pageSize;var items=filtered.slice(offset,offset+pageSize);
  if(!items.length)tableBody.innerHTML='<tr><td colspan="8" class="sf-guests-empty">No guests match your filters.</td></tr>';
  else tableBody.innerHTML=items.map(function(g){
    var result=getGuestStayState(g),stay=result.stay;
    var p=stay?(Array.isArray(stay.properties)?(stay.properties[0]||{}):(stay.properties||{})):{};
    var unit=[p.building?'Building '+p.building:'',p.apartment?'Apt '+p.apartment:''].filter(Boolean).join(' · ');
    var dates=stay?[stay.check_in,stay.check_out].filter(Boolean).map(function(d){return String(d).substring(0,10);}).join(' – '):'—';
    var docs=guestDocumentCounts[String(g.id)]||(g.id_document_path?1:0);
    var initials=String(g.full_name||'G').trim().split(/\s+/).slice(0,2).map(function(x){return x.charAt(0);}).join('').toUpperCase();
    var nationality=String(g.nationality||'').trim();
    var flagMap={'Saudi':'🇸🇦','Saudi Arabian':'🇸🇦','Iran':'🇮🇷','Iranian':'🇮🇷','Egyptian':'🇪🇬','Egypt':'🇪🇬','Sudan':'🇸🇩','Sudanese':'🇸🇩','United Arab Emirates':'🇦🇪','UAE':'🇦🇪','Kuwaiti':'🇰🇼','Kuwait':'🇰🇼','Qatari':'🇶🇦','Qatar':'🇶🇦','Jordanian':'🇯🇴','Jordan':'🇯🇴','Lebanese':'🇱🇧','Lebanon':'🇱🇧','British':'🇬🇧','United Kingdom':'🇬🇧','American':'🇺🇸','United States':'🇺🇸'};
    var flag=flagMap[nationality]||'🌐';
    return '<tr><td class="sf-guest-person"><span class="sf-guest-avatar">'+escapeHTML(initials)+'</span><span class="sf-guest-person-copy"><strong>'+escapeHTML(g.full_name)+'</strong>'+getGuestTypeBadge(g)+'</span></td>'+
      '<td class="sf-guest-contact"><span class="sf-guest-cell-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 3h4l2 5-2.5 1.5a15 15 0 0 0 6 6L16 13l5 2v4c0 1.1-.9 2-2 2C10 21 3 14 3 5c0-1.1.9-2 2-2Z"/></svg></span><span class="sf-guest-cell-copy"><strong>'+escapeHTML(g.phone||'—')+'</strong><span>'+escapeHTML(g.email||'—')+'</span></span></td>'+
      '<td class="sf-guest-property"><span class="sf-guest-cell-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m3 10 9-7 9 7"/><path d="M5 9v12h14V9M9 21v-7h6v7"/></svg></span><span class="sf-guest-cell-copy"><strong>'+escapeHTML(p.property_name||'—')+'</strong><span>'+escapeHTML(unit||'Property details unavailable')+'</span></span></td>'+
      '<td class="sf-guest-dates"><span class="sf-guest-cell-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/></svg></span><span>'+escapeHTML(dates)+'</span></td>'+
      '<td class="sf-guest-nationality"><span class="sf-guest-flag" aria-hidden="true">'+flag+'</span><span>'+escapeHTML(nationality||'—')+'</span></td>'+
      '<td><span class="sf-guest-status '+result.state+'">'+
        (result.state==='inhouse'?'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 11 9-8 9 8"/><path d="M5 10v11h14V10M9 21v-7h6v7"/></svg>':result.state==='upcoming'?'<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/></svg>':result.state==='checkedout'?'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h12M12 8l4 4-4 4"/><path d="M20 5v14"/></svg>':'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9 9h6M9 15h6"/></svg>')+
        '<span>'+escapeHTML(result.label)+'</span></span></td>'+
      '<td><span class="sf-guest-doc-count"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 12 6-6a4 4 0 0 1 6 6l-8 8a6 6 0 0 1-9-9l8-8"/></svg><span>'+escapeHTML(docs)+' files</span></span></td>'+
      '<td class="sf-guests-actions"><button type="button" class="sf-guest-edit-btn sf-guest-icon-btn" data-guest-id="'+escapeHTML(g.id)+'" aria-label="Edit guest" title="Edit guest"><svg viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L8 18l-4 1 1-4Z"/></svg></button><button type="button" class="sf-guest-download-btn" data-guest-id="'+escapeHTML(g.id)+'"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5h7l2 2h9v12H3z"/><path d="M3 9h18"/></svg><span>Documents</span></button><button type="button" class="sf-guest-delete-btn sf-guest-icon-btn" data-guest-id="'+escapeHTML(g.id)+'" aria-label="Delete guest" title="Delete guest"><svg viewBox="0 0 24 24"><path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m5 5v5m4-5v5"/></svg></button></td></tr>';
  }).join('');
  if(guestsCountElement){var from=filtered.length?offset+1:0;guestsCountElement.textContent='Showing '+from+'–'+Math.min(offset+items.length,filtered.length)+' of '+filtered.length+' guests';}
  if(paginationElement){var controls='';for(var p=1;p<=totalPages;p++){if(totalPages>7&&p>2&&p<totalPages-1&&Math.abs(p-currentPage)>1){if(p===3||p===totalPages-2)controls+='<span class="sf-page-ellipsis">…</span>';continue;}controls+='<button type="button" data-page="'+p+'" class="'+(p===currentPage?'active':'')+'">'+p+'</button>';}paginationElement.innerHTML='<button type="button" data-page="'+Math.max(1,currentPage-1)+'" '+(currentPage===1?'disabled':'')+'>‹</button>'+controls+'<button type="button" data-page="'+Math.min(totalPages,currentPage+1)+'" '+(currentPage===totalPages?'disabled':'')+'>›</button>';}
}
  /* ==============================
     LOAD GUESTS
  ============================== */

  async function loadGuests() {
   var result = await db
  .from('guests')
  .select('id, full_name, phone, email, nationality, document_type, document_number, id_document_path, notes, created_at')
  .eq('company_id', profile.company_id)
  .order('created_at', { ascending: false });

    if (result.error) throw result.error;

    guests = result.data || [];

    await loadReturningGuests();
    var docsResult=await db.from('guest_documents').select('guest_id').eq('company_id',profile.company_id);
    if(docsResult.error)throw docsResult.error;
    guestDocumentCounts={};
    (docsResult.data||[]).forEach(function(row){var key=String(row.guest_id);guestDocumentCounts[key]=(guestDocumentCounts[key]||0)+1;});
    renderStats();renderNationalityFilter();renderTable();
  }

  /* ==============================
     EVENTS
  ============================== */

   function bindEvents() {
  if (tableBody) {
    tableBody.addEventListener('click', function (event) {

      var editButton = event.target.closest('.sf-guest-edit-btn');

      if (editButton) {
        var guestId = editButton.getAttribute('data-guest-id');

        var guest = guests.find(function (item) {
          return String(item.id) === String(guestId);
        });

        if (guest) {
          openModal(guest);
        }

        return;
      }

      var downloadButton = event.target.closest('.sf-guest-download-btn');
if (downloadButton) {
  var downloadGuestId = downloadButton.getAttribute('data-guest-id');
  downloadGuestDocument(downloadGuestId);
  return;
}

var docDownload = event.target.closest('.sf-guest-document-download');
if(docDownload) {
  downloadGuestDocumentById(docDownload.getAttribute('data-document-id')).catch(function(e){showNotice(e.message,'error');});
  return;
}
var docRemove = event.target.closest('.sf-guest-document-remove');
if(docRemove) {
  deleteGuestDocument(docRemove.getAttribute('data-document-id')).catch(function(e){showNotice(e.message,'error');});
  return;
}
var deleteButton = event.target.closest('.sf-guest-delete-btn');
if (deleteButton) {
  var deleteGuestId = deleteButton.getAttribute('data-guest-id');
  deleteGuest(deleteGuestId);
  return;
}

    });
  }

  if(searchInput)searchInput.addEventListener('input',function(){currentPage=1;renderTable();});
  if(statusFilter)statusFilter.addEventListener('change',function(){currentPage=1;renderTable();});
  if(nationalityFilter)nationalityFilter.addEventListener('change',function(){currentPage=1;renderTable();});
  if(resetFiltersButton)resetFiltersButton.addEventListener('click',function(){if(searchInput)searchInput.value='';if(statusFilter)statusFilter.value='';if(nationalityFilter)nationalityFilter.value='';currentPage=1;renderTable();});
  if(paginationElement)paginationElement.addEventListener('click',function(event){var b=event.target.closest('button[data-page]');if(!b||b.disabled)return;currentPage=parseInt(b.getAttribute('data-page'),10)||1;renderTable();});

  if (addButton) {
    addButton.addEventListener('click', function () {
      openModal();
    });
  }
}
  /* ==============================
     INITIALIZE
  ============================== */

  async function initialize() {
    try {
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
      bindEvents();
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
