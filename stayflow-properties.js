
(function () {
  'use strict';

  function bootPropertiesPage() {
  var root = document.getElementById('sf-properties');
  if (!root || root.dataset.dbInitialized === '1') return;
  root.dataset.dbInitialized = '1';

  var db = null;
  var profile = null;
  var isIndividual = false;
  var billingAccountId = null;
  var individualUnitCapacity = 0;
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

  function scopeField() {
    return isIndividual ? 'billing_account_id' : 'company_id';
  }

  function scopeValue() {
    return isIndividual ? billingAccountId : profile.company_id;
  }

  function storageScopeValue(propertyId) {
    if (!isIndividual) return profile.company_id;
    var existingProperty = propertyId
      ? properties.find(function (item) { return String(item.id) === String(propertyId); })
      : null;
    return existingProperty && existingProperty.company_id
      ? existingProperty.company_id
      : billingAccountId;
  }

  function tenantFields(propertyId) {
    var existingProperty = isIndividual && propertyId
      ? properties.find(function (item) { return String(item.id) === String(propertyId); })
      : null;
    return {
      company_id: isIndividual
        ? (existingProperty && existingProperty.company_id ? existingProperty.company_id : null)
        : profile.company_id,
      billing_account_id: isIndividual ? billingAccountId : null
    };
  }

  function propertyTenantFields() {
    return isIndividual
      ? { company_id: null, billing_account_id: billingAccountId }
      : { company_id: profile.company_id };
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
      if (isIndividual) {
        return '<div class="sf-action-group">' +
        '<button type="button" class="sf-status-manage-btn" data-action="manage-status" data-id="' + id + '">Manage Status</button>' +
        '<button type="button" class="sf-publish-homes-btn" data-action="publish-homes" data-id="' + id + '"' + (p.status==='Active'?'':' disabled title="Only active properties can be published"') + '>Publish to Homes</button>' +
        '<button type="button" class="sf-action-btn sf-edit-btn" title="Edit Property" aria-label="Edit Property" data-action="edit" data-id="' + id + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L9 17l-4 1 1-4Z"/></svg></button>' +
        '<button type="button" class="sf-action-btn sf-calendar-btn" title="Calendar Sync" aria-label="Calendar Sync" data-action="calendar-sync" data-id="' + id + '"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18"/><path d="m9 16 2 2 4-4"/></svg></button>' +
        '<button type="button" class="sf-action-btn sf-delete-btn" title="Delete Property" aria-label="Delete Property" data-action="delete" data-id="' + id + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2"/><path d="m19 6-1 14H6L5 6"/><path d="M10 11v5M14 11v5"/></svg></button></div>';
      }
      return '<div class="sf-action-group">' +
        '<button type="button" class="sf-booking-link-btn" data-action="generate-booking-link" data-id="' + id + '"' + (p.status==='Active'?'':' disabled title="Only active properties can receive booking links"') + '>Generate Booking Link</button>' +
        '<button type="button" class="sf-status-manage-btn" data-action="manage-status" data-id="' + id + '">Manage Status</button>' +
        '<button type="button" class="sf-publish-homes-btn" data-action="publish-homes" data-id="' + id + '"' + (p.status==='Active'?'':' disabled title="Only active properties can be published"') + '>Publish to Homes</button>' +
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
      return '<article class="sf-unit-card"><div class="sf-unit-card-cover" data-card-gallery="' + escapeHTML(p.id) + '" aria-label="Unit photos">' +
        (p.cover_photo_url ? '<img class="sf-card-cover-image" data-card-image="' + escapeHTML(p.id) + '" src="' + escapeHTML(p.cover_photo_url) + '" alt="' + escapeHTML(p.property_name) + ' photo" loading="lazy">' +
          (p.gallery_photos && p.gallery_photos.length > 1 ? '<button type="button" class="sf-card-photo-arrow sf-card-photo-prev" data-photo-step="-1" data-property-id="' + escapeHTML(p.id) + '" aria-label="Previous photo">‹</button><button type="button" class="sf-card-photo-arrow sf-card-photo-next" data-photo-step="1" data-property-id="' + escapeHTML(p.id) + '" aria-label="Next photo">›</button><span class="sf-card-photo-count" data-photo-count="' + escapeHTML(p.id) + '">1 / ' + p.gallery_photos.length + '</span>' : '') +
        '<button type="button" class="sf-card-photo-open" data-photo-open="' + escapeHTML(p.id) + '" aria-label="Open photo gallery"></button>' :
        '<div class="sf-cover-placeholder"><span class="sf-cover-icon" aria-hidden="true">▧</span><span>No cover photo</span></div>' +
          (p._gallery_media && p._gallery_media.length ? '<button type="button" class="sf-card-photo-open" data-photo-open="' + escapeHTML(p.id) + '" aria-label="Open photo gallery"></button>' : '')) +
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

  async function showStatusDialog(property, eligible) {
    if(!window.HostavationModal) throw new Error('Hostavation Modal System is not loaded. Refresh the page and try again.');
    var types=[
      {type:'operational_status',label:'Operational Status',values:['Active','Inactive','Maintenance'],current:property.status},
      {type:'occupancy_status',label:'Occupancy Status',values:['Available','Reserved','Occupied'],current:property.occupancy_status||'Available'},
      {type:'cleaning_status',label:'Housekeeping Status',values:['Dirty','Cleaning','Clean','Inspected'],current:property.cleaning_status||'Dirty'}
    ];
    var chosen=await window.HostavationModal.show({title:'Manage Property Status',description:(property.property_name||'Property')+' · Choose which status you want to update.',confirmLabel:'Continue',fields:[{name:'statusType',label:'Status category',type:'select',value:'operational_status',options:types.map(function(t){return {value:t.type,label:t.label};}),required:true}]});
    if(!chosen)return null;
    var selected=types.find(function(t){return t.type===chosen.statusType;});if(!selected)return null;
    var fields=[{name:'statusValue',label:'New '+selected.label,type:'select',value:selected.current,options:selected.values,required:true}];
    if(profile.role==='employee'){
      fields.push({name:'maintenanceRequest',label:'Related maintenance request',type:'select',value:eligible.length===1?eligible[0].id:'',options:[{value:'',label:'Select maintenance request'}].concat(eligible.map(function(r){return {value:r.id,label:r.title+' · '+String(r.status||'').replace(/_/g,' ')};})),required:true,help:'Select the maintenance request assigned to you.'});
    }
    var update=await window.HostavationModal.show({title:'Update '+selected.label,description:property.property_name||'Confirm the new status.',confirmLabel:'Save status',fields:fields});
    if(!update)return null;
    return {type:selected.type,label:selected.label,value:update.statusValue,requestId:update.maintenanceRequest||null};
  }

  async function managePropertyStatus(propertyId) {
    var property=properties.find(function(item){return item.id===propertyId;});if(!property)return;
    var eligible=[];
    if(profile.role==='employee'){
      eligible=openMaintenanceRequests.filter(function(request){return request.property_id===propertyId&&request.assigned_to===profile.id;});
      if(!eligible.length){notice('You need an open maintenance request assigned to you for this unit.','error');return;}
    }
    var selection=await showStatusDialog(property,eligible);if(!selection)return;
    try{
      var result = isIndividual
        ? await db.rpc('sf_change_personal_property_status', { p_property_id: propertyId, p_status_type: selection.type, p_new_value: selection.value })
        : await db.rpc('sf_change_property_status', { p_property_id: propertyId, p_status_type: selection.type, p_new_value: selection.value, p_maintenance_request_id: selection.requestId });
      if(result.error)throw result.error;
      await loadProperties();notice(selection.label+' updated successfully.','success');
    }catch(error){notice(error.message||'Could not update property status.','error');}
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
      .eq(scopeField(), scopeValue())
      .order('created_at', { ascending: false });

    if (result.error) throw result.error;

    if (isIndividual) {
      openMaintenanceRequests = [];
    } else {
      var requestResult = await db.from('maintenance_requests')
        .select('id,property_id,title,status,assigned_to')
        .eq('company_id', profile.company_id)
        .in('status', ['new','assigned','in_progress','waiting_for_parts']);
      if (requestResult.error) throw requestResult.error;
      openMaintenanceRequests = requestResult.data || [];
    }

    properties = (result.data || []).map(function (p) {
      return {
        ...p,
        occupancy_status: p.occupancy_status || 'Available',
        gallery_photos: [],
        cover_photo_url: null,
        card_photo_index: 0,
        _gallery_media: [],
        _gallery_loaded: false
      };
    });

    // Render database-backed data immediately. Image delivery must never block
    // the unit list, counters, filters, or status information.
    console.log('StayFlow Properties Loaded:', properties);
    renderProperties();

    var box = get('sf-page-notice');
    if (box) box.style.display = 'none';

    // Load only cover images in the background with bounded concurrency.
    loadPropertyCoverPhotos(properties).then(function () {
      renderProperties();
    }).catch(function (photoError) {
      console.warn('StayFlow cover photos are temporarily unavailable:', photoError);
    });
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
        var path = storageScopeValue(propertyId) + '/' + propertyId + '/' + storageFileName;
        var upload = await db.storage.from('property-media').upload(path, compressed.blob, {
          contentType: compressed.mime,
          upsert: false
        });
        if (upload.error) throw upload.error;
        uploadedPaths.push(path);
        records.push({
          property_id: propertyId,
          ...tenantFields(propertyId),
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

  async function signPropertyMediaWithLimit(mediaItems, concurrency) {
    var nextIndex = 0;
    var workers = [];
    var limit = Math.max(1, Math.min(Number(concurrency) || 3, 4));

    async function worker() {
      while (nextIndex < mediaItems.length) {
        var index = nextIndex++;
        var item = mediaItems[index];
        try {
          var result = await db.storage
            .from('property-media')
            .createSignedUrl(item.storage_path, 3600);
          if (!result.error && result.data && result.data.signedUrl) {
            item.signed_url = result.data.signedUrl;
          } else {
            item.signed_url = null;
            console.warn('StayFlow image URL unavailable:', item.id, result.error || 'No signed URL');
          }
        } catch (error) {
          item.signed_url = null;
          console.warn('StayFlow image URL request failed:', item.id, error);
        }
      }
    }

    for (var i = 0; i < Math.min(limit, mediaItems.length); i++) {
      workers.push(worker());
    }
    await Promise.all(workers);
    return mediaItems.filter(function(item) { return !!item.signed_url; });
  }

  async function loadPropertyCoverPhotos(propertyList) {
    if (!propertyList.length) return;

    try {
      var ids = propertyList.map(function(p) { return p.id; });
      var mediaResult = await db.from('property_media')
        .select('id,property_id,storage_path,display_order,is_cover')
        .eq(scopeField(), scopeValue())
        .in('property_id', ids)
        .order('display_order', {ascending:true});

      if (mediaResult.error) throw mediaResult.error;

      var media = mediaResult.data || [];
      propertyList.forEach(function(property) {
        var items = media.filter(function(item) {
          return String(item.property_id) === String(property.id);
        });
        items.sort(function(a,b) {
          if (a.is_cover !== b.is_cover) return a.is_cover ? -1 : 1;
          return (a.display_order || 0) - (b.display_order || 0);
        });
        property._gallery_media = items;
        property.gallery_photos = [];
        property._gallery_loaded = false;
      });

      // Only one cover image per unit is signed during initial page loading.
      var covers = [];
      propertyList.forEach(function(property) {
        if (property._gallery_media.length) covers.push(property._gallery_media[0]);
      });

      await signPropertyMediaWithLimit(covers, 3);

      propertyList.forEach(function(property) {
        var cover = property._gallery_media.length ? property._gallery_media[0] : null;
        if (cover && cover.signed_url) {
          property.cover_photo_url = cover.signed_url;
          property.gallery_photos = [cover];
        } else {
          property.cover_photo_url = null;
          property.gallery_photos = [];
        }
        property.card_photo_index = 0;
      });
    } catch (error) {
      // Storage or media-query failures are isolated from property data.
      console.warn('StayFlow cover photos could not be loaded:', error);
      propertyList.forEach(function(property) {
        property.cover_photo_url = null;
        property.gallery_photos = [];
      });
    }
  }


  var propertyFormBeds = [], propertyFormAmenities = [], existingPropertyPhotos = [], propertyFormPhotoUrls = [];
  var propertyFormInventory = [], propertyFormInventoryDeletedIds = [];
  function switchPropertyTab(tab) {
    root.querySelectorAll('[data-property-tab]').forEach(function(button) {
      var active=button.getAttribute('data-property-tab')===tab;
      button.classList.toggle('is-active',active);
      button.setAttribute('aria-selected',active?'true':'false');
    });
    ['overview','details','photos','beds','location','utilities','activity'].forEach(function(name) {
      var panel=get('sf-property-tab-'+name);
      if(panel){panel.hidden=name!==tab;panel.classList.toggle('is-active',name===tab);}
    });
  }
  function resetPropertyDetailFields(){
    ['sf-detail-bedrooms','sf-detail-bathrooms','sf-detail-area','sf-detail-floor','sf-detail-description','sf-detail-notes','sf-detail-country','sf-detail-city','sf-detail-district','sf-detail-address','sf-detail-building','sf-detail-latitude','sf-detail-longitude'].forEach(function(id){var n=get(id);if(n)n.value=['sf-detail-bedrooms','sf-detail-bathrooms'].includes(id)?'0':'';});
    propertyFormBeds=[];propertyFormAmenities=[];existingPropertyPhotos=[];propertyFormPhotoUrls=[];
    ['sf-utility-landline','sf-landline-bill-due','sf-landline-renewal','sf-utility-internet-type','sf-utility-internet-provider','sf-utility-internet-package','sf-utility-internet-speed','sf-internet-bill-due','sf-internet-renewal','sf-utility-electricity','sf-utility-water'].forEach(function(id){var n=get(id);if(n)n.value='';});
    propertyFormInventory=[];propertyFormInventoryDeletedIds=[];
    var activity=get('sf-property-activity');if(activity)activity.innerHTML='<span class="sf-photo-empty">Save the property to view its recorded activity.</span>';
    renderPropertyRecords([],[],[]);
    renderPropertyInventory();
  }
  function renderPropertyRecords(beds,amenities,photos){
    var bedBox=get('sf-beds-list'),amenityBox=get('sf-amenities-list');
    if(bedBox)bedBox.innerHTML=beds.length?beds.map(function(b,i){return '<div class="sf-detail-record"><span><strong>'+escapeHTML(b.bed_type)+'</strong> × '+b.quantity+(b.notes?' · '+escapeHTML(b.notes):'')+'</span><button type="button" data-remove-form-bed="'+(b.id||i)+'">Remove</button></div>';}).join(''):'<span class="sf-photo-empty">No beds added yet.</span>';
    if(amenityBox)amenityBox.innerHTML=amenities.length?amenities.map(function(a,i){return '<div class="sf-detail-record"><span><strong>'+escapeHTML(a.amenity_name)+'</strong> · '+escapeHTML(a.category)+(a.notes?' · '+escapeHTML(a.notes):'')+'</span><button type="button" data-remove-form-amenity="'+(a.id||i)+'">Remove</button></div>';}).join(''):'<span class="sf-photo-empty">No amenities added yet.</span>';
  }
  function renderPropertyInventory(){
    var box=get('sf-inventory-list');if(!box)return;
    var categories=['Furniture','Appliances','Kitchenware','Electronics','Bedding & Linens','Bathroom Items','Other'];
    var conditions=['New','Good','Fair','Needs Replacement'];
    box.innerHTML=propertyFormInventory.length?propertyFormInventory.map(function(item,index){
      return '<div class="sf-inventory-row" data-inventory-row="'+index+'">'+
        '<div class="sf-inventory-fields">'+
        '<label>Item<input type="text" data-inventory-field="item_name" data-index="'+index+'" value="'+escapeHTML(item.item_name)+'"></label>'+
        '<label>Category<select data-inventory-field="category" data-index="'+index+'">'+categories.map(function(v){return '<option'+(item.category===v?' selected':'')+'>'+escapeHTML(v)+'</option>';}).join('')+'</select></label>'+
        '<label>Qty<input type="number" min="1" data-inventory-field="quantity" data-index="'+index+'" value="'+Number(item.quantity||1)+'"></label>'+
        '<label>Condition<select data-inventory-field="item_condition" data-index="'+index+'">'+conditions.map(function(v){return '<option'+(item.item_condition===v?' selected':'')+'>'+escapeHTML(v)+'</option>';}).join('')+'</select></label>'+
        '<label class="sf-inventory-notes">Internal Notes<input type="text" data-inventory-field="notes" data-index="'+index+'" value="'+escapeHTML(item.notes||'')+'"></label>'+
        '<label class="sf-inventory-guest"><input type="checkbox" data-inventory-field="guest_visible" data-index="'+index+'" '+(item.guest_visible!==false?'checked':'')+'> Show item to guest after confirmed booking</label>'+
        '</div><button type="button" data-remove-inventory="'+index+'">Remove</button></div>';
    }).join(''):'<span class="sf-photo-empty">No inventory items added yet.</span>';
  }
  async function loadPropertyFormDetails(id){
    resetPropertyDetailFields();
    var results=await Promise.all([
      db.from('property_details').select('*').eq('property_id',id).eq(scopeField(),scopeValue()).maybeSingle(),
      db.from('property_locations').select('*').eq('property_id',id).eq(scopeField(),scopeValue()).maybeSingle(),
      db.from('property_beds').select('*').eq('property_id',id).eq(scopeField(),scopeValue()).order('created_at'),
      db.from('property_amenities').select('*').eq('property_id',id).eq(scopeField(),scopeValue()).order('category'),
      db.from('property_media').select('*').eq('property_id',id).eq(scopeField(),scopeValue()).order('display_order'),
      db.from('property_utilities').select('*').eq('property_id',id).eq(scopeField(),scopeValue()).maybeSingle(),
      db.from('property_inventory').select('*').eq('property_id',id).eq(scopeField(),scopeValue()).order('category').order('item_name')
    ]);
    results.forEach(function(r){if(r.error)throw r.error;});
    var d=results[0].data||{},l=results[1].data||{};
    [['sf-detail-bedrooms',d.bedrooms],['sf-detail-bathrooms',d.bathrooms],['sf-detail-area',d.area_sqm],['sf-detail-floor',d.floor_number],['sf-detail-description',d.description],['sf-detail-notes',d.internal_notes],['sf-detail-country',l.country],['sf-detail-city',l.city],['sf-detail-district',l.district],['sf-detail-address',l.full_address],['sf-detail-building',l.building_details],['sf-detail-latitude',l.latitude],['sf-detail-longitude',l.longitude]].forEach(function(pair){var n=get(pair[0]);if(n)n.value=pair[1]==null?(['sf-detail-bedrooms','sf-detail-bathrooms'].includes(pair[0])?'0':''):pair[1];});
    propertyFormBeds=results[2].data||[];propertyFormAmenities=results[3].data||[];existingPropertyPhotos=results[4].data||[];
    var u=results[5].data||{};
    [['sf-utility-landline',u.landline_number],['sf-landline-bill-due',u.landline_bill_due_date],['sf-landline-renewal',u.landline_renewal_date],['sf-utility-internet-type',u.internet_connection_type],['sf-utility-internet-provider',u.internet_provider],['sf-utility-internet-package',u.internet_package_name],['sf-utility-internet-speed',u.internet_speed],['sf-internet-bill-due',u.internet_bill_due_date],['sf-internet-renewal',u.internet_renewal_date],['sf-utility-electricity',u.electricity_charging_method],['sf-utility-water',u.water_charging_method]].forEach(function(pair){var n=get(pair[0]);if(n)n.value=pair[1]||'';});
    propertyFormInventory=results[6].data||[];propertyFormInventoryDeletedIds=[];
    await Promise.all(existingPropertyPhotos.map(async function(m){var signed=await db.storage.from('property-media').createSignedUrl(m.storage_path,3600);if(!signed.error)m.signed_url=signed.data.signedUrl;}));
    renderPropertyRecords(propertyFormBeds,propertyFormAmenities,existingPropertyPhotos);
    renderExistingPropertyPhotos(existingPropertyPhotos);
    renderPropertyInventory();
    if (!isIndividual) await loadPropertyFormActivity(id);
  }
  function renderExistingPropertyPhotos(items){
    var box=get('sf-existing-photos');if(!box)return;
    box.innerHTML=items.length?items.map(function(m,i){return '<div class="sf-existing-photo"><img src="'+escapeHTML(m.signed_url||'')+'" alt="Property photo"><small>'+(m.is_cover?'Cover Photo':'Photo '+(i+1))+'</small><div><button type="button" data-existing-cover="'+m.id+'" '+(m.is_cover?'disabled':'')+'>Cover</button><button type="button" data-existing-up="'+m.id+'" '+(i===0?'disabled':'')+'>↑</button><button type="button" data-existing-down="'+m.id+'" '+(i===items.length-1?'disabled':'')+'>↓</button><button type="button" data-existing-delete="'+m.id+'">Delete</button></div></div>';}).join(''):'<span class="sf-photo-empty">No saved photos yet.</span>';
  }
  async function loadPropertyFormActivity(id){
    var box=get('sf-property-activity');if(!box || isIndividual)return;
    var r=await db.from('property_status_audit_logs').select('status_type,old_value,new_value,change_source,created_at').eq('property_id',id).eq(scopeField(),scopeValue()).order('created_at',{ascending:false}).limit(30);
    if(r.error)throw r.error;
    var m=await db.from('maintenance_requests').select('title,status,created_at').eq('property_id',id).eq(scopeField(),scopeValue()).order('created_at',{ascending:false}).limit(20);
    if(m.error)throw m.error;
    var events=(r.data||[]).map(function(x){return {date:x.created_at,title:x.status_type.replace(/_/g,' ')+': '+x.old_value+' → '+x.new_value,source:x.change_source};}).concat((m.data||[]).map(function(x){return {date:x.created_at,title:'Maintenance: '+x.title+' · '+x.status};}));
    events.sort(function(a,b){return new Date(b.date)-new Date(a.date);});
    box.innerHTML=events.length?events.map(function(x){return '<div class="sf-property-activity-item"><strong>'+escapeHTML(x.title)+'</strong><br><small>'+new Date(x.date).toLocaleString()+(x.source?' · '+escapeHTML(x.source):'')+'</small></div>';}).join(''):'<span class="sf-photo-empty">No recorded activity yet.</span>';
  }
  async function savePropertyDetails(id){
    var detail={property_id:id,...tenantFields(),bedrooms:Number(get('sf-detail-bedrooms').value||0),bathrooms:Number(get('sf-detail-bathrooms').value||0),area_sqm:get('sf-detail-area').value===''?null:Number(get('sf-detail-area').value),floor_number:get('sf-detail-floor').value===''?null:Number(get('sf-detail-floor').value),description:get('sf-detail-description').value.trim()||null,internal_notes:get('sf-detail-notes').value.trim()||null};
    var r=await db.from('property_details').upsert(detail,{onConflict:isIndividual?'property_id,billing_account_id':'property_id,company_id'});if(r.error)throw r.error;
    var loc={property_id:id,...tenantFields(),country:get('sf-detail-country').value.trim()||null,city:get('sf-detail-city').value.trim()||null,district:get('sf-detail-district').value.trim()||null,full_address:get('sf-detail-address').value.trim()||null,building_details:get('sf-detail-building').value.trim()||null,latitude:get('sf-detail-latitude').value===''?null:Number(get('sf-detail-latitude').value),longitude:get('sf-detail-longitude').value===''?null:Number(get('sf-detail-longitude').value)};
    r=await db.from('property_locations').upsert(loc,{onConflict:isIndividual?'property_id,billing_account_id':'property_id,company_id'});if(r.error)throw r.error;
    for(var bi=0;bi<propertyFormBeds.length;bi++){
      var b=propertyFormBeds[bi],bedPayload={property_id:id,...tenantFields(),bed_type:b.bed_type,quantity:b.quantity,notes:b.notes||null};
      r=b.id?await db.from('property_beds').update(bedPayload).eq('id',b.id).eq('property_id',id).eq(scopeField(),scopeValue()):await db.from('property_beds').upsert(bedPayload,{onConflict:isIndividual?'property_id,billing_account_id,bed_type':'property_id,company_id,bed_type'});
      if(r.error)throw r.error;
    }
    for(var ai=0;ai<propertyFormAmenities.length;ai++){
      var a=propertyFormAmenities[ai],amenityPayload={property_id:id,...tenantFields(),category:a.category,amenity_name:a.amenity_name,notes:a.notes||null};
      r=a.id?await db.from('property_amenities').update(amenityPayload).eq('id',a.id).eq('property_id',id).eq(scopeField(),scopeValue()):await db.from('property_amenities').insert(amenityPayload);
      if(r.error)throw r.error;
    }
    var utilitiesPayload={property_id:id,...tenantFields(),landline_number:get('sf-utility-landline').value.trim()||null,landline_bill_due_date:get('sf-landline-bill-due').value||null,landline_renewal_date:get('sf-landline-renewal').value||null,internet_bill_due_date:get('sf-internet-bill-due').value||null,internet_renewal_date:get('sf-internet-renewal').value||null,internet_connection_type:get('sf-utility-internet-type').value||null,internet_provider:get('sf-utility-internet-provider').value.trim()||null,internet_package_name:get('sf-utility-internet-package').value.trim()||null,internet_speed:get('sf-utility-internet-speed').value.trim()||null,electricity_charging_method:get('sf-utility-electricity').value||null,water_charging_method:get('sf-utility-water').value||null};
    r=await db.from('property_utilities').upsert(utilitiesPayload,{onConflict:isIndividual?'property_id,billing_account_id':'property_id,company_id'});if(r.error)throw r.error;
    for(var di=0;di<propertyFormInventoryDeletedIds.length;di++){
      r=await db.from('property_inventory').delete().eq('id',propertyFormInventoryDeletedIds[di]).eq('property_id',id).eq(scopeField(),scopeValue());
      if(r.error)throw r.error;
    }
    for(var ii=0;ii<propertyFormInventory.length;ii++){
      var item=propertyFormInventory[ii];
      var inventoryPayload={property_id:id,...tenantFields(),item_name:item.item_name.trim(),category:item.category,quantity:Number(item.quantity),item_condition:item.item_condition,notes:item.notes||null,guest_visible:item.guest_visible!==false};
      r=item.id?await db.from('property_inventory').update(inventoryPayload).eq('id',item.id).eq('property_id',id).eq(scopeField(),scopeValue()):await db.from('property_inventory').insert(inventoryPayload);
      if(r.error)throw r.error;
    }
    propertyFormInventoryDeletedIds=[];
  }
  async function uploadAdditionalPropertyPhotos(id){
    if(!selectedPropertyPhotos.length)return;
    var count=existingPropertyPhotos.length+selectedPropertyPhotos.length;if(count>30)throw new Error('A property can have a maximum of 30 photos.');
    var start=existingPropertyPhotos.reduce(function(max,m){return Math.max(max,m.display_order||0);},-1)+1;
    var uploaded=[],records=[];
    try{
      for(var i=0;i<selectedPropertyPhotos.length;i++){
        var original=selectedPropertyPhotos[i],compressed=await compressPropertyImage(original),ext=compressed.mime==='image/webp'?'webp':'jpg';
        var token=window.crypto&&window.crypto.randomUUID?window.crypto.randomUUID():Date.now().toString(36)+Math.random().toString(36).slice(2);
        var safe=original.name.replace(/\\.[^.]+$/,'').replace(/[^a-zA-Z0-9_-]+/g,'-').slice(0,50)||'photo';
        var fileName=token+'-'+safe+'.'+ext,path=storageScopeValue(id)+'/'+id+'/'+fileName;
        var up=await db.storage.from('property-media').upload(path,compressed.blob,{contentType:compressed.mime,upsert:false});if(up.error)throw up.error;
        uploaded.push(path);records.push({property_id:id,...tenantFields(),storage_path:path,file_name:fileName,mime_type:compressed.mime,file_size:compressed.blob.size,display_order:start+i,is_cover:!existingPropertyPhotos.some(function(m){return m.is_cover;})&&i===0,uploaded_by:profile.id});
      }
      var ins=await db.from('property_media').insert(records);if(ins.error)throw ins.error;
    }catch(e){if(uploaded.length)await db.storage.from('property-media').remove(uploaded);throw e;}
  }
  async function mutateExistingPhoto(id,action){
    var item=existingPropertyPhotos.find(function(m){return String(m.id)===String(id);});if(!item)return;
    if(action==='delete'){
      if(!confirm('Delete this photo permanently?'))return;
      var rm=await db.storage.from('property-media').remove([item.storage_path]);if(rm.error)throw rm.error;
      var del=await db.from('property_media').delete().eq('id',id).eq(scopeField(),scopeValue());if(del.error)throw del.error;
      if(item.is_cover){var next=existingPropertyPhotos.find(function(m){return m.id!==id;});if(next){var cv=await db.from('property_media').update({is_cover:true}).eq('id',next.id).eq(scopeField(),scopeValue());if(cv.error)throw cv.error;}}
    }else if(action==='cover'){
      var old=existingPropertyPhotos.find(function(m){return m.is_cover;});if(old){var off=await db.from('property_media').update({is_cover:false}).eq('id',old.id).eq(scopeField(),scopeValue());if(off.error)throw off.error;}
      var on=await db.from('property_media').update({is_cover:true}).eq('id',id).eq(scopeField(),scopeValue());if(on.error)throw on.error;
    }else{
      var ordered=existingPropertyPhotos.slice().sort(function(a,b){return a.display_order-b.display_order;}),i=ordered.findIndex(function(m){return m.id===id;}),j=i+(action==='up'?-1:1);if(j<0||j>=ordered.length)return;
      var a=ordered[i],b=ordered[j],tmp=999999;
      var t=await db.from('property_media').update({display_order:tmp}).eq('id',a.id);if(t.error)throw t.error;
      t=await db.from('property_media').update({display_order:a.display_order}).eq('id',b.id);if(t.error)throw t.error;
      t=await db.from('property_media').update({display_order:b.display_order}).eq('id',a.id);if(t.error)throw t.error;
    }
    await loadPropertyFormDetails(editingId);
  }
  function resetForm() {
    var form = get('sf-property-form');

    if (form) form.reset();
    ['sf-name','sf-type','sf-location','sf-group','sf-building','sf-apartment'].forEach(function(id){var field=get(id);if(field)field.value='';});

    editingId = null;
    isSaving = false;

    var title = root.querySelector(
      '#sf-add-modal .sf-modal-header h2'
    );

    if (title) title.textContent = 'Add New Property';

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
    resetPropertyDetailFields();
    switchPropertyTab('overview');
    renderExistingPropertyPhotos([]);
    renderPropertyRecords([], [], []);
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

    if (!p) {
      notice('This property could not be found. Refresh the page and try again.', 'error');
      return;
    }

    editingId = id;
    isSaving = false;

    // Populate the fields available in the property list immediately.
    get('sf-name').value = p.property_name || '';
    get('sf-type').value = p.property_type || '';
    get('sf-location').value = p.location || '';
    get('sf-group').value = p.property_group || '';
    get('sf-building').value = p.building || '';
    get('sf-apartment').value = p.apartment || '';
    get('sf-status').value = p.status || 'Active';
    get('sf-operating-model').value = p.operating_model || 'Unclassified';

    selectedPropertyPhotos = [];
    var photoInput = get('sf-property-photos');
    if (photoInput) { photoInput.value = ''; photoInput.disabled = false; }

    var title = root.querySelector('#sf-add-modal .sf-modal-header h2');
    if (title) title.textContent = 'Edit Property';
    if (saveButton) {
      saveButton.textContent = 'Loading property…';
      saveButton.disabled = true;
    }

    var box = get('sf-notice');
    if (box) {
      box.textContent = 'Loading property details…';
      box.className = 'sf-notice';
      box.style.display = 'block';
    }

    // Open first so a slow or failing detail query never makes Edit look unresponsive.
    switchPropertyTab('overview');
    get('sf-add-modal').classList.add('open');

    try {
      await loadPropertyFormDetails(id);
      if (editingId !== id) return;
      if (saveButton) {
        saveButton.textContent = 'Save Changes';
        saveButton.disabled = false;
      }
      if (box) box.style.display = 'none';
    } catch (error) {
      console.error('StayFlow property edit loading error:', error);
      if (editingId !== id) return;
      if (saveButton) {
        saveButton.textContent = 'Details failed to load';
        saveButton.disabled = true;
      }
      notice(
        'The property opened, but its additional details could not be loaded. No changes can be saved until this is resolved. ' +
        (error && error.message ? error.message : 'Please refresh and try again.'),
        'error',
        'sf-notice'
      );
    }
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
        .eq(scopeField(), scopeValue());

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
      .eq(scopeField(), scopeValue())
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

    if (profile.role !== 'owner' && profile.role !== 'admin') {
      notice(
        'Only the account owner or an authorized admin can manage calendar settings.',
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
        company_id: isIndividual ? null : profile.company_id,
        billing_account_id: isIndividual ? billingAccountId : null,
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
        'Found: ' + (data.events_found || 0) +
        ' | Imported: ' + (data.reservations_created || 0) +
        ' | Updated: ' + (data.reservations_updated || 0) +
        ' | Cancelled: ' + (data.reservations_cancelled || 0) +
        ' | Duplicates skipped: ' + (data.duplicates_skipped || 0) +
        ' | Conflicts: ' + (data.conflicts_count || 0);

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

    if (!db || !profile || (!isIndividual && !profile.company_id) || (isIndividual && !billingAccountId)) {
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
      ...propertyTenantFields(),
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

    if (isIndividual && !editingId && status.value === 'Active' &&
        properties.filter(function (item) { return String(item.status || '').toLowerCase() === 'active'; }).length >= individualUnitCapacity) {
      notice('You have reached your subscribed active-property capacity. Upgrade your plan or deactivate another property to add an active one.', 'error', 'sf-notice');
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
    var savedPropertyId = editingId;

    try {
      var result;

      var createdPropertyId = null;
      if (wasEditing) {
        result = await db
          .from('properties')
          .update(property)
          .eq('id', editingId)
          .eq(scopeField(), scopeValue());
      } else {
        result = await db
          .from('properties')
          .insert(property)
          .select('id')
          .single();
        if (!result.error) { createdPropertyId = result.data.id; savedPropertyId = createdPropertyId; }
      }

      if (result.error) throw result.error;

      await savePropertyDetails(savedPropertyId);
      await uploadAdditionalPropertyPhotos(savedPropertyId);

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

  root.querySelectorAll('[data-property-tab]').forEach(function(button){button.addEventListener('click',function(){switchPropertyTab(button.getAttribute('data-property-tab'));});});
  function bindDetailAction(id,fn){var b=get(id);if(b)b.addEventListener('click',function(){try{fn();}catch(e){notice(e.message,'error','sf-notice');}});}
  bindDetailAction('sf-add-bed',function(){var type=get('sf-bed-type').value,qty=Number(get('sf-bed-quantity').value),notes=get('sf-bed-notes').value.trim();if(!qty||qty<1)throw new Error('Enter a valid bed quantity.');var existing=propertyFormBeds.find(function(x){return x.bed_type===type;});if(existing){existing.quantity=qty;existing.notes=notes;}else propertyFormBeds.push({bed_type:type,quantity:qty,notes:notes});get('sf-bed-notes').value='';renderPropertyRecords(propertyFormBeds,propertyFormAmenities,existingPropertyPhotos);});
  bindDetailAction('sf-add-amenity',function(){var name=get('sf-amenity-name').value.trim();if(!name)throw new Error('Enter an amenity name.');propertyFormAmenities.push({category:get('sf-amenity-category').value,amenity_name:name,notes:get('sf-amenity-notes').value.trim()});get('sf-amenity-name').value='';get('sf-amenity-notes').value='';renderPropertyRecords(propertyFormBeds,propertyFormAmenities,existingPropertyPhotos);});
  bindDetailAction('sf-add-inventory',function(){var name=get('sf-inventory-name').value.trim(),qty=Number(get('sf-inventory-quantity').value||1);if(!name)throw new Error('Enter an inventory item name.');if(!Number.isInteger(qty)||qty<1)throw new Error('Enter a valid inventory quantity.');propertyFormInventory.push({item_name:name,category:get('sf-inventory-category').value,quantity:qty,item_condition:get('sf-inventory-condition').value,notes:get('sf-inventory-notes').value.trim(),guest_visible:true});get('sf-inventory-name').value='';get('sf-inventory-quantity').value='1';get('sf-inventory-notes').value='';renderPropertyInventory();});
  root.addEventListener('change',function(event){var field=event.target.closest('[data-inventory-field]');if(!field)return;var index=Number(field.getAttribute('data-index')),key=field.getAttribute('data-inventory-field');if(!propertyFormInventory[index])return;propertyFormInventory[index][key]=key==='guest_visible'?field.checked:(key==='quantity'?Number(field.value):field.value);});
  root.addEventListener('click',function(event){var b=event.target.closest('button');if(!b)return;if(b.dataset.removeInventory!==undefined){var index=Number(b.dataset.removeInventory),removed=propertyFormInventory[index];if(removed&&removed.id)propertyFormInventoryDeletedIds.push(removed.id);propertyFormInventory.splice(index,1);renderPropertyInventory();return;}if(b.dataset.removeFormBed!==undefined){var bedIndex=Number(b.dataset.removeFormBed),bed=propertyFormBeds[bedIndex];if(bed&&bed.id){db.from('property_beds').delete().eq('id',bed.id).eq('property_id',editingId).eq(scopeField(),scopeValue()).then(function(r){if(r.error)throw r.error;propertyFormBeds.splice(bedIndex,1);renderPropertyRecords(propertyFormBeds,propertyFormAmenities,existingPropertyPhotos);}).catch(function(e){notice(e.message,'error','sf-notice');});}else{propertyFormBeds.splice(bedIndex,1);renderPropertyRecords(propertyFormBeds,propertyFormAmenities,existingPropertyPhotos);}}if(b.dataset.removeFormAmenity!==undefined){var amenityIndex=Number(b.dataset.removeFormAmenity),amenity=propertyFormAmenities[amenityIndex];if(amenity&&amenity.id){db.from('property_amenities').delete().eq('id',amenity.id).eq('property_id',editingId).eq(scopeField(),scopeValue()).then(function(r){if(r.error)throw r.error;propertyFormAmenities.splice(amenityIndex,1);renderPropertyRecords(propertyFormBeds,propertyFormAmenities,existingPropertyPhotos);}).catch(function(e){notice(e.message,'error','sf-notice');});}else{propertyFormAmenities.splice(amenityIndex,1);renderPropertyRecords(propertyFormBeds,propertyFormAmenities,existingPropertyPhotos);}}var photoAction=b.dataset.existingCover?'cover':b.dataset.existingUp?'up':b.dataset.existingDown?'down':b.dataset.existingDelete?'delete':null;var photoId=b.dataset.existingCover||b.dataset.existingUp||b.dataset.existingDown||b.dataset.existingDelete;if(photoAction&&photoId)mutateExistingPhoto(photoId,photoAction).catch(function(e){notice(e.message,'error','sf-notice');});});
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

  function openPublishHomesModal(propertyId) {
    var property=properties.find(function(p){return String(p.id)===String(propertyId);});
    if(!property){notice('Property not found.','error');return;}
    if(property.status!=='Active'){notice('Only Active properties can be published to Homes.','error');return;}
    var modal=get('sf-publish-homes-modal');
    if(!modal){notice('Publish form is unavailable. Refresh the page.','error');return;}
    get('sf-publish-property-name').textContent=property.property_name;
    get('sf-publish-property-preview-title').textContent=property.property_name;
    get('sf-publish-property-preview-details').textContent=[property.property_type,property.building?'Building '+property.building:'',property.apartment?'Unit '+property.apartment:'',property.location].filter(Boolean).join(' · ') || 'Property details from Properties';
    get('sf-publish-property-reference').textContent=property.id?'Property ID: '+String(property.id).slice(0,8):'';
    get('sf-publish-listing-title').value='';
    get('sf-publish-title-count').textContent='0';
    get('sf-publish-notice').style.display='none';
    get('sf-publish-nightly').value='';
    get('sf-publish-weekend').value='';
    get('sf-publish-cleaning').value='0';
    get('sf-publish-currency').value='EGP';
    get('sf-publish-min-nights').value='1';
    get('sf-publish-max-nights').value='365';
    get('sf-publish-booking-mode').value='instant';
    modal.classList.add('open');
    modal.setAttribute('aria-hidden','false');
    modal.setAttribute('aria-modal','true');
    get('sf-publish-listing-title').focus();
    modal.dataset.propertyId=property.id;
  }

  function closePublishHomesModal(){
    var modal=get('sf-publish-homes-modal');
    if(modal){
      modal.classList.remove('open');
      modal.setAttribute('aria-hidden','true');
      modal.removeAttribute('aria-modal');
    }
  }

  async function submitPublishHomes(){
    var modal=get('sf-publish-homes-modal');
    var button=get('sf-publish-submit');
    var listingTitle=get('sf-publish-listing-title').value.trim();
    var nightly=Number(get('sf-publish-nightly').value);
    var weekendValue=get('sf-publish-weekend').value.trim();
    var weekend=weekendValue===''?null:Number(weekendValue);
    var cleaning=Number(get('sf-publish-cleaning').value||0);
    var minNights=Number(get('sf-publish-min-nights').value||1);
    var maxNights=Number(get('sf-publish-max-nights').value||365);
    if(!listingTitle){notice('Enter a listing title for Homes.','error','sf-publish-notice');get('sf-publish-listing-title').focus();return;}
    if(listingTitle.length>100){notice('Listing title must be 100 characters or fewer.','error','sf-publish-notice');return;}
    if(!Number.isFinite(nightly)||nightly<=0){notice('Enter a valid nightly price.','error','sf-publish-notice');return;}
    if(weekend!==null&&(!Number.isFinite(weekend)||weekend<0)){notice('Enter a valid weekend price.','error','sf-publish-notice');return;}
    if(!Number.isFinite(cleaning)||cleaning<0||minNights<1||maxNights<minNights){notice('Check the cleaning fee and minimum/maximum nights.','error','sf-publish-notice');return;}
    button.disabled=true;button.textContent='Submitting…';
    try{
      var result=await db.rpc(
        isIndividual ? 'hv_publish_individual_property_to_homes' : 'hv_publish_company_property_to_homes',
        {
          p_property_id:modal.dataset.propertyId,
          p_nightly_price:nightly,
          p_currency:get('sf-publish-currency').value,
          p_weekend_price:weekend,
          p_cleaning_fee:cleaning,
          p_minimum_nights:minNights,
          p_maximum_nights:maxNights,
          p_booking_mode:get('sf-publish-booking-mode').value,
          p_listing_title:listingTitle
        }
      );
      if(result.error)throw result.error;
      var status=result.data&&result.data.publication_status;
      closePublishHomesModal();
      notice(status==='published'?'Listing is already approved and has been republished on Homes.':'Listing submitted successfully and is now Pending Review.','success');
    }catch(error){
      notice(error.message||'Could not publish property to Homes.','error','sf-publish-notice');
    }finally{button.disabled=false;button.textContent='Submit to Homes';}
  }

  var publishClose=get('sf-publish-close'),publishCancel=get('sf-publish-cancel'),publishSubmit=get('sf-publish-submit');
  var publishTitleInput=get('sf-publish-listing-title'),publishTitleCount=get('sf-publish-title-count');
  if(publishTitleInput&&publishTitleCount)publishTitleInput.addEventListener('input',function(){publishTitleCount.textContent=String(publishTitleInput.value.length);});
  if(publishClose)publishClose.addEventListener('click',closePublishHomesModal);
  if(publishCancel)publishCancel.addEventListener('click',closePublishHomesModal);
  if(publishSubmit)publishSubmit.addEventListener('click',submitPublishHomes);

  function ensureBookingLinkModal() {
    var existing=get('sf-direct-booking-link-modal');
    if(existing)return existing;
    var modal=document.createElement('div');
    modal.id='sf-direct-booking-link-modal';
    modal.className='sf-booking-link-overlay';
    modal.setAttribute('aria-hidden','true');
    modal.innerHTML='<section class="sf-booking-link-dialog" role="dialog" aria-modal="true" aria-labelledby="sf-booking-link-title">'+
      '<header><div><small>DIRECT BOOKING · SAAS</small><h2 id="sf-booking-link-title">Generate Booking Link</h2><p id="sf-booking-link-property"></p></div><button type="button" data-booking-link-close aria-label="Close">×</button></header>'+
      '<div class="sf-booking-link-body"><div class="sf-booking-link-info"><strong>Set booking price and terms</strong><span>The guest pays in advance and uploads a transfer receipt. Dates are held only after request submission.</span></div>'+
      '<div class="sf-booking-link-fields">'+
      '<label>Currency<select id="sf-booking-currency"><option value="EGP">EGP</option><option value="USD">USD</option><option value="EUR">EUR</option><option value="SAR">SAR</option><option value="AED">AED</option><option value="GBP">GBP</option></select></label>'+
      '<label>Nightly rate *<input id="sf-booking-nightly" type="number" min="0.01" step="0.01" placeholder="0.00"></label>'+
      '<label>Cleaning fee<input id="sf-booking-cleaning" type="number" min="0" step="0.01" value="0"></label>'+
      '<label>Discount<input id="sf-booking-discount" type="number" min="0" step="0.01" value="0"></label>'+
      '<label>Security deposit<input id="sf-booking-deposit" type="number" min="0" step="0.01" value="0"></label>'+
      '<label>Link validity<select id="sf-booking-validity"><option value="48">48 hours (default)</option><option value="24">24 hours</option><option value="72">72 hours</option><option value="168">7 days</option></select></label>'+ '<label style="grid-column:1/-1">Cancellation Policy<textarea id="sf-booking-cancellation" rows="3"></textarea></label>'+ '<label style="grid-column:1/-1">Booking Terms<textarea id="sf-booking-terms" rows="3"></textarea></label>'+
      '</div><div class="sf-booking-link-note"><strong>Payment terms</strong><p>Guest pays the accommodation, cleaning fee and any security deposit in advance by bank transfer. The guest uploads the transfer receipt. A submitted request holds the dates for up to 12 hours while your team verifies payment.</p></div>'+
      '<div class="sf-booking-link-result" id="sf-booking-link-result" hidden></div></div>'+
      '<footer><button type="button" class="sf-booking-link-cancel" data-booking-link-close>Cancel</button><button type="button" class="sf-booking-link-create">Create Booking Link</button></footer></section>';
    root.appendChild(modal);
    var createButton=modal.querySelector('.sf-booking-link-create');
    if(createButton){
      createButton.addEventListener('click',function(e){
        e.preventDefault();
        e.stopPropagation();
        createDirectBookingLink();
      });
    }
    modal.addEventListener('click',function(e){
      var target=e.target&&e.target.nodeType===1?e.target:e.target.parentElement;
      if(target&&target.closest('[data-booking-link-close]')){closeBookingLinkModal();return;}
      if(e.target===modal)closeBookingLinkModal();
    });
    return modal;
  }
  function openBookingLinkModal(propertyId){
    var property=properties.find(function(p){return String(p.id)===String(propertyId);});
    if(!property){notice('Property not found.','error');return;}
    if(property.status!=='Active'){notice('Only Active properties can receive booking links.','error');return;}
    var modal=ensureBookingLinkModal();
    modal.dataset.propertyId=property.id;
    get('sf-booking-link-property').textContent=[property.property_name,property.property_type,property.location].filter(Boolean).join(' · ');
    ['sf-booking-nightly','sf-booking-cleaning','sf-booking-discount','sf-booking-deposit'].forEach(function(id){var el=get(id);if(el)el.value=id==='sf-booking-cleaning'||id==='sf-booking-discount'||id==='sf-booking-deposit'?'0':'';});
    get('sf-booking-currency').value='EGP';
    get('sf-booking-validity').value='48';
    modal.classList.add('is-open');
    modal.setAttribute('aria-hidden','false');
    get('sf-booking-nightly').focus();
  }
  function closeBookingLinkModal(){
    var modal=get('sf-direct-booking-link-modal');
    if(modal){modal.classList.remove('is-open');modal.setAttribute('aria-hidden','true');}
  }

  async function createDirectBookingLink(){
    var modal=get('sf-direct-booking-link-modal'),button=modal&&modal.querySelector('.sf-booking-link-create'),box=get('sf-booking-link-result');
    if(!modal||modal.dataset.creating==='1')return;
    var property=properties.find(function(p){return String(p.id)===String(modal.dataset.propertyId);});
    var nightly=Number(get('sf-booking-nightly').value),cleaning=Number(get('sf-booking-cleaning').value||0),discount=Number(get('sf-booking-discount').value||0),deposit=Number(get('sf-booking-deposit').value||0),validity=Number(get('sf-booking-validity').value||48);
    var cancellation=get('sf-booking-cancellation').value.trim(),terms=get('sf-booking-terms').value.trim();
    if(!property||property.status!=='Active'||!Number.isFinite(nightly)||nightly<=0||![cleaning,discount,deposit].every(function(v){return Number.isFinite(v)&&v>=0;})||discount>nightly*365||![24,48,72,168].includes(validity)||!cancellation||!terms){
      box.hidden=false;
      box.textContent='Please complete the required fields: nightly rate, cancellation policy and booking terms. Check that all amounts are valid.';
      return;
    }
    modal.dataset.creating='1';button.disabled=true;button.textContent='Creating…';
    box.hidden=false;box.textContent='Checking permissions and creating your secure booking link…';
    try{
      var result=await db.rpc('sf_create_direct_booking_link',{p_property_id:property.id,p_currency:get('sf-booking-currency').value,p_nightly_rate:nightly,p_cleaning_fee:cleaning,p_discount_amount:discount,p_security_deposit:deposit,p_expiry_hours:validity,p_cancellation_policy_snapshot:{policy:cancellation},p_terms_snapshot:{terms:terms}});
      if(result.error)throw result.error;
      var data=result.data||{};if(!data.url||!data.token||!data.id)throw new Error('Secure booking URL was not returned.');
      box.innerHTML='<strong>Booking link created</strong><p>Expires '+escapeHTML(new Date(data.expires_at).toLocaleString())+'</p><div class="sf-booking-link-copy-row"><input readonly value="'+escapeHTML(data.url)+'"><button type="button" data-copy-link>Copy Link</button></div>';
      box.hidden=false;box.querySelector('[data-copy-link]').addEventListener('click',function(){var input=box.querySelector('input');input.select();if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(data.url).then(function(){this.textContent='Copied';}.bind(this));else document.execCommand('copy');});
      button.textContent='Create Another Link';notice('Direct Booking link created successfully.','success');
    }catch(error){
      box.hidden=false;
      box.textContent='Could not create booking link: '+(error.message||'Unknown error');
      button.textContent='Create Booking Link';
    }
    finally{button.disabled=false;modal.dataset.creating='0';}
  }


  if (root) {
    root.addEventListener('click', function (event) {
      var button = event.target.closest(
        'button[data-action]'
      );

      if (!button) return;

      var id = button.getAttribute('data-id');
      var action = button.getAttribute('data-action');

      if (action === 'generate-booking-link') { openBookingLinkModal(id); return; }

      if (action === 'open-requests') {
        var unitOpen = openMaintenanceRequests.filter(function(request) { return request.property_id === id; });
        window.alert(unitOpen.map(function(request, index) {
          return (index + 1) + '. ' + request.title + ' — ' + request.status.replace(/_/g, ' ');
        }).join('\n') || 'No Open Request');
        return;
      }

      if (action === 'manage-status') {
        managePropertyStatus(id);
        return;
      }

      if (action === 'publish-homes') {
        openPublishHomesModal(id);
        return;
      }


      
if (action === 'edit') {
  editProperty(id).catch(function(error) {
    console.error('StayFlow Edit Property click error:', error);
    notice('Could not open property editor: ' + (error && error.message ? error.message : 'Unknown error'), 'error');
  });
  return;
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


  var activeGallery = null;
  async function showPropertyGallery(propertyId) {
    var property = properties.find(function(p){return String(p.id)===String(propertyId);});
    if (!property || !property._gallery_media || !property._gallery_media.length) return;

    var overlay = root.querySelector('.sf-property-gallery-overlay');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.className = 'sf-property-gallery-overlay';
      overlay.innerHTML = '<div class="sf-property-gallery-dialog" role="dialog" aria-modal="true" aria-label="Property photo gallery"><button type="button" class="sf-gallery-close" aria-label="Close gallery">×</button><button type="button" class="sf-gallery-nav sf-gallery-prev" aria-label="Previous photo">‹</button><img class="sf-gallery-image" alt="Property photo"><button type="button" class="sf-gallery-nav sf-gallery-next" aria-label="Next photo">›</button><div class="sf-gallery-caption"></div></div>';
      root.appendChild(overlay);
      overlay.addEventListener('click',function(e){if(e.target===overlay||e.target.closest('.sf-gallery-close'))overlay.classList.remove('is-open');});
      overlay.querySelector('.sf-gallery-prev').addEventListener('click',function(){stepGallery(-1);});
      overlay.querySelector('.sf-gallery-next').addEventListener('click',function(){stepGallery(1);});
    }

    overlay.classList.add('is-open');
    overlay.querySelector('.sf-gallery-caption').textContent = 'Loading photos…';

    if (!property._gallery_loaded) {
      var signedPhotos = await signPropertyMediaWithLimit(property._gallery_media.slice(), 3);
      property.gallery_photos = signedPhotos;
      property._gallery_loaded = true;
    }

    if (!property.gallery_photos.length) {
      overlay.querySelector('.sf-gallery-caption').textContent = 'Photos are temporarily unavailable.';
      return;
    }

    activeGallery={property:property,index:0};
    renderGallery();
  }
  function renderGallery() {
    if(!activeGallery)return;
    var photos=activeGallery.property.gallery_photos, index=activeGallery.index;
    var overlay=root.querySelector('.sf-property-gallery-overlay');
    overlay.querySelector('.sf-gallery-image').src=photos[index].signed_url;
    overlay.querySelector('.sf-gallery-image').alt=activeGallery.property.property_name+' photo '+(index+1);
    overlay.querySelector('.sf-gallery-caption').textContent=activeGallery.property.property_name+' · '+(index+1)+' / '+photos.length;
  }
  function stepGallery(delta) {
    if(!activeGallery)return;
    var photos=activeGallery.property.gallery_photos;
    activeGallery.index=(activeGallery.index+delta+photos.length)%photos.length;
    renderGallery();
  }
  var cardGrid=get('sf-property-grid');
  if(cardGrid){
    cardGrid.addEventListener('click',function(e){
      var step=e.target.closest('[data-photo-step]');
      if(step){
        e.preventDefault();e.stopPropagation();
        var p=properties.find(function(x){return String(x.id)===String(step.getAttribute('data-property-id'));});
        if(!p||!p.gallery_photos||p.gallery_photos.length<2)return;
        p.card_photo_index=(p.card_photo_index+(Number(step.getAttribute('data-photo-step')))+p.gallery_photos.length)%p.gallery_photos.length;
        var img=cardGrid.querySelector('[data-card-image="'+p.id+'"]');
        var count=cardGrid.querySelector('[data-photo-count="'+p.id+'"]');
        if(img)img.src=p.gallery_photos[p.card_photo_index].signed_url;
        if(count)count.textContent=(p.card_photo_index+1)+' / '+p.gallery_photos.length;
        return;
      }
      var open=e.target.closest('[data-photo-open]');
      if(open){e.preventDefault();showPropertyGallery(open.getAttribute('data-photo-open'));}
    });
    var touchStartX=0,touchStartY=0,touchTarget=null;
    cardGrid.addEventListener('touchstart',function(e){var cover=e.target.closest('[data-card-gallery]');if(!cover)return;touchTarget=cover;touchStartX=e.changedTouches[0].clientX;touchStartY=e.changedTouches[0].clientY;},{passive:true});
    cardGrid.addEventListener('touchend',function(e){
      if(!touchTarget)return;
      var dx=e.changedTouches[0].clientX-touchStartX,dy=e.changedTouches[0].clientY-touchStartY;
      var id=touchTarget.getAttribute('data-card-gallery');touchTarget=null;
      if(Math.abs(dx)<40||Math.abs(dx)<Math.abs(dy))return;
      var p=properties.find(function(x){return String(x.id)===String(id);});
      if(!p||!p.gallery_photos||p.gallery_photos.length<2)return;
      p.card_photo_index=(p.card_photo_index+(dx<0?1:-1)+p.gallery_photos.length)%p.gallery_photos.length;
      var img=cardGrid.querySelector('[data-card-image="'+p.id+'"]'),count=cardGrid.querySelector('[data-photo-count="'+p.id+'"]');
      if(img)img.src=p.gallery_photos[p.card_photo_index].signed_url;
      if(count)count.textContent=(p.card_photo_index+1)+' / '+p.gallery_photos.length;
    },{passive:true});
  }
  document.addEventListener('keydown',function(e){var overlay=root.querySelector('.sf-property-gallery-overlay.is-open');if(!overlay)return;if(e.key==='Escape')overlay.classList.remove('is-open');if(e.key==='ArrowLeft')stepGallery(1);if(e.key==='ArrowRight')stepGallery(-1);});

  var viewSwitch = root.querySelector('.sf-view-switch');
  var listView = get('sf-units-list');
  var gridView = get('sf-property-grid');
  if (viewSwitch && listView && gridView) {
    var activateUnitsView = function(button) {
      if (!button || !viewSwitch.contains(button)) return;
      var mode = button.getAttribute('data-view');
      if (mode !== 'list' && mode !== 'grid') return;
      listView.classList.toggle('is-active', mode === 'list');
      gridView.classList.toggle('is-active', mode === 'grid');
      Array.prototype.forEach.call(viewSwitch.querySelectorAll('button[data-view]'), function(item) {
        var active = item === button;
        item.classList.toggle('is-active', active);
        item.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
    };
    Array.prototype.forEach.call(viewSwitch.querySelectorAll('button[data-view]'), function(button) {
      var touchHandled = false;
      button.addEventListener('pointerup', function(event) {
        if (event.pointerType !== 'touch') return;
        event.preventDefault();
        touchHandled = true;
        activateUnitsView(button);
        window.setTimeout(function() { touchHandled = false; }, 500);
      });
      button.addEventListener('click', function(event) {
        if (touchHandled) {
          event.preventDefault();
          return;
        }
        activateUnitsView(button);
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
        .select('id, company_id, role, is_active, company_saas_access')
        .eq('id', session.user.id)
        .maybeSingle();

      if (profileResult.error) throw profileResult.error;

      profile = profileResult.data;

      if (!profile || !profile.is_active) {
        window.location.replace('/login');
        return;
      }

      if (profile.company_id) {
        if (['owner', 'admin', 'employee'].indexOf(profile.role) === -1) {
          window.location.replace('/login');
          return;
        }

        var convertedContextResult = await db.rpc('sf_pm_get_converted_personal_property_context');
        if (convertedContextResult.error) throw convertedContextResult.error;
        var convertedContext = convertedContextResult.data;
        if (profile.company_saas_access === false && !(convertedContext && convertedContext.converted === true)) {
          notice('Company SaaS access is disabled for this account. Use Host Dashboard to manage marketplace listings.', 'error');
          return;
        }
        if (convertedContext && convertedContext.converted === true) {
          if (convertedContext.subscription_active !== true) {
            notice('Your converted Individual SaaS subscription is not active. Open Billing to restore property management access.', 'error');
            var convertedAddButton = root.querySelector('.sf-top .sf-primary');
            if (convertedAddButton) convertedAddButton.disabled = true;
            return;
          }
          billingAccountId = convertedContext.billing_account_id || null;
          individualUnitCapacity = Number(convertedContext.unit_count || 0);
          if (!billingAccountId || individualUnitCapacity < 1) {
            notice('Your Individual SaaS subscription does not include property capacity. Please review Billing.', 'error');
            return;
          }
          isIndividual = true;
          var convertedNote = document.createElement('div');
          convertedNote.className = 'sf-notice';
          convertedNote.style.display = 'block';
          convertedNote.textContent = 'Individual SaaS · ' + individualUnitCapacity + ' active property slots included. Your original company records remain preserved. Manage Marketplace listings from Host Dashboard.';
          var convertedPageNotice = get('sf-page-notice');
          if (convertedPageNotice && convertedPageNotice.parentNode) convertedPageNotice.parentNode.insertBefore(convertedNote, convertedPageNotice.nextSibling);
          var convertedClassificationAlert = get('sf-classification-alert');
          if (convertedClassificationAlert) convertedClassificationAlert.hidden = true;
          var convertedActivityTab = root.querySelector('[data-property-tab="activity"]');
          if (convertedActivityTab) convertedActivityTab.hidden = true;
          var convertedMaintenanceStatus = get('sf-status') && get('sf-status').querySelector('option[value="Maintenance"]');
          if (convertedMaintenanceStatus) convertedMaintenanceStatus.disabled = true;
        }
      } else {
        var contextResult = await db.rpc('sf_pm_get_personal_property_context');
        if (contextResult.error) {
          console.warn('Individual SaaS property access is unavailable:', contextResult.error);
          notice('An active Individual SaaS subscription is required before managing properties. Open Billing to activate your subscription.', 'error');
          var addButton = root.querySelector('.sf-top .sf-primary');
          if (addButton) addButton.disabled = true;
          return;
        }
        var context = contextResult.data || {};
        billingAccountId = context.billing_account_id || null;
        individualUnitCapacity = Number(context.unit_count || 0);
        if (!billingAccountId || individualUnitCapacity < 1) {
          notice('Your Individual SaaS subscription does not include property capacity. Please review Billing.', 'error');
          return;
        }
        isIndividual = true;
        var individualNote = document.createElement('div');
        individualNote.className = 'sf-notice';
        individualNote.style.display = 'block';
        individualNote.textContent = context.is_unlimited === true
          ? 'Individual SaaS · Unlimited active properties are temporarily enabled for this account. Your workspace is independent from Company SaaS. Eligible active properties can be submitted to Homes for review.'
          : 'Individual SaaS · ' + individualUnitCapacity + ' active property slots included. Eligible active properties can be submitted to Homes for review. Booking links and company-only calendar workflows remain separate.';
        var pageNotice = get('sf-page-notice');
        if (pageNotice && pageNotice.parentNode) pageNotice.parentNode.insertBefore(individualNote, pageNotice.nextSibling);
        var classificationAlert = get('sf-classification-alert');
        if (classificationAlert) classificationAlert.hidden = true;
        var activityTab = root.querySelector('[data-property-tab="activity"]');
        if (activityTab) activityTab.hidden = true;
        var maintenanceStatus = get('sf-status') && get('sf-status').querySelector('option[value="Maintenance"]');
        if (maintenanceStatus) maintenanceStatus.disabled = true;
      }

      if (!isIndividual) await refreshOccupancy();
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

  var hostavationInitPromise = initialize();
  if (hostavationInitPromise && typeof hostavationInitPromise.then === 'function') {
    hostavationInitPromise.then(function () {
      if (window.HostavationLoader) window.HostavationLoader.ready();
    }, function () {
      if (window.HostavationLoader) window.HostavationLoader.fail();
    });
  }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootPropertiesPage, { once: true });
  } else {
    bootPropertiesPage();
  }
})();
