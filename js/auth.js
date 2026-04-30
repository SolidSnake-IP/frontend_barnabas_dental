// ================================================================
//  auth.js — Authentication, Session Management, Activity Logging
//
//  ROLES:
//    admin        → full access: calendar, patients, waitlist,
//                   reports, billing, braces approval, clinic info
//    receptionist → calendar, patients, waitlist, reports, billing,
//                   clinic info (no user management)
//    client       → book appointments, view own schedule, clinic info
//
//  HOW LOGIN WORKS:
//    Each login page calls login('admin'|'receptionist'|'client').
//    The role is hardcoded per page — you cannot use the wrong
//    portal to log in as a different role.
//    No shared global variable is used.
//
//  DEMO ACCOUNTS (seeded automatically on first load):
//    Admin:        username=admin        password=Admin@123
//    Receptionist: username=receptionist password=Recep@123
//    Patient:      username=client       password=Client@123
//
//  MOCK: all data stored in localStorage.
//  BACKEND READY: every localStorage block has a TODO BACKEND comment.
// ================================================================

// ── HELPERS ──────────────────────────────────────────────────
function showAlert(id, msg, type) {
  type = type || 'error';
  var el = document.getElementById(id);
  if (!el) return;
  el.textContent   = msg;
  el.className     = 'alert ' + type;
  el.style.display = 'block';
}
function hideAlert(id) {
  var el = document.getElementById(id);
  if (el) el.style.display = 'none';
}

// ── PASSWORD VALIDATION ───────────────────────────────────────
function validatePassword(pw) {
  return {
    length:  pw.length >= 8,
    number:  /[0-9]/.test(pw),
    special: /[^A-Za-z0-9]/.test(pw),
    get valid() { return this.length && this.number && this.special; }
  };
}

function renderPasswordRules(pw, containerId) {
  var el = document.getElementById(containerId);
  if (!el) return;
  var r = validatePassword(pw);
  el.innerHTML =
    '<div class="pw-rule ' + (r.length  ? 'pass':'fail') + '">At least 8 characters</div>' +
    '<div class="pw-rule ' + (r.number  ? 'pass':'fail') + '">At least 1 number</div>' +
    '<div class="pw-rule ' + (r.special ? 'pass':'fail') + '">At least 1 special character (!@#$%…)</div>';
}

// ── ACTIVITY LOG ─────────────────────────────────────────────
function logActivity(type, message, actor) {
  // TODO BACKEND: POST /api/activity
  // Headers: { Authorization: 'Bearer <token>' }
  // Body: { type, message, timestamp, username, role }
  // Server: reject requests where decoded token role === 'client'
  var role = getRole();
  if (role === 'client') return;
  var username = actor || getUsername() || 'system';
  var logs = JSON.parse(localStorage.getItem('bdc_activity')) || [];
  logs.unshift({
    id:        'log_' + Date.now(),
    type:      type,
    message:   message,
    username:  username,
    role:      role || 'system',
    timestamp: new Date().toISOString()
  });
  localStorage.setItem('bdc_activity', JSON.stringify(logs.slice(0, 300)));
}

// ── NOTIFICATION SYSTEM ───────────────────────────────────────
// TODO BACKEND: Use WebSockets or SSE for real-time notifications.
// Endpoints:
//   GET    /api/notifications          — list for current user
//   PATCH  /api/notifications/:id/read — mark one read
//   DELETE /api/notifications          — clear all for user

function createNotification(targetUser, message, type) {
  // TODO BACKEND: POST /api/notifications
  // Body: { targetUsername, message, type, createdAt }
  type = type || 'info';
  var key    = 'bdc_notif_' + targetUser;
  var notifs = JSON.parse(localStorage.getItem(key)) || [];
  notifs.unshift({
    id:        'notif_' + Date.now() + '_' + Math.random().toString(36).slice(2),
    message:   message,
    type:      type,
    read:      false,
    createdAt: new Date().toISOString()
  });
  localStorage.setItem(key, JSON.stringify(notifs.slice(0, 50)));
}

function getNotifications(username) {
  // TODO BACKEND: GET /api/notifications
  // Headers: { Authorization: 'Bearer <token>' }
  // Returns: { notifications: [{id, message, type, read, createdAt}] }
  return JSON.parse(localStorage.getItem('bdc_notif_' + username)) || [];
}

