// ================================================================
//  reports.js — Reports, Billing, Payments, Activity Log
//
//  CHANGE LOG (last update):
//    • Activity Log is now a SEPARATE standalone card below the
//      appointments table — it has its own header, filter tabs,
//      and search box.
//    • Only staff actions are shown (client logs are never stored —
//      filtered at the logActivity() level in auth.js).
//    • Activity log displays action type badges with distinct colors:
//        schedule_create     → blue
//        schedule_edit       → indigo
//        schedule_confirm    → green
//        schedule_deny       → red
//        schedule_cancel     → gray
//        schedule_reschedule → purple
//        walkin              → pink/violet
//        payment             → emerald
//        login               → slate
//    • Activity log has its own "All / Scheduling / Payments / Login"
//      filter tabs so staff can quickly find relevant entries.
//    • Revenue counts ONLY appointments with status = 'paid'.
//    • Admin has full access including braces approval.
//    • Receptionist has same access as admin for billing.
//
//  TODO BACKEND: every function has the exact API call to wire up.
// ================================================================

const PRICE_MAP = {
  cleaning:500, checkup:300, extraction:1200,
  whitening:2500, ortho:800, braces:15000
};
const SERVICE_LABELS = {
  cleaning:'🪥 Teeth Cleaning',  checkup:'🔍 General Check-up',
  extraction:'🦷 Tooth Extraction', whitening:'✨ Teeth Whitening',
  ortho:'📐 Orthodontic Check',  braces:'⚙️ Braces Installation'
};

let _activePeriod   = 'monthly';
let _activeLogFilter = 'all'; // 'all' | 'scheduling' | 'payment' | 'login'

// ── PERIOD FILTER ─────────────────────────────────────────────

function _dateRange(period) {
  const now = new Date(), start = new Date();
  if (period === 'daily') {
    start.setHours(0,0,0,0);
  } else if (period === 'weekly') {
    start.setDate(now.getDate() - now.getDay()); start.setHours(0,0,0,0);
  } else {
    start.setDate(1); start.setHours(0,0,0,0);
  }
  return { start, end: now };
}

function _apptDate(a) { return new Date(a.year, a.month, a.day, a.time||0); }

function _filterPeriod(appts, period) {
  const { start, end } = _dateRange(period);
  return appts.filter(a => { const d=_apptDate(a); return d>=start && d<=end; });
}

function setPeriod(period) {
  _activePeriod = period;
  ['daily','weekly','monthly'].forEach(p => {
    const btn = document.getElementById('tab_'+p);
    if (btn) btn.classList.toggle('active', p===period);
  });
  loadReports();
}

// ── ACTIVITY LOG FILTER ───────────────────────────────────────
//
//  CHANGE: Activity log now has its own filter tabs separate from
//  the appointment period tabs. This lets staff jump directly to
//  scheduling actions, payments, or login events.

function setLogFilter(filter) {
  _activeLogFilter = filter;
  ['all','scheduling','payment','login'].forEach(f => {
    const btn = document.getElementById('logTab_' + f);
    if (btn) btn.classList.toggle('active', f === filter);
  });
  _renderActivityLog();
}

// ── MAIN LOAD ─────────────────────────────────────────────────

