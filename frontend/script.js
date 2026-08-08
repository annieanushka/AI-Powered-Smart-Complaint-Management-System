const API_BASE_URL = window.location.origin;
const STUDENT_EMAIL_REGEX = /^\d{2}[A-Za-z]{2}\d[A-Za-z]\d{4}@bvrithyderabad\.edu\.in$/i;
const STAFF_EMAIL_REGEX = /^(academic|hostel|transport|library|canteen|infrastructure|it)\.staff@bvrithyderabad\.edu\.in$/i;
const ADMIN_EMAIL_REGEX = /^admin@bvrithyderabad\.edu\.in$/i;
const STAFF_FIXED_PASSWORD = 'Admin@123';
const ADMIN_FIXED_PASSWORD = 'admin@123';
const CACHE_KEYS = {
  meta: 'complaintiq.meta',
  staff: 'complaintiq.staff',
  complaints: 'complaintiq.complaints'
};

let currentRole = 'student';
let currentUser = null;
let complaints = [];
let staffMembers = [];
let departments = ['Academic', 'Hostel', 'Transport', 'Library', 'Canteen', 'Infrastructure'];
let statuses = ['Open', 'In Progress', 'Resolved'];
let assignmentDrafts = {};

const roleConfig = {
  student: {
    hint: 'Use your registered student email address.',
    placeholder: 'Enter student email',
    passwordPlaceholder: 'Enter password'
  },
  staff: {
    hint: 'Use your authorized staff email address.',
    placeholder: 'Enter staff email',
    passwordPlaceholder: 'Enter password'
  },
  admin: {
    hint: 'Use your administrator email address.',
    placeholder: 'Enter administrator email',
    passwordPlaceholder: 'Enter password'
  }
};

const aiRules = {
  wifi: 'Infrastructure',
  internet: 'Infrastructure',
  network: 'Infrastructure',
  lab: 'Infrastructure',
  food: 'Canteen',
  mess: 'Canteen',
  library: 'Library',
  book: 'Library',
  bus: 'Transport',
  transport: 'Transport',
  exam: 'Academic',
  teacher: 'Academic',
  hostel: 'Hostel',
  room: 'Hostel',
  water: 'Hostel'
};

function readCache(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (err) {
    console.error(err);
    return fallback;
  }
}

function writeCache(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    console.error(err);
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const cachedMeta = readCache(CACHE_KEYS.meta, null);
  const cachedStaff = readCache(CACHE_KEYS.staff, []);
  const cachedComplaints = readCache(CACHE_KEYS.complaints, []);

  if (cachedMeta) {
    departments = cachedMeta.departments || departments;
    statuses = cachedMeta.statuses || statuses;
  }
  if (Array.isArray(cachedStaff)) {
    staffMembers = cachedStaff;
  }
  if (Array.isArray(cachedComplaints)) {
    complaints = cachedComplaints;
  }

  updateRoleHelp();
  renderDepartmentOptions();
  renderAllViews();
  loadMeta();
  loadStaff();
});

async function loadMeta() {
  try {
    const res = await fetch(`${API_BASE_URL}/meta`);
    if (!res.ok) return;

    const data = await res.json();
    departments = data.departments || departments;
    statuses = data.statuses || statuses;
    writeCache(CACHE_KEYS.meta, { departments, statuses });
    renderDepartmentOptions();
  } catch (err) {
    console.error(err);
    renderDepartmentOptions();
  }
}

async function loadStaff() {
  try {
    const res = await fetch(`${API_BASE_URL}/staff`);
    if (!res.ok) return;

    staffMembers = await res.json();
    writeCache(CACHE_KEYS.staff, staffMembers);
    renderAdminView();
  } catch (err) {
    console.error(err);
    staffMembers = readCache(CACHE_KEYS.staff, []);
    renderAdminView();
  }
}

function renderDepartmentOptions() {
  const select = document.getElementById('cDept');
  if (!select) return;

  select.innerHTML = `
    <option value="">Select Department</option>
    ${departments.map((department) => `<option value="${department}">${department}</option>`).join('')}
  `;
}

function setRole(role, event) {
  currentRole = role;

  document.querySelectorAll('.role-tab').forEach((tab) => tab.classList.remove('active'));
  event.currentTarget.classList.add('active');
  updateRoleHelp();
}

