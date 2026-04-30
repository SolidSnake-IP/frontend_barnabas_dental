// ================================================================
//  navigation.js — Top Navigation, Section Switching, Waitlist UI
//
//  CHANGE LOG:
//    • Replaced sidebar with TOP NAVIGATION BAR
//    • initTopNav() replaces initSidebar()
//    • All section switching updated to work with top nav active states
//    • Waitlist: fixed and improved — now shows reschedule option for
//      existing appointments; staff can view, assign, or reschedule
//    • Logout button triggers confirmation modal
// ================================================================

const ALL_SECTIONS = [
  'calendarSection','scheduleView','reportSection',
  'patientsSection','waitlistSection','clinicInfoSection','activityLogSection'
];

function _hideAll() { ALL_SECTIONS.forEach(id => hide(id)); }

function setActiveNav(id) {
  document.querySelectorAll('.nav-link').forEach(el => el.classList.remove('active'));
  const t = document.getElementById(id);
  if (t) t.classList.add('active');
}

function setTopbarTitle(title) {
  const el = document.querySelector('.topnav-page-title');
  if (el) el.textContent = title;
}

function showCalendar() {
  setActiveNav('navCalendar'); setTopbarTitle('Calendar');
  _hideAll(); show('calendarSection');
  generateCalendar();
}
function showReports() {
  setActiveNav('navReports'); setTopbarTitle('Reports');
  _hideAll(); show('reportSection');
  loadReports();
}
function showPatients() {
  setActiveNav('navPatients'); setTopbarTitle('Patients');
  _hideAll(); show('patientsSection');
  loadPatients();
}
function showWaitlist() {
  setActiveNav('navWaitlist'); setTopbarTitle('Waiting List');
  _hideAll(); show('waitlistSection');
  loadWaitlist();
}
function showActivityLog() {
  setActiveNav('navActivityLog'); setTopbarTitle('Staff Activity Log');
  _hideAll(); show('activityLogSection');
  _renderActivityLog();
}
function showClinicInfo() {
  setActiveNav('navClinicInfo'); setTopbarTitle('Clinic Information');
  _hideAll(); show('clinicInfoSection');
}

// ── SHARED MODAL HTML BUILDER ─────────────────────────────────
// Builds the logout confirm modal and profile modal into body
function _injectGlobalModals() {
  const sess = getSession();
  if (!sess) return;

  // Logout confirm modal
  if (!document.getElementById('logoutConfirmModal')) {
    const lm = document.createElement('div');
    lm.id = 'logoutConfirmModal';
    lm.className = 'modal-overlay logout-confirm-modal';
    lm.innerHTML = `
      <div class="modal-box" style="text-align:center;max-width:360px">
        <div class="logout-confirm-icon">👋</div>
        <h3 class="modal-title">Log Out?</h3>
        <p class="modal-sub" style="text-align:center">Are you sure you want to log out of your account?</p>
        <div class="modal-actions">
          <button class="btn-cancel" onclick="closeModal('logoutConfirmModal')">Stay</button>
          <button class="btn-danger" onclick="confirmLogout()">Yes, Log Out</button>
        </div>
      </div>`;
    document.body.appendChild(lm);
    lm.addEventListener('click', e => { if (e.target === lm) closeModal('logoutConfirmModal'); });
  }

  // Profile modal
  if (!document.getElementById('profileModal')) {
    const pm = document.createElement('div');
    pm.id = 'profileModal';
    pm.className = 'modal-overlay';
    pm.innerHTML = `
      <div class="modal-box" style="width:540px">
        <div class="profile-modal-avatar" id="profileModalAvatar">U</div>
        <h3 class="modal-title" style="text-align:center">My Profile</h3>
        <p class="modal-sub" style="text-align:center">View and update your personal information</p>
        <div class="section-divider">Personal Information</div>
        <div class="three-col">
          <div class="form-group"><label>First Name *</label><input id="profileFirstName" type="text" placeholder="First name"></div>
          <div class="form-group"><label>Middle Name</label><input id="profileMiddleName" type="text" placeholder="Middle name"></div>
          <div class="form-group"><label>Last Name *</label><input id="profileLastName" type="text" placeholder="Last name"></div>
        </div>
        <div class="two-col">
          <div class="form-group"><label>Suffix</label><input id="profileSuffix" type="text" placeholder="Jr., Sr., III…"></div>
          <div class="form-group"><label>Age</label><input id="profileAge" type="number" min="1" max="120" placeholder="Age"></div>
        </div>
        <div class="form-group"><label>Contact Number</label><input id="profileContact" type="text" placeholder="09XX-XXX-XXXX"></div>
        <div class="form-group"><label>Email Address</label><input id="profileEmail" type="email" placeholder="your@email.com"></div>
        <div class="form-group"><label>Username</label><input id="profileUsername" type="text" readonly style="opacity:.6;cursor:not-allowed"></div>
        <div class="section-divider">Change Password (optional)</div>
        <div class="two-col">
          <div class="form-group"><label>New Password</label><input id="profileNewPw" type="password" placeholder="Leave blank to keep current"></div>
          <div class="form-group"><label>Confirm Password</label><input id="profileConfirmPw" type="password" placeholder="Repeat new password"></div>
        </div>
        <div class="modal-actions">
          <button class="btn-cancel" onclick="closeModal('profileModal')">Cancel</button>
          <button class="btn-confirm" onclick="saveProfile()">Save Changes</button>
        </div>
      </div>`;
    document.body.appendChild(pm);
    pm.addEventListener('click', e => { if (e.target === pm) closeModal('profileModal'); });
  }
}

