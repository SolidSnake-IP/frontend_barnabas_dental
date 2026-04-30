// ================================================================
//  calendar.js — Appointment Scheduling Engine
//
//  CHANGE LOG:
//    • Past dates and Sundays are blocked — clicking disabled
//    • Past TIME SLOTS in today's view are also non-clickable
//    • Polished time warning banners replacing generic alerts:
//        - Conflict warning (red)
//        - Lunch break warning (yellow)
//        - Day at capacity warning (purple)
//        - Past slot warning (gray)
//        - Sunday closed warning (red)
//    • Notification hooks: staff notified on new client request;
//      client notified on confirm/deny
//    • Clinic hours: 9 AM – 6 PM (CLINIC_CLOSE = 18)
//    • All logActivity calls retained with specific types
//
//  ROLES:
//    admin        → full CRUD + braces approval + all reporting
//    receptionist → full CRUD
//    client       → create pending requests, view own slots
// ================================================================

let currentDate = new Date();
let selectedDay = null; // { day, month, year }

// ── CLINIC CONSTANTS ─────────────────────────────────────────
const CLINIC_OPEN        = 9;   // 9 AM
const CLINIC_CLOSE       = 18;  // 6 PM (last slot start = 17, 18 is the end)
const LUNCH_START        = 12;
const LUNCH_END          = 13;
const MAX_PATIENTS_DAY   = 10;
const PENCIL_EXPIRY_HRS  = 8;
const WALKIN_EXPIRY_MINS = 30;

// ── SERVICE CATALOGUE ─────────────────────────────────────────
const SERVICES = [
  { id:'cleaning',   name:'Teeth Cleaning',      tier:'minor', duration:1, price:500,   icon:'🪥' },
  { id:'checkup',    name:'General Check-up',    tier:'minor', duration:1, price:300,   icon:'🔍' },
  { id:'extraction', name:'Tooth Extraction',    tier:'major', duration:2, price:1200,  icon:'🦷' },
  { id:'whitening',  name:'Teeth Whitening',     tier:'major', duration:2, price:2500,  icon:'✨' },
  { id:'ortho',      name:'Orthodontic Check',   tier:'ortho', duration:1, price:800,   icon:'📐' },
  { id:'braces',     name:'Braces Installation', tier:'major', duration:3, price:15000, icon:'⚙️' },
];

// ── DATA LAYER ────────────────────────────────────────────────
function getAllAppointments() {
  // TODO BACKEND: GET /api/appointments
  // Admin/receptionist → all. Client → only own (server-side filter).
  return JSON.parse(localStorage.getItem('bdc_appointments')) || [];
}
function _saveAppointments(appts) {
  localStorage.setItem('bdc_appointments', JSON.stringify(appts));
}
async function createAppointment(appt) {
  // TODO BACKEND: POST /api/appointments
  // Body: { day, month, year, time, service, patient, notes, status, pencilExpiry? }
  // Returns: { id, ...appt, createdAt }
  const appts    = getAllAppointments();
  appt.id        = 'appt_' + Date.now() + '_' + Math.random().toString(36).slice(2,6);
  appt.createdAt = new Date().toISOString();
  appts.push(appt);
  _saveAppointments(appts);
  return appt;
}
async function updateAppointment(id, fields) {
  // TODO BACKEND: PATCH /api/appointments/:id  Body: { ...fields }
  const appts = getAllAppointments();
  const idx   = appts.findIndex(a => a.id === id);
  if (idx !== -1) {
    appts[idx] = { ...appts[idx], ...fields, updatedAt: new Date().toISOString() };
    _saveAppointments(appts);
  }
}
async function cancelAppointment(id) {
  // TODO BACKEND: PATCH /api/appointments/:id  { status:'cancelled' }
  await updateAppointment(id, { status:'cancelled' });
}

function getWaitingList() {
  // TODO BACKEND: GET /api/waitlist
  return JSON.parse(localStorage.getItem('bdc_waitlist')) || [];
}
function _saveWaitlist(list) {
  localStorage.setItem('bdc_waitlist', JSON.stringify(list));
}
async function addToWaitlist(entry) {
  // TODO BACKEND: POST /api/waitlist
  const list        = getWaitingList();
  entry.id          = 'wl_' + Date.now();
  entry.requestedAt = new Date().toISOString();
  entry.status      = 'waiting';
  list.push(entry);
  _saveWaitlist(list);
}

// ── SCHEDULING RULES ─────────────────────────────────────────
function isLunchHour(hour) { return hour >= LUNCH_START && hour < LUNCH_END; }
function _activeStatuses() { return ['confirmed','pencil','walkin','paid']; }