function markAllNotificationsRead(username) {
  // TODO BACKEND: PATCH /api/notifications/read-all
  var key    = 'bdc_notif_' + username;
  var notifs = getNotifications(username).map(function(n) {
    return Object.assign({}, n, { read: true });
  });
  localStorage.setItem(key, JSON.stringify(notifs));
}

function clearNotifications(username) {
  // TODO BACKEND: DELETE /api/notifications
  localStorage.removeItem('bdc_notif_' + username);
}

function getUnreadCount(username) {
  return getNotifications(username).filter(function(n) { return !n.read; }).length;
}

// Notify all staff when a client books
function notifyStaffNewRequest(patientName, serviceName, dateStr, timeStr) {
  // TODO BACKEND: POST /api/notifications/broadcast-staff
  // Body: { message, type }
  var users = JSON.parse(localStorage.getItem('bdc_users')) || [];
  var msg   = '📅 New appointment request from ' + patientName +
              ' — ' + serviceName + ' on ' + dateStr + ' at ' + timeStr;
  users
    .filter(function(u) { return u.role === 'admin' || u.role === 'receptionist'; })
    .forEach(function(u) { createNotification(u.username, msg, 'request'); });
}

// Notify a single client about their appointment status
function notifyClient(clientUsername, message, type) {
  // TODO BACKEND: POST /api/notifications/user/:username
  // Body: { message, type }
  createNotification(clientUsername, message, type || 'status');
}

// ── NOTIFICATION UI ───────────────────────────────────────────
function refreshNotifUI() {
  var username = getUsername();
  if (!username) return;
  var count   = getUnreadCount(username);
  var badge   = document.getElementById('notifBadge');
  var badgeEl = document.getElementById('notifCount');
  if (badge)   badge.textContent   = count > 0 ? (count > 9 ? '9+' : count) : '';
  if (badgeEl) badgeEl.textContent = count > 0 ? (count > 9 ? '9+' : count) : '';
  renderNotifList();
}

function renderNotifList() {
  var wrap = document.getElementById('notifList');
  if (!wrap) return;
  var username = getUsername();
  var notifs   = getNotifications(username);
  if (!notifs.length) {
    wrap.innerHTML = '<div class="notif-empty">🔔 No notifications yet.</div>';
    return;
  }
  wrap.innerHTML = notifs.slice(0, 20).map(function(n) {
    var d       = new Date(n.createdAt);
    var ts      = d.toLocaleDateString('default', { month:'short', day:'numeric' }) +
                  ' · ' + d.toLocaleTimeString('default', { hour:'2-digit', minute:'2-digit' });
    return '<div class="notif-item ' + (n.read ? '' : 'unread') + '" onclick="handleNotifClick(\'' + n.id + '\')">' +
           '<div class="notif-dot"></div>' +
           '<div class="notif-msg">' + n.message + '<div class="notif-time">' + ts + '</div></div>' +
           '</div>';
  }).join('');
}

function handleNotifClick(notifId) {
  var username = getUsername();
  var key      = 'bdc_notif_' + username;
  var notifs   = getNotifications(username).map(function(n) {
    return n.id === notifId ? Object.assign({}, n, { read: true }) : n;
  });
  localStorage.setItem(key, JSON.stringify(notifs));
  refreshNotifUI();
}

function toggleNotifDropdown() {
  var drop = document.getElementById('notifDropdown');
  var prof = document.getElementById('profileDropdown');
  if (!drop) return;
  if (prof) prof.classList.remove('open');
  drop.classList.toggle('open');
  if (drop.classList.contains('open')) {
    markAllNotificationsRead(getUsername());
    refreshNotifUI();
  }
}

function toggleProfileDropdown() {
  var drop  = document.getElementById('profileDropdown');
  var notif = document.getElementById('notifDropdown');
  if (!drop) return;
  if (notif) notif.classList.remove('open');
  drop.classList.toggle('open');
}

document.addEventListener('click', function(e) {
  var notifDrop = document.getElementById('notifDropdown');
  var profDrop  = document.getElementById('profileDropdown');
  if (notifDrop && !notifDrop.contains(e.target) && !e.target.closest('#notifBtn'))
    notifDrop.classList.remove('open');
  if (profDrop && !profDrop.contains(e.target) && !e.target.closest('#profileBtn'))
    profDrop.classList.remove('open');
});