// ── WAITING LIST (staff view) ─────────────────────────────────
// CHANGE: Improved waiting list with reschedule for existing appts
function loadWaitlist() {
  const wrap = document.getElementById('waitlistWrap');
  if (!wrap) return;

  // TODO BACKEND: GET /api/waitlist
  const list = getWaitingList().filter(w => w.status === 'waiting');
  const SMAP = {
    cleaning:'🪥 Teeth Cleaning', checkup:'🔍 General Check-up',
    extraction:'🦷 Tooth Extraction', whitening:'✨ Teeth Whitening',
    ortho:'📐 Orthodontic Check', braces:'⚙️ Braces Installation'
  };

  if (!list.length) {
    wrap.innerHTML = `<div class="waitlist-card"><p style="color:var(--slate);font-size:.85rem;padding:28px;text-align:center">
      No patients on the waiting list right now.</p></div>`;
    return;
  }

  wrap.innerHTML = `<div class="waitlist-card">${list.map((w, i) => {
    const d = new Date(w.preferredYear, w.preferredMonth, w.preferredDay)
      .toLocaleDateString('default', { month:'short', day:'numeric', year:'numeric' });
    const hStr = typeof _fmtHour === 'function' ? _fmtHour(w.preferredHour) : (w.preferredHour + ':00');

    // Check if this patient has an existing confirmed/pending appointment
    const appts    = JSON.parse(localStorage.getItem('bdc_appointments')) || [];
    const existing = appts.find(a =>
      a.patient === w.patient &&
      !['cancelled','denied'].includes(a.status)
    );

    const existingTag = existing
      ? `<span style="font-size:.69rem;background:#dbeafe;color:#1e40af;padding:2px 8px;border-radius:10px;margin-left:6px">Has appointment</span>`
      : '';

    return `<div class="waitlist-row">
      <div class="waitlist-pos">${i + 1}</div>
      <div class="waitlist-info">
        <div class="waitlist-name">${w.patient}${existingTag}</div>
        <div class="waitlist-meta">${SMAP[w.service] || w.service} · Preferred ${d} at ${hStr}</div>
        ${w.notes ? `<div style="font-size:.71rem;color:var(--slate);margin-top:2px">Note: ${w.notes}</div>` : ''}
      </div>
      <div class="waitlist-actions">
        ${existing
          ? `<button class="reschedule-wl-btn" onclick="openWaitlistReschedule('${w.id}','${existing.id}')">Reschedule</button>`
          : `<button class="assign-btn" onclick="assignWaitlistEntry('${w.id}')">Assign Slot</button>`
        }
        <button class="btn-cancel" style="padding:5px 10px;font-size:.72rem" onclick="removeWaitlistEntry('${w.id}')">Remove</button>
      </div>
    </div>`;
  }).join('')}</div>`;
}