function getActiveAppts(day, month, year) {
  return getAllAppointments().filter(a =>
    a.day === day && a.month === month && a.year === year &&
    a.status !== 'denied' && a.status !== 'cancelled'
  );
}

function getDayPatientCount(day, month, year) {
  return getActiveAppts(day, month, year)
    .filter(a => _activeStatuses().includes(a.status)).length;
}

function hasConflict(day, month, year, startHour, duration, excludeId = null) {
  for (let h = startHour; h < startHour + duration; h++) {
    if (isLunchHour(h)) return true;
  }
  const active = getActiveAppts(day, month, year).filter(a => a.id !== excludeId);
  for (let h = startHour; h < startHour + duration; h++) {
    if (active.some(a => {
      const dur = (SERVICES.find(s => s.id === a.service) || { duration:1 }).duration;
      return h >= a.time && h < a.time + dur;
    })) return true;
  }
  return false;
}

/** CHANGE: Returns true if date is in the past (before today) */
function isPastDate(day, month, year) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const date  = new Date(year, month, day);
  return date < today;
}

/** CHANGE: Returns true if day is Sunday */
function isSunday(day, month, year) {
  return new Date(year, month, day).getDay() === 0;
}

/** CHANGE: Returns true if the hour is in the past (today only) */
function isPastHour(day, month, year, hour) {
  const today = new Date();
  if (day !== today.getDate() || month !== today.getMonth() || year !== today.getFullYear())
    return isPastDate(day, month, year);
  return hour < today.getHours();
}

/** Auto-expire pencil/walkin bookings.
 *  TODO BACKEND: Replace with server-side cron job every 5 min.
 *  Endpoint: POST /api/cron/expire-pencil (cron secret header) */
function expirePencilBookings() {
  const now   = Date.now();
  const appts = getAllAppointments();
  let changed = false;
  appts.forEach(a => {
    if (!a.pencilExpiry) return;
    if (now > new Date(a.pencilExpiry).getTime() && ['pencil','walkin'].includes(a.status)) {
      a.status = 'cancelled';
      changed  = true;
    }
  });
  if (changed) _saveAppointments(appts);
}

// ── FORMAT HELPERS ────────────────────────────────────────────
function _fmtHour(hour) {
  const h    = hour > 12 ? hour - 12 : (hour === 0 ? 12 : hour);
  const ampm = hour < 12 ? 'AM' : 'PM';
  return `${h}:00 ${ampm}`;
}
function _fmtDate(a) {
  return new Date(a.year, a.month, a.day)
    .toLocaleDateString('default', { month:'short', day:'numeric', year:'numeric' });
}
function _svc(id) {
  return SERVICES.find(s => s.id === id) || { duration:1, name:'', icon:'', price:0 };
}

// ── POLISHED TIME WARNINGS ────────────────────────────────────
// CHANGE: Returns HTML for a styled warning banner instead of a plain alert
function _timeWarningHTML(type, title, body) {
  const configs = {
    conflict: { cls:'warn-conflict', icon:'🚫' },
    lunch:    { cls:'warn-lunch',    icon:'🍽' },
    capacity: { cls:'warn-capacity', icon:'⛔' },
    past:     { cls:'warn-past',     icon:'⏰' },
    sunday:   { cls:'warn-sunday',   icon:'🏠' },
  };
  const c = configs[type] || configs.conflict;
  return `<div class="time-warning ${c.cls}">
    <span class="time-warning-icon">${c.icon}</span>
    <div class="time-warning-text"><strong>${title}</strong>${body}</div>
  </div>`;
}

