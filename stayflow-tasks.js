
/* =========================================================
   STAYFLOW - TASKS MODULE
   Supabase Integration
   ========================================================= */

(function () {
  'use strict';

  var root = document.getElementById('sf-tasks');

  if (!root || root.dataset.initialized === '1') return;
  root.dataset.initialized = '1';

  var db = null;
  var currentUser = null;
  var currentProfile = null;
  var currentCompanyId = null;

  var isPlatformAdmin = false;
  var isCompanyManager = false;
  var canManageTasks = false;

  var tasks = [];
  var profiles = [];
  var properties = [];
  var companies = [];
  var comments = [];

  var editingTask = null;
  var selectedTask = null;
  var pendingDeleteTaskId = null;

  var currentPage = 1;
  var pageSize = 10;

  var allowedStatuses = [
    'Pending',
    'In Progress',
    'Completed',
    'Cancelled'
  ];

  var filters = {
    search: '',
    status: '',
    priority: '',
    assignee: '',
    property: '',
    company: ''
  };

  var $ = function (id) {
    return document.getElementById(id);
  };

  var getValue = function (id) {
    var el = $(id);
    return el ? String(el.value || '').trim() : '';
  };

  var setValue = function (id, value) {
    var el = $(id);
    if (el) el.value = value == null ? '' : value;
  };

  var setText = function (id, value) {
    var el = $(id);
    if (el) el.textContent = value == null ? '' : String(value);
  };

  var escapeHTML = function (value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (char) {
      return {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#039;'
      }[char];
    });
  };

  var showMessage = function (id, message, type) {
    var el = $(id);
    if (!el) return;

    el.textContent = message || '';
    el.className = el.className
      .replace(/\b(sf-message-success|sf-message-error|sf-message-info)\b/g, '')
      .trim();

    if (type) el.classList.add('sf-message-' + type);
    el.style.display = message ? 'block' : 'none';
  };

  var showModal = function (id) {
    var modal = $(id);
    if (!modal) return;

    modal.style.display = 'flex';
    modal.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
  };

  var hideModal = function (id) {
    var modal = $(id);
    if (!modal) return;

    modal.style.display = 'none';
    modal.setAttribute('aria-hidden', 'true');

    var anyOpen = [
      'sf-task-modal',
      'sf-task-details-modal',
      'sf-task-delete-modal'
    ].some(function (modalId) {
      var item = $(modalId);
      return item && item.style.display !== 'none';
    });

    if (!anyOpen) document.body.style.overflow = '';
  };

  var formatDate = function (value) {
    if (!value) return '—';

    var date = new Date(value + (String(value).length === 10 ? 'T00:00:00' : ''));

    if (isNaN(date.getTime())) return '—';

    return date.toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });
  };

  var isOverdue = function (task) {
    if (!task.due_date) return false;

    if (
      task.status === 'Completed' ||
      task.status === 'Cancelled'
    ) return false;

    var today = new Date();
    today.setHours(0, 0, 0, 0);

    var due = new Date(task.due_date + 'T00:00:00');

    return due < today;
  };

  var getProfileName = function (userId) {
    if (!userId) return 'Unassigned';

    var profile = profiles.find(function (item) {
      return item.id === userId;
    });

    return profile ? profile.full_name : 'Unknown User';
  };

  var getPropertyName = function (propertyId) {
    if (!propertyId) return '—';

    var property = properties.find(function (item) {
      return item.id === propertyId;
    });

    return property ? property.property_name : '—';
  };

  var getCompanyName = function (companyId) {
    var company = companies.find(function (item) {
      return item.id === companyId;
    });

    return company ? company.name : '—';
  };

  var statusClass = function (status) {
    var classes = {
      'Pending': 'sf-task-status-open',
      'In Progress': 'sf-task-status-progress',
      'Completed': 'sf-task-status-completed',
      'Cancelled': 'sf-task-status-cancelled'
    };

    return classes[status] || '';
  };

  var priorityClass = function (priority) {
    var classes = {
      'Low': 'sf-task-priority-low',
      'Medium': 'sf-task-priority-medium',
      'High': 'sf-task-priority-high',
      'Urgent': 'sf-task-priority-urgent'
    };

    return classes[priority] || '';
  };

  var notifyError = function (message) {
    console.error('[StayFlow Tasks]', message);
    alert(message);
  };

  /* =========================================================
     INITIALIZATION
     ========================================================= */

  async function initialize() {
    try {
      if (window.StayFlowReady) {
        await window.StayFlowReady;
      }

      db = window.StayFlowSupabase;

      if (!db) {
        throw new Error('Supabase connection is not available.');
      }

      var sessionResult = await db.auth.getSession();

      if (sessionResult.error) throw sessionResult.error;

      var session = sessionResult.data.session;

      if (!session || !session.user) {
        window.location.href = '/login';
        return;
      }

      currentUser = session.user;

      var profileResult = await db
        .from('profiles')
        .select('id, company_id, full_name, role, is_active, is_super_admin, is_platform_admin')
        .eq('id', currentUser.id)
        .maybeSingle();

      if (profileResult.error) throw profileResult.error;

      currentProfile = profileResult.data;

      if (!currentProfile || !currentProfile.is_active) {
        window.location.href = '/login';
        return;
      }

      currentCompanyId = currentProfile.company_id;

      isPlatformAdmin = currentProfile.is_platform_admin === true;

      isCompanyManager =
        currentProfile.role === 'owner' ||
        currentProfile.role === 'admin' ||
        currentProfile.is_super_admin === true;

      canManageTasks = isPlatformAdmin || isCompanyManager;

      await loadCompanies();
      await loadReferenceData();
      bindEvents();
      applyPermissions();
      await loadTasks();

    } catch (error) {
      console.error('Tasks initialization failed:', error);
      notifyError('Unable to load Tasks. Please refresh the page.');
    }
  }

  /* =========================================================
     REFERENCE DATA
     ========================================================= */

  async function loadCompanies() {
    if (!isPlatformAdmin) return;

    var result = await db
      .from('companies')
      .select('id, name, is_active')
      .eq('is_active', true)
      .order('name');

    if (result.error) throw result.error;

    companies = result.data || [];

    populateCompanyControls();
  }

  function populateCompanyControls() {
    var filterSelect = $('sf-task-company-filter');
    var modalSelect = $('sf-task-company');

    [filterSelect, modalSelect].forEach(function (select) {
      if (!select) return;

      var firstOption = select.options[0]
        ? select.options[0].outerHTML
        : '<option value="">Select company</option>';

      select.innerHTML = firstOption;

      companies.forEach(function (company) {
        var option = document.createElement('option');
        option.value = company.id;
        option.textContent = company.name;
        select.appendChild(option);
      });
    });
  }

  async function loadReferenceData(companyId) {
    var targetCompanyId = companyId || '';

    if (isPlatformAdmin && (!targetCompanyId || targetCompanyId === 'all')) {
      profiles = [];
      properties = [];
      populateAssigneeControls();
      populatePropertyControls();
      return;
    }

    var profileQuery = db
      .from('profiles')
      .select('id, company_id, full_name, role, is_active, is_super_admin, is_platform_admin')
      .eq('is_active', true)
      .order('full_name');

    var propertyQuery = db
      .from('properties')
      .select('id, company_id, property_name, status')
      .order('property_name');

    if (!isPlatformAdmin) {
      profileQuery = profileQuery.eq('company_id', currentCompanyId);
      propertyQuery = propertyQuery.eq('company_id', currentCompanyId);
    } else {
      profileQuery = profileQuery.eq('company_id', targetCompanyId);
      propertyQuery = propertyQuery.eq('company_id', targetCompanyId);
    }

    var results = await Promise.all([profileQuery, propertyQuery]);

    if (results[0].error) throw results[0].error;
    if (results[1].error) throw results[1].error;

    profiles = results[0].data || [];
    properties = results[1].data || [];

    populateAssigneeControls();
    populatePropertyControls();
  }

  function populateAssigneeControls() {
    var ids = [
      'sf-task-assignee',
      'sf-task-assignee-filter'
    ];

    ids.forEach(function (id) {
      var select = $(id);
      if (!select) return;

      var currentValue = select.value;
      var firstOption = select.options[0]
        ? select.options[0].outerHTML
        : '<option value="">All employees</option>';

      select.innerHTML = firstOption;

      profiles.forEach(function (profile) {
        var option = document.createElement('option');
        option.value = profile.id;
        option.textContent = profile.full_name || 'Unnamed User';
        select.appendChild(option);
      });

      if (currentValue) select.value = currentValue;
    });
  }

  function populatePropertyControls() {
    var ids = [
      'sf-task-property',
      'sf-task-property-filter'
    ];

    ids.forEach(function (id) {
      var select = $(id);
      if (!select) return;

      var currentValue = select.value;
      var firstOption = select.options[0]
        ? select.options[0].outerHTML
        : '<option value="">All properties</option>';

      select.innerHTML = firstOption;

      properties.forEach(function (property) {
        var option = document.createElement('option');
        option.value = property.id;
        option.textContent = property.property_name;
        select.appendChild(option);
      });

      if (currentValue) select.value = currentValue;
    });
  }

  /* =========================================================
     PERMISSIONS
     ========================================================= */

  function applyPermissions() {
    var createButton = $('sf-task-new-btn');

    if (createButton) {
      createButton.style.display = canManageTasks ? '' : 'none';
    }

    var companyFilter = $('sf-task-company-filter');
    var companyField = $('sf-task-company-field');

    if (companyFilter) {
      companyFilter.style.display = isPlatformAdmin ? '' : 'none';
    }

    if (companyField) {
      companyField.style.display = isPlatformAdmin ? '' : 'none';
    }
  }

  /* =========================================================
     LOAD TASKS
     ========================================================= */

  async function loadTasks() {
    try {
      var query = db
        .from('tasks')
        .select('*')
        .order('created_at', { ascending: false });

      if (!isPlatformAdmin) {
        query = query.eq('company_id', currentCompanyId);
      } else if (filters.company && filters.company !== 'all') {
        query = query.eq('company_id', filters.company);
      }

      var result = await query;

      if (result.error) throw result.error;

      tasks = result.data || [];

      renderStats();
      renderTasks();

    } catch (error) {
      console.error('Load tasks error:', error);
      notifyError('Could not load tasks. Please try again.');
    }
  }

  /* =========================================================
     STATISTICS
     ========================================================= */

  function renderStats() {
    var total = tasks.length;
    var open = 0;
    var progress = 0;
    var completed = 0;
    var overdue = 0;

    tasks.forEach(function (task) {
      if (task.status === 'Pending') open++;
      if (task.status === 'In Progress') progress++;
      if (task.status === 'Completed') completed++;
      if (isOverdue(task)) overdue++;
    });

    setText('sf-task-stat-total', total);
    setText('sf-task-stat-open', open);
    setText('sf-task-stat-progress', progress);
    setText('sf-task-stat-completed', completed);
    setText('sf-task-stat-overdue', overdue);
  }

  /* =========================================================
     FILTERING AND PAGINATION
     ========================================================= */

  function getFilteredTasks() {
    return tasks.filter(function (task) {
      if (filters.status && filters.status !== 'all' && task.status !== filters.status) return false;

      if (filters.priority && filters.priority !== 'all' && task.priority !== filters.priority) return false;

      if (filters.assignee && filters.assignee !== 'all' && task.assigned_to !== filters.assignee) return false;

      if (filters.property && filters.property !== 'all' && task.property_id !== filters.property) return false;

      if (
        isPlatformAdmin &&
        filters.company &&
        filters.company !== 'all' &&
        task.company_id !== filters.company
      ) return false;

      if (filters.search) {
        var searchText = filters.search.toLowerCase();

        var searchable = [
          task.title,
          task.description,
          task.notes,
          getProfileName(task.assigned_to),
          getPropertyName(task.property_id)
        ].join(' ').toLowerCase();

        if (!searchable.includes(searchText)) return false;
      }

      return true;
    });
  }

  /* =========================================================
     TASK ACTION BUTTONS
     ========================================================= */

  function renderTaskWorkflowButton(task) {
    // Only the employee assigned to this task can change its workflow status.
    if (!currentUser || task.assigned_to !== currentUser.id) {
      return '';
    }

    if (task.status === 'Pending') {
      return (
        '<button type="button" class="sf-task-action sf-task-accept-action" ' +
        'data-action="accept-task" data-id="' + escapeHTML(task.id) + '">' +
        'Accept Task</button>'
      );
    }

    if (task.status === 'In Progress') {
      return (
        '<button type="button" class="sf-task-action sf-task-complete-action" ' +
        'data-action="complete-task" data-id="' + escapeHTML(task.id) + '">' +
        'Complete Task</button>'
      );
    }

    return '';
  }

  async function updateTaskWorkflow(taskId, expectedStatus, newStatus, button) {
    if (!currentUser || !taskId) return;

    var task = tasks.find(function (item) {
      return item.id === taskId;
    });

    if (!task) {
      notifyError('Task not found. Please refresh the page.');
      return;
    }

    // Verify assignment on the client before attempting the update.
    if (task.assigned_to !== currentUser.id) {
      notifyError('You can only update tasks assigned to you.');
      return;
    }

    // Only the two defined workflow transitions are allowed.
    var validTransition =
      (expectedStatus === 'Pending' && newStatus === 'In Progress') ||
      (expectedStatus === 'In Progress' && newStatus === 'Completed');

    if (!validTransition || task.status !== expectedStatus) {
      notifyError('This task status has already changed. Please refresh the page.');
      await loadTasks();
      return;
    }

    if (button) {
      button.disabled = true;
      button.textContent = 'Updating...';
    }

    try {
      // The current status and assigned employee are checked again
      // in the database update to prevent stale or duplicate transitions.
      var result = await db
        .from('tasks')
        .update({ status: newStatus })
        .eq('id', taskId)
        .eq('assigned_to', currentUser.id)
        .eq('status', expectedStatus)
        .select()
        .maybeSingle();

      if (result.error) throw result.error;

      if (!result.data) {
        throw new Error(
          'Task was not updated. It may have been changed already, or you do not have permission.'
        );
      }

      await loadTasks();

    } catch (error) {
      console.error('Task workflow update error:', error);
      notifyError(error.message || 'Unable to update task status.');

      await loadTasks();

    } finally {
      if (button) button.disabled = false;
    }
  }

  /* =========================================================
     RENDER TASKS
     ========================================================= */

  function renderTasks() {
    var tbody = $('sf-tasks-tbody');
    if (!tbody) return;

    var filtered = getFilteredTasks();
    var totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));

    if (currentPage > totalPages) currentPage = totalPages;

    var start = (currentPage - 1) * pageSize;
    var visible = filtered.slice(start, start + pageSize);

    if (!visible.length) {
      tbody.innerHTML =
        '<tr><td colspan="8" class="sf-task-empty">No tasks found.</td></tr>';
      updatePagination(filtered.length, totalPages);
      return;
    }

    tbody.innerHTML = visible.map(function (task) {
      var overdue = isOverdue(task);
      var employee = getProfileName(task.assigned_to);
      var property = getPropertyName(task.property_id);

      var actions = '';

      // Managers retain their management actions.
      if (canManageTasks) {
        actions +=
          '<button type="button" class="sf-task-action sf-task-icon-btn sf-task-edit-icon" data-action="edit" data-id="' +
          escapeHTML(task.id) + '" aria-label="Edit task" title="Edit task">' +
          '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L8 18l-4 1 1-4Z"/></svg></button>';

        actions +=
          '<button type="button" class="sf-task-action sf-task-icon-btn sf-task-delete-action" data-action="delete" data-id="' +
          escapeHTML(task.id) + '" aria-label="Delete task" title="Delete task">' +
          '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="m19 6-1 14H6L5 6"/><path d="M10 11v5M14 11v5"/></svg></button>';
      }

      // The assigned employee gets the workflow button.
      // This also applies when a manager is assigned to their own task.
      actions += renderTaskWorkflowButton(task);

      return `
        <tr data-task-id="${escapeHTML(task.id)}">

          <td>
            <div class="sf-task-title-cell">
              <span class="sf-task-title-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24"><path d="M9 4.5h6"/><path d="M9 3h6a1.5 1.5 0 0 1 1.5 1.5V6H7.5V4.5A1.5 1.5 0 0 1 9 3Z"/><rect x="5" y="5" width="14" height="16" rx="2"/><path d="M8.5 11h7M8.5 15h7"/></svg>
              </span>
              <div class="sf-task-title-copy">
                <button type="button" class="sf-task-title-link"
                  data-action="details" data-id="${escapeHTML(task.id)}">
                  ${escapeHTML(task.title)}
                </button>
                ${task.description
                  ? '<div class="sf-task-description-preview">' +
                    escapeHTML(task.description) + '</div>'
                  : ''}
              </div>
            </div>
          </td>

          <td>${escapeHTML(employee)}</td>

          <td>${escapeHTML(property)}</td>

          <td>
            <span class="sf-task-priority sf-task-priority-pill ${priorityClass(task.priority)}">
              <svg class="sf-task-state-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 21V4"/><path d="M5 4c5-3 9 3 14 0v11c-5 3-9-3-14 0"/></svg>
              <span>${escapeHTML(task.priority || 'Medium')}</span>
            </span>
          </td>

          <td>
            <span class="${overdue ? 'sf-task-overdue' : ''}">
              ${formatDate(task.due_date)}
            </span>
            ${overdue ? '<small class="sf-task-overdue-label">Overdue</small>' : ''}
          </td>

          <td>
            <span class="sf-task-status sf-task-status-pill ${statusClass(task.status)}">
              ${task.status === 'Completed'
                ? '<svg class="sf-task-state-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m8 12 2.5 2.5L16.5 9"/></svg>'
                : task.status === 'In Progress'
                  ? '<svg class="sf-task-state-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 0 0-14-5L4 8"/><path d="M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14 5l2-2"/><path d="M20 20v-4h-4"/></svg>'
                  : task.status === 'Cancelled'
                    ? '<svg class="sf-task-state-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m9 9 6 6m0-6-6 6"/></svg>'
                    : '<svg class="sf-task-state-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>'}
              <span>${escapeHTML(task.status || 'Pending')}</span>
            </span>
          </td>

          <td>
            <button type="button" class="sf-task-action sf-task-icon-btn sf-task-view-icon"
              data-action="details" data-id="${escapeHTML(task.id)}"
              aria-label="View task" title="View task">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>
            </button>
          </td>

          <td>${actions || '—'}</td>

        </tr>
      `;
    }).join('');

    updatePagination(filtered.length, totalPages);
  }

  function updatePagination(total, totalPages) {
    var info = $('sf-tasks-pagination-info');
    var pageNumber = $('sf-tasks-page-number');
    var prev = $('sf-task-prev-page');
    var next = $('sf-task-next-page');

    if (info) {
      info.textContent = total
        ? 'Showing ' + total + ' tasks'
        : 'Showing 0 tasks';
    }

    if (pageNumber) {
      pageNumber.textContent = currentPage + ' / ' + totalPages;
    }

    if (prev) prev.disabled = currentPage <= 1;
    if (next) next.disabled = currentPage >= totalPages;
  }

  function applyFilters() {
    filters.search = getValue('sf-task-search').toLowerCase();

    var status = getValue('sf-task-status-filter');
    var priority = getValue('sf-task-priority-filter');
    var assignee = getValue('sf-task-assignee-filter');
    var property = getValue('sf-task-property-filter');
    var company = getValue('sf-task-company-filter');

    filters.status = status === 'all' ? '' : status;
    filters.priority = priority === 'all' ? '' : priority;
    filters.assignee = assignee === 'all' ? '' : assignee;
    filters.property = property === 'all' ? '' : property;

    filters.company = isPlatformAdmin && company !== 'all'
      ? company
      : '';

    currentPage = 1;
    renderTasks();
  }

  /* =========================================================
     CREATE / EDIT TASK MODAL
     ========================================================= */

  function clearTaskFields() {
    var fields = [
      'sf-task-title',
      'sf-task-description',
      'sf-task-priority',
      'sf-task-status',
      'sf-task-assignee',
      'sf-task-property',
      'sf-task-due-date',
      'sf-task-notes',
      'sf-task-company'
    ];

    fields.forEach(function (id) {
      var field = $(id);
      if (field) field.value = '';
    });

    var priority = $('sf-task-priority');
    if (priority) priority.value = 'Medium';

    var status = $('sf-task-status');
    if (status) status.value = 'Pending';
  }

  function resetTaskForm() {
    clearTaskFields();

    editingTask = null;

    setText('sf-task-modal-title', 'Create New Task');
    setText('sf-task-save-btn', 'Create Task');

    showMessage('sf-task-form-message', '', '');

    var notes = $('sf-task-notes');
    if (notes) notes.value = '';

    setTaskFormMode();
  }

  function setTaskFormMode() {
    var fields = [
      'sf-task-title',
      'sf-task-description',
      'sf-task-priority',
      'sf-task-assignee',
      'sf-task-property',
      'sf-task-due-date',
      'sf-task-notes'
    ];

    var isEmployeeEditing =
      editingTask &&
      !canManageTasks &&
      editingTask.assigned_to === currentUser.id;

    fields.forEach(function (id) {
      var field = $(id);
      if (field) field.disabled = !!isEmployeeEditing;
    });

    var status = $('sf-task-status');
    if (status) {
      status.disabled = !!isEmployeeEditing;

      Array.from(status.options).forEach(function (option) {
        option.disabled = !!isEmployeeEditing;
      });
    }

    var companySelect = $('sf-task-company');
    if (companySelect) {
      companySelect.disabled = !isPlatformAdmin;
    }
  }

  function openCreateTask() {
    if (!canManageTasks) return;

    resetTaskForm();

    if (isPlatformAdmin) {
      setValue('sf-task-company', filters.company || '');
    }

    showModal('sf-task-modal');
  }

  async function openEditTask(taskId) {
    var task = tasks.find(function (item) {
      return item.id === taskId;
    });

    if (!task) return;

    // Only managers can open the edit form.
    if (!canManageTasks) return;

    editingTask = task;

    if (isPlatformAdmin) {
      await loadReferenceData(task.company_id);
    }

    clearTaskFields();

    setText('sf-task-modal-title', 'Edit Task');
    setText('sf-task-save-btn', 'Save Changes');

    setValue('sf-task-title', task.title);
    setValue('sf-task-description', task.description);
    setValue('sf-task-priority', task.priority);
    setValue('sf-task-status', task.status);
    setValue('sf-task-assignee', task.assigned_to);
    setValue('sf-task-property', task.property_id);
    setValue('sf-task-due-date', task.due_date);
    setValue('sf-task-notes', task.notes);

    if (isPlatformAdmin) {
      setValue('sf-task-company', task.company_id);
    }

    showMessage('sf-task-form-message', '', '');
    setTaskFormMode();
    showModal('sf-task-modal');
  }

  async function saveTask(event) {
    if (event) event.preventDefault();

    if (!canManageTasks) {
      showMessage('sf-task-form-message', 'You do not have permission to create or edit tasks.', 'error');
      return;
    }

    var title = getValue('sf-task-title');

    if (!title) {
      showMessage('sf-task-form-message', 'Task title is required.', 'error');
      return;
    }

    var status = getValue('sf-task-status') || 'Pending';

    // Compatibility with older cached HTML versions.
    if (status === 'Open') status = 'Pending';

    if (allowedStatuses.indexOf(status) === -1) {
      showMessage(
        'sf-task-form-message',
        'Invalid task status. Please select a valid status.',
        'error'
      );
      return;
    }

    var targetCompanyId = isPlatformAdmin
      ? getValue('sf-task-company')
      : currentCompanyId;

    if (!targetCompanyId) {
      showMessage('sf-task-form-message', 'Please select a company.', 'error');
      return;
    }

    var payload = {
      company_id: targetCompanyId,
      title: title,
      description: getValue('sf-task-description') || null,
      notes: getValue('sf-task-notes') || null,
      priority: getValue('sf-task-priority') || 'Medium',
      status: status,
      assigned_to: getValue('sf-task-assignee') || null,
      property_id: getValue('sf-task-property') || null,
      due_date: getValue('sf-task-due-date') || null
    };

    console.log('TASK DATA BEFORE SAVE:', payload);

    var saveButton = $('sf-task-save-btn');

    if (saveButton) {
      saveButton.disabled = true;
      saveButton.textContent = 'Saving...';
    }

    try {
      var result;

      if (editingTask) {
        result = await db
          .from('tasks')
          .update(payload)
          .eq('id', editingTask.id)
          .select()
          .single();
      } else {
        payload.created_by = currentUser.id;

        result = await db
          .from('tasks')
          .insert(payload)
          .select()
          .single();
      }

      if (result.error) throw result.error;

      hideModal('sf-task-modal');
      editingTask = null;
      await loadTasks();

    } catch (error) {
      console.error('Save task error:', {
        message: error.message,
        details: error.details,
        hint: error.hint,
        code: error.code
      });

      showMessage(
        'sf-task-form-message',
        error.message || 'Unable to save task.',
        'error'
      );

    } finally {
      if (saveButton) {
        saveButton.disabled = false;
        saveButton.textContent = editingTask ? 'Save Changes' : 'Create Task';
      }
    }
  }

  /* =========================================================
     DELETE TASK
     ========================================================= */

  function askDeleteTask(taskId) {
    if (!canManageTasks) return;

    pendingDeleteTaskId = taskId;
    showModal('sf-task-delete-modal');
  }

  async function confirmDeleteTask() {
    if (!canManageTasks || !pendingDeleteTaskId) return;

    var button = $('sf-task-delete-confirm');
    if (button) button.disabled = true;

    try {
      var result = await db
        .from('tasks')
        .delete()
        .eq('id', pendingDeleteTaskId)
        .select('id');

      if (result.error) throw result.error;

      if (!result.data || !result.data.length) {
        throw new Error('Task could not be deleted. Check your permissions.');
      }

      pendingDeleteTaskId = null;
      hideModal('sf-task-delete-modal');
      await loadTasks();

    } catch (error) {
      console.error('Delete task error:', error);
      alert(error.message || 'Unable to delete task.');

    } finally {
      if (button) button.disabled = false;
    }
  }

  /* =========================================================
     TASK DETAILS
     ========================================================= */

  async function openTaskDetails(taskId) {
    var task = tasks.find(function (item) {
      return item.id === taskId;
    });

    if (!task) return;

    selectedTask = task;

    if (isPlatformAdmin) {
      await loadReferenceData(task.company_id);
    }

    var content = $('sf-task-details-content');

    if (content) {
      content.innerHTML = `
        <div class="sf-task-detail-item">
          <strong>Title</strong>
          <p>${escapeHTML(task.title)}</p>
        </div>
        <div class="sf-task-detail-item">
          <strong>Description</strong>
          <p>${escapeHTML(task.description || 'No description provided.')}</p>
        </div>
        <div class="sf-task-detail-grid">
          <div>
            <strong>Assigned To</strong>
            <p>${escapeHTML(getProfileName(task.assigned_to))}</p>
          </div>
          <div>
            <strong>Property</strong>
            <p>${escapeHTML(getPropertyName(task.property_id))}</p>
          </div>
          <div>
            <strong>Priority</strong>
            <p>${escapeHTML(task.priority || 'Medium')}</p>
          </div>
          <div>
            <strong>Status</strong>
            <p>${escapeHTML(task.status || 'Pending')}</p>
          </div>
          <div>
            <strong>Due Date</strong>
            <p>${formatDate(task.due_date)}</p>
          </div>
          ${isPlatformAdmin
            ? '<div><strong>Company</strong><p>' +
              escapeHTML(getCompanyName(task.company_id)) + '</p></div>'
            : ''}
        </div>
        <div class="sf-task-detail-item">
          <strong>Internal Notes</strong>
          <p>${escapeHTML(task.notes || 'No internal notes.')}</p>
        </div>
        <div class="sf-task-detail-item">
          <strong>Created</strong>
          <p>${formatDate(task.created_at)}</p>
        </div>
      `;
    }

    await loadComments(task.id);
    showModal('sf-task-details-modal');
  }

  /* =========================================================
     TASK COMMENTS
     ========================================================= */

  async function loadComments(taskId) {
    var list = $('sf-task-comments-list');

    if (list) {
      list.innerHTML = '<div class="sf-task-comments-loading">Loading comments...</div>';
    }

    var result = await db
      .from('task_comments')
      .select('id, company_id, task_id, author_id, comment, created_at')
      .eq('task_id', taskId)
      .order('created_at', { ascending: true });

    if (result.error) {
      console.error('Load comments error:', result.error);

      if (list) list.innerHTML = '<p>Unable to load comments.</p>';
      return;
    }

    comments = result.data || [];
    renderComments();
  }

  function renderComments() {
    var list = $('sf-task-comments-list');
    if (!list) return;

    setText('sf-task-comments-count', comments.length);

    if (!comments.length) {
      list.innerHTML = '<div class="sf-task-comments-empty">No comments yet.</div>';
      return;
    }

    list.innerHTML = comments.map(function (comment) {
      var author = getProfileName(comment.author_id);

      return `
        <div class="sf-task-comment">
          <div class="sf-task-comment-header">
            <strong>${escapeHTML(author)}</strong>
            <small>${formatDate(comment.created_at)}</small>
          </div>
          <p>${escapeHTML(comment.comment)}</p>
          ${comment.author_id === currentUser.id || canManageTasks
            ? '<button type="button" class="sf-task-comment-delete" data-action="delete-comment" data-id="' +
              escapeHTML(comment.id) + '">Delete</button>'
            : ''}
        </div>
      `;
    }).join('');
  }

  async function addComment(event) {
    if (event) event.preventDefault();

    if (!selectedTask) return;

    var input = $('sf-task-comment-input');
    var commentText = input ? input.value.trim() : '';

    if (!commentText) {
      showMessage('sf-task-comment-message', 'Write a comment first.', 'error');
      return;
    }

    var button = $('sf-task-comment-submit');
    if (button) button.disabled = true;

    try {
      var result = await db
        .from('task_comments')
        .insert({
          company_id: selectedTask.company_id,
          task_id: selectedTask.id,
          author_id: currentUser.id,
          comment: commentText
        })
        .select()
        .single();

      if (result.error) throw result.error;

      if (input) input.value = '';

      showMessage('sf-task-comment-message', '', '');
      await loadComments(selectedTask.id);

    } catch (error) {
      console.error('Add comment error:', error);
      showMessage('sf-task-comment-message', error.message || 'Unable to add comment.', 'error');

    } finally {
      if (button) button.disabled = false;
    }
  }

  async function deleteComment(commentId) {
    if (!selectedTask) return;

    var comment = comments.find(function (item) {
      return item.id === commentId;
    });

    if (!comment) return;

    if (
      comment.author_id !== currentUser.id &&
      !canManageTasks
    ) return;

    if (!confirm('Delete this comment?')) return;

    var result = await db
      .from('task_comments')
      .delete()
      .eq('id', commentId)
      .select('id');

    if (result.error) {
      alert(result.error.message || 'Unable to delete comment.');
      return;
    }

    await loadComments(selectedTask.id);
  }

  /* =========================================================
     EVENT HANDLERS
     ========================================================= */

  function bindEvents() {
    var createButton = $('sf-task-new-btn');

    if (createButton) {
      createButton.addEventListener('click', openCreateTask);
    }

    [
      'sf-task-modal-overlay',
      'sf-task-details-overlay',
      'sf-task-delete-overlay'
    ].forEach(function (id) {
      var overlay = $(id);
      if (!overlay) return;

      overlay.addEventListener('click', function () {
        var modal = overlay.closest('.sf-task-modal');
        if (modal) hideModal(modal.id);
      });
    });

    var saveButton = $('sf-task-save-btn');

    if (saveButton) {
      saveButton.addEventListener('click', saveTask);
    }

    // The HTML uses a button, not a form, for comment submission.
    var commentButton = $('sf-task-comment-submit');

    if (commentButton) {
      commentButton.addEventListener('click', addComment);
    }

    var search = $('sf-task-search');

    if (search) {
      search.addEventListener('input', applyFilters);
    }

    [
      'sf-task-status-filter',
      'sf-task-priority-filter',
      'sf-task-assignee-filter',
      'sf-task-property-filter'
    ].forEach(function (id) {
      var el = $(id);
      if (el) el.addEventListener('change', applyFilters);
    });

    var companyFilter = $('sf-task-company-filter');

    if (companyFilter) {
      companyFilter.addEventListener('change', async function () {
        var selectedCompany = companyFilter.value;

        filters.company = selectedCompany === 'all' ? '' : selectedCompany;

        currentPage = 1;

        await loadReferenceData(filters.company);
        await loadTasks();
      });
    }

    var companySelect = $('sf-task-company');

    if (companySelect) {
      companySelect.addEventListener('change', async function () {
        await loadReferenceData(companySelect.value);
      });
    }

    var prev = $('sf-task-prev-page');

    if (prev) {
      prev.addEventListener('click', function () {
        if (currentPage > 1) {
          currentPage--;
          renderTasks();
        }
      });
    }

    var next = $('sf-task-next-page');

    if (next) {
      next.addEventListener('click', function () {
        var totalPages = Math.max(1, Math.ceil(getFilteredTasks().length / pageSize));

        if (currentPage < totalPages) {
          currentPage++;
          renderTasks();
        }
      });
    }

    var closeIds = [
      'sf-task-close-btn',
      'sf-task-cancel-btn',
      'sf-task-details-close-btn',
      'sf-task-delete-cancel',
      'sf-task-delete-close'
    ];

    closeIds.forEach(function (id) {
      var el = $(id);
      if (!el) return;

      el.addEventListener('click', function () {
        hideModal(
          id.indexOf('details') !== -1
            ? 'sf-task-details-modal'
            : id.indexOf('delete') !== -1
              ? 'sf-task-delete-modal'
              : 'sf-task-modal'
        );
      });
    });

    var deleteConfirm = $('sf-task-delete-confirm');

    if (deleteConfirm) {
      deleteConfirm.addEventListener('click', confirmDeleteTask);
    }

    // Event delegation for task and comment actions.
    root.addEventListener('click', function (event) {
      var button = event.target.closest('[data-action]');
      if (!button || !root.contains(button)) return;

      var action = button.dataset.action;
      var id = button.dataset.id;

      if (action === 'details') {
        openTaskDetails(id);

      } else if (action === 'edit') {
        openEditTask(id);

      } else if (action === 'delete') {
        askDeleteTask(id);

      } else if (action === 'delete-comment') {
        deleteComment(id);

      } else if (action === 'accept-task') {
        updateTaskWorkflow(id, 'Pending', 'In Progress', button);

      } else if (action === 'complete-task') {
        updateTaskWorkflow(id, 'In Progress', 'Completed', button);
      }
    });

    // Close a modal when its backdrop is clicked.
    [
      'sf-task-modal',
      'sf-task-details-modal',
      'sf-task-delete-modal'
    ].forEach(function (id) {
      var modal = $(id);
      if (!modal) return;

      modal.addEventListener('click', function (event) {
        if (event.target === modal) hideModal(id);
      });
    });

    // Escape key closes the currently open modal.
    document.addEventListener('keydown', function (event) {
      if (event.key !== 'Escape') return;

      [
        'sf-task-delete-modal',
        'sf-task-details-modal',
        'sf-task-modal'
      ].forEach(function (id) {
        var modal = $(id);

        if (modal && modal.style.display !== 'none') {
          hideModal(id);
        }
      });
    });
  }

  /* =========================================================
     START
     ========================================================= */

  initialize();

})();