// CHANGE: Open reschedule modal for a waitlist entry that already has an appointment
function openWaitlistReschedule(wlId, apptId) {
  const wl   = getWaitingList().find(w => w.id === wlId);
  const appt = (JSON.parse(localStorage.getItem('bdc_appointments')) || []).find(a => a.id === apptId);
  if (!wl || !appt) return;

  // Build a simple reschedule modal if not present
  let modal = document.getElementById('wlRescheduleModal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'wlRescheduleModal';
    modal.className = 'modal-overlay';
    modal.innerHTML = `
      <div class="modal-box" style="width:460px">
        <h3 class="modal-title">Reschedule Appointment</h3>
        <p class="modal-sub" id="wlReschSub"></p>
        <input type="hidden" id="wlReschApptId">
        <input type="hidden" id="wlReschWlId">
        <div class="two-col">
          <div class="form-group"><label>New Date</label><input id="wlReschDate" type="date"></div>
          <div class="form-group">
            <label>New Time</label>
            <select id="wlReschHour">
              ${[9,10,11,13,14,15,16,17].map(h =>
                `<option value="${h}">${typeof _fmtHour==='function'?_fmtHour(h):h+':00'}</option>`
              ).join('')}
            </select>
          </div>
        </div>
        <div class="modal-actions">
          <button class="btn-cancel" onclick="closeModal('wlRescheduleModal')">Cancel</button>
          <button class="btn-confirm" onclick="confirmWaitlistReschedule()">Reschedule</button>
        </div>
      </div>`;
    document.body.appendChild(modal);
    modal.addEventListener('click', e => { if (e.target === modal) closeModal('wlRescheduleModal'); });
  }

  const SMAP = { cleaning:'Teeth Cleaning', checkup:'General Check-up', extraction:'Tooth Extraction',
    whitening:'Teeth Whitening', ortho:'Orthodontic Check', braces:'Braces Installation' };
  document.getElementById('wlReschSub').textContent =
    `${wl.patient} — ${SMAP[appt.service] || appt.service}`;
  document.getElementById('wlReschApptId').value = apptId;
  document.getElementById('wlReschWlId').value   = wlId;

  // Pre-fill with preferred date
  const d    = new Date(wl.preferredYear, wl.preferredMonth, wl.preferredDay);
  const yyyy = d.getFullYear(), mm = String(d.getMonth()+1).padStart(2,'0'), dd = String(d.getDate()).padStart(2,'0');
  document.getElementById('wlReschDate').value = `${yyyy}-${mm}-${dd}`;
  document.getElementById('wlReschHour').value = wl.preferredHour;

  openModal('wlRescheduleModal');
}

async function confirmWaitlistReschedule() {
  const apptId = document.getElementById('wlReschApptId').value;
  const wlId   = document.getElementById('wlReschWlId').value;
  const newDate = document.getElementById('wlReschDate').value;
  const newHour = parseInt(document.getElementById('wlReschHour').value);

  if (!newDate || isNaN(newHour)) return showToast('Please select a date and time.', 'error');

  const [newYear, newMonthRaw, newDay] = newDate.split('-').map(Number);
  const newMonth = newMonthRaw - 1;

  // Check conflicts
  const appt = (JSON.parse(localStorage.getItem('bdc_appointments')) || []).find(a => a.id === apptId);
  if (!appt) return showToast('Appointment not found.', 'error');

  const svc = typeof SERVICES !== 'undefined'
    ? (SERVICES.find(s => s.id === appt.service) || { duration:1 })
    : { duration:1 };

  if (typeof hasConflict === 'function' && hasConflict(newDay, newMonth, newYear, newHour, svc.duration, apptId))
    return showToast('Conflict detected at the new date/time.', 'error');

  // TODO BACKEND: PATCH /api/appointments/:apptId
  // Body: { day:newDay, month:newMonth, year:newYear, time:newHour, status:'confirmed' }
  if (typeof updateAppointment === 'function') {
    await updateAppointment(apptId, {
      day:newDay, month:newMonth, year:newYear, time:newHour, status:'confirmed'
    });
  }

  // Mark waitlist entry as assigned
  const updated = getWaitingList().map(w => w.id === wlId ? { ...w, status:'assigned' } : w);
  localStorage.setItem('bdc_waitlist', JSON.stringify(updated));

  if (typeof logActivity === 'function')
    logActivity('schedule_reschedule',
      `${getUsername()} rescheduled ${appt.patient}'s appointment from waitlist to ${newDay}/${newMonth+1}/${newYear}`);

  // Notify client
  if (typeof notifyClient === 'function') {
    const SMAP2 = { cleaning:'Teeth Cleaning', checkup:'General Check-up', extraction:'Tooth Extraction',
      whitening:'Teeth Whitening', ortho:'Orthodontic Check', braces:'Braces Installation' };
    notifyClient(appt.patient,
      `✅ Your ${SMAP2[appt.service] || appt.service} appointment has been rescheduled to ${newDate} at ${newHour}:00.`, 'status');
  }

  closeModal('wlRescheduleModal');
  loadWaitlist();
  showToast('Appointment rescheduled from waiting list.', 'success');
}