// ── SIGNUP ────────────────────────────────────────────────────
// Client-only self-registration. Staff/admin accounts are seeded below.
async function signup() {
  hideAlert('signupAlert');

  var firstName  = (document.getElementById('firstName')?.value  || '').trim();
  var lastName   = (document.getElementById('lastName')?.value   || '').trim();
  var middleName = (document.getElementById('middleName')?.value || '').trim();
  var suffix     = (document.getElementById('suffix')?.value     || '').trim();
  var age        = (document.getElementById('age')?.value        || '').trim();
  var contact    = (document.getElementById('contact')?.value    || '').trim();
  var email      = (document.getElementById('email')?.value      || '').trim();
  var username   = (document.getElementById('username')?.value   || '').trim();
  var password   = document.getElementById('password')?.value    || '';
  var confirmPw  = document.getElementById('confirmPassword')?.value || '';

  if (!firstName || !lastName || !age || !contact || !email || !username || !password || !confirmPw)
    return showAlert('signupAlert', 'Please fill in all required fields.');

  var pwCheck = validatePassword(password);
  if (!pwCheck.valid) {
    var msg = 'Password must have: ';
    if (!pwCheck.length)  msg += 'at least 8 characters; ';
    if (!pwCheck.number)  msg += 'at least 1 number; ';
    if (!pwCheck.special) msg += 'at least 1 special character; ';
    return showAlert('signupAlert', msg.slice(0, -2) + '.');
  }

  if (password !== confirmPw)
    return showAlert('signupAlert', 'Passwords do not match. Please re-enter.');

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    return showAlert('signupAlert', 'Please enter a valid email address.');

  if (!/^(09|\+639)\d{9}$/.test(contact.replace(/[\s\-]/g, '')))
    return showAlert('signupAlert', 'Please enter a valid Philippine mobile number (09XX-XXX-XXXX).');

  var ageNum = parseInt(age);
  if (isNaN(ageNum) || ageNum < 1 || ageNum > 120)
    return showAlert('signupAlert', 'Please enter a valid age (1–120).');

  // TODO BACKEND: POST /api/auth/signup
  // Body: { firstName, lastName, middleName, suffix, age, contact, email, username, password, role:'client' }
  // Returns: { success: true } | { error: '...' }
  // Backend: hash password with bcrypt; enforce email uniqueness
  var users = JSON.parse(localStorage.getItem('bdc_users')) || [];
  if (users.find(function(u) { return u.username === username; }))
    return showAlert('signupAlert', 'Username already taken. Please choose another.');
  if (users.find(function(u) { return u.email && u.email.toLowerCase() === email.toLowerCase(); }))
    return showAlert('signupAlert', 'An account with this email already exists.');

  users.push({
    username:    username,
    email:       email,
    password:    password,
    role:        'client',
    firstName:   firstName,
    lastName:    lastName,
    middleName:  middleName,
    suffix:      suffix,
    age:         ageNum,
    contact:     contact,
    displayName: firstName + ' ' + lastName,
    createdAt:   new Date().toISOString()
  });
  localStorage.setItem('bdc_users', JSON.stringify(users));
  showAlert('signupAlert', '✅ Account created! Redirecting to login…', 'success');
  setTimeout(function() { window.location.href = 'login-client.html'; }, 1500);
}