async function loadReports() {
  // TODO BACKEND: GET /api/reports?period=<daily|weekly|monthly>
  // Headers: { Authorization: 'Bearer <token>' }
  // Returns: { appointments: [...], stats: { revenue, balances, counts } }
  const all    = JSON.parse(localStorage.getItem('bdc_appointments')) || [];
  const period = _filterPeriod(all, _activePeriod);

  const paid      = period.filter(a => a.status==='paid');
  const confirmed = period.filter(a => a.status==='confirmed');
  const pending   = period.filter(a => a.status==='pending');
  const denied    = period.filter(a => a.status==='denied');
  const cancelled = period.filter(a => a.status==='cancelled');

  const revenue = paid
    .filter(a => a.fullyPaid)
    .reduce((s,a) => s + (PRICE_MAP[a.service]||500), 0);

  const downRevenue = paid
    .filter(a => a.downPayment)
    .reduce((s,a) => s + (a.downPayment||0), 0);

  const balances = all
    .filter(a => a.downPaymentPaid && !a.fullyPaid && a.status !== 'cancelled' && a.status !== 'denied')
    .reduce((s,a) => s + ((PRICE_MAP[a.service]||500) - (a.downPayment||0)), 0);

  const _set = (id,v) => { const el=document.getElementById(id); if(el) el.textContent=v; };
  _set('statPaid',      paid.length);
  _set('statConfirmed', confirmed.length);
  _set('statPending',   pending.length);
  _set('statDenied',    denied.length + cancelled.length);
  _set('statTotal',     period.length);
  _set('statRevenue',   '₱' + (revenue + downRevenue).toLocaleString());
  _set('statBalance',   '₱' + balances.toLocaleString());

  const labelMap = { daily:"Today's", weekly:"This Week's", monthly:"This Month's" };
  _set('statRevenueLabel', (labelMap[_activePeriod]||'') + ' Revenue (paid only)');

  _renderReportTable(period);
  _renderActivityLog();
}

// ── REPORT TABLE ──────────────────────────────────────────────

function _renderReportTable(appts) {
  const tbody = document.getElementById('reportTbody');
  if (!tbody) return;

  if (!appts.length) {
    tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:var(--slate);padding:38px">No appointments for this period.</td></tr>`;
    return;
  }

  const sorted = [...appts].sort((a,b) => _apptDate(b) - _apptDate(a));

  tbody.innerHTML = sorted.map(a => {
    const date   = new Date(a.year,a.month,a.day).toLocaleDateString('default',{year:'numeric',month:'short',day:'numeric'});
    const h      = a.time>12?a.time-12:(a.time===12?12:a.time);
    const ampm   = a.time<12?'AM':'PM';
    const status = a.status||'confirmed';
    const price  = PRICE_MAP[a.service]||500;
    const isPaid = status==='paid';

    let feeCell = '—';
    if (isPaid) {
      if (a.downPayment && !a.fullyPaid) {
        feeCell = `₱${a.downPayment.toLocaleString()} dp / ₱${(price-a.downPayment).toLocaleString()} bal`;
      } else {
        feeCell = '₱' + price.toLocaleString();
      }
    }

    const methodBadge = a.paymentMethod
      ? `<span class="badge" style="background:#f5f3ff;color:#5b21b6">${a.paymentMethod}</span>`
      : '';

    const action = status==='confirmed'
      ? `<button class="pay-btn" onclick="openPaymentModal('${a.id}')">Mark Paid</button>`
      : '';

    return `<tr>
      <td><strong>${a.patient}</strong></td>
      <td>${SERVICE_LABELS[a.service]||a.service||'—'}</td>
      <td>${date}</td>
      <td>${h}:00 ${ampm}</td>
      <td><span class="badge ${status}">${_cap(status)}</span></td>
      <td style="font-weight:${isPaid?'600':'400'};color:${isPaid?'var(--success)':'var(--slate)'}">
        ${feeCell} ${methodBadge}</td>
      <td>${action}</td>
    </tr>`;
  }).join('');
}

// ── PAYMENT MODAL ─────────────────────────────────────────────

