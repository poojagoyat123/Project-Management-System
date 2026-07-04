/* ==========================================================================
   ORBIT — Project Management System
   Vanilla JS application logic. Organized into clearly labeled sections:
   1. State & Constants        5. Projects (CRUD + render)
   2. Storage Helpers          6. Project Detail / Tasks (CRUD + render)
   3. Utilities                7. Calendar
   4. Dashboard                8. Analytics (Chart.js)  9. Export  10. Init
   ========================================================================== */

/* ==========================================================================
   1. STATE & CONSTANTS
   ========================================================================== */
const STORAGE_KEY = 'orbit_pms_projects_v1';
const THEME_KEY = 'orbit_pms_theme';

const PRIORITY_ORDER = { High: 3, Medium: 2, Low: 1 };

let state = {
  projects: [],           // array of project objects (see createProject)
  currentProjectId: null,  // project open in the detail modal
  calendarDate: new Date(), // month currently shown in calendar
  editingTaskId: null,
  editingProjectId: null,
  deleteContext: null      // { type: 'project'|'task', id, projectId? }
};

let charts = {}; // holds Chart.js instances so we can destroy/update them

/* ==========================================================================
   2. STORAGE HELPERS
   ========================================================================== */
function loadProjects() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    console.error('Failed to parse stored data', e);
    return null;
  }
}

function saveProjects() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state.projects));
  updateLastUpdatedStamp();
}

function updateLastUpdatedStamp() {
  const now = new Date();
  const stamp = now.toLocaleString(undefined, {
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'
  });
  document.getElementById('lastUpdatedText').textContent = `Saved ${stamp}`;
  document.getElementById('footerLastUpdated').textContent = `Last updated: ${stamp}`;
}

/* ==========================================================================
   3. UTILITIES
   ========================================================================== */