function updateRoleHelp() {
  const hint = document.getElementById('roleHint');
  const input = document.getElementById('loginEmail');
  const passwordInput = document.getElementById('loginPass');
  const config = roleConfig[currentRole];

  if (hint) hint.textContent = config.hint;
  if (input) {
    input.placeholder = config.placeholder;
    input.value = '';
  }
  if (passwordInput) {
    passwordInput.placeholder = config.passwordPlaceholder;
    passwordInput.value = '';
  }
  const passwordToggle = document.getElementById('passwordToggle');
  if (passwordInput && passwordToggle) {
    passwordInput.type = 'password';
    passwordToggle.textContent = 'Show';
  }
}

function normalizeIdentifier(identifier) {
  return (identifier || '').trim().toLowerCase();
}

function validateIdentifier(role, identifier) {
  if (role === 'student') {
    return STUDENT_EMAIL_REGEX.test(identifier);
  }

  if (role === 'staff') {
    return STAFF_EMAIL_REGEX.test(identifier);
  }

  return ADMIN_EMAIL_REGEX.test(identifier);
}

function getIdentifierValidationMessage(role) {
  if (role === 'student') {
    return 'Please enter a valid student email address.';
  }

  if (role === 'staff') {
    return 'Please enter a valid staff email address.';
  }

  return 'Please enter a valid administrator email address.';
}

function getExpectedStudentPassword(identifier) {
  if (!STUDENT_EMAIL_REGEX.test(identifier)) {
    return '';
  }

  return identifier.split('@')[0].toLowerCase();
}

function getPasswordValidationMessage(role, identifier, password) {
  if (role === 'student') {
    const expectedPassword = getExpectedStudentPassword(identifier);
    if (!expectedPassword || password.toLowerCase() !== expectedPassword) {
      return 'Incorrect password. Please enter your roll number as the password.';
    }
    return '';
  }

  if (role === 'staff' && password !== STAFF_FIXED_PASSWORD) {
    return 'Incorrect password. Please enter the authorized staff password.';
  }

  if (role === 'admin' && password !== ADMIN_FIXED_PASSWORD) {
    return 'Incorrect password. Please enter the authorized admin password.';
  }

  return '';
}