// ── LOGIN ─────────────────────────────────────────────────────
// Each login page calls login('admin') / login('receptionist') / login('client').
// The role is hardcoded in the page's doLogin() — never comes from a global variable.
//
// TODO BACKEND: POST /api/auth/login
//   Body:    { username, password, role }
//   Returns: { token: '<jwt>', user: { id, username, email, role, firstName, lastName, ... } }
//            | { error: 'Invalid credentials' }
//   Server:  verify bcrypt hash AND enforce role match (return 403 if wrong role).
//   Client:  localStorage.setItem('bdc_token', data.token)
async function login(role) {
  hideAlert('loginAlert');

  if (!role)
    return showAlert('loginAlert', 'Login page misconfigured. Please contact support.');

  var username = (document.getElementById('username')?.value || '').trim();
  var password = document.getElementById('password')?.value || '';

  if (!username || !password)
    return showAlert('loginAlert', 'Please enter your username and password.');

  // TODO BACKEND: replace the block below with a fetch() to POST /api/auth/login
  var users = JSON.parse(localStorage.getItem('bdc_users')) || [];
  var user  = users.find(function(u) {
    return u.username === username &&
           u.password === password &&
           u.role     === role;
  });

  if (!user)
    return showAlert('loginAlert', 'Incorrect username or password.');

  // TODO BACKEND: store JWT → localStorage.setItem('bdc_token', data.token)
  localStorage.setItem('bdc_session', JSON.stringify({
    username:    user.username,
    email:       user.email      || '',
    role:        user.role,
    firstName:   user.firstName  || '',
    lastName:    user.lastName   || '',
    middleName:  user.middleName || '',
    suffix:      user.suffix     || '',
    age:         user.age        || '',
    contact:     user.contact    || '',
    displayName: user.displayName || user.username
  }));

  if (user.role === 'admin' || user.role === 'receptionist') {
    logActivity('login', user.username + ' (' + user.role + ') logged in');
  }

  redirectByRole(user.role);
}

function redirectByRole(role) {
  var routes = {
    admin:        'admin-dashboard.html',
    receptionist: 'receptionist-dashboard.html',
    client:       'client-dashboard.html'
  };
  window.location.href = routes[role] || 'login-client.html';
}

// ── LOGOUT ────────────────────────────────────────────────────
function logout() {
  openModal('logoutConfirmModal');
}

function confirmLogout() {
  // TODO BACKEND: POST /api/auth/logout
  // Headers: { Authorization: 'Bearer <token>' }
  // Backend: blacklist the token / delete the server session
  // Client:  localStorage.removeItem('bdc_token')
  var role = getRole();
  if (role === 'admin' || role === 'receptionist') {
    logActivity('login', getUsername() + ' logged out');
  }
  var dest = role === 'admin'       ? 'login-admin.html'
           : role === 'receptionist' ? 'login-staff.html'
           : 'login-client.html';
  localStorage.removeItem('bdc_session');
  window.location.href = dest;
}

// ── PROFILE ───────────────────────────────────────────────────
function openProfileModal() {
  var sess = getSession();
  if (!sess) return;
  document.getElementById('profileDropdown')?.classList.remove('open');

  var set = function(id, v) { var el = document.getElementById(id); if (el) el.value = v || ''; };
  set('profileFirstName',  sess.firstName);
  set('profileLastName',   sess.lastName);
  set('profileMiddleName', sess.middleName);
  set('profileSuffix',     sess.suffix);
  set('profileAge',        sess.age);
  set('profileContact',    sess.contact);
  set('profileEmail',      sess.email);
  set('profileUsername',   sess.username);

  var avEl = document.getElementById('profileModalAvatar');
  if (avEl) avEl.textContent = (sess.firstName || sess.username).charAt(0).toUpperCase();
  openModal('profileModal');
}

async function saveProfile() {
  var sess = getSession();
  if (!sess) return;

  var firstName  = (document.getElementById('profileFirstName')?.value  || '').trim();
  var lastName   = (document.getElementById('profileLastName')?.value   || '').trim();
  var middleName = (document.getElementById('profileMiddleName')?.value || '').trim();
  var suffix     = (document.getElementById('profileSuffix')?.value     || '').trim();
  var age        = (document.getElementById('profileAge')?.value        || '').trim();
  var contact    = (document.getElementById('profileContact')?.value    || '').trim();
  var email      = (document.getElementById('profileEmail')?.value      || '').trim();
  var newPw      = document.getElementById('profileNewPw')?.value    || '';
  var confirmPw  = document.getElementById('profileConfirmPw')?.value || '';

  if (!firstName || !lastName)
    return showToast('First and last name are required.', 'error');

  if (newPw) {
    var pwCheck = validatePassword(newPw);
    if (!pwCheck.valid)
      return showToast('New password must have ≥8 chars, 1 number, 1 special char.', 'error');
    if (newPw !== confirmPw)
      return showToast('Passwords do not match.', 'error');
  }

  // TODO BACKEND: PATCH /api/auth/profile
  // Headers: { Authorization: 'Bearer <token>' }
  // Body: { firstName, lastName, middleName, suffix, age, contact, email, newPassword? }
  // Returns: { success: true, user: { ...updated } }
  var users = JSON.parse(localStorage.getItem('bdc_users')) || [];
  var idx   = users.findIndex(function(u) { return u.username === sess.username; });
  if (idx !== -1) {
    Object.assign(users[idx], {
      firstName:   firstName,
      lastName:    lastName,
      middleName:  middleName,
      suffix:      suffix,
      age:         parseInt(age) || users[idx].age,
      contact:     contact       || users[idx].contact,
      email:       email         || users[idx].email,
      displayName: firstName + ' ' + lastName
    });
    if (newPw) users[idx].password = newPw;
    localStorage.setItem('bdc_users', JSON.stringify(users));
  }

  var updated = Object.assign({}, sess, {
    firstName:   firstName,
    lastName:    lastName,
    middleName:  middleName,
    suffix:      suffix,
    age:         parseInt(age) || sess.age,
    contact:     contact       || sess.contact,
    email:       email         || sess.email,
    displayName: firstName + ' ' + lastName
  });
  localStorage.setItem('bdc_session', JSON.stringify(updated));
  closeModal('profileModal');
  initTopNav();
  showToast('Profile updated successfully.', 'success');
}