function uid() {
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
}

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function parseISO(dateStr) {
  // Parse a YYYY-MM-DD string as a local date (avoids UTC offset bugs)
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function formatDate(dateStr) {
  if (!dateStr) return '—';
  return parseISO(dateStr).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function isTaskOverdue(task) {
  if (task.status === 'Completed' || task.completed) return false;
  const due = parseISO(task.dueDate);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return due < today;
}

function priorityClass(priority) {
  return { High: 'badge-high', Medium: 'badge-medium', Low: 'badge-low' }[priority] || 'badge-medium';
}

function statusClass(status) {
  if (status === 'Completed') return 'badge-status completed';
  if (status === 'In Progress') return 'badge-status inprogress';
  return 'badge-status';
}

function colorForStatus(status) {
  if (status === 'Completed') return 'var(--green)';
  if (status === 'In Progress') return 'var(--blue)';
  return 'var(--text-tertiary)';
}

function projectProgress(project) {
  if (!project.tasks.length) return 0;
  const done = project.tasks.filter(t => t.status === 'Completed').length;
  return Math.round((done / project.tasks.length) * 100);
}

function getProject(id) {
  return state.projects.find(p => p.id === id);
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str ?? '';
  return div.innerHTML;
}

/* ---- Toast notifications ---- */
function showToast(message, type = 'info') {
  const icons = {
    success: 'fa-circle-check',
    error: 'fa-circle-xmark',
    info: 'fa-circle-info',
    warning: 'fa-triangle-exclamation'
  };
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.innerHTML = `<i class="fa-solid ${icons[type] || icons.info}"></i><span>${escapeHtml(message)}</span>`;
  document.getElementById('toastContainer').appendChild(toast);
  setTimeout(() => {
    toast.classList.add('hide');
    setTimeout(() => toast.remove(), 300);
  }, 3200);
}

/* ---- Confirm dialog (Promise-based) ---- */
function confirmDialog(title, message) {
  return new Promise((resolve) => {
    const overlay = document.getElementById('confirmOverlay');
    document.getElementById('confirmTitle').textContent = title;
    document.getElementById('confirmMessage').textContent = message;
    overlay.classList.add('open');

    const okBtn = document.getElementById('confirmOkBtn');
    const cancelBtn = document.getElementById('confirmCancelBtn');

    function cleanup(result) {
      overlay.classList.remove('open');
      okBtn.removeEventListener('click', onOk);
      cancelBtn.removeEventListener('click', onCancel);
      resolve(result);
    }
    function onOk() { cleanup(true); }
    function onCancel() { cleanup(false); }

    okBtn.addEventListener('click', onOk);
    cancelBtn.addEventListener('click', onCancel);
  });
}

/* ---- Animated counters ---- */
function animateCounter(el, target, suffix = '') {
  const start = 0;
  const duration = 900;
  const startTime = performance.now();
  function step(now) {
    const progress = Math.min((now - startTime) / duration, 1);
    const eased = 1 - Math.pow(1 - progress, 3); // ease-out cubic
    const value = Math.round(start + (target - start) * eased);
    el.textContent = value + suffix;
    if (progress < 1) requestAnimationFrame(step);
  }
  requestAnimationFrame(step);
}

/* ==========================================================================
   NAVIGATION
   ========================================================================== */
function switchView(viewName) {
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.getElementById(`view-${viewName}`).classList.add('active');
  document.querySelectorAll('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.view === viewName));
  window.scrollTo({ top: 0, behavior: 'smooth' });

  if (viewName === 'dashboard') renderDashboard();
  if (viewName === 'projects') renderProjectsView();
  if (viewName === 'calendar') renderCalendar();
  if (viewName === 'analytics') renderAnalytics();

  // Close mobile sidebar after navigating
  document.getElementById('sidebar').classList.remove('open');
}

/* ==========================================================================
   4. DASHBOARD
   ========================================================================== */
function renderDashboard() {
  const allTasks = state.projects.flatMap(p => p.tasks);
  const completed = allTasks.filter(t => t.status === 'Completed');
  const pending = allTasks.filter(t => t.status !== 'Completed');
  const overdue = allTasks.filter(isTaskOverdue);
  const completionRate = allTasks.length ? Math.round((completed.length / allTasks.length) * 100) : 0;

  animateCounter(document.getElementById('statTotalProjects'), state.projects.length);
  animateCounter(document.getElementById('statTotalTasks'), allTasks.length);
  animateCounter(document.getElementById('statCompletedTasks'), completed.length);
  animateCounter(document.getElementById('statPendingTasks'), pending.length);
  animateCounter(document.getElementById('statOverdueTasks'), overdue.length);
  animateCounter(document.getElementById('statCompletionRate'), completionRate, '%');

  // Recent projects (last 5 by start date, most recent first)
  const recentList = document.getElementById('recentProjectsList');
  const recent = [...state.projects]
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    .slice(0, 5);

  if (!recent.length) {
    recentList.innerHTML = `<p style="color:var(--text-tertiary); font-size:0.85rem; padding: 10px 0;">No projects yet — create one to see it here.</p>`;
  } else {
    recentList.innerHTML = recent.map(p => `
      <div class="mini-project-row" data-open-project="${p.id}">
        <span class="mini-project-dot" style="background:${colorForStatus(p.status)}"></span>
        <div class="mini-project-info">
          <strong>${escapeHtml(p.name)}</strong>
          <span>${escapeHtml(p.category)} • ${p.status}</span>
        </div>
        <span class="mini-progress-ring">${projectProgress(p)}%</span>
      </div>
    `).join('');
  }

  // Upcoming tasks (next 6 by due date, not completed, sorted soonest first)
  const upcomingList = document.getElementById('upcomingTasksList');
  const upcoming = state.projects
    .flatMap(p => p.tasks.map(t => ({ ...t, projectName: p.name, projectId: p.id })))
    .filter(t => t.status !== 'Completed')
    .sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate))
    .slice(0, 6);

  if (!upcoming.length) {
    upcomingList.innerHTML = `<p style="color:var(--text-tertiary); font-size:0.85rem; padding: 10px 0;">Nothing due — you're all caught up.</p>`;
  } else {
    upcomingList.innerHTML = upcoming.map(t => `
      <div class="mini-task-row" data-open-project="${t.projectId}">
        <span class="mini-task-check" style="background:${isTaskOverdue(t) ? 'var(--red)' : 'var(--amber)'}"></span>
        <div class="mini-task-info">
          <strong>${escapeHtml(t.name)}</strong>
          <span>${escapeHtml(t.projectName)} • Due ${formatDate(t.dueDate)}</span>
        </div>
        <span class="badge-mini ${priorityClass(t.priority)}">${t.priority}</span>
      </div>
    `).join('');
  }

  // Wire clicks to open project detail
  recentList.querySelectorAll('[data-open-project]').forEach(el =>
    el.addEventListener('click', () => openProjectDetail(el.dataset.openProject)));
  upcomingList.querySelectorAll('[data-open-project]').forEach(el =>
    el.addEventListener('click', () => openProjectDetail(el.dataset.openProject)));
}

/* ==========================================================================
   5. PROJECTS — render, filter, CRUD
   ========================================================================== */
function populateCategoryFilters() {
  const categories = [...new Set(state.projects.map(p => p.category).filter(Boolean))].sort();
  const filterSelect = document.getElementById('filterCategory');
  const datalist = document.getElementById('categorySuggestions');
  const currentVal = filterSelect.value;

  filterSelect.innerHTML = `<option value="">All Categories</option>` +
    categories.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
  filterSelect.value = currentVal;

  datalist.innerHTML = categories.map(c => `<option value="${escapeHtml(c)}"></option>`).join('');
}

function renderProjectsView() {
  populateCategoryFilters();

  const search = document.getElementById('projectSearchInput').value.trim().toLowerCase();
  const statusFilter = document.getElementById('filterStatus').value;
  const priorityFilter = document.getElementById('filterPriority').value;
  const categoryFilter = document.getElementById('filterCategory').value;

  let list = state.projects.filter(p => {
    if (search && !(p.name.toLowerCase().includes(search) || p.description.toLowerCase().includes(search))) return false;
    if (statusFilter && p.status !== statusFilter) return false;
    if (priorityFilter && p.priority !== priorityFilter) return false;
    if (categoryFilter && p.category !== categoryFilter) return false;
    return true;
  });

  // Sort: priority desc, then soonest end date
  list = list.sort((a, b) => PRIORITY_ORDER[b.priority] - PRIORITY_ORDER[a.priority] || new Date(a.endDate) - new Date(b.endDate));

  const grid = document.getElementById('projectsGrid');
  const emptyState = document.getElementById('projectsEmptyState');

  if (!list.length) {
    grid.innerHTML = '';
    emptyState.style.display = state.projects.length ? 'none' : 'flex';
    if (state.projects.length) {
      grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">
        <div class="empty-illustration"><i class="fa-solid fa-filter-circle-xmark"></i></div>
        <h3>No projects match your filters</h3>
        <p>Try adjusting your search or filters.</p>
      </div>`;
      emptyState.style.display = 'none';
    }
    return;
  }
  emptyState.style.display = 'none';

  grid.innerHTML = list.map(p => {
    const progress = projectProgress(p);
    return `
    <div class="project-card" data-open-project="${p.id}">
      <div class="project-card-top">
        <div>
          <div class="project-card-title">${escapeHtml(p.name)}</div>
          <div class="project-card-cat">${escapeHtml(p.category)}</div>
        </div>
        <div class="card-actions">
          <button data-edit-project="${p.id}" title="Edit"><i class="fa-solid fa-pen"></i></button>
          <button data-delete-project="${p.id}" class="danger" title="Delete"><i class="fa-solid fa-trash"></i></button>
        </div>
      </div>
      <p class="project-card-desc">${escapeHtml(p.description) || 'No description provided.'}</p>
      <div class="card-badges">
        <span class="badge ${priorityClass(p.priority)}">${p.priority}</span>
        <span class="badge ${statusClass(p.status)}">${p.status}</span>
      </div>
      <div class="card-progress-row">
        <div class="progress-bar-track"><div class="progress-bar-fill" style="width:${progress}%"></div></div>
        <span class="progress-percent">${progress}%</span>
      </div>
      <div class="card-dates">
        <span><i class="fa-regular fa-calendar"></i> ${formatDate(p.startDate)}</span>
        <span>${formatDate(p.endDate)} <i class="fa-solid fa-flag-checkered"></i></span>
      </div>
    </div>`;
  }).join('');

  // Wire card interactions (open detail, edit, delete) — stopPropagation on action buttons
  grid.querySelectorAll('[data-open-project]').forEach(card => {
    card.addEventListener('click', (e) => {
      if (e.target.closest('[data-edit-project], [data-delete-project]')) return;
      openProjectDetail(card.dataset.openProject);
    });
  });
  grid.querySelectorAll('[data-edit-project]').forEach(btn =>
    btn.addEventListener('click', (e) => { e.stopPropagation(); openProjectModal(btn.dataset.editProject); }));
  grid.querySelectorAll('[data-delete-project]').forEach(btn =>
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      await deleteProjectFlow(btn.dataset.deleteProject);
    }));
}

function createProjectObject(data) {
  return {
    id: uid(),
    name: data.name,
    description: data.description,
    category: data.category,
    priority: data.priority,
    startDate: data.startDate,
    endDate: data.endDate,
    status: data.status,
    createdAt: Date.now(),
    tasks: []
  };
}

function openProjectModal(projectId = null) {
  const form = document.getElementById('projectForm');
  form.reset();
  state.editingProjectId = projectId;

  if (projectId) {
    const p = getProject(projectId);
    document.getElementById('projectModalTitle').textContent = 'Edit Project';
    document.getElementById('projectId').value = p.id;
    document.getElementById('projectName').value = p.name;
    document.getElementById('projectDescription').value = p.description;
    document.getElementById('projectCategory').value = p.category;
    document.getElementById('projectPriority').value = p.priority;
    document.getElementById('projectStartDate').value = p.startDate;
    document.getElementById('projectEndDate').value = p.endDate;
    document.getElementById('projectStatus').value = p.status;
  } else {
    document.getElementById('projectModalTitle').textContent = 'New Project';
    document.getElementById('projectId').value = '';
    document.getElementById('projectStartDate').value = todayISO();
  }
  populateCategoryFilters();
  document.getElementById('projectModalOverlay').classList.add('open');
  document.getElementById('projectName').focus();
}

function closeProjectModal() {
  document.getElementById('projectModalOverlay').classList.remove('open');
}

function handleProjectFormSubmit(e) {
  e.preventDefault();
  const id = document.getElementById('projectId').value;
  const startDate = document.getElementById('projectStartDate').value;
  const endDate = document.getElementById('projectEndDate').value;

  if (new Date(endDate) < new Date(startDate)) {
    showToast('End date cannot be before the start date.', 'error');
    return;
  }

  const data = {
    name: document.getElementById('projectName').value.trim(),
    description: document.getElementById('projectDescription').value.trim(),
    category: document.getElementById('projectCategory').value.trim() || 'General',
    priority: document.getElementById('projectPriority').value,
    startDate, endDate,
    status: document.getElementById('projectStatus').value
  };

  if (id) {
    const p = getProject(id);
    Object.assign(p, data);
    showToast('Project updated successfully.', 'success');
  } else {
    state.projects.push(createProjectObject(data));
    showToast('Project created successfully.', 'success');
  }

  saveProjects();
  closeProjectModal();
  refreshAllViews();
}

async function deleteProjectFlow(id) {
  const p = getProject(id);
  if (!p) return;
  const ok = await confirmDialog('Delete this project?', `"${p.name}" and all ${p.tasks.length} of its tasks will be permanently removed.`);
  if (!ok) return;
  state.projects = state.projects.filter(proj => proj.id !== id);
  saveProjects();
  showToast('Project deleted.', 'success');
  document.getElementById('detailModalOverlay').classList.remove('open');
  refreshAllViews();
}

/* ==========================================================================
   6. PROJECT DETAIL / TASKS
   ========================================================================== */
function openProjectDetail(projectId) {
  state.currentProjectId = projectId;
  document.getElementById('taskSearchInput').value = '';
  document.getElementById('taskFilterStatus').value = '';
  document.getElementById('taskFilterPriority').value = '';
  renderProjectDetail();
  document.getElementById('detailModalOverlay').classList.add('open');
}

function renderProjectDetail() {
  const p = getProject(state.currentProjectId);
  if (!p) { document.getElementById('detailModalOverlay').classList.remove('open'); return; }

  document.getElementById('detailProjectName').textContent = p.name;
  document.getElementById('detailProjectMeta').textContent = `${p.category} • ${p.priority} Priority • ${p.status}`;
  document.getElementById('detailProjectDescription').textContent = p.description || 'No description provided.';

  const progress = projectProgress(p);
  document.getElementById('detailProgressFill').style.width = progress + '%';
  document.getElementById('detailProgressLabel').textContent = progress + '%';

  renderTaskList();
}

function renderTaskList() {
  const p = getProject(state.currentProjectId);
  if (!p) return;

  const search = document.getElementById('taskSearchInput').value.trim().toLowerCase();
  const statusFilter = document.getElementById('taskFilterStatus').value;
  const priorityFilter = document.getElementById('taskFilterPriority').value;

  let tasks = p.tasks.filter(t => {
    if (search && !(t.name.toLowerCase().includes(search) || (t.assignedTo || '').toLowerCase().includes(search))) return false;
    if (statusFilter && t.status !== statusFilter) return false;
    if (priorityFilter && t.priority !== priorityFilter) return false;
    return true;
  });

  tasks = tasks.sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate));

  const listEl = document.getElementById('taskList');
  const emptyEl = document.getElementById('tasksEmptyState');

  if (!tasks.length) {
    listEl.innerHTML = '';
    emptyEl.style.display = p.tasks.length ? 'none' : 'flex';
    if (p.tasks.length) {
      listEl.innerHTML = `<p style="color:var(--text-tertiary); font-size:0.85rem; text-align:center; padding: 20px 0;">No tasks match your search/filters.</p>`;
    }
    return;
  }
  emptyEl.style.display = 'none';

  listEl.innerHTML = tasks.map(t => {
    const overdue = isTaskOverdue(t);
    const checked = t.status === 'Completed';
    return `
    <div class="task-row ${checked ? 'completed' : ''}" data-task-id="${t.id}">
      <div class="task-checkbox ${checked ? 'checked' : ''}" data-toggle-task="${t.id}">
        <i class="fa-solid fa-check"></i>
      </div>
      <div class="task-info">
        <div class="task-name">${escapeHtml(t.name)}</div>
        <div class="task-meta">
          <span><i class="fa-regular fa-calendar"></i> ${formatDate(t.dueDate)}</span>
          ${t.assignedTo ? `<span><i class="fa-regular fa-user"></i> ${escapeHtml(t.assignedTo)}</span>` : ''}
          ${overdue ? `<span class="overdue"><i class="fa-solid fa-triangle-exclamation"></i> Overdue</span>` : ''}
        </div>
      </div>
      <span class="badge ${priorityClass(t.priority)}">${t.priority}</span>
      <span class="badge ${statusClass(t.status)}">${t.status}</span>
      <div class="task-actions">
        <button data-edit-task="${t.id}" title="Edit"><i class="fa-solid fa-pen"></i></button>
        <button data-delete-task="${t.id}" class="danger" title="Delete"><i class="fa-solid fa-trash"></i></button>
      </div>
    </div>`;
  }).join('');

  listEl.querySelectorAll('[data-toggle-task]').forEach(el =>
    el.addEventListener('click', () => toggleTaskComplete(el.dataset.toggleTask)));
  listEl.querySelectorAll('[data-edit-task]').forEach(btn =>
    btn.addEventListener('click', () => openTaskModal(btn.dataset.editTask)));
  listEl.querySelectorAll('[data-delete-task]').forEach(btn =>
    btn.addEventListener('click', () => deleteTaskFlow(btn.dataset.deleteTask)));
}

function toggleTaskComplete(taskId) {
  const p = getProject(state.currentProjectId);
  const t = p.tasks.find(tk => tk.id === taskId);
  if (!t) return;
  const nowCompleting = t.status !== 'Completed';
  t.status = nowCompleting ? 'Completed' : 'In Progress';
  t.completed = nowCompleting;
  t.completedAt = nowCompleting ? Date.now() : null;
  saveProjects();
  renderProjectDetail();
  refreshAllViews(true);
  showToast(nowCompleting ? 'Task marked complete!' : 'Task marked incomplete.', 'success');
}

function createTaskObject(data) {
  return {
    id: uid(),
    name: data.name,
    description: data.description,
    assignedTo: data.assignedTo,
    dueDate: data.dueDate,
    priority: data.priority,
    status: data.status,
    completed: data.status === 'Completed',
    completedAt: data.status === 'Completed' ? Date.now() : null,
    createdAt: Date.now()
  };
}

function openTaskModal(taskId = null) {
  const form = document.getElementById('taskForm');
  form.reset();
  state.editingTaskId = taskId;
  document.getElementById('taskProjectId').value = state.currentProjectId;

  if (taskId) {
    const p = getProject(state.currentProjectId);
    const t = p.tasks.find(tk => tk.id === taskId);
    document.getElementById('taskModalTitle').textContent = 'Edit Task';
    document.getElementById('taskId').value = t.id;
    document.getElementById('taskName').value = t.name;
    document.getElementById('taskDescription').value = t.description || '';
    document.getElementById('taskAssignedTo').value = t.assignedTo || '';
    document.getElementById('taskDueDate').value = t.dueDate;
    document.getElementById('taskPriority').value = t.priority;
    document.getElementById('taskStatus').value = t.status;
  } else {
    document.getElementById('taskModalTitle').textContent = 'New Task';
    document.getElementById('taskId').value = '';
    document.getElementById('taskDueDate').value = todayISO();
  }
  document.getElementById('taskModalOverlay').classList.add('open');
  document.getElementById('taskName').focus();
}

function closeTaskModal() {
  document.getElementById('taskModalOverlay').classList.remove('open');
}

function handleTaskFormSubmit(e) {
  e.preventDefault();
  const id = document.getElementById('taskId').value;
  const projectId = document.getElementById('taskProjectId').value;
  const p = getProject(projectId);
  if (!p) return;

  const data = {
    name: document.getElementById('taskName').value.trim(),
    description: document.getElementById('taskDescription').value.trim(),
    assignedTo: document.getElementById('taskAssignedTo').value.trim(),
    dueDate: document.getElementById('taskDueDate').value,
    priority: document.getElementById('taskPriority').value,
    status: document.getElementById('taskStatus').value
  };

  if (id) {
    const t = p.tasks.find(tk => tk.id === id);
    Object.assign(t, data);
    t.completed = data.status === 'Completed';
    if (data.status === 'Completed' && !t.completedAt) t.completedAt = Date.now();
    if (data.status !== 'Completed') t.completedAt = null;
    showToast('Task updated successfully.', 'success');
  } else {
    p.tasks.push(createTaskObject(data));
    showToast('Task added successfully.', 'success');
  }

  saveProjects();
  closeTaskModal();
  renderProjectDetail();
  refreshAllViews(true);
}

async function deleteTaskFlow(taskId) {
  const p = getProject(state.currentProjectId);
  const t = p.tasks.find(tk => tk.id === taskId);
  if (!t) return;
  const ok = await confirmDialog('Delete this task?', `"${t.name}" will be permanently removed.`);
  if (!ok) return;
  p.tasks = p.tasks.filter(tk => tk.id !== taskId);
  saveProjects();
  showToast('Task deleted.', 'success');
  renderProjectDetail();
  refreshAllViews(true);
}

/* ==========================================================================
   7. CALENDAR
   ========================================================================== */
function renderCalendar() {
  const cal = state.calendarDate;
  const year = cal.getFullYear();
  const month = cal.getMonth();

  document.getElementById('calendarMonthLabel').textContent =
    cal.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const todayStr = todayISO();

  // Build map: 'YYYY-MM-DD' -> [ {task, project, color} ]
  const tasksByDate = {};
  state.projects.forEach(p => {
    p.tasks.forEach(t => {
      if (!tasksByDate[t.dueDate]) tasksByDate[t.dueDate] = [];
      tasksByDate[t.dueDate].push({ ...t, projectName: p.name, projectId: p.id });
    });
  });

  let html = '';
  for (let i = 0; i < firstDay; i++) html += `<div class="cal-day empty"></div>`;

  for (let day = 1; day <= daysInMonth; day++) {
    const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const isToday = dateStr === todayStr;
    const dayTasks = tasksByDate[dateStr] || [];
    const dots = dayTasks.slice(0, 4).map(t => {
      const color = t.status === 'Completed' ? 'var(--green)' : (isTaskOverdue(t) ? 'var(--red)' : 'var(--violet)');
      return `<span class="cal-dot" style="background:${color}" title="${escapeHtml(t.name)}"></span>`;
    }).join('');
    html += `
      <div class="cal-day ${isToday ? 'today' : ''}" data-date="${dateStr}">
        <span class="cal-day-num">${day}</span>
        <div class="cal-day-dots">${dots}</div>
      </div>`;
  }

  document.getElementById('calendarGrid').innerHTML = html;

  document.getElementById('calendarGrid').querySelectorAll('[data-date]').forEach(el => {
    el.addEventListener('click', () => showDayTasks(el.dataset.date, tasksByDate[el.dataset.date] || []));
  });

  renderCalendarUpcoming();
}

function showDayTasks(dateStr, tasks) {
  const listEl = document.getElementById('calendarUpcomingList');
  if (!tasks.length) {
    listEl.innerHTML = `<p style="color:var(--text-tertiary); font-size:0.85rem; padding:10px 0;">No tasks due on ${formatDate(dateStr)}.</p>`;
    return;
  }
  listEl.innerHTML = `<p style="color:var(--text-tertiary); font-size:0.75rem; margin-bottom:8px;">Tasks due ${formatDate(dateStr)}</p>` +
    tasks.map(t => `
      <div class="mini-task-row" data-open-project="${t.projectId}">
        <span class="mini-task-check" style="background:${isTaskOverdue(t) ? 'var(--red)' : 'var(--amber)'}"></span>
        <div class="mini-task-info">
          <strong>${escapeHtml(t.name)}</strong>
          <span>${escapeHtml(t.projectName)}</span>
        </div>
        <span class="badge-mini ${priorityClass(t.priority)}">${t.priority}</span>
      </div>
    `).join('');
  listEl.querySelectorAll('[data-open-project]').forEach(el =>
    el.addEventListener('click', () => openProjectDetail(el.dataset.openProject)));
}

function renderCalendarUpcoming() {
  const upcoming = state.projects
    .flatMap(p => p.tasks.map(t => ({ ...t, projectName: p.name, projectId: p.id })))
    .filter(t => t.status !== 'Completed')
    .sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate))
    .slice(0, 8);

  const listEl = document.getElementById('calendarUpcomingList');
  if (!upcoming.length) {
    listEl.innerHTML = `<p style="color:var(--text-tertiary); font-size:0.85rem; padding:10px 0;">No upcoming tasks. Click a date to inspect it.</p>`;
    return;
  }
  listEl.innerHTML = upcoming.map(t => `
    <div class="mini-task-row" data-open-project="${t.projectId}">
      <span class="mini-task-check" style="background:${isTaskOverdue(t) ? 'var(--red)' : 'var(--amber)'}"></span>
      <div class="mini-task-info">
        <strong>${escapeHtml(t.name)}</strong>
        <span>${escapeHtml(t.projectName)} • Due ${formatDate(t.dueDate)}</span>
      </div>
      <span class="badge-mini ${priorityClass(t.priority)}">${t.priority}</span>
    </div>
  `).join('');
  listEl.querySelectorAll('[data-open-project]').forEach(el =>
    el.addEventListener('click', () => openProjectDetail(el.dataset.openProject)));
}

/* ==========================================================================
   8. ANALYTICS (Chart.js)
   ========================================================================== */
function getChartTheme() {
  const dark = document.body.getAttribute('data-theme') !== 'light';
  return {
    text: dark ? '#9AA0C3' : '#565B78',
    grid: dark ? 'rgba(255,255,255,0.06)' : 'rgba(20,22,43,0.06)'
  };
}

function destroyChart(key) {
  if (charts[key]) { charts[key].destroy(); delete charts[key]; }
}

function renderAnalytics() {
  const theme = getChartTheme();
  Chart.defaults.color = theme.text;
  Chart.defaults.font.family = "'Inter', sans-serif";

  const allTasks = state.projects.flatMap(p => p.tasks);
  const completed = allTasks.filter(t => t.status === 'Completed').length;
  const pending = allTasks.length - completed;

  /* ---- Pie: Completed vs Pending ---- */
  destroyChart('pie');
  charts.pie = new Chart(document.getElementById('chartPie'), {
    type: 'pie',
    data: {
      labels: ['Completed', 'Pending'],
      datasets: [{ data: [completed, pending], backgroundColor: ['#3DDC97', '#FFB454'], borderWidth: 0 }]
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } } }
  });

  /* ---- Bar: Tasks per project ---- */
  destroyChart('bar');
  const projLabels = state.projects.map(p => p.name.length > 14 ? p.name.slice(0, 14) + '…' : p.name);
  charts.bar = new Chart(document.getElementById('chartBar'), {
    type: 'bar',
    data: {
      labels: projLabels,
      datasets: [{
        label: 'Tasks', data: state.projects.map(p => p.tasks.length),
        backgroundColor: '#7C5CFF', borderRadius: 8, maxBarThickness: 42
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { grid: { display: false }, ticks: { color: theme.text } },
        y: { beginAtZero: true, ticks: { stepSize: 1, color: theme.text }, grid: { color: theme.grid } }
      }
    }
  });

  /* ---- Line: Weekly completion trend (last 7 days) ---- */
  destroyChart('line');
  const days = [];
  const counts = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const dStr = d.toISOString().slice(0, 10);
    days.push(d.toLocaleDateString(undefined, { weekday: 'short' }));
    counts.push(allTasks.filter(t => t.completedAt && new Date(t.completedAt).toISOString().slice(0, 10) === dStr).length);
  }
  charts.line = new Chart(document.getElementById('chartLine'), {
    type: 'line',
    data: {
      labels: days,
      datasets: [{
        label: 'Completed', data: counts,
        borderColor: '#22D3C4', backgroundColor: 'rgba(34,211,196,0.15)',
        fill: true, tension: 0.4, pointBackgroundColor: '#22D3C4', pointRadius: 4
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { grid: { display: false }, ticks: { color: theme.text } },
        y: { beginAtZero: true, ticks: { stepSize: 1, color: theme.text }, grid: { color: theme.grid } }
      }
    }
  });

  /* ---- Doughnut: Priority distribution ---- */
  destroyChart('doughnut');
  const priorityCounts = ['High', 'Medium', 'Low'].map(p => allTasks.filter(t => t.priority === p).length);
  charts.doughnut = new Chart(document.getElementById('chartDoughnut'), {
    type: 'doughnut',
    data: {
      labels: ['High', 'Medium', 'Low'],
      datasets: [{ data: priorityCounts, backgroundColor: ['#FF6B81', '#FFB454', '#3DDC97'], borderWidth: 0 }]
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } } }
  });
}

/* ==========================================================================
   9. EXPORT (PDF / Excel / CSV)
   ========================================================================== */
function buildExportRows() {
  const rows = [];
  state.projects.forEach(p => {
    if (!p.tasks.length) {
      rows.push({
        Project: p.name, Category: p.category, ProjectPriority: p.priority, ProjectStatus: p.status,
        Task: '—', TaskAssignedTo: '—', TaskDueDate: '—', TaskPriority: '—', TaskStatus: '—'
      });
    }
    p.tasks.forEach(t => {
      rows.push({
        Project: p.name, Category: p.category, ProjectPriority: p.priority, ProjectStatus: p.status,
        Task: t.name, TaskAssignedTo: t.assignedTo || '—', TaskDueDate: t.dueDate, TaskPriority: t.priority, TaskStatus: t.status
      });
    });
  });
  return rows;
}

function exportCSV() {
  const rows = buildExportRows();
  if (!rows.length) return showToast('Nothing to export yet.', 'warning');
  const headers = Object.keys(rows[0]);
  const csv = [headers.join(',')]
    .concat(rows.map(r => headers.map(h => `"${String(r[h]).replace(/"/g, '""')}"`).join(',')))
    .join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, 'orbit-projects.csv');
  showToast('CSV exported successfully.', 'success');
}