// ── CALENDAR RENDERING ────────────────────────────────────────
async function generateCalendar() {
  expirePencilBookings();
  updatePendingBanner();

  const grid = document.getElementById('calendarGrid');
  if (!grid) return;
  grid.innerHTML = '';

  const today = new Date();
  const month = currentDate.getMonth();
  const year  = currentDate.getFullYear();

  const titleEl = document.getElementById('calendarTitle');
  if (titleEl) titleEl.textContent =
    currentDate.toLocaleString('default', { month:'long' }) + ' ' + year;

  const firstDay  = new Date(year, month, 1).getDay();
  const totalDays = new Date(year, month + 1, 0).getDate();
  const appts     = getAllAppointments();
  const role      = getRole();

  for (let i = 0; i < firstDay; i++) {
    const e = document.createElement('div');
    e.className = 'day-cell empty';
    grid.appendChild(e);
  }

  for (let d = 1; d <= totalDays; d++) {
    const dayAppts  = appts.filter(a => a.day === d && a.month === month && a.year === year);
    const active    = dayAppts.filter(a => _activeStatuses().includes(a.status));
    const pending   = dayAppts.filter(a => a.status === 'pending');
    const isFull    = active.length >= MAX_PATIENTS_DAY;
    const isToday   = d === today.getDate() && month === today.getMonth() && year === today.getFullYear();
    const isPast    = isPastDate(d, month, year);
    const isSun     = isSunday(d, month, year);

    const cell = document.createElement('div');
    let cls = 'day-cell';
    if (isToday)            cls += ' today';
    if (isPast)             cls += ' past-date';        // CHANGE: past date class
    else if (isSun)         cls += ' sunday';           // CHANGE: sunday class
    else if (isFull)        cls += ' day-full';
    else if (active.length) cls += ' has-appt';
    if (pending.length && !isFull && !isPast && !isSun) cls += ' has-pending';
    cell.className = cls;

    const numEl = document.createElement('div');
    numEl.className   = 'day-num';
    numEl.textContent = d;
    cell.appendChild(numEl);

    // Sunday badge
    if (isSun) {
      const sb = document.createElement('div');
      sb.className   = 'day-dots';
      sb.innerHTML   = '<span style="font-size:.6rem;color:var(--danger);font-weight:700">Closed</span>';
      cell.appendChild(sb);
    } else {
      const dots = document.createElement('div');
      dots.className = 'day-dots';

      if (role === 'client') {
        const mine = dayAppts.filter(a => a.patient === getUsername());
        if (mine.length) {
          const s = document.createElement('span');
          s.className   = 'appt-count';
          s.textContent = mine.length + ' booked';
          dots.appendChild(s);
        }
      } else {
        if (active.length) {
          const s = document.createElement('span');
          s.className   = 'appt-count';
          s.textContent = `${active.length}/${MAX_PATIENTS_DAY}`;
          dots.appendChild(s);
        }
        if (pending.length) {
          const s = document.createElement('span');
          s.className   = 'appt-count pending-count';
          s.textContent = pending.length + ' pending';
          dots.appendChild(s);
        }
        if (isFull) {
          const s = document.createElement('span');
          s.className   = 'full-badge';
          s.textContent = '● FULL';
          dots.appendChild(s);
        }
      }
      cell.appendChild(dots);
    }

    // CHANGE: Past dates and Sundays are pointer-events:none via CSS,
    // but we also skip the event listener for safety
    if (!isPast && !isSun) {
      cell.addEventListener('click', () => openDay(d));
    }
    grid.appendChild(cell);
  }
}

function nextMonth() { currentDate.setMonth(currentDate.getMonth() + 1); generateCalendar(); }
function prevMonth() { currentDate.setMonth(currentDate.getMonth() - 1); generateCalendar(); }
function goToday()   { currentDate = new Date(); generateCalendar(); }

function updatePendingBanner() {
  const banner = document.getElementById('pendingBanner');
  if (!banner) return;
  const n = getAllAppointments().filter(a => a.status === 'pending').length;
  if (n) {
    banner.classList.remove('hidden');
    banner.innerHTML = `⏳ <strong>${n} pending request${n > 1 ? 's' : ''}</strong> awaiting your confirmation. Click a highlighted day to review.`;
  } else {
    banner.classList.add('hidden');
  }
}

// ── DAY / SCHEDULE VIEW ───────────────────────────────────────
async function openDay(day) {
  selectedDay = { day, month: currentDate.getMonth(), year: currentDate.getFullYear() };

  // Double-guard: past & sunday already blocked in calendar, but re-check here
  if (isPastDate(day, selectedDay.month, selectedDay.year)) {
    showToast(_timeWarningHTML('past','Past Date','This date has already passed.') , 'info');
    return;
  }
  if (isSunday(day, selectedDay.month, selectedDay.year)) {
    showToast('The clinic is closed on Sundays.', 'error');
    return;
  }

  hide('calendarSection');
  show('scheduleView');

  const date = new Date(selectedDay.year, selectedDay.month, selectedDay.day);
  const el   = document.getElementById('selectedDayTitle');
  if (el) el.textContent = date.toLocaleDateString('default', {
    weekday:'long', year:'numeric', month:'long', day:'numeric'
  });
  generateTimeGrid();
}

