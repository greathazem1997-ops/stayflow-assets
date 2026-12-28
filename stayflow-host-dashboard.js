(function () {
  'use strict';

  var root = document.getElementById('sf-host-dashboard');
  if (!root || root.dataset.initialized === '1') return;
  root.dataset.initialized = '1';

  var PROJECT_URL = 'https://lgqqdtbctaabhvokztmh.supabase.co';
  var PUBLISHABLE_KEY = 'sb_publishable_nPws8wXK9aHSvI9b2oHl6Q_6yGLpFkh';

  function showNotice(message) {
    var notice = root.querySelector('#sfh-notice');
    if (!notice) return;
    notice.textContent = message;
    notice.hidden = false;
  }

  function hideNotice() {
    var notice = root.querySelector('#sfh-notice');
    if (notice) notice.hidden = true;
  }

  function loadClient() {
    if (window.StayFlowClientPromise) {
      return window.StayFlowClientPromise.then(function (client) {
        if (!client || !client.auth) {
          throw new Error('The Hostavation authentication service could not be loaded.');
        }
        return client;
      });
    }

    if (window.StayFlowSupabase && window.StayFlowSupabase.auth) {
      return Promise.resolve(window.StayFlowSupabase);
    }

    if (window.StayFlowReady && typeof window.StayFlowReady.then === 'function') {
      return window.StayFlowReady.then(function (client) {
        if (!client || !client.auth) {
          throw new Error('The Hostavation authentication service could not be loaded.');
        }
        return client;
      });
    }

    return Promise.reject(new Error('The shared Hostavation authentication service is not initialized.'));
  }

  function setAccount(session) {
    var email = session && session.user ? (session.user.email || '') : '';
    var emailNode = root.querySelector('#sfh-user-email');
    var nameNode = root.querySelector('#sfh-account-name');
    var avatarNode = root.querySelector('#sfh-avatar');
    if (emailNode) emailNode.textContent = email || 'Signed-in account';
    if (nameNode) nameNode.textContent = email ? email.split('@')[0] : 'Host Account';
    if (avatarNode) avatarNode.textContent = (email || 'H').trim().charAt(0).toUpperCase();
  }

  var validPanels = ['overview','bookings','calendar','listings','pricing','earnings','reviews','messages','notifications','settings','support'];

  function panelFromHash() {
    var name = (window.location.hash || '').replace(/^#/, '').toLowerCase();
    return validPanels.indexOf(name) !== -1 ? name : 'overview';
  }

  function activatePanel(name, updateUrl) {
    if (validPanels.indexOf(name) === -1) name = 'overview';
    if (updateUrl !== false && window.location.hash !== '#' + name) {
      window.history.pushState({ hostPanel: name }, '', '#' + name);
    }
    root.querySelectorAll('[data-panel-view]').forEach(function (panel) {
      panel.classList.toggle('is-visible', panel.getAttribute('data-panel-view') === name);
    });
    root.querySelectorAll('[data-panel]').forEach(function (button) {
      button.classList.toggle('is-active', button.getAttribute('data-panel') === name);
    });
    var bottomMoreButton = root.querySelector('#sfh-bottom-more');
    var primaryHostPanels = ['overview','bookings','calendar','listings'];
    if (bottomMoreButton) bottomMoreButton.classList.toggle('is-active', primaryHostPanels.indexOf(name) === -1);
    root.querySelectorAll('[data-open-panel]').forEach(function (button) {
      button.setAttribute('aria-current', button.getAttribute('data-open-panel') === name ? 'page' : 'false');
    });
    var sidebar = root.querySelector('#sfh-sidebar');
    var overlay = root.querySelector('#sfh-overlay');
    var toggle = root.querySelector('#sfh-menu-toggle');
    var moreMenu = root.querySelector('#sfh-bottom-more-menu');
    var moreButton = root.querySelector('#sfh-bottom-more');
    if (moreMenu) moreMenu.hidden = true;
    if (moreButton) moreButton.setAttribute('aria-expanded', 'false');
    if (sidebar) sidebar.classList.remove('is-open');
    if (overlay) overlay.classList.remove('is-open');
    if (toggle) toggle.setAttribute('aria-expanded', 'false');
    hideNotice();
  }

  root.querySelectorAll('[data-panel]').forEach(function (button) {
    button.addEventListener('click', function () {
      activatePanel(button.getAttribute('data-panel'));
    });
  });
  root.querySelectorAll('[data-open-panel]').forEach(function (button) {
    button.addEventListener('click', function () {
      activatePanel(button.getAttribute('data-open-panel'));
    });
  });

  function restorePanelFromUrl() {
    var name = panelFromHash();
    if (window.location.hash !== '#' + name) {
      window.history.replaceState({ hostPanel: name }, '', window.location.pathname + window.location.search + '#' + name);
    }
    activatePanel(name, false);
  }

  window.addEventListener('popstate', restorePanelFromUrl);
  window.addEventListener('hashchange', restorePanelFromUrl);
  restorePanelFromUrl();

  var sidebar = root.querySelector('#sfh-sidebar');
  var overlay = root.querySelector('#sfh-overlay');
  var toggle = root.querySelector('#sfh-menu-toggle');
  function closeMenu() {
    if (sidebar) sidebar.classList.remove('is-open');
    if (overlay) overlay.classList.remove('is-open');
    if (toggle) toggle.setAttribute('aria-expanded', 'false');
  }
  if (toggle) toggle.addEventListener('click', function () {
    var open = sidebar && !sidebar.classList.contains('is-open');
    if (sidebar) sidebar.classList.toggle('is-open', open);
    if (overlay) overlay.classList.toggle('is-open', open);
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  if (overlay) overlay.addEventListener('click', closeMenu);
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') closeMenu();
  });

  var logout = root.querySelector('#sfh-logout');
  var bottomMore = root.querySelector('#sfh-bottom-more');
  var bottomMoreMenu = root.querySelector('#sfh-bottom-more-menu');
  if (bottomMore && bottomMoreMenu) bottomMore.addEventListener('click', function () {
    bottomMoreMenu.hidden = !bottomMoreMenu.hidden;
    bottomMore.setAttribute('aria-expanded', bottomMoreMenu.hidden ? 'false' : 'true');
  });
  var bottomLogout = root.querySelector('#sfh-bottom-logout');
  if (bottomLogout && logout) bottomLogout.addEventListener('click', function () { logout.click(); });
  if (logout) logout.addEventListener('click', async function () {
    logout.disabled = true;
    try {
      var authClient = await loadClient();
      var result = await authClient.auth.signOut({ scope: 'local' });
      if (result.error) throw result.error;
      window.location.replace('/login');
    } catch (error) {
      console.error('Hostavation Host sign-out error:', error);
      showNotice(error.message || 'Unable to sign out. Please try again.');
      logout.disabled = false;
    }
  });

  var createListing = root.querySelector('#sfh-create-listing');
  var listingWizard = root.querySelector('#sfh-listing-wizard');
  var activeDraftId = null;
  var currentHostUserId = null;
  var editingListingId = null;

  function resetListingWizard() {
    activeDraftId = null;
    editingListingId = null;
    draftData = {};
    photoItems = [];
    root.querySelectorAll('#sfh-listing-wizard input, #sfh-listing-wizard select, #sfh-listing-wizard textarea, #sfh-listing-wizard button').forEach(function (node) {
      node.disabled = false;
      if (node.type === 'checkbox' || node.type === 'radio') node.checked = false;
      else if (node.type === 'file') node.value = '';
      else if (node.tagName === 'SELECT') node.selectedIndex = 0;
      else if (node.tagName === 'INPUT' || node.tagName === 'TEXTAREA') node.value = '';
    });
    var confirmBox = root.querySelector('#sfh-review-confirmed');
    if (confirmBox) confirmBox.checked = false;
    var submitButton = root.querySelector('#sfh-submit-listing');
    if (submitButton) { submitButton.disabled = false; submitButton.textContent = 'Submit for Review'; }
    var reviewFeedback = root.querySelector('#sfh-review-feedback');
    if (reviewFeedback) { reviewFeedback.textContent = ''; reviewFeedback.classList.remove('is-error'); }
    var reviewSummary = root.querySelector('#sfh-review-summary');
    if (reviewSummary) reviewSummary.innerHTML = '';
    var title = root.querySelector('#sfh-wizard-heading');
    if (title) title.textContent = 'Tell guests about your place';
    var submitControl = root.querySelector('#sfh-submit-listing');
    if (submitControl) submitControl.textContent = 'Submit for Review';
    root.dataset.submittedListingId = '';
    root.dataset.hasResumableDraft = '0';
    populateDraft({});
    renderPhotoGrid();
    showWizardStep(1);
  }

  function openListingWizard() {
    if (!listingWizard) return;
    if (root.dataset.hasResumableDraft !== '1') resetListingWizard();
    listingWizard.hidden = false;
    listingWizard.scrollIntoView({ behavior: 'smooth', block: 'start' });
    hideNotice();
  }
  function closeListingWizard() {
    if (listingWizard) listingWizard.hidden = true;
  }
  if (createListing) createListing.addEventListener('click', openListingWizard);
  var closeWizard = root.querySelector('#sfh-wizard-close');
  if (closeWizard) closeWizard.addEventListener('click', closeListingWizard);

  function fieldValue(id) {
    var node = root.querySelector('#' + id);
    return node ? node.value.trim() : '';
  }

  function readBasicInformation() {
    return {
      title: fieldValue('sfh-listing-title'),
      property_type: fieldValue('sfh-property-type'),
      accommodation_type: fieldValue('sfh-accommodation-type'),
      short_description: fieldValue('sfh-listing-description'),
      maximum_guests: Number(fieldValue('sfh-max-guests')),
      bedrooms: Number(fieldValue('sfh-bedrooms')),
      beds: Number(fieldValue('sfh-beds')),
      bathrooms: Number(fieldValue('sfh-bathrooms'))
    };
  }

  function readPropertyDetails() {
    return {
      property_size_sqm: fieldValue('sfh-property-size') === '' ? null : Number(fieldValue('sfh-property-size')),
      living_rooms: fieldValue('sfh-living-rooms') === '' ? null : Number(fieldValue('sfh-living-rooms')),
      kitchens: fieldValue('sfh-kitchens') === '' ? null : Number(fieldValue('sfh-kitchens')),
      floor_number: fieldValue('sfh-floor-number') === '' ? null : Number(fieldValue('sfh-floor-number')),
      total_floors: fieldValue('sfh-total-floors') === '' ? null : Number(fieldValue('sfh-total-floors')),
      elevator_available: root.querySelector('#sfh-elevator-available').checked,
      private_entrance: root.querySelector('#sfh-private-entrance').checked
    };
  }

  function readLocation() {
    return {
      country: fieldValue('sfh-location-country'),
      city: fieldValue('sfh-location-city'),
      neighborhood: fieldValue('sfh-location-neighborhood'),
      street_address: fieldValue('sfh-location-address'),
      postal_code: fieldValue('sfh-location-postal'),
      nearby_landmark: fieldValue('sfh-location-landmark'),
      latitude: fieldValue('sfh-location-latitude') === '' ? null : Number(fieldValue('sfh-location-latitude')),
      longitude: fieldValue('sfh-location-longitude') === '' ? null : Number(fieldValue('sfh-location-longitude'))
    };
  }

  function validateLocation(data) {
    if (!data.country || !data.city || !data.neighborhood || !data.street_address) {
      return 'Complete the country, city, area and street address.';
    }
    if ((data.latitude === null) !== (data.longitude === null)) return 'Enter both map coordinates or leave both empty.';
    if (data.latitude !== null && (!Number.isFinite(data.latitude) || data.latitude < -90 || data.latitude > 90)) return 'Latitude must be between -90 and 90.';
    if (data.longitude !== null && (!Number.isFinite(data.longitude) || data.longitude < -180 || data.longitude > 180)) return 'Longitude must be between -180 and 180.';
    return '';
  }

  function validateBasicInformation(data) {
    if (!data.title || !data.property_type || !data.accommodation_type || !data.short_description) {
      return 'Complete the title, property type, accommodation type and short description.';
    }
    if (!Number.isInteger(data.maximum_guests) || data.maximum_guests < 1 ||
        !Number.isInteger(data.bedrooms) || data.bedrooms < 0 ||
        !Number.isInteger(data.beds) || data.beds < 1 ||
        !Number.isFinite(data.bathrooms) || data.bathrooms < 0.5) {
      return 'Enter valid guest, bedroom, bed and bathroom numbers.';
    }
    return '';
  }

  function validatePropertyDetails(data) {
    var values = [data.property_size_sqm, data.living_rooms, data.kitchens, data.floor_number, data.total_floors];
    if (data.property_size_sqm !== null && (!Number.isFinite(data.property_size_sqm) || data.property_size_sqm <= 0)) return 'Property size must be greater than zero.';
    if (data.living_rooms !== null && (!Number.isInteger(data.living_rooms) || data.living_rooms < 0)) return 'Enter a valid number of living rooms.';
    if (data.kitchens !== null && (!Number.isInteger(data.kitchens) || data.kitchens < 0)) return 'Enter a valid number of kitchens.';
    if (data.floor_number !== null && (!Number.isInteger(data.floor_number) || data.floor_number < 0)) return 'Enter a valid floor number.';
    if (data.total_floors !== null && (!Number.isInteger(data.total_floors) || data.total_floors < 1)) return 'Enter a valid total floor count.';
    if (data.floor_number !== null && data.total_floors !== null && data.floor_number > data.total_floors) return 'Floor number cannot exceed total floors.';
    return '';
  }

  function wizardFeedback(message, isError) {
    var node = root.querySelector('#sfh-wizard-feedback');
    if (!node) return;
    node.textContent = message;
    node.classList.toggle('is-error', !!isError);
    node.classList.toggle('is-success', !isError);
  }

  var wizardStep = 1;
  var draftData = {};

  var photoItems = [];
  var photoBusy = false;
  var MAX_PHOTOS = 30;
  var MAX_PHOTO_BYTES = 10 * 1024 * 1024;

  function photoFeedback(message, isError) {
    var node = root.querySelector('#sfh-photo-feedback');
    if (node) { node.textContent = message || ''; node.classList.toggle('is-error', !!isError); }
  }

  function renderPhotoGrid() {
    var grid = root.querySelector('#sfh-photo-grid');
    var count = root.querySelector('#sfh-photo-count');
    if (count) count.textContent = photoItems.length + ' / ' + MAX_PHOTOS + ' photos';
    if (!grid) return;
    grid.innerHTML = photoItems.map(function (item, index) {
      var url = item.url || '';
      return '<article class="sfh-photo-item" data-photo-index="' + index + '">' +
        (url ? '<img src="' + url + '" alt="Listing photo ' + (index + 1) + '">' : '<div class="sfh-photo-loading">Loading photo…</div>') +
        (index === 0 ? '<span class="sfh-photo-cover">Cover photo</span>' : '') +
        '<div class="sfh-photo-controls"><button type="button" data-photo-action="left" data-index="' + index + '"' + (index === 0 ? ' disabled' : '') + ' aria-label="Move photo left">←</button>' +
        '<button type="button" data-photo-action="right" data-index="' + index + '"' + (index === photoItems.length - 1 ? ' disabled' : '') + ' aria-label="Move photo right">→</button>' +
        '<button type="button" data-photo-action="remove" data-index="' + index + '" aria-label="Remove photo">×</button></div></article>';
    }).join('');
  }

  async function restorePhotoUrls() {
    var client = await loadClient();
    for (var i = 0; i < photoItems.length; i++) {
      if (!photoItems[i].url && photoItems[i].path) {
        var result = await client.storage.from('marketplace-listing-media').createSignedUrl(photoItems[i].path, 3600);
        if (!result.error && result.data) photoItems[i].url = result.data.signedUrl;
      }
    }
    renderPhotoGrid();
  }

  async function compressPhoto(file) {
    if (!file.type.match(/^image\/(jpeg|png|webp)$/)) throw new Error(file.name + ': unsupported image format.');
    if (file.size <= MAX_PHOTO_BYTES) return file;
    var image = await new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('Could not read ' + file.name)); };
      img.src = url;
    });
    var canvas = document.createElement('canvas');
    var scale = Math.min(1, 3000 / Math.max(image.naturalWidth, image.naturalHeight));
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    var ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    var quality = 0.88, blob = null;
    for (var attempt = 0; attempt < 8; attempt++) {
      blob = await new Promise(function (resolve) { canvas.toBlob(resolve, 'image/jpeg', quality); });
      if (blob && blob.size <= MAX_PHOTO_BYTES) break;
      quality -= 0.1;
    }
    if (!blob || blob.size > MAX_PHOTO_BYTES) throw new Error(file.name + ': could not compress below 10 MB.');
    return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg', lastModified: Date.now() });
  }

  async function addSelectedPhotos(files) {
    if (photoBusy || !files || !files.length) return;
    // Copy the FileList before the change handler clears the input value.
    files = Array.from(files);
    if (photoItems.length + files.length > MAX_PHOTOS) {
      photoFeedback('You can upload a maximum of 30 photos. Remove some photos or select fewer files.', true);
      return;
    }
    photoBusy = true;
    photoFeedback('Preparing and uploading photos…', false);
    try {
      var saved = await saveListingDraft();
      if (!saved) throw new Error('Save the listing details before uploading photos.');
      var client = await loadClient();
      for (var i = 0; i < files.length; i++) {
        var file = await compressPhoto(files[i]);
        var path = currentHostUserId + '/' + activeDraftId + '/' + Date.now() + '-' + Math.random().toString(36).slice(2) + '-' + file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        var upload = await client.storage.from('marketplace-listing-media').upload(path, file, { contentType: file.type, upsert: false });
        if (upload.error) throw upload.error;
        if (!upload.data || !upload.data.path) throw new Error('Storage did not confirm the uploaded file: ' + file.name);
        var signed = await client.storage.from('marketplace-listing-media').createSignedUrl(path, 3600);
        if (signed.error || !signed.data || !signed.data.signedUrl) {
          throw new Error('The photo was uploaded but could not be opened: ' + (signed.error && signed.error.message ? signed.error.message : file.name));
        }
        photoItems.push({ path: upload.data.path, name: file.name, size: file.size, url: signed.data.signedUrl });
        renderPhotoGrid();
      }
      var persisted = await saveListingDraft();
      if (!persisted) throw new Error('Photos uploaded, but draft metadata could not be saved. Please retry Save Draft.');
      photoFeedback('Photos uploaded and verified. The first photo is the cover image.', false);
    } catch (error) {
      console.error('Marketplace photo upload error:', error);
      photoFeedback(error.message || 'Photo upload failed.', true);
    } finally { photoBusy = false; }
  }

  root.addEventListener('click', async function (event) {
    var button = event.target.closest('[data-photo-action]');
    if (!button || photoBusy) return;
    var index = Number(button.getAttribute('data-index')), action = button.getAttribute('data-photo-action');
    if (!photoItems[index]) return;
    if (action === 'left' && index > 0) { var a = photoItems[index - 1]; photoItems[index - 1] = photoItems[index]; photoItems[index] = a; }
    else if (action === 'right' && index < photoItems.length - 1) { var b = photoItems[index + 1]; photoItems[index + 1] = photoItems[index]; photoItems[index] = b; }
    else if (action === 'remove') {
      photoBusy = true;
      try {
        var client = await loadClient();
        var removed = photoItems.splice(index, 1)[0];
        var result = await client.storage.from('marketplace-listing-media').remove([removed.path]);
        if (result.error) throw result.error;
      } catch (error) { photoFeedback(error.message || 'Could not remove photo.', true); }
      finally { photoBusy = false; }
    }
    renderPhotoGrid();
    var saved = await saveListingDraft();
    if (saved) photoFeedback('Photo order updated. The first photo is the cover image.', false);
  });

  function readAvailability() {
    var savedDates = (draftData.availability && Array.isArray(draftData.availability.blocked_dates)) ? draftData.availability.blocked_dates.slice() : [];
    return {
      minimum_nights: Number(fieldValue('sfh-minimum-nights')),
      maximum_nights: Number(fieldValue('sfh-maximum-nights')),
      advance_booking: fieldValue('sfh-advance-booking') || 'anytime',
      blocked_dates: savedDates
    };
  }

  function availabilityFeedback(message, isError) {
    var node = root.querySelector('#sfh-availability-feedback');
    if (node) { node.textContent = message || ''; node.classList.toggle('is-error', !!isError); }
  }

  function renderBlockedDates(dates) {
    var target = root.querySelector('#sfh-blocked-dates');
    if (!target) return;
    target.innerHTML = dates.length ? dates.map(function (date) {
      return '<li><span>' + escapeHtml(date) + '</span><button type="button" data-remove-blocked-date="' + escapeHtml(date) + '" aria-label="Remove unavailable date">Remove</button></li>';
    }).join('') : '<li class="sfh-no-blocked-dates">No unavailable dates added.</li>';
  }

  function showWizardStep(step) {
    wizardStep = step;
    root.querySelectorAll('[data-wizard-step-content]').forEach(function (section) {
      section.hidden = Number(section.getAttribute('data-wizard-step-content')) !== step;
    });
    root.querySelectorAll('.sfh-wizard-progress .sfh-wizard-step').forEach(function (item, index) {
      item.classList.toggle('is-current', index + 1 === step);
      item.classList.toggle('is-complete', index + 1 < step);
    });
    var count = root.querySelector('#sfh-wizard-current-step');
    if (count) count.textContent = 'Step ' + step + ' of 9';
    [['sfh-back-location',3],['sfh-save-location',3],['sfh-back-photos',4],['sfh-save-photos',4],['sfh-back-amenities',5],['sfh-save-amenities',5],['sfh-back-pricing',6],['sfh-save-pricing',6],['sfh-back-availability',7],['sfh-save-availability',7],['sfh-back-house-rules',8],['sfh-save-house-rules',8],['sfh-back-review',9],['sfh-submit-listing',9]].forEach(function (entry) { var node = root.querySelector('#' + entry[0]); if (node) node.hidden = step !== entry[1]; });
    var back = root.querySelector('#sfh-back-step'); if (back) back.hidden = step !== 2;
    var next = root.querySelector('#sfh-next-step'); if (next) next.hidden = step !== 1;
    var nextDetails = root.querySelector('#sfh-next-details'); if (nextDetails) nextDetails.hidden = step !== 2;
    wizardFeedback('', false);
  }

  function populateDraft(data) {
    data = data || {};
    var basic = data.basic_information || {};
    var details = data.property_details || {};
    var location = data.location || {};
    var values = {
      'sfh-listing-title': basic.title,
      'sfh-property-type': basic.property_type,
      'sfh-accommodation-type': basic.accommodation_type,
      'sfh-listing-description': basic.short_description,
      'sfh-max-guests': basic.maximum_guests,
      'sfh-bedrooms': basic.bedrooms,
      'sfh-beds': basic.beds,
      'sfh-bathrooms': basic.bathrooms,
      'sfh-property-size': details.property_size_sqm,
      'sfh-living-rooms': details.living_rooms,
      'sfh-kitchens': details.kitchens,
      'sfh-floor-number': details.floor_number,
      'sfh-total-floors': details.total_floors,
      'sfh-location-country': location.country,
      'sfh-location-city': location.city,
      'sfh-location-neighborhood': location.neighborhood,
      'sfh-location-address': location.street_address,
      'sfh-location-postal': location.postal_code,
      'sfh-location-landmark': location.nearby_landmark,
      'sfh-location-latitude': location.latitude,
      'sfh-location-longitude': location.longitude
    };
    Object.keys(values).forEach(function (id) {
      var node = root.querySelector('#' + id);
      if (node && values[id] !== undefined && values[id] !== null) node.value = values[id];
    });
    root.querySelector('#sfh-elevator-available').checked = !!details.elevator_available;
    root.querySelector('#sfh-private-entrance').checked = !!details.private_entrance;
    photoItems = (data.photos || []).map(function (item) { return Object.assign({}, item, { url: '', pending: false }); });
    var pricing = data.pricing || {};
    var availability = data.availability || {};
    var availabilityFields = { 'sfh-minimum-nights': availability.minimum_nights, 'sfh-maximum-nights': availability.maximum_nights, 'sfh-advance-booking': availability.advance_booking || 'anytime' };
    Object.keys(availabilityFields).forEach(function (id) { var node = root.querySelector('#' + id); if (node && availabilityFields[id] !== undefined && availabilityFields[id] !== null) node.value = availabilityFields[id]; });
    renderBlockedDates(Array.isArray(availability.blocked_dates) ? availability.blocked_dates : []);
    var houseRules = data.house_rules || {};
    var houseRuleValues = {
      'sfh-checkin-time': houseRules.checkin_time || '15:00',
      'sfh-checkout-time': houseRules.checkout_time || '11:00',
      'sfh-quiet-hours-start': houseRules.quiet_hours_start || '22:00',
      'sfh-quiet-hours-end': houseRules.quiet_hours_end || '08:00',
      'sfh-additional-house-rules': houseRules.additional_rules || ''
    };
    Object.keys(houseRuleValues).forEach(function (id) { var node = root.querySelector('#' + id); if (node) node.value = houseRuleValues[id]; });
    ['smoking_allowed','pets_allowed','parties_allowed','visitors_allowed','quiet_hours_enabled'].forEach(function (key) {
      var node = root.querySelector('#sfh-' + key.replace(/_/g, '-'));
      if (node) node.checked = !!houseRules[key];
    });
    var childrenAllowed = root.querySelector('#sfh-children-allowed');
    if (childrenAllowed) childrenAllowed.checked = houseRules.children_allowed !== false;
    var quietToggle = root.querySelector('#sfh-quiet-hours-enabled');
    var quietFields = root.querySelector('#sfh-quiet-hours-fields');
    if (quietFields) quietFields.hidden = !(quietToggle && quietToggle.checked);
    var pricingFields = {
      'sfh-price-currency': pricing.currency || 'EGP',
      'sfh-nightly-price': pricing.nightly_price,
      'sfh-weekend-price': pricing.weekend_price,
      'sfh-cleaning-fee': pricing.cleaning_fee,
      'sfh-extra-guest-fee': pricing.extra_guest_fee,
      'sfh-weekly-discount': pricing.weekly_discount_percent,
      'sfh-monthly-discount': pricing.monthly_discount_percent,
      'sfh-security-deposit': pricing.security_deposit
    };
    Object.keys(pricingFields).forEach(function (id) { var node = root.querySelector('#' + id); if (node && pricingFields[id] !== undefined && pricingFields[id] !== null) node.value = pricingFields[id]; });
    var savedAmenities = Array.isArray(data.amenities) ? data.amenities : [];
    root.querySelectorAll('[data-amenity]').forEach(function (node) { node.checked = savedAmenities.indexOf(node.getAttribute('data-amenity')) !== -1; });
    renderPhotoGrid();
    restorePhotoUrls();
  }

  async function saveListingDraft() {
    if (!currentHostUserId) {
      wizardFeedback('Your Host session is not ready. Please reload the page and try again.', true);
      return false;
    }
    var basic = readBasicInformation();
    var basicError = validateBasicInformation(basic);
    if (basicError) { wizardFeedback(basicError, true); showWizardStep(1); return false; }
    var merged = Object.assign({}, draftData, { basic_information: basic });
    if (wizardStep >= 2) {
      var details = readPropertyDetails();
      var detailsError = validatePropertyDetails(details);
      if (detailsError) { wizardFeedback(detailsError, true); return false; }
      merged.property_details = details;
    }
    if (wizardStep >= 3) {
      var location = readLocation();
      var locationError = validateLocation(location);
      if (locationError) { wizardFeedback(locationError, true); return false; }
      merged.location = location;
    }
    if (wizardStep >= 4) merged.photos = photoItems.map(function (item) { return { path: item.path, name: item.name, size: item.size }; });
    if (wizardStep >= 5) merged.amenities = Array.from(root.querySelectorAll('[data-amenity]:checked')).map(function (node) { return node.getAttribute('data-amenity'); });
    if (wizardStep >= 6) {
      var pricing = {
        currency: fieldValue('sfh-price-currency'),
        nightly_price: Number(fieldValue('sfh-nightly-price')),
        weekend_price: fieldValue('sfh-weekend-price') === '' ? null : Number(fieldValue('sfh-weekend-price')),
        cleaning_fee: Number(fieldValue('sfh-cleaning-fee') || 0),
        extra_guest_fee: Number(fieldValue('sfh-extra-guest-fee') || 0),
        weekly_discount_percent: Number(fieldValue('sfh-weekly-discount') || 0),
        monthly_discount_percent: Number(fieldValue('sfh-monthly-discount') || 0),
        security_deposit: Number(fieldValue('sfh-security-deposit') || 0)
      };
      if (!pricing.currency || !Number.isFinite(pricing.nightly_price) || pricing.nightly_price <= 0 ||
          (pricing.weekend_price !== null && (!Number.isFinite(pricing.weekend_price) || pricing.weekend_price <= 0)) ||
          ![pricing.cleaning_fee, pricing.extra_guest_fee, pricing.security_deposit].every(function (v) { return Number.isFinite(v) && v >= 0; }) ||
          ![pricing.weekly_discount_percent, pricing.monthly_discount_percent].every(function (v) { return Number.isFinite(v) && v >= 0 && v <= 80; })) {
        wizardFeedback('Enter a valid nightly price and check all optional fees and discounts.', true);
        return false;
      }
      merged.pricing = pricing;
    }
    if (wizardStep >= 7) {
      var availability = readAvailability();
      if (!Number.isInteger(availability.minimum_nights) || availability.minimum_nights < 1 ||
          !Number.isInteger(availability.maximum_nights) || availability.maximum_nights < availability.minimum_nights) {
        wizardFeedback('Minimum nights must be at least 1, and maximum nights must be equal to or greater than minimum nights.', true);
        return false;
      }
      merged.availability = availability;
    }
    if (wizardStep >= 8) {
      merged.house_rules = {
        checkin_time: fieldValue('sfh-checkin-time') || '15:00',
        checkout_time: fieldValue('sfh-checkout-time') || '11:00',
        smoking_allowed: !!root.querySelector('#sfh-smoking-allowed').checked,
        pets_allowed: !!root.querySelector('#sfh-pets-allowed').checked,
        parties_allowed: !!root.querySelector('#sfh-parties-allowed').checked,
        children_allowed: !!root.querySelector('#sfh-children-allowed').checked,
        visitors_allowed: !!root.querySelector('#sfh-visitors-allowed').checked,
        quiet_hours_enabled: !!root.querySelector('#sfh-quiet-hours-enabled').checked,
        quiet_hours_start: fieldValue('sfh-quiet-hours-start') || '22:00',
        quiet_hours_end: fieldValue('sfh-quiet-hours-end') || '08:00',
        additional_rules: fieldValue('sfh-additional-house-rules').trim()
      };
    }
    var saveButton = root.querySelector('#sfh-save-draft');
    if (saveButton) { saveButton.disabled = true; saveButton.textContent = 'Saving…'; }
    try {
      var authClient = await loadClient();
      var payload = {
        host_user_id: currentHostUserId,
        draft_data: merged,
        current_step: wizardStep,
        updated_at: new Date().toISOString()
      };
      var result = activeDraftId
        ? await authClient.from('marketplace_listing_drafts').update(payload).eq('id', activeDraftId).select('id').single()
        : await authClient.from('marketplace_listing_drafts').insert(payload).select('id').single();
      if (result.error) throw result.error;
      activeDraftId = result.data.id;
      draftData = merged;
      root.dataset.hasResumableDraft = '1';
      wizardFeedback('Draft saved. You can return later to continue.', false);
      return true;
    } catch (error) {
      console.error('Save listing draft error:', error);
      wizardFeedback(error.message || 'Could not save your draft. Please try again.', true);
      return false;
    } finally {
      if (saveButton) { saveButton.disabled = false; saveButton.textContent = 'Save Draft'; }
    }
  }

  async function loadLatestDraft(authClient) {
    var draftsResult = await authClient.from('marketplace_listing_drafts')
      .select('id, draft_data, current_step, updated_at')
      .eq('host_user_id', currentHostUserId)
      .order('updated_at', { ascending: false })
      .limit(50);
    if (draftsResult.error) throw draftsResult.error;
    var drafts = draftsResult.data || [];
    if (!drafts.length) return false;

    var draftIds = drafts.map(function (draft) { return draft.id; });
    var submittedResult = await authClient.from('marketplace_listings')
      .select('source_draft_id')
      .eq('host_user_id', currentHostUserId)
      .in('source_draft_id', draftIds);
    if (submittedResult.error) throw submittedResult.error;
    var submittedIds = new Set((submittedResult.data || []).map(function (listing) { return listing.source_draft_id; }));
    var resumable = drafts.find(function (draft) { return !submittedIds.has(draft.id); });
    if (!resumable) return false;

    activeDraftId = resumable.id;
    draftData = resumable.draft_data || {};
    root.dataset.hasResumableDraft = '1';
    populateDraft(draftData);
    if (Number(resumable.current_step) === 9) renderReviewSummary();
    showWizardStep(Math.min(9, Math.max(1, Number(resumable.current_step) || 1)));
    var title = root.querySelector('#sfh-wizard-heading');
    if (title) title.textContent = 'Continue your listing';
    wizardFeedback('Your latest saved draft has been restored.', false);
    return true;
  }

  var saveDraftButton = root.querySelector('#sfh-save-draft');
  if (saveDraftButton) saveDraftButton.addEventListener('click', saveListingDraft);
  var nextStepButton = root.querySelector('#sfh-next-step');
  if (nextStepButton) nextStepButton.addEventListener('click', async function () {
    var saved = await saveListingDraft();
    if (saved) showWizardStep(2);
  });
  var backStepButton = root.querySelector('#sfh-back-step');
  if (backStepButton) backStepButton.addEventListener('click', function () { showWizardStep(1); });
  var backLocationButton = root.querySelector('#sfh-back-location');
  if (backLocationButton) backLocationButton.addEventListener('click', function () { showWizardStep(2); });
  var nextDetailsButton = root.querySelector('#sfh-next-details');
  if (nextDetailsButton) nextDetailsButton.addEventListener('click', async function () {
    var saved = await saveListingDraft();
    if (saved) showWizardStep(3);
  });
  var saveLocationButton = root.querySelector('#sfh-save-location');
  if (saveLocationButton) saveLocationButton.addEventListener('click', async function () {
    var saved = await saveListingDraft();
    if (saved) showWizardStep(4);
  });
  var backPhotosButton = root.querySelector('#sfh-back-photos');
  if (backPhotosButton) backPhotosButton.addEventListener('click', function () { showWizardStep(3); });
  var savePhotosButton = root.querySelector('#sfh-save-photos');
  if (savePhotosButton) savePhotosButton.addEventListener('click', async function () {
    if (photoBusy) { photoFeedback('Please wait for photo uploads to finish.', true); return; }
    var saved = await saveListingDraft();
    if (saved) showWizardStep(5);
  });
  var backAmenitiesButton = root.querySelector('#sfh-back-amenities');
  if (backAmenitiesButton) backAmenitiesButton.addEventListener('click', function () { showWizardStep(4); });
  var saveAmenitiesButton = root.querySelector('#sfh-save-amenities');
  if (saveAmenitiesButton) saveAmenitiesButton.addEventListener('click', async function () {
    var saved = await saveListingDraft();
    if (saved) showWizardStep(6);
  });
  var backPricingButton = root.querySelector('#sfh-back-pricing');
  if (backPricingButton) backPricingButton.addEventListener('click', function () { showWizardStep(5); });
  var savePricingButton = root.querySelector('#sfh-save-pricing');
  if (savePricingButton) savePricingButton.addEventListener('click', async function () {
    var saved = await saveListingDraft();
    if (saved) showWizardStep(7);
  });
  var backAvailabilityButton = root.querySelector('#sfh-back-availability');
  if (backAvailabilityButton) backAvailabilityButton.addEventListener('click', function () { showWizardStep(6); });
  var saveAvailabilityButton = root.querySelector('#sfh-save-availability');
  if (saveAvailabilityButton) saveAvailabilityButton.addEventListener('click', async function () {
    var saved = await saveListingDraft();
    if (saved) showWizardStep(8);
  });
  var backHouseRulesButton = root.querySelector('#sfh-back-house-rules');
  if (backHouseRulesButton) backHouseRulesButton.addEventListener('click', function () { showWizardStep(7); });
  var saveHouseRulesButton = root.querySelector('#sfh-save-house-rules');
  if (saveHouseRulesButton) saveHouseRulesButton.addEventListener('click', async function () {
    var previousStep = wizardStep;
    wizardStep = 9;
    var saved = await saveListingDraft();
    if (saved) { renderReviewSummary(); showWizardStep(9); }
    else wizardStep = previousStep;
  });
  var backReviewButton = root.querySelector('#sfh-back-review');
  if (backReviewButton) backReviewButton.addEventListener('click', function () { showWizardStep(8); });
  var submitListingButton = root.querySelector('#sfh-submit-listing');
  if (submitListingButton) submitListingButton.addEventListener('click', submitListingForReview);
  var quietHoursToggle = root.querySelector('#sfh-quiet-hours-enabled');
  if (quietHoursToggle) quietHoursToggle.addEventListener('change', function () {
    var fields = root.querySelector('#sfh-quiet-hours-fields');
    if (fields) fields.hidden = !quietHoursToggle.checked;
  });
  var addBlockedDateButton = root.querySelector('#sfh-add-blocked-date');
  if (addBlockedDateButton) addBlockedDateButton.addEventListener('click', async function () {
    var date = fieldValue('sfh-blocked-date');
    if (!date) { availabilityFeedback('Choose a date first.', true); return; }
    var dates = readAvailability().blocked_dates;
    if (dates.indexOf(date) !== -1) { availabilityFeedback('That date is already unavailable.', true); return; }
    dates.push(date);
    dates.sort();
    draftData.availability = Object.assign({}, draftData.availability || {}, { blocked_dates: dates });
    renderBlockedDates(dates);
    var saved = await saveListingDraft();
    availabilityFeedback(saved ? 'Unavailable date added.' : 'Could not save this date. Please retry.', !saved);
  });
  root.addEventListener('click', async function (event) {
    var remove = event.target.closest('[data-remove-blocked-date]');
    if (!remove) return;
    var date = remove.getAttribute('data-remove-blocked-date');
    var dates = readAvailability().blocked_dates.filter(function (item) { return item !== date; });
    draftData.availability = Object.assign({}, draftData.availability || {}, { blocked_dates: dates });
    renderBlockedDates(dates);
    var saved = await saveListingDraft();
    availabilityFeedback(saved ? 'Unavailable date removed.' : 'Could not save the change. Please retry.', !saved);
  });
  var photoInput = root.querySelector('#sfh-photo-input');
  if (photoInput) photoInput.addEventListener('change', function () { addSelectedPhotos(photoInput.files); photoInput.value = ''; });

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (char) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char];
    });
  }

  function statusLabel(status) {
    var labels = { draft: 'Draft', pending_review: 'Pending Review', published: 'Published', rejected: 'Rejected', suspended: 'Suspended', archived: 'Archived' };
    return labels[status] || String(status || 'Unknown').replace(/_/g, ' ');
  }

  function renderListings(rows) {
    var target = root.querySelector('#sfh-listings-content');
    if (!target) return;
    if (!rows || !rows.length) {
      target.innerHTML = '<div class="sfh-empty-state sfh-listings-empty"><span class="sfh-empty-icon">⌂</span><strong>You have no listings yet</strong><p>Your Marketplace listings will appear here once you create your first listing.</p></div>';
      return;
    }

    target.innerHTML = '<div class="sfh-listings-grid">' + rows.map(function (listing) {
      var data = listing.listing_data || {};
      var basic = data.basic_information || {};
      var location = data.location || {};
      var pricing = data.pricing || {};
      var details = data.property_details || {};
      var photos = Array.isArray(data.photos) ? data.photos : [];
      var cover = listing._cover_photo_url || '';
      var status = String(listing.publication_status || '').toLowerCase();
      var statusClass = status.replace(/[^a-z_]/g, '');
      var type = basic.property_type || basic.accommodation_type || 'Property';
      var place = [location.neighborhood, location.city, location.country].filter(Boolean).join(', ');
      var nightlyPrice = pricing.nightly_price;
      var currency = pricing.currency || listing.listing_currency || '';
      var priceText = nightlyPrice !== undefined && nightlyPrice !== null && nightlyPrice !== ''
        ? Number(nightlyPrice).toLocaleString() + ' ' + currency
        : 'Price not set';
      var photoMarkup = cover
        ? '<img src="' + escapeHtml(cover) + '" alt="' + escapeHtml(listing.title || 'Listing photo') + '" loading="lazy">'
        : '<div class="sfh-listing-cover-placeholder"><span>⌂</span><small>No cover photo</small></div>';
      return '<article class="sfh-listing-card" data-listing-id="' + escapeHtml(listing.id) + '">' +
        '<div class="sfh-listing-card-cover">' + photoMarkup +
          '<span class="sfh-listing-status sfh-status-' + escapeHtml(statusClass) + '">' + escapeHtml(statusLabel(status)) + '</span>' +
          (photos.length > 1 ? '<span class="sfh-listing-photo-count">▧ ' + photos.length + ' photos</span>' : '') +
        '</div>' +
        '<div class="sfh-listing-card-body">' +
          '<div class="sfh-listing-card-heading"><div><span class="sfh-listing-type">' + escapeHtml(type) + '</span><h3>' + escapeHtml(listing.title || basic.title || 'Untitled listing') + '</h3></div></div>' +
          '<div class="sfh-listing-location">' + escapeHtml(place || 'Location not provided') + '</div>' +
          '<div class="sfh-listing-card-details">' +
            '<div><small>Guests</small><strong>' + escapeHtml(basic.maximum_guests == null ? '—' : basic.maximum_guests) + '</strong></div>' +
            '<div><small>Bedrooms</small><strong>' + escapeHtml(basic.bedrooms == null ? '—' : basic.bedrooms) + '</strong></div>' +
            '<div><small>Beds</small><strong>' + escapeHtml(basic.beds == null ? '—' : basic.beds) + '</strong></div>' +
            '<div><small>Bathrooms</small><strong>' + escapeHtml(basic.bathrooms == null ? '—' : basic.bathrooms) + '</strong></div>' +
          '</div>' +
          '<div class="sfh-listing-card-footer"><div class="sfh-listing-nightly"><small>Nightly price</small><strong>' + escapeHtml(priceText) + '</strong></div>' +
            '<span class="sfh-listing-booking-mode">' + escapeHtml(listing.booking_mode === 'instant' ? 'Instant booking' : 'Request to book') + '</span></div>' +
          '<div class="sfh-listing-created">Created ' + escapeHtml(listing.created_at ? new Date(listing.created_at).toLocaleDateString() : '—') + '</div>' +
          '<div class="sfh-listing-actions"><button type="button" class="sfh-btn sfh-btn-secondary" data-listing-action="edit" data-listing-id="' + escapeHtml(listing.id) + '">Edit</button><button type="button" class="sfh-btn sfh-btn-danger" data-listing-action="delete" data-listing-id="' + escapeHtml(listing.id) + '">Delete</button></div>' +
        '</div></article>';
    }).join('') + '</div>';
  }

  async function editMarketplaceListing(listingId) {
    var client = await loadClient();
    var button = root.querySelector('[data-listing-action="edit"][data-listing-id="' + listingId + '"]');
    if (button) { button.disabled = true; button.textContent = 'Loading…'; }
    try {
      var result = await client.from('marketplace_listings')
        .select('id, title, listing_currency, listing_data, host_user_id')
        .eq('id', listingId).eq('host_user_id', currentHostUserId).single();
      if (result.error) throw result.error;
      var insert = await client.from('marketplace_listing_drafts').insert({
        host_user_id: currentHostUserId,
        draft_data: result.data.listing_data || {},
        current_step: 1,
        updated_at: new Date().toISOString()
      }).select('id').single();
      if (insert.error) throw insert.error;
      activeDraftId = insert.data.id;
      editingListingId = result.data.id;
      draftData = result.data.listing_data || {};
      root.dataset.hasResumableDraft = '1';
      populateDraft(draftData);
      showWizardStep(1);
      var heading = root.querySelector('#sfh-wizard-heading');
      if (heading) heading.textContent = 'Edit your listing';
      var submit = root.querySelector('#sfh-submit-listing');
      if (submit) { submit.textContent = 'Save Changes'; submit.disabled = false; }
      var reviewText = root.querySelector('#sfh-review-feedback');
      if (reviewText) { reviewText.textContent = 'Your changes will be sent for review before they appear publicly.'; reviewText.classList.remove('is-error'); }
      listingWizard.hidden = false;
      listingWizard.scrollIntoView({ behavior: 'smooth', block: 'start' });
      showNotice('Editing listing. Complete the steps and save your changes for review.');
    } catch (error) {
      console.error('Load listing for edit error:', error);
      showNotice(error.message || 'Could not open this listing for editing.');
    } finally {
      if (button) { button.disabled = false; button.textContent = 'Edit'; }
    }
  }

  async function archiveMarketplaceListing(listingId) {
    var client = await loadClient();
    var button = root.querySelector('[data-listing-action="delete"][data-listing-id="' + listingId + '"]');
    if (button) { button.disabled = true; button.textContent = 'Removing…'; }
    try {
      var result = await client.from('marketplace_listings').update({ publication_status: 'archived', updated_at: new Date().toISOString() })
        .eq('id', listingId).eq('host_user_id', currentHostUserId).select('id').single();
      if (result.error) throw result.error;
      await loadListings(client);
      showNotice('Listing removed from your active Marketplace listings. It is retained as Archived in the system.');
    } catch (error) {
      console.error('Archive listing error:', error);
      showNotice(error.message || 'Could not remove this listing.');
      if (button) { button.disabled = false; button.textContent = 'Delete'; }
    }
  }

  root.addEventListener('click', function (event) {
    var actionButton = event.target.closest('[data-listing-action]');
    if (!actionButton) return;
    var listingId = actionButton.getAttribute('data-listing-id');
    if (!listingId) return;
    if (actionButton.getAttribute('data-listing-action') === 'edit') {
      editMarketplaceListing(listingId);
    } else if (actionButton.getAttribute('data-listing-action') === 'delete') {
      if (window.confirm('Remove this listing from your active Marketplace listings? It will be moved to Archived and will not be permanently erased.')) archiveMarketplaceListing(listingId);
    }
  });

  async function loadListings(authClient) {
    var target = root.querySelector('#sfh-listings-content');
    if (target) target.innerHTML = '<div class="sfh-listings-loading">Loading your listings…</div>';
    var result = await authClient.from('marketplace_listings')
      .select('id, title, publication_status, booking_mode, listing_currency, created_at, listing_data')
      .eq('host_user_id', currentHostUserId)
      .order('created_at', { ascending: false });
    if (result.error) {
      console.error('Host listings load error:', result.error);
      if (target) target.innerHTML = '<div class="sfh-listings-error">Unable to load listings. Please refresh and try again.</div>';
      return;
    }

    var listings = result.data || [];
    hostListings = listings;
    var photoPaths = [];
    listings.forEach(function (listing) {
      var photos = listing.listing_data && Array.isArray(listing.listing_data.photos) ? listing.listing_data.photos : [];
      if (photos[0] && photos[0].path) photoPaths.push(photos[0].path);
    });

    if (photoPaths.length) {
      try {
        var signed = await authClient.storage.from('marketplace-listing-media').createSignedUrls(photoPaths, 3600);
        if (signed.error) throw signed.error;
        var signedByPath = new Map((signed.data || []).map(function (item) { return [item.path, item.signedUrl]; }));
        listings.forEach(function (listing) {
          var photos = listing.listing_data && Array.isArray(listing.listing_data.photos) ? listing.listing_data.photos : [];
          if (photos[0] && photos[0].path) listing._cover_photo_url = signedByPath.get(photos[0].path) || '';
        });
      } catch (photoError) {
        console.warn('Host listing cover photos could not be signed:', photoError);
      }
    }
    renderListings(listings);
  }

  function renderReviewSummary() {
    var target = root.querySelector('#sfh-review-summary');
    if (!target) return;
    var data = draftData || {};
    var basic = data.basic_information || {};
    var location = data.location || {};
    var pricing = data.pricing || {};
    var availability = data.availability || {};
    var rules = data.house_rules || {};
    var photos = Array.isArray(data.photos) ? data.photos.length : 0;
    var amenities = Array.isArray(data.amenities) ? data.amenities.length : 0;
    var rows = [
      ['Property', basic.title || 'Not provided'],
      ['Type', [basic.property_type, basic.accommodation_type].filter(Boolean).join(' · ') || 'Not provided'],
      ['Guests / Bedrooms / Beds / Bathrooms', [basic.maximum_guests, basic.bedrooms, basic.beds, basic.bathrooms].map(function(v){return v == null ? '—' : v;}).join(' / ')],
      ['Location', [location.neighborhood, location.city, location.country].filter(Boolean).join(', ') || 'Not provided'],
      ['Photos', photos + ' uploaded'],
      ['Amenities', amenities + ' selected'],
      ['Nightly price', pricing.currency && pricing.nightly_price ? pricing.currency + ' ' + pricing.nightly_price : 'Not provided'],
      ['Availability', (availability.minimum_nights || '—') + ' to ' + (availability.maximum_nights || '—') + ' nights'],
      ['Check-in / Check-out', (rules.checkin_time || '15:00') + ' / ' + (rules.checkout_time || '11:00')],
      ['House rules', [
        rules.smoking_allowed ? 'Smoking allowed' : 'No smoking',
        rules.pets_allowed ? 'Pets allowed' : 'No pets',
        rules.parties_allowed ? 'Parties allowed' : 'No parties',
        rules.children_allowed === false ? 'Children not allowed' : 'Children allowed',
        rules.visitors_allowed ? 'Visitors allowed' : 'No visitors',
        rules.quiet_hours_enabled ? 'Quiet hours ' + (rules.quiet_hours_start || '22:00') + '–' + (rules.quiet_hours_end || '08:00') : ''
      ].filter(Boolean).join(' · ')]
    ];
    target.innerHTML = '<dl>' + rows.map(function(row){return '<div><dt>' + escapeHtml(row[0]) + '</dt><dd>' + escapeHtml(row[1]) + '</dd></div>';}).join('') + '</dl>';
  }

  async function submitListingForReview() {
    var confirmBox = root.querySelector('#sfh-review-confirmed');
    var feedback = root.querySelector('#sfh-review-feedback');
    var button = root.querySelector('#sfh-submit-listing');
    if (!confirmBox || !confirmBox.checked) {
      if (feedback) { feedback.textContent = 'Please confirm the listing information before submitting.'; feedback.classList.add('is-error'); }
      return;
    }
    if (!activeDraftId) {
      if (feedback) { feedback.textContent = 'Save your listing draft before submitting.'; feedback.classList.add('is-error'); }
      return;
    }
    if (button) { button.disabled = true; button.textContent = 'Submitting…'; }
    if (feedback) { feedback.textContent = ''; feedback.classList.remove('is-error'); }
    try {
      var authClient = await loadClient();
      var listingId;
      if (editingListingId) {
        var editData = draftData || {};
        var editTitle = (editData.basic_information || {}).title;
        var editCurrency = (editData.pricing || {}).currency;
        var updateResult = await authClient.from('marketplace_listings').update({
          title: editTitle,
          listing_currency: editCurrency,
          listing_data: editData,
          publication_status: 'pending_review',
          updated_at: new Date().toISOString()
        }).eq('id', editingListingId).eq('host_user_id', currentHostUserId).select('id').single();
        if (updateResult.error) throw updateResult.error;
        listingId = updateResult.data.id;
        await authClient.from('marketplace_listing_drafts').delete().eq('id', activeDraftId).eq('host_user_id', currentHostUserId);
      } else {
        var result = await authClient.rpc('hv_submit_listing_draft', { p_draft_id: activeDraftId });
        if (result.error) throw result.error;
        listingId = result.data;
      }
      if (feedback) feedback.textContent = editingListingId ? 'Your changes have been saved and sent for Hostavation review.' : 'Your listing has been submitted and is now pending Hostavation review.';
      if (button) { button.textContent = 'Submitted for Review'; button.disabled = true; }
      var title = root.querySelector('#sfh-wizard-heading');
      if (title) title.textContent = 'Listing submitted';
      var submitControl = root.querySelector('#sfh-submit-listing');
      if (submitControl) submitControl.textContent = 'Submitted for Review';
      root.dataset.submittedListingId = listingId || '';
      root.dataset.hasResumableDraft = '0';
      activeDraftId = null;
      editingListingId = null;
      root.querySelectorAll('#sfh-listing-wizard input, #sfh-listing-wizard select, #sfh-listing-wizard textarea, #sfh-listing-wizard button').forEach(function (node) {
        if (node.id !== 'sfh-wizard-close') node.disabled = true;
      });
      await loadListings(await loadClient());
    } catch (error) {
      console.error('Submit listing for review error:', error);
      if (feedback) { feedback.textContent = error.message || 'Could not submit your listing. Please try again.'; feedback.classList.add('is-error'); }
      if (button) { button.disabled = false; button.textContent = 'Submit for Review'; }
    }
  }


  var hostBookings = [];
  var hostListings = [];
  var activeBookingFilter = 'all';
  var bookingSearchTerm = '';
  var bookingListingFilter = '';
  var bookingPage = 1;
  var bookingPageSize = 10;
  var bookingSummaryData = {};
  var bookingTotalCount = 0;
  var bookingTruncated = false;

  function bookingDate(value) {
    if (!value) return '—';
    var date = new Date(value + (String(value).length === 10 ? 'T00:00:00' : ''));
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString(undefined, { year:'numeric', month:'short', day:'numeric' });
  }

  function bookingStatusClass(status) {
    status = String(status || '').toLowerCase();
    if (status.indexOf('cancel') !== -1 || status === 'rejected') return 'is-cancelled';
    if (status === 'confirmed' || status === 'checked_in' || status === 'completed' || status === 'accepted') return 'is-confirmed';
    if (status === 'pending') return 'is-pending';
    return '';
  }

  function classifyBooking(booking) {
    var status = String(booking.booking_status || '').toLowerCase();
    if (status.indexOf('cancel') !== -1 || status === 'rejected') return 'cancelled';
    if (status === 'completed') return 'completed';
    if (status === 'pending') return booking.listing_booking_mode === 'request_to_book' ? 'pending' : 'awaiting_payment';
    if (status === 'accepted') return 'awaiting_payment';
    var today = new Date(); today.setHours(0,0,0,0);
    var checkIn = new Date(booking.check_in + 'T00:00:00');
    var checkOut = new Date(booking.check_out + 'T00:00:00');
    if (status === 'confirmed' || status === 'checked_in') {
      if (!Number.isNaN(checkOut.getTime()) && checkOut <= today) return 'completed';
      if (!Number.isNaN(checkIn.getTime()) && !Number.isNaN(checkOut.getTime()) && checkIn <= today && checkOut > today) return 'current';
      if (!Number.isNaN(checkIn.getTime()) && checkIn > today) return 'upcoming';
    }
    return 'other';
  }

  function renderBookingSummary() {
    var target = root.querySelector('#sfh-booking-summary');
    if (!target) return;
    var counts = bookingSummaryData || {};
    target.innerHTML = [
      ['Total bookings',counts.total == null ? bookingTotalCount : counts.total],
      ['Pending requests',counts.pending || 0],
      ['Awaiting payment',counts.awaiting_payment || 0],
      ['Upcoming stays',counts.upcoming || 0],
      ['Current stays',counts.current || 0]
    ].map(function(item){return '<article><small>'+escapeHtml(item[0])+'</small><strong>'+Number(item[1]||0).toLocaleString()+'</strong></article>';}).join('');
  }

  function bookingMatchesSearch(item) {
    if (!bookingSearchTerm) return true;
    var haystack = [item.id,item.external_booking_id,item._listing_title,item.guest_name,item.source,item.booking_status,item.payment_status]
      .join(' ').toLowerCase();
    return haystack.indexOf(bookingSearchTerm) !== -1;
  }

  function renderBookings() {
    var target = root.querySelector('#sfh-bookings-content');
    if (!target) return;
    var filtered = hostBookings.filter(function(item) {
      var category = classifyBooking(item);
      if (activeBookingFilter !== 'all' && activeBookingFilter !== 'modifications' && category !== activeBookingFilter) return false;
      if (bookingListingFilter && item.listing_id !== bookingListingFilter) return false;
      return bookingMatchesSearch(item);
    });
    root.querySelectorAll('[data-booking-filter]').forEach(function(button) {
      var active = button.getAttribute('data-booking-filter') === activeBookingFilter;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    if (activeBookingFilter === 'modifications') {
      target.innerHTML = '<div class="sfh-empty-state sfh-bookings-empty"><span class="sfh-empty-icon">↔</span><strong>Modification requests are not connected yet</strong><p>Guest modification requests are not stored as a separate workflow in the current Marketplace booking schema. This tab will be enabled when that workflow is introduced.</p></div>';
      updateBookingCount(0,0);
      return;
    }
    if (!filtered.length) {
      var hasFilters = !!(bookingSearchTerm || bookingListingFilter || activeBookingFilter !== 'all');
      target.innerHTML = '<div class="sfh-empty-state sfh-bookings-empty"><span class="sfh-empty-icon">▣</span><strong>' + (hasFilters ? 'No matching bookings' : 'No bookings yet') + '</strong><p>' + (hasFilters ? 'Try changing the search text or filters.' : 'Reservations for your Marketplace listings will appear here when guests book.') + '</p></div>';
      updateBookingCount(0,0);
      return;
    }
    var pageCount = Math.max(1,Math.ceil(filtered.length/bookingPageSize));
    bookingPage = Math.min(Math.max(1,bookingPage),pageCount);
    var firstIndex = (bookingPage-1)*bookingPageSize;
    var pageRows = filtered.slice(firstIndex,firstIndex+bookingPageSize);
    target.innerHTML = '<div class="sfh-bookings-list">' + pageRows.map(function(item) {
      var category = classifyBooking(item);
      var status = String(item.booking_status || 'unknown').replace(/_/g,' ');
      if (category === 'pending' && item.pending_expires_at && new Date(item.pending_expires_at).getTime() <= Date.now()) status += ' · expired';
      var payment = String(item.payment_status || 'unknown').replace(/_/g,' ');
      var title = item._listing_title || 'Marketplace listing';
      var currency = item.booking_currency || item.listing_currency || '';
      var amount = Number(item.total_amount || 0).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2}) + ' ' + currency;
      var ref = String(item.id || '').slice(0,8).toUpperCase();
      var guest = item.guest_name || (item.guest_user_id ? 'Registered guest' : 'Guest name not provided');
      var detailId = 'sfh-booking-detail-' + String(item.id).replace(/[^a-zA-Z0-9_-]/g,'');
      var canReview = item.listing_booking_mode === 'request_to_book' && item.source === 'homes' && item.booking_status === 'pending' && item.payment_status === 'unpaid' && item.pending_expires_at && new Date(item.pending_expires_at).getTime() > Date.now();
      var reviewActions = canReview
        ? '<div class="sfh-booking-review-actions"><span>Host decision required</span><div><button type="button" class="sfh-review-accept" data-host-booking-decision="accept" data-booking-id="' + escapeHtml(item.id) + '">Accept request</button><button type="button" class="sfh-review-reject" data-host-booking-decision="reject" data-booking-id="' + escapeHtml(item.id) + '">Decline</button></div></div>'
        : (item.booking_status === 'accepted' && item.payment_status === 'unpaid' ? '<div class="sfh-booking-review-note">Request accepted · Waiting for guest payment until ' + escapeHtml(item.pending_expires_at ? new Date(item.pending_expires_at).toLocaleString() : '—') + '</div>' : '');
      return '<article class="sfh-booking-item" data-booking-card="' + escapeHtml(item.id) + '">' +
        '<div class="sfh-booking-item-top"><div><span class="sfh-booking-ref">BOOKING #' + escapeHtml(ref) + ' · ' + escapeHtml(String(item.source || 'direct').toUpperCase()) + '</span><h3>' + escapeHtml(title) + '</h3><div class="sfh-booking-guest">' + escapeHtml(guest) + (item.guest_count ? ' · '+Number(item.guest_count)+' guest'+(Number(item.guest_count)===1?'':'s') : '') + '</div></div>' +
        '<span class="sfh-booking-pill ' + bookingStatusClass(item.booking_status) + '">' + escapeHtml(status) + '</span></div>' +
        '<div class="sfh-booking-dates"><div><small>CHECK-IN</small><strong>' + escapeHtml(bookingDate(item.check_in)) + '</strong></div><div><small>CHECK-OUT</small><strong>' + escapeHtml(bookingDate(item.check_out)) + '</strong></div></div>' +
        '<div class="sfh-booking-bottom"><div class="sfh-booking-money"><small>Booking total</small><strong>' + escapeHtml(amount) + '</strong></div><div class="sfh-booking-tags"><span class="sfh-booking-pill">' + escapeHtml(payment) + '</span><button type="button" class="sfh-booking-detail-toggle" data-booking-detail="' + escapeHtml(item.id) + '">Booking details</button></div></div>' +
        reviewActions + '<div class="sfh-booking-detail" id="' + escapeHtml(detailId) + '"><dl>' +
          '<div><dt>Booking reference</dt><dd>' + escapeHtml(item.id) + '</dd></div>' +
          '<div><dt>Guest</dt><dd>' + escapeHtml(guest) + '</dd></div>' +
          '<div><dt>Guest account</dt><dd>' + escapeHtml(item.guest_user_id || 'Not linked') + '</dd></div>' +
          '<div><dt>Guest count</dt><dd>' + escapeHtml(item.guest_count == null ? '—' : item.guest_count) + '</dd></div>' +
          '<div><dt>Booking source</dt><dd>' + escapeHtml(item.source || '—') + '</dd></div>' +
          '<div><dt>External reference</dt><dd>' + escapeHtml(item.external_booking_id || '—') + '</dd></div>' +
          '<div><dt>Payment status</dt><dd>' + escapeHtml(payment) + '</dd></div>' +
          '<div><dt>Accommodation</dt><dd>' + escapeHtml(Number(item.accommodation_net == null ? item.accommodation_gross : item.accommodation_net).toLocaleString() + ' ' + currency) + '</dd></div>' +
          '<div><dt>Cleaning / extras / taxes / fees</dt><dd>' + escapeHtml([item.cleaning_amount,item.addons_amount,item.taxes_amount,item.fees_amount].map(function(v){return Number(v||0).toLocaleString();}).join(' / ')) + ' ' + escapeHtml(currency) + '</dd></div>' +
          '<div><dt>Pending expiry</dt><dd>' + escapeHtml(item.pending_expires_at ? new Date(item.pending_expires_at).toLocaleString() : '—') + '</dd></div>' +
          '<div><dt>Created</dt><dd>' + escapeHtml(bookingDate(item.created_at)) + '</dd></div>' +
          '<div><dt>Last updated</dt><dd>' + escapeHtml(bookingDate(item.updated_at)) + '</dd></div>' +
        '</dl></div></article>';
    }).join('') + '</div>' +
    '<div class="sfh-booking-pagination"><span>' + (firstIndex+1) + '–' + Math.min(firstIndex+bookingPageSize,filtered.length) + ' of ' + filtered.length + '</span><div class="sfh-booking-page-actions">' +
      '<button type="button" data-booking-page="prev" ' + (bookingPage===1?'disabled':'') + '>← Previous</button><span>Page '+bookingPage+' of '+pageCount+'</span><button type="button" data-booking-page="next" ' + (bookingPage===pageCount?'disabled':'') + '>Next →</button></div></div>' +
    (bookingTruncated ? '<div class="sfh-bookings-note">Showing the latest 1,000 bookings. Refine the filters or contact support if you need older records.</div>' : '') +
    '<div class="sfh-bookings-note">Payment information is read-only. Confirmed payment transactions remain the source of truth; collection and payment status cannot be edited here.</div>';
    updateBookingCount(filtered.length,bookingTotalCount);
  }

  function updateBookingCount(filteredCount,totalCount) {
    var node=root.querySelector('#sfh-booking-result-count');
    if(node) node.textContent=filteredCount===totalCount?'Showing '+Number(totalCount||0).toLocaleString()+' bookings':'Showing '+Number(filteredCount||0).toLocaleString()+' of '+Number(totalCount||0).toLocaleString()+' bookings';
  }

  function renderBookingListingFilter() {
    var select=root.querySelector('#sfh-booking-listing-filter');
    if(!select)return;
    var previous=bookingListingFilter;
    var options=new Map();
    hostBookings.forEach(function(item){if(item.listing_id)options.set(item.listing_id,item._listing_title||'Marketplace listing');});
    select.innerHTML='<option value="">All listings</option>'+Array.from(options.entries()).map(function(pair){return '<option value="'+escapeHtml(pair[0])+'">'+escapeHtml(pair[1])+'</option>';}).join('');
    if(options.has(previous))select.value=previous;else{bookingListingFilter='';select.value='';}
  }

  async function loadBookings(authClient) {
    var target = root.querySelector('#sfh-bookings-content');
    if (target) target.innerHTML = '<div class="sfh-listings-loading">Loading bookings…</div>';
    try {
      var result = await authClient.rpc('hv_host_dashboard_bookings', { p_limit:1000, p_offset:0 });
      if (result.error) throw result.error;
      var payload=result.data||{};
      hostBookings=Array.isArray(payload.bookings)?payload.bookings:[];
      bookingSummaryData=payload.summary||{};
      bookingTotalCount=Number(payload.total_count||hostBookings.length);
      bookingTruncated=!!payload.truncated;
      hostBookings.forEach(function(item){item._listing_title=item.listing_title||'Marketplace listing';});
      renderBookingSummary();
      renderBookingListingFilter();
      renderBookings();
    } catch (error) {
      console.error('Host bookings load error:', error);
      if (target) target.innerHTML = '<div class="sfh-listings-error">Unable to load bookings. Please refresh and try again.</div>';
    }
  }

  root.querySelectorAll('[data-booking-filter]').forEach(function(button) {
    button.addEventListener('click', function() {
      activeBookingFilter = button.getAttribute('data-booking-filter');
      bookingPage=1;
      renderBookings();
    });
  });
  var bookingSearch=root.querySelector('#sfh-booking-search');
  if(bookingSearch) bookingSearch.addEventListener('input',function(){bookingSearchTerm=this.value.trim().toLowerCase();bookingPage=1;renderBookings();});
  var bookingListingSelect=root.querySelector('#sfh-booking-listing-filter');
  if(bookingListingSelect) bookingListingSelect.addEventListener('change',function(){bookingListingFilter=this.value;bookingPage=1;renderBookings();});
  async function handleHostBookingDecision(button) {
    var bookingId=button.getAttribute('data-booking-id'),decision=button.getAttribute('data-host-booking-decision');
    var booking=hostBookings.find(function(item){return String(item.id)===String(bookingId);});
    if(!booking || !['accept','reject'].includes(decision)) return;
    if(!window.HostavationModal) throw new Error('The secure confirmation dialog is not available. Refresh and try again.');
    var reason='';
    if(decision==='accept') {
      if(!await window.HostavationModal.confirm({title:'Accept booking request',description:'Accept this request? The guest will have 60 minutes to complete secure card payment. The booking is not confirmed until payment succeeds.',confirmLabel:'Accept request'}))return;
    } else {
      var response=await window.HostavationModal.show({title:'Decline booking request',description:'The request will be marked as declined. You may add an optional reason, saved in booking history and visible to the guest.',fields:[{name:'reason',label:'Reason (optional)',type:'textarea',rows:3,placeholder:'Add a short explanation for the guest…'}],confirmLabel:'Decline request',cancelLabel:'Keep request'});
      if(response===null)return;
      reason=String(response.reason||'').trim();
    }
    var client=await loadClient(),result=await client.rpc('hv_host_review_booking',{p_booking_id:bookingId,p_decision:decision,p_reason:reason||null});
    if(result.error)throw result.error;
    showNotice(decision==='accept'?'Request accepted. The guest can now complete payment.':'Booking request declined.');
    await loadBookings(client);
  }
  root.addEventListener('click', async function(event) {
    var decisionButton=event.target.closest('[data-host-booking-decision]');
    if(decisionButton){
      event.preventDefault();if(decisionButton.disabled)return;
      var card=decisionButton.closest('[data-booking-card]');
      if(card)card.querySelectorAll('[data-host-booking-decision]').forEach(function(b){b.disabled=true;});
      try{await handleHostBookingDecision(decisionButton);}
      catch(error){console.error('Host booking decision failed:',error);showNotice(error.message||'Unable to update this booking request. Refresh and try again.');}
      finally{if(card&&card.isConnected)card.querySelectorAll('[data-host-booking-decision]').forEach(function(b){b.disabled=false;});}
      return;
    }
    var pageButton=event.target.closest('[data-booking-page]');
    if(pageButton){
      var direction=pageButton.getAttribute('data-booking-page');
      bookingPage+=direction==='next'?1:-1;
      renderBookings();
      return;
    }
    var detailButton = event.target.closest('[data-booking-detail]');
    if (!detailButton) return;
    var id = detailButton.getAttribute('data-booking-detail');
    var safeId=String(id).replace(/[^a-zA-Z0-9_-]/g,'');
    var panel = root.querySelector('#sfh-booking-detail-' + safeId);
    if (panel) {
      var open = !panel.classList.contains('is-open');
      panel.classList.toggle('is-open', open);
      detailButton.textContent = open ? 'Hide details' : 'Booking details';
    }
  });
  var refreshBookings = root.querySelector('#sfh-refresh-bookings');
  if (refreshBookings) refreshBookings.addEventListener('click', async function() {
    refreshBookings.disabled = true; refreshBookings.textContent = 'Loading…';
    try { await loadBookings(await loadClient()); }
    finally { refreshBookings.disabled = false; refreshBookings.textContent = '↻ Refresh'; }
  });


  /* Host Marketplace Calendar — independent from SaaS property calendar */
  var hostCalDate = new Date(); hostCalDate.setHours(0,0,0,0);
  var hostCalSelected = new Date(hostCalDate);
  var hostCalView = 'month';
  var hostCalShortOnly = false;
  var hostCalSelectedListing = 'all';
  var hostCalSelectedUnits = new Set();
  var hostCalListingMenuOpen = false;
  var hostCalStatus = 'all';
  var hostCalSource = 'all';

  function hostCalKey(date) {
    return date.getFullYear() + '-' + String(date.getMonth()+1).padStart(2,'0') + '-' + String(date.getDate()).padStart(2,'0');
  }
  function hostCalParse(value) {
    var parts = String(value || '').slice(0,10).split('-').map(Number);
    return parts.length === 3 && parts.every(Number.isFinite) ? new Date(parts[0],parts[1]-1,parts[2]) : null;
  }
  function hostCalAdd(date, days) { var d = new Date(date); d.setDate(d.getDate()+days); return d; }
  function hostCalLabel(date, options) { return date.toLocaleDateString(undefined, options); }
  function hostCalListing(listingId) { return hostListings.find(function(item){return item.id===listingId;}); }
  function hostCalBookings() {
    return hostBookings.filter(function(item) {
      var listing = hostCalListing(item.listing_id);
      if (!listing) return false;
      if (hostCalSelectedListing !== 'all' && item.listing_id !== hostCalSelectedListing) return false;
      if (hostCalSelectedUnits.size && !hostCalSelectedUnits.has(item.listing_id)) return false;
      if (hostCalShortOnly && String(listing.booking_mode || '').toLowerCase().indexOf('long') !== -1) return false;
      var status = String(item.booking_status || '').toLowerCase();
      if (hostCalStatus !== 'all' && status !== hostCalStatus) return false;
      if (hostCalSource !== 'all' && String(item.source || 'direct').toLowerCase() !== hostCalSource.toLowerCase()) return false;
      return true;
    });
  }
  function hostCalStatusClass(status) {
    status = String(status || '').toLowerCase();
    if (status.indexOf('cancel') !== -1 || status === 'rejected') return 'cancelled';
    if (status === 'pending') return 'pending';
    if (status === 'checked_in') return 'checked';
    if (status === 'completed') return 'completed';
    return 'confirmed';
  }
  function hostCalIsOnDate(item, key) { return String(item.check_in || '') <= key && String(item.check_out || '') > key; }
  function hostCalPhoto(listing) {
    return listing && listing._cover_photo_url ? '<img src="' + escapeHtml(listing._cover_photo_url) + '" alt="" loading="lazy">' : '<span class="sfh-cal-unit-placeholder">⌂</span>';
  }
  function hostCalBookingCard(item) {
    var listing = hostCalListing(item.listing_id);
    var status = String(item.booking_status || 'unknown').replace(/_/g,' ');
    var guest = item.guest_name || (item.guest_user_id ? 'Registered guest' : 'Guest name not provided');
    var start = bookingDate(item.check_in), end = bookingDate(item.check_out);
    return '<button type="button" class="sfh-cal-booking-card ' + hostCalStatusClass(item.booking_status) + '" data-host-cal-booking="' + escapeHtml(item.id) + '">' +
      '<span class="sfh-cal-booking-photo">' + hostCalPhoto(listing) + '</span><span class="sfh-cal-booking-copy"><strong>' + escapeHtml(listing ? listing.title : 'Marketplace listing') + '</strong>' +
      '<span>' + guest + ' · ' + escapeHtml(String(item.source || 'Direct')) + '</span><small>' + escapeHtml(start + ' – ' + end) + '</small></span>' +
      '<span class="sfh-cal-status-pill">' + escapeHtml(status) + '</span><span class="sfh-cal-chevron">›</span></button>';
  }
  function hostCalRenderUnits() {
    var trigger = root.querySelector('#sfh-cal-listing-trigger');
    var menu = root.querySelector('#sfh-cal-listing-menu');
    var summary = root.querySelector('#sfh-cal-listing-summary');
    if (!trigger || !menu || !summary) return;
    var selectedCount = hostCalSelectedUnits.size;
    summary.textContent = selectedCount ? selectedCount + ' listing' + (selectedCount === 1 ? '' : 's') + ' selected' : 'All listings';
    trigger.setAttribute('aria-expanded', String(hostCalListingMenuOpen));
    menu.hidden = !hostCalListingMenuOpen;
    menu.innerHTML = '<button type="button" class="sfh-cal-listing-option ' + (!selectedCount ? 'is-selected' : '') + '" data-host-cal-unit="all"><span class="sfh-cal-listing-check">' + (!selectedCount ? '✓' : '') + '</span><span class="sfh-cal-listing-option-photo">▦</span><span class="sfh-cal-listing-option-copy"><strong>All listings</strong><small>Show every Marketplace listing</small></span></button>' +
      hostListings.map(function(item) {
        var selected = hostCalSelectedUnits.has(item.id);
        return '<button type="button" class="sfh-cal-listing-option ' + (selected ? 'is-selected' : '') + '" data-host-cal-unit="' + escapeHtml(item.id) + '"><span class="sfh-cal-listing-check">' + (selected ? '✓' : '') + '</span><span class="sfh-cal-listing-option-photo">' + hostCalPhoto(item) + '</span><span class="sfh-cal-listing-option-copy"><strong>' + escapeHtml(item.title || 'Marketplace listing') + '</strong><small>' + escapeHtml(item.booking_mode || 'Marketplace listing') + '</small></span></button>';
      }).join('');
    trigger.onclick = function() {
      hostCalListingMenuOpen = !hostCalListingMenuOpen;
      hostCalRenderUnits();
    };
    menu.querySelectorAll('[data-host-cal-unit]').forEach(function(button) {
      button.addEventListener('click', function() {
        var id = button.getAttribute('data-host-cal-unit');
        if (id === 'all') hostCalSelectedUnits.clear();
        else {
          if (hostCalSelectedUnits.has(id)) hostCalSelectedUnits.delete(id);
          else hostCalSelectedUnits.add(id);
        }
        hostCalSelectedListing = 'all';
        hostCalRender();
      });
    });
  }

  function hostCalRender() {
    var shell = root.querySelector('#sfh-host-calendar');
    if (!shell) return;
    var grid = shell.querySelector('#sfh-cal-grid');
    var period = shell.querySelector('#sfh-cal-period');
    var items = hostCalBookings();
    var visibleStart;
    var days = [];
    if (hostCalView === 'month') {
      var first = new Date(hostCalDate.getFullYear(),hostCalDate.getMonth(),1);
      visibleStart = hostCalAdd(first,-first.getDay());
      for (var m=0;m<42;m++) days.push(hostCalAdd(visibleStart,m));
      period.textContent = hostCalLabel(hostCalDate,{month:'long',year:'numeric'});
    } else if (hostCalView === 'week') {
      visibleStart = hostCalAdd(hostCalDate,-hostCalDate.getDay());
      for (var w=0;w<7;w++) days.push(hostCalAdd(visibleStart,w));
      period.textContent = hostCalLabel(days[0],{month:'short',day:'numeric'}) + ' – ' + hostCalLabel(days[6],{month:'short',day:'numeric',year:'numeric'});
    } else {
      days = [new Date(hostCalDate)];
      period.textContent = hostCalLabel(hostCalDate,{weekday:'long',month:'long',day:'numeric',year:'numeric'});
    }
    var html = '';
    days.forEach(function(day) {
      var key = hostCalKey(day);
      var dayItems = items.filter(function(item){return hostCalIsOnDate(item,key);});
      html += '<button type="button" class="sfh-cal-date ' + (hostCalView==='month' && day.getMonth()!==hostCalDate.getMonth()?'is-outside ':'') +
        (key===hostCalKey(new Date())?'is-today ':'') + (key===hostCalKey(hostCalSelected)?'is-selected':'') + '" data-host-cal-date="' + key + '">' +
        '<span class="sfh-cal-date-number">' + day.getDate() + '</span><span class="sfh-cal-date-events">' +
        dayItems.slice(0,3).map(function(item){return '<i class="' + hostCalStatusClass(item.booking_status) + '"></i>';}).join('') +
        (dayItems.length>3?'<small>+'+(dayItems.length-3)+'</small>':'') + '</span><span class="sfh-cal-date-count">' + (dayItems.length?dayItems.length+' booking'+(dayItems.length===1?'':'s'):'') + '</span></button>';
    });
    grid.innerHTML = html || '<div class="sfh-cal-empty">No calendar dates available.</div>';
    grid.classList.toggle('is-week',hostCalView==='week');
    grid.classList.toggle('is-day',hostCalView==='day');
    grid.classList.toggle('is-month',hostCalView==='month');
    shell.querySelectorAll('[data-sfh-cal-view]').forEach(function(button){button.classList.toggle('is-active',button.dataset.sfhCalView===hostCalView);});
    var shortToggle = shell.querySelector('#sfh-cal-short-term');
    if (shortToggle) { shortToggle.classList.toggle('is-active',hostCalShortOnly); shortToggle.setAttribute('aria-pressed',String(hostCalShortOnly)); }
    hostCalRenderUnits();
    hostCalRenderAgenda(items);
    grid.querySelectorAll('[data-host-cal-date]').forEach(function(button){
      button.addEventListener('click',function(){hostCalSelected=hostCalParse(button.dataset.hostCalDate);hostCalRender();});
    });
    shell.querySelectorAll('[data-host-cal-booking]').forEach(function(button){
      button.addEventListener('click',function(){
        var item=hostBookings.find(function(row){return row.id===button.dataset.hostCalBooking;});
        if (!item) return;
        var listing=hostCalListing(item.listing_id);
        var target=shell.querySelector('#sfh-cal-agenda-list');
        target.innerHTML='<div class="sfh-cal-detail"><div class="sfh-cal-detail-top"><strong>'+escapeHtml(listing?listing.title:'Marketplace listing')+'</strong><span class="sfh-cal-status-pill">'+escapeHtml(String(item.booking_status||'').replace(/_/g,' '))+'</span></div><dl>'+
          '<div><dt>Booking reference</dt><dd>'+escapeHtml(item.id)+'</dd></div><div><dt>Check-in</dt><dd>'+escapeHtml(bookingDate(item.check_in))+'</dd></div><div><dt>Check-out</dt><dd>'+escapeHtml(bookingDate(item.check_out))+'</dd></div><div><dt>Source</dt><dd>'+escapeHtml(item.source||'Direct')+'</dd></div><div><dt>Payment</dt><dd>'+escapeHtml(item.payment_status||'—')+'</dd></div><div><dt>Total</dt><dd>'+escapeHtml(Number(item.total_amount||0).toLocaleString()+' '+(item.booking_currency||''))+'</dd></div></dl></div>';
      });
    });
  }
  function hostCalRenderAgenda(items) {
    var key=hostCalKey(hostCalSelected);
    var selected=items.filter(function(item){return hostCalIsOnDate(item,key);});
    var label=root.querySelector('#sfh-cal-selected-label');
    var count=root.querySelector('#sfh-cal-selected-count');
    var list=root.querySelector('#sfh-cal-agenda-list');
    if(label) label.textContent=hostCalLabel(hostCalSelected,{weekday:'short',month:'long',day:'numeric',year:'numeric'});
    if(count) count.textContent=selected.length+' booking'+(selected.length===1?'':'s');
    if(list) list.innerHTML=selected.length?selected.map(hostCalBookingCard).join(''):'<div class="sfh-cal-empty">No bookings on this date.</div>';
    var arrivals=items.filter(function(item){return String(item.check_in||'')===key;});
    var departures=items.filter(function(item){return String(item.check_out||'')===key;});
    var arrivalNode=root.querySelector('#sfh-cal-arrivals'), departureNode=root.querySelector('#sfh-cal-departures');
    if(arrivalNode) arrivalNode.innerHTML='<strong>Check-ins · '+arrivals.length+'</strong>'+ (arrivals.length?arrivals.map(hostCalBookingCard).join(''):'<small>No check-ins</small>');
    if(departureNode) departureNode.innerHTML='<strong>Check-outs · '+departures.length+'</strong>'+ (departures.length?departures.map(hostCalBookingCard).join(''):'<small>No check-outs</small>');
  }
  function initHostCalendar() {
    var shell=root.querySelector('#sfh-host-calendar');
    if(!shell || shell.dataset.initialized==='1') return;
    shell.dataset.initialized='1';
    hostCalRenderUnits();
    shell.querySelector('#sfh-cal-prev').addEventListener('click',function(){hostCalDate=hostCalView==='day'?hostCalAdd(hostCalDate,-1):hostCalView==='week'?hostCalAdd(hostCalDate,-7):new Date(hostCalDate.getFullYear(),hostCalDate.getMonth()-1,1);hostCalSelected=new Date(hostCalDate);hostCalRender();});
    shell.querySelector('#sfh-cal-next').addEventListener('click',function(){hostCalDate=hostCalView==='day'?hostCalAdd(hostCalDate,1):hostCalView==='week'?hostCalAdd(hostCalDate,7):new Date(hostCalDate.getFullYear(),hostCalDate.getMonth()+1,1);hostCalSelected=new Date(hostCalDate);hostCalRender();});
    root.querySelector('#sfh-cal-today').addEventListener('click',function(){hostCalDate=new Date();hostCalDate.setHours(0,0,0,0);hostCalSelected=new Date(hostCalDate);hostCalRender();});
    shell.querySelectorAll('[data-sfh-cal-view]').forEach(function(button){button.addEventListener('click',function(){hostCalView=button.dataset.sfhCalView;hostCalRender();});});
    shell.querySelector('#sfh-cal-short-term').addEventListener('click',function(){hostCalShortOnly=!hostCalShortOnly;hostCalRender();});
    shell.querySelector('#sfh-cal-status-filter').addEventListener('change',function(){hostCalStatus=this.value;hostCalRender();});
    shell.querySelector('#sfh-cal-source-filter').addEventListener('change',function(){hostCalSource=this.value;hostCalRender();});
    shell.querySelector('#sfh-cal-clear').addEventListener('click',function(){hostCalSelectedListing='all';hostCalSelectedUnits.clear();hostCalStatus='all';hostCalSource='all';hostCalShortOnly=false;hostCalListingMenuOpen=false;shell.querySelector('#sfh-cal-status-filter').value='all';shell.querySelector('#sfh-cal-source-filter').value='all';hostCalRender();});
    root.querySelector('#sfh-cal-refresh').addEventListener('click',async function(){var button=this;button.disabled=true;button.textContent='Loading…';try{var client=await loadClient();await loadListings(client);await loadBookings(client);hostCalRender();}finally{button.disabled=false;button.textContent='↻ Refresh';}});
    hostCalRender();
  }


  var activePricingListingId = '';
  function pricingValue(id, value) { var node=root.querySelector('#'+id); if(node) node.value=value==null?'':String(value); }
  function renderPricingListingOptions() {
    var select=root.querySelector('#sfh-pricing-listing'); if(!select)return;
    var current=select.value;
    var rows=(hostListings||[]).filter(function(x){return x.publication_status==='published';});
    select.innerHTML='<option value="">Choose a published listing</option>'+rows.map(function(x){return '<option value="'+escapeHtml(x.id)+'">'+escapeHtml(x.title||'Untitled listing')+'</option>';}).join('');
    if(rows.some(function(x){return x.id===current;}))select.value=current;
  }
  function loadPricingForm(listingId) {
    var form=root.querySelector('#sfh-pricing-form'),status=root.querySelector('#sfh-pricing-status');
    var listing=(hostListings||[]).find(function(x){return x.id===listingId;});
    activePricingListingId=listing?listing.id:'';
    if(!listing){if(form)form.hidden=true;if(status)status.textContent='Select a published listing to manage its settings.';return;}
    var d=listing.listing_data||{},b=d.basic_information||{},p=d.pricing||{},a=d.availability||{};
    var max=Number(b.maximum_guests||1),included=Number(b.included_guest_count||max);
    pricingValue('sfh-p-currency',p.currency||listing.listing_currency||'');
    pricingValue('sfh-p-nightly',p.nightly_price);pricingValue('sfh-p-weekend',p.weekend_price);
    pricingValue('sfh-p-cleaning',p.cleaning_fee||0);pricingValue('sfh-p-extra',p.extra_guest_fee||0);
    pricingValue('sfh-p-weekly',p.weekly_discount_percent||0);pricingValue('sfh-p-monthly',p.monthly_discount_percent||0);
    pricingValue('sfh-p-deposit',p.security_deposit||0);pricingValue('sfh-p-max-guests',max);
    pricingValue('sfh-p-included',included);pricingValue('sfh-p-min-nights',a.minimum_nights||1);
    pricingValue('sfh-p-max-nights',a.maximum_nights||365);pricingValue('sfh-p-advance',a.advance_booking||'anytime');
    pricingValue('sfh-p-blocked',Array.isArray(a.blocked_dates)?a.blocked_dates.join('\n'):'');
    if(form)form.hidden=false;if(status)status.textContent='Editing: '+(listing.title||'Untitled listing')+' · '+(listing.publication_status||'');
  }
  var pricingSelect=root.querySelector('#sfh-pricing-listing');
  if(pricingSelect)pricingSelect.addEventListener('change',function(){loadPricingForm(this.value);});
  var pricingRefresh=root.querySelector('#sfh-pricing-refresh');
  if(pricingRefresh)pricingRefresh.addEventListener('click',async function(){var b=this;b.disabled=true;try{await loadListings(await loadClient());renderPricingListingOptions();if(activePricingListingId)loadPricingForm(activePricingListingId);}finally{b.disabled=false;}});
  var pricingForm=root.querySelector('#sfh-pricing-form');
  if(pricingForm)pricingForm.addEventListener('click',async function(event){
    var button=event.target.closest('#sfh-pricing-save');if(!button)return;var listing=(hostListings||[]).find(function(x){return x.id===activePricingListingId;});
    if(!listing){showNotice('Choose a listing first.');return;}
    var num=function(id){var v=root.querySelector('#'+id).value;return v===''?null:Number(v);};
    var max=Number(root.querySelector('#sfh-p-max-guests').value),included=num('sfh-p-included');
    var minN=num('sfh-p-min-nights'),maxN=num('sfh-p-max-nights');
    if(!included||included<1||included>max){showNotice('Included guests must be between 1 and the maximum capacity.');return;}
    if(!minN||!maxN||minN>maxN){showNotice('Maximum nights must be equal to or greater than minimum nights.');return;}
    var blocked=root.querySelector('#sfh-p-blocked').value.split(/[\n,]+/).map(function(x){return x.trim();}).filter(Boolean);
    var invalid=blocked.find(function(x){return !/^\d{4}-\d{2}-\d{2}$/.test(x)||Number.isNaN(Date.parse(x+'T00:00:00Z'));});
    if(invalid){showNotice('Invalid blocked date: '+invalid+'. Use YYYY-MM-DD.');return;}
    var pricing={currency:root.querySelector('#sfh-p-currency').value,nightly_price:num('sfh-p-nightly'),weekend_price:num('sfh-p-weekend'),cleaning_fee:num('sfh-p-cleaning')||0,extra_guest_fee:num('sfh-p-extra')||0,weekly_discount_percent:num('sfh-p-weekly')||0,monthly_discount_percent:num('sfh-p-monthly')||0,security_deposit:num('sfh-p-deposit')||0};
    if(!pricing.nightly_price||pricing.nightly_price<=0){showNotice('Enter a valid standard nightly price.');return;}
    var availability={minimum_nights:minN,maximum_nights:maxN,advance_booking:root.querySelector('#sfh-p-advance').value,blocked_dates:Array.from(new Set(blocked)).sort()};
    button.disabled=true;button.textContent='Saving…';
    try{
      var client=await loadClient();
      var saved=await client.rpc('hv_host_update_listing_pricing',{p_listing_id:listing.id,p_pricing:pricing,p_availability:availability,p_included_guest_count:included});
      if(saved.error)throw saved.error;
      showNotice('Pricing and availability saved successfully.');
      await loadListings(client);renderPricingListingOptions();pricingSelect.value=listing.id;loadPricingForm(listing.id);
    }catch(error){console.error('Host pricing save failed:',error);showNotice(error.message||'Unable to save pricing and availability.');}
    finally{button.disabled=false;button.textContent='Save Pricing & Availability';}
  });
  
  async function initialize() {
    try {
      var authClient = await loadClient();
      var result = await authClient.auth.getSession();
      if (result.error) throw result.error;
      var session = result.data && result.data.session;
      if (!session) {
        window.location.replace('/login');
        return;
      }

      // Secure host access resolver supports Individual, approved Company Host and active Co-host accounts.
      // The RPC validates the caller from auth.uid(); the legacy fallback keeps existing Individual Hosts working
      // until the overview migration is installed in the target environment.
      var hostAccess = await authClient.rpc('hv_host_dashboard_overview', {
        p_period_start: null, p_period_end: null, p_listing_id: null
      });
      if (hostAccess.error) {
        var legacyHostAccess = await authClient
          .from('marketplace_host_accounts')
          .select('user_id, host_type, status')
          .eq('user_id', session.user.id)
          .maybeSingle();
        if (legacyHostAccess.error) throw legacyHostAccess.error;
        if (!legacyHostAccess.data || legacyHostAccess.data.status !== 'active') {
          showNotice('Your Marketplace Host account is not active yet. If you believe this is an error, contact Hostavation Support.');
          return;
        }
        hostAccess = { data: { authorized: true, account_type: legacyHostAccess.data.host_type || 'individual' } };
      } else if (!hostAccess.data || hostAccess.data.authorized !== true) {
        showNotice('Your Marketplace Host account is not active yet. If you believe this is an error, contact Hostavation Support.');
        return;
      }

      currentHostUserId = session.user.id;
      setAccount(session);
      var roleProfile = window.StayFlowAuthProfile || {};
      var hostSidebar = root.querySelector('#sfh-sidebar');
      if (hostSidebar && !hostSidebar.querySelector('[data-hostavation-role-switch="guest"]')) {
        var guestSwitch = document.createElement('a');
        guestSwitch.href = '/guest-dashboard';
        guestSwitch.setAttribute('data-hostavation-role-switch', 'guest');
        guestSwitch.textContent = '⇄  Switch to Guest Mode';
        guestSwitch.style.cssText = 'display:flex;align-items:center;justify-content:center;margin:14px 14px 8px;padding:11px 14px;border:1px solid #D8D8CC;border-radius:10px;background:#F7F4EC;color:#59663A;font-size:13px;font-weight:700;text-decoration:none;';
        guestSwitch.addEventListener('click', async function(event) {
          event.preventDefault();
          guestSwitch.setAttribute('aria-busy','true');
          try {
            var guestProvision = await authClient.rpc('hv_ensure_guest_identity');
            if (guestProvision.error) throw guestProvision.error;
            window.location.href = '/guest-dashboard';
          } catch (guestError) {
            console.error('Host to Guest identity provisioning failed:',guestError);
            showNotice(guestError.message || 'Unable to activate Guest Mode. Please try again.');
            guestSwitch.removeAttribute('aria-busy');
          }
        });
        hostSidebar.appendChild(guestSwitch);
      }
      authClient.auth.onAuthStateChange(function (_event, nextSession) {
        if (!nextSession) window.location.replace('/login');
        else setAccount(nextSession);
      });

      root.dataset.hostType = hostAccess.data.account_type || 'individual';
      root.dataset.hostAuthorized = '1';
      await loadListings(authClient);
      renderPricingListingOptions();
      await loadBookings(authClient);
      await loadLatestDraft(authClient);
      initHostCalendar();
      var refreshListings = root.querySelector('#sfh-refresh-listings');
      if (refreshListings) refreshListings.addEventListener('click', function () { loadListings(authClient); });
      showNotice('Host account verified. Your Host workspace is ready.');
    } catch (error) {
      console.error('Hostavation Host Dashboard initialization error:', error);
      showNotice(error.message || 'Unable to initialize the Host workspace.');
    }
  }

  initialize();
})();