function openPaymentModal(id) {
  // TODO BACKEND: GET /api/appointments/:id  to get latest appointment state
  const appt = (JSON.parse(localStorage.getItem('bdc_appointments'))||[]).find(a=>a.id===id);
  if (!appt) return;

  const price = PRICE_MAP[appt.service]||500;
  document.getElementById('payApptId').value            = id;
  document.getElementById('payPatientLabel').textContent = appt.patient;
  document.getElementById('payServiceLabel').textContent = SERVICE_LABELS[appt.service]||appt.service;
  document.getElementById('payTotalLabel').textContent   = '₱' + price.toLocaleString();
  document.getElementById('payMethod').value             = 'cash';
  document.getElementById('payDownPayment').value        = '';

  const fullRadio = document.getElementById('payFullAmount');
  if (fullRadio) fullRadio.checked = true;

  const bracesNote = document.getElementById('bracesNote');
  if (bracesNote) bracesNote.classList.toggle('hidden', appt.service !== 'braces');

  togglePaymentType();
  openModal('paymentModal');
}

function togglePaymentType() {
  const isFull = document.getElementById('payFullAmount')?.checked;
  const dpRow  = document.getElementById('downPaymentRow');
  if (dpRow) dpRow.classList.toggle('hidden', !!isFull);
}

async function confirmPayment() {
  const id     = document.getElementById('payApptId').value;
  const method = document.getElementById('payMethod').value;
  const isFull = document.getElementById('payFullAmount')?.checked;
  const down   = isFull ? 0 : parseFloat(document.getElementById('payDownPayment')?.value||0);

  if (!isFull && down <= 0)
    return showToast('Enter a valid down payment amount.', 'error');

  const appts = JSON.parse(localStorage.getItem('bdc_appointments'))||[];
  const appt  = appts.find(a=>a.id===id);
  if (!appt) return;

  // TODO BACKEND: POST /api/payments
  // Headers: { Authorization: 'Bearer <token>' }
  // Body:    { appointmentId: id, method, isFull, downAmount: down }
  // Returns: { success, updatedAppointment }
  // Note:    braces down payment must first be approved via
  //          GET /api/payments/braces-approval before this call.

  if (appt.service==='braces' && !isFull) {
    // TODO BACKEND: POST /api/payments/braces-approval  { appointmentId: id, downAmount: down }
    // Triggers admin review workflow. Payment is held until approved.
    logActivity('payment',
      `${getUsername()} submitted braces down payment for ${appt.patient} — awaiting admin approval`);
    showToast('Braces down payment submitted for approval.', 'info');
  }

  const fields = {
    status:          isFull ? 'paid' : 'confirmed',
    paymentMethod:   method,
    paidAt:          new Date().toISOString(),
    fullyPaid:       !!isFull,
    downPayment:     isFull ? 0 : down,
    downPaymentPaid: !isFull
  };

  const idx = appts.findIndex(a=>a.id===id);
  if (idx !== -1) {
    appts[idx] = { ...appts[idx], ...fields };
    localStorage.setItem('bdc_appointments', JSON.stringify(appts));
  }

  const amount = isFull ? (PRICE_MAP[appt.service]||500) : down;
  // CHANGE: payment logging now always uses 'payment' type so the
  // log filter tab can show only payment events
  logActivity('payment',
    `${getUsername()} recorded ₱${amount.toLocaleString()} (${method}) payment for ${appt.patient} — ${SERVICE_LABELS[appt.service]||appt.service}${isFull ? ' [full]' : ' [down payment]'}`);

  closeModal('paymentModal');
  loadReports();
  showToast(isFull ? 'Payment recorded. Appointment marked Paid.' : `Down payment ₱${down.toLocaleString()} recorded.`, 'success');
}

// ── ACTIVITY LOG (SEPARATE SECTION) ──────────────────────────
//
//  CHANGE: Activity log is now a fully independent section with:
//    - Its own filter tabs (All / Scheduling / Payments / Login)
//    - Action type badges with color coding
//    - Actor column showing which staff member performed the action
//    - Only staff actions appear (client actions are never stored)

// Maps action types to their filter bucket
const _LOG_BUCKET = {
  schedule_create:     'scheduling',
  schedule_edit:       'scheduling',
  schedule_confirm:    'scheduling',
  schedule_deny:       'scheduling',
  schedule_cancel:     'scheduling',
  schedule_reschedule: 'scheduling',
  walkin:              'scheduling',
  payment:             'payment',
  login:               'login',
  system:              'all'
};