function exportExcel() {
  const rows = buildExportRows();
  if (!rows.length) return showToast('Nothing to export yet.', 'warning');
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Projects');
  XLSX.writeFile(wb, 'orbit-projects.xlsx');
  showToast('Excel file exported successfully.', 'success');
}

function exportPDF() {
  const rows = buildExportRows();
  if (!rows.length) return showToast('Nothing to export yet.', 'warning');
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF();
  doc.setFontSize(16);
  doc.text('Orbit — Project Report', 14, 16);
  doc.setFontSize(9);
  doc.text(`Generated ${new Date().toLocaleString()}`, 14, 22);

  doc.autoTable({
    startY: 28,
    head: [['Project', 'Category', 'Task', 'Assigned To', 'Due Date', 'Priority', 'Status']],
    body: rows.map(r => [r.Project, r.Category, r.Task, r.TaskAssignedTo, r.TaskDueDate, r.TaskPriority, r.TaskStatus]),
    styles: { fontSize: 8 },
    headStyles: { fillColor: [124, 92, 255] }
  });

  doc.save('orbit-projects.pdf');
  showToast('PDF exported successfully.', 'success');
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

/* ==========================================================================
   THEME TOGGLE
   ========================================================================== */
function applyTheme(theme) {
  document.body.setAttribute('data-theme', theme);
  document.getElementById('themeToggleBtn').innerHTML =
    theme === 'light' ? '<i class="fa-solid fa-sun"></i>' : '<i class="fa-solid fa-moon"></i>';
  localStorage.setItem(THEME_KEY, theme);
  if (document.getElementById('view-analytics').classList.contains('active')) renderAnalytics();
}

function toggleTheme() {
  const current = document.body.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  applyTheme(current === 'light' ? 'dark' : 'light');
}

/* ==========================================================================
   GLOBAL SEARCH (topbar) — jumps to projects view pre-filtered
   ========================================================================== */
function handleGlobalSearch(value) {
  document.getElementById('projectSearchInput').value = value;
  switchView('projects');
  renderProjectsView();
}

/* ==========================================================================
   REFRESH ORCHESTRATION
   ========================================================================== */
function refreshAllViews(skipHeavy = false) {
  // Always keep dashboard stats & last-updated fresh; re-render only active view fully
  renderDashboard();
  const activeView = document.querySelector('.view.active').id.replace('view-', '');
  if (activeView === 'projects') renderProjectsView();
  if (activeView === 'calendar' && !skipHeavy) renderCalendar();
  if (activeView === 'analytics' && !skipHeavy) renderAnalytics();
}

/* ==========================================================================
   10. SEED DATA + INIT
   ========================================================================== */
function seedSampleData() {
  const today = new Date();
  const iso = (offsetDays) => {
    const d = new Date(today);
    d.setDate(d.getDate() + offsetDays);
    return d.toISOString().slice(0, 10);
  };

  const p1 = createProjectObject({
    name: 'Smart Campus Portal', description: 'Central portal for attendance, timetables and campus notices.',
    category: 'Web App', priority: 'High', startDate: iso(-20), endDate: iso(15), status: 'In Progress'
  });
  p1.tasks = [
    createTaskObject({ name: 'Design database schema', description: '', assignedTo: 'Pooja', dueDate: iso(-10), priority: 'High', status: 'Completed' }),
    createTaskObject({ name: 'Build login & auth flow', description: '', assignedTo: 'Pooja', dueDate: iso(-3), priority: 'High', status: 'Completed' }),
    createTaskObject({ name: 'Attendance dashboard UI', description: '', assignedTo: 'Rhea', dueDate: iso(3), priority: 'Medium', status: 'In Progress' }),
    createTaskObject({ name: 'Notice board module', description: '', assignedTo: 'Aman', dueDate: iso(7), priority: 'Low', status: 'Not Started' }),
    createTaskObject({ name: 'Final QA pass', description: '', assignedTo: 'Pooja', dueDate: iso(14), priority: 'High', status: 'Not Started' })
  ];
  p1.tasks[0].completedAt = Date.now() - 6 * 86400000;
  p1.tasks[1].completedAt = Date.now() - 1 * 86400000;

  const p2 = createProjectObject({
    name: 'DAA Research Paper', description: 'Comparative study of NP-completeness proofs for the DAA course.',
    category: 'Coursework', priority: 'Medium', startDate: iso(-5), endDate: iso(20), status: 'Not Started'
  });
  p2.tasks = [
    createTaskObject({ name: 'Literature review', description: '', assignedTo: 'Pooja', dueDate: iso(5), priority: 'Medium', status: 'Not Started' }),
    createTaskObject({ name: 'Draft Cook\'s Theorem section', description: '', assignedTo: 'Pooja', dueDate: iso(10), priority: 'High', status: 'Not Started' })
  ];

  const p3 = createProjectObject({
    name: 'Portfolio Website Revamp', description: 'Refresh personal portfolio with new case studies.',
    category: 'Personal', priority: 'Low', startDate: iso(-30), endDate: iso(-2), status: 'Completed'
  });
  p3.tasks = [
    createTaskObject({ name: 'New hero section', description: '', assignedTo: 'Pooja', dueDate: iso(-25), priority: 'Medium', status: 'Completed' }),
    createTaskObject({ name: 'Add project case studies', description: '', assignedTo: 'Pooja', dueDate: iso(-10), priority: 'Medium', status: 'Completed' }),
    createTaskObject({ name: 'Deploy to hosting', description: '', assignedTo: 'Pooja', dueDate: iso(-3), priority: 'Low', status: 'Completed' })
  ];
  p3.tasks.forEach((t, i) => t.completedAt = Date.now() - (i + 1) * 86400000);

  state.projects = [p1, p2, p3];
  saveProjects();
}

function initEventListeners() {
  // Sidebar navigation
  document.querySelectorAll('.nav-item').forEach(btn =>
    btn.addEventListener('click', () => switchView(btn.dataset.view)));
  document.querySelectorAll('[data-view-link]').forEach(btn =>
    btn.addEventListener('click', () => switchView(btn.dataset.viewLink)));

  // Mobile sidebar toggle
  document.getElementById('sidebarToggleBtn').addEventListener('click', () =>
    document.getElementById('sidebar').classList.toggle('open'));

  // Theme
  document.getElementById('themeToggleBtn').addEventListener('click', toggleTheme);

  // New project entry points
  ['newProjectBtn', 'sidebarNewProjectBtn', 'emptyStateNewProjectBtn'].forEach(id =>
    document.getElementById(id).addEventListener('click', () => openProjectModal()));

  // Project modal
  document.getElementById('projectForm').addEventListener('submit', handleProjectFormSubmit);
  document.getElementById('closeProjectModalBtn').addEventListener('click', closeProjectModal);
  document.getElementById('cancelProjectBtn').addEventListener('click', closeProjectModal);
  document.getElementById('projectModalOverlay').addEventListener('click', (e) => {
    if (e.target.id === 'projectModalOverlay') closeProjectModal();
  });

  // Project detail modal
  document.getElementById('closeDetailModalBtn').addEventListener('click', () =>
    document.getElementById('detailModalOverlay').classList.remove('open'));
  document.getElementById('detailModalOverlay').addEventListener('click', (e) => {
    if (e.target.id === 'detailModalOverlay') document.getElementById('detailModalOverlay').classList.remove('open');
  });
  document.getElementById('editProjectBtn').addEventListener('click', () => openProjectModal(state.currentProjectId));
  document.getElementById('deleteProjectBtn').addEventListener('click', () => deleteProjectFlow(state.currentProjectId));
  document.getElementById('addTaskBtn').addEventListener('click', () => openTaskModal());
  document.getElementById('taskSearchInput').addEventListener('input', renderTaskList);
  document.getElementById('taskFilterStatus').addEventListener('change', renderTaskList);
  document.getElementById('taskFilterPriority').addEventListener('change', renderTaskList);

  // Task modal
  document.getElementById('taskForm').addEventListener('submit', handleTaskFormSubmit);
  document.getElementById('closeTaskModalBtn').addEventListener('click', closeTaskModal);
  document.getElementById('cancelTaskBtn').addEventListener('click', closeTaskModal);
  document.getElementById('taskModalOverlay').addEventListener('click', (e) => {
    if (e.target.id === 'taskModalOverlay') closeTaskModal();
  });

  // Projects view filters
  document.getElementById('projectSearchInput').addEventListener('input', renderProjectsView);
  document.getElementById('filterStatus').addEventListener('change', renderProjectsView);
  document.getElementById('filterPriority').addEventListener('change', renderProjectsView);
  document.getElementById('filterCategory').addEventListener('change', renderProjectsView);

  // Global search
  document.getElementById('globalSearchInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') handleGlobalSearch(e.target.value.trim());
  });

  // Calendar nav
  document.getElementById('prevMonthBtn').addEventListener('click', () => {
    state.calendarDate.setMonth(state.calendarDate.getMonth() - 1);
    renderCalendar();
  });
  document.getElementById('nextMonthBtn').addEventListener('click', () => {
    state.calendarDate.setMonth(state.calendarDate.getMonth() + 1);
    renderCalendar();
  });
  document.getElementById('todayBtn').addEventListener('click', () => {
    state.calendarDate = new Date();
    renderCalendar();
  });

  // Export dropdown
  const exportBtn = document.getElementById('exportBtn');
  const exportMenu = document.getElementById('exportMenu');
  exportBtn.addEventListener('click', (e) => { e.stopPropagation(); exportMenu.classList.toggle('open'); });
  document.addEventListener('click', () => exportMenu.classList.remove('open'));
  exportMenu.querySelectorAll('[data-export]').forEach(btn =>
    btn.addEventListener('click', () => {
      const type = btn.dataset.export;
      if (type === 'pdf') exportPDF();
      if (type === 'excel') exportExcel();
      if (type === 'csv') exportCSV();
      exportMenu.classList.remove('open');
    }));

  // Scroll to top
  const scrollBtn = document.getElementById('scrollTopBtn');
  window.addEventListener('scroll', () => scrollBtn.classList.toggle('visible', window.scrollY > 300));
  document.querySelector('.view-container').addEventListener('scroll', () => {});
  scrollBtn.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));

  // Escape key closes any open modal
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.querySelectorAll('.modal-overlay.open').forEach(m => m.classList.remove('open'));
    }
  });
}

function init() {
  // Theme
  const savedTheme = localStorage.getItem(THEME_KEY) || 'dark';
  applyTheme(savedTheme);

  // Data
  const stored = loadProjects();
  if (stored && stored.length) {
    state.projects = stored;
  } else {
    seedSampleData();
  }

  document.getElementById('footerYear').textContent = new Date().getFullYear();
  updateLastUpdatedStamp();

  initEventListeners();
  switchView('dashboard');

  // Hide loading screen once everything is painted
  setTimeout(() => document.getElementById('loadingScreen').classList.add('hidden'), 550);
}

document.addEventListener('DOMContentLoaded', init);