function generateTimeGrid() {
  const timeColumn  = document.getElementById('timeColumn');
  const eventColumn = document.getElementById('eventColumn');
  if (!timeColumn || !eventColumn) return;

  timeColumn.innerHTML  = '';
  eventColumn.innerHTML = '';

  expirePencilBookings();

  const { day, month, year } = selectedDay;
  const role     = getRole();
  const appts    = getAllAppointments().filter(a => a.day===day && a.month===month && a.year===year);
  const dayCount = getDayPatientCount(day, month, year);
  const isFull   = dayCount >= MAX_PATIENTS_DAY;

  const capEl = document.getElementById('dayCapacity');
  if (capEl) {
    capEl.textContent = `${dayCount} / ${MAX_PATIENTS_DAY} patients`;
    capEl.className   = 'day-capacity' + (isFull ? ' full' : dayCount >= 7 ? ' near-full' : '');
  }

  for (let hour = CLINIC_OPEN; hour <= CLINIC_CLOSE; hour++) {
    const isLunch  = isLunchHour(hour);
    const isPastHr = isPastHour(day, month, year, hour);

    const t = document.createElement('div');
    t.className   = 'time-slot';
    t.textContent = _fmtHour(hour);
    if (isLunch) t.style.background = '#f8fafc';
    if (isPastHr && !isLunch) t.style.opacity = '0.45';
    timeColumn.appendChild(t);

    const slot = document.createElement('div');
    // CHANGE: Past time slots get 'past-slot' class (non-clickable via CSS)
    slot.className = 'event-slot'
      + (isLunch ? ' blocked' : '')
      + (isPastHr && !isLunch ? ' past-slot' : '');

    if (!isLunch && !isPastHr) {
      if (role === 'client') {
        slot.addEventListener('click', () => openClientBookingModal(hour));
      } else {
        const hint = document.createElement('div');
        hint.className   = 'add-hint';
        hint.textContent = isFull ? '● Day full' : '+ Add appointment';
        slot.appendChild(hint);
        if (!isFull) slot.addEventListener('click', () => openAddModal(hour));
      }
    }
    eventColumn.appendChild(slot);
  }

  // Lunch break bar
  const lunchBar = document.createElement('div');
  lunchBar.className   = 'event-block lunch-block-bar';
  lunchBar.style.top   = ((LUNCH_START - CLINIC_OPEN) * 64) + 'px';
  lunchBar.style.height= (64 - 4) + 'px';
  lunchBar.textContent = '🍽 Lunch Break — No Appointments (12:00–1:00 PM)';
  eventColumn.appendChild(lunchBar);

  // Render appointment blocks
  appts.forEach(a => {
    if (a.time < CLINIC_OPEN || a.time > CLINIC_CLOSE) return;
    const svc = _svc(a.service);
    const dur = svc.duration;

    if (role === 'client' && a.patient !== getUsername()) {
      const busy = document.createElement('div');
      busy.className   = 'event-block busy-block';
      busy.style.top   = ((a.time - CLINIC_OPEN) * 64) + 'px';
      busy.style.height= (dur * 64 - 4) + 'px';
      busy.textContent = '🚫 Slot taken';
      eventColumn.appendChild(busy);
      return;
    }

    const block = document.createElement('div');
    block.className   = 'event-block status-' + (a.status || 'confirmed');
    block.style.top   = ((a.time - CLINIC_OPEN) * 64) + 'px';
    block.style.height= (dur * 64 - 4) + 'px';

    if (role === 'client') {
      const statusLabel = {
        pending:'⏳ Pending confirmation', confirmed:'✅ Confirmed',
        paid:'💰 Paid', denied:'✗ Denied', cancelled:'✗ Cancelled', pencil:'✏️ Tentative'
      }[a.status] || a.status;

      block.innerHTML = `<strong>${svc.icon} ${svc.name}</strong>
        <small style="display:block;opacity:.8;margin-top:2px">${statusLabel}</small>`;

      if (['pending','confirmed'].includes(a.status)) {
        const btn = document.createElement('button');
        btn.className   = 'block-btn deny-btn';
        btn.style.cssText = 'margin-top:5px;width:100%';
        btn.textContent = 'Cancel Request';
        btn.onclick     = e => { e.stopPropagation(); cancelClientAppt(a.id); };
        block.appendChild(btn);
      }
    } else {
      const pencilTag = a.status === 'pencil' ? ' <span style="font-size:.64rem;opacity:.7">(pencil)</span>' : '';
      const walkinTag = a.status === 'walkin' ? ' <span style="font-size:.64rem;opacity:.7">(walk-in)</span>' : '';
      block.innerHTML = `<strong>${a.patient}${pencilTag}${walkinTag}</strong>
        <small style="display:block;opacity:.8">${svc.icon} ${svc.name}</small>
        ${a.notes ? `<small style="display:block;opacity:.65">${a.notes}</small>` : ''}`;

      if (a.status === 'pending') {
        const acts = document.createElement('div');
        acts.className = 'block-actions';
        acts.innerHTML = `
          <button class="block-btn confirm-btn" onclick="event.stopPropagation();handleStatusChange('${a.id}','confirmed')">✓ Confirm</button>
          <button class="block-btn deny-btn"    onclick="event.stopPropagation();handleStatusChange('${a.id}','denied')">✗ Deny</button>`;
        block.appendChild(acts);
      } else if (['confirmed','pencil','walkin'].includes(a.status)) {
        block.addEventListener('click', e => { e.stopPropagation(); openEditModal(a); });
      }
    }
    eventColumn.appendChild(block);
  });
}