async function assignWaitlistEntry(wlId) {
  // TODO BACKEND: POST /api/waitlist/:id/assign
  const list  = getWaitingList();
  const entry = list.find(w => w.id === wlId);
  if (!entry) return;

  const { preferredDay:day, preferredMonth:month, preferredYear:year,
          preferredHour:hour, service, patient } = entry;
  const svc = typeof SERVICES !== 'undefined'
    ? (SERVICES.find(s => s.id === service) || { duration:1 })
    : { duration:1 };

  if (typeof hasConflict === 'function' && hasConflict(day, month, year, hour, svc.duration)) {
    showToast('Preferred slot is still occupied. Use Reschedule to pick another time.', 'error');
    return;
  }

  const appts = JSON.parse(localStorage.getItem('bdc_appointments')) || [];
  const newAppt = {
    id:'appt_' + Date.now(), day, month, year, time:hour, service, patient,
    notes:'Assigned from waiting list', status:'confirmed', createdAt:new Date().toISOString()
  };
  appts.push(newAppt);
  localStorage.setItem('bdc_appointments', JSON.stringify(appts));

  const updated = list.map(w => w.id === wlId ? { ...w, status:'assigned' } : w);
  localStorage.setItem('bdc_waitlist', JSON.stringify(updated));

  if (typeof logActivity === 'function')
    logActivity('schedule_create', `${patient} assigned slot from waiting list (${service})`);

  // Notify client
  if (typeof notifyClient === 'function') {
    const SMAP = { cleaning:'Teeth Cleaning', checkup:'General Check-up', extraction:'Tooth Extraction',
      whitening:'Teeth Whitening', ortho:'Orthodontic Check', braces:'Braces Installation' };
    const d = new Date(year, month, day).toLocaleDateString('default', { month:'short', day:'numeric', year:'numeric' });
    notifyClient(patient,
      `✅ Good news! Your waitlist request for ${SMAP[service] || service} has been assigned on ${d} at ${hour}:00.`, 'assigned');
  }

  loadWaitlist();
  showToast(`${patient} assigned from waiting list.`, 'success');
}

async function removeWaitlistEntry(wlId) {
  // TODO BACKEND: DELETE /api/waitlist/:id
  if (!confirm('Remove this entry from the waiting list?')) return;
  const updated = getWaitingList().filter(w => w.id !== wlId);
  localStorage.setItem('bdc_waitlist', JSON.stringify(updated));
  loadWaitlist();
  showToast('Removed from waiting list.', 'info');
}

function getWaitingList() {
  return JSON.parse(localStorage.getItem('bdc_waitlist')) || [];
}

// ── MODAL / UI HELPERS ────────────────────────────────────────
function openModal(id)  { const el = document.getElementById(id); if (el) el.classList.add('open'); }
function closeModal(id) { const el = document.getElementById(id); if (el) el.classList.remove('open'); }
function show(id) { const el = document.getElementById(id); if (el) el.classList.remove('hidden'); }
function hide(id) { const el = document.getElementById(id); if (el) el.classList.add('hidden'); }

function showToast(msg, type = 'success') {
  let t = document.getElementById('toastEl');
  if (!t) { t = document.createElement('div'); t.id = 'toastEl'; document.body.appendChild(t); }
  t.textContent = msg;
  t.className   = 'toast ' + type;
  t.style.opacity = '1';
  clearTimeout(t._timer);
  t._timer = setTimeout(() => { t.style.opacity = '0'; }, 3500);
}
