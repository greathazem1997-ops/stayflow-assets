(function () {
  'use strict';
  var root=document.getElementById('sf-maintenance');
  if(!root||root.dataset.initialized==='1')return;
  root.dataset.initialized='1';
  var db,session,profile,companyId,userId,billingAccountId=null,isPersonal=false,isManager=false,canCreateRequest=false,isMaintenanceEmployee=false,hasFinancialClosePermission=false,properties=[],employees=[],requests=[],activeRequest=null;
  function tenantField(){return isPersonal?'billing_account_id':'company_id';}
  function tenantValue(){return isPersonal?billingAccountId:companyId;}
  function tenantPayload(){return isPersonal?{company_id:null,billing_account_id:billingAccountId}:{company_id:companyId};}
  var $=function(id){return document.getElementById(id);};
  var esc=function(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});};
  var money=function(v){return new Intl.NumberFormat('en-US',{style:'currency',currency:'EGP',maximumFractionDigits:2}).format(Number(v||0));};
  var date=function(v){if(!v)return '—';var d=new Date(v);return isNaN(d)?'—':d.toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'});};
  var dateTime=function(v){if(!v)return '—';var d=new Date(v);return isNaN(d)?'—':d.toLocaleString('en-GB',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});};
  function notice(msg,type){var n=$('sf-mn-notice');n.textContent=msg;n.className='sf-mn-notice '+(type||'success');}
  function clearNotice(){var n=$('sf-mn-notice');n.textContent='';n.className='sf-mn-notice';}
  function unit(p){return p?[p.property_name||'Property',p.building?'Building '+p.building:'',p.apartment?'Unit '+p.apartment:''].filter(Boolean).join(' · '):'Unknown property';}
  function person(id){var e=employees.find(function(x){return x.id===id;});return e?e.full_name||'Employee':'Unassigned';}
  function waitReady(){return new Promise(function(resolve,reject){var start=Date.now(),t=setInterval(function(){if(window.StayFlowReady){clearInterval(t);Promise.resolve(window.StayFlowReady).then(function(c){if(!c)throw new Error('StayFlow Supabase client unavailable');resolve(c);}).catch(reject);}else if(Date.now()-start>15000){clearInterval(t);reject(new Error('StayFlow authentication did not finish loading.'));}},100);});}
  async function initialize(){
    db=await waitReady();var sr=await db.auth.getSession();if(sr.error)throw sr.error;session=sr.data.session;if(!session){location.replace('/login');return;}userId=session.user.id;
    var pr=await db.from('profiles').select('id,company_id,role,is_active,is_super_admin,is_platform_admin,full_name,department').eq('id',userId).maybeSingle();if(pr.error)throw pr.error;profile=pr.data;
    if(!profile||!profile.is_active){location.replace('/login');return;}
    companyId=profile.company_id||null;
    if(!companyId){
      var ba=await db.rpc('sf_pm_current_billing_account_id');
      if(ba.error)throw ba.error;if(!ba.data){location.replace('/login');return;}
      billingAccountId=ba.data;isPersonal=true;
      window.HostavationMaintenanceScope={billingAccountId:billingAccountId,companyId:null,personal:true,role:'owner'};
      isManager=true;canCreateRequest=true;isMaintenanceEmployee=false;
      $('sf-mn-create').style.display='';
      $('sf-mn-header')?.classList.add('sf-mn-personal-scope');
    }else{
      if(!['owner','admin','employee'].includes(profile.role)){location.replace('/login');return;}
      var ba2=await db.rpc('sf_pm_current_billing_account_id');
      if(ba2.error)throw ba2.error;
      billingAccountId=ba2.data||null;window.HostavationMaintenanceScope={billingAccountId:billingAccountId,companyId:companyId,personal:false,role:profile.role};
      isManager=['owner','admin'].includes(profile.role)||profile.is_super_admin===true||profile.is_platform_admin===true;
      canCreateRequest=isManager||(profile.role==='employee'&&String(profile.department||'').trim().toLowerCase()==='maintenance');
      isMaintenanceEmployee=profile.role==='employee'&&String(profile.department||'').trim().toLowerCase()==='maintenance';
      if(isMaintenanceEmployee){var fcp=await db.rpc('sf_has_company_permission',{p_company_id:companyId,p_user_id:userId,p_module:'housekeeping',p_action:'financial_close'});if(fcp.error)throw fcp.error;hasFinancialClosePermission=fcp.data===true;}
      if(!canCreateRequest)$('sf-mn-create').style.display='none';
    }
    await Promise.all([loadProperties(),loadEmployees()]);bind();await loadRequests();
  }
  async function loadProperties(){
    var query=db.from('properties').select('id,company_id,billing_account_id,property_name,property_type,building,apartment,status');
    if(companyId)query=query.eq('company_id',companyId);else query=query.eq('billing_account_id',window.HostavationMaintenanceScope.billingAccountId).is('company_id',null);
    var r=await query.order('property_name',{ascending:true});if(r.error)throw r.error;properties=r.data||[];
    var opts='<option value="">Select property</option>'+properties.map(function(p){return '<option value="'+esc(p.id)+'">'+esc(unit(p))+'</option>';}).join('');
    $('sf-mn-form-property').innerHTML=opts;$('sf-mn-property').innerHTML='<option value="all">All properties</option>'+properties.map(function(p){return '<option value="'+esc(p.id)+'">'+esc(unit(p))+'</option>';}).join('');
  }
  async function loadEmployees(){
    if(!companyId){employees=[];$('sf-mn-form-assignee').innerHTML='<option value="">Unassigned</option>';return;}
    var r=await db.from('profiles').select('id,full_name,department,role,is_active').eq('company_id',companyId).eq('is_active',true).order('full_name',{ascending:true});if(r.error)throw r.error;employees=r.data||[];
    $('sf-mn-form-assignee').innerHTML='<option value="">Unassigned</option>'+employees.map(function(e){return '<option value="'+esc(e.id)+'">'+esc(e.full_name||'Employee')+'</option>';}).join('');
  }
  async function logActivity(type,details){
    var r=await db.from('maintenance_request_activity').insert(Object.assign({},tenantPayload(),{maintenance_request_id:activeRequest?activeRequest.id:null,actor_id:userId,activity_type:type,details:details||{}}));
    if(r.error){console.error('Maintenance activity log failed:',r.error);return false;}return true;
  }
  async function loadRequests(){
    clearNotice();
    var r=await db.from('maintenance_requests').select('id,company_id,billing_account_id,property_id,title,issue_type,description,priority,status,assigned_to,created_by,estimated_cost,actual_cost,currency,requested_at,assigned_at,started_at,completed_at,closed_at,closure_notes,created_at,updated_at').eq(tenantField(),tenantValue()).order('requested_at',{ascending:false});if(r.error)throw r.error;requests=r.data||[];render();
  }
  var mnView='board',mnListPage=1,mnPageSize=5,mnBoardLimit=3;
  var boardStatuses=[{id:'new',label:'New'},{id:'assigned',label:'Assigned'},{id:'in_progress',label:'In Progress'},{id:'waiting_for_parts',label:'Waiting for Parts'},{id:'completed',label:'Completed'},{id:'closed',label:'Closed'},{id:'cancelled',label:'Cancelled'}];
  function filteredRequests(){
    var q=$('sf-mn-search').value.toLowerCase(),st=$('sf-mn-status').value,pri=$('sf-mn-priority').value,pid=$('sf-mn-property').value;
    return requests.filter(function(x){var p=properties.find(function(y){return y.id===x.property_id;});return (!q||(x.title+' '+x.issue_type+' '+unit(p)+' '+person(x.assigned_to)).toLowerCase().includes(q))&&(st==='all'||x.status===st)&&(pri==='all'||x.priority===pri)&&(pid==='all'||x.property_id===pid);});
  }
  function requestCard(x){
    var p=properties.find(function(y){return y.id===x.property_id;});
    return '<article class="sf-mn-card"><div class="sf-mn-card-top"><span class="sf-mn-pill sf-mn-priority-'+esc(x.priority)+'">'+esc(x.priority)+'</span><span class="sf-mn-card-date">'+date(x.requested_at)+'</span></div><h3>'+esc(x.title)+'</h3><p class="sf-mn-card-unit">'+esc(unit(p))+'</p><div class="sf-mn-card-type">'+esc(String(x.issue_type||'Other').replace(/_/g,' '))+'</div><div class="sf-mn-card-meta"><span>Technician</span><strong>'+esc(person(x.assigned_to))+'</strong></div><div class="sf-mn-card-meta"><span>Actual cost</span><strong>'+money(x.actual_cost)+'</strong></div><button type="button" class="sf-mn-action" data-open="'+esc(x.id)+'">View / Manage</button></article>';
  }
  function render(){
    var open=requests.filter(function(x){return ['new','assigned','in_progress','waiting_for_parts'].includes(x.status);}).length;
    $('sf-mn-open').textContent=open;$('sf-mn-progress').textContent=requests.filter(function(x){return x.status==='in_progress';}).length;$('sf-mn-completed').textContent=requests.filter(function(x){return x.status==='completed';}).length;
    $('sf-mn-cost').textContent=money(requests.filter(function(x){return x.status==='closed';}).reduce(function(s,x){return s+Number(x.actual_cost||0);},0));
    $('sf-mn-count-new').textContent=requests.filter(function(x){return x.status==='new';}).length;
    $('sf-mn-count-assigned').textContent=requests.filter(function(x){return x.status==='assigned';}).length;
    $('sf-mn-count-in-progress').textContent=requests.filter(function(x){return x.status==='in_progress';}).length;
    $('sf-mn-count-parts').textContent=requests.filter(function(x){return x.status==='waiting_for_parts';}).length;
    var rows=filteredRequests(),board=$('sf-mn-board'),list=$('sf-mn-list-view'),pager=$('sf-mn-list-pagination');
    board.innerHTML=boardStatuses.map(function(col){var items=rows.filter(function(x){return x.status===col.id;}),shown=items.slice(0,mnBoardLimit);return '<section class="sf-mn-column"><header><div><span class="sf-mn-column-dot sf-mn-dot-'+col.id+'"></span><strong>'+col.label+'</strong></div><b>'+items.length+'</b></header><div class="sf-mn-column-cards">'+(shown.length?shown.map(requestCard).join(''):'<div class="sf-mn-column-empty">No requests</div>')+'</div>'+(items.length>mnBoardLimit?'<button type="button" class="sf-mn-show-more" data-mn-more="'+col.id+'">Show '+(items.length-mnBoardLimit)+' more</button>':'')+'</section>';}).join('');
    var pages=Math.max(1,Math.ceil(rows.length/mnPageSize));if(mnListPage>pages)mnListPage=pages;
    var start=(mnListPage-1)*mnPageSize,visible=rows.slice(start,start+mnPageSize);
    $('sf-mn-tbody').innerHTML=visible.length?visible.map(function(x){var p=properties.find(function(y){return y.id===x.property_id;});return '<tr><td><span class="sf-mn-unit">'+esc(unit(p))+'</span></td><td><span class="sf-mn-issue">'+esc(x.title)+'</span><small class="sf-mn-muted">'+esc(x.issue_type)+'</small></td><td><span class="sf-mn-pill sf-mn-priority-'+esc(x.priority)+'">'+esc(x.priority)+'</span></td><td>'+esc(person(x.assigned_to))+'</td><td>'+date(x.requested_at)+'</td><td><span class="sf-mn-pill sf-mn-status-'+esc(x.status)+'">'+esc(statusLabel(x.status))+'</span></td><td>'+money(x.actual_cost)+'</td><td><button type="button" class="sf-mn-action" data-open="'+esc(x.id)+'">View</button></td></tr>';}).join(''):'<tr><td colspan="8" class="sf-mn-empty">No maintenance requests found.</td></tr>';
    pager.innerHTML='<span>Showing '+(rows.length?start+1:0)+'–'+Math.min(start+mnPageSize,rows.length)+' of '+rows.length+'</span><div><button type="button" data-mn-page="'+(mnListPage-1)+'" '+(mnListPage<=1?'disabled':'')+'>Previous</button><span>Page '+mnListPage+' of '+pages+'</span><button type="button" data-mn-page="'+(mnListPage+1)+'" '+(mnListPage>=pages?'disabled':'')+'>Next</button></div>';
    board.hidden=mnView!=='board';list.hidden=mnView!=='list';
    root.querySelectorAll('[data-mn-view]').forEach(function(btn){var active=btn.dataset.mnView===mnView;btn.classList.toggle('active',active);btn.setAttribute('aria-pressed',active?'true':'false');});
  }
  function openCreate(){if(!canCreateRequest)return;$('sf-mn-form-message').style.display='none';$('sf-mn-modal').classList.add('open');$('sf-mn-modal').setAttribute('aria-hidden','false');}
  function closeCreate(){$('sf-mn-modal').classList.remove('open');$('sf-mn-modal').setAttribute('aria-hidden','true');}
  async function saveRequest(){
    var btn=$('sf-mn-save'),title=$('sf-mn-form-title').value.trim(),propertyId=$('sf-mn-form-property').value;
    if(!title||!propertyId){formError('Property and request title are required.');return;}
    btn.disabled=true;btn.textContent='Saving…';
    try{
      var payload=Object.assign({},tenantPayload(),{property_id:propertyId,title:title,issue_type:$('sf-mn-form-type').value,priority:$('sf-mn-form-priority').value,status:$('sf-mn-form-assignee').value?'assigned':'new',assigned_to:$('sf-mn-form-assignee').value||null,created_by:userId,description:$('sf-mn-form-description').value.trim()||null,estimated_cost:$('sf-mn-form-estimate').value?Number($('sf-mn-form-estimate').value):null,requested_at:new Date().toISOString()});
      var r=await db.from('maintenance_requests').insert(payload).select('id').single();if(r.error)throw r.error;
      activeRequest={id:r.data.id};var logged=await logActivity('request_created',{title:title,property_id:propertyId,issue_type:payload.issue_type,priority:payload.priority});
      closeCreate();$('sf-mn-form-title').value='';$('sf-mn-form-description').value='';$('sf-mn-form-estimate').value='';$('sf-mn-form-assignee').value='';
      await loadRequests();notice(logged?'Maintenance request created.':'Request created, but activity history could not be updated.','success');
    }catch(e){formError(e.message||'Could not create request.');}finally{btn.disabled=false;btn.textContent='Create Request';}
  }
  function formError(msg){var b=$('sf-mn-form-message');b.textContent=msg;b.style.display='block';}
  function statusLabel(s){return s.replace(/_/g,' ');}
  async function openDetail(id){
    activeRequest=requests.find(function(x){return x.id===id;});if(!activeRequest)return;
    var x=activeRequest,p=properties.find(function(y){return y.id===x.property_id;});
    $('sf-mn-detail-title').textContent=x.title;$('sf-mn-detail-subtitle').textContent=unit(p)+' · '+x.issue_type;
    var statusOptions=['new','assigned','in_progress','waiting_for_parts','completed','cancelled'];if(x.status==='closed')statusOptions.unshift('closed');
    var controls=isManager?'<div class="sf-mn-detail-section"><h3>Work management</h3><div class="sf-mn-detail-controls"><label>Status<select id="sf-mn-detail-status">'+statusOptions.map(function(s){return '<option value="'+s+'" '+(x.status===s?'selected':'')+' '+(s==='closed'?'disabled':'')+'>'+statusLabel(s)+'</option>';}).join('')+'</select></label><label>Assigned technician<select id="sf-mn-detail-assignee" '+(x.status==='closed'?'disabled':'')+'><option value="">Unassigned</option>'+employees.map(function(e){return '<option value="'+esc(e.id)+'" '+(x.assigned_to===e.id?'selected':'')+'>'+esc(e.full_name||'Employee')+'</option>';}).join('')+'</select></label><button class="sf-mn-primary" id="sf-mn-update-work" '+(x.status==='closed'?'disabled':'')+'>Save Work Status</button></div></div>':'';
    var employeeActions=[];
    if(isMaintenanceEmployee&&x.assigned_to===userId){
      if(x.status==='new')employeeActions.push({status:'assigned',label:'Accept Request'});
      if(x.status==='assigned')employeeActions.push({status:'in_progress',label:'Start Work'});
      if(x.status==='in_progress')employeeActions.push({status:'waiting_for_parts',label:'Waiting for Parts'},{status:'completed',label:'Mark Completed'});
      if(x.status==='waiting_for_parts')employeeActions.push({status:'in_progress',label:'Resume Work'},{status:'completed',label:'Mark Completed'});
    }
    var employeeStatusControls=employeeActions.length?'<div class="sf-mn-detail-section"><h3>Update request status</h3><p style="font-size:11px;color:#858579">You can update the status of this request because it is assigned to you.</p><div class="sf-mn-status-actions">'+employeeActions.map(function(a){return '<button type="button" class="sf-mn-status-btn" data-mn-status="'+a.status+'">'+a.label+'</button>';}).join('')+'</div></div>':'';
    var employeeCanClose=hasFinancialClosePermission&&isMaintenanceEmployee&&x.assigned_to===userId&&x.status==='completed';
    var costControls=(isManager||employeeCanClose)?'<div class="sf-mn-detail-section"><h3>Close request and post expense</h3><p style="font-size:11px;color:#858579">The entered amount must include received purchase materials plus any labor or direct costs. Purchasing payments are tracked separately in Cash Flow.</p><div class="sf-mn-detail-controls"><label>Total actual cost incl. materials + labor ('+esc(x.currency||'EGP')+')<input id="sf-mn-actual-cost" type="number" min="0.01" step="0.01" value="'+esc(isManager?(x.actual_cost||''):'')+'"></label><label>Closure notes<input id="sf-mn-closure-notes" value="'+esc(isManager?(x.closure_notes||''):'')+'"></label><button class="sf-mn-primary" id="sf-mn-close-request" '+(!['completed','closed'].includes(x.status)?'disabled':'')+'>'+(isManager?'Close & Create / Update Expense':'Close Financially & Create Expense')+'</button></div></div>':'';
    var photoStages=['before','during','after'].map(function(s){return '<div class="sf-mn-detail-section"><h3>'+s.charAt(0).toUpperCase()+s.slice(1)+' photos</h3><div class="sf-mn-photo-upload"><input type="file" accept="image/jpeg,image/png,image/webp" multiple data-photo-stage="'+s+'" '+(isManager||x.assigned_to===userId?'':'disabled')+'><small>Multiple JPG, PNG or WEBP files · max 10 MB each</small></div><div class="sf-mn-gallery" id="sf-mn-gallery-'+s+'">Loading photos…</div></div>';}).join('');
    $('sf-mn-detail-body').innerHTML='<div class="sf-mn-detail-section"><div class="sf-mn-detail-meta"><div><span>STATUS</span><b>'+esc(statusLabel(x.status))+'</b></div><div><span>PRIORITY</span><b>'+esc(x.priority)+'</b></div><div><span>ASSIGNED TO</span><b>'+esc(person(x.assigned_to))+'</b></div><div><span>REQUESTED</span><b>'+dateTime(x.requested_at)+'</b></div><div><span>ESTIMATED COST</span><b>'+money(x.estimated_cost)+'</b></div><div><span>ACTUAL COST</span><b>'+money(x.actual_cost)+'</b></div></div><p style="font-size:12px;margin:14px 0 0">'+esc(x.description||'No description provided.')+'</p></div>'+controls+employeeStatusControls+costControls+photoStages+'<div class="sf-mn-detail-section"><h3>Activity history</h3><div id="sf-mn-activity-list">Loading history…</div></div>';
    $('sf-mn-detail-modal').classList.add('open');$('sf-mn-detail-modal').setAttribute('aria-hidden','false');
    await Promise.all(['before','during','after'].map(loadPhotos));await loadActivity();
    var update=$('sf-mn-update-work');if(update)update.addEventListener('click',updateWork);
    Array.prototype.forEach.call($('sf-mn-detail-body').querySelectorAll('[data-mn-status]'),function(btn){btn.addEventListener('click',function(){updateEmployeeStatus(btn.getAttribute('data-mn-status'),btn);});});
    var close=$('sf-mn-close-request');if(close)close.addEventListener('click',closeRequest);
    Array.prototype.forEach.call($('sf-mn-detail-body').querySelectorAll('[data-photo-stage]'),function(input){input.addEventListener('change',function(){uploadPhotos(input);});});
  }
  async function updateWork(){
    var btn=$('sf-mn-update-work');btn.disabled=true;
    try{
      var newStatus=$('sf-mn-detail-status').value,newAssignee=$('sf-mn-detail-assignee').value||null,now=new Date().toISOString();
      // Automatically move a New request to Assigned when a technician is selected.
      if(newAssignee&&newStatus==='new')newStatus='assigned';
      var patch={status:newStatus,assigned_to:newAssignee,updated_at:now};
      if(newStatus==='closed')throw new Error('Use Close & Create / Update Expense to close a request.');
      if(newAssignee&&!activeRequest.assigned_at)patch.assigned_at=now;if(newStatus==='in_progress'&&!activeRequest.started_at)patch.started_at=now;if(newStatus==='completed'&&!activeRequest.completed_at)patch.completed_at=now;
      var r=await db.from('maintenance_requests').update(patch).eq('id',activeRequest.id).eq(tenantField(),tenantValue());if(r.error)throw r.error;
      var logged=await logActivity('work_updated',{old_status:activeRequest.status,new_status:newStatus,old_assigned_to:activeRequest.assigned_to,new_assigned_to:newAssignee});
      await loadRequests();activeRequest=requests.find(function(x){return x.id===activeRequest.id;});await openDetail(activeRequest.id);notice(logged?'Maintenance request updated.':'Request updated, but activity history could not be updated.','success');
    }catch(e){notice(e.message||'Could not update request.','error');}finally{btn.disabled=false;}
  }
  async function updateEmployeeStatus(newStatus,btn){
    var requestId=activeRequest.id;
    btn.disabled=true;btn.textContent='Updating…';
    try{
      var r=await db.rpc('sf_maintenance_update_status',{p_request_id:requestId,p_new_status:newStatus});
      if(r.error)throw r.error;
      await loadRequests();
      activeRequest=requests.find(function(x){return x.id===requestId;});
      await openDetail(requestId);
      notice('Request status updated to '+statusLabel(newStatus)+'.','success');
    }catch(e){
      notice(e.message||'Could not update request status.','error');
      btn.disabled=false;
      btn.textContent='Try Again';
    }
  }
  async function closeRequest(){
    var btn=$('sf-mn-close-request'),cost=Number($('sf-mn-actual-cost').value),notes=$('sf-mn-closure-notes').value.trim();
    if(!Number.isFinite(cost)||cost<=0){notice('Enter an actual cost greater than zero.','error');return;}
    btn.disabled=true;btn.textContent='Processing…';
    try{
      var rpcName=isPersonal?'sf_maintenance_close_request_personal':(isManager?'sf_maintenance_close_request':'sf_maintenance_close_request_employee');
      var r=await db.rpc(rpcName,{p_request_id:activeRequest.id,p_actual_cost:cost,p_closure_notes:notes||null});if(r.error)throw r.error;
      await loadRequests();activeRequest=requests.find(function(x){return x.id===activeRequest.id;});await openDetail(activeRequest.id);notice('Request closed and its Maintenance expense was created as unpaid.','success');
    }catch(e){notice(e.message||'Could not close maintenance request.','error');}finally{btn.disabled=false;btn.textContent='Close & Create / Update Expense';}
  }
  async function loadPhotos(stage){
    var box=$('sf-mn-gallery-'+stage);if(!box)return;
    try{
      var r=await db.from('maintenance_request_photos').select('id,storage_path,photo_stage,caption,uploaded_by,created_at').eq('maintenance_request_id',activeRequest.id).eq(tenantField(),tenantValue()).eq('photo_stage',stage).order('created_at',{ascending:true});if(r.error)throw r.error;
      if(!r.data||!r.data.length){box.innerHTML='<small style="color:#929287">No photos uploaded.</small>';return;}
      var urls=await Promise.all(r.data.map(async function(photo){var s=await db.storage.from('maintenance-photos').createSignedUrl(photo.storage_path,3600);return {photo:photo,url:s.data&&s.data.signedUrl};}));
      box.innerHTML=urls.map(function(v){return '<div class="sf-mn-photo"><img src="'+esc(v.url||'')+'" alt="Maintenance '+stage+' photo" data-photo-open="'+esc(v.url||'')+'"><small>'+dateTime(v.photo.created_at)+'</small>'+(isManager?'<button type="button" data-photo-delete="'+esc(v.photo.id)+'" aria-label="Delete photo">×</button>':'')+'</div>';}).join('');
      Array.prototype.forEach.call(box.querySelectorAll('[data-photo-open]'),function(img){img.addEventListener('click',function(){window.open(img.getAttribute('data-photo-open'),'_blank','noopener');});});
      Array.prototype.forEach.call(box.querySelectorAll('[data-photo-delete]'),function(btn){btn.addEventListener('click',function(){deletePhoto(btn.getAttribute('data-photo-delete'));});});
    }catch(e){box.textContent='Could not load photos: '+e.message;}
  }
  async function uploadPhotos(input){
    var files=Array.prototype.slice.call(input.files||[]);if(!files.length)return;input.disabled=true;
    try{
      for(var i=0;i<files.length;i++){
        var file=files[i];if(!['image/jpeg','image/png','image/webp'].includes(file.type))throw new Error('Only JPG, PNG and WEBP images are allowed.');
        if(file.size>10485760)throw new Error(file.name+' exceeds the 10 MB limit.');
        var ext=file.name.split('.').pop().toLowerCase().replace(/[^a-z0-9]/g,'')||'jpg',path=tenantValue()+'/'+activeRequest.id+'/'+input.dataset.photoStage+'/'+Date.now()+'_'+i+'_'+cryptoRandom()+'.'+ext;
        var up=await db.storage.from('maintenance-photos').upload(path,file,{contentType:file.type,upsert:false});if(up.error)throw up.error;
        var meta=await db.from('maintenance_request_photos').insert(Object.assign({},tenantPayload(),{maintenance_request_id:activeRequest.id,storage_path:path,photo_stage:input.dataset.photoStage,uploaded_by:userId,caption:file.name}));if(meta.error){await db.storage.from('maintenance-photos').remove([path]);throw meta.error;}
      }
      var logged=await logActivity('photos_uploaded',{stage:input.dataset.photoStage,count:files.length,filenames:files.map(function(f){return f.name;})});
      await loadPhotos(input.dataset.photoStage);notice(logged?files.length+' photo(s) uploaded.':files.length+' photo(s) uploaded, but activity history could not be updated.','success');
    }catch(e){notice(e.message||'Photo upload failed.','error');}finally{input.disabled=false;input.value='';}
  }
  function cryptoRandom(){return Math.random().toString(36).slice(2,10);}
  async function deletePhoto(id){
    if(!isManager||!confirm('Delete this maintenance photo?'))return;
    try{var r=await db.from('maintenance_request_photos').select('id,storage_path,photo_stage').eq('id',id).eq(tenantField(),tenantValue()).single();if(r.error)throw r.error;
      var row=await db.from('maintenance_request_photos').delete().eq('id',id).eq(tenantField(),tenantValue());if(row.error)throw row.error;
      var del=await db.storage.from('maintenance-photos').remove([r.data.storage_path]);
      if(del.error){console.error('Private photo orphan cleanup required:',del.error);await logActivity('photo_removed_metadata_only',{photo_id:id,storage_path:r.data.storage_path,reason:del.error.message});await loadPhotos(r.data.photo_stage);notice('Photo record removed, but the private file could not be deleted and needs cleanup.','error');return;}
      var logged=await logActivity('photo_deleted',{photo_id:id,stage:r.data.photo_stage});await loadPhotos(r.data.photo_stage);notice(logged?'Photo deleted.':'Photo deleted, but activity history could not be updated.','success');
    }catch(e){notice(e.message||'Could not delete photo.','error');}
  }
  async function loadActivity(){
    var box=$('sf-mn-activity-list');try{var r=await db.from('maintenance_request_activity').select('id,activity_type,details,actor_id,created_at').eq('maintenance_request_id',activeRequest.id).eq(tenantField(),tenantValue()).order('created_at',{ascending:false});if(r.error)throw r.error;
      box.innerHTML=r.data&&r.data.length?r.data.map(function(a){var d=a.details||{},extra='';
        if(a.activity_type==='work_updated')extra='Status: '+(d.old_status||'—')+' → '+(d.new_status||'—')+' · Assignee: '+person(d.new_assigned_to);
        else if(a.activity_type==='work_status_changed')extra='Status: '+(d.old_status||'—')+' → '+(d.new_status||'—');
        else if(a.activity_type==='photos_uploaded')extra=(d.count||0)+' photo(s) added to '+(d.stage||'')+' stage';
        else if(a.activity_type==='photo_deleted')extra='Photo removed from '+(d.stage||'')+' stage';
        else if(a.activity_type==='request_created')extra=(d.title||'')+' · '+(d.issue_type||'');
        else if(a.activity_type==='expense_created')extra='Expense created · '+money(d.amount||0);
        else if(a.activity_type==='expense_amount_adjusted')extra='Expense changed from '+money(d.old_amount||0)+' to '+money(d.new_amount||0);
        else if(a.activity_type==='request_closed')extra='Closed · actual cost '+money(d.actual_cost||0);
        else if(a.activity_type==='photo_removed_metadata_only')extra='Photo record removed; private file cleanup required';
        return '<div class="sf-mn-activity"><strong>'+esc(a.activity_type.replace(/_/g,' '))+'</strong>'+(extra?'<div>'+esc(extra)+'</div>':'')+'<time>'+dateTime(a.created_at)+'</time></div>';}).join(''):'<small style="color:#929287">No activity entries recorded yet.</small>';
    }catch(e){box.textContent='Could not load activity history: '+e.message;}
  }
  function bind(){
    $('sf-mn-create').addEventListener('click',openCreate);$('sf-mn-save').addEventListener('click',saveRequest);
    Array.prototype.forEach.call(document.querySelectorAll('[data-mn-close]'),function(b){b.addEventListener('click',closeCreate);});
    Array.prototype.forEach.call(document.querySelectorAll('[data-mn-detail-close]'),function(b){b.addEventListener('click',function(){$('sf-mn-detail-modal').classList.remove('open');$('sf-mn-detail-modal').setAttribute('aria-hidden','true');});});
    ['sf-mn-search','sf-mn-status','sf-mn-priority','sf-mn-property'].forEach(function(id){$(id).addEventListener(id==='sf-mn-search'?'input':'change',function(){mnListPage=1;render();});});
    root.querySelectorAll('[data-mn-view]').forEach(function(btn){btn.addEventListener('click',function(){mnView=btn.dataset.mnView;render();});});
    $('sf-mn-board').addEventListener('click',function(e){var more=e.target.closest('[data-mn-more]');if(more){mnBoardLimit+=3;render();return;}var open=e.target.closest('[data-open]');if(open)openDetail(open.getAttribute('data-open'));});
    $('sf-mn-tbody').addEventListener('click',function(e){var b=e.target.closest('[data-open]');if(b)openDetail(b.getAttribute('data-open'));});
    $('sf-mn-list-pagination').addEventListener('click',function(e){var b=e.target.closest('[data-mn-page]');if(!b||b.disabled)return;mnListPage=Number(b.dataset.mnPage);render();});
  }
  initialize().catch(function(e){console.error('StayFlow Maintenance error:',e);notice(e.message||'Unable to initialize Maintenance.','error');});
})();