// ── STATUS CHANGE (Confirm / Deny) ────────────────────────────
async function handleStatusChange(id, status) {
  // TODO BACKEND: PATCH /api/appointments/:id  { status }
  await updateAppointment(id, { status });

  const appt    = getAllAppointments().find(a => a.id === id);
  const patient = appt ? appt.patient : id;
  const svcName = appt ? (_svc(appt.service).name || appt.service) : '';
  const dateStr = appt ? `${appt.day}/${appt.month+1}/${appt.year}` : '';

  if (status === 'confirmed') {
    logActivity('schedule_confirm',
      `${getUsername()} confirmed appointment for ${patient} — ${svcName} on ${dateStr}`);
    // CHANGE: Notify client of approval
    if (typeof notifyClient === 'function' && appt) {
      const d = new Date(appt.year, appt.month, appt.day)
        .toLocaleDateString('default',{month:'short',day:'numeric',year:'numeric'});
      notifyClient(patient,
        `✅ Your ${svcName} appointment on ${d} at ${_fmtHour(appt.time)} has been confirmed!`, 'confirmed');
    }
  } else if (status === 'denied') {
    logActivity('schedule_deny',
      `${getUsername()} denied appointment request for ${patient} — ${svcName} on ${dateStr}`);
    // CHANGE: Notify client of denial
    if (typeof notifyClient === 'function' && appt) {
      const d = new Date(appt.year, appt.month, appt.day)
        .toLocaleDateString('default',{month:'short',day:'numeric',year:'numeric'});
      notifyClient(patient,
        `❌ Your ${svcName} appointment request for ${d} at ${_fmtHour(appt.time)} was not approved. Please contact the clinic for more info.`, 'denied');
    }
  }

  generateTimeGrid();
  generateCalendar();
}

async function cancelClientAppt(id) {
  if (!confirm('Cancel this appointment request?')) return;
  await cancelAppointment(id);
  generateTimeGrid();
  generateCalendar();
  showToast('Appointment cancelled.', 'info');
}

function backToCalendar() {
  hide('scheduleView');
  show('calendarSection');
  generateCalendar();
}

// ── CLIENT BOOKING MODAL ──────────────────────────────────────
function openClientBookingModal(hour) {
  const { day, month, year } = selectedDay;

  // CHANGE: Polished inline warning checks
  if (isLunchHour(hour)) {
    showTimeWarning(_timeWarningHTML('lunch',
      'Lunch Break (12:00 PM – 1:00 PM)',
      'No appointments can be scheduled during the lunch break. Please choose a different time.'));
    return;
  }
  if (isPastHour(day, month, year, hour)) {
    showTimeWarning(_timeWarningHTML('past',
      'Time Slot Has Passed',
      'This time slot has already passed. Please choose a future time.'));
    return;
  }
  if (getDayPatientCount(day, month, year) >= MAX_PATIENTS_DAY) {
    return openWaitlistModal(hour);
  }

  document.getElementById('bookingTimeLabel').textContent =
    `${day}/${month+1}/${year} at ${_fmtHour(hour)}`;
  document.getElementById('bookingHour').value  = hour;
  document.getElementById('bookingNotes').value = '';

  const grid = document.getElementById('serviceGrid');
  grid.innerHTML = SERVICES.map(s => `
    <label class="service-card">
      <input type="radio" name="bookingService" value="${s.id}">
      <div class="service-inner">
        <div class="service-icon">${s.icon}</div>
        <div class="service-name">${s.name}</div>
        <div class="service-meta">${s.duration}hr · ₱${s.price.toLocaleString()}</div>
      </div>
    </label>`).join('');

  openModal('clientBookingModal');
}

function showTimeWarning(html) {
  // Display warning in a toast-like manner or inline
  showToast(html.replace(/<[^>]+>/g,'').trim(), 'error');
}

