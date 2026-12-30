
(function () {
  'use strict';

  var root = document.getElementById('sf-guests');

  if (!root || root.dataset.initialized === '1') return;
  root.dataset.initialized = '1';

  var db = null;
  var profile = null;
  var isIndividualSaas = false;
  var billingAccountId = null;
  function tenantField(){ return isIndividualSaas ? 'billing_account_id' : 'company_id'; }
  function tenantValue(){ return isIndividualSaas ? billingAccountId : profile.company_id; }
  function tenantPayload(){ return isIndividualSaas ? {company_id:null,billing_account_id:billingAccountId} : {company_id:profile.company_id}; }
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
  var activeGuestView = 'cards';
  var activeGuestCategory = 'all';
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

  function confirmGuestAction(message) {
    return new Promise(function(resolve) {
      var overlay=document.createElement('div');
      overlay.style.cssText='position:fixed;inset:0;z-index:100000;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(20,24,16,.48);backdrop-filter:blur(8px);';
      var dialog=document.createElement('div');
      dialog.style.cssText='width:min(440px,100%);background:#F7F4EC;color:#27301D;border:1px solid rgba(89,102,58,.25);border-radius:18px;padding:22px;box-shadow:0 18px 60px rgba(0,0,0,.22);';
      var textNode=document.createElement('p');textNode.textContent=message;textNode.style.cssText='margin:0;line-height:1.55';
      var actions=document.createElement('div');actions.style.cssText='display:flex;justify-content:flex-end;gap:10px;margin-top:18px';
      var cancel=document.createElement('button');cancel.type='button';cancel.textContent='Cancel';cancel.style.cssText='padding:10px 16px;border:1px solid #C8CDBB;border-radius:10px;background:transparent;color:#27301D';
      var confirm=document.createElement('button');confirm.type='button';confirm.textContent='Continue';confirm.style.cssText='padding:10px 16px;border:0;border-radius:10px;background:#59663A;color:#F7F4EC;font-weight:600';
      actions.appendChild(cancel);actions.appendChild(confirm);dialog.appendChild(textNode);dialog.appendChild(actions);overlay.appendChild(dialog);document.body.appendChild(overlay);
      function finish(value){if(overlay.parentNode)overlay.parentNode.removeChild(overlay);resolve(value);}
      cancel.addEventListener('click',function(){finish(false);});confirm.addEventListener('click',function(){finish(true);});
      overlay.addEventListener('click',function(event){if(event.target===overlay)finish(false);});
    });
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
      .eq(tenantField(), tenantValue());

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
<option value="">Select nationality</option><option value="Afghan" data-country="AF">Afghan</option><option value="Albanian" data-country="AL">Albanian</option><option value="Algerian" data-country="DZ">Algerian</option><option value="Andorran" data-country="AD">Andorran</option><option value="Angolan" data-country="AO">Angolan</option><option value="Antiguan and Barbudan" data-country="AG">Antiguan and Barbudan</option><option value="Argentine" data-country="AR">Argentine</option><option value="Armenian" data-country="AM">Armenian</option><option value="Australian" data-country="AU">Australian</option><option value="Austrian" data-country="AT">Austrian</option><option value="Azerbaijani" data-country="AZ">Azerbaijani</option><option value="Bahamian" data-country="BS">Bahamian</option><option value="Bahraini" data-country="BH">Bahraini</option><option value="Bangladeshi" data-country="BD">Bangladeshi</option><option value="Barbadian" data-country="BB">Barbadian</option><option value="Belarusian" data-country="BY">Belarusian</option><option value="Belgian" data-country="BE">Belgian</option><option value="Belizean" data-country="BZ">Belizean</option><option value="Beninese" data-country="BJ">Beninese</option><option value="Bhutanese" data-country="BT">Bhutanese</option><option value="Bolivian" data-country="BO">Bolivian</option><option value="Bosnian" data-country="BA">Bosnian</option><option value="Botswanan" data-country="BW">Botswanan</option><option value="Brazilian" data-country="BR">Brazilian</option><option value="Bruneian" data-country="BN">Bruneian</option><option value="Bulgarian" data-country="BG">Bulgarian</option><option value="Burkinabe" data-country="BF">Burkinabe</option><option value="Burundian" data-country="BI">Burundian</option><option value="Cabo Verdean" data-country="CV">Cabo Verdean</option><option value="Cambodian" data-country="KH">Cambodian</option><option value="Cameroonian" data-country="CM">Cameroonian</option><option value="Canadian" data-country="CA">Canadian</option><option value="Central African" data-country="CF">Central African</option><option value="Chadian" data-country="TD">Chadian</option><option value="Chilean" data-country="CL">Chilean</option><option value="Chinese" data-country="CN">Chinese</option><option value="Colombian" data-country="CO">Colombian</option><option value="Comorian" data-country="KM">Comorian</option><option value="Congolese" data-country="CG">Congolese</option><option value="Costa Rican" data-country="CR">Costa Rican</option><option value="Croatian" data-country="HR">Croatian</option><option value="Cuban" data-country="CU">Cuban</option><option value="Cypriot" data-country="CY">Cypriot</option><option value="Czech" data-country="CZ">Czech</option><option value="Danish" data-country="DK">Danish</option><option value="Djiboutian" data-country="DJ">Djiboutian</option><option value="Dominican" data-country="DO">Dominican</option><option value="Dutch" data-country="NL">Dutch</option><option value="East Timorese" data-country="TL">East Timorese</option><option value="Ecuadorian" data-country="EC">Ecuadorian</option><option value="Egyptian" data-country="EG">Egyptian</option><option value="Emirati" data-country="AE">Emirati</option><option value="Equatorial Guinean" data-country="GQ">Equatorial Guinean</option><option value="Eritrean" data-country="ER">Eritrean</option><option value="Estonian" data-country="EE">Estonian</option><option value="Eswatini" data-country="SZ">Eswatini</option><option value="Ethiopian" data-country="ET">Ethiopian</option><option value="Fijian" data-country="FJ">Fijian</option><option value="Filipino" data-country="PH">Filipino</option><option value="Finnish" data-country="FI">Finnish</option><option value="French" data-country="FR">French</option><option value="Gabonese" data-country="GA">Gabonese</option><option value="Gambian" data-country="GM">Gambian</option><option value="Georgian" data-country="GE">Georgian</option><option value="German" data-country="DE">German</option><option value="Ghanaian" data-country="GH">Ghanaian</option><option value="Greek" data-country="GR">Greek</option><option value="Grenadian" data-country="GD">Grenadian</option><option value="Guatemalan" data-country="GT">Guatemalan</option><option value="Guinean" data-country="GN">Guinean</option><option value="Guinea-Bissauan" data-country="GW">Guinea-Bissauan</option><option value="Guyanese" data-country="GY">Guyanese</option><option value="Haitian" data-country="HT">Haitian</option><option value="Honduran" data-country="HN">Honduran</option><option value="Hungarian" data-country="HU">Hungarian</option><option value="Icelandic" data-country="IS">Icelandic</option><option value="Indian" data-country="IN">Indian</option><option value="Indonesian" data-country="ID">Indonesian</option><option value="Iranian" data-country="IR">Iranian</option><option value="Iraqi" data-country="IQ">Iraqi</option><option value="Irish" data-country="IE">Irish</option><option value="Israeli" data-country="IL">Israeli</option><option value="Italian" data-country="IT">Italian</option><option value="Ivorian" data-country="CI">Ivorian</option><option value="Jamaican" data-country="JM">Jamaican</option><option value="Japanese" data-country="JP">Japanese</option><option value="Jordanian" data-country="JO">Jordanian</option><option value="Kazakh" data-country="KZ">Kazakh</option><option value="Kenyan" data-country="KE">Kenyan</option><option value="Kittitian and Nevisian" data-country="KN">Kittitian and Nevisian</option><option value="Kuwaiti" data-country="KW">Kuwaiti</option><option value="Kyrgyz" data-country="KG">Kyrgyz</option><option value="Lao" data-country="LA">Lao</option><option value="Latvian" data-country="LV">Latvian</option><option value="Lebanese" data-country="LB">Lebanese</option><option value="Liberian" data-country="LR">Liberian</option><option value="Libyan" data-country="LY">Libyan</option><option value="Liechtensteiner" data-country="LI">Liechtensteiner</option><option value="Lithuanian" data-country="LT">Lithuanian</option><option value="Luxembourgish" data-country="LU">Luxembourgish</option><option value="Malagasy" data-country="MG">Malagasy</option><option value="Malawian" data-country="MW">Malawian</option><option value="Malaysian" data-country="MY">Malaysian</option><option value="Maldivian" data-country="MV">Maldivian</option><option value="Malian" data-country="ML">Malian</option><option value="Maltese" data-country="MT">Maltese</option><option value="Marshallese" data-country="MH">Marshallese</option><option value="Mauritanian" data-country="MR">Mauritanian</option><option value="Mauritian" data-country="MU">Mauritian</option><option value="Mexican" data-country="MX">Mexican</option><option value="Micronesian" data-country="FM">Micronesian</option><option value="Moldovan" data-country="MD">Moldovan</option><option value="Monacan" data-country="MC">Monacan</option><option value="Mongolian" data-country="MN">Mongolian</option><option value="Montenegrin" data-country="ME">Montenegrin</option><option value="Moroccan" data-country="MA">Moroccan</option><option value="Mozambican" data-country="MZ">Mozambican</option><option value="Myanmar" data-country="MM">Myanmar</option><option value="Namibian" data-country="NA">Namibian</option><option value="Nauruan" data-country="NR">Nauruan</option><option value="Nepalese" data-country="NP">Nepalese</option><option value="New Zealander" data-country="NZ">New Zealander</option><option value="Nicaraguan" data-country="NI">Nicaraguan</option><option value="Nigerien" data-country="NE">Nigerien</option><option value="Nigerian" data-country="NG">Nigerian</option><option value="North Korean" data-country="KP">North Korean</option><option value="North Macedonian" data-country="MK">North Macedonian</option><option value="Norwegian" data-country="NO">Norwegian</option><option value="Omani" data-country="OM">Omani</option><option value="Pakistani" data-country="PK">Pakistani</option><option value="Palauan" data-country="PW">Palauan</option><option value="Palestinian" data-country="PS">Palestinian</option><option value="Panamanian" data-country="PA">Panamanian</option><option value="Papua New Guinean" data-country="PG">Papua New Guinean</option><option value="Paraguayan" data-country="PY">Paraguayan</option><option value="Peruvian" data-country="PE">Peruvian</option><option value="Polish" data-country="PL">Polish</option><option value="Portuguese" data-country="PT">Portuguese</option><option value="Qatari" data-country="QA">Qatari</option><option value="Romanian" data-country="RO">Romanian</option><option value="Russian" data-country="RU">Russian</option><option value="Rwandan" data-country="RW">Rwandan</option><option value="Saint Lucian" data-country="LC">Saint Lucian</option><option value="Salvadoran" data-country="SV">Salvadoran</option><option value="Samoan" data-country="WS">Samoan</option><option value="San Marinese" data-country="SM">San Marinese</option><option value="Sao Tomean" data-country="ST">Sao Tomean</option><option value="Saudi" data-country="SA">Saudi</option><option value="Senegalese" data-country="SN">Senegalese</option><option value="Serbian" data-country="RS">Serbian</option><option value="Seychellois" data-country="SC">Seychellois</option><option value="Sierra Leonean" data-country="SL">Sierra Leonean</option><option value="Singaporean" data-country="SG">Singaporean</option><option value="Slovak" data-country="SK">Slovak</option><option value="Slovenian" data-country="SI">Slovenian</option><option value="Solomon Islander" data-country="SB">Solomon Islander</option><option value="Somali" data-country="SO">Somali</option><option value="South African" data-country="ZA">South African</option><option value="South Korean" data-country="KR">South Korean</option><option value="South Sudanese" data-country="SS">South Sudanese</option><option value="Spanish" data-country="ES">Spanish</option><option value="Sri Lankan" data-country="LK">Sri Lankan</option><option value="Sudanese" data-country="SD">Sudanese</option><option value="Surinamese" data-country="SR">Surinamese</option><option value="Swedish" data-country="SE">Swedish</option><option value="Swiss" data-country="CH">Swiss</option><option value="Syrian" data-country="SY">Syrian</option><option value="Taiwanese" data-country="TW">Taiwanese</option><option value="Tajik" data-country="TJ">Tajik</option><option value="Tanzanian" data-country="TZ">Tanzanian</option><option value="Thai" data-country="TH">Thai</option><option value="Togolese" data-country="TG">Togolese</option><option value="Tongan" data-country="TO">Tongan</option><option value="Trinidadian and Tobagonian" data-country="TT">Trinidadian and Tobagonian</option><option value="Tunisian" data-country="TN">Tunisian</option><option value="Turkish" data-country="TR">Turkish</option><option value="Turkmen" data-country="TM">Turkmen</option><option value="Tuvaluan" data-country="TV">Tuvaluan</option><option value="Ugandan" data-country="UG">Ugandan</option><option value="Ukrainian" data-country="UA">Ukrainian</option><option value="Uruguayan" data-country="UY">Uruguayan</option><option value="Uzbek" data-country="UZ">Uzbek</option><option value="Vanuatuan" data-country="VU">Vanuatuan</option><option value="Venezuelan" data-country="VE">Venezuelan</option><option value="Vietnamese" data-country="VN">Vietnamese</option><option value="Yemeni" data-country="YE">Yemeni</option><option value="Zambian" data-country="ZM">Zambian</option><option value="Zimbabwean" data-country="ZW">Zimbabwean</option><option value="Other">Other</option>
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
      .eq(tenantField(), tenantValue()).eq('guest_id',guestId).order('created_at',{ascending:true});
    if (r.error) throw r.error;
    if (String(editingGuestId) !== String(guestId)) return;
    currentGuestDocuments = r.data || [];
    renderGuestDocuments();
  }

  async function getGuestDocumentUrl(document, guestId, download) {
    var sessionResult = await db.auth.getSession();
    var accessToken = sessionResult && sessionResult.data && sessionResult.data.session && sessionResult.data.session.access_token;
    if (!accessToken) throw new Error("Your session has expired. Please sign in again.");
    var result = await db.functions.invoke("direct-booking-guest-documents", {
      body: { action: "create_view_url", guestId: String(guestId), documentId: String(document.id), storagePath: document.storage_path, download: download === true },
      headers: { Authorization: "Bearer " + accessToken }
    });
    if (result.error) throw result.error;
    if (!result.data || result.data.success !== true || !result.data.signedUrl) throw new Error("Could not create a secure document link.");
    return result.data.signedUrl;
  }

  async function removeGuestDocumentSecurely(document, guestId) {
    var sessionResult = await db.auth.getSession();
    var accessToken = sessionResult && sessionResult.data && sessionResult.data.session && sessionResult.data.session.access_token;
    if (!accessToken) throw new Error("Your session has expired. Please sign in again.");
    var result = await db.functions.invoke("direct-booking-guest-documents", {
      body: { action: "remove_document", guestId: String(guestId), documentId: String(document.id), storagePath: document.storage_path },
      headers: { Authorization: "Bearer " + accessToken }
    });
    if (result.error) throw result.error;
    if (!result.data || result.data.success !== true) throw new Error("Could not remove the guest document.");
  }

  async function downloadGuestDocumentById(id) {
    var d = currentGuestDocuments.find(function(x){return String(x.id)===String(id);});
    if (!d) throw new Error("Document not found.");
    var signedUrl = await getGuestDocumentUrl(d, d.guest_id, true);
    var a=document.createElement("a"); a.href=signedUrl; a.target="_blank"; a.rel="noopener noreferrer";
    document.body.appendChild(a); a.click(); a.remove();
  }

  async function deleteGuestDocument(id) {
    if (isSaving) return;
    var d=currentGuestDocuments.find(function(x){return String(x.id)===String(id);});
    if (!d || !(await confirmGuestAction('Remove "'+d.file_name+'" from this guest?'))) return;
    await removeGuestDocumentSecurely(d, d.guest_id);
    currentGuestDocuments=currentGuestDocuments.filter(function(x){return String(x.id)!==String(id);});
    renderGuestDocuments();
    await loadGuests();
  }




function updateGuestNationalityFlag() {
  var select=document.getElementById('sf-guest-nationality');
  var flag=document.getElementById('sf-guest-nationality-flag');
  if(!select||!flag)return;
  var option=select.options[select.selectedIndex];
  var code=option&&option.getAttribute('data-country');
  if(code){
    flag.textContent=Array.from(code.toUpperCase()).map(function(ch){return String.fromCodePoint(ch.charCodeAt(0)+127397);}).join('');
  } else {
    var legacy={'British':'🇬🇧','American':'🇺🇸','Other':'🌐'};
    flag.textContent=legacy[select.value]||'🌐';
  }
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
      .eq(tenantField(), tenantValue())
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
          ...tenantPayload(),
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
        .eq('id',guestId).eq(tenantField(), tenantValue()).select('id').maybeSingle();
      if(updateResult.error) throw updateResult.error;
      if(!updateResult.data) throw new Error('Guest update was not completed. Please refresh and try again.');
    }

    // Upload and register each selected file independently.
    for (var ui=0; ui<selectedFiles.length; ui++) {
      var file=selectedFiles[ui];
      var path=tenantValue()+'/'+guestId+'/'+createUniqueFileName(fileExtensions[ui]);
      var upload=await db.storage.from(STORAGE_BUCKET).upload(path,file,{
        cacheControl:'3600',upsert:false,contentType:file.type
      });
      if(upload.error) throw new Error('Upload failed for '+file.name+': '+upload.error.message);
      uploadedFiles.push({path:path,file:file});
    }
    if(uploadedFiles.length) {
      var rows=uploadedFiles.map(function(x){return {
        ...tenantPayload(),guest_id:guestId,file_name:x.file.name,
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
        .eq(tenantField(), tenantValue()).in('storage_path', failedPaths);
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
    var counts={new:0,returning:0,current:0,past:0};
    guests.forEach(function(g){var c=getGuestCategory(g);if(c.returning)counts.returning++;else counts.new++;if(c.current)counts.current++;if(c.past)counts.past++;});
    if(totalElement)totalElement.textContent=guests.length;
    if(newElement)newElement.textContent=counts.new;
    if(inHouseElement)inHouseElement.textContent=counts.returning;
    if(upcomingElement)upcomingElement.textContent=counts.current;
    if(checkedOutElement)checkedOutElement.textContent=counts.past;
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
      .eq(tenantField(), tenantValue())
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

  if (!isIndividualSaas) {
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
    .eq(tenantField(), tenantValue())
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

  }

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
  if (!guestId || !profile || (!profile.company_id && !isIndividualSaas)) return;

  var guest = guests.find(function (item) {
    return String(item.id) === String(guestId);
  });

  if (!guest) {
    showNotice('Guest not found.','error');
    return;
  }

  var confirmed = await confirmGuestAction(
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
      .eq(tenantField(), tenantValue())
      .eq('guest_id', guestId)
      .limit(1);

    if (reservationCheck.error) {
      throw reservationCheck.error;
    }

    if (reservationCheck.data && reservationCheck.data.length > 0) {
      showNotice('This guest cannot be deleted because they are linked to a reservation.','error');
      return;
    }

    // Long-term rental contracts remain company-scoped in the current schema.
    if (!isIndividualSaas) {
      var contractCheck = await db
        .from('long_term_contracts')
        .select('id')
        .eq('company_id', profile.company_id)
        .eq('guest_id', guestId)
        .limit(1);

      if (contractCheck.error) throw contractCheck.error;
      if (contractCheck.data && contractCheck.data.length > 0) {
        showNotice('This guest cannot be deleted because they are linked to a long-term rental contract.','error');
        return;
      }
    }

    // Collect every document path before the guest row cascades its document records.
    var guestDocsResult = await db.from('guest_documents')
      .select('storage_path')
      .eq(tenantField(), tenantValue())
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
      .eq(tenantField(), tenantValue())
      .select('id')
      .maybeSingle();

    if (deleteResult.error) {
      if (deleteResult.error.code === '23503') {
        showNotice('This guest is linked to another record and cannot be deleted.','error');
        return;
      }

      throw deleteResult.error;
    }

    if (!deleteResult.data) {
      showNotice('Guest was not deleted. The record may no longer exist or you may not have permission.','error');
      return;
    }

    // Delete all guest documents from Storage after the guest row is deleted.
    if (documentPaths.length) {
      var storageResult = await db.storage.from(STORAGE_BUCKET).remove(documentPaths);
      if (storageResult.error) {
        console.error('StayFlow guest document deletion error:', storageResult.error);
        await loadGuests();
        showNotice('Guest deleted successfully, but one or more documents could not be removed from storage.','error');
        return;
      }
    }

    await loadGuests();

    showNotice('Guest deleted successfully.','success');

  } catch (error) {
    console.error('StayFlow delete guest error:', error);

    showNotice('Unable to delete guest. Please check the console for details.','error');
  }
}
  
function getGuestCategory(guest) {
  var stays = guestReservations[String(guest.id)] || [];
  var valid = stays.filter(function(s) {
    var raw=String(s.reservation_status||'').toLowerCase();
    return raw.indexOf('cancel')===-1 && raw.indexOf('no show')===-1;
  });
  var now=new Date(); now.setHours(0,0,0,0);
  var hasCurrent=valid.some(function(s){
    var start=s.check_in?new Date(String(s.check_in).substring(0,10)+'T00:00:00'):null;
    var end=s.check_out?new Date(String(s.check_out).substring(0,10)+'T00:00:00'):null;
    return start&&start<=now&&(!end||now<end);
  });
  var hasUpcoming=valid.some(function(s){
    var start=s.check_in?new Date(String(s.check_in).substring(0,10)+'T00:00:00'):null;
    return start&&start>now;
  });
  var count=guestReservationCounts[String(guest.id)]||0;
  return {count:count, returning:count>=2, current:hasCurrent, upcoming:hasUpcoming, past:valid.length>0&&!hasCurrent&&!hasUpcoming};
}
function openGuestProfile(guest) {
  if(!guest)return;
  var old=document.getElementById('sf-guest-profile-drawer');if(old)old.remove();
  var stays=(guestReservations[String(guest.id)]||[]).slice().sort(function(a,b){return String(b.check_in||'').localeCompare(String(a.check_in||''));});
  var category=getGuestCategory(guest);
  var initials=String(guest.full_name||'G').trim().split(/\\s+/).slice(0,2).map(function(x){return x.charAt(0);}).join('').toUpperCase();
  var drawer=document.createElement('div');drawer.id='sf-guest-profile-drawer';drawer.className='sf-guest-profile-drawer open';
  drawer.innerHTML='<div class="sf-guest-profile-backdrop" data-guest-profile-close></div><aside class="sf-guest-profile-panel"><header><div><small>GUEST PROFILE</small><h2>Guest Details</h2></div><button type="button" data-guest-profile-close aria-label="Close">×</button></header><section class="sf-guest-profile-identity"><span class="sf-guest-avatar">'+escapeHTML(initials)+'</span><div><h3>'+escapeHTML(guest.full_name||'Guest')+'</h3><p>'+escapeHTML(guest.nationality||'Nationality not set')+'</p><span class="sf-guest-type '+(category.returning?'returning':'new')+'">'+(category.returning?'Returning Guest':'New Guest')+'</span></div></section><section class="sf-guest-profile-contact"><div><small>Phone</small><strong>'+escapeHTML(guest.phone||'—')+'</strong></div><div><small>Email</small><strong>'+escapeHTML(guest.email||'—')+'</strong></div><div><small>Guest Status</small><strong>'+(category.current?'Currently Staying':category.upcoming?'Upcoming':category.past?'Past Guest':'No Stay')+'</strong></div><div><small>Total Bookings</small><strong>'+category.count+'</strong></div></section><h3 class="sf-guest-profile-section-title">Booking History</h3><div class="sf-guest-profile-bookings">'+(stays.length?stays.map(function(stay){var p=Array.isArray(stay.properties)?(stay.properties[0]||{}):(stay.properties||{});return '<article><strong>'+escapeHTML(p.property_name||'Property')+'</strong><span>'+escapeHTML(stay.check_in||'—')+' – '+escapeHTML(stay.check_out||'—')+'</span><small>'+escapeHTML(stay.reservation_status||'Reservation')+'</small></article>';}).join(''):'<p>No booking history found.</p>')+'</div><footer><button type="button" class="sf-guest-profile-edit" data-profile-edit="'+escapeHTML(guest.id)+'">Edit Guest</button><button type="button" class="sf-guest-profile-delete" data-profile-delete="'+escapeHTML(guest.id)+'">Delete Guest</button></footer></aside>';
  document.body.appendChild(drawer);document.body.style.overflow='hidden';
  var docsHost=document.createElement('section');
  docsHost.className='sf-guest-profile-documents';
  docsHost.innerHTML='<h3 class="sf-guest-profile-section-title">Documents</h3><div class="sf-guest-profile-doc-list"><p>Loading documents...</p></div>';
  var bookingTitle=drawer.querySelector('.sf-guest-profile-section-title');
  bookingTitle.parentNode.insertBefore(docsHost,bookingTitle);
  (async function(){
    var list=docsHost.querySelector('.sf-guest-profile-doc-list');
    try{
      var result=await db.from('guest_documents')
        .select('id,file_name,storage_path,mime_type,file_size,created_at')
        .eq(tenantField(), tenantValue()).eq('guest_id',guest.id)
        .order('created_at',{ascending:false});
      if(result.error)throw result.error;
      var documents=result.data||[];
      if(guest.id_document_path&&!documents.some(function(d){return d.storage_path===guest.id_document_path;})){
        documents.unshift({id:'legacy-id',file_name:String(guest.id_document_path).split('/').pop()||'Identity document',storage_path:guest.id_document_path,mime_type:'',file_size:null,created_at:null});
      }
      if(!documents.length){list.innerHTML='<p class="sf-guest-doc-empty">No documents uploaded for this guest.</p>';return;}
      list.innerHTML=documents.map(function(d,i){
        return '<article class="sf-guest-profile-document"><span class="sf-guest-doc-icon">▤</span><div class="sf-guest-doc-copy"><strong>'+escapeHTML(d.file_name||'Guest document')+'</strong><small>'+(d.created_at?escapeHTML(String(d.created_at).substring(0,10)):'Guest ID document')+'</small></div><button type="button" data-profile-doc-index="'+i+'">View</button></article>';
      }).join('');
      list.querySelectorAll('[data-profile-doc-index]').forEach(function(button){
        button.addEventListener('click',async function(){
          var d=documents[Number(button.getAttribute('data-profile-doc-index'))];
          try{
            var previewWindow=window.open('about:blank','_blank');
            var signedUrl=await getGuestDocumentUrl(d,guest.id,false);
            if(previewWindow){previewWindow.opener=null;previewWindow.location.href=signedUrl;}
            else window.location.href=signedUrl;
          }catch(error){console.error('Guest document view error:',error);showNotice('Unable to open this document. Check the document access permissions.','error');}
        });
      });
    }catch(error){
      console.error('Guest profile documents error:',error);
      list.innerHTML='<p class="sf-guest-doc-empty">Unable to load guest documents.</p>';
    }
  })();
  drawer.addEventListener('click',function(event){if(event.target.closest('[data-guest-profile-close]')){drawer.remove();document.body.style.overflow='';return;}var edit=event.target.closest('[data-profile-edit]');if(edit){drawer.remove();document.body.style.overflow='';openModal(guest);return;}var del=event.target.closest('[data-profile-delete]');if(del){drawer.remove();document.body.style.overflow='';deleteGuest(guest.id);}});
}
function getFilteredGuestsForExport(){
 var q=searchInput?searchInput.value.trim().toLowerCase():'',nat=nationalityFilter?nationalityFilter.value:'',cat=activeGuestCategory||'all';
 return guests.filter(function(g){var stays=guestReservations[String(g.id)]||[],pt=stays.map(function(s){var p=Array.isArray(s.properties)?(s.properties[0]||{}):(s.properties||{});return [p.property_name,p.building,p.apartment].join(' ');}).join(' ').toLowerCase(),m=!q||String(g.full_name||'').toLowerCase().includes(q)||String(g.phone||'').toLowerCase().includes(q)||String(g.email||'').toLowerCase().includes(q)||pt.includes(q),c=getGuestCategory(g),cm=cat==='all'||(cat==='new'&&c.count<2)||(cat==='returning'&&c.returning)||(cat==='current'&&c.current)||(cat==='past'&&c.past),v=statusFilter?statusFilter.value:'',sm=!v||(v==='inhouse'&&c.current)||(v==='upcoming'&&c.upcoming)||(v==='checkedout'&&c.past)||(v==='nostay'&&c.count===0);return m&&cm&&sm&&(!nat||String(g.nationality||'')===nat);});
}
function loadZipLibrary(){return new Promise(function(resolve,reject){if(window.JSZip){resolve(window.JSZip);return;}var s=document.createElement('script');s.src='https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js';s.onload=function(){window.JSZip?resolve(window.JSZip):reject(new Error('ZIP library unavailable'));};s.onerror=function(){reject(new Error('Could not load ZIP library'));};document.head.appendChild(s);});}
function exportCsvCell(v){var x=v==null?'':(typeof v==='object'?JSON.stringify(v):String(v));return '"'+x.replace(/"/g,'""')+'"';}
async function exportGuestsBundle(button){
 var original=button.textContent;
 try{
  button.disabled=true;button.textContent='Preparing export...';
  var selected=getFilteredGuestsForExport();if(!selected.length){alert('No guests match the selected filters.');return;}
  var JSZip=await loadZipLibrary(),zip=new JSZip(),idMap={};selected.forEach(function(g){idMap[String(g.id)]=true;});
  var docs=[],offset=0,limit=500;
  while(true){var dr=await db.from('guest_documents').select('id,guest_id,file_name,storage_path,mime_type,file_size,created_at').eq(tenantField(), tenantValue()).range(offset,offset+limit-1);if(dr.error)throw dr.error;var batch=dr.data||[];docs=docs.concat(batch.filter(function(d){return idMap[String(d.guest_id)];}));if(batch.length<limit)break;offset+=limit;}
  var guestRows=selected.map(function(g){var c=getGuestCategory(g);return {guest_id:g.id,full_name:g.full_name,phone:g.phone,email:g.email,nationality:g.nationality,document_type:g.document_type,document_number:g.document_number,id_document_path:g.id_document_path,notes:g.notes,created_at:g.created_at,guest_type:c.returning?'Returning Guest':'New Guest',guest_status:c.current?'Currently Staying':c.upcoming?'Upcoming':c.past?'Past Guest':'No Stay',reservation_count:c.count,documents_count:guestDocumentCounts[String(g.id)]||0};});
  var history=[];selected.forEach(function(g){(guestReservations[String(g.id)]||[]).forEach(function(s){var p=Array.isArray(s.properties)?(s.properties[0]||{}):(s.properties||{});history.push({guest_id:g.id,guest_name:g.full_name,property_name:p.property_name||'',building:p.building||'',apartment:p.apartment||'',check_in:s.check_in||'',check_out:s.check_out||'',status:s.reservation_status||''});});});
  var gh=Object.keys(guestRows[0]),hh=['guest_id','guest_name','property_name','building','apartment','check_in','check_out','status'],nl=String.fromCharCode(10),bom=String.fromCharCode(65279);
  zip.file('guests.csv',bom+[gh.map(exportCsvCell).join(',')].concat(guestRows.map(function(r){return gh.map(function(k){return exportCsvCell(r[k]);}).join(',');})).join(nl));
  zip.file('booking-and-rental-history.csv',bom+[hh.map(exportCsvCell).join(',')].concat(history.map(function(r){return hh.map(function(k){return exportCsvCell(r[k]);}).join(',');})).join(nl));
  zip.file('guest-data.json',JSON.stringify({exported_at:new Date().toISOString(),filters:{category:activeGuestCategory,search:searchInput?searchInput.value:'',stay_status:statusFilter?statusFilter.value:'',nationality:nationalityFilter?nationalityFilter.value:''},guests:guestRows,history:history,documents:docs},null,2));
  var allDocs=docs.slice();selected.forEach(function(g){if(g.id_document_path&&!allDocs.some(function(d){return String(d.guest_id)===String(g.id)&&d.storage_path===g.id_document_path;}))allDocs.push({id:'legacy-id',guest_id:g.id,file_name:'Identity document',storage_path:g.id_document_path});});
  var detailFolders={},safeDetailName=function(x){return String(x||'Guest').replace(/[\\/:*?"<>|]/g,'_');};
  selected.forEach(function(g){
    var folderName=safeDetailName(g.full_name)+'_'+String(g.id).slice(0,8),guestFolder=zip.folder(folderName),state=getGuestCategory(g);
    detailFolders[String(g.id)]=guestFolder;
    var guestStays=(guestReservations[String(g.id)]||[]).map(function(s){var p=Array.isArray(s.properties)?(s.properties[0]||{}):(s.properties||{});return {property:p.property_name||'',building:p.building||'',apartment:p.apartment||'',check_in:s.check_in||'',check_out:s.check_out||'',status:s.reservation_status||''};});
    var guestDocs=docs.filter(function(d){return String(d.guest_id)===String(g.id);});
    var details=[
      'HOSTAVATION - GUEST DETAILS',
      '===========================',
      '',
      'Full name: '+(g.full_name||''),
      'Phone number: '+(g.phone||'Not provided'),
      'Email: '+(g.email||'Not provided'),
      'Nationality: '+(g.nationality||'Not provided'),
      'Document type: '+(g.document_type||''),
      'Document number: '+(g.document_number||''),
      'Guest type: '+(state.returning?'Returning Guest':'New Guest'),
      'Guest status: '+(state.current?'Currently Staying':state.upcoming?'Upcoming':state.past?'Past Guest':'No Stay'),
      'Reservations count: '+state.count,
      'Created at: '+(g.created_at||''),
      'Notes: '+(g.notes||''),
      '',
      'ALL STORED GUEST FIELDS',
      '-----------------------',
      JSON.stringify(g,null,2),
      '',
      'BOOKING / STAY HISTORY',
      '----------------------',
      JSON.stringify(guestStays,null,2),
      '',
      'DOCUMENTS',
      '---------',
      JSON.stringify(guestDocs.map(function(d){return {file_name:d.file_name,mime_type:d.mime_type,file_size:d.file_size,created_at:d.created_at,storage_path:d.storage_path};}),null,2)
    ].join(String.fromCharCode(10));
    guestFolder.file('guest-details.txt',details);
  });
  var folder=zip.folder('documents'),failed=[],done=0;
  for(var i=0;i<allDocs.length;i++){var d=allDocs[i];if(!d.storage_path)continue;try{var signedUrl=await getGuestDocumentUrl(d,d.guest_id,false);var response=await fetch(signedUrl);if(!response.ok)throw new Error('HTTP '+response.status);var g=selected.find(function(x){return String(x.id)===String(d.guest_id);}),safe=function(x){return String(x||'Guest').replace(/[\\/:*?"<>|]/g,'_');};(detailFolders[String(d.guest_id)]||folder.folder(safe(g&&g.full_name)+'_'+String(d.guest_id).slice(0,8))).folder('documents').file(safe(d.file_name||('document-'+(i+1))),await response.blob());done++;}catch(e){failed.push({guest_id:d.guest_id,file_name:d.file_name||d.storage_path,error:e.message||String(e)});}button.textContent='Downloading documents '+(i+1)+'/'+allDocs.length;}
  zip.file('export-summary.json',JSON.stringify({guests:selected.length,history_records:history.length,documents_found:allDocs.length,documents_downloaded:done,documents_failed:failed},null,2));
  var blob=await zip.generateAsync({type:'blob',compression:'DEFLATE',compressionOptions:{level:6}}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='hostavation-guests-'+new Date().toISOString().slice(0,10)+'.zip';document.body.appendChild(a);a.click();a.remove();setTimeout(function(){URL.revokeObjectURL(url);},30000);if(failed.length)alert(failed.length+' document(s) could not be included. See export-summary.json in the ZIP.');
 }catch(e){console.error('Guests export failed:',e);alert('Guest export failed: '+(e.message||'Unknown error'));}finally{button.disabled=false;button.textContent=original;}
}
function renderTable() {
  var search=searchInput?searchInput.value.trim().toLowerCase():'';
  var nationalityValue=nationalityFilter?nationalityFilter.value:'';
  var category=activeGuestCategory||'all';
  var filtered=guests.filter(function(g){
    var stays=guestReservations[String(g.id)]||[];
    var propertyText=stays.map(function(s){var p=Array.isArray(s.properties)?(s.properties[0]||{}):(s.properties||{});return [p.property_name,p.building,p.apartment].join(' ');}).join(' ').toLowerCase();
    var matches=!search||String(g.full_name||'').toLowerCase().includes(search)||String(g.phone||'').toLowerCase().includes(search)||String(g.email||'').toLowerCase().includes(search)||propertyText.includes(search);
    var state=getGuestCategory(g);
    var categoryMatch=category==='all'||(category==='new'&&state.count<2)||(category==='returning'&&state.returning)||(category==='current'&&state.current)||(category==='past'&&state.past);
    var legacyState=statusFilter?statusFilter.value:'';
    var legacyMatch=!legacyState||(legacyState==='inhouse'&&state.current)||(legacyState==='upcoming'&&state.upcoming)||(legacyState==='checkedout'&&state.past)||(legacyState==='nostay'&&state.count===0);
    return matches&&categoryMatch&&legacyMatch&&(!nationalityValue||String(g.nationality||'')===nationalityValue);
  });
  var size=activeGuestView==='cards'?12:5;
  var totalPages=Math.max(1,Math.ceil(filtered.length/size));currentPage=Math.min(currentPage,totalPages);
  var offset=(currentPage-1)*size;var items=filtered.slice(offset,offset+size);
  var cardHost=document.getElementById('sf-guests-card-grid');
  var tableWrap=document.querySelector('#sf-guests .sf-guests-table-wrapper');
  if(cardHost) {
    cardHost.hidden=activeGuestView!=='cards';
    cardHost.style.display=activeGuestView==='cards'?'grid':'none';
    cardHost.innerHTML=items.map(function(g){
      var state=getGuestCategory(g),stays=(guestReservations[String(g.id)]||[]).slice().sort(function(a,b){return String(b.check_in||'').localeCompare(String(a.check_in||''));});
      var stay=stays[0],p=stay?(Array.isArray(stay.properties)?(stay.properties[0]||{}):(stay.properties||{})):{};
      var initials=String(g.full_name||'G').trim().split(/\\s+/).slice(0,2).map(function(x){return x.charAt(0);}).join('').toUpperCase();
      var docs=guestDocumentCounts[String(g.id)]||(g.id_document_path?1:0);
      var type=state.returning?'Returning Guest':'New Guest';
      var status=state.current?'Currently Staying':state.upcoming?'Upcoming':state.past?'Past Guest':'No Stay';
      return '<article class="sf-guest-card" data-guest-card="'+escapeHTML(g.id)+'"><div class="sf-guest-card-top"><span class="sf-guest-type '+(state.returning?'returning':'new')+'">'+type+'</span><span class="sf-guest-card-id">Guest</span></div><div class="sf-guest-card-person"><span class="sf-guest-avatar">'+escapeHTML(initials)+'</span><div class="sf-guest-card-person-copy"><strong>'+escapeHTML(g.full_name||'Guest')+'</strong><span>'+escapeHTML(g.nationality||'Nationality not set')+'</span></div><span class="sf-guest-card-state '+(state.current?'current':state.upcoming?'upcoming':state.past?'past':'')+'">'+status+'</span></div><div class="sf-guest-card-contact"><span>☎ '+escapeHTML(g.phone||'—')+'</span><span>✉ '+escapeHTML(g.email||'—')+'</span></div><div class="sf-guest-card-metrics"><div><strong>'+state.count+'</strong><small>Bookings</small></div><div><strong>'+docs+'</strong><small>Documents</small></div><div><strong>'+escapeHTML(stay&&stay.check_out?String(stay.check_out).substring(0,10):'—')+'</strong><small>Last checkout</small></div></div><div class="sf-guest-card-property">'+escapeHTML(p.property_name||'No property history')+'</div><div class="sf-guest-card-actions"><button type="button" class="sf-guest-card-view" data-guest-id="'+escapeHTML(g.id)+'">View Profile</button><button type="button" class="sf-guest-edit-btn" data-guest-id="'+escapeHTML(g.id)+'">Edit</button><button type="button" class="sf-guest-download-btn" data-guest-id="'+escapeHTML(g.id)+'">Documents</button><button type="button" class="sf-guest-delete-btn" data-guest-id="'+escapeHTML(g.id)+'">Delete</button></div></article>';
    }).join('')||'<div class="sf-guests-empty">No guests match your filters.</div>';
  }
  if(tableWrap){tableWrap.hidden=activeGuestView!=='list';tableWrap.style.display=activeGuestView==='list'?'block':'none';}
  if(tableBody) {
    if(!items.length)tableBody.innerHTML='<tr><td colspan="8" class="sf-guests-empty">No guests match your filters.</td></tr>';
    else tableBody.innerHTML=items.map(function(g){
      var result=getGuestStayState(g),stay=result.stay,p=stay?(Array.isArray(stay.properties)?(stay.properties[0]||{}):(stay.properties||{})):{};
      var unit=[p.building?'Building '+p.building:'',p.apartment?'Apt '+p.apartment:''].filter(Boolean).join(' · ');
      var dates=stay?[stay.check_in,stay.check_out].filter(Boolean).map(function(d){return String(d).substring(0,10);}).join(' – '):'—';
      var docs=guestDocumentCounts[String(g.id)]||(g.id_document_path?1:0);
      var initials=String(g.full_name||'G').trim().split(/\\s+/).slice(0,2).map(function(x){return x.charAt(0);}).join('').toUpperCase();
      return '<tr><td class="sf-guest-person"><span class="sf-guest-avatar">'+escapeHTML(initials)+'</span><span class="sf-guest-person-copy"><strong>'+escapeHTML(g.full_name)+'</strong>'+getGuestTypeBadge(g)+'</span></td><td>'+escapeHTML(g.phone||'—')+'<br>'+escapeHTML(g.email||'—')+'</td><td>'+escapeHTML(p.property_name||'—')+'<br>'+escapeHTML(unit)+'</td><td>'+escapeHTML(dates)+'</td><td>'+escapeHTML(g.nationality||'—')+'</td><td>'+escapeHTML(getGuestCategory(g).current?'Currently Staying':getGuestCategory(g).upcoming?'Upcoming':getGuestCategory(g).past?'Past Guest':'No Stay')+'</td><td>'+docs+' files</td><td class="sf-guests-actions"><button type="button" class="sf-guest-edit-btn" data-guest-id="'+escapeHTML(g.id)+'">Edit</button><button type="button" class="sf-guest-download-btn" data-guest-id="'+escapeHTML(g.id)+'">Documents</button><button type="button" class="sf-guest-delete-btn" data-guest-id="'+escapeHTML(g.id)+'">Delete</button></td></tr>';
    }).join('');
  }
  if(guestsCountElement)guestsCountElement.textContent='Showing '+(filtered.length?offset+1:0)+'–'+Math.min(offset+items.length,filtered.length)+' of '+filtered.length+' guests';
  if(paginationElement){var controls='';for(var p=1;p<=totalPages;p++){if(totalPages>7&&p>2&&p<totalPages-1&&Math.abs(p-currentPage)>1){if(p===3||p===totalPages-2)controls+='<span class="sf-page-ellipsis">…</span>';continue;}controls+='<button type="button" data-page="'+p+'" class="'+(p===currentPage?'active':'')+'">'+p+'</button>';}paginationElement.innerHTML='<button type="button" data-page="'+Math.max(1,currentPage-1)+'" '+(currentPage===1?'disabled':'')+'>Previous</button>'+controls+'<button type="button" data-page="'+Math.min(totalPages,currentPage+1)+'" '+(currentPage===totalPages?'disabled':'')+'>Next</button>';}
  root.querySelectorAll('[data-guest-category]').forEach(function(btn){btn.classList.toggle('active',btn.getAttribute('data-guest-category')===category);});
  root.querySelectorAll('[data-guest-view]').forEach(function(btn){btn.classList.toggle('active',btn.getAttribute('data-guest-view')===activeGuestView);});
}

  /* ==============================
     LOAD GUESTS
  ============================== */

  async function loadGuests() {
   var result = await db
  .from('guests')
  .select('id, full_name, phone, email, nationality, document_type, document_number, id_document_path, notes, created_at')
  .eq(tenantField(), tenantValue())
  .order('created_at', { ascending: false });

    if (result.error) throw result.error;

    guests = result.data || [];

    await loadReturningGuests();
    var docsResult=await db.from('guest_documents').select('guest_id').eq(tenantField(), tenantValue());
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

  var guestCardGrid=document.getElementById('sf-guests-card-grid');
  if(guestCardGrid){
    guestCardGrid.addEventListener('click',function(event){
      var editButton=event.target.closest('.sf-guest-edit-btn');
      if(editButton){
        var editId=editButton.getAttribute('data-guest-id');
        var editGuest=guests.find(function(item){return String(item.id)===String(editId);});
        if(editGuest)openModal(editGuest);
        return;
      }
      var deleteButton=event.target.closest('.sf-guest-delete-btn');
      if(deleteButton){
        deleteGuest(deleteButton.getAttribute('data-guest-id'));
        return;
      }
      var downloadButton=event.target.closest('.sf-guest-download-btn');
      if(downloadButton){
        downloadGuestDocument(downloadButton.getAttribute('data-guest-id'));
        return;
      }
    });
  }
  var exportButton=document.getElementById('sf-guests-export-btn');if(exportButton)exportButton.addEventListener('click',function(){exportGuestsBundle(exportButton);});
  root.addEventListener('click',function(event){var categoryButton=event.target.closest('[data-guest-category]');if(categoryButton){activeGuestCategory=categoryButton.getAttribute('data-guest-category');currentPage=1;renderTable();return;}var viewButton=event.target.closest('[data-guest-view]');if(viewButton){activeGuestView=viewButton.getAttribute('data-guest-view');currentPage=1;renderTable();return;}var profileButton=event.target.closest('.sf-guest-card-view');var card=event.target.closest('[data-guest-card]');if(profileButton|| (card&&!event.target.closest('button'))){var guestId=profileButton?profileButton.getAttribute('data-guest-id'):card.getAttribute('data-guest-card');var g=guests.find(function(x){return String(x.id)===String(guestId);});if(g)openGuestProfile(g);}});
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
        .select('company_id, role, is_active, company_saas_access')
        .eq('id', session.user.id)
        .maybeSingle();

      if (profileResult.error) throw profileResult.error;

      profile = profileResult.data;

      if (!profile || profile.is_active !== true) {
        window.location.replace('/login');
        return;
      }
      var roleAccessResult = await db.rpc('hv_current_user_role_access');
      if (roleAccessResult.error) throw roleAccessResult.error;
      var roleAccess = roleAccessResult.data || {};
      isIndividualSaas = roleAccess.is_individual_saas === true;
      if (isIndividualSaas) {
        var accountResult = await db.rpc('sf_pm_current_billing_account_id');
        if (accountResult.error) throw accountResult.error;
        if (!accountResult.data) throw new Error('An active Individual SaaS subscription is required.');
        billingAccountId = accountResult.data;
      } else if (!profile.company_id || ['owner', 'admin', 'employee'].indexOf(profile.role) === -1) {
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
