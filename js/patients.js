// ================================================================
//  patients.js — Patient Records Module
//  Stores: name, age, contact, medicalHistory, treatmentLog
//  TODO BACKEND: every function has the API call to swap in.
// ================================================================

let _patientSearch = '';

// ── DATA ──────────────────────────────────────────────────────

function getAllPatients() {
  // TODO BACKEND: GET /api/patients  → Patient[]
  return JSON.parse(localStorage.getItem('bdc_patients')) || [];
}

function _savePatients(patients) {
  localStorage.setItem('bdc_patients', JSON.stringify(patients));
}

// ── LOAD & RENDER ─────────────────────────────────────────────

async function loadPatients() {
  // TODO BACKEND: GET /api/patients?search=<query>
  let patients = getAllPatients();

  // Auto-import any patient names from appointments not yet in the records store
  const appts = JSON.parse(localStorage.getItem('bdc_appointments')) || [];
  const known = new Set(patients.map(p => p.name.toLowerCase()));
  appts.forEach(a => {
    if (a.patient && !known.has(a.patient.toLowerCase())) {
      patients.push({ id:'pat_auto_'+encodeURIComponent(a.patient), name:a.patient,
        age:'', contact:'', medicalHistory:'', treatmentLog:[], auto:true });
      known.add(a.patient.toLowerCase());
    }
  });

  if (_patientSearch) {
    const q = _patientSearch.toLowerCase();
    patients = patients.filter(p =>
      p.name.toLowerCase().includes(q) || (p.contact||'').includes(q)
    );
  }

  _renderPatients(patients);
}

function searchPatients() {
  _patientSearch = (document.getElementById('patientSearch')||{}).value?.trim() || '';
  loadPatients();
}

function _renderPatients(patients) {
  const tbody = document.getElementById('patientsTbody');
  if (!tbody) return;

  if (!patients.length) {
    tbody.innerHTML = `<tr><td colspan="5" style="text-align:center;color:var(--slate);padding:36px">
      ${_patientSearch ? 'No patients match your search.' : 'No patient records yet.'}</td></tr>`;
    return;
  }

  const appts = JSON.parse(localStorage.getItem('bdc_appointments')) || [];

  tbody.innerHTML = patients.map(p => {
    const patAppts = appts.filter(a => a.patient===p.name && !['cancelled','denied'].includes(a.status));
    const paid     = patAppts.filter(a => a.status==='paid');
    const sorted   = [...patAppts].sort((a,b)=>new Date(b.year,b.month,b.day)-new Date(a.year,a.month,a.day));
    const last     = sorted[0];
    const lastDate = last
      ? new Date(last.year,last.month,last.day).toLocaleDateString('default',{month:'short',day:'numeric',year:'numeric'})
      : '—';

    return `<tr>
      <td>
        <strong>${p.name}</strong>
        ${p.age ? `<small style="display:block;color:var(--slate)">${p.age} yrs old</small>` : ''}
      </td>
      <td>${p.contact||'—'}</td>
      <td>${patAppts.length} (${paid.length} paid)</td>
      <td>${lastDate}</td>
      <td><button class="assign-btn" onclick="openPatientModal('${p.id}')">View / Edit</button></td>
    </tr>`;
  }).join('');
}

// ── PATIENT MODAL ─────────────────────────────────────────────

function openPatientModal(patientId) {
  // TODO BACKEND: GET /api/patients/:id  → Patient with treatmentLog
  const patients = getAllPatients();
  let p = patients.find(pt => pt.id === patientId);

  if (!p) {
    // Auto-derived patient — build minimal record
    const appts = JSON.parse(localStorage.getItem('bdc_appointments')) || [];
    const name  = appts.find(a => 'pat_auto_'+encodeURIComponent(a.patient) === patientId)?.patient || '';
    p = { id:patientId, name, age:'', contact:'', medicalHistory:'', treatmentLog:[], auto:true };
  }

  const set = (id,v) => { const el=document.getElementById(id); if(el) el.value=v; };
  document.getElementById('patModalTitle').textContent = p.auto ? 'Add Patient Record' : 'Edit Patient';
  set('patId',        p.id || '');
  set('patName',      p.name || '');
  set('patAge',       p.age || '');
  set('patContact',   p.contact || '');
  set('patMedHistory',p.medicalHistory || '');

  _renderTreatmentLog(p);
  openModal('patientModal');
}

