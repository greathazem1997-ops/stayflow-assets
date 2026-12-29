
(function () {
  'use strict';

  var root = document.getElementById('sf-housekeeping');

  if (!root || root.dataset.initialized === '1') return;

  root.dataset.initialized = '1';

  var db = null;
  var session = null;
  var profile = null;
  var companyId = null;
  var billingAccountId = null;
  var isIndividualSaas = false;
  var userId = null;
  function scopeField(){return isIndividualSaas?'billing_account_id':'company_id';}
  function scopeValue(){return isIndividualSaas?billingAccountId:companyId;}
  function tenantPayload(){return isIndividualSaas?{company_id:null,billing_account_id:billingAccountId}:{company_id:companyId};}

  var properties = [];
  var tasks = [];
  var housekeepingData = [];
  var employees = [];

  var isManager = false;
  var hasFinancialClosePermission = false;

  var $ = function (id) {
    return document.getElementById(id);
  };

  /* ========================================
     HELPERS
  ======================================== */

  function escapeHTML(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function formatDate(value) {
    if (!value) return '—';

    var date = new Date(value);

    if (isNaN(date.getTime())) return '—';

    return date.toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });
  }

  function formatDateTime(value) {
    if (!value) return '—';

    var date = new Date(value);

    if (isNaN(date.getTime())) return '—';

    return date.toLocaleString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  function showNotice(message, type) {
    var notice = $('sf-hk-notice');

    if (!notice) return;

    notice.textContent = message;
    notice.className = 'sf-hk-notice ' + (type || 'info');
    notice.style.display = 'block';
  }

  function hideNotice() {
    var notice = $('sf-hk-notice');

    if (!notice) return;

    notice.textContent = '';
    notice.className = 'sf-hk-notice';
    notice.style.display = 'none';
  }

  function showFormMessage(message, type) {
    var box = $('sf-hk-form-message');

    if (!box) return;

    box.textContent = message;
    box.className = 'sf-hk-form-message ' + (type || 'error');
    box.style.display = 'block';
  }

  function hideFormMessage() {
    var box = $('sf-hk-form-message');

    if (!box) return;

    box.textContent = '';
    box.className = 'sf-hk-form-message';
    box.style.display = 'none';
  }

  function getProperty(propertyId) {
    return properties.find(function (item) {
      return item.id === propertyId;
    });
  }

  function getEmployee(employeeId) {
    return employees.find(function (item) {
      return item.id === employeeId;
    });
  }

  function getHousekeeping(taskId) {
    return housekeepingData.find(function (item) {
      return item.task_id === taskId;
    });
  }

  function getUnitName(property) {
    if (!property) return 'Unknown Unit';

    return [
      property.property_name,
      property.building ? 'Building ' + property.building : '',
      property.apartment ? 'Unit ' + property.apartment : ''
    ].filter(Boolean).join(' - ');
  }

  function statusClass(status) {
    var map = {
      'Pending': 'pending',
      'In Progress': 'progress',
      'Completed': 'completed',
      'Cancelled': 'cancelled'
    };

    return map[status] || 'pending';
  }

  function cleaningClass(status) {
    var map = {
      'Dirty': 'dirty',
      'Cleaning': 'cleaning',
      'Clean': 'clean',
      'Inspected': 'inspected'
    };

    return map[status] || 'dirty';
  }

  function priorityClass(priority) {
    return String(priority || 'Medium').toLowerCase();
  }

  function showModal() {
    var modal = $('sf-hk-modal');

    if (!modal) return;

    modal.style.display = 'flex';
    document.body.style.overflow = 'hidden';
    hideFormMessage();
  }

  function closeModal() {
    var modal = $('sf-hk-modal');

    if (!modal) return;

    modal.style.display = 'none';
    document.body.style.overflow = '';
    hideFormMessage();
  }

  function showWorkflowConfirmation(newStatus) {
    return new Promise(function (resolve) {
      var isComplete = newStatus === 'Completed';
      var overlay = document.createElement('div');
      overlay.className = 'sf-hk-confirm-overlay';
      overlay.innerHTML =
        '<div class="sf-hk-confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="sf-hk-confirm-title">' +
          '<div class="sf-hk-confirm-icon">' + (isComplete ? '✓' : '▶') + '</div>' +
          '<h2 id="sf-hk-confirm-title">' + (isComplete ? 'Complete Cleaning Task' : 'Start Cleaning Task') + '</h2>' +
          '<p>' + (isComplete
            ? 'Confirm that cleaning has been completed? The unit will become Clean.'
            : 'Start cleaning this unit? Its status will change to Cleaning.') + '</p>' +
          '<div class="sf-hk-confirm-actions">' +
            '<button type="button" class="sf-hk-confirm-cancel">Cancel</button>' +
            '<button type="button" class="sf-hk-confirm-accept">' + (isComplete ? 'Complete Task' : 'Start Task') + '</button>' +
          '</div>' +
        '</div>';

      function finish(confirmed) {
        document.removeEventListener('keydown', onKeyDown);
        overlay.remove();
        resolve(confirmed);
      }

      function onKeyDown(event) {
        if (event.key === 'Escape') finish(false);
      }

      overlay.addEventListener('click', function (event) {
        if (event.target === overlay) finish(false);
      });
      overlay.querySelector('.sf-hk-confirm-cancel').addEventListener('click', function () {
        finish(false);
      });
      overlay.querySelector('.sf-hk-confirm-accept').addEventListener('click', function () {
        finish(true);
      });

      document.addEventListener('keydown', onKeyDown);
      document.body.appendChild(overlay);
      overlay.querySelector('.sf-hk-confirm-cancel').focus();
    });
  }

  function setButtonLoading(button, loading, loadingText, normalText) {
    if (!button) return;

    button.disabled = loading;
    button.textContent = loading ? loadingText : normalText;
  }

  /* ========================================
     AUTH INITIALIZATION
  ======================================== */

  function waitForStayFlowReady(timeoutMs) {
    timeoutMs = timeoutMs || 15000;

    return new Promise(function (resolve, reject) {
      var started = Date.now();

      var timer = setInterval(function () {

        if (window.StayFlowReady) {
          clearInterval(timer);

          Promise.resolve(window.StayFlowReady)
            .then(function (client) {
              var supabaseClient =
                client || window.StayFlowSupabase;

              if (!supabaseClient) {
                reject(new Error(
                  'StayFlow Supabase client is unavailable.'
                ));
                return;
              }

              resolve(supabaseClient);
            })
            .catch(reject);

          return;
        }

        if (Date.now() - started >= timeoutMs) {
          clearInterval(timer);

          reject(new Error(
            'StayFlow authentication did not finish loading.'
          ));
        }

      }, 100);
    });
  }

  async function initialize() {

    db = await waitForStayFlowReady(15000);

    var sessionResult = await db.auth.getSession();

    if (sessionResult.error) {
      throw sessionResult.error;
    }

    session = sessionResult.data.session;

    if (!session) {
      window.location.href = '/login';
      return;
    }

    userId = session.user.id;

    var profileResult = await db
      .from('profiles')
      .select(
        'id, company_id, role, is_active, is_super_admin, is_platform_admin, full_name, department'
      )
      .eq('id', userId)
      .maybeSingle();

    if (profileResult.error) {
      throw profileResult.error;
    }

    profile = profileResult.data;

    if (!profile || !profile.is_active) {
      window.location.href = '/login';
      return;
    }

    companyId = profile.company_id || null;
    isIndividualSaas = !companyId;
    if (isIndividualSaas) {
      var accountResult = await db.rpc('sf_pm_current_billing_account_id');
      if (accountResult.error) throw accountResult.error;
      if (!accountResult.data) throw new Error('An active Individual SaaS subscription is required.');
      billingAccountId = accountResult.data;
      isManager = true;
    } else if (!['owner', 'admin', 'employee'].includes(profile.role)) {
      window.location.href = '/login';
      return;
    }

    if (!isIndividualSaas && profile.role === 'employee' && profile.department === 'House Keeping') {
      var financialClosePermission = await db.rpc('sf_has_company_permission', {
        p_company_id: companyId, p_user_id: userId,
        p_module: 'housekeeping', p_action: 'financial_close'
      });
      if (financialClosePermission.error) throw financialClosePermission.error;
      hasFinancialClosePermission = financialClosePermission.data === true;
    }

    if (!isIndividualSaas) isManager =
      profile.role === 'owner' ||
      profile.role === 'admin' ||
      profile.is_super_admin === true ||
      profile.is_platform_admin === true;

    if (isIndividualSaas) { var personalEmployeeFilter=$('sf-hk-employee-filter'); if(personalEmployeeFilter)personalEmployeeFilter.style.display='none'; }
    if (!isManager) {
      var newTaskButton = $('sf-hk-new-btn');

      if (newTaskButton) {
        newTaskButton.style.display = 'none';
      }

      var employeeFilter = $('sf-hk-employee-filter');

      if (employeeFilter) {
        employeeFilter.style.display = 'none';
      }
    }

    bindEvents();

    await loadInitialData();
  }

  /* ========================================
     LOAD INITIAL DATA
  ======================================== */

  async function loadInitialData() {

    hideNotice();

    await Promise.all([
      loadProperties(),
      loadEmployees()
    ]);

    await loadTasks();

    renderCleaningOverview();
    renderStatistics();
    renderTasks();
  }

  /* ========================================
     LOAD PROPERTIES
  ======================================== */

  async function loadProperties() {

    var result = await db
      .from('properties')
      .select(
        'id, company_id, property_name, property_type, building, apartment, status, occupancy_status, cleaning_status'
      )
      .eq(scopeField(), scopeValue())
      .order('property_name', { ascending: true });

    if (result.error) throw result.error;

    properties = result.data || [];

    populatePropertyFilters();
  }

  function populatePropertyFilters() {

    var filter = $('sf-hk-property-filter');
    var formSelect = $('sf-hk-form-property');

    if (filter) {
      filter.innerHTML =
        '<option value="all">All Units</option>' +
        properties.map(function (property) {
          return '<option value="' +
            escapeHTML(property.id) +
            '">' +
            escapeHTML(getUnitName(property)) +
            '</option>';
        }).join('');
    }

    if (formSelect) {
      formSelect.innerHTML =
        '<option value="">Select Property</option>' +
        properties.map(function (property) {
          return '<option value="' +
            escapeHTML(property.id) +
            '">' +
            escapeHTML(getUnitName(property)) +
            '</option>';
        }).join('');
    }
  }

  /* ========================================
     LOAD EMPLOYEES
  ======================================== */

  async function loadEmployees() {

    employees = [];

    if (isIndividualSaas) { employees=[]; var personalAssign=$('sf-hk-form-assigned-to'); if(personalAssign)personalAssign.innerHTML='<option value="">Unassigned</option>'; return; }
    var result = await db
      .from('profiles')
      .select(
        'id, company_id, full_name, department, job_title, role, is_active, created_at'
      )
      .eq('company_id', companyId)
      .eq('is_active', true);

    if (result.error) {
      console.warn(
        'StayFlow Housekeeping: Employee list unavailable.',
        result.error
      );

      return;
    }

    employees = result.data || [];

    var assignmentSelect = $('sf-hk-form-assigned-to');
    if (assignmentSelect) {
      var eligibleSpecialists = employees.filter(function (employee) {
        return employee.department === 'House Keeping' && employee.is_active === true;
      });

      assignmentSelect.innerHTML =
        '<option value="auto">Automatic (Recommended)</option>' +
        eligibleSpecialists.map(function (employee) {
          return '<option value="' +
            escapeHTML(employee.id) +
            '">' +
            escapeHTML(employee.full_name || employee.job_title || 'Employee') +
            '</option>';
        }).join('');
    }

    var filter = $('sf-hk-employee-filter');

    if (!filter) return;

    filter.innerHTML =
      '<option value="all">All Employees</option>' +
      employees.map(function (employee) {
        return '<option value="' +
          escapeHTML(employee.id) +
          '">' +
          escapeHTML(employee.full_name || employee.job_title || 'Employee') +
          '</option>';
      }).join('');
  }

  /* ========================================
     LOAD TASKS
  ======================================== */

  async function loadTasks() {

    var result = await db
      .from('tasks')
      .select(
        'id, company_id, property_id, assigned_to, created_by, title, description, priority, status, due_date, completed_at, created_at, updated_at, notes'
      )
      .eq(scopeField(), scopeValue())
      .order('created_at', { ascending: false });

    if (result.error) throw result.error;

    var allTasks = result.data || [];

    if (!allTasks.length) {
      tasks = [];
      housekeepingData = [];
      return;
    }

    var taskIds = allTasks.map(function (task) {
      return task.id;
    });

    var hkResult = await db
      .from('housekeeping_tasks')
      .select(
        'task_id, reservation_id, trigger_source, started_at, ended_at, inspection_required, inspection_status, actual_cost, closure_notes, financially_closed_at'
      )
      .in('task_id', taskIds);

    if (hkResult.error) throw hkResult.error;

    housekeepingData = hkResult.data || [];

    var housekeepingIds = new Set(
      housekeepingData.map(function (item) {
        return item.task_id;
      })
    );

    tasks = allTasks.filter(function (task) {
      return housekeepingIds.has(task.id);
    });
  }

  /* ========================================
     STATISTICS
  ======================================== */

  function renderStatistics() {

    var total = tasks.length;

    var pending = tasks.filter(function (task) {
      return task.status === 'Pending';
    }).length;

    var progress = tasks.filter(function (task) {
      return task.status === 'In Progress';
    }).length;

    var completed = tasks.filter(function (task) {
      return task.status === 'Completed';
    }).length;

    $('sf-hk-stat-total').textContent = total;
    $('sf-hk-stat-pending').textContent = pending;
    $('sf-hk-stat-progress').textContent = progress;
    $('sf-hk-stat-completed').textContent = completed;
  }

  /* ========================================
     UNIT CLEANING OVERVIEW
  ======================================== */

  
function renderCleaningOverview() {

  var counts = {
    Dirty: 0,
    Cleaning: 0,
    Clean: 0,
    Inspected: 0
  };

  properties.forEach(function (property) {
    var status = property.cleaning_status;

    if (
      status &&
      Object.prototype.hasOwnProperty.call(counts, status)
    ) {
      counts[status]++;
    }
  });

  $('sf-hk-units-dirty').textContent = counts.Dirty;
  $('sf-hk-units-cleaning').textContent = counts.Cleaning;
  $('sf-hk-units-clean').textContent = counts.Clean;
  $('sf-hk-units-inspected').textContent = counts.Inspected;
}

  /* ========================================
     RENDER TASK TABLE
  ======================================== */

  
function getFilteredTasks() {
  var search = ($('sf-hk-search').value || '').toLowerCase().trim();
  var statusFilter = $('sf-hk-status-filter').value;
  var cleaningFilter = $('sf-hk-cleaning-filter').value;
  var propertyFilter = $('sf-hk-property-filter').value;
  var employeeFilter = $('sf-hk-employee-filter').value;
  var filteredTasks = tasks.filter(function(task) {
    var property=getProperty(task.property_id), hk=getHousekeeping(task.id);
    var unitName=getUnitName(property), title=task.title||'';
    var employee=task.assigned_to?getEmployee(task.assigned_to):null;
    var assignedName=employee?(employee.full_name||employee.job_title||'Employee'):(task.assigned_to?'Assigned Employee':'Unassigned');
    var cleaningStatus=property?(property.cleaning_status||'Dirty'):'Dirty';
    if(search && !(unitName.toLowerCase().includes(search)||title.toLowerCase().includes(search)||assignedName.toLowerCase().includes(search))) return false;
    if(statusFilter!=='all'&&task.status!==statusFilter) return false;
    if(cleaningFilter!=='all'&&cleaningStatus!==cleaningFilter) return false;
    if(propertyFilter!=='all'&&task.property_id!==propertyFilter) return false;
    if(employeeFilter!=='all'&&task.assigned_to!==employeeFilter) return false;
    return !!hk;
  });
  var activePropertyIds = new Set(tasks.filter(function(task){
    return task.status==='Pending'||task.status==='In Progress';
  }).map(function(task){return task.property_id;}));
  var dirtyUnits = properties.filter(function(property){
    if(property.cleaning_status!=='Dirty'||activePropertyIds.has(property.id)) return false;
    if(statusFilter!=='all'&&statusFilter!=='Pending') return false;
    if(cleaningFilter!=='all'&&cleaningFilter!=='Dirty') return false;
    if(propertyFilter!=='all'&&property.id!==propertyFilter) return false;
    if(employeeFilter!=='all') return false;
    var unitName=getUnitName(property);
    return !search||unitName.toLowerCase().includes(search)||'units needing cleaning'.includes(search)||'dirty'.includes(search);
  }).map(function(property){return {isDirtyUnit:true,property:property};});
  return filteredTasks.concat(dirtyUnits);
}
var hkView='board', hkListPage=1, hkBoardPages={};
function buildTaskActions(task,hk) {
  var actions=[];
  if(task.status==='Pending') actions.push('<button type="button" class="sf-hk-action-btn" data-action="start" data-id="'+escapeHTML(task.id)+'">Start</button>');
  if(task.status==='In Progress') actions.push('<button type="button" class="sf-hk-action-btn" data-action="complete" data-id="'+escapeHTML(task.id)+'">Complete</button>');
  if(task.status==='Completed'&&(isManager||(hasFinancialClosePermission&&task.assigned_to===userId))) actions.push('<button type="button" class="sf-hk-action-btn" data-action="financial-close" data-id="'+escapeHTML(task.id)+'">'+(hk.financially_closed_at?'Financially Closed':'Close Financially')+'</button>');
  actions.push('<button type="button" class="sf-hk-action-btn" data-action="photos" data-id="'+escapeHTML(task.id)+'">Upload Photo</button>');
  return actions;
}
function renderTaskCard(task) {
  var property=getProperty(task.property_id), hk=getHousekeeping(task.id), employee=getEmployee(task.assigned_to);
  var assignedName=task.assigned_to?(employee?(employee.full_name||employee.job_title||'Employee'):'Assigned Employee'):'Unassigned';
  var cleaningStatus=property?(property.cleaning_status||'Dirty'):'Dirty';
  var due=task.due_date?formatDate(task.due_date):'No due date';
  return '<article class="sf-hk-task-card">'+
   '<div class="sf-hk-card-top"><span class="sf-hk-priority sf-hk-priority-'+escapeHTML(priorityClass(task.priority))+'">'+escapeHTML(task.priority||'Medium')+'</span><span class="sf-hk-cleaning-status sf-hk-cleaning-'+cleaningClass(cleaningStatus)+'">'+escapeHTML(cleaningStatus)+'</span></div>'+
   '<div class="sf-hk-card-unit">'+escapeHTML(getUnitName(property))+'</div>'+
   '<h3>'+escapeHTML(task.title||'Cleaning Task')+'</h3>'+
   (task.description?'<p class="sf-hk-card-description">'+escapeHTML(task.description)+'</p>':'')+
   '<div class="sf-hk-card-meta"><span>▦ '+escapeHTML(due)+'</span><span>◷ '+escapeHTML(hk.started_at?'Started '+formatDateTime(hk.started_at):'Not started')+'</span></div>'+
   '<div class="sf-hk-card-assignee"><span class="sf-hk-avatar">'+escapeHTML((assignedName||'U').trim().charAt(0).toUpperCase())+'</span><span>'+escapeHTML(assignedName)+'</span></div>'+
   '<div class="sf-hk-card-actions">'+buildTaskActions(task,hk).join(' ')+'</div></article>';
}
function renderDirtyUnitCard(item) {
  var property=item.property;
  return '<article class="sf-hk-task-card sf-hk-dirty-unit-card">'+
   '<div class="sf-hk-card-top"><span class="sf-hk-status sf-hk-status-pending">Pending</span><span class="sf-hk-cleaning-status sf-hk-cleaning-dirty">Dirty</span></div>'+
   '<div class="sf-hk-card-unit">'+escapeHTML(getUnitName(property))+'</div>'+
   '<h3>Units Needing Cleaning</h3>'+
   '<p class="sf-hk-card-description">This unit is marked Dirty and does not have an active cleaning task.</p>'+
   '<div class="sf-hk-card-meta"><span>Cleaning required</span><span>Not assigned</span></div>'+
   (isManager?'<div class="sf-hk-card-actions"><button type="button" class="sf-hk-action-btn" data-action="create-for-unit" data-property-id="'+escapeHTML(property.id)+'">Create Task</button></div>':'')+
   '</article>';
}
function renderBoard(filtered) {
  var board=$('sf-hk-board'); if(!board)return;
  var columns=[{status:'Pending',label:'Pending',icon:'◷'},{status:'In Progress',label:'In Progress',icon:'▷'},{status:'Completed',label:'Completed',icon:'✓'},{status:'Cancelled',label:'Cancelled',icon:'×'}];
  var pageSize=3;
  board.innerHTML=columns.map(function(col){
    var items=filtered.filter(function(t){return col.status==='Pending'?(t.status==='Pending'||t.isDirtyUnit):t.status===col.status;});
    items.sort(function(a,b){
      if(a.isDirtyUnit&&!b.isDirtyUnit)return 1;
      if(!a.isDirtyUnit&&b.isDirtyUnit)return -1;
      var dateA=new Date(a.created_at||0).getTime();
      var dateB=new Date(b.created_at||0).getTime();
      return dateB-dateA;
    });
    var pages=Math.max(1,Math.ceil(items.length/pageSize));
    var page=Math.min(hkBoardPages[col.status]||1,pages);
    hkBoardPages[col.status]=page;
    var visible=items.slice((page-1)*pageSize,page*pageSize);
    var pagination=pages>1?'<div class="sf-hk-board-pagination"><span>Page '+page+' of '+pages+'</span><div class="sf-hk-board-page-controls"><button type="button" data-board-page="'+col.status+'" data-page="'+(page-1)+'" '+(page<=1?'disabled':'')+'>Previous</button><button type="button" data-board-page="'+col.status+'" data-page="'+(page+1)+'" '+(page>=pages?'disabled':'')+'>Next</button></div></div>':'';
    return '<section class="sf-hk-board-column sf-hk-column-'+statusClass(col.status)+'"><header class="sf-hk-column-header"><span class="sf-hk-column-icon">'+col.icon+'</span><strong>'+col.label+'</strong><span class="sf-hk-column-count">'+items.length+'</span></header><div class="sf-hk-column-cards">'+(visible.length?visible.map(function(item){return item.isDirtyUnit?renderDirtyUnitCard(item):renderTaskCard(item);}).join(''):'<div class="sf-hk-board-empty">No tasks in this stage</div>')+'</div>'+pagination+'</section>';
  }).join('');
}
function renderList(filtered) {
  var tbody=$('sf-hk-tbody'), pager=$('sf-hk-list-pagination'); if(!tbody)return;
  var pageSize=5, pages=Math.max(1,Math.ceil(filtered.length/pageSize));
  hkListPage=Math.min(hkListPage,pages);
  var pageItems=filtered.slice((hkListPage-1)*pageSize,hkListPage*pageSize);
  if(!filtered.length){tbody.innerHTML='<tr><td colspan="9" class="sf-hk-empty">No housekeeping tasks or dirty units found.</td></tr>';}
  else tbody.innerHTML=pageItems.map(function(item){
    if(item.isDirtyUnit){
      var property=item.property;
      return '<tr class="sf-hk-dirty-unit-row"><td><strong>'+escapeHTML(getUnitName(property))+'</strong><span class="sf-hk-dirty-row-label">Units Needing Cleaning</span></td><td>Unit cleaning required</td><td>Unassigned</td><td>—</td><td><span class="sf-hk-status sf-hk-status-pending">Pending</span></td><td><span class="sf-hk-cleaning-status sf-hk-cleaning-dirty">Dirty</span></td><td>—</td><td>—</td><td>'+(isManager?'<button type="button" class="sf-hk-action-btn" data-action="create-for-unit" data-property-id="'+escapeHTML(property.id)+'">Create Task</button>':'—')+'</td></tr>';
    }
    var task=item, property=getProperty(task.property_id), hk=getHousekeeping(task.id), employee=getEmployee(task.assigned_to);
    var assignedName=task.assigned_to?(employee?(employee.full_name||employee.job_title||'Employee'):'Assigned Employee'):'Unassigned';
    var cleaningStatus=property?(property.cleaning_status||'Dirty'):'Dirty';
    return '<tr><td><strong>'+escapeHTML(getUnitName(property))+'</strong></td><td>'+escapeHTML(task.title||'Cleaning Task')+'</td><td>'+escapeHTML(assignedName)+'</td><td><span class="sf-hk-priority sf-hk-priority-'+escapeHTML(priorityClass(task.priority))+'">'+escapeHTML(task.priority||'Medium')+'</span></td><td><span class="sf-hk-status sf-hk-status-'+statusClass(task.status)+'">'+escapeHTML(task.status)+'</span></td><td><span class="sf-hk-cleaning-status sf-hk-cleaning-'+cleaningClass(cleaningStatus)+'">'+escapeHTML(cleaningStatus)+'</span></td><td>'+escapeHTML(formatDateTime(hk.started_at))+'</td><td>'+escapeHTML(formatDateTime(hk.ended_at))+'</td><td><div class="sf-hk-row-actions">'+buildTaskActions(task,hk).join(' ')+'</div></td></tr>';
  }).join('');
  if(pager) pager.innerHTML='<span>Showing '+(filtered.length?(hkListPage-1)*pageSize+1:0)+'–'+Math.min(hkListPage*pageSize,filtered.length)+' of '+filtered.length+'</span><div class="sf-hk-page-controls"><button type="button" data-list-page="'+(hkListPage-1)+'" '+(hkListPage<=1?'disabled':'')+'>Previous</button><span>Page '+hkListPage+' of '+pages+'</span><button type="button" data-list-page="'+(hkListPage+1)+'" '+(hkListPage>=pages?'disabled':'')+'>Next</button></div>';
}
function renderTasks() {
  var filtered=getFilteredTasks();
  renderBoard(filtered); renderList(filtered);
  var board=$('sf-hk-board'), list=$('sf-hk-list-view');
  if(board) board.hidden=hkView!=='board';
  if(list) list.hidden=hkView!=='list';
  document.querySelectorAll('#sf-housekeeping .sf-hk-view-btn').forEach(function(btn){
    var active=btn.dataset.view===hkView; btn.classList.toggle('active',active); btn.setAttribute('aria-pressed',active?'true':'false');
  });
}
  /* ========================================
     AUTOMATIC EMPLOYEE ASSIGNMENT
  ======================================== */

  async function chooseHousekeepingEmployee() {

    var specialists = employees.filter(function (employee) {
      return (
        employee.department === 'House Keeping' &&
        employee.is_active === true
      );
    });

    if (!specialists.length) return null;

    var specialistIds = specialists.map(function (employee) {
      return employee.id;
    });

    var openCounts = {};

    specialistIds.forEach(function (id) {
      openCounts[id] = 0;
    });

    var hkResult = await db
      .from('housekeeping_tasks')
      .select('task_id');

    if (hkResult.error) throw hkResult.error;

    var hkIds = (hkResult.data || []).map(function (item) {
      return item.task_id;
    });

    if (hkIds.length) {

      var taskResult = await db
        .from('tasks')
        .select('id, assigned_to, status')
        .eq(scopeField(), scopeValue())
        .in('assigned_to', specialistIds)
        .in('id', hkIds)
        .in('status', ['Pending', 'In Progress']);

      if (taskResult.error) throw taskResult.error;

      (taskResult.data || []).forEach(function (task) {
        if (openCounts[task.assigned_to] !== undefined) {
          openCounts[task.assigned_to]++;
        }
      });
    }

    specialists.sort(function (a, b) {

      var difference =
        openCounts[a.id] - openCounts[b.id];

      if (difference !== 0) return difference;

      var dateA = new Date(a.created_at || 0).getTime();
      var dateB = new Date(b.created_at || 0).getTime();

      if (dateA !== dateB) return dateA - dateB;

      return a.id.localeCompare(b.id);
    });

    return specialists[0].id;
  }

  /* ========================================
     NOTIFY MANAGERS WHEN NO SPECIALIST
  ======================================== */

  async function notifyManagersNoSpecialist(task) {

    var managers = employees.filter(function (employee) {
      return (
        employee.role === 'owner' ||
        employee.role === 'admin'
      );
    });

    for (var i = 0; i < managers.length; i++) {

      var manager = managers[i];

      try {
        await db.rpc('stayflow_create_notification', {
          p_company_id: companyId,
          p_source_module: 'Housekeeping',
          p_event_type: 'HousekeepingUnassigned',
          p_title: 'Housekeeping Task Unassigned',
          p_message:
            'A cleaning task was created but no active House Keeping specialist is available.',
          p_severity: 'Warning',
          p_entity_type: 'Task',
          p_entity_id: task.id,
          p_action_url: '/housekeeping',
          p_dedupe_key:
            'housekeeping-unassigned-' + task.id + '-' + manager.id,
          p_expires_at: null,
          p_metadata: {
            task_id: task.id,
            property_id: task.property_id
          },
          p_recipient_user_id: manager.id
        });

      } catch (error) {
        console.warn(
          'StayFlow Housekeeping: Manager notification failed.',
          error
        );
      }
    }
  }

  /* ========================================
     CREATE MANUAL TASK
  ======================================== */

  async function createTask() {

    if (!isManager) {
      showFormMessage(
        'You do not have permission to create housekeeping tasks.',
        'error'
      );
      return;
    }

    hideFormMessage();

    var propertyId = $('sf-hk-form-property').value;
    var title = $('sf-hk-form-title').value.trim();
    var description = $('sf-hk-form-description').value.trim();
    var priority = $('sf-hk-form-priority').value;
    var dueDate = $('sf-hk-form-due-date').value || null;
    var notes = $('sf-hk-form-notes').value.trim();

    if (!propertyId) {
      showFormMessage('Please select a property.', 'error');
      return;
    }

    if (!title) {
      showFormMessage('Please enter a task title.', 'error');
      return;
    }

    var property = getProperty(propertyId);

    if (!property) {
      showFormMessage('The selected property could not be found.', 'error');
      return;
    }

    if (property.status !== 'Active') {
      showFormMessage(
        'Cleaning tasks cannot be created for inactive or maintenance units.',
        'error'
      );
      return;
    }

    var button = $('sf-hk-save-btn');

    setButtonLoading(
      button,
      true,
      'Creating...',
      'Create Task'
    );

    try {

      var assignmentChoice = $('sf-hk-form-assigned-to')
        ? $('sf-hk-form-assigned-to').value
        : 'auto';

      var assignedTo = null;

      if (assignmentChoice === 'auto' || !assignmentChoice) {
        assignedTo = await chooseHousekeepingEmployee();
      } else {
        var selectedEmployee = employees.find(function (employee) {
          return (
            employee.id === assignmentChoice &&
            employee.company_id === companyId &&
            employee.is_active === true &&
            employee.department === 'House Keeping'
          );
        });

        if (!selectedEmployee) {
          throw new Error('The selected employee is not an active House Keeping specialist in this company. Refresh the page and try again.');
        }

        assignedTo = selectedEmployee.id;
      }

      var insertResult = await db
        .from('tasks')
        .insert({
          ...tenantPayload(),
          property_id: propertyId,
          assigned_to: assignedTo,
          created_by: userId,
          title: title,
          description: description || null,
          priority: priority,
          status: 'Pending',
          due_date: dueDate,
          notes: notes || null
        })
        .select('id')
        .single();

      if (insertResult.error) throw insertResult.error;

      var taskId = insertResult.data.id;

      var hkInsert = await db
        .from('housekeeping_tasks')
        .insert({
          task_id: taskId,
          trigger_source: 'Manual',
          inspection_required: false,
          inspection_status: 'Not Required'
        });

      if (hkInsert.error) {

        await db
          .from('tasks')
          .delete()
          .eq('id', taskId)
          .eq(scopeField(), scopeValue());

        throw hkInsert.error;
      }

      var propertyUpdate = await db
        .from('properties')
        .update({
          cleaning_status: 'Dirty'
        })
        .eq('id', propertyId)
        .eq(scopeField(), scopeValue());

      if (propertyUpdate.error) {
        console.error(
          'StayFlow Housekeeping: Property cleaning status update failed.',
          propertyUpdate.error
        );
      }

      if (!assignedTo && !isIndividualSaas) {
        await notifyManagersNoSpecialist({
          id: taskId,
          property_id: propertyId
        });
      }

      closeModal();

      $('sf-hk-form-property').value = '';
      if ($('sf-hk-form-assigned-to')) $('sf-hk-form-assigned-to').value = 'auto';
      $('sf-hk-form-title').value = '';
      $('sf-hk-form-description').value = '';
      $('sf-hk-form-priority').value = 'Medium';
      $('sf-hk-form-due-date').value = '';
      $('sf-hk-form-notes').value = '';

      await loadProperties();
      await loadTasks();

      renderStatistics();
      renderCleaningOverview();
      renderTasks();

      showNotice(
        assignedTo
          ? 'Cleaning task created and assigned successfully.'
          : 'Cleaning task created. No active House Keeping specialist is available, so the task remains unassigned.',
        assignedTo ? 'success' : 'info'
      );

    } catch (error) {

      console.error('StayFlow Housekeeping Error:', error);

      showFormMessage(
        error.message || 'Unable to create cleaning task.',
        'error'
      );

    } finally {

      setButtonLoading(
        button,
        false,
        'Creating...',
        'Create Task'
      );
    }
  }

  /* ========================================
     UPDATE TASK STATUS
  ======================================== */

  async function updateTaskStatus(taskId, newStatus) {

    var task = tasks.find(function (item) {
      return item.id === taskId;
    });

    if (!task) return;

    if (
      newStatus !== 'In Progress' &&
      newStatus !== 'Completed'
    ) {
      return;
    }

    if (
      newStatus === 'In Progress' &&
      task.status !== 'Pending'
    ) {
      return;
    }

    if (
      newStatus === 'Completed' &&
      task.status !== 'In Progress'
    ) {
      return;
    }

    if (
      !isManager &&
      task.assigned_to !== userId
    ) {
      showNotice(
        'You can only update tasks assigned to you.',
        'error'
      );
      return;
    }

    var confirmed = await showWorkflowConfirmation(newStatus);
    if (!confirmed) return;

    var actionButton = root.querySelector(
      '[data-action="' + (newStatus === 'Completed' ? 'complete' : 'start') + '"][data-id="' + taskId + '"]'
    );

    if (actionButton) {
      actionButton.disabled = true;
      actionButton.textContent = newStatus === 'Completed' ? 'Completing...' : 'Starting...';
    }

    try {
      // Execute the workflow immediately. No browser confirm dialog.
      var result = await db
        .from('tasks')
        .update({
          status: newStatus,
          completed_at: newStatus === 'Completed' ? new Date().toISOString() : null
        })
        .eq('id', taskId)
        .eq(scopeField(), scopeValue())
        .select('id, status')
        .maybeSingle();

      if (result.error) throw result.error;

      if (!result.data) {
        throw new Error(
          'The task was not updated. Check your permissions or refresh the page.'
        );
      }

      // Keep the unit cleaning status synchronized with the task workflow.
      var propertyResult = await db
        .from('properties')
        .update({
          cleaning_status: newStatus === 'Completed' ? 'Clean' : 'Cleaning'
        })
        .eq('id', task.property_id)
        .eq(scopeField(), scopeValue())
        .select('id')
        .maybeSingle();

      if (propertyResult.error) throw propertyResult.error;

      if (!propertyResult.data) {
        throw new Error(
          'The task status was saved, but the unit cleaning status could not be updated. Please refresh and contact an administrator.'
        );
      }

      await loadProperties();
      await loadTasks();

      renderStatistics();
      renderCleaningOverview();
      renderTasks();

      showNotice(
        newStatus === 'Completed'
          ? 'Cleaning completed. The unit is now marked as Clean.'
          : 'Cleaning started successfully. The unit is now marked as Cleaning.',
        'success'
      );

    } catch (error) {
      console.error('StayFlow Housekeeping Error:', error);

      showNotice(
        error.message || 'Unable to update task status.',
        'error'
      );

      if (actionButton) {
        actionButton.disabled = false;
        actionButton.textContent = newStatus === 'Completed' ? 'Complete' : 'Start';
      }
    }
  }

  /* ========================================
     FINANCIAL CLOSE / EXPENSE INTEGRATION
  ======================================== */

  function openFinancialCloseModal(task, hk) {
    return new Promise(function (resolve) {
      var overlay = document.createElement('div');
      overlay.className = 'sf-hk-financial-overlay';
      overlay.innerHTML =
        '<section class="sf-hk-financial-dialog" role="dialog" aria-modal="true" aria-labelledby="sf-hk-financial-title">' +
          '<div class="sf-hk-financial-mark">↗</div>' +
          '<h2 id="sf-hk-financial-title">Close Financially</h2>' +
          '<p class="sf-hk-financial-subtitle">' + escapeHTML(task.title || 'Housekeeping task') + '</p>' +
          '<div class="sf-hk-financial-field"><label for="sf-hk-financial-cost">Actual housekeeping cost (EGP)</label>' +
          '<input id="sf-hk-financial-cost" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" value="' +
          (hk.actual_cost == null ? '' : escapeHTML(String(hk.actual_cost))) + '"></div>' +
          '<div class="sf-hk-financial-field"><label for="sf-hk-financial-notes">Closure notes <span>(optional)</span></label>' +
          '<textarea id="sf-hk-financial-notes" rows="3" placeholder="Add notes about the completed task...">' +
          escapeHTML(hk.closure_notes || '') + '</textarea></div>' +
          '<div class="sf-hk-financial-error" id="sf-hk-financial-error" role="alert" aria-live="polite"></div>' +
          '<div class="sf-hk-financial-actions">' +
            '<button type="button" class="sf-hk-financial-cancel">Cancel</button>' +
            '<button type="button" class="sf-hk-financial-submit">Close Financially</button>' +
          '</div>' +
        '</section>';

      var cost = overlay.querySelector('#sf-hk-financial-cost');
      var notes = overlay.querySelector('#sf-hk-financial-notes');
      var errorBox = overlay.querySelector('#sf-hk-financial-error');
      var submit = overlay.querySelector('.sf-hk-financial-submit');
      var cancel = overlay.querySelector('.sf-hk-financial-cancel');
      var finished = false;

      function finish(value) {
        if (finished) return;
        finished = true;
        document.removeEventListener('keydown', onKeyDown);
        overlay.remove();
        document.body.style.overflow = '';
        resolve(value);
      }
      function onKeyDown(event) {
        if (event.key === 'Escape' && !submit.disabled) finish(null);
      }
      cancel.addEventListener('click', function () { finish(null); });
      overlay.addEventListener('click', function (event) {
        if (event.target === overlay && !submit.disabled) finish(null);
      });
      submit.addEventListener('click', function () {
        var amount = Number(cost.value);
        if (cost.value.trim() === '' || !Number.isFinite(amount) || amount < 0) {
          errorBox.textContent = 'Enter a valid cost of zero or more.';
          errorBox.style.display = 'block';
          cost.focus();
          return;
        }
        finish({ cost: amount, notes: notes.value.trim() || null });
      });
      document.addEventListener('keydown', onKeyDown);
      document.body.appendChild(overlay);
      document.body.style.overflow = 'hidden';
      cost.focus();
    });
  }

  async function closeHousekeepingFinancially(taskId) {
    var task = tasks.find(function (item) { return item.id === taskId; });
    var hk = getHousekeeping(taskId);
    var employeeCanClose = hasFinancialClosePermission && task && task.assigned_to === userId;
    if (!isManager && !employeeCanClose) {
      showNotice('You do not have permission to financially close this task.', 'error');
      return;
    }
    if (!task || !hk || task.status !== 'Completed') {
      showNotice('Only completed housekeeping tasks can be financially closed.', 'error');
      return;
    }
    if (hk.financially_closed_at && !isManager) {
      showNotice('This task has already been financially closed. Contact a manager for adjustments.', 'error');
      return;
    }

    var values = await openFinancialCloseModal(task, hk);
    if (!values) return;

    var actionButton = document.querySelector('[data-action="financial-close"][data-id="' + taskId + '"]');
    if (actionButton) {
      actionButton.disabled = true;
      actionButton.textContent = 'Processing…';
    }
    showNotice('Saving financial close and creating the expense…', 'info');

    try {
      var result = await db.rpc(isIndividualSaas ? 'sf_housekeeping_close_task_personal' : (isManager ? 'sf_housekeeping_close_task' : 'sf_housekeeping_close_task_employee'), {
        p_task_id: taskId,
        p_actual_cost: values.cost,
        p_closure_notes: values.notes
      });
      if (result.error) throw result.error;

      await loadTasks();
      renderStatistics();
      renderCleaningOverview();
      renderTasks();

      showNotice(
        values.cost === 0
          ? 'Housekeeping task financially closed at EGP 0. No expense was created.'
          : 'Housekeeping expense created successfully. It remains unpaid until paid from Financial Management.',
        'success'
      );
    } catch (error) {
      console.error('StayFlow Housekeeping Financial Error:', error);
      var detail = error && (error.message || error.details || error.hint)
        ? (error.message || error.details || error.hint)
        : 'Unknown database error';
      showNotice('Financial close failed: ' + detail, 'error');
      if (actionButton) {
        actionButton.disabled = false;
        actionButton.textContent = 'Close Financially';
      }
    }
  }

  /* ========================================
     UPLOAD HOUSEKEEPING PHOTO
  ======================================== */

  function chooseHousekeepingPhotoStage() {
    return new Promise(function(resolve) {
      var overlay=document.createElement('div');
      overlay.style.cssText='position:fixed;inset:0;z-index:100000;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(20,24,16,.48);backdrop-filter:blur(8px);';
      var dialog=document.createElement('div');
      dialog.style.cssText='width:min(420px,100%);background:#F7F4EC;color:#27301D;border:1px solid rgba(89,102,58,.25);border-radius:18px;padding:22px;box-shadow:0 18px 60px rgba(0,0,0,.22);';
      dialog.innerHTML='<h3 style="margin:0 0 8px;font-size:18px">Photo stage</h3><p style="margin:0 0 16px;color:#66705A">Choose where this photo belongs.</p><select id="sf-hk-photo-stage-choice" style="width:100%;padding:12px;border:1px solid #C8CDBB;border-radius:10px;background:#fff;color:#27301D"><option value="Before">Before</option><option value="During" selected>During</option><option value="After">After</option></select><div style="display:flex;justify-content:flex-end;gap:10px;margin-top:18px"><button type="button" data-cancel style="padding:10px 16px;border:1px solid #C8CDBB;border-radius:10px;background:transparent;color:#27301D">Cancel</button><button type="button" data-continue style="padding:10px 16px;border:0;border-radius:10px;background:#59663A;color:#F7F4EC;font-weight:600">Continue</button></div>';
      overlay.appendChild(dialog);document.body.appendChild(overlay);
      function finish(value){if(overlay.parentNode)overlay.parentNode.removeChild(overlay);resolve(value);}
      dialog.querySelector('[data-cancel]').addEventListener('click',function(){finish(null);});
      dialog.querySelector('[data-continue]').addEventListener('click',function(){finish(dialog.querySelector('#sf-hk-photo-stage-choice').value);});
      overlay.addEventListener('click',function(event){if(event.target===overlay)finish(null);});
    });
  }

  async function uploadTaskPhoto(taskId) {

    var task = tasks.find(function (item) {
      return item.id === taskId;
    });

    if (!task) return;

    if (
      !isManager &&
      task.assigned_to !== userId
    ) {
      showNotice(
        'You can only upload photos for tasks assigned to you.',
        'error'
      );
      return;
    }

    var stage = await chooseHousekeepingPhotoStage();
    if (!stage) return;

    var property = getProperty(task.property_id);

    if (!property) {
      showNotice('Property not found.', 'error');
      return;
    }

    var fileInput = document.createElement('input');

    fileInput.type = 'file';
    fileInput.accept = 'image/jpeg,image/png,image/webp';
    fileInput.style.display = 'none';

    document.body.appendChild(fileInput);

    fileInput.addEventListener('change', async function () {

      var file = fileInput.files && fileInput.files[0];

      if (!file) {
        fileInput.remove();
        return;
      }

      var allowedTypes = [
        'image/jpeg',
        'image/png',
        'image/webp'
      ];

      if (!allowedTypes.includes(file.type)) {
        showNotice(
          'Only JPG, PNG, and WEBP images are allowed.',
          'error'
        );
        fileInput.remove();
        return;
      }

      if (file.size > 10 * 1024 * 1024) {
        showNotice(
          'Image size must not exceed 10 MB.',
          'error'
        );
        fileInput.remove();
        return;
      }

      try {

        showNotice('Uploading photo...', 'info');

        var safeName = file.name
          .replace(/[^a-zA-Z0-9._-]/g, '_');

        var filePath =
          scopeValue() + '/' +
          taskId + '/' +
          stage + '/' +
          Date.now() + '_' + safeName;

        var uploadResult = await db
          .storage
          .from('housekeeping-photos')
          .upload(filePath, file, {
            contentType: file.type,
            upsert: false
          });

        if (uploadResult.error) throw uploadResult.error;

        var photoResult = await db
          .from('housekeeping_task_photos')
          .insert({
            task_id: taskId,
            ...tenantPayload(),
            photo_stage: stage,
            storage_path: filePath,
            uploaded_by: userId
          });

        if (photoResult.error) {

          await db
            .storage
            .from('housekeeping-photos')
            .remove([filePath]);

          throw photoResult.error;
        }

        showNotice(
          stage + ' photo uploaded successfully.',
          'success'
        );

      } catch (error) {

        console.error('StayFlow Housekeeping Photo Error:', error);

        showNotice(
          error.message || 'Unable to upload photo.',
          'error'
        );

      } finally {
        fileInput.remove();
      }
    });

    fileInput.click();
  }

  /* ========================================
     EVENT BINDING
  ======================================== */

  function handleTaskAction(button) {
    var action=button.dataset.action, taskId=button.dataset.id;
    if(action==='create-for-unit'){
      if(!isManager)return;
      var propertyId=button.dataset.propertyId;
      var property=getProperty(propertyId);
      if(!property)return;
      $('sf-hk-form-property').value=propertyId;
      $('sf-hk-form-title').value='Unit Cleaning - '+getUnitName(property);
      $('sf-hk-form-description').value='Cleaning required for a unit currently marked as Dirty.';
      $('sf-hk-form-priority').value='Medium';
      showModal();
      return;
    }
    if(action==='start') updateTaskStatus(taskId,'In Progress');
    if(action==='complete') updateTaskStatus(taskId,'Completed');
    if(action==='financial-close') closeHousekeepingFinancially(taskId);
    if(action==='photos') uploadTaskPhoto(taskId);
  }

  function bindEvents() {

    var newButton = $('sf-hk-new-btn');

    if (newButton) {
      newButton.addEventListener('click', function () {
        if (!isManager) return;
        showModal();
      });
    }

    var closeButton = $('sf-hk-close-btn');

    if (closeButton) {
      closeButton.addEventListener('click', closeModal);
    }

    var cancelButton = $('sf-hk-cancel-btn');

    if (cancelButton) {
      cancelButton.addEventListener('click', closeModal);
    }

    var overlay = $('sf-hk-modal-overlay');

    if (overlay) {
      overlay.addEventListener('click', closeModal);
    }

    var saveButton = $('sf-hk-save-btn');

    if (saveButton) {
      saveButton.addEventListener('click', createTask);
    }

    [
      'sf-hk-search',
      'sf-hk-status-filter',
      'sf-hk-cleaning-filter',
      'sf-hk-property-filter',
      'sf-hk-employee-filter'
    ].forEach(function (id) {

      var element = $(id);

      if (!element) return;

      element.addEventListener(
        id === 'sf-hk-search' ? 'input' : 'change',
        renderTasks
      );
    });

    root.querySelectorAll('.sf-hk-view-btn').forEach(function(btn){
      btn.addEventListener('click',function(){hkView=btn.dataset.view;renderTasks();});
    });
    var board=$('sf-hk-board');
    if(board) board.addEventListener('click',function(event){
      var pageButton=event.target.closest('[data-board-page]');
      if(pageButton&&!pageButton.disabled){
        hkBoardPages[pageButton.dataset.boardPage]=Number(pageButton.dataset.page);
        renderTasks();
        return;
      }
      var actionButton=event.target.closest('[data-action]');
      if(actionButton) handleTaskAction(actionButton);
    });
    var listPager=$('sf-hk-list-pagination');
    if(listPager) listPager.addEventListener('click',function(event){
      var pageButton=event.target.closest('[data-list-page]');
      if(!pageButton||pageButton.disabled)return;
      hkListPage=Number(pageButton.dataset.listPage);renderTasks();
    });
    var tbody = $('sf-hk-tbody');

    if (tbody) {

      tbody.addEventListener('click', function (event) {
        var button=event.target.closest('[data-action][data-id]');
        if(button) handleTaskAction(button);
      });
    }

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') {
        closeModal();
      }
    });
  }

  /* ========================================
     START
  ======================================== */

  initialize().catch(function (error) {

    console.error('StayFlow Housekeeping Error:', error);

    showNotice(
      error.message || 'Unable to initialize Housekeeping.',
      'error'
    );
  });

})();