async function submitBookingRequest() {
  const svcEl = document.querySelector('input[name="bookingService"]:checked');
  const notes = document.getElementById('bookingNotes').value.trim();
  const hour  = parseInt(document.getElementById('bookingHour').value);

  if (!svcEl) return showToast('Please select a service.', 'error');

  const svc = _svc(svcEl.value);
  const { day, month, year } = selectedDay;

  // CHANGE: Polished conflict check
  if (hasConflict(day, month, year, hour, svc.duration)) {
    showToast('This time slot conflicts with an existing appointment. Please choose another.', 'error');
    return;
  }

  // Check if extending into lunch
  for (let h = hour; h < hour + svc.duration; h++) {
    if (isLunchHour(h)) {
      showToast(`This ${svc.duration}-hour procedure extends into the lunch break (12–1 PM). Please pick an earlier or later slot.`, 'error');
      return;
    }
  }

  // Check if extending past clinic close
  if (hour + svc.duration > CLINIC_CLOSE) {
    showToast(`This ${svc.duration}-hour procedure would end after clinic closing time (6:00 PM). Please choose an earlier slot.`, 'error');
    return;
  }

  const appt = await createAppointment({
    day, month, year, time:hour, service:svcEl.value,
    patient:getUsername(), notes, status:'pending'
  });

  // CHANGE: Notify all staff about new client request
  const d = new Date(year, month, day).toLocaleDateString('default', { month:'short', day:'numeric', year:'numeric' });
  if (typeof notifyStaffNewRequest === 'function') {
    notifyStaffNewRequest(getUsername(), svc.name, d, _fmtHour(hour));
  }

  closeModal('clientBookingModal');
  generateTimeGrid();
  generateCalendar();
  showToast('✅ Booking request sent! Awaiting staff confirmation.', 'success');
}

// ── WAITING LIST MODAL ────────────────────────────────────────
function openWaitlistModal(hour) {
  const { day, month, year } = selectedDay;
  document.getElementById('waitlistTimeLabel').textContent =
    `${day}/${month+1}/${year} around ${_fmtHour(hour)}`;
  document.getElementById('waitlistHour').value = hour;

  const grid = document.getElementById('waitlistServiceGrid');
  grid.innerHTML = SERVICES.map(s => `
    <label class="service-card">
      <input type="radio" name="waitlistService" value="${s.id}">
      <div class="service-inner">
        <div class="service-icon">${s.icon}</div>
        <div class="service-name">${s.name}</div>
        <div class="service-meta">${s.duration}hr · ₱${s.price.toLocaleString()}</div>
      </div>
    </label>`).join('');

  openModal('waitlistModal');
}

async function submitWaitlistRequest() {
  const svcEl = document.querySelector('input[name="waitlistService"]:checked');
  const hour  = parseInt(document.getElementById('waitlistHour').value);
  if (!svcEl) return showToast('Please select a service.', 'error');

  const { day, month, year } = selectedDay;
  await addToWaitlist({
    patient:getUsername(), service:svcEl.value,
    preferredDay:day, preferredMonth:month, preferredYear:year, preferredHour:hour
  });

  // Notify staff
  const svc = _svc(svcEl.value);
  const d   = new Date(year, month, day).toLocaleDateString('default', { month:'short', day:'numeric', year:'numeric' });
  if (typeof notifyStaffNewRequest === 'function') {
    notifyStaffNewRequest(getUsername(), svc.name + ' (Waitlist)', d, _fmtHour(hour));
  }

  closeModal('waitlistModal');
  showToast("Added to waiting list! You'll be notified when a slot opens.", 'success');
}

// ── STAFF ADD / EDIT MODALS ───────────────────────────────────
function openAddModal(hour) {
  const { day, month, year } = selectedDay;

  // CHANGE: Polished warnings for staff too
  if (isLunchHour(hour)) {
    showToast('Cannot schedule during the lunch break (12:00–1:00 PM).', 'error'); return;
  }
  if (isPastHour(day, month, year, hour)) {
    showToast('This time slot has already passed.', 'info'); return;
  }
  if (hasConflict(day, month, year, hour, 1)) {
    showToast('This slot is already occupied by another appointment.', 'error'); return;
  }

  document.getElementById('modalTitle').textContent = 'New Appointment';
  document.getElementById('modalSub').textContent   = `${day}/${month+1}/${year} — ${_fmtHour(hour)}`;
  document.getElementById('staffPatientName').value = '';
  document.getElementById('staffNotes').value       = '';
  document.getElementById('staffHour').value        = hour;
  document.getElementById('editApptId').value       = '';
  document.getElementById('staffBookingType').value = 'confirmed';

  _populateServiceSelect('staffService', null);
  hide('deleteApptWrap');
  hide('rescheduleSection');
  hide('pencilSection');
  openModal('staffApptModal');
}