// ── FORGOT / RESET PASSWORD ───────────────────────────────────
var _resetEmail = '';

function showForgotPassword() {
  var f = document.getElementById('forgotPanel');
  if (f) f.classList.remove('hidden');
  _goResetStep(1);
  _resetEmail = '';
  hideAlert('resetAlert');
}
function hideForgotPassword() {
  var f = document.getElementById('forgotPanel');
  if (f) f.classList.add('hidden');
  hideAlert('resetAlert');
  _resetEmail = '';
}
function _goResetStep(n) {
  var s1 = document.getElementById('resetStep1');
  var s2 = document.getElementById('resetStep2');
  if (s1) s1.classList.toggle('hidden', n !== 1);
  if (s2) s2.classList.toggle('hidden', n !== 2);
}

async function submitEmailLookup() {
  hideAlert('resetAlert');
  var email = (document.getElementById('resetEmail')?.value || '').trim();
  if (!email) return showAlert('resetAlert', 'Please enter your registered email address.');
  // TODO BACKEND: POST /api/auth/forgot-password { email }
  // Always return 200 — never reveal whether the email exists
  var users = JSON.parse(localStorage.getItem('bdc_users')) || [];
  var found = users.find(function(u) {
    return u.email && u.email.toLowerCase() === email.toLowerCase();
  });
  showAlert('resetAlert', 'If that email is registered, a reset link has been sent.', 'success');
  if (found) {
    _resetEmail = email;
    setTimeout(function() { hideAlert('resetAlert'); _goResetStep(2); }, 1300);
  }
}

async function submitPasswordReset() {
  hideAlert('resetAlert');
  var newPass  = document.getElementById('resetPassword')?.value         || '';
  var confPass = document.getElementById('resetPasswordConfirm')?.value  || '';
  if (!newPass) return showAlert('resetAlert', 'Please enter a new password.');
  var pwCheck = validatePassword(newPass);
  if (!pwCheck.valid) return showAlert('resetAlert', 'Password must have ≥8 characters, 1 number, 1 special character.');
  if (confPass !== newPass) return showAlert('resetAlert', 'Passwords do not match.');
  // TODO BACKEND: POST /api/auth/reset-password { token: <from URL params>, newPassword }
  var users = JSON.parse(localStorage.getItem('bdc_users')) || [];
  var idx   = users.findIndex(function(u) {
    return u.email && u.email.toLowerCase() === _resetEmail.toLowerCase();
  });
  if (idx === -1) return showAlert('resetAlert', 'Session expired. Please start again.');
  users[idx].password = newPass;
  localStorage.setItem('bdc_users', JSON.stringify(users));
  showAlert('resetAlert', 'Password updated! You can now log in.', 'success');
  setTimeout(hideForgotPassword, 1800);
}