// Badge style per action type
const _LOG_BADGE = {
  schedule_create:     { label:'Created',      bg:'#dbeafe', color:'#1e40af' },
  schedule_edit:       { label:'Edited',        bg:'#e0e7ff', color:'#3730a3' },
  schedule_confirm:    { label:'Confirmed',     bg:'#dcfce7', color:'#14532d' },
  schedule_deny:       { label:'Denied',        bg:'#fee2e2', color:'#b91c1c' },
  schedule_cancel:     { label:'Cancelled',     bg:'#f1f5f9', color:'#475569' },
  schedule_reschedule: { label:'Rescheduled',   bg:'#f5f3ff', color:'#5b21b6' },
  walkin:              { label:'Walk-in',        bg:'#fdf4ff', color:'#7e22ce' },
  payment:             { label:'Payment',        bg:'#d1fae5', color:'#065f46' },
  login:               { label:'Login',          bg:'#f8fafc', color:'#475569' },
  system:              { label:'System',         bg:'#f8fafc', color:'#94a3b8' },
};

function _renderActivityLog() {
  const wrap = document.getElementById('activityLogWrap');
  if (!wrap) return;

  // TODO BACKEND: GET /api/activity?limit=200&filter=<all|scheduling|payment|login>
  // Headers: { Authorization: 'Bearer <token>' }
  // Returns: { logs: [{ id, type, message, username, role, timestamp }] }
  // Note:    backend filters out client-role entries server-side before returning.
  //          Use cursor-based pagination for large result sets.
  let logs = JSON.parse(localStorage.getItem('bdc_activity')) || [];

  // Apply filter
  if (_activeLogFilter !== 'all') {
    logs = logs.filter(l => _LOG_BUCKET[l.type] === _activeLogFilter);
  }

  logs = logs.slice(0, 100);

  if (!logs.length) {
    wrap.innerHTML = `<div style="color:var(--slate);font-size:.84rem;padding:22px;text-align:center">
      No ${_activeLogFilter === 'all' ? '' : _activeLogFilter + ' '}activity recorded yet.</div>`;
    return;
  }

  wrap.innerHTML = logs.map(l => {
    const t       = new Date(l.timestamp);
    const dateStr = t.toLocaleDateString('default',{month:'short',day:'numeric',year:'numeric'});
    const timeStr = t.toLocaleTimeString('default',{hour:'2-digit',minute:'2-digit'});
    const badge   = _LOG_BADGE[l.type] || _LOG_BADGE.system;
    const roleTag = l.role ? `<span style="font-size:.64rem;background:#f1f5f9;color:#64748b;padding:1px 6px;border-radius:10px;text-transform:uppercase;letter-spacing:.05em">${l.role}</span>` : '';

    return `<div class="log-row" style="align-items:flex-start">
      <div style="width:8px;height:8px;border-radius:50%;background:${badge.color};margin-top:6px;flex-shrink:0"></div>
      <div style="flex:1;min-width:0">
        <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;margin-bottom:2px">
          <span style="background:${badge.bg};color:${badge.color};font-size:.65rem;font-weight:700;padding:2px 8px;border-radius:10px;letter-spacing:.04em">${badge.label}</span>
          <strong style="font-size:.82rem;color:var(--navy)">${l.username}</strong>
          ${roleTag}
        </div>
        <div style="font-size:.82rem;color:var(--navy);line-height:1.45">${l.message}</div>
        <div class="log-time" style="margin-top:2px">${dateStr} · ${timeStr}</div>
      </div>
    </div>`;
  }).join('');
}

// ── UTIL ──────────────────────────────────────────────────────
function _cap(s) { return s ? s.charAt(0).toUpperCase()+s.slice(1) : ''; }