async function doLogin() {
  const identifier = normalizeIdentifier(document.getElementById('loginEmail').value);
  const password = document.getElementById('loginPass').value.trim();

  if (!validateIdentifier(currentRole, identifier)) {
    showToast(getIdentifierValidationMessage(currentRole), 'red');
    return;
  }

  const passwordValidationMessage = getPasswordValidationMessage(currentRole, identifier, password);
  if (passwordValidationMessage) {
    showToast(passwordValidationMessage, 'red');
    return;
  }

  try {
    const res = await fetch(`${API_BASE_URL}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        role: currentRole,
        identifier,
        password
      })
    });

    const data = await res.json();
    if (!res.ok || !data.success) {
      showToast(data.message || 'Unable to sign in.', 'red');
      return;
    }

    currentUser = data;
    await Promise.all([loadComplaints(), loadStaff()]);
    routeAfterLogin();
    showToast(data.message || 'Signed in');
  } catch (err) {
    console.error(err);
    showToast('Backend not reachable. Start Flask server first.', 'red');
  }
}

function routeAfterLogin() {
  if (currentUser.role === 'student') {
    showScreen('studentScreen');
    return;
  }

  if (currentUser.role === 'staff') {
    document.getElementById('staffSubtitle').textContent = `Resolve complaints assigned to ${currentUser.name} from ${currentUser.department}.`;
    showScreen('staffScreen');
    return;
  }

  showScreen('adminScreen');
}

function logout() {
  currentUser = null;
  complaints = [];
  document.getElementById('loginEmail').value = '';
  document.getElementById('loginPass').value = '';
  document.getElementById('trackId').value = '';
  updateRoleHelp();
  showScreen('loginScreen');
}

async function loadComplaints() {
  try {
    const res = await fetch(`${API_BASE_URL}/complaints`);
    if (!res.ok) {
      throw new Error('Failed to load complaints');
    }

    complaints = await res.json();
    writeCache(CACHE_KEYS.complaints, complaints);
    renderAllViews();
  } catch (err) {
    console.error(err);
    complaints = readCache(CACHE_KEYS.complaints, []);
    renderAllViews();
    showToast('Could not load complaints from backend.', 'red');
  }
}

function renderAllViews() {
  renderStudentView();
  renderStaffView();
  renderAdminView();
}

function getStudentComplaints() {
  if (!currentUser?.email) return [];
  return complaints.filter((complaint) => (complaint.email || '').toLowerCase() === currentUser.email.toLowerCase());
}

function getStaffComplaints() {
  if (!currentUser?.email) return [];
  return complaints.filter((complaint) => (complaint.assignedTo || '').toLowerCase() === currentUser.email.toLowerCase());
}

function hasStaffForDepartment(department) {
  return staffMembers.some((staff) => staff.department === department);
}

function renderStudentView() {
  const studentComplaints = getStudentComplaints();
  const table = document.getElementById('studentTable');
  if (!table) return;

  if (!studentComplaints.length) {
    table.innerHTML = '<tr><td colspan="7" class="empty-state">No complaints submitted yet.</td></tr>';
  } else {
    table.innerHTML = studentComplaints.map((complaint) => `
      <tr>
        <td>${complaint.complaintId}</td>
        <td>${complaint.title || complaint.description}</td>
        <td>${complaint.department || complaint.category}</td>
        <td><span class="pill ${toClassName(complaint.priority)}">${complaint.priority}</span></td>
        <td><span class="pill ${toStatusClass(complaint.status)}">${complaint.status}</span></td>
        <td>${getAssignedLabel(complaint)}</td>
        <td><button class="action-btn" onclick="openTrackFromTable('${complaint.complaintId}')">Track</button></td>
      </tr>
    `).join('');
  }

  updateStats(studentComplaints, {
    total: 'studentTotal',
    progress: 'studentProgress',
    resolved: 'studentResolved',
    open: 'studentOpen'
  });
}

function renderStaffView() {
  const staffComplaints = getStaffComplaints();
  const table = document.getElementById('staffTable');
  if (!table) return;

  if (!staffComplaints.length) {
    table.innerHTML = '<tr><td colspan="7" class="empty-state">No complaints assigned to you yet.</td></tr>';
  } else {
    table.innerHTML = staffComplaints.map((complaint) => `
      <tr>
        <td>${complaint.complaintId}</td>
        <td>${complaint.studentName}</td>
        <td>${complaint.title || complaint.description}</td>
        <td>${complaint.assignedDepartment || complaint.department}</td>
        <td><span class="pill ${toClassName(complaint.priority)}">${complaint.priority}</span></td>
        <td><span class="pill ${toStatusClass(complaint.status)}">${complaint.status}</span></td>
        <td>
          <select class="table-select" onchange="updateComplaintStatus('${complaint.complaintId}', this.value)">
            ${statuses.map((status) => `<option value="${status}" ${status === complaint.status ? 'selected' : ''}>${status}</option>`).join('')}
          </select>
        </td>
      </tr>
    `).join('');
  }

  updateStats(staffComplaints, {
    total: 'staffTotal',
    progress: 'staffProgress',
    resolved: 'staffResolved',
    open: 'staffOpen'
  });
}

function renderAdminView() {
  const table = document.getElementById('adminTable');
  if (!table) return;

  if (!complaints.length) {
    table.innerHTML = '<tr><td colspan="9" class="empty-state">No complaints available.</td></tr>';
  } else {
    table.innerHTML = complaints.map((complaint) => `
      ${(() => {
        const staffOptions = getStaffOptions(complaint);

        return `
      <tr>
        <td>${complaint.complaintId}</td>
        <td>${complaint.studentName}</td>
        <td>${complaint.title || complaint.description}</td>
        <td>${complaint.department || complaint.category}</td>
        <td><span class="pill ${toClassName(complaint.priority)}">${complaint.priority}</span></td>
        <td><span class="pill ${toStatusClass(complaint.status)}">${complaint.status}</span></td>
        <td>
          <select class="table-select" onchange="setAssignmentDepartment('${complaint.complaintId}', this.value)">
            <option value="">Select Department</option>
            ${departments.map((department) => `<option value="${department}" ${department === getSelectedDepartment(complaint) ? 'selected' : ''}>${department}</option>`).join('')}
          </select>
        </td>
        <td>
          <select class="table-select" onchange="assignComplaint('${complaint.complaintId}', this.value)">
            <option value="">${staffOptions.length ? 'Select Staff' : 'No staff available'}</option>
            ${staffOptions.map((staff) => `<option value="${staff.email}" ${staff.email === getSelectedStaff(complaint) ? 'selected' : ''}>${staff.department} - ${staff.name} (${staff.email})</option>`).join('')}
          </select>
        </td>
        <td>
          <span class="pill ${toStatusClass(complaint.status)}">${complaint.status}</span>
        </td>
      </tr>
      `;
      })()}
    `).join('');
  }

  updateStats(complaints, {
    total: 'adminTotal',
    progress: 'adminProgress',
    resolved: 'adminResolved',
    open: 'adminOpen'
  });
}

function updateStats(source, ids) {
  setText(ids.total, source.length);
  setText(ids.progress, source.filter((complaint) => complaint.status === 'In Progress').length);
  setText(ids.resolved, source.filter((complaint) => complaint.status === 'Resolved').length);
  setText(ids.open, source.filter((complaint) => complaint.status === 'Open').length);
}

function setText(id, value) {
  const element = document.getElementById(id);
  if (element) {
    element.textContent = value;
  }
}

function toClassName(value) {
  return (value || '').toLowerCase().replace(/\s+/g, '-');
}

function toStatusClass(status) {
  return (status || '').toLowerCase().replace(/\s+/g, '-');
}

function getSelectedDepartment(complaint) {
  return assignmentDrafts[complaint.complaintId]?.assignedDepartment || complaint.assignedDepartment || '';
}

function getSelectedStaff(complaint) {
  return assignmentDrafts[complaint.complaintId]?.assignedTo || complaint.assignedTo || '';
}

function getStaffOptions(complaint) {
  return [...staffMembers].sort((first, second) => {
    const departmentCompare = first.department.localeCompare(second.department);
    if (departmentCompare !== 0) return departmentCompare;
    return first.name.localeCompare(second.name);
  });
}

function setAssignmentDepartment(complaintId, department) {
  const complaint = complaints.find((item) => item.complaintId === complaintId);
  if (!complaint) return;

  const currentStaff = getSelectedStaff(complaint);
  const validStaff = staffMembers.some((staff) => staff.department === department && staff.email === currentStaff);

  assignmentDrafts[complaintId] = {
    assignedDepartment: department,
    assignedTo: validStaff ? currentStaff : ''
  };

  renderAdminView();
}

function getAssignedLabel(complaint) {
  if (complaint.assignedStaffName && complaint.assignedTo) {
    return `${complaint.assignedStaffName} (${complaint.assignedTo})`;
  }

  if (complaint.assignedTo) {
    return complaint.assignedTo;
  }

  if (complaint.assignedDepartment) {
    return complaint.assignedDepartment;
  }

  if (!hasStaffForDepartment(complaint.department)) {
    return 'Currently staff unavailable';
  }

  return 'Pending admin assignment';
}

function showScreen(id) {
  document.querySelectorAll('.screen').forEach((screen) => screen.classList.remove('active'));
  document.getElementById(id)?.classList.add('active');
}

function aiPreview() {
  const title = document.getElementById('cTitle').value.toLowerCase();
  const desc = document.getElementById('cDesc').value.toLowerCase();
  const text = `${title} ${desc}`.trim();

  if (text.length < 3) {
    document.getElementById('aiPreview').classList.remove('show');
    return;
  }

  let category = 'General';
  let priority = 'Medium';

  for (const [keyword, mappedCategory] of Object.entries(aiRules)) {
    if (text.includes(keyword)) {
      category = mappedCategory;
      break;
    }
  }

  if (text.includes('urgent') || text.includes('emergency')) {
    priority = 'High';
  }

  document.getElementById('aiTags').innerHTML = `
    <span class="ai-tag">${category}</span>
    <span class="ai-tag pill ${toClassName(priority)}">${priority}</span>
  `;
  document.getElementById('aiPreview').classList.add('show');
}

async function submitComplaint() {
  const title = document.getElementById('cTitle').value.trim();
  const description = document.getElementById('cDesc').value.trim();
  const department = document.getElementById('cDept').value;
  const studentName = document.getElementById('cRoll').value.trim();

  if (!currentUser || currentUser.role !== 'student') {
    showToast('Student login is required.', 'red');
    return;
  }

  if (!title || !description || !department || !studentName) {
    showToast('Please fill all complaint fields.', 'red');
    return;
  }

  try {
    const res = await fetch(`${API_BASE_URL}/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title,
        description,
        department,
        studentName,
        email: currentUser.email
      })
    });

    const data = await res.json();
    if (!res.ok) {
      showToast(data.message || 'Could not submit complaint.', 'red');
      return;
    }

    document.getElementById('newId').textContent = data.complaintId;
    document.getElementById('successMsg').classList.add('show');
    document.getElementById('cTitle').value = '';
    document.getElementById('cDesc').value = '';
    document.getElementById('cRoll').value = '';
    document.getElementById('cDept').value = '';
    document.getElementById('aiPreview').classList.remove('show');

    await loadComplaints();
    showToast('Complaint submitted successfully.');
  } catch (err) {
    console.error(err);
    showToast('Could not submit complaint.', 'red');
  }
}