// ── SESSION HELPERS ───────────────────────────────────────────
function getSession() {
  // TODO BACKEND: decode JWT from localStorage.getItem('bdc_token')
  // or:  GET /api/auth/me  with Authorization header on every page load
  try { return JSON.parse(localStorage.getItem('bdc_session')); }
  catch(e) { return null; }
}
function getRole()        { var s = getSession(); return s ? s.role        : null; }
function getUsername()    { var s = getSession(); return s ? s.username    : null; }
function getEmail()       { var s = getSession(); return s ? s.email       : null; }
function getDisplayName() { var s = getSession(); return s ? (s.displayName || s.username) : null; }

function requireAuth(expectedRole) {
  var session = getSession();
  if (!session) { window.location.href = 'login-client.html'; return false; }
  if (expectedRole && session.role !== expectedRole) { redirectByRole(session.role); return false; }
  return true;
}
function requireStaff() {
  var session = getSession();
  if (!session) { window.location.href = 'login-client.html'; return false; }
  if (session.role !== 'admin' && session.role !== 'receptionist') {
    redirectByRole(session.role); return false;
  }
  return true;
}

// ── TOP NAV INIT ──────────────────────────────────────────────
function initTopNav() {
  var sess = getSession();
  if (!sess) return;
  var username   = sess.username || 'User';
  var dispName   = getDisplayName();
  var role       = sess.role || 'guest';
  var email      = sess.email || '';
  var roleLabels = { admin:'Administrator', receptionist:'Receptionist', client:'Patient' };

  document.body.classList.remove('theme-client', 'theme-receptionist', 'theme-admin');
  document.body.classList.add(
    role === 'admin' ? 'theme-admin' : role === 'receptionist' ? 'theme-receptionist' : 'theme-client'
  );

  ['navAvatar', 'navAvatarTop'].forEach(function(id) {
    var el = document.getElementById(id);
    if (el) el.textContent = (sess.firstName || username).charAt(0).toUpperCase();
  });

  var set = function(id, v) { var el = document.getElementById(id); if (el) el.textContent = v; };
  set('navDisplayName', dispName);
  set('navRoleLabel',   roleLabels[role] || role);
  set('navEmailLabel',  email);
  set('navUsername',    username);
  set('navDate', new Date().toLocaleDateString('default', {
    weekday:'long', year:'numeric', month:'long', day:'numeric'
  }));

  refreshNotifUI();
  // Poll every 30 s — replace with WebSocket / SSE in production
  setInterval(refreshNotifUI, 30000);
}

// ── SEED DEMO ACCOUNTS ────────────────────────────────────────
// Always upserts the three demo accounts so credentials are
// guaranteed to be correct even if localStorage was partially
// cleared or a record was corrupted.
(function seedDemoAccounts() {
  var DEMO = [
    {
      username:'admin', email:'admin@barnabas.ph', password:'Admin@123',
      role:'admin', firstName:'Barnabas', lastName:'Admin',
      middleName:'', suffix:'', age:35, contact:'09170000001',
      displayName:'Barnabas Admin'
    },
    {
      username:'receptionist', email:'recep@barnabas.ph', password:'Recep@123',
      role:'receptionist', firstName:'Maria', lastName:'Santos',
      middleName:'C', suffix:'', age:28, contact:'09170000002',
      displayName:'Maria Santos'
    },
    {
      username:'client', email:'client@barnabas.ph', password:'Client@123',
      role:'client', firstName:'Juan', lastName:'dela Cruz',
      middleName:'M', suffix:'Jr.', age:30, contact:'09170000003',
      displayName:'Juan dela Cruz'
    }
  ];

  var users = JSON.parse(localStorage.getItem('bdc_users')) || [];

  DEMO.forEach(function(demo) {
    var idx = users.findIndex(function(u) { return u.username === demo.username; });
    if (idx === -1) {
      // Brand-new — insert with createdAt
      users.push(Object.assign({ createdAt: new Date().toISOString() }, demo));
    } else {
      // Already exists — force the critical fields to match demo values
      // so a corrupted password / role never blocks login
      users[idx].password    = demo.password;
      users[idx].role        = demo.role;
      users[idx].email       = users[idx].email       || demo.email;
      users[idx].firstName   = users[idx].firstName   || demo.firstName;
      users[idx].lastName    = users[idx].lastName    || demo.lastName;
      users[idx].displayName = users[idx].displayName || demo.displayName;
      users[idx].contact     = users[idx].contact     || demo.contact;
    }
  });

  localStorage.setItem('bdc_users', JSON.stringify(users));
})();
