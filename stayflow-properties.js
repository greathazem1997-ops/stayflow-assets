
(function () {
  'use strict';

  var root = document.getElementById('sf-properties');
  if (!root || root.dataset.dbInitialized === '1') return;
  root.dataset.dbInitialized = '1';

  var db = null;
  var profile = null;
  var properties = [];
  var openMaintenanceRequests = [];
  var editingId = null;
  var isSaving = false;
  var selectedPropertyPhotos = []; 
  var availabilityOnly =
  new URLSearchParams(window.location.search)
    .get('availability') === 'available';

  var saveButton = document.getElementById('sf-save-button');
  var rows = document.getElementById('sf-property-rows');

  function get(id) {
    return root.querySelector('#' + id) || document.getElementById(id);
  }

  function notice(message, type, target) {
    var box = get(target || 'sf-page-notice');

    if (!box) {
      console.error(message);
      return;
    }

    box.textContent = message;
    box.className = 'sf-notice ' + (type || '');
    box.style.display = 'block';
  }

  function waitForSupabase() {
    return new Promise(function (resolve, reject) {
      var attempts = 0;

      var timer = setInterval(function () {
        attempts++;

        var client = window.StayFlowSupabase;

        if (client && typeof client.from === 'function' && client.auth) {
          clearInterval(timer);

          var ready = window.StayFlowReady;

          if (ready && typeof ready.then === 'function') {
            Promise.resolve(ready).then(function () {
              if (
                window.StayFlowSupabase &&
                typeof window.StayFlowSupabase.from === 'function'
              ) {
                resolve(window.StayFlowSupabase);
              } else {
                reject(new Error('Supabase client did not initialize.'));
              }
            }).catch(reject);
          } else {
            resolve(client);
          }

        } else if (attempts >= 150) {
          clearInterval(timer);
          reject(new Error(
            'Supabase client did not load. Refresh the page.'
          ));
        }
      }, 100);
    });
  }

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
function getPropertySaveError(error) {
  if (
    error &&
    (
      error.code === '23505' ||
      (
        error.message &&
        error.message.indexOf(
          'properties_company_name_unique_idx'
        ) !== -1
      )
    )
  ) {
    return 'A property with this name already exists in your company. Please use a different name.';
  }

  return 'Could not save property: ' +
    (error.message || 'Unknown error');
}
  function getOperationalClass(status) {
    if (status === 'Active') return 'active';
    if (status === 'Maintenance') return 'maintenance';
    return 'inactive';
  }

  function getOccupancyStyle(status) {
    var styles = {
      Available: {
        background: '#E8F0E5',
        color: '#465F3B'
      },
      Reserved: {
        background: '#FFF2D6',
        color: '#8A641D'
      },
      Occupied: {
        background: '#FCE8E6',
        color: '#A33A32'
      }
    };

    return styles[status] || styles.Available;
  }

  function getOccupancyLabel(status) {
    var labels = {
      Available: 'Available',
      Reserved: 'Reserved',
      Occupied: 'Occupied'
    };

    return labels[status] || 'Available';
  }

  function updateStats() {
    var count = function (status) {
      return properties.filter(function (p) {
        return p.status === status;
      }).length;
    };

    
var occupancyCount = function (status) {
  return properties.filter(function (p) {

    var occupancy = p.occupancy_status || 'Available';

    if (status === 'Available') {
      return p.status === 'Active' &&
        occupancy === 'Available';
    }

    return occupancy === status;
  }).length;
};


    var set = function (id, value) {
      var el = get(id);

      if (el) {
        el.textContent = String(value);
      } else {
        console.warn('StayFlow: Missing counter element:', id);
      }
    };

    set('sf-total-units', properties.length);

    set('sf-apartments', properties.filter(function (p) {
      return p.property_type === 'Apartment';
    }).length);

    set('sf-villas', properties.filter(function (p) {
      return p.property_type === 'Villa';
    }).length);

    set('sf-active', count('Active'));
    set('sf-inactive', count('Inactive'));
    set('sf-maintenance', count('Maintenance'));

    set('sf-available', occupancyCount('Available'));
    set('sf-reserved', occupancyCount('Reserved'));
    set('sf-occupied', occupancyCount('Occupied'));

    console.log('StayFlow Property Stats:', {
      total: properties.length,
      available: occupancyCount('Available'),
      reserved: occupancyCount('Reserved'),
      occupied: occupancyCount('Occupied')
    });
  }

  function renderProperties() {
    var search = get('sf-search'), filter = get('sf-filter');
    var q = search ? search.value.toLowerCase().trim() : '';
    var type = filter ? filter.value : '';
    var modelFilter = get('sf-operating-model-filter');
    var operatingModel = modelFilter ? modelFilter.value : '';
    var filtered = properties.filter(function(p) {
      var searchable = [p.property_name,p.property_type,p.location,p.property_group,p.building,p.apartment,p.status,p.occupancy_status,p.operating_model].join(' ').toLowerCase();
      return searchable.indexOf(q) !== -1 && (!type || p.property_type === type) &&
        (!operatingModel || (p.operating_model || 'Unclassified') === operatingModel) &&
        (!availabilityOnly || (p.status === 'Active' && (p.occupancy_status || 'Available') === 'Available'));
    });
    updateStats();
    if (!rows) return;
    var grid = get('sf-property-grid');
    var empty = '<div class="sf-empty"><strong>No units found</strong>' +
      (properties.length ? 'Try another search or filter.' : 'Add your first unit to start managing your portfolio.') + '</div>';
    if (!filtered.length) {
      rows.innerHTML = '<tr><td colspan="9">' + empty + '</td></tr>';
      if (grid) grid.innerHTML = empty;
      return;
    }
    function actionButtons(p) {
      var id = escapeHTML(p.id);
      return '<div class="sf-action-group">' +
        '<a class="sf-action-btn sf-details-link" title="Property Details" aria-label="Property Details" href="/property-details?id=' + encodeURIComponent(p.id) + '">Details</a>' +
        '<button type="button" class="sf-status-manage-btn" data-action="manage-status" data-id="' + id + '">Manage Status</button>' +
        '<button type="button" class="sf-action-btn sf-edit-btn" title="Edit Property" aria-label="Edit Property" data-action="edit" data-id="' + id + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L9 17l-4 1 1-4Z"/></svg></button>' +
        '<button type="button" class="sf-action-btn sf-calendar-btn" title="Calendar Sync" aria-label="Calendar Sync" data-action="calendar-sync" data-id="' + id + '"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18"/><path d="m9 16 2 2 4-4"/></svg></button>' +
        '<button type="button" class="sf-action-btn sf-delete-btn" title="Delete Property" aria-label="Delete Property" data-action="delete" data-id="' + id + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2"/><path d="m19 6-1 14H6L5 6"/><path d="M10 11v5M14 11v5"/></svg></button></div>';
    }
    function statusMarkup(p) {
      var style = getOccupancyStyle(p.occupancy_status || 'Available');
      var reqs = openMaintenanceRequests.filter(function(r){return r.property_id===p.id;});
      var requestMarkup = reqs.length
        ? '<button type="button" class="sf-open-requests" data-action="open-requests" data-id="' + escapeHTML(p.id) + '">' + reqs.length + ' Open Request' + (reqs.length===1?'':'s') + '</button>'
        : '<span class="sf-no-open-request">No Open Request</span>';
      return '<div class="sf-unit-statuses"><span class="sf-tag sf-status-' + getOperationalClass(p.status) + '">' + escapeHTML(p.status) + '</span>' +
        '<span class="sf-unit-pill" style="background:' + style.background + ';color:' + style.color + '">' + escapeHTML(getOccupancyLabel(p.occupancy_status || 'Available')) + '</span>' +
        '<span class="sf-cleaning-status">Housekeeping: ' + escapeHTML(p.cleaning_status || 'Dirty') + '</span>' + requestMarkup + '</div>';
    }
    rows.innerHTML = filtered.map(function(p) {
      return '<tr><td><span class="sf-property-name">' + escapeHTML(p.property_name) + '</span></td><td>' + escapeHTML(p.property_type) +
        '</td><td><span class="sf-model-tag sf-model-' + (p.operating_model==='Leased'?'leased':p.operating_model==='Company Owned'?'owned':'unclassified') + '">' +
        escapeHTML(p.operating_model || 'Unclassified') + '</span></td><td>' + escapeHTML(p.location) + '</td><td>' + escapeHTML(p.property_group) +
        '</td><td>' + escapeHTML(p.building) + '</td><td>' + escapeHTML(p.apartment) + '</td><td>' + statusMarkup(p) + '</td><td class="sf-actions">' + actionButtons(p) + '</td></tr>';
    }).join('');
    if (grid) grid.innerHTML = filtered.map(function(p) {
      return '<article class="sf-unit-card"><div class="sf-unit-card-cover" aria-label="Unit cover photo">' +
        (p.cover_photo_url ? '<img src="' + escapeHTML(p.cover_photo_url) + '" alt="' + escapeHTML(p.property_name) + ' cover photo" loading="lazy">' :
        '<div class="sf-cover-placeholder"><span class="sf-cover-icon" aria-hidden="true">▧</span><span>No cover photo</span></div>') +
        '</div><div class="sf-unit-card-head"><div><span class="sf-unit-type">' + escapeHTML(p.property_type) +
        '</span><h3>' + escapeHTML(p.property_name) + '</h3></div><span class="sf-model-tag sf-model-' +
        (p.operating_model==='Leased'?'leased':p.operating_model==='Company Owned'?'owned':'unclassified') + '">' + escapeHTML(p.operating_model || 'Unclassified') +
        '</span></div><div class="sf-unit-card-location">' + escapeHTML(p.location || '—') + '</div><div class="sf-unit-card-details">' +
        '<div><small>Group</small><strong>' + escapeHTML(p.property_group || '—') + '</strong></div><div><small>Building</small><strong>' + escapeHTML(p.building || '—') +
        '</strong></div><div><small>Apartment</small><strong>' + escapeHTML(p.apartment || '—') + '</strong></div></div><div class="sf-unit-card-status">' +
        statusMarkup(p) + '</div><div class="sf-unit-card-actions">' + actionButtons(p) + '</div></article>';
    }).join('');
    var unclassified = properties.filter(function(p){return (p.operating_model || 'Unclassified')==='Unclassified';}).length;
    var alert = get('sf-classification-alert'), count = get('sf-unclassified-count');
    if (count) count.textContent = String(unclassified);
    if (alert) alert.hidden = unclassified === 0;
  }

  async function managePropertyStatus(propertyId) {
    var property = properties.find(function(item) { return item.id === propertyId; });
    if (!property) return;
    var statusType = window.prompt(
      'Choose status to change:\\n1 = Operational Status\\n2 = Occupancy Status\\n3 = Housekeeping Status',
      '1'
    );
    if (!statusType) return;
    var config = {
      '1': {type:'operational_status',label:'Operational Status',values:['Active','Inactive','Maintenance'],current:property.status},
      '2': {type:'occupancy_status',label:'Occupancy Status',values:['Available','Reserved','Occupied'],current:property.occupancy_status || 'Available'},
      '3': {type:'cleaning_status',label:'Housekeeping Status',values:['Dirty','Cleaning','Clean','Inspected'],current:property.cleaning_status || 'Dirty'}
    }[statusType];
    if (!config) { notice('Invalid status selection.', 'error'); return; }
    var next = window.prompt(config.label + ' — choose value:\\n' + config.values.join(' / '), config.current);
    if (!next) return;
    if (config.values.indexOf(next) === -1) { notice('Invalid ' + config.label + ' value.', 'error'); return; }
    var requestId = null;
    if (profile.role === 'employee') {
      var eligible = openMaintenanceRequests.filter(function(request) {
        return request.property_id === propertyId && request.assigned_to === profile.id;
      });
      if (!eligible.length) {
        notice('You need an open maintenance request assigned to you for this unit.', 'error');
        return;
      }
      if (eligible.length === 1) requestId = eligible[0].id;
      else {
        var choices = eligible.map(function(request,index) {
          return (index + 1) + ' = ' + request.title + ' (' + request.status.replace(/_/g,' ') + ')';
        });
        var chosen = Number(window.prompt('Select the maintenance request:\\n' + choices.join('\\n'), '1'));
        if (!Number.isInteger(chosen) || chosen < 1 || chosen > eligible.length) return;
        requestId = eligible[chosen - 1].id;
      }
    }
    try {
      var result = await db.rpc('sf_change_property_status', {
        p_property_id: propertyId,
        p_status_type: config.type,
        p_new_value: next,
        p_maintenance_request_id: requestId
      });
      if (result.error) throw result.error;
      await loadProperties();
      notice(config.label + ' updated successfully.', 'success');
    } catch (error) {
      notice(error.message || 'Could not update property status.', 'error');
    }
  }

  async function refreshOccupancy() {
    var result = await db.rpc(
      'stayflow_refresh_property_occupancy'
    );

    if (result.error) {
      console.warn(
        'StayFlow occupancy refresh warning:',
        result.error
      );

      return false;
    }

    return true;
  }

  async function loadProperties() {
    var result = await db
      .from('properties')
      .select(
        'id, property_name, property_type, location, ' +
        'property_group, building, apartment, status, ' +
        'occupancy_status, cleaning_status, operating_model, created_at'
      )
      .eq('company_id', profile.company_id)
      .order('created_at', { ascending: false });

    if (result.error) throw result.error;

    var requestResult = await db.from('maintenance_requests')
      .select('id,property_id,title,status,assigned_to')
      .eq('company_id', profile.company_id)
      .in('status', ['new','assigned','in_progress','waiting_for_parts']);
    if (requestResult.error) throw requestResult.error;
    openMaintenanceRequests = requestResult.data || [];

    properties = (result.data || []).map(function (p) {
      return {
        ...p,
        occupancy_status: p.occupancy_status || 'Available'
      };
    });
    await loadPropertyCoverPhotos(properties);

    console.log('StayFlow Properties Loaded:', properties);

    renderProperties();

    var box = get('sf-page-notice');
    if (box) box.style.display = 'none';
  }

  function formatBytes(bytes) {
    if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function renderPhotoPreview() {
    var preview = get('sf-photo-preview');
    if (!preview) return;
    if (!selectedPropertyPhotos.length) {
      preview.innerHTML = '<span class="sf-photo-empty">No photos selected yet.</span>';
      return;
    }
    preview.innerHTML = selectedPropertyPhotos.map(function(file, index) {
      var url = URL.createObjectURL(file);
      var markup = '<div class="sf-photo-preview-item"><img src="' + url + '" alt="Selected property photo ' + (index + 1) + '">' +
        (index === 0 ? '<span class="sf-photo-cover-label">Cover Photo</span>' : '<span class="sf-photo-order">' + (index + 1) + '</span>') +
        '<small>' + escapeHTML(file.name) + '</small></div>';
      return markup;
    }).join('');
    Array.prototype.forEach.call(preview.querySelectorAll('img'), function(img) {
      img.addEventListener('error', function() { img.style.display = 'none'; });
    });
  }

  function compressPropertyImage(file) {
    return new Promise(function(resolve, reject) {
      var image = new Image();
      var objectUrl = URL.createObjectURL(file);
      image.onload = function() {
        URL.revokeObjectURL(objectUrl);
        var maxDimension = 1920;
        var scale = Math.min(1, maxDimension / Math.max(image.width, image.height));
        var canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        var context = canvas.getContext('2d');
        if (!context) { reject(new Error('Could not process an image.')); return; }
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        var mime = 'image/webp';
        canvas.toBlob(function(blob) {
          if (!blob || blob.size > 5 * 1024 * 1024) {
            canvas.toBlob(function(fallbackBlob) {
              if (!fallbackBlob || fallbackBlob.size > 5 * 1024 * 1024) {
                reject(new Error(file.name + ' could not be compressed below 5 MB.'));
                return;
              }
              resolve({ blob: fallbackBlob, mime: 'image/jpeg' });
            }, 'image/jpeg', 0.78);
            return;
          }
          resolve({ blob: blob, mime: mime });
        }, mime, 0.82);
      };
      image.onerror = function() {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('Could not read image: ' + file.name));
      };
      image.src = objectUrl;
    });
  }

  async function uploadPropertyPhotos(propertyId) {
    if (!selectedPropertyPhotos.length) return;
    if (selectedPropertyPhotos.length > 30) throw new Error('A property can have a maximum of 30 photos.');
    var uploadedPaths = [];
    var records = [];
    try {
      for (var i = 0; i < selectedPropertyPhotos.length; i++) {
        var original = selectedPropertyPhotos[i];
        var compressed = await compressPropertyImage(original);
        var extension = compressed.mime === 'image/webp' ? 'webp' : 'jpg';
        var token = window.crypto && window.crypto.randomUUID
          ? window.crypto.randomUUID()
          : (Date.now().toString(36) + Math.random().toString(36).slice(2));
        var safeBase = original.name.replace(/\\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 60) || 'photo';
        var storageFileName = token + '-' + safeBase + '.' + extension;
        var path = profile.company_id + '/' + propertyId + '/' + storageFileName;
        var upload = await db.storage.from('property-media').upload(path, compressed.blob, {
          contentType: compressed.mime,
          upsert: false
        });
        if (upload.error) throw upload.error;
        uploadedPaths.push(path);
        records.push({
          property_id: propertyId,
          company_id: profile.company_id,
          storage_path: path,
          file_name: storageFileName,
          mime_type: compressed.mime,
          file_size: compressed.blob.size,
          display_order: i,
          is_cover: i === 0,
          uploaded_by: profile.id
        });
      }
      var saved = await db.from('property_media').insert(records);
      if (saved.error) throw saved.error;
    } catch (error) {
      if (uploadedPaths.length) {
        await db.storage.from('property-media').remove(uploadedPaths);
      }
      throw error;
    }
  }

  async function loadPropertyCoverPhotos(propertyList) {
    if (!propertyList.length) return;
    var ids = propertyList.map(function(p) { return p.id; });
    var mediaResult = await db.from('property_media')
      .select('property_id,storage_path')
      .eq('company_id', profile.company_id)
      .eq('is_cover', true)
      .in('property_id', ids);
    if (mediaResult.error) {
      console.warn('StayFlow property cover photos could not be loaded:', mediaResult.error);
      return;
    }
    var media = mediaResult.data || [];
    await Promise.all(media.map(async function(item) {
      var signed = await db.storage.from('property-media').createSignedUrl(item.storage_path, 3600);
      if (!signed.error && signed.data && signed.data.signedUrl) {
        var property = propertyList.find(function(p) { return p.id === item.property_id; });
        if (property) property.cover_photo_url = signed.data.signedUrl;
      }
    }));
  }

  function resetForm() {
    var form = get('sf-property-form');

    if (form) form.reset();

    editingId = null;
    isSaving = false;

    var title = root.querySelector(
      '#sf-add-modal .sf-modal-header h2'
    );

    if (title) title.textContent = 'Add New Property';
    var detailsLink = get('sf-edit-details-link');
    if (detailsLink) { detailsLink.hidden = true; detailsLink.href = '#'; }

    if (saveButton) {
      saveButton.disabled = false;
      saveButton.textContent = 'Add Property';
    }

    var status = get('sf-status');
    if (status) status.value = 'Active';
    var operatingModel = get('sf-operating-model');
    if (operatingModel) operatingModel.value = 'Unclassified';
    selectedPropertyPhotos = [];
    var photoInput = get('sf-property-photos');
    if (photoInput) { photoInput.value = ''; photoInput.disabled = false; }
    renderPhotoPreview();
  }

  window.sfOpenModal = function () {
    resetForm();

    var modal = get('sf-add-modal');
    var box = get('sf-notice');

    if (box) box.style.display = 'none';
    if (modal) modal.classList.add('open');
  };

  window.sfCloseModal = function () {
    var modal = get('sf-add-modal');

    if (modal) modal.classList.remove('open');

    resetForm();

    var box = get('sf-notice');
    if (box) box.style.display = 'none';
  };

  async function editProperty(id) {
    var p = properties.find(function (item) {
      return String(item.id) === String(id);
    });

    if (!p) return;

    editingId = id;
    var detailsLink = get('sf-edit-details-link');
    if (detailsLink) { detailsLink.href = '/property-details?id=' + encodeURIComponent(id); detailsLink.hidden = false; }

    get('sf-name').value = p.property_name || '';
    get('sf-type').value = p.property_type || '';
    get('sf-location').value = p.location || '';
    get('sf-group').value = p.property_group || '';
    get('sf-building').value = p.building || '';
    get('sf-apartment').value = p.apartment || '';
    get('sf-status').value = p.status || 'Active';
    get('sf-operating-model').value =
      p.operating_model || 'Unclassified';
    selectedPropertyPhotos = [];
    var photoInput = get('sf-property-photos');
    if (photoInput) { photoInput.value = ''; photoInput.disabled = true; }
    var photoPreview = get('sf-photo-preview');
    if (photoPreview) photoPreview.innerHTML = '<span class="sf-photo-empty">Manage existing photos later in Property Details.</span>';

    var title = root.querySelector(
      '#sf-add-modal .sf-modal-header h2'
    );

    if (title) title.textContent = 'Edit Property';

    if (saveButton) {
      saveButton.textContent = 'Save Changes';
    }

    var box = get('sf-notice');
    if (box) box.style.display = 'none';

    get('sf-add-modal').classList.add('open');
  }

  async function deleteProperty(id) {
    var p = properties.find(function (item) {
      return String(item.id) === String(id);
    });

    if (!p) return;

    if (!confirm(
      'Are you sure you want to delete "' +
      p.property_name + '"?'
    )) {
      return;
    }

    try {
      var result = await db
        .from('properties')
        .delete()
        .eq('id', id)
        .eq('company_id', profile.company_id);

      if (result.error) throw result.error;

      await loadProperties();

      notice(
        'Property deleted successfully.',
        'success'
      );

    } catch (error) {
      notice(
        'Could not delete property: ' +
        (error.message || 'Unknown error'),
        'error'
      );
    }
  }

  /* ========================================
     CALENDAR SYNC - LOAD PROPERTY SETTINGS
     ======================================== */

var calendarProperty = null;
var calendarConnections = [];
  
function setCalendarProvider(provider, connection) {
  var prefix = provider === 'Airbnb' ? 'sf-airbnb' : 'sf-booking';

  var urlInput = get(prefix + '-url');
  var enabledInput = get(prefix + '-enabled');
  var statusElement = get(prefix + '-status');
  var lastSyncElement = get(prefix + '-last-sync');
  var resultElement = get(prefix + '-last-result');
  var exportUrlInput = get(prefix + '-export-url');

  if (!connection) {
    if (urlInput) urlInput.value = '';
    if (enabledInput) enabledInput.checked = false;
    if (statusElement) statusElement.textContent = 'Not Connected';
    if (lastSyncElement) lastSyncElement.textContent = 'Never';
    if (resultElement) resultElement.textContent = 'Not Synced';
    if (exportUrlInput) exportUrlInput.value = '';
    return;
  }

  if (urlInput) {
    urlInput.value = connection.inbound_ical_url || '';
  }

  if (enabledInput) {
    enabledInput.checked = connection.import_enabled === true;
  }

  if (statusElement) {
    statusElement.textContent = connection.import_enabled
      ? 'Import Enabled'
      : 'Import Disabled';
  }

  if (lastSyncElement) {
    lastSyncElement.textContent = connection.last_sync_at
      ? new Date(connection.last_sync_at).toLocaleString()
      : 'Never';
  }

  if (resultElement) {
    var result = connection.last_sync_status || 'Not Synced';

    resultElement.textContent =
      result.charAt(0).toUpperCase() + result.slice(1);
  }

  if (exportUrlInput) {
    exportUrlInput.value = connection.export_token
      ? 'https://lgqqdtbctaabhvokztmh.supabase.co/functions/v1/stayflow-ical-export?token=' +
        encodeURIComponent(connection.export_token)
      : '';
  }
}

  async function loadCalendarConnections(property) {
    var result = await db
      .from('calendar_connections')
      
      .select(
  'id, property_id, provider, inbound_ical_url, ' +
  'import_enabled, export_enabled, export_token, last_sync_at, ' +
  'last_sync_status, last_sync_error'
)
      .eq('company_id', profile.company_id)
      .eq('property_id', property.id);

    if (result.error) throw result.error;

var connections = result.data || [];
calendarConnections = connections;
    
    var airbnb = connections.find(function (item) {
      return item.provider === 'Airbnb';
    });

    var booking = connections.find(function (item) {
      return item.provider === 'Booking.com';
    });

    setCalendarProvider('Airbnb', airbnb || null);
    setCalendarProvider('Booking.com', booking || null);
  }

  window.sfOpenCalendarSync = async function (property) {
    if (!property || !property.id) return;

    calendarProperty = property;

    var modal = get('sf-calendar-modal');
    var propertyName = get('sf-calendar-property-name');
    var calendarNotice = get('sf-calendar-notice');

    if (!modal) {
      notice('Calendar Sync modal was not found.', 'error');
      return;
    }

    if (propertyName) {
      propertyName.textContent = property.property_name || '';
    }

    if (calendarNotice) {
      calendarNotice.style.display = 'none';
    }

    setCalendarProvider('Airbnb', null);
    setCalendarProvider('Booking.com', null);

    modal.classList.add('open');

    try {
      await loadCalendarConnections(property);

    } catch (error) {
      console.error('StayFlow Calendar Load Error:', error);

      notice(
        'Could not load calendar settings: ' +
        (error.message || 'Unknown error'),
        'error',
        'sf-calendar-notice'
      );
    }
  };

  function closeCalendarSync() {
    var modal = get('sf-calendar-modal');

    if (modal) {
      modal.classList.remove('open');
    }

    calendarProperty = null;
  }

  ['sf-calendar-close', 'sf-calendar-cancel'].forEach(function (id) {
    var button = get(id);

    if (button) {
      button.addEventListener('click', closeCalendarSync);
    }
  });


function copyCalendarExportUrl(provider) {
  var prefix = provider === 'Airbnb' ? 'sf-airbnb' : 'sf-booking';
  var input = get(prefix + '-export-url');

  if (!input || !input.value) {
    notice(
      'Export URL is not available. Check the calendar connection.',
      'error',
      'sf-calendar-notice'
    );
    return;
  }

  var copyText = input.value;

  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(copyText)
      .then(function () {
        notice(
          provider + ' Export URL copied successfully.',
          'success',
          'sf-calendar-notice'
        );
      })
      .catch(function () {
        fallbackCopyCalendarUrl(input, provider);
      });
    return;
  }

  fallbackCopyCalendarUrl(input, provider);
}

function fallbackCopyCalendarUrl(input, provider) {
  input.focus();
  input.select();
  input.setSelectionRange(0, input.value.length);

  var copied = false;

  try {
    copied = document.execCommand('copy');
  } catch (error) {
    copied = false;
  }

  notice(
    copied
      ? provider + ' Export URL copied successfully.'
      : 'Could not copy the URL. Please copy it manually.',
    copied ? 'success' : 'error',
    'sf-calendar-notice'
  );
}

var copyAirbnbExportButton = get('sf-copy-airbnb-export');
var copyBookingExportButton = get('sf-copy-booking-export');

if (copyAirbnbExportButton) {
  copyAirbnbExportButton.addEventListener('click', function () {
    copyCalendarExportUrl('Airbnb');
  });
}

if (copyBookingExportButton) {
  copyBookingExportButton.addEventListener('click', function () {
    copyCalendarExportUrl('Booking.com');
  });
}

  
  /* ========================================
     CALENDAR SYNC - SAVE SETTINGS
     ======================================== */

  function validateCalendarUrl(value, provider) {
    if (!value) return true;

    try {
      var parsed = new URL(value);
      var host = parsed.hostname.toLowerCase();

      var allowedDomain = provider === 'Airbnb'
        ? 'airbnb.com'
        : 'booking.com';

      return parsed.protocol === 'https:' &&
        (
          host === allowedDomain ||
          host.endsWith('.' + allowedDomain)
        );
    } catch (error) {
      return false;
    }
  }

  async function saveCalendarSettings() {
    if (!calendarProperty || !profile || !db) return;

    if (['owner', 'admin'].indexOf(profile.role) === -1) {
      notice(
        'Only company owners and admins can manage calendar settings.',
        'error',
        'sf-calendar-notice'
      );
      return;
    }

    var saveButton = get('sf-calendar-save');

    var providers = [
      {
        name: 'Airbnb',
        prefix: 'sf-airbnb'
      },
      {
        name: 'Booking.com',
        prefix: 'sf-booking'
      }
    ];

    var payload = [];

    for (var i = 0; i < providers.length; i++) {
      var item = providers[i];

      var urlInput = get(item.prefix + '-url');
      var enabledInput = get(item.prefix + '-enabled');

      var url = urlInput ? urlInput.value.trim() : '';
      var enabled = enabledInput
        ? enabledInput.checked
        : false;

      var existing = calendarConnections.find(function (connection) {
        return connection.provider === item.name;
      });

      if (enabled && !url) {
        notice(
          'Enter the ' + item.name + ' iCal URL before enabling Import.',
          'error',
          'sf-calendar-notice'
        );
        return;
      }

      if (!validateCalendarUrl(url, item.name)) {
        notice(
          'Please enter a valid HTTPS ' + item.name + ' calendar URL.',
          'error',
          'sf-calendar-notice'
        );
        return;
      }

      if (!url && !existing) continue;

      payload.push({
        company_id: profile.company_id,
        property_id: calendarProperty.id,
        provider: item.name,
        inbound_ical_url: url || null,
        import_enabled: enabled
      });
    }

    if (!payload.length) {
      notice(
        'Enter at least one calendar URL before saving.',
        'error',
        'sf-calendar-notice'
      );
      return;
    }

    try {
      if (saveButton) {
        saveButton.disabled = true;
        saveButton.textContent = 'Saving...';
      }

      var result = await db
        .from('calendar_connections')
        .upsert(payload, {
          onConflict: 'property_id,provider'
        });

      if (result.error) throw result.error;

      await loadCalendarConnections(calendarProperty);

      notice(
        'Calendar settings saved successfully.',
        'success',
        'sf-calendar-notice'
      );

    } catch (error) {
      console.error('StayFlow Calendar Save Error:', error);

      notice(
        'Could not save calendar settings: ' +
        (error.message || 'Unknown error'),
        'error',
        'sf-calendar-notice'
      );

    } finally {
      if (saveButton) {
        saveButton.disabled = false;
        saveButton.textContent = 'Save Settings';
      }
    }
  }

  var calendarSaveButton = get('sf-calendar-save');

  if (calendarSaveButton) {
    calendarSaveButton.addEventListener(
      'click',
      saveCalendarSettings
    );
  }

    /* ========================================
     CALENDAR SYNC - RUN SYNC
     ======================================== */

  async function runCalendarSync(provider) {
    if (!calendarProperty || !db) return;

    var prefix = provider === 'Airbnb'
      ? 'sf-airbnb'
      : 'sf-booking';

    var syncButton = get(prefix + '-sync');

    var connection = calendarConnections.find(function (item) {
      return item.provider === provider;
    });

    if (!connection) {
      notice(
        'Save the ' + provider + ' calendar settings first.',
        'error',
        'sf-calendar-notice'
      );
      return;
    }

    if (!connection.import_enabled) {
      notice(
        'Enable Import for ' + provider + ' before syncing.',
        'error',
        'sf-calendar-notice'
      );
      return;
    }

    try {
      if (syncButton) {
        syncButton.disabled = true;
        syncButton.textContent = 'Syncing...';
      }

      notice(
        'Syncing ' + provider + ' calendar...',
        'success',
        'sf-calendar-notice'
      );

      var result = await db.functions.invoke(
        'stayflow-ical-sync',
        {
          body: {
            connection_id: connection.id
          }
        }
      );

      if (result.error) {
        var errorMessage = result.error.message ||
          'Calendar sync failed.';

        if (result.error.context &&
            typeof result.error.context.json === 'function') {
          try {
            var errorData = await result.error.context.json();

            if (errorData.error) {
              errorMessage = errorData.error;
            }
          } catch (parseError) {
            // Keep the original error message.
          }
        }

        throw new Error(errorMessage);
      }

      var data = result.data || {};

      if (data.error) {
        throw new Error(data.error);
      }

      await loadCalendarConnections(calendarProperty);

      var summary =
        'Sync completed. ' +
        'Found: ' + (data.eventsFound || 0) +
        ' | Imported: ' + (data.reservationsCreated || 0) +
        ' | Updated: ' + (data.reservationsUpdated || 0) +
        ' | Cancelled: ' + (data.reservationsCancelled || 0) +
        ' | Duplicates skipped: ' + (data.duplicatesSkipped || 0) +
        ' | Conflicts: ' + (data.conflictsCount || 0);

      notice(
        summary,
        data.status === 'partial' ? 'error' : 'success',
        'sf-calendar-notice'
      );

    } catch (error) {
      console.error(
        'StayFlow Calendar Sync Error:',
        error
      );

      notice(
        'Sync failed: ' + (error.message || 'Unknown error'),
        'error',
        'sf-calendar-notice'
      );

    } finally {
      if (syncButton) {
        syncButton.disabled = false;
        syncButton.textContent = 'Sync Now';
      }
    }
  }

  var airbnbSyncButton = get('sf-airbnb-sync');
  var bookingSyncButton = get('sf-booking-sync');

  if (airbnbSyncButton) {
    airbnbSyncButton.addEventListener('click', function () {
      runCalendarSync('Airbnb');
    });
  }

  if (bookingSyncButton) {
    bookingSyncButton.addEventListener('click', function () {
      runCalendarSync('Booking.com');
    });
  }
  
  async function saveProperty() {
    if (isSaving) return;

    if (!db || !profile || !profile.company_id) {
      notice(
        'Database connection is not ready. Refresh the page.',
        'error',
        'sf-notice'
      );
      return;
    }

    var name = get('sf-name');
    var type = get('sf-type');
    var location = get('sf-location');
    var group = get('sf-group');
    var building = get('sf-building');
    var apartment = get('sf-apartment');
    var status = get('sf-status');
    var operatingModelInput = get('sf-operating-model');

    if (
      !name || !type || !location || !group ||
      !building || !apartment || !status || !operatingModelInput
    ) {
      notice(
        'Some form fields are missing from the page. Please check the HTML.',
        'error',
        'sf-notice'
      );
      return;
    }

    var property = {
      company_id: profile.company_id,
      property_name: name.value.trim(),
      property_type: type.value,
      location: location.value.trim(),
      property_group: group.value.trim(),
      building: building.value.trim(),
      apartment: apartment.value.trim(),
      status: status.value,
      operating_model: operatingModelInput.value
    };

    if (
      !property.property_name ||
      !property.property_type ||
      !property.location ||
      !property.property_group ||
      !property.building ||
      !property.apartment
    ) {
      notice(
        'Please complete all required fields.',
        'error',
        'sf-notice'
      );
      return;
    }

    if (!editingId && selectedPropertyPhotos.length > 30) {
      notice('A property can have a maximum of 30 photos.', 'error', 'sf-notice');
      return;
    }

    if (
      ['Unclassified', 'Company Owned', 'Leased'].indexOf(
        property.operating_model
      ) === -1
    ) {
      notice('Please select a valid operating model.', 'error', 'sf-notice');
      return;
    }

    if (
      ['Active', 'Inactive', 'Maintenance'].indexOf(
        property.status
      ) === -1
    ) {
      notice(
        'Invalid property status.',
        'error',
        'sf-notice'
      );
      return;
    }

    isSaving = true;

    if (saveButton) {
      saveButton.disabled = true;
      saveButton.textContent = editingId ? 'Saving...' : 'Adding...';
    }

    var wasEditing = !!editingId;

    try {
      var result;

      var createdPropertyId = null;
      if (wasEditing) {
        result = await db
          .from('properties')
          .update(property)
          .eq('id', editingId)
          .eq('company_id', profile.company_id);
      } else {
        result = await db
          .from('properties')
          .insert(property)
          .select('id')
          .single();
        if (!result.error) createdPropertyId = result.data.id;
      }

      if (result.error) throw result.error;

      if (!wasEditing && selectedPropertyPhotos.length) {
        try {
          await uploadPropertyPhotos(createdPropertyId);
        } catch (photoError) {
          await db.from('properties').delete()
            .eq('id', createdPropertyId)
            .eq('company_id', profile.company_id);
          throw new Error('Property and photo upload were rolled back: ' + (photoError.message || 'Photo upload failed.'));
        }
      }

      await loadProperties();

      window.sfCloseModal();

      notice(
        wasEditing
          ? 'Property updated successfully.'
          : 'Property added successfully.',
        'success'
      );

    } catch (error) {
  notice(
    getPropertySaveError(error),
    'error',
    'sf-notice'
  );

    } finally {
      isSaving = false;

      if (saveButton) {
        saveButton.disabled = false;
        saveButton.textContent = editingId
          ? 'Save Changes'
          : 'Add Property';
      }
    }
  }

  if (saveButton) {
    saveButton.addEventListener('click', function (event) {
      event.preventDefault();
      saveProperty();
    });
  }

  var propertyPhotoInput = get('sf-property-photos');
  if (propertyPhotoInput) {
    propertyPhotoInput.addEventListener('change', function() {
      var files = Array.prototype.slice.call(propertyPhotoInput.files || []);
      if (files.length > 30) {
        propertyPhotoInput.value = '';
        selectedPropertyPhotos = [];
        renderPhotoPreview();
        notice('Select no more than 30 photos.', 'error', 'sf-notice');
        return;
      }
      var invalid = files.find(function(file) {
        return !['image/jpeg','image/png','image/webp'].includes(file.type);
      });
      if (invalid) {
        propertyPhotoInput.value = '';
        selectedPropertyPhotos = [];
        renderPhotoPreview();
        notice('Only JPG, PNG and WebP images are supported.', 'error', 'sf-notice');
        return;
      }
      selectedPropertyPhotos = files;
      renderPhotoPreview();
      var photoNotice = get('sf-notice');
      if (photoNotice) photoNotice.style.display = 'none';
    });
  }

  if (root) {
    root.addEventListener('click', function (event) {
      var button = event.target.closest(
        'button[data-action]'
      );

      if (!button) return;

      var id = button.getAttribute('data-id');
      var action = button.getAttribute('data-action');

      if (action === 'open-requests') {
        var unitOpen = openMaintenanceRequests.filter(function(request) { return request.property_id === id; });
        window.alert(unitOpen.map(function(request, index) {
          return (index + 1) + '. ' + request.title + ' — ' + request.status.replace(/_/g, ' ');
        }).join('\\n') || 'No Open Request');
        return;
      }

      if (action === 'manage-status') {
        managePropertyStatus(id);
        return;
      }


      
if (action === 'edit') {
  editProperty(id);
}

if (action === 'delete') {
  deleteProperty(id);
}

if (action === 'calendar-sync') {
  var selectedProperty = properties.find(function (p) {
    return String(p.id) === String(id);
  });

  if (!selectedProperty) {
    notice('Property not found.', 'error');
    return;
  }

  window.sfOpenCalendarSync(selectedProperty);
}

    });
  }


  var viewSwitch = root.querySelector('.sf-view-switch');
  var listView = get('sf-units-list');
  var gridView = get('sf-property-grid');
  if (viewSwitch && listView && gridView) {
    viewSwitch.addEventListener('click', function(event) {
      var button = event.target.closest('button[data-view]');
      if (!button) return;
      var mode = button.getAttribute('data-view');
      listView.classList.toggle('is-active', mode === 'list');
      gridView.classList.toggle('is-active', mode === 'grid');
      Array.prototype.forEach.call(viewSwitch.querySelectorAll('button[data-view]'), function(item) {
        var active = item === button;
        item.classList.toggle('is-active', active);
        item.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
    });
  }

  var searchInput = get('sf-search');
  var filterInput = get('sf-filter');
  var operatingModelFilter = get('sf-operating-model-filter');

  if (searchInput) {
    searchInput.addEventListener(
      'input',
      renderProperties
    );
  }

  if (filterInput) {
    filterInput.addEventListener(
      'change',
      renderProperties
    );
  }

  if (operatingModelFilter) {
    operatingModelFilter.addEventListener('change', renderProperties);
  }

  var reviewUnclassifiedButton = get('sf-show-unclassified');
  if (reviewUnclassifiedButton) {
    reviewUnclassifiedButton.addEventListener('click', function () {
      if (operatingModelFilter) operatingModelFilter.value = 'Unclassified';
      if (availabilityOnly) {
        availabilityOnly = false;
        updateAvailabilityCard();
      }
      renderProperties();
      var panel = root.querySelector('.sf-panel');
      if (panel) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

var availableCard = get('sf-available-card');

function updateAvailabilityCard() {
  if (!availableCard) return;

  availableCard.setAttribute(
    'aria-pressed',
    availabilityOnly ? 'true' : 'false'
  );

  var hint = availableCard.querySelector('.sf-stat-hint');

  if (hint) {
    hint.textContent = availabilityOnly
      ? 'Showing available units · Click to clear'
      : 'View available units →';
  }
}

if (availableCard) {
  availableCard.addEventListener('click', function () {
    availabilityOnly = !availabilityOnly;

    updateAvailabilityCard();
    renderProperties();
  });
}

updateAvailabilityCard();

  async function initialize() {
    try {
      db = await waitForSupabase();

      var sessionResult = await db.auth.getSession();

      if (sessionResult.error) {
        throw sessionResult.error;
      }

      var session =
        sessionResult.data && sessionResult.data.session;

      if (!session) {
        window.location.replace('/login');
        return;
      }

      var profileResult = await db
        .from('profiles')
        .select('id, company_id, role, is_active')
        .eq('id', session.user.id)
        .maybeSingle();

      if (profileResult.error) throw profileResult.error;

      profile = profileResult.data;

      if (
        !profile ||
        !profile.is_active ||
        !profile.company_id ||
        ['owner', 'admin', 'employee'].indexOf(profile.role) === -1
      ) {
        window.location.replace('/login');
        return;
      }

      await refreshOccupancy();
      await loadProperties();

    } catch (error) {
      console.error(
        'StayFlow Properties Error:',
        error
      );

      notice(
        'Could not load properties: ' +
        (error.message || 'Unknown error'),
        'error'
      );
    }
  }

  initialize();

})();