function openEditModal(appt) {
  document.getElementById('modalTitle').textContent = 'Edit / Manage Appointment';
  document.getElementById('modalSub').textContent   = `${appt.day}/${appt.month+1}/${appt.year} — ${_fmtHour(appt.time)}`;
  document.getElementById('staffPatientName').value = appt.patient;
  document.getElementById('staffNotes').value       = appt.notes || '';
  document.getElementById('staffHour').value        = appt.time;
  document.getElementById('editApptId').value       = appt.id;
  document.getElementById('staffBookingType').value = appt.status || 'confirmed';

  _populateServiceSelect('staffService', appt.service);
  show('deleteApptWrap');
  show('rescheduleSection');

  if (['pencil','walkin'].includes(appt.status)) {
    show('pencilSection');
    const expEl = document.getElementById('pencilExpiryLabel');
    if (expEl) expEl.textContent = appt.pencilExpiry
      ? 'Expires: ' + new Date(appt.pencilExpiry).toLocaleTimeString()
      : 'No expiry set';
  } else {
    hide('pencilSection');
  }
  openModal('staffApptModal');
}

function openWalkinModal() {
  const now = new Date().getHours();
  document.getElementById('walkinPatientName').value = '';
  document.getElementById('walkinNotes').value       = '';

  const hourSel = document.getElementById('walkinHour');
  hourSel.innerHTML = Array.from({ length: CLINIC_CLOSE - CLINIC_OPEN }, (_,i) => i + CLINIC_OPEN)
    .filter(h => !isLunchHour(h))
    .map(h => `<option value="${h}" ${h === now ? 'selected' : ''}>${_fmtHour(h)}</option>`)
    .join('');

  _populateServiceSelect('walkinService', null);
  openModal('walkinModal');
}

function _populateServiceSelect(elId, selectedId) {
  const sel = document.getElementById(elId);
  if (!sel) return;
  sel.innerHTML = SERVICES.map(s =>
    `<option value="${s.id}" ${s.id === selectedId ? 'selected' : ''}>${s.icon} ${s.name} (${s.tier}, ${s.duration}hr) — ₱${s.price.toLocaleString()}</option>`
  ).join('');
}

async function submitWalkin() {
  const name    = document.getElementById('walkinPatientName').value.trim();
  const service = document.getElementById('walkinService').value;
  const hour    = parseInt(document.getElementById('walkinHour').value);
  const notes   = document.getElementById('walkinNotes').value.trim();

  if (!name)          return showToast('Please enter the patient name.', 'error');
  if (isLunchHour(hour)) return showToast('Cannot book during lunch break (12–1 PM).', 'error');

  const { day, month, year } = selectedDay;
  const svc = _svc(service);

  // CHANGE: Check out-of-hours
  if (hour + svc.duration > CLINIC_CLOSE)
    return showToast(`This ${svc.duration}-hour procedure would end after closing time. Please choose an earlier slot.`, 'error');

  if (hasConflict(day, month, year, hour, svc.duration))
    return showToast('Conflict detected with an existing appointment.', 'error');

  const expiry = new Date(Date.now() + WALKIN_EXPIRY_MINS * 60000).toISOString();
  await createAppointment({ day, month, year, time:hour, service, patient:name,
    notes, status:'walkin', pencilExpiry:expiry });

  logActivity('walkin',
    `${getUsername()} created walk-in for ${name} — ${svc.name} on ${day}/${month+1}/${year} at ${_fmtHour(hour)}`);

  closeModal('walkinModal');
  generateTimeGrid();
  generateCalendar();
  showToast(`Walk-in booked for ${name}. Slot holds for ${WALKIN_EXPIRY_MINS} min.`, 'success');
}

async function confirmStaffAppointment() {
  const name    = document.getElementById('staffPatientName').value.trim();
  const service = document.getElementById('staffService').value;
  const notes   = document.getElementById('staffNotes').value.trim();
  const hour    = parseInt(document.getElementById('staffHour').value);
  const editId  = document.getElementById('editApptId').value;
  const type    = document.getElementById('staffBookingType').value;

  if (!name) return showToast('Please enter a patient name.', 'error');
  if (isLunchHour(hour)) return showToast('Cannot book during the lunch break (12–1 PM).', 'error');

  const { day, month, year } = selectedDay;
  const svc = _svc(service);

  // CHANGE: Extended checks
  if (hour + svc.duration > CLINIC_CLOSE)
    return showToast(`This ${svc.duration}-hour procedure would end past closing time (6 PM). Choose an earlier slot.`, 'error');

  for (let h = hour; h < hour + svc.duration; h++) {
    if (isLunchHour(h))
      return showToast(`This ${svc.duration}-hour procedure overlaps the lunch break (12–1 PM). Choose a different slot.`, 'error');
  }

  if (hasConflict(day, month, year, hour, svc.duration, editId))
    return showToast('Slot conflict detected with an existing appointment.', 'error');

  const pencilExpiry = type === 'pencil'
    ? new Date(Date.now() + PENCIL_EXPIRY_HRS * 3600000).toISOString()
    : null;

  if (editId) {
    await updateAppointment(editId, { patient:name, service, notes, time:hour, status:type, pencilExpiry });
    logActivity('schedule_edit',
      `${getUsername()} edited appointment for ${name} — ${svc.name} on ${day}/${month+1}/${year} at ${_fmtHour(hour)} [${type}]`);
  } else {
    await createAppointment({ day, month, year, time:hour, service, patient:name, notes, status:type, pencilExpiry });
    logActivity('schedule_create',
      `${getUsername()} created ${type} appointment for ${name} — ${svc.name} on ${day}/${month+1}/${year} at ${_fmtHour(hour)}`);
  }

  closeModal('staffApptModal');
  generateTimeGrid();
  generateCalendar();
  showToast(editId ? 'Appointment updated.' : 'Appointment created.', 'success');
}