async function assignComplaint(complaintId, assignedTo) {
  const complaint = complaints.find((item) => item.complaintId === complaintId);
  const selectedStaff = staffMembers.find((staff) => staff.email === assignedTo);
  const assignedDepartment = selectedStaff?.department || (complaint ? getSelectedDepartment(complaint) : '');

  if (!assignedDepartment) {
    showToast('Select a staff member before assigning.', 'red');
    renderAdminView();
    return;
  }

  if (!hasStaffForDepartment(assignedDepartment)) {
    showToast('Currently staff unavailable for this department.', 'red');
    renderAdminView();
    return;
  }

  if (!assignedTo) return;

  assignmentDrafts[complaintId] = {
    assignedDepartment,
    assignedTo
  };

  try {
    const res = await fetch(`${API_BASE_URL}/assign/${complaintId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ assignedDepartment, assignedTo })
    });

    const data = await res.json();
    if (!res.ok) {
      showToast(data.message || 'Could not assign complaint.', 'red');
      return;
    }

    delete assignmentDrafts[complaintId];
    await loadComplaints();
    showToast('Complaint assigned.');
  } catch (err) {
    console.error(err);
    showToast('Could not assign complaint.', 'red');
  }
}

async function updateComplaintStatus(complaintId, status) {
  try {
    const res = await fetch(`${API_BASE_URL}/update/${complaintId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status })
    });

    const data = await res.json();
    if (!res.ok) {
      showToast(data.message || 'Could not update status.', 'red');
      return;
    }

    await loadComplaints();
    showToast('Complaint status updated.');
  } catch (err) {
    console.error(err);
    showToast('Could not update status.', 'red');
  }
}