function openNewPatientModal() {
  document.getElementById('patModalTitle').textContent = 'New Patient';
  ['patId','patName','patAge','patContact','patMedHistory'].forEach(id => {
    const el = document.getElementById(id); if(el) el.value='';
  });
  const w = document.getElementById('treatmentLogWrap');
  if (w) w.innerHTML = '<p style="color:var(--slate);font-size:.83rem">No history yet.</p>';
  openModal('patientModal');
}

function _renderTreatmentLog(patient) {
  const wrap = document.getElementById('treatmentLogWrap');
  if (!wrap) return;

  const SMAP = { cleaning:'🪥 Teeth Cleaning', checkup:'🔍 General Check-up',
    extraction:'🦷 Tooth Extraction', whitening:'✨ Teeth Whitening',
    ortho:'📐 Orthodontic Check', braces:'⚙️ Braces Installation' };

  const appts = JSON.parse(localStorage.getItem('bdc_appointments')) || [];
  const apptHistory = appts
    .filter(a => a.patient===patient.name && ['confirmed','paid'].includes(a.status))
    .map(a => ({ date:new Date(a.year,a.month,a.day), label:SMAP[a.service]||a.service, notes:a.notes||'', status:a.status }));

  const manualLog = (patient.treatmentLog||[]).map(t => ({
    date:new Date(t.date), label:t.procedure, notes:t.notes||'', status:'logged'
  }));

  const all = [...apptHistory, ...manualLog].sort((a,b) => b.date - a.date);

  if (!all.length) {
    wrap.innerHTML = '<p style="color:var(--slate);font-size:.83rem;padding:6px 0">No treatment history yet.</p>';
    return;
  }

  wrap.innerHTML = all.map(t => `
    <div style="display:flex;gap:11px;padding:9px 0;border-bottom:1px solid var(--border);align-items:flex-start">
      <div style="font-size:.72rem;color:var(--slate);white-space:nowrap;min-width:86px">
        ${t.date.toLocaleDateString('default',{month:'short',day:'numeric',year:'numeric'})}
      </div>
      <div style="flex:1">
        <div style="font-size:.83rem;font-weight:600;color:var(--navy)">${t.label}</div>
        ${t.notes ? `<div style="font-size:.76rem;color:var(--slate);margin-top:1px">${t.notes}</div>` : ''}
      </div>
      <span class="badge ${t.status}">${t.status}</span>
    </div>`).join('');
}

async function savePatientRecord() {
  const id      = document.getElementById('patId').value;
  const name    = document.getElementById('patName').value.trim();
  const age     = document.getElementById('patAge').value.trim();
  const contact = document.getElementById('patContact').value.trim();
  const medHist = document.getElementById('patMedHistory').value.trim();

  if (!name) return showToast('Patient name is required.', 'error');

  // TODO BACKEND: POST /api/patients  (creates if no id, updates if id provided)
  // Body: { name, age, contact, medicalHistory }
  // Returns: { id, ...patient }
  const patients = getAllPatients();
  const idx      = patients.findIndex(p => p.id === id);
  const record   = {
    id:             idx !== -1 ? id : 'pat_' + Date.now(),
    name, age, contact, medicalHistory: medHist,
    treatmentLog:   idx !== -1 ? (patients[idx].treatmentLog||[]) : [],
    updatedAt:      new Date().toISOString()
  };
  if (idx !== -1) {
    patients[idx] = record;
  } else {
    record.createdAt = new Date().toISOString();
    patients.push(record);
  }
  _savePatients(patients);

  closeModal('patientModal');
  loadPatients();
  showToast('Patient record saved.', 'success');
}