async function rescheduleAppointment() {
  const editId  = document.getElementById('editApptId').value;
  const newDate = document.getElementById('rescheduleDate').value;
  const newHour = parseInt(document.getElementById('rescheduleHour').value);

  if (!editId || !newDate || isNaN(newHour))
    return showToast('Please set both a new date and time.', 'error');

  const [newYear, newMonthRaw, newDay] = newDate.split('-').map(Number);
  const newMonth = newMonthRaw - 1;

  // CHANGE: Comprehensive validation for reschedule
  if (isSunday(newDay, newMonth, newYear))
    return showToast('The clinic is closed on Sundays. Please choose another date.', 'error');

  if (isPastDate(newDay, newMonth, newYear))
    return showToast('Cannot reschedule to a date in the past.', 'error');

  if (isLunchHour(newHour))
    return showToast('Cannot reschedule to the lunch break (12–1 PM).', 'error');

  const appt = getAllAppointments().find(a => a.id === editId);
  if (!appt) return;

  const svc = _svc(appt.service);

  if (newHour + svc.duration > CLINIC_CLOSE)
    return showToast(`This ${svc.duration}-hour procedure would end past closing time. Choose an earlier slot.`, 'error');

  for (let h = newHour; h < newHour + svc.duration; h++) {
    if (isLunchHour(h))
      return showToast('The procedure would overlap the lunch break. Choose a different time.', 'error');
  }

  if (hasConflict(newDay, newMonth, newYear, newHour, svc.duration, editId))
    return showToast('Conflict detected at the new slot. Another appointment is there.', 'error');

  // TODO BACKEND: PATCH /api/appointments/:editId
  // Body: { day:newDay, month:newMonth, year:newYear, time:newHour, status:'confirmed' }
  await updateAppointment(editId, { day:newDay, month:newMonth, year:newYear, time:newHour, status:'confirmed' });

  logActivity('schedule_reschedule',
    `${getUsername()} rescheduled ${appt.patient}'s appointment (${svc.name}) ` +
    `from ${appt.day}/${appt.month+1}/${appt.year} to ${newDay}/${newMonth+1}/${newYear} at ${_fmtHour(newHour)}`);

  // CHANGE: Notify client of reschedule
  if (typeof notifyClient === 'function') {
    const dNew = new Date(newYear, newMonth, newDay).toLocaleDateString('default',{month:'short',day:'numeric',year:'numeric'});
    notifyClient(appt.patient,
      `📅 Your ${svc.name} appointment has been rescheduled to ${dNew} at ${_fmtHour(newHour)}.`, 'reschedule');
  }

  closeModal('staffApptModal');
  generateTimeGrid();
  generateCalendar();
  showToast('Appointment rescheduled successfully.', 'success');
}

async function confirmDeleteAppointment() {
  const id = document.getElementById('editApptId').value;
  if (!id) return;
  if (!confirm('Cancel this appointment? This cannot be undone.')) return;

  const appt    = getAllAppointments().find(a => a.id === id);
  const patient = appt ? appt.patient : id;
  const svcName = appt ? (_svc(appt.service).name || appt.service) : '';
  const dateStr = appt ? `${appt.day}/${appt.month+1}/${appt.year}` : '';

  await cancelAppointment(id);

  logActivity('schedule_cancel',
    `${getUsername()} cancelled appointment for ${patient} — ${svcName} on ${dateStr}`);

  // CHANGE: Notify client of cancellation
  if (typeof notifyClient === 'function' && appt) {
    const d = new Date(appt.year, appt.month, appt.day)
      .toLocaleDateString('default',{month:'short',day:'numeric',year:'numeric'});
    notifyClient(patient,
      `❌ Your ${svcName} appointment on ${d} at ${_fmtHour(appt.time)} has been cancelled by staff. Please contact us to reschedule.`, 'cancelled');
  }

  closeModal('staffApptModal');
  generateTimeGrid();
  generateCalendar();
  showToast('Appointment cancelled.', 'info');
}