function openTrackFromTable(id) {
  document.getElementById('trackId').value = id;
  showScreen('trackScreen');
  trackComplaint();
}

function trackComplaint() {
  const id = document.getElementById('trackId').value.trim();
  const timeline = document.getElementById('timeline');

  if (!id) {
    timeline.innerHTML = '<p>Enter a complaint ID to track it.</p>';
    return;
  }

  const complaint = complaints.find((item) => item.complaintId === id);
  if (!complaint) {
    timeline.innerHTML = `<p>No complaint found for ID ${id}.</p>`;
    return;
  }

  timeline.innerHTML = `
    <p><strong>Complaint ID:</strong> ${complaint.complaintId}</p>
    <p><strong>Title:</strong> ${complaint.title || complaint.description}</p>
    <p><strong>Department:</strong> ${complaint.department || complaint.category}</p>
    <p><strong>Assigned To:</strong> ${getAssignedLabel(complaint)}</p>
    <p><strong>Status:</strong> ${complaint.status}</p>
    <p><strong>Priority:</strong> ${complaint.priority}</p>
  `;
}

function showToast(message, type = 'green') {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.style.background = type === 'red' ? 'var(--red)' : 'var(--green)';
  toast.classList.add('show');

  setTimeout(() => {
    toast.classList.remove('show');
  }, 3000);
}

function togglePasswordVisibility() {
  const passwordInput = document.getElementById('loginPass');
  const toggleButton = document.getElementById('passwordToggle');
  if (!passwordInput || !toggleButton) return;

  const showing = passwordInput.type === 'text';
  passwordInput.type = showing ? 'password' : 'text';
  toggleButton.textContent = showing ? 'Show' : 'Hide';
}
