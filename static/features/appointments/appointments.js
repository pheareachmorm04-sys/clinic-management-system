// ============================================================================
// APPOINTMENTS WORKFLOW
// Receptionist: 1. Register (existing or new patient) -> Point to Doctor Checkup
// Doctor:       2. Meet Doctor -> 3. Consultant -> 4. Test -> 5. Give Medicine -> 6. Finish
// ============================================================================
const APPT_STAGES = [
  "Register",
  "Meet Doctor",
  "Consultant",
  "Test",
  "Waiting Result",
  "Discuss Result",
  "Give Medicine",
  "Finish",
];

const QUICK_BLOOD_TESTS = [
  "CBC", "Glucose", "HbA1c", "Lipid Panel", "Liver (AST/ALT)",
  "Kidney (Creatinine/Urea)", "Uric Acid", "CRP", "ESR", "TSH", "Electrolytes", "Urinalysis",
];

const QUICK_IMAGING_TESTS = [
  "X-Ray", "Ultrasound", "CT Scan", "MRI", "ECG", "Endoscopy",
];

const QUICK_MEDICINES = [
  { name: "Paracetamol 500mg", dosage: "1 tab", frequency: "3x/day (After meal)", days: "5", qty: "15", notes: "For fever / pain" },
  { name: "Amoxicillin 500mg", dosage: "1 cap", frequency: "3x/day (After meal)", days: "7", qty: "21", notes: "Finish full course" },
  { name: "Augmentin 625mg", dosage: "1 tab", frequency: "2x/day (Morning & Evening)", days: "7", qty: "14", notes: "Take with food" },
  { name: "Omeprazole 20mg", dosage: "1 cap", frequency: "1x/day (Before breakfast)", days: "14", qty: "14", notes: "30 min before meal" },
  { name: "Metformin 500mg", dosage: "1 tab", frequency: "2x/day (Morning & Evening)", days: "30", qty: "60", notes: "With meals" },
  { name: "Amlodipine 5mg", dosage: "1 tab", frequency: "1x/day (Morning)", days: "30", qty: "30", notes: "Blood pressure" },
  { name: "Cetirizine 10mg", dosage: "1 tab", frequency: "1x/day (Before sleep)", days: "7", qty: "7", notes: "For allergy" },
  { name: "Ibuprofen 400mg", dosage: "1 tab", frequency: "3x/day (After meal)", days: "5", qty: "15", notes: "After meal" },
  { name: "Vitamin B-Complex", dosage: "1 tab", frequency: "1x/day (After breakfast)", days: "30", qty: "30", notes: "" },
  { name: "ORS Sachet", dosage: "1 sachet", frequency: "PRN (When needed)", days: "3", qty: "6", notes: "Mix in 250ml water" },
];

const MED_FREQUENCIES = [
  "1x/day (Morning)",
  "1x/day (Before breakfast)",
  "1x/day (Before sleep)",
  "2x/day (Morning & Evening)",
  "2x/day (Before meal)",
  "3x/day (After meal)",
  "4x/day (Every 6h)",
  "PRN (When needed)",
];

const MED_FREQ_KHMER = {
  "1x/day (Morning)": "ញ៉ាំ១គ្រាប់ពេលព្រឹកក្រោយបាយ",
  "1x/day (Before breakfast)": "ញ៉ាំ១គ្រាប់ពេលព្រឹកមុនបាយ",
  "1x/day (Before sleep)": "ញ៉ាំ១គ្រាប់មុនគេងយប់",
  "2x/day (Morning & Evening)": "ញ៉ាំ១គ្រាប់ពេលព្រឹក និង១គ្រាប់ល្ងាចក្រោយបាយ",
  "2x/day (Before meal)": "ញ៉ាំ១គ្រាប់ពេលព្រឹក និង១គ្រាប់ល្ងាចមុនបាយ",
  "3x/day (After meal)": "ញ៉ាំ១គ្រាប់ព្រឹក ថ្ងៃត្រង់ និង ល្ងាច",
  "4x/day (Every 6h)": "ញ៉ាំ១គ្រាប់ រៀងរាល់៦ម៉ោងម្តង",
  "PRN (When needed)": "ញ៉ាំ១គ្រាប់ពេលឈឺ ឬក្តៅខ្លួន",
};

const KHMER_MED_NOTE_SUGGESTIONS = Array.from(new Set(Object.values(MED_FREQ_KHMER)));

function renderVitalsFieldsHtml(existing) {
  return `
    <div class="vitals-grid">
      <div class="form-group">
        <label>Blood Pressure <span class="vital-unit">(mmHg)</span></label>
        <input name="bp" class="fluent-input" value="${esc(existing?.bp || "")}" placeholder="120/80" />
      </div>
      <div class="form-group">
        <label>Heart Rate <span class="vital-unit">(bpm)</span></label>
        <input name="heart_rate" type="number" step="1" class="fluent-input" value="${esc(existing?.heart_rate ?? "")}" placeholder="78" />
      </div>
      <div class="form-group">
        <label>Weight <span class="vital-unit">(kg)</span></label>
        <input name="weight_kg" type="number" step="0.1" class="fluent-input" value="${esc(existing?.weight_kg ?? "")}" placeholder="68" />
      </div>
      <div class="form-group">
        <label>Oxygen Saturation <span class="vital-unit">(SpO2 %)</span></label>
        <input name="sao2" type="number" step="0.1" class="fluent-input" value="${esc(existing?.sao2 ?? "")}" placeholder="98" />
      </div>
      <div class="form-group">
        <label>Temperature <span class="vital-unit">(&deg;C)</span></label>
        <input name="temperature_c" type="number" step="0.1" class="fluent-input" value="${esc(existing?.temperature_c ?? "")}" placeholder="36.8" />
      </div>
      <div class="form-group">
        <label>Blood Glucose <span class="vital-unit">(mg/dL)</span></label>
        <input name="blood_glucose" type="number" step="0.1" class="fluent-input" value="${esc(existing?.blood_glucose ?? "")}" placeholder="95" />
      </div>
    </div>
  `;
}

function parseInitialTestOrders(existing) {
  if (Array.isArray(existing?.test_orders) && existing.test_orders.length) {
    return existing.test_orders.map((o) => ({
      name: o.name || "",
      type: o.type || "Blood Test",
      status: o.status === "Done" ? "Done" : "Pending",
      notes: o.notes || "",
    }));
  }
  const raw = (existing?.ordered_tests || "").trim();
  if (!raw) return [];
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((name) => ({
      name,
      type: QUICK_IMAGING_TESTS.some((im) => name.toLowerCase().includes(im.toLowerCase())) ? "Imaging / Scan" : "Blood Test",
      status: "Pending",
      notes: "",
    }));
}

function getActiveWorkflowStages() {
  if (Array.isArray(state.apptWorkflow) && state.apptWorkflow.length) {
    return state.apptWorkflow;
  }
  return APPT_STAGES.map((name, idx) => ({
    stage_key: name.toLowerCase().replace(/\s+/g, "_"),
    stage_name: name,
    sort_order: idx,
    function_key:
      name === "Register" ? "register"
      : name === "Consultant" ? "order_test"
      : name === "Test" ? "lab_testing"
      : name === "Give Medicine" ? "give_medicine"
      : name === "Finish" ? "finish"
      : "doctor_checkup",
    badge_tone: name === "Finish" ? "Normal" : name === "Test" ? "Low" : "info",
    allowed_roles: [],
    allowed_users: [],
    is_active: true,
  }));
}

function canCurrentUserActOnStage(stageCfg) {
  if (!stageCfg) return true;
  if (state.role === "Admin") return true;
  const roles = stageCfg.allowed_roles || [];
  const users = stageCfg.allowed_users || [];
  if (!roles.length && !users.length) return true;
  return roles.includes(state.role) || users.includes(state.activeUsername);
}

function openAppointmentStageFunction(appt, functionKey) {
  if (functionKey === "register") return openRegisterAppointmentDrawer(appt);
  if (functionKey === "order_test") return openDoctorTestOrderDrawer(appt);
  if (functionKey === "lab_testing" || functionKey === "waiting_result") return openAppointmentTestingDrawer(appt);
  if (functionKey === "discuss_result") return openDiscussResultDrawer(appt);
  if (functionKey === "give_medicine") return openGiveMedicineDrawer(appt);
  return openDoctorCheckupDrawer(appt);
}

async function renderAppointmentsPage() {
  const [allAppts, wfData] = await Promise.all([
    api("/api/appointments"),
    api("/api/workflow/appointments").catch(() => null),
  ]);
  if (wfData && Array.isArray(wfData.stages)) {
    state.apptWorkflow = wfData.stages.filter((s) => s.is_active);
  }
  const activeWf = getActiveWorkflowStages();
  const stageNames = activeWf.map((s) => s.stage_name);

  const root = document.getElementById("screenRoot");
  const activeStage = state.apptStageFilter || "";
  const currentQ = state.tableSearch.appointments || "";

  const counts = {};
  stageNames.forEach((s) => { counts[s] = 0; });
  allAppts.forEach((a) => {
    if (counts[a.stage] !== undefined) counts[a.stage] += 1;
  });

  const filtered = activeStage ? allAppts.filter((a) => a.stage === activeStage) : allAppts;

  root.innerHTML = `
    <div class="stage-pipeline-bar">
      <button type="button" class="stage-pill ${activeStage === "" ? "active" : ""}" onclick="filterApptStage('')">
        All <span class="stage-pill-count">${allAppts.length}</span>
      </button>
      ${stageNames.map(
        (s, idx) => `
        <span class="stage-arrow" aria-hidden="true">&rarr;</span>
        <button type="button" class="stage-pill ${activeStage === s ? "active" : ""}" onclick="filterApptStage('${esc(s)}')">
          <span>${idx + 1}. ${esc(s)}</span>
          <span class="stage-pill-count">${counts[s]}</span>
        </button>`
      ).join("")}
    </div>

    <div class="card">
      <div class="toolbar">
        <div class="search-bar">
          <input id="apptSearchInput" class="fluent-input" type="search"
                 placeholder="Quick search appointments across all visible columns..." value="${esc(currentQ)}" />
        </div>
        ${state.caps.canWriteAppointments ? `<button class="btn btn-primary btn-sm" onclick="openRegisterAppointmentDrawer(null)">+ Register Appointment</button>` : ""}
      </div>
      ${DataTable.render("appointments", filtered)}
    </div>
  `;

  document.getElementById("apptSearchInput").addEventListener("input", (e) => {
    filterTableByVisibleColumns("appointments", e.target.value);
  });
  applyAllTableColumnPrefs();
}

function filterApptStage(stage) {
  state.apptStageFilter = stage;
  renderAppointmentsPage();
}

async function advanceAppointmentStage(apptId, nextStage) {
  try {
    await api(`/api/appointments/${encodeURIComponent(apptId)}`, {
      method: "PUT",
      body: JSON.stringify({ stage: nextStage }),
    });
    notify(`Appointment ${apptId} moved to '${nextStage}'.`);
    await renderAppointmentsPage();
  } catch (err) {
    notify(err.message, "error");
  }
}

async function deleteAppointment(apptId) {
  if (!confirm(`Delete appointment ${apptId}?`)) return;
  try {
    await api(`/api/appointments/${encodeURIComponent(apptId)}`, { method: "DELETE" });
    notify("Appointment deleted.");
    await renderAppointmentsPage();
  } catch (err) {
    notify(err.message, "error");
  }
}

function renderDoctorComboHtml({ id = "", value = "", options = [], style = "", required = false, placeholder = "Type or select doctor..." } = {}) {
  const cleanOpts = [...new Set((options || []).map((x) => String(x || "").trim()).filter(Boolean))];
  if (value && !cleanOpts.some((x) => x.toLowerCase() === String(value).trim().toLowerCase())) {
    cleanOpts.unshift(String(value).trim());
  }
  return `
    <div class="doc-combo" ${style ? `style="${style}"` : ""} data-doc-options="${esc(JSON.stringify(cleanOpts))}">
      <input type="text" name="doctor_name" ${id ? `id="${esc(id)}"` : ""} class="fluent-input doc-combo-input"
             value="${esc(value || "")}" placeholder="${esc(placeholder)}" autocomplete="off" ${required ? "required" : ""} />
      <button type="button" class="doc-combo-btn" title="Select saved doctor" tabindex="-1">&#9662;</button>
      <div class="doc-combo-menu hidden"></div>
    </div>
  `;
}

function bindDoctorComboboxes(root = document) {
  root.querySelectorAll(".doc-combo").forEach((wrap) => {
    if (wrap.dataset.bound === "1") return;
    wrap.dataset.bound = "1";
    const inp = wrap.querySelector(".doc-combo-input");
    const btn = wrap.querySelector(".doc-combo-btn");
    const menu = wrap.querySelector(".doc-combo-menu");
    let options = [];
    try {
      options = JSON.parse(wrap.dataset.docOptions || "[]");
    } catch (_) {
      options = [];
    }

    const renderMenu = (filterText = "") => {
      const q = String(filterText || "").trim().toLowerCase();
      const cur = (inp.value || "").trim().toLowerCase();
      const list = q ? options.filter((name) => name.toLowerCase().includes(q)) : options;
      if (!list.length) {
        menu.innerHTML = q
          ? `<div class="doc-combo-empty">Using custom: &ldquo;${esc(inp.value.trim())}&rdquo; (auto-saved on Save)</div>`
          : `<div class="doc-combo-empty">Type a doctor name to add</div>`;
        return;
      }
      menu.innerHTML = list
        .map(
          (name) => `<button type="button" class="doc-combo-opt ${name.toLowerCase() === cur ? "is-selected" : ""}" data-doc-val="${esc(name)}">
            <span>${esc(name)}</span>
            ${name.toLowerCase() === cur ? `<span>&#10003;</span>` : ""}
          </button>`
        )
        .join("");
      menu.querySelectorAll(".doc-combo-opt").forEach((optBtn) => {
        optBtn.addEventListener("mousedown", (e) => {
          e.preventDefault();
          inp.value = optBtn.dataset.docVal || "";
          menu.classList.add("hidden");
          inp.dispatchEvent(new Event("change", { bubbles: true }));
        });
      });
    };

    const closeMenu = () => menu.classList.add("hidden");

    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const willOpen = menu.classList.contains("hidden");
      document.querySelectorAll(".doc-combo-menu").forEach((m) => m.classList.add("hidden"));
      if (willOpen) {
        renderMenu("");
        menu.classList.remove("hidden");
        inp.focus();
      }
    });

    inp.addEventListener("input", () => {
      if (!menu.classList.contains("hidden")) {
        renderMenu(inp.value);
      }
    });

    inp.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown" && menu.classList.contains("hidden")) {
        renderMenu("");
        menu.classList.remove("hidden");
      } else if (e.key === "Escape") {
        closeMenu();
      }
    });

    inp.addEventListener("blur", () => {
      setTimeout(closeMenu, 140);
    });
  });
}

// ============================================================================
// 1. RECEPTIONIST DRAWER: Register Patient (Existing or New) & Point to Doctor
// ============================================================================
async function openRegisterAppointmentDrawer(existing, preselectedPatientId = "") {
  const [patients, doctors] = await Promise.all([
    api("/api/patients"),
    api("/api/doctors").catch(() => []),
  ]);
  const isEdit = Boolean(existing && existing.appointment_id);
  const selectedPid = existing?.patient_id || preselectedPatientId || (patients[0]?.patient_id || "");
  const defaultDoc = existing?.doctor_name || (doctors[0]?.full_name || "");

  const doctorOptions = doctors.map((d) => d.full_name).filter(Boolean);
  if (defaultDoc && !doctorOptions.includes(defaultDoc)) {
    doctorOptions.unshift(defaultDoc);
  }

  openDrawer(
    isEdit ? `Edit Registration: ${existing.appointment_id}` : "Register Patient & Point to Doctor",
    `
      <form id="receptionistApptForm" class="drawer-form">
        <div class="appt-section">
          <div class="appt-section-title" style="display:flex; justify-content:space-between; align-items:center; gap:8px">
            <span>1. Patient Registration</span>
            ${
              !isEdit
                ? `<div class="seg-toggle" id="patientModeToggle">
                     <button type="button" class="seg-btn active" data-mode="existing">Existing Patient</button>
                     <button type="button" class="seg-btn" data-mode="new">+ New Patient</button>
                   </div>`
                : ""
            }
          </div>

          <div id="existingPatientBlock">
            <div class="form-group">
              <label>Select Patient <span class="req">*</span></label>
              <select name="patient_id" id="regPatientSelect" class="fluent-select" ${isEdit ? "disabled" : ""}>
                ${patients.map((p) => `<option value="${esc(p.patient_id)}" ${p.patient_id === selectedPid ? "selected" : ""}>${esc(p.full_name)} (${esc(p.patient_id)})${p.phone ? ` · ${esc(p.phone)}` : ""}</option>`).join("")}
              </select>
              ${isEdit ? `<input type="hidden" name="patient_id" value="${esc(selectedPid)}" />` : ""}
            </div>
          </div>

          ${
            !isEdit
              ? `<div id="newPatientBlock" class="hidden">
                   <div class="form-grid">
                     <div class="form-group">
                       <label>PatientID <span class="muted">(Auto)</span></label>
                       <input class="fluent-input" readonly value="" placeholder="Auto-generated (PT-xxxx)" />
                     </div>
                     <div class="form-group">
                       <label>Full Name <span class="req">*</span></label>
                       <input name="np_full_name" id="npFullName" class="fluent-input" placeholder="Full patient name" />
                     </div>
                     <div class="form-group">
                       <label>Gender <span class="req">*</span></label>
                       <select name="np_gender" class="fluent-select">
                         <option value="Male">Male</option>
                         <option value="Female">Female</option>
                         <option value="Other">Other</option>
                       </select>
                     </div>
                     <div class="form-group">
                       <label>Patient Type</label>
                       <select name="np_patient_type" class="fluent-select">
                         <option value="Home" selected>Home</option>
                         <option value="Work">Work</option>
                       </select>
                     </div>
                     <div class="form-group">
                       <label>Date of Birth (DOB)</label>
                       <input name="np_dob" type="date" class="fluent-input" />
                     </div>
                     <div class="form-group">
                       <label>Phone</label>
                       <input name="np_phone" class="fluent-input" placeholder="+855 ..." />
                     </div>
                     <div class="form-group">
                       <label>Blood Group</label>
                       <select name="np_blood_group" class="fluent-select">
                         <option value="">-- Select --</option>
                         <option>O+</option><option>O-</option><option>A+</option><option>A-</option>
                         <option>B+</option><option>B-</option><option>AB+</option><option>AB-</option>
                       </select>
                     </div>
                     <div class="form-group">
                       <label>Height (cm)</label>
                       <input name="np_height_cm" type="number" step="0.1" class="fluent-input" placeholder="e.g. 168" />
                     </div>
                     <div class="form-group">
                       <label>Weight (kg)</label>
                       <input name="np_weight_kg" type="number" step="0.1" class="fluent-input" placeholder="e.g. 62" />
                     </div>
                   </div>
                   <div class="form-group" style="margin-top:8px">
                     <label>Chronic Condition</label>
                     <input name="np_chronic_condition" list="npChronicConditionSuggestions" class="fluent-input"
                            placeholder="e.g. Type 2 Diabetes, Hypertension (leave blank if none)" />
                     ${chronicDatalistHtml("npChronicConditionSuggestions")}
                   </div>
                   <div class="form-group" style="margin-top:8px">
                     <label>Address</label>
                     <textarea name="np_address" rows="2" class="fluent-textarea" placeholder="Patient address"></textarea>
                   </div>
                   <div class="form-group" style="margin-top:8px">
                     <label>Medical History (ATCD)</label>
                     <textarea name="np_medical_history" rows="2" class="fluent-textarea" placeholder="Allergies, chronic conditions, past surgeries..."></textarea>
                   </div>
                 </div>`
              : ""
          }
        </div>

        <div class="appt-section">
          <div class="appt-section-title">2. Point to Doctor Checkup</div>
          <div class="form-group">
            <label>Assign Doctor <span class="req">*</span></label>
            ${renderDoctorComboHtml({ id: "regDoctorInput", value: defaultDoc, options: doctorOptions, required: true })}
          </div>
          <div class="form-grid" style="margin-top:8px">
            <div class="form-group">
              <label>Appointment Date <span class="req">*</span></label>
              <input name="appointment_date" type="date" class="fluent-input" required
                     value="${esc(existing?.appointment_date || new Date().toISOString().slice(0, 10))}" />
            </div>
            <div class="form-group">
              <label>Time</label>
              <input name="appointment_time" type="time" class="fluent-input"
                     value="${esc(existing?.appointment_time || new Date().toTimeString().slice(0, 5))}" />
            </div>
          </div>
          <div class="form-group" style="margin-top:8px">
            <label>Chief Complaint / Reason for Visit</label>
            <input name="chief_complaint" class="fluent-input" value="${esc(existing?.chief_complaint || "")}" placeholder="e.g. Fever, cough, routine checkup..." />
          </div>
          <div class="doc-order-label" style="margin-top:12px">Initial Vitals (Optional)</div>
          ${renderVitalsFieldsHtml(existing)}
        </div>

        <div class="drawer-footer" style="justify-content:space-between">
          <button type="button" class="btn btn-subtle" onclick="closeDrawer()">Cancel</button>
          <div style="display:flex; gap:8px">
            <button type="submit" id="btnSaveRegister" class="btn ${isEdit ? "btn-outline" : "btn-primary hidden"}">${isEdit ? "Save Changes" : "Save Register &amp; Point to Doctor &rarr;"}</button>
            <button type="button" id="btnPointToDoctor" class="btn btn-primary">Point to Doctor &rarr;</button>
          </div>
        </div>
      </form>
    `
  );
  bindDoctorComboboxes();
  let patientMode = "existing";
  const toggleWrap = document.getElementById("patientModeToggle");
  const drawerPanel = document.querySelector(".drawer-panel");
  const syncModeButtons = () => {
    if (isEdit) return;
    const saveRegBtn = document.getElementById("btnSaveRegister");
    const pointDocBtn = document.getElementById("btnPointToDoctor");
    if (saveRegBtn) saveRegBtn.classList.toggle("hidden", patientMode !== "new");
    if (pointDocBtn) pointDocBtn.classList.toggle("hidden", patientMode === "new");
  };
  syncModeButtons();
  if (toggleWrap) {
    toggleWrap.querySelectorAll(".seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        patientMode = btn.dataset.mode;
        toggleWrap.querySelectorAll(".seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
        document.getElementById("existingPatientBlock").classList.toggle("hidden", patientMode === "new");
        document.getElementById("newPatientBlock").classList.toggle("hidden", patientMode !== "new");
        if (drawerPanel) drawerPanel.classList.toggle("drawer-wide", patientMode === "new");
        syncModeButtons();
      });
    });
  }

  const submitRegistration = async (sendToDoctor = false) => {
    const form = document.getElementById("receptionistApptForm");
    const fd = new FormData(form);
    const doctorName = (fd.get("doctor_name") || "").trim();
    if (!doctorName) {
      notify("Please select or enter a Doctor to point the patient to.", "error");
      return;
    }

    const payload = {
      doctor_name: doctorName,
      appointment_date: fd.get("appointment_date"),
      appointment_time: fd.get("appointment_time"),
      chief_complaint: fd.get("chief_complaint"),
      bp: (fd.get("bp") || "").trim(),
      heart_rate: fd.get("heart_rate") ? Number(fd.get("heart_rate")) : null,
      weight_kg: fd.get("weight_kg") ? Number(fd.get("weight_kg")) : null,
      sao2: fd.get("sao2") ? Number(fd.get("sao2")) : null,
      temperature_c: fd.get("temperature_c") ? Number(fd.get("temperature_c")) : null,
      blood_glucose: fd.get("blood_glucose") ? Number(fd.get("blood_glucose")) : null,
      stage: sendToDoctor ? "Meet Doctor" : (existing?.stage || "Register"),
    };

    if (!isEdit && patientMode === "new") {
      const fullName = (fd.get("np_full_name") || "").trim();
      if (!fullName) {
        notify("Please enter the new patient's Full Name.", "error");
        return;
      }
      payload.new_patient = {
        full_name: fullName,
        gender: fd.get("np_gender") || "Other",
        patient_type: fd.get("np_patient_type") || "Home",
        dob: fd.get("np_dob") || "",
        phone: fd.get("np_phone") || "",
        blood_group: fd.get("np_blood_group") || "",
        height_cm: fd.get("np_height_cm") ? Number(fd.get("np_height_cm")) : null,
        weight_kg: fd.get("np_weight_kg") ? Number(fd.get("np_weight_kg")) : null,
        temperature_c: fd.get("np_temperature_c") ? Number(fd.get("np_temperature_c")) : null,
        chronic_condition: (fd.get("np_chronic_condition") || "").trim(),
        address: fd.get("np_address") || "",
        medical_history: fd.get("np_medical_history") || "",
      };
    } else {
      payload.patient_id = fd.get("patient_id") || selectedPid;
    }

    try {
      if (isEdit) {
        await api(`/api/appointments/${encodeURIComponent(existing.appointment_id)}`, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
        notify(
          sendToDoctor
            ? `Sent to ${doctorName} for checkup (Meet Doctor).`
            : `Appointment ${existing.appointment_id} updated.`
        );
      } else {
        const created = await api("/api/appointments", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        notify(
          sendToDoctor
            ? `Registered ${created.patient_name || created.patient_id} & pointed to ${doctorName} for checkup.`
            : `Registered ${created.patient_name || created.patient_id} (${created.appointment_id}).`
        );
      }
      closeDrawer();
      if (state.screen === "appointments") {
        await renderAppointmentsPage();
      } else if (state.screen === "dashboard") {
        await renderDashboard();
      } else {
        navigate("appointments");
      }
    } catch (err) {
      notify(err.message, "error");
    }
  };

  document.getElementById("receptionistApptForm").addEventListener("submit", (e) => {
    e.preventDefault();
    submitRegistration(!isEdit && patientMode === "new");
  });
  document.getElementById("btnPointToDoctor").addEventListener("click", () => submitRegistration(true));
}

// ============================================================================
// HELPER: LIVE LAB & SCAN RESULTS SUMMARY FOR AN APPOINTMENT
// ============================================================================
function renderApptLabSummaryHtml(detail, apptDate, apptId = "") {
  const allResults = detail?.testResults || [];
  const allReports = detail?.medicalReports || [];
  // Only show blood tests & scans that were added/uploaded for THIS appointment
  const results = apptId ? allResults.filter((r) => r.appointment_id === apptId) : [];
  const reports = apptId ? allReports.filter((r) => r.appointment_id === apptId) : [];

  if (!results.length && !reports.length) {
    return `
      <div class="appt-lab-box">
        <div class="muted" style="font-size:12px; padding:4px 0">
          No lab results or scans uploaded for this appointment yet.
          ${allResults.length || allReports.length ? `<span>(Patient has ${allResults.length} previous lab result(s) in Patient Detail.)</span>` : ""}
        </div>
      </div>
    `;
  }

  const resultsHtml = results.length
    ? `
      <div class="appt-lab-subhead">Blood / Lab Results — This Appointment (${results.length})</div>
      <div class="mini-table-scroll">
      <table class="appt-mini-table">
        <thead>
          <tr><th>Test Name</th><th>Value</th><th>Range</th><th>Date</th><th>Status</th></tr>
        </thead>
        <tbody>
          ${results
            .map((r) => {
              const val = r.result_value !== null && r.result_value !== undefined
                ? `${r.result_value} ${esc(r.unit || "")}`
                : esc(r.qualitative_value || "—");
              const rng = r.normal_min !== null && r.normal_max !== null ? `${r.normal_min} – ${r.normal_max}` : "—";
              return `<tr class="appt-today-row">
                <td><strong>${esc(r.test_name)}</strong></td>
                <td>${val}</td>
                <td class="muted">${rng}</td>
                <td class="muted">${esc(r.test_date || "")}</td>
                <td>${renderStatusBadge(r.status)}</td>
              </tr>`;
            })
            .join("")}
        </tbody>
      </table>
      </div>
    `
    : "";

  const scansHtml = reports.length
    ? `
      <div class="appt-lab-subhead" style="margin-top:${results.length ? "10px" : "0"}">Scans &amp; Imaging Reports — This Appointment (${reports.length})</div>
      ${reports
        .map(
          (rp) => `
          <div class="appt-scan-row">
            <div>
              <span class="badge badge-info">${esc(rp.report_type || "Report")}</span>
              <strong>${esc(rp.file_name || rp.report_id)}</strong>
              <span class="muted">· ${esc(rp.upload_date || "")}${rp.notes ? ` · ${esc(rp.notes)}` : ""}</span>
            </div>
            ${rp.file_name ? `<button type="button" class="btn btn-subtle btn-sm" onclick="previewAttachment('${esc(rp.report_id)}','${esc(rp.file_name)}','${esc(rp.mime_type || "")}')">View</button>` : ""}
          </div>`
        )
        .join("")}
    `
    : "";

  return `
    <div class="appt-lab-box">
      ${resultsHtml}
      ${scansHtml}
    </div>
  `;
}

function resumeAppointmentDrawerIfPending() {
  if (state.returnToApptTesting) {
    const appt = state.returnToApptTesting;
    state.returnToApptTesting = null;
    openAppointmentTestingDrawer(appt);
    return true;
  }
  if (state.returnToApptCheckup) {
    const appt = state.returnToApptCheckup;
    state.returnToApptCheckup = null;
    openDoctorCheckupDrawer(appt);
    return true;
  }
  return false;
}

// ============================================================================
// 2A. DOCTOR TEST ORDER FORM (Check & Send Patient Tests to Lab)
// ============================================================================
// ============================================================================
// SHARED BRANDED PRINT TEMPLATE (LOGO, NO about:blank, DATE FOOTER, NAME UNDER ID)
// ============================================================================
function _resolveBrandingUrl(url) {
  let src = String(url || "").trim();
  if (src && !/^https?:\/\//i.test(src) && !src.startsWith("data:")) {
    src = `${window.location.origin}${src.startsWith("/") ? "" : "/"}${src}`;
  }
  return src;
}

function _getReportHeaderLogoInfo(reportType) {
  const b = state.branding || {};
  const specificUrl = b.report_logo_urls && b.report_logo_urls[reportType] ? _resolveBrandingUrl(b.report_logo_urls[reportType]) : "";
  if (specificUrl) {
    return { headerLogoUrl: specificUrl, useHeaderLogo: true };
  }
  const defaultUrl = _resolveBrandingUrl(b.print_header_logo_url || "");
  if (!defaultUrl) return { headerLogoUrl: "", useHeaderLogo: false };
  const raw = b.print_header_logo_reports;
  if (raw === undefined || raw === null) return { headerLogoUrl: defaultUrl, useHeaderLogo: true };
  const list = String(raw)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return { headerLogoUrl: defaultUrl, useHeaderLogo: list.includes(reportType) };
}

function _buildPrintActionBarHtml({ brandColor = "#0078D4", shareText = "", printLabel = "Print", mode = "report", headerLogoUrl = "", useHeaderLogo = false } = {}) {
  const safeText = JSON.stringify(String(shareText || "")).replace(/<\//g, "<\\/");
  const safeMode = JSON.stringify(String(mode || "report")).replace(/<\//g, "<\\/");
  const safeHeaderLogoUrl = JSON.stringify(String(headerLogoUrl || "")).replace(/<\//g, "<\\/");
  const safeAppOrigin = JSON.stringify(
    window.location && window.location.origin && /^https?:\/\//i.test(window.location.origin)
      ? window.location.origin
      : "https://t.me"
  );
  const initUseLogo = Boolean(headerLogoUrl && useHeaderLogo);
  return {
    css: `
      .no-print-bar {
        max-width: 210mm; margin: 0 auto 12px; padding: 8px 10px 0;
        display: flex; justify-content: flex-end; align-items: center; gap: 6px; flex-wrap: wrap;
        font-family: "Segoe UI", sans-serif; position: relative;
      }
      .no-print-bar button, .no-print-bar a.share-opt {
        padding: 4px 10px; border-radius: 5px; font-size: 12px; font-weight: 600;
        cursor: pointer; border: 1px solid #C8C6C4; background: #FFFFFF; color: #201F1E;
        text-decoration: none; display: inline-flex; align-items: center; gap: 6px;
      }
      .no-print-bar button:hover, .no-print-bar a.share-opt:hover { background: #F3F2F1; }
      .no-print-bar button.primary {
        background: ${brandColor}; border-color: ${brandColor}; color: #FFFFFF;
      }
      .no-print-bar button.primary:hover { opacity: 0.92; background: ${brandColor}; }
      .hdr-logo-toggle {
        display: inline-flex; align-items: center; gap: 5px;
        padding: 4px 9px; border-radius: 5px; border: 1px solid #C8C6C4;
        background: #FFFFFF; font-size: 12px; font-weight: 600; color: #201F1E; cursor: pointer;
      }
      .hdr-logo-toggle input { margin: 0; cursor: pointer; }
      .share-wrap { position: relative; display: inline-flex; }
      .share-menu {
        position: absolute; top: calc(100% + 5px); right: 0; min-width: 155px;
        background: #FFFFFF; border: 1px solid #D1D5DB; border-radius: 7px;
        box-shadow: 0 8px 20px rgba(0,0,0,0.13); padding: 4px;
        display: none; flex-direction: column; gap: 2px; z-index: 99;
      }
      .share-menu.open { display: flex; }
      .share-menu button, .share-menu a.share-opt {
        width: 100%; justify-content: flex-start; border: none; border-radius: 5px;
        padding: 6px 10px; font-size: 12px; font-weight: 500;
      }
      .share-status {
        font-size: 11.5px; color: #059669; font-weight: 600; margin-right: 4px;
      }
      .print-banner-wrap {
        width: 100%; padding: 0; margin: 0 0 8px;
        border-bottom: none;
      }
      .print-banner-img {
        width: 100%; height: auto; max-width: 100%;
        display: block; margin: 0;
      }
      @media print { .no-print-bar { display: none !important; } }
    `,
    html: `
      <div class="no-print-bar">
        <span id="printShareStatus" class="share-status"></span>
        ${
          headerLogoUrl
            ? `<label class="hdr-logo-toggle" title="Show or hide Branding Header Logo on this report">
                 <input type="checkbox" id="cbToggleHeaderLogo" ${initUseLogo ? "checked" : ""} />
                 <span>Header Logo</span>
               </label>`
            : ""
        }
        <div class="share-wrap">
          <button type="button" id="btnToggleShareMenu">&#128279; Share &#9662;</button>
          <div id="printShareMenu" class="share-menu">
            <button type="button" id="btnShareTelegram">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="#229ED9" aria-hidden="true"><path d="M12 0C5.373 0 0 5.373 0 12s5.373 12 12 12 12-5.373 12-12S18.627 0 12 0zm5.894 8.221-1.97 9.28c-.145.658-.537.818-1.084.508l-3-2.21-1.446 1.394c-.16.16-.295.295-.605.295l.213-3.053 5.56-5.023c.242-.213-.054-.334-.373-.121l-6.869 4.326-2.96-.924c-.64-.203-.658-.64.135-.954l11.566-4.458c.538-.196 1.006.128.833.94z"/></svg>
              <span>Telegram</span>
            </button>
            <button type="button" id="btnShareMessenger">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="#0084FF" aria-hidden="true"><path d="M12 0C5.373 0 0 4.974 0 11.111c0 3.498 1.744 6.614 4.469 8.654V24l4.088-2.242c1.092.3 2.246.464 3.443.464 6.627 0 12-4.974 12-11.111C24 4.974 18.627 0 12 0zm1.191 14.963-3.055-3.26-5.963 3.26L10.732 8l3.131 3.259L19.752 8l-6.561 6.963z"/></svg>
              <span>Messenger</span>
            </button>
          </div>
        </div>
        <button type="button" class="primary" onclick="window.print()">&#128424; ${esc(printLabel)}</button>
        <button type="button" onclick="window.close()">Close</button>
      </div>
    `,
    script: `
      <script>
      (function () {
        var PRINT_MODE = ${safeMode};
        var HEADER_LOGO_URL = ${safeHeaderLogoUrl};
        var APP_ORIGIN = ${safeAppOrigin};
        var shareText = ${safeText};
        var toggleBtn = document.getElementById("btnToggleShareMenu");
        var menu = document.getElementById("printShareMenu");
        var tgBtn = document.getElementById("btnShareTelegram");
        var msgBtn = document.getElementById("btnShareMessenger");
        var statusEl = document.getElementById("printShareStatus");
        var hdrCb = document.getElementById("cbToggleHeaderLogo");
        var bannerHost = document.getElementById("printCustomBannerHost");
        var defaultHeader = document.getElementById("printDefaultHeader");
        var defaultHeaderLeft = document.getElementById("printDefaultHeaderLeft");
        var logoSlot = document.getElementById("printLogoSlot");
        var defaultLogoHtml = logoSlot ? logoSlot.innerHTML : "";
        var defaultLogoClass = logoSlot ? logoSlot.className : "";
        var defaultLogoBg = logoSlot ? logoSlot.style.background : "";
        var statusTimer = null;

        function applyHeaderLogoVisibility(show) {
          if (bannerHost) bannerHost.innerHTML = "";
          if (defaultHeader) defaultHeader.style.display = "";
          if (defaultHeaderLeft) defaultHeaderLeft.style.display = "";
          if (logoSlot) {
            logoSlot.className = defaultLogoClass;
            logoSlot.style.background = defaultLogoBg;
            logoSlot.innerHTML = defaultLogoHtml;
          }
          if (!show || !HEADER_LOGO_URL) return;

          var probe = new Image();
          probe.onload = function () {
            var w = probe.naturalWidth || 0;
            var h = probe.naturalHeight || 0;
            if (w && h && (w / h) >= 2.2 && bannerHost) {
              bannerHost.innerHTML = '<div class="print-banner-wrap"><img src="' + HEADER_LOGO_URL + '" alt="Header Logo" class="print-banner-img" /></div>';
              if ((PRINT_MODE === "ordonnance" || PRINT_MODE === "prescription_demandee" || PRINT_MODE === "permission_letter") && defaultHeader) defaultHeader.style.display = "none";
              else if (defaultHeaderLeft) defaultHeaderLeft.style.display = "none";
            } else if (logoSlot) {
              logoSlot.classList.remove("hdr-logo-fallback");
              logoSlot.style.background = "transparent";
              var imgCls = (PRINT_MODE === "ordonnance" || PRINT_MODE === "prescription_demandee" || PRINT_MODE === "permission_letter") ? "ord-logo-img" : "hdr-logo-img";
              logoSlot.innerHTML = '<img src="' + HEADER_LOGO_URL + '" alt="Logo" class="' + imgCls + '" />';
            }
          };
          probe.src = HEADER_LOGO_URL;
        }

        if (hdrCb) {
          applyHeaderLogoVisibility(hdrCb.checked);
          hdrCb.addEventListener("change", function () {
            applyHeaderLogoVisibility(hdrCb.checked);
          });
        }

        function showStatus(msg, linkUrl, linkLabel) {
          if (!statusEl) return;
          statusEl.textContent = msg;
          if (linkUrl && linkLabel) {
            var a = document.createElement("a");
            a.href = linkUrl;
            a.target = "_blank";
            a.rel = "noopener";
            a.textContent = linkLabel;
            a.style.marginLeft = "6px";
            a.style.color = "#0078D4";
            a.style.textDecoration = "underline";
            statusEl.appendChild(document.createTextNode(" "));
            statusEl.appendChild(a);
          }
          if (statusTimer) clearTimeout(statusTimer);
          statusTimer = setTimeout(function () { statusEl.textContent = ""; }, 6500);
        }

        function copyTextSilently(text) {
          try {
            var ta = document.createElement("textarea");
            ta.value = text;
            ta.setAttribute("readonly", "");
            ta.style.position = "fixed";
            ta.style.left = "-9999px";
            ta.style.opacity = "0";
            document.body.appendChild(ta);
            ta.select();
            ta.setSelectionRange(0, text.length);
            document.execCommand("copy");
            ta.remove();
          } catch (_) {}
          try {
            if (navigator.clipboard && navigator.clipboard.writeText) {
              navigator.clipboard.writeText(text).catch(function () {});
            }
          } catch (_) {}
        }

        function triggerLinkClick(url, newTab) {
          var a = document.createElement("a");
          a.href = url;
          if (newTab) {
            a.target = "_blank";
            a.rel = "noopener";
          }
          a.style.display = "none";
          document.body.appendChild(a);
          a.click();
          a.remove();
        }

        function trimForUri(text, maxEncodedLen) {
          var s = String(text || "");
          if (encodeURIComponent(s).length <= maxEncodedLen) return s;
          var suffix = "\\n... (full text copied)";
          var lo = 0, hi = s.length;
          while (lo < hi) {
            var mid = (lo + hi + 1) >> 1;
            if (encodeURIComponent(s.slice(0, mid) + suffix).length <= maxEncodedLen) lo = mid;
            else hi = mid - 1;
          }
          return s.slice(0, lo) + suffix;
        }

        function launchAppWithFallback(appUrl, webFallbackUrl, label, copyNote) {
          var appOpened = false;
          var onLeave = function () {
            appOpened = true;
            window.removeEventListener("blur", onLeave);
            document.removeEventListener("visibilitychange", onVis);
          };
          var onVis = function () {
            if (document.hidden) onLeave();
          };
          window.addEventListener("blur", onLeave);
          document.addEventListener("visibilitychange", onVis);

          triggerLinkClick(appUrl, false);
          showStatus(copyNote ? ("Opening " + label + " (" + copyNote + ")") : ("Opening " + label + "..."), webFallbackUrl, "Open " + label + " Web");

          setTimeout(function () {
            window.removeEventListener("blur", onLeave);
            document.removeEventListener("visibilitychange", onVis);
            if (!appOpened && document.hasFocus()) {
              var w = window.open(webFallbackUrl, "_blank", "noopener");
              if (w) {
                showStatus("Opened " + label + (copyNote ? " (" + copyNote + ")" : ""));
              }
            }
          }, 750);
        }

        if (toggleBtn && menu) {
          toggleBtn.addEventListener("click", function (e) {
            e.stopPropagation();
            menu.classList.toggle("open");
          });
          document.addEventListener("click", function () { menu.classList.remove("open"); });
          menu.addEventListener("click", function (e) { e.stopPropagation(); });
        }

        function getShareText() {
          return shareText;
        }

        if (tgBtn) {
          tgBtn.addEventListener("click", function () {
            menu.classList.remove("open");
            var txt = getShareText();
            copyTextSilently(txt);
            var safeShort = trimForUri(txt, 1400);
            var encodedText = encodeURIComponent(safeShort);
            var encodedUrl = encodeURIComponent(APP_ORIGIN);
            var nativeTg = "tg://msg_url?url=" + encodedUrl + "&text=" + encodedText;
            var webTg = "https://t.me/share/url?url=" + encodedUrl + "&text=" + encodedText;
            launchAppWithFallback(nativeTg, webTg, "Telegram", "text copied");
          });
        }

        if (msgBtn) {
          msgBtn.addEventListener("click", function () {
            menu.classList.remove("open");
            var txt = getShareText();
            copyTextSilently(txt);
            var isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || "");
            var nativeMsg = isMobile ? "fb-messenger://" : "messenger://";
            launchAppWithFallback(nativeMsg, "https://www.messenger.com/", "Messenger", "text copied — paste Ctrl+V");
          });
        }
      })();
      <\/script>
    `,
  };
}

function buildBrandedPrintHtml(appt, { badgeHtml = "", bodyHtml = "", shareTitle = "", shareText = "", reportType = "visit_report" } = {}) {
  const b = state.branding || {};
  const clinicTitle = (b.report_print_name || "").trim() || b.brand_name || document.getElementById("sidebarBrandTitle")?.textContent?.trim() || "ClinicLab";
  const clinicSub = b.brand_subtitle || document.getElementById("sidebarBrandSub")?.textContent?.trim() || "";
  const primaryColor = b.primary_color || "#0078D4";
  const logoText = b.logo_text || "+";
  const sidebarLogoSrc = _resolveBrandingUrl(b.logo_url || "");
  const { headerLogoUrl, useHeaderLogo } = _getReportHeaderLogoInfo(reportType);
  const logoHtml = sidebarLogoSrc
    ? `<div id="printLogoSlot" class="hdr-logo-slot"><img src="${esc(sidebarLogoSrc)}" alt="${esc(clinicTitle)}" class="hdr-logo-img" /></div>`
    : `<div id="printLogoSlot" class="hdr-logo-slot hdr-logo-fallback" style="background:${esc(primaryColor)}">${esc(logoText)}</div>`;

  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const printDateStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;

  const defaultShareTitle = shareTitle || `${clinicTitle} — ${appt.patient_name || appt.patient_id || ""}`;
  const defaultShareText =
    shareText ||
    [
      clinicTitle,
      `Patient: ${appt.patient_name || appt.patient_id || "—"} (${appt.patient_id || "—"})`,
      `Appointment: ${appt.appointment_id || "—"} · ${appt.appointment_date || ""}`,
      appt.doctor_name ? `Doctor: ${fmtDoctor(appt.doctor_name)}` : "",
      appt.diagnosis ? `Diagnosis: ${appt.diagnosis}` : "",
      appt.ordered_tests ? `Tests: ${appt.ordered_tests}` : "",
      appt.prescription ? `Prescription: ${appt.prescription}` : "",
    ]
      .filter(Boolean)
      .join("\n");
  const actionBar = _buildPrintActionBarHtml({
    brandColor: primaryColor,
    shareTitle: defaultShareTitle,
    shareText: defaultShareText,
    printLabel: "Print",
    mode: "report",
    headerLogoUrl,
    useHeaderLogo,
  });

  return `<!DOCTYPE html><html><head><meta charset="utf-8" /><title>${esc(clinicTitle)}</title>
    <style>
      @page { size: A4; margin: 0; }
      * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      body { font-family: "Segoe UI", Arial, sans-serif; margin: 0; color: #1F2937; background: #fff; }
      ${actionBar.css}
      .print-page { padding: 14mm 16mm 22mm; min-height: 297mm; }
      .hdr { display: flex; justify-content: space-between; align-items: center; gap: 16px; border-bottom: 2px solid ${esc(primaryColor)}; padding-bottom: 12px; margin-bottom: 16px; }
      .hdr-left { display: flex; align-items: center; gap: 12px; min-width: 0; }
      .hdr-logo-slot { width: 52px; height: 52px; border-radius: 10px; overflow: hidden; display: flex; align-items: center; justify-content: center; flex-shrink: 0; border: 1px solid #E5E7EB; background: #fff; }
      .hdr-logo-img { width: 100%; height: 100%; object-fit: contain; display: block; }
      .hdr-logo-fallback { color: #fff; font-weight: 700; font-size: 20px; border: none; }
      .hdr-brand h2 { margin: 0 0 2px; color: ${esc(primaryColor)}; font-size: 20px; line-height: 1.2; }
      .hdr-sub { font-size: 12px; color: #64748B; }
      .hdr-right { text-align: right; font-size: 12px; line-height: 1.45; flex-shrink: 0; }
      .hdr-id { font-size: 13px; font-weight: 700; color: #111827; }
      .hdr-patient { font-size: 13px; font-weight: 600; color: #1F2937; }
      .hdr-date { font-size: 11.5px; color: #64748B; }
      .badge { display: inline-block; padding: 2px 9px; border-radius: 12px; background: #EFF6FC; border: 1px solid #C7E0F4; color: ${esc(primaryColor)}; font-size: 11px; font-weight: 700; margin-bottom: 4px; }
      h3 { margin: 16px 0 6px; font-size: 13.5px; color: ${esc(primaryColor)}; text-transform: uppercase; letter-spacing: 0.02em; }
      .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 18px; padding: 10px 12px; background: #F8FAFC; border: 1px solid #DDE6EF; border-radius: 6px; font-size: 12.5px; }
      table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 12.5px; }
      th, td { border: 1px solid #D1D5DB; padding: 6px 8px; text-align: left; }
      th { background: #F3F6FA; color: #1F2937; }
      .notes-box { margin-top: 12px; padding: 8px 10px; background: #FFFBEB; border: 1px solid #FDE68A; border-radius: 5px; font-size: 12.5px; }
      .sig { margin-top: 40px; display: flex; justify-content: space-between; align-items: flex-end; font-size: 13px; }
      .print-footer { position: fixed; bottom: 8mm; left: 16mm; right: 16mm; display: flex; justify-content: space-between; align-items: center; font-size: 11px; color: #64748B; border-top: 1px solid #E5E7EB; padding-top: 6px; }
    </style></head><body>
    ${actionBar.html}
    <div class="print-page">
      <div id="printCustomBannerHost"></div>
      <div class="hdr" id="printDefaultHeader">
        <div class="hdr-left" id="printDefaultHeaderLeft">
          ${logoHtml}
          <div class="hdr-brand">
            <h2>${esc(clinicTitle)}</h2>
            ${clinicSub ? `<div class="hdr-sub">${esc(clinicSub)}</div>` : ""}
          </div>
        </div>
        <div class="hdr-right">
          ${badgeHtml}
          <div class="hdr-id">${esc(appt.appointment_id || "")}</div>
          <div class="hdr-patient">${esc(appt.patient_name || appt.patient_id || "")}</div>
          <div class="hdr-date">Date: ${esc(appt.appointment_date || "")} ${esc(appt.appointment_time || "")}</div>
        </div>
      </div>
      ${bodyHtml}
    </div>
    <div class="print-footer">
      <div>${esc(printDateStr)}</div>
      <div>${esc(clinicTitle)}</div>
    </div>
    ${actionBar.script}
  </body></html>`;
}

function printLabOrderSlip(appt, orders, diagnosis, notes) {
  const win = window.open("", "_blank", "width=760,height=640");
  if (!win) {
    notify("Popup blocked — please allow popups to print lab order.", "error");
    return;
  }
  const rows = (orders || [])
    .map(
      (o, i) => `
      <tr>
        <td style="text-align:center">${i + 1}</td>
        <td style="text-align:center; font-size:16px">${o.status === "Done" ? "&#9745;" : "&#9744;"}</td>
        <td><strong>${esc(o.name)}</strong></td>
        <td>${esc(o.type || "Blood Test")}</td>
        <td>${esc(o.notes || "—")}</td>
      </tr>`
    )
    .join("");
  const bodyHtml = `
    <div class="meta">
      <div><strong>Patient:</strong> ${esc(appt.patient_name || appt.patient_id)} (${esc(appt.patient_id)})</div>
      <div><strong>Ordering Doctor:</strong> ${esc(appt.doctor_name || "—")}</div>
      <div><strong>Phone:</strong> ${esc(appt.phone || "—")}</div>
      <div><strong>Diagnosis:</strong> ${esc(diagnosis || appt.diagnosis || "—")}</div>
    </div>
    <h3>Lab &amp; Imaging Test Request</h3>
    <table>
      <thead>
        <tr>
          <th style="width:36px; text-align:center">#</th>
          <th style="width:48px; text-align:center">Done</th>
          <th>Test / Scan Name</th>
          <th style="width:130px">Category</th>
          <th>Doctor Instructions</th>
        </tr>
      </thead>
      <tbody>${rows || `<tr><td colspan="5">No tests selected.</td></tr>`}</tbody>
    </table>
    ${notes ? `<div class="notes-box"><strong>Clinical Notes for Lab:</strong> ${esc(notes)}</div>` : ""}
    <div class="sig">
      <div>Lab Received By / Time: _______________________</div>
      <div>Doctor Signature: _______________________</div>
    </div>`;
  const shareText = [
    `Lab & Imaging Order — ${appt.patient_name || appt.patient_id || "—"} (${appt.patient_id || "—"})`,
    appt.doctor_name ? `Doctor: ${fmtDoctor(appt.doctor_name)}` : "",
    (diagnosis || appt.diagnosis) ? `Diagnosis: ${diagnosis || appt.diagnosis}` : "",
    ...(orders || []).map((o, i) => `${i + 1}. ${o.name} [${o.type || "Blood Test"}]${o.notes ? ` — ${o.notes}` : ""}`),
    notes ? `Notes: ${notes}` : "",
  ]
    .filter(Boolean)
    .join("\n");
  win.document.write(buildBrandedPrintHtml(appt, { badgeHtml: `<div class="badge">GIVE TO LAB</div>`, bodyHtml, shareText, reportType: "lab_order" }));
  win.document.close();
}

async function openSkipTestToMedicine(existing) {
  if (!existing || !existing.appointment_id) return;
  try {
    const updated = await api(`/api/appointments/${encodeURIComponent(existing.appointment_id)}`, {
      method: "PUT",
      body: JSON.stringify({ stage: "Give Medicine" }),
    });
    notify(`Skipped test → moved ${existing.patient_name || existing.patient_id} directly to Give Medicine.`);
    await renderAppointmentsPage();
    openGiveMedicineDrawer(updated);
  } catch (err) {
    notify(err.message, "error");
  }
}

async function openDoctorTestOrderDrawer(existing) {
  if (!existing || !existing.appointment_id) return;
  const [catalog, doctors] = await Promise.all([
    state.catalog?.length ? Promise.resolve(state.catalog) : api("/api/catalog").catch(() => []),
    api("/api/doctors").catch(() => []),
  ]);
  const doctorOptions = doctors.map((d) => d.full_name).filter(Boolean);
  if (existing.doctor_name && !doctorOptions.includes(existing.doctor_name)) {
    doctorOptions.unshift(existing.doctor_name);
  }
  let testOrders = parseInitialTestOrders(existing);

  const drawerPanel = document.querySelector(".drawer-panel");
  if (drawerPanel) drawerPanel.classList.add("drawer-wide");

  const hasOrder = (name) => testOrders.some((o) => o.name.toLowerCase() === name.toLowerCase());

  const renderFormBody = () => `
    <div class="doc-order-group">
      <div class="doc-order-label">1. Blood / Lab Tests (Click to check)</div>
      <div class="doc-chip-grid">
        ${QUICK_BLOOD_TESTS.map(
          (t) => `<button type="button" class="doc-test-chip ${hasOrder(t) ? "selected" : ""}" data-quick-test="${esc(t)}" data-quick-type="Blood Test">${hasOrder(t) ? "&#10003; " : "+ "}${esc(t)}</button>`
        ).join("")}
      </div>
    </div>
    <div class="doc-order-group" style="margin-top:10px">
      <div class="doc-order-label">2. Imaging &amp; Non-Blood Scans (Click to check)</div>
      <div class="doc-chip-grid">
        ${QUICK_IMAGING_TESTS.map(
          (t) => `<button type="button" class="doc-test-chip scan ${hasOrder(t) ? "selected" : ""}" data-quick-test="${esc(t)}" data-quick-type="Imaging / Scan">${hasOrder(t) ? "&#10003; " : "+ "}${esc(t)}</button>`
        ).join("")}
      </div>
    </div>
    <div class="doc-custom-order-row" style="margin-top:10px">
      <select id="dtoCatalogSelect" class="fluent-select" style="flex:1; min-width:170px">
        <option value="">-- Add specific test from catalog --</option>
        ${catalog.map((c) => `<option value="${esc(c.test_name)}">${esc(c.test_name)} (${esc(c.category || "Lab")})</option>`).join("")}
      </select>
      <input id="dtoCustomInput" class="fluent-input" style="flex:1; min-width:150px" placeholder="Or type custom test..." />
      <select id="dtoCustomType" class="fluent-select" style="width:140px">
        <option value="Blood Test">Blood Test</option>
        <option value="Imaging / Scan">Imaging / Scan</option>
      </select>
      <button type="button" id="btnDtoAddCustom" class="btn btn-outline btn-sm">+ Add</button>
    </div>
    <div style="margin-top:12px">
      <div class="doc-order-label">Selected Tests to Send to Lab (${testOrders.length})</div>
      <div class="test-order-list">
        ${
          testOrders.length
            ? testOrders
                .map(
                  (o, idx) => `
                <div class="test-order-item">
                  <span class="test-order-name">${esc(o.name)}</span>
                  <span class="badge ${o.type === "Imaging / Scan" ? "badge-info" : "badge-Low"}">${esc(o.type)}</span>
                  <input type="text" class="fluent-input doc-order-note-input" data-note-idx="${idx}" value="${esc(o.notes || "")}" placeholder="Instruction for Lab (e.g. Fasting)" />
                  <button type="button" class="btn btn-subtle btn-sm doc-order-rm" data-rm-idx="${idx}" title="Remove">&times;</button>
                </div>`
                )
                .join("")
            : `<div class="muted" style="font-size:12.5px; padding:6px 0">Click any Blood Test or Scan above to select tests for the Lab.</div>`
        }
      </div>
    </div>
  `;

  openDrawer(
    `Doctor Test Order → Lab: ${existing.patient_name || existing.patient_id}`,
    `
      <form id="doctorTestOrderForm" class="drawer-form">
        <div class="appt-summary-strip">
          <span><strong>Patient:</strong> ${esc(existing.patient_name || existing.patient_id)} (${esc(existing.patient_id)})</span>
          <span style="display:inline-flex; align-items:center; gap:5px">
            <strong>Doctor:</strong>
            ${renderDoctorComboHtml({ value: existing.doctor_name || "", options: doctorOptions, style: "width:185px; min-width:155px" })}
          </span>
          <span><strong>Visit:</strong> ${esc(existing.appointment_date)} ${esc(existing.appointment_time || "")}</span>
        </div>

        <div class="appt-section">
          <div class="appt-section-title">Doctor Clinical Note &amp; Diagnosis</div>
          <div class="form-grid">
            <div class="form-group">
              <label>Diagnosis / Reason for Test</label>
              <input name="diagnosis" class="fluent-input" value="${esc(existing.diagnosis || "")}" placeholder="e.g. Suspected infection, Diabetes check..." />
            </div>
            <div class="form-group">
              <label>Consultation Notes</label>
              <input name="consultation_notes" class="fluent-input" value="${esc(existing.consultation_notes || "")}" placeholder="Notes for Lab / Imaging..." />
            </div>
          </div>
        </div>

        <div class="appt-section">
          <div class="appt-section-title">Check Tests to Send to Lab</div>
          <div id="dtoBuilderHost">${renderFormBody()}</div>
        </div>

        <div class="drawer-footer" style="justify-content:space-between; flex-wrap:wrap; gap:8px">
          <div style="display:flex; gap:6px; flex-wrap:wrap">
            <button type="button" class="btn btn-subtle" onclick="closeDrawer()">Cancel</button>
            <button type="button" id="btnPrintLabOrder" class="btn btn-outline">&#128424; Print Give to Lab</button>
            <button type="button" id="btnPrintDtoReqRx" class="btn btn-outline">&#128221; Préscription demandée</button>
            <button type="button" id="btnPrintDtoPerm" class="btn btn-outline">&#128196; Permission Letter</button>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap">
            <button type="submit" class="btn btn-outline">Save Draft</button>
            <button type="button" id="btnNoTestToMedicine" class="btn btn-outline" title="Skip lab test and prescribe medicine directly">&#128138; No Test &rarr; Give Medicine</button>
            <button type="button" id="btnSendToLab" class="btn btn-primary">Send to Lab (4. Test) &rarr;</button>
          </div>
        </div>
      </form>
    `
  );
  bindDoctorComboboxes();

  const bindDto = () => {
    const host = document.getElementById("dtoBuilderHost");
    if (!host) return;
    host.querySelectorAll("[data-quick-test]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const name = btn.dataset.quickTest;
        const type = btn.dataset.quickType || "Blood Test";
        const idx = testOrders.findIndex((o) => o.name.toLowerCase() === name.toLowerCase());
        if (idx >= 0) testOrders.splice(idx, 1);
        else testOrders.push({ name, type, status: "Pending", notes: "" });
        host.innerHTML = renderFormBody();
        bindDto();
      });
    });
    const catSel = document.getElementById("dtoCatalogSelect");
    if (catSel) {
      catSel.addEventListener("change", () => {
        const val = catSel.value.trim();
        if (!val) return;
        if (!hasOrder(val)) testOrders.push({ name: val, type: "Blood Test", status: "Pending", notes: "" });
        host.innerHTML = renderFormBody();
        bindDto();
      });
    }
    const addBtn = document.getElementById("btnDtoAddCustom");
    if (addBtn) {
      addBtn.addEventListener("click", () => {
        const inp = document.getElementById("dtoCustomInput");
        const typeSel = document.getElementById("dtoCustomType");
        const name = (inp?.value || "").trim();
        if (!name) return;
        if (!hasOrder(name)) testOrders.push({ name, type: typeSel?.value || "Blood Test", status: "Pending", notes: "" });
        host.innerHTML = renderFormBody();
        bindDto();
      });
    }
    host.querySelectorAll(".doc-order-note-input").forEach((inp) => {
      inp.addEventListener("input", () => {
        const i = Number(inp.dataset.noteIdx);
        if (testOrders[i]) testOrders[i].notes = inp.value;
      });
    });
    host.querySelectorAll(".doc-order-rm").forEach((btn) => {
      btn.addEventListener("click", () => {
        testOrders.splice(Number(btn.dataset.rmIdx), 1);
        host.innerHTML = renderFormBody();
        bindDto();
      });
    });
  };
  bindDto();

  const saveOrder = async (sendToLab = false) => {
    if (sendToLab && !testOrders.length) {
      notify("Please check at least one Blood Test or Scan before sending to Lab.", "error");
      return;
    }
    const fd = new FormData(document.getElementById("doctorTestOrderForm"));
    const payload = {
      doctor_name: (fd.get("doctor_name") || "").trim(),
      diagnosis: (fd.get("diagnosis") || "").trim(),
      consultation_notes: (fd.get("consultation_notes") || "").trim(),
      test_orders: testOrders,
      ordered_tests: testOrders.map((o) => o.name).join(", "),
      stage: sendToLab ? "Test" : existing.stage,
    };
    try {
      await api(`/api/appointments/${encodeURIComponent(existing.appointment_id)}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      notify(
        sendToLab
          ? `Sent ${testOrders.length} test(s) for ${existing.patient_name || existing.patient_id} to Lab (4. Test).`
          : "Doctor test order saved."
      );
      closeDrawer();
      if (state.screen === "appointments") {
        await renderAppointmentsPage();
      } else if (state.screen === "dashboard") {
        await renderDashboard();
      } else {
        navigate("appointments");
      }
    } catch (err) {
      notify(err.message, "error");
    }
  };

  document.getElementById("btnPrintLabOrder").addEventListener("click", () => {
    if (!testOrders.length) {
      notify("Please check at least one test before printing the Lab Order.", "error");
      return;
    }
    const fd = new FormData(document.getElementById("doctorTestOrderForm"));
    const selectedDoc = (fd.get("doctor_name") || "").trim();
    printLabOrderSlip(
      { ...existing, doctor_name: selectedDoc || existing.doctor_name },
      testOrders,
      (fd.get("diagnosis") || "").trim(),
      (fd.get("consultation_notes") || "").trim()
    );
  });
  document.getElementById("btnPrintDtoReqRx").addEventListener("click", () => {
    const fd = new FormData(document.getElementById("doctorTestOrderForm"));
    const selectedDoc = (fd.get("doctor_name") || "").trim();
    const notesVal = (fd.get("consultation_notes") || "").trim();
    const orderLines = testOrders.map((o, i) => `${i + 1}- ${o.name}${o.notes ? ` (${o.notes})` : ""}`).join("\n");
    openRequestedPrescriptionDrawer(
      { ...existing, doctor_name: selectedDoc || existing.doctor_name },
      {
        diagnosis: (fd.get("diagnosis") || "").trim() || existing.diagnosis || "",
        content: existing.requested_rx_body || notesVal || orderLines,
        onBack: (updated) => openDoctorTestOrderDrawer(updated || existing),
      }
    );
  });
  document.getElementById("btnPrintDtoPerm").addEventListener("click", () => {
    const fd = new FormData(document.getElementById("doctorTestOrderForm"));
    const selectedDoc = (fd.get("doctor_name") || "").trim();
    openPermissionLetterDrawer(
      { ...existing, doctor_name: selectedDoc || existing.doctor_name },
      {
        diagnosis: (fd.get("diagnosis") || "").trim() || existing.diagnosis || "",
        onBack: (updated) => openDoctorTestOrderDrawer(updated || existing),
      }
    );
  });
  document.getElementById("doctorTestOrderForm").addEventListener("submit", (e) => {
    e.preventDefault();
    saveOrder(false);
  });
  document.getElementById("btnNoTestToMedicine").addEventListener("click", async () => {
    const fd = new FormData(document.getElementById("doctorTestOrderForm"));
    try {
      const updated = await api(`/api/appointments/${encodeURIComponent(existing.appointment_id)}`, {
        method: "PUT",
        body: JSON.stringify({
          doctor_name: (fd.get("doctor_name") || "").trim(),
          diagnosis: (fd.get("diagnosis") || "").trim(),
          consultation_notes: (fd.get("consultation_notes") || "").trim(),
          stage: "Give Medicine",
        }),
      });
      notify(`Consultation saved (no test) → opened Give Medicine.`);
      await renderAppointmentsPage();
      openGiveMedicineDrawer(updated);
    } catch (err) {
      notify(err.message, "error");
    }
  });
  document.getElementById("btnSendToLab").addEventListener("click", () => saveOrder(true));
}

// ============================================================================
// 2B. GIVE MEDICINE DRAWER (STEP 5: Doctor Add Medicine & Dispense Prescription)
// ============================================================================
function _formatFrenchDate(isoDate) {
  if (!isoDate) return "—";
  const parts = String(isoDate).slice(0, 10).split("-").map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return String(isoDate);
  const months = [
    "janvier", "février", "mars", "avril", "mai", "juin",
    "juillet", "août", "septembre", "octobre", "novembre", "décembre",
  ];
  const [y, m, d] = parts;
  return `${d} ${months[m - 1] || m} ${y}`;
}

function _calcAgeNumber(dob, refDate) {
  if (!dob) return null;
  const b = new Date(`${String(dob).slice(0, 10)}T00:00:00`);
  const r = refDate ? new Date(`${String(refDate).slice(0, 10)}T00:00:00`) : new Date();
  if (Number.isNaN(b.getTime()) || Number.isNaN(r.getTime())) return null;
  let age = r.getFullYear() - b.getFullYear();
  const mDiff = r.getMonth() - b.getMonth();
  if (mDiff < 0 || (mDiff === 0 && r.getDate() < b.getDate())) age--;
  return age >= 0 ? age : null;
}

function _calcAgeYears(dob, refDate) {
  const age = _calcAgeNumber(dob, refDate);
  return age !== null ? `${age} ans` : "";
}

function _formatSexFrench(gender) {
  const g = String(gender || "").trim().toLowerCase();
  if (g === "male" || g === "m" || g === "masculine") return "Masculine";
  if (g === "female" || g === "f" || g === "feminine" || g === "féminine") return "Féminine";
  return gender || "—";
}

function printPrescriptionSlip(appt, meds, diagnosis, patient = null) {
  const win = window.open("", "_blank", "width=820,height=920");
  if (!win) {
    notify("Popup blocked — please allow popups to print Ordonnance médicale.", "error");
    return;
  }

  const b = state.branding || {};
  const brandColor = b.primary_color || "#0070C0";
  const brandName = (b.report_print_name || "").trim() || b.brand_name || "ClinicLab";
  const brandSub = b.brand_subtitle || "Ordonnance Médicale";
  const sidebarLogoSrc = _resolveBrandingUrl(b.logo_url || "");
  const { headerLogoUrl, useHeaderLogo } = _getReportHeaderLogoInfo("ordonnance");
  const logoHtml = sidebarLogoSrc
    ? `<img src="${esc(sidebarLogoSrc)}" alt="Logo" class="ord-logo-img" />`
    : `<div class="ord-logo-fallback">${esc(b.logo_text || "+")}</div>`;

  const p = patient || {};
  const patientName = (p.full_name || appt.patient_name || appt.patient_id || "—").toUpperCase();
  const patientCode = p.patient_id || appt.patient_id || "—";
  const sexLabel = _formatSexFrench(p.gender || appt.gender);
  const ageLabel = _calcAgeYears(p.dob, appt.appointment_date) || "—";
  const diagText = (diagnosis || appt.diagnosis || "—").toUpperCase();
  const rawDoc = String(appt.doctor_name || "").trim().replace(/^(dr\.?\s+)+/i, "");
  const docDisplay = rawDoc || "—";
  const dateFr = _formatFrenchDate(appt.appointment_date || new Date().toISOString().slice(0, 10));

  const medItemsHtml = meds.length
    ? meds
        .map((m, i) => {
          const nameAndDose = [m.name, m.dosage && !String(m.name || "").toLowerCase().includes(String(m.dosage).toLowerCase()) ? m.dosage : ""]
            .filter((x) => String(x || "").trim())
            .join(" ");
          const rawQty = String(m.qty || "").trim();
          const qtyText = /^\d+$/.test(rawQty) ? `${rawQty.padStart(2, "0")} cpr` : rawQty;
          const noteText = String(m.notes || "").trim();
          return `
            <div class="ord-rx-item">
              <div class="ord-rx-line">
                <span class="ord-rx-num">${i + 1}-</span>
                <span class="ord-rx-name">${esc(nameAndDose)}</span>
                <span class="ord-rx-n">${qtyText ? "N" : ""}</span>
                <span class="ord-rx-qty">${esc(qtyText)}</span>
                <span class="ord-rx-khmer">${esc(noteText)}</span>
              </div>
            </div>
          `;
        })
        .join("")
    : `<div class="ord-empty">Aucune prescription enregistrée.</div>`;

  const shareLines = [
    `${brandName} — Ordonnance Médicale`,
    `Patient: ${patientName} (${patientCode}) | ${sexLabel} | ${ageLabel}`,
    `Docteur: ${docDisplay} | Date: ${dateFr}`,
    `Diagnostics: ${diagText}`,
    "",
    "Préscription:",
    ...meds.map((m, i) => {
      const nameDose = [m.name, m.dosage && !String(m.name || "").toLowerCase().includes(String(m.dosage).toLowerCase()) ? m.dosage : ""].filter(Boolean).join(" ");
      const rawQty = String(m.qty || "").trim();
      const q = /^\d+$/.test(rawQty) ? `${rawQty.padStart(2, "0")} cpr` : rawQty;
      const note = String(m.notes || "").trim();
      return `${i + 1}- ${nameDose}${q ? `  N  ${q}` : ""}${note ? `  (${note})` : ""}`;
    }),
  ];
  if (appt.next_appointment_date) {
    shareLines.push("", `Prochain RDV: ${_formatFrenchDate(appt.next_appointment_date)}`);
  }
  const ordActionBar = _buildPrintActionBarHtml({
    brandColor,
    shareTitle: `Ordonnance Médicale — ${patientName}`,
    shareText: shareLines.join("\n"),
    printLabel: "Print Ordonnance",
    mode: "ordonnance",
    headerLogoUrl,
    useHeaderLogo,
  });

  win.document.write(`<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <title>Ordonnance Médicale - ${esc(patientCode)}</title>
  <style>
    @page { size: A4; margin: 14mm 16mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0; padding: 14px 18px 18px;
      background: #F3F4F6;
      font-family: "Times New Roman", Georgia, "Segoe UI", serif;
      color: #111111;
    }
    ${ordActionBar.css}
    .ord-page {
      width: 210mm; min-height: 277mm;
      margin: 0 auto; padding: 14mm 16mm;
      background: #FFFFFF;
      box-shadow: 0 4px 18px rgba(0,0,0,0.08);
      display: flex; flex-direction: column;
    }
    .ord-header {
      display: flex; align-items: center; justify-content: space-between; gap: 16px;
      padding-bottom: 10px;
      border-bottom: 1.5px solid #111111;
    }
    .ord-logo-img { max-height: 68px; max-width: 90px; object-fit: contain; }
    .ord-logo-fallback {
      width: 58px; height: 58px; border-radius: 50%;
      background: ${brandColor}; color: #FFFFFF;
      display: flex; align-items: center; justify-content: center;
      font-size: 32px; font-weight: 700; font-family: "Segoe UI", sans-serif;
      flex-shrink: 0;
    }
    .ord-header-center { flex: 1; text-align: center; color: ${brandColor}; }
    .ord-clinic-name { font-size: 20px; font-weight: 700; letter-spacing: 0.3px; }
    .ord-clinic-sub { font-size: 13px; margin-top: 3px; font-weight: 600; }
    .ord-clinic-doc { font-size: 13px; margin-top: 3px; color: #1B4F72; }
    .ord-meta-wrap {
      display: grid; grid-template-columns: 1.35fr 1fr; gap: 6px 24px;
      padding: 12px 2px;
      border-bottom: 1.5px solid #111111;
      font-size: 14px; line-height: 1.55;
    }
    .ord-meta-table { width: 100%; border-collapse: collapse; }
    .ord-meta-table td { padding: 2px 4px; vertical-align: top; }
    .ord-meta-lbl { width: 92px; font-weight: 700; white-space: nowrap; }
    .ord-meta-sep { width: 12px; text-align: center; }
    .ord-patient-name { font-weight: 600; letter-spacing: 1.2px; }
    .ord-rx-title {
      text-align: center; color: ${brandColor};
      font-size: 19px; font-weight: 700;
      margin: 26px 0 32px;
    }
    .ord-rx-body {
      flex: 1;
      padding: 0 8px;
    }
    .ord-rx-item { margin-bottom: 26px; }
    .ord-rx-line {
      display: grid;
      grid-template-columns: 28px minmax(165px, 1.25fr) 26px minmax(72px, 0.55fr) minmax(200px, 1.75fr);
      align-items: baseline;
      gap: 8px;
      font-size: 15.5px;
    }
    .ord-rx-num { font-weight: 600; }
    .ord-rx-name { font-weight: 500; }
    .ord-rx-n { text-align: center; font-weight: 500; }
    .ord-rx-qty { font-weight: 500; white-space: nowrap; }
    .ord-rx-khmer {
      font-family: "Khmer OS Siemreap", "Khmer OS", "Noto Sans Khmer", "Leelawadee UI", "DaunPenh", serif;
      font-size: 14.5px;
      line-height: 1.6;
      color: #111111;
    }
    .ord-rx-sub {
      padding-left: 36px; margin-top: 3px;
      font-size: 12.5px; color: #555555; font-style: italic;
    }
    .ord-empty { text-align: center; color: #666666; font-style: italic; margin-top: 40px; }
    .ord-footer {
      margin-top: auto;
      padding-top: 36px;
      display: flex; align-items: flex-end; justify-content: space-between;
    }
    .ord-followup { font-size: 13px; color: #333333; }
    .ord-signature {
      text-align: center; min-width: 240px; margin-left: auto;
      color: ${brandColor};
    }
    .ord-sig-doc { font-size: 17px; font-weight: 700; }
    .ord-sig-title { font-size: 13.5px; margin-top: 6px; }
    @media print {
      body { background: #FFFFFF; padding: 0; }
      .no-print-bar { display: none; }
      .ord-page { width: auto; min-height: 265mm; margin: 0; padding: 0; box-shadow: none; }
    }
  </style>
</head>
<body>
  ${ordActionBar.html}
  <div class="ord-page">
    <div id="printCustomBannerHost"></div>
    <div class="ord-header" id="printDefaultHeader">
      <div id="printLogoSlot">${logoHtml}</div>
      <div class="ord-header-center">
        <div class="ord-clinic-name">${esc(brandName)}</div>
        <div class="ord-clinic-sub">${esc(brandSub)}</div>
        ${rawDoc ? `<div class="ord-clinic-doc">Dr. ${esc(docDisplay)}</div>` : ""}
      </div>
      <div style="width:58px"></div>
    </div>

    <div class="ord-meta-wrap">
      <table class="ord-meta-table">
        <tr><td class="ord-meta-lbl">Code</td><td class="ord-meta-sep">:</td><td>${esc(patientCode)}</td></tr>
        <tr><td class="ord-meta-lbl">Patient</td><td class="ord-meta-sep">:</td><td class="ord-patient-name">${esc(patientName)}</td></tr>
        <tr><td class="ord-meta-lbl">Sex.</td><td class="ord-meta-sep">:</td><td>${esc(sexLabel)}</td></tr>
        <tr><td class="ord-meta-lbl">Age.</td><td class="ord-meta-sep">:</td><td>${esc(ageLabel)}</td></tr>
        <tr><td class="ord-meta-lbl">Diagnostics</td><td class="ord-meta-sep">:</td><td>${esc(diagText)}</td></tr>
      </table>
      <table class="ord-meta-table">
        <tr><td class="ord-meta-lbl">Docteur</td><td class="ord-meta-sep">:</td><td>${esc(docDisplay)}</td></tr>
        <tr><td class="ord-meta-lbl">Date</td><td class="ord-meta-sep">:</td><td>${esc(dateFr)}</td></tr>
      </table>
    </div>

    <div class="ord-rx-title">Préscription</div>

    <div class="ord-rx-body">
      ${medItemsHtml}
    </div>

    <div class="ord-footer">
      <div class="ord-followup">
        ${appt.next_appointment_date ? `<strong>Prochain RDV :</strong> ${esc(_formatFrenchDate(appt.next_appointment_date))}` : ""}
      </div>
      <div class="ord-signature">
        <div class="ord-sig-doc">Le docteur ${esc(docDisplay)}</div>
        <div class="ord-sig-title">Médecin Hospitalier</div>
      </div>
    </div>
  </div>
  ${ordActionBar.script}
</body>
</html>`);
  win.document.close();
}

function printRequestedPrescriptionSlip(
  appt,
  { diagnosis = "", content = "", title = "Préscription demandée", patient = null } = {}
) {
  const win = window.open("", "_blank", "width=820,height=920");
  if (!win) {
    notify("Popup blocked — please allow popups to print Préscription demandée.", "error");
    return;
  }

  const b = state.branding || {};
  const brandColor = b.primary_color || "#0070C0";
  const brandName = (b.report_print_name || "").trim() || b.brand_name || "ClinicLab";
  const brandSub = b.brand_subtitle || "Ordonnance Médicale";
  const sidebarLogoSrc = _resolveBrandingUrl(b.logo_url || "");
  const { headerLogoUrl, useHeaderLogo } = _getReportHeaderLogoInfo("prescription_demandee");
  const logoHtml = sidebarLogoSrc
    ? `<img src="${esc(sidebarLogoSrc)}" alt="Logo" class="ord-logo-img" />`
    : `<div class="ord-logo-fallback">${esc(b.logo_text || "+")}</div>`;

  const p = patient || {};
  const patientName = (p.full_name || appt.patient_name || appt.patient_id || "—").toUpperCase();
  const patientCode = p.patient_id || appt.patient_id || "—";
  const gRaw = String(p.gender || appt.gender || "").trim().toLowerCase();
  const sexCode = gRaw.startsWith("m") ? "M" : gRaw.startsWith("f") ? "F" : (p.gender || appt.gender || "—");
  const ageNum = _calcAgeNumber(p.dob, appt.appointment_date);
  const sexAgeLabel = ageNum !== null ? `${sexCode}/${ageNum}` : sexCode;
  const diagText = String(diagnosis || appt.diagnosis || "").trim();
  const rawDoc = String(appt.doctor_name || "").trim().replace(/^(dr\.?\s+)+/i, "");
  const docDisplay = rawDoc || "—";
  const dateFr = _formatFrenchDate(appt.appointment_date || new Date().toISOString().slice(0, 10));
  const bodyText = String(content || appt.consultation_notes || appt.ordered_tests || "").trim();

  const fullShareText = [
    `${brandName} — ${title}`,
    `Patient: ${patientName} (${patientCode}) | Sex: ${sexAgeLabel}`,
    `Docteur: ${rawDoc ? `Dr. ${docDisplay}` : "—"} | Date: ${dateFr}`,
    diagText ? `Diagnostics:\n${diagText}` : "",
    bodyText ? `${title}:\n${bodyText}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  const reqActionBar = _buildPrintActionBarHtml({
    brandColor,
    shareTitle: `${title} — ${patientName}`,
    shareText: fullShareText,
    printLabel: "Print Préscription demandée",
    mode: "prescription_demandee",
    headerLogoUrl,
    useHeaderLogo,
  });

  win.document.write(`<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <title>Préscription demandée - ${esc(patientCode)}</title>
  <style>
    @page { size: A4; margin: 14mm 16mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0; padding: 14px 18px 18px;
      background: #F3F4F6;
      font-family: "Times New Roman", Georgia, "Segoe UI", serif;
      color: #111111;
    }
    ${reqActionBar.css}
    .req-page {
      width: 210mm; min-height: 277mm;
      margin: 0 auto; padding: 14mm 16mm;
      background: #FFFFFF;
      box-shadow: 0 4px 18px rgba(0,0,0,0.08);
      display: flex; flex-direction: column;
    }
    .ord-header {
      display: flex; align-items: center; justify-content: space-between; gap: 16px;
      padding-bottom: 10px;
      border-bottom: 1.5px solid #111111;
    }
    .ord-logo-img { max-height: 68px; max-width: 90px; object-fit: contain; }
    .ord-logo-fallback {
      width: 58px; height: 58px; border-radius: 50%;
      background: ${brandColor}; color: #FFFFFF;
      display: flex; align-items: center; justify-content: center;
      font-size: 32px; font-weight: 700; font-family: "Segoe UI", sans-serif;
      flex-shrink: 0;
    }
    .ord-header-center { flex: 1; text-align: center; color: ${brandColor}; }
    .ord-clinic-name { font-size: 20px; font-weight: 700; letter-spacing: 0.3px; }
    .ord-clinic-sub { font-size: 13px; margin-top: 3px; font-weight: 600; }
    .ord-clinic-doc { font-size: 13px; margin-top: 3px; color: #1B4F72; }
    .req-meta-wrap {
      display: grid; grid-template-columns: 1.25fr 1fr; gap: 6px 24px;
      padding: 8px 4px 10px;
      border-bottom: 1.5px solid #111111;
      font-size: 15px; line-height: 1.5;
    }
    .req-meta-table { width: 100%; border-collapse: collapse; }
    .req-meta-table td { padding: 1px 4px; vertical-align: top; }
    .req-meta-lbl { width: 82px; font-weight: 700; white-space: nowrap; }
    .req-meta-sep { width: 12px; text-align: center; }
    .req-patient-name { font-weight: 700; letter-spacing: 0.6px; }
    .req-doc-name { font-weight: 700; }
    .req-section-pad { padding: 0 36px; }
    .req-diag-title {
      margin-top: 22px; margin-bottom: 10px;
      font-size: 16px; font-weight: 700; color: #111111;
    }
    .req-diag-body {
      font-size: 15.5px; line-height: 1.65;
      white-space: pre-wrap; color: #111111;
      min-height: 28px;
    }
    .req-main-title {
      text-align: center;
      color: ${brandColor};
      font-size: 16.5px; font-weight: 700;
      margin: 48px 0 36px;
    }
    .req-main-body {
      flex: 1;
      font-size: 15.5px; line-height: 1.75;
      white-space: pre-wrap; color: #111111;
      min-height: 120px;
    }
    .req-footer {
      margin-top: auto;
      padding-top: 32px;
      text-align: center;
      color: ${brandColor};
    }
    .req-sig-doc { font-size: 15.5px; font-weight: 500; margin-bottom: 14px; }
    .req-sig-title { font-size: 15.5px; font-weight: 500; }
    @media print {
      body { background: #FFFFFF; padding: 0; }
      .no-print-bar { display: none !important; }
      .req-page { width: auto; min-height: 265mm; margin: 0; padding: 0; box-shadow: none; }
    }
  </style>
</head>
<body>
  ${reqActionBar.html}
  <div class="req-page">
    <div id="printCustomBannerHost"></div>
    <div class="ord-header" id="printDefaultHeader">
      <div id="printLogoSlot">${logoHtml}</div>
      <div class="ord-header-center">
        <div class="ord-clinic-name">${esc(brandName)}</div>
        <div class="ord-clinic-sub">${esc(brandSub)}</div>
        ${rawDoc ? `<div class="ord-clinic-doc">Dr. ${esc(docDisplay)}</div>` : ""}
      </div>
      <div style="width:58px"></div>
    </div>

    <div class="req-meta-wrap">
      <table class="req-meta-table">
        <tr><td class="req-meta-lbl">Code</td><td class="req-meta-sep">:</td><td>${esc(patientCode)}</td></tr>
        <tr><td class="req-meta-lbl">Nom</td><td class="req-meta-sep">:</td><td class="req-patient-name">${esc(patientName)}</td></tr>
        <tr><td class="req-meta-lbl">Sex</td><td class="req-meta-sep">:</td><td>${esc(sexAgeLabel)}</td></tr>
      </table>
      <table class="req-meta-table">
        <tr><td class="req-meta-lbl">Docteur</td><td class="req-meta-sep">:</td><td class="req-doc-name">${rawDoc ? `Dr. ${esc(docDisplay)}` : "—"}</td></tr>
        <tr><td class="req-meta-lbl">Date</td><td class="req-meta-sep">:</td><td>${esc(dateFr)}</td></tr>
      </table>
    </div>

    <div class="req-section-pad">
      <div class="req-diag-title">Diagnostics</div>
      <div class="req-diag-body">${esc(diagText || "—")}</div>
    </div>

    <div class="req-main-title">${esc(title)}</div>

    <div class="req-section-pad" style="flex:1; display:flex; flex-direction:column">
      <div class="req-main-body">${esc(bodyText)}</div>
    </div>

    <div class="req-footer">
      <div class="req-sig-doc">${rawDoc ? `Dr ${esc(docDisplay)}` : "Le Docteur"}</div>
      <div class="req-sig-title">Médecin Hospitalier</div>
    </div>
  </div>
  ${reqActionBar.script}
</body>
</html>`);
  win.document.close();
}

async function openRequestedPrescriptionDrawer(
  existing,
  { diagnosis = "", content = "", title = "", patient = null, onBack = null } = {}
) {
  if (!existing || !existing.appointment_id) return;
  const [detail, doctors] = await Promise.all([
    patient ? Promise.resolve({ patient }) : api(`/api/patients/${encodeURIComponent(existing.patient_id)}`).catch(() => ({})),
    api("/api/doctors").catch(() => []),
  ]);
  const pat = detail.patient || patient || {};
  const doctorOptions = doctors.map((d) => d.full_name).filter(Boolean);
  if (existing.doctor_name && !doctorOptions.includes(existing.doctor_name)) {
    doctorOptions.unshift(existing.doctor_name);
  }

  const gRaw = String(pat.gender || existing.gender || "").trim().toLowerCase();
  const sexCode = gRaw.startsWith("m") ? "M" : gRaw.startsWith("f") ? "F" : (pat.gender || existing.gender || "—");
  const ageNum = _calcAgeNumber(pat.dob, existing.appointment_date);
  const sexAgeLabel = ageNum !== null ? `${sexCode}/${ageNum}` : sexCode;
  const initDiag = diagnosis || existing.diagnosis || "";
  const initTitle = (title || existing.requested_rx_title || "Préscription demandée").trim();
  const initBody = content || existing.requested_rx_body || existing.consultation_notes || existing.ordered_tests || "";

  const drawerPanel = document.querySelector(".drawer-panel");
  if (drawerPanel) drawerPanel.classList.add("drawer-wide");

  openDrawer(
    `Préscription demandée: ${existing.patient_name || existing.patient_id} (${existing.appointment_id})`,
    `
      <form id="requestedRxForm" class="drawer-form">
        <div class="appt-summary-strip">
          <span><strong>Code:</strong> ${esc(existing.patient_id)}</span>
          <span><strong>Nom:</strong> ${esc((pat.full_name || existing.patient_name || existing.patient_id).toUpperCase())}</span>
          <span><strong>Sex:</strong> ${esc(sexAgeLabel)}</span>
          <span><strong>Date:</strong> ${esc(_formatFrenchDate(existing.appointment_date || new Date().toISOString().slice(0, 10)))}</span>
        </div>

        <div class="appt-section">
          <div class="appt-section-title">Input Fields for Préscription demandée</div>
          <div class="form-grid">
            <div class="form-group">
              <label>Docteur (Type new or click &#9662; to select)</label>
              ${renderDoctorComboHtml({ value: existing.doctor_name || "", options: doctorOptions })}
            </div>
            <div class="form-group">
              <label>Document Title</label>
              <input name="requested_rx_title" class="fluent-input" value="${esc(initTitle)}" placeholder="Préscription demandée" />
            </div>
            <div class="form-group full">
              <label>Diagnostics <span class="req">*</span></label>
              <textarea name="diagnosis" rows="3" class="fluent-textarea" placeholder="e.g. DYSFECATION ET SYNDROME ULCEREUR&#10;Epaississement pariétale de la deuxième portion D2">${esc(initDiag)}</textarea>
            </div>
            <div class="form-group full">
              <label>Préscription demandée / Referral / Test Request <span class="req">*</span></label>
              <textarea name="requested_rx_body" rows="5" class="fluent-textarea" placeholder="e.g. Consultation gastrologue (DR. SOTHEARA)&#10;&#10;Tel: 016 333391">${esc(initBody)}</textarea>
            </div>
          </div>
        </div>

        <div class="drawer-footer" style="justify-content:space-between; flex-wrap:wrap; gap:8px">
          <div style="display:flex; gap:6px">
            ${onBack ? `<button type="button" id="btnReqRxBack" class="btn btn-subtle">&larr; Back</button>` : `<button type="button" class="btn btn-subtle" onclick="closeDrawer()">Cancel</button>`}
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap">
            <button type="submit" class="btn btn-outline">Save Draft</button>
            <button type="button" id="btnSaveAndPrintReqRx" class="btn btn-primary">&#128424; Save &amp; Print</button>
          </div>
        </div>
      </form>
    `
  );

  let latestRecord = { ...existing };
  bindDoctorComboboxes();

  const backBtn = document.getElementById("btnReqRxBack");
  if (backBtn && onBack) {
    backBtn.addEventListener("click", () => onBack(latestRecord));
  }

  const saveReqRx = async (doPrint = false) => {
    const fd = new FormData(document.getElementById("requestedRxForm"));
    const diagVal = (fd.get("diagnosis") || "").trim();
    const titleVal = (fd.get("requested_rx_title") || "").trim() || "Préscription demandée";
    const bodyVal = (fd.get("requested_rx_body") || "").trim();
    const docVal = (fd.get("doctor_name") || "").trim();

    if (doPrint && !diagVal && !bodyVal) {
      notify("Please enter Diagnostics or Préscription demandée details before printing.", "error");
      return;
    }

    try {
      const updated = await api(`/api/appointments/${encodeURIComponent(existing.appointment_id)}`, {
        method: "PUT",
        body: JSON.stringify({
          doctor_name: docVal,
          diagnosis: diagVal,
          requested_rx_title: titleVal,
          requested_rx_body: bodyVal,
        }),
      });
      latestRecord = updated;
      notify("Préscription demandée saved.");
      if (state.screen === "appointments") {
        await renderAppointmentsPage();
      } else if (state.screen === "dashboard") {
        await renderDashboard();
      }
      if (doPrint) {
        printRequestedPrescriptionSlip(updated, {
          diagnosis: diagVal,
          title: titleVal,
          content: bodyVal,
          patient: pat,
        });
      }
    } catch (err) {
      notify(err.message, "error");
    }
  };

  document.getElementById("requestedRxForm").addEventListener("submit", (e) => {
    e.preventDefault();
    saveReqRx(false);
  });
  document.getElementById("btnSaveAndPrintReqRx").addEventListener("click", () => saveReqRx(true));
}

const PERMISSION_FOOTER_KEY = "cliniclab_permission_footer";

function _toKhmerDigits(val) {
  const map = ["០", "១", "២", "៣", "៤", "៥", "៦", "៧", "៨", "៩"];
  return String(val ?? "").replace(/[0-9]/g, (d) => map[Number(d)]);
}

function _formatKhmerDate(isoDate) {
  if (!isoDate) return "";
  const parts = String(isoDate).slice(0, 10).split("-").map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return String(isoDate);
  const months = [
    "មករា", "កុម្ភៈ", "មីនា", "មេសា", "ឧសភា", "មិថុនា",
    "កក្កដា", "សីហា", "កញ្ញា", "តុលា", "វិច្ឆិកា", "ធ្នូ",
  ];
  const [y, m, d] = parts;
  return `ថ្ងៃទី ${_toKhmerDigits(String(d).padStart(2, "0"))} ខែ ${months[m - 1] || _toKhmerDigits(m)} ឆ្នាំ ${_toKhmerDigits(y)}`;
}

function _formatKhmerGender(gender) {
  const g = String(gender || "").trim().toLowerCase();
  if (g === "male" || g === "m") return "ប្រុស";
  if (g === "female" || g === "f") return "ស្រី";
  return gender || "—";
}

function _buildNumberedListText(raw, blueItems = false) {
  const lines = String(raw || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) return `<div class="perm-empty">—</div>`;
  return lines
    .map((line, i) => {
      const m = line.match(/^([0-9០-៩]+\s*[-.)])\s*(.*)$/);
      const numPart = m ? m[1] : `${i + 1}-`;
      const textPart = m ? m[2] : line;
      return `<div class="perm-list-row">
        <span class="perm-list-num">${esc(numPart)}</span>
        <span class="perm-list-txt ${blueItems ? "is-blue" : ""}">${esc(textPart)}</span>
      </div>`;
    })
    .join("");
}

function printPermissionLetterSlip(appt, letterData = {}, patient = null) {
  const win = window.open("", "_blank", "width=820,height=920");
  if (!win) {
    notify("Popup blocked — please allow popups to print Permission Letter.", "error");
    return;
  }

  const b = state.branding || {};
  const brandColor = b.primary_color || "#0070C0";
  const brandName = (b.report_print_name || "").trim() || b.brand_name || "ClinicLab";
  const brandSub = b.brand_subtitle || "";
  const sidebarLogoSrc = _resolveBrandingUrl(b.logo_url || "");
  const { headerLogoUrl, useHeaderLogo } = _getReportHeaderLogoInfo("permission_letter");
  const logoHtml = sidebarLogoSrc
    ? `<img src="${esc(sidebarLogoSrc)}" alt="Logo" class="ord-logo-img" />`
    : `<div class="ord-logo-fallback">${esc(b.logo_text || "+")}</div>`;

  const p = patient || {};
  const patientCode = p.patient_id || appt.patient_id || "—";
  const rawDoc = String(appt.doctor_name || "").trim().replace(/^(dr\.?\s+)+/i, "");
  const docDisplay = rawDoc || "—";

  const title = (letterData.title || "លិខិតបញ្ជាក់").trim();
  const dateDisplay = (letterData.date_display || _formatKhmerDate(letterData.letter_date || appt.appointment_date || new Date().toISOString().slice(0, 10))).trim();
  const introText = (letterData.intro_text || "").trim();
  const diagText = (letterData.diagnosis_text || appt.diagnosis || "").trim();
  const treatmentText = (letterData.treatment_text || "").trim();
  const opinionText = (letterData.opinion_text || "").trim();
  const closingText = (letterData.closing_text || "").trim();
  const footerText = (letterData.footer_text || "").trim();

  const fullShareText = [
    `${brandName} — ${title}`,
    dateDisplay,
    introText ? `សូមបញ្ជាក់ថា: ${introText}` : "",
    diagText ? `រោគវិនិច្ឆ័យ:\n${diagText}` : "",
    treatmentText ? `ការព្យាបាល (វេជ្ជបញ្ជា):\n${treatmentText}` : "",
    opinionText ? `យោបល់: ${opinionText}` : "",
    closingText,
  ]
    .filter(Boolean)
    .join("\n\n");

  const permActionBar = _buildPrintActionBarHtml({
    brandColor,
    shareTitle: `${title} — ${p.full_name || appt.patient_name || patientCode}`,
    shareText: fullShareText,
    printLabel: "Print Permission Letter",
    mode: "permission_letter",
    headerLogoUrl,
    useHeaderLogo,
  });

  win.document.write(`<!DOCTYPE html>
<html lang="km">
<head>
  <meta charset="UTF-8" />
  <title>Permission Letter - ${esc(patientCode)}</title>
  <style>
    @page { size: A4; margin: 12mm 16mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0; padding: 14px 18px 18px;
      background: #F3F4F6;
      font-family: "Khmer OS Siemreap", "Khmer OS", "Noto Sans Khmer", "Leelawadee UI", "Times New Roman", serif;
      color: #111111;
    }
    ${permActionBar.css}
    .perm-page {
      width: 210mm; min-height: 277mm;
      margin: 0 auto; padding: 12mm 16mm;
      background: #FFFFFF;
      box-shadow: 0 4px 18px rgba(0,0,0,0.08);
      display: flex; flex-direction: column;
    }
    .ord-header {
      display: flex; align-items: center; justify-content: space-between; gap: 16px;
      padding-bottom: 10px;
      border-bottom: 1.5px solid #111111;
    }
    .ord-logo-img { max-height: 68px; max-width: 90px; object-fit: contain; }
    .ord-logo-fallback {
      width: 58px; height: 58px; border-radius: 50%;
      background: ${brandColor}; color: #FFFFFF;
      display: flex; align-items: center; justify-content: center;
      font-size: 32px; font-weight: 700; font-family: "Segoe UI", sans-serif;
      flex-shrink: 0;
    }
    .ord-header-center { flex: 1; text-align: center; color: ${brandColor}; }
    .ord-clinic-name { font-size: 19px; font-weight: 700; }
    .ord-clinic-sub { font-size: 13px; margin-top: 3px; font-weight: 600; }
    .ord-clinic-doc { font-size: 13px; margin-top: 3px; color: #1B4F72; }
    .perm-date-row {
      text-align: right;
      color: ${brandColor};
      font-size: 14px;
      margin: 14px 10px 4px 0;
    }
    .perm-title {
      text-align: center;
      color: ${brandColor};
      font-size: 17px;
      font-weight: 700;
      text-decoration: underline;
      text-underline-offset: 4px;
      margin: 4px 0 22px;
    }
    .perm-body {
      flex: 1;
      font-size: 14.5px;
      line-height: 1.85;
    }
    .perm-intro {
      margin: 0 0 18px;
      text-align: justify;
      white-space: pre-wrap;
    }
    .perm-sec-head {
      font-weight: 700;
      font-size: 15px;
      margin: 14px 0 6px;
    }
    .perm-sub-lbl {
      font-weight: 400;
      margin-left: 4px;
    }
    .perm-list-wrap {
      padding-left: 22px;
      margin-bottom: 12px;
    }
    .perm-list-row {
      display: flex;
      align-items: baseline;
      gap: 10px;
      margin: 4px 0;
    }
    .perm-list-num {
      min-width: 24px;
      color: #111111;
    }
    .perm-list-txt {
      flex: 1;
      font-family: "Times New Roman", "Khmer OS Siemreap", "Noto Sans Khmer", serif;
      font-size: 14.5px;
    }
    .perm-list-txt.is-blue {
      color: ${brandColor};
      font-weight: 500;
    }
    .perm-empty { color: #6B7280; padding: 2px 0; }
    .perm-opinion {
      margin-top: 10px;
      font-size: 14.5px;
      line-height: 1.85;
    }
    .perm-closing {
      margin-top: 6px;
      font-size: 14.5px;
    }
    .perm-footer {
      margin-top: auto;
      padding-top: 10px;
      border-top: 1px solid #93C5FD;
      text-align: center;
      font-size: 12.5px;
      color: #6B7280;
    }
    @media print {
      body { background: #FFFFFF; padding: 0; }
      .no-print-bar { display: none !important; }
      .perm-page { width: auto; min-height: 268mm; margin: 0; padding: 0; box-shadow: none; }
    }
  </style>
</head>
<body>
  ${permActionBar.html}
  <div class="perm-page">
    <div id="printCustomBannerHost"></div>
    <div class="ord-header" id="printDefaultHeader">
      <div id="printLogoSlot">${logoHtml}</div>
      <div class="ord-header-center">
        <div class="ord-clinic-name">${esc(brandName)}</div>
        ${brandSub ? `<div class="ord-clinic-sub">${esc(brandSub)}</div>` : ""}
        ${rawDoc ? `<div class="ord-clinic-doc">Dr. ${esc(docDisplay)}</div>` : ""}
      </div>
      <div style="width:58px"></div>
    </div>

    <div class="perm-date-row">${esc(dateDisplay)}</div>
    <div class="perm-title">${esc(title)}</div>

    <div class="perm-body">
      <div class="perm-intro"><strong>សូមបញ្ជាក់ថា:</strong> ${esc(introText)}</div>

      <div class="perm-sec-head">រោគវិនិច្ឆ័យ</div>
      <div class="perm-list-wrap">${_buildNumberedListText(diagText, true)}</div>

      <div class="perm-sec-head">ការព្យាបាល<span class="perm-sub-lbl">(វេជ្ជបញ្ជា)</span></div>
      <div class="perm-list-wrap">${_buildNumberedListText(treatmentText, false)}</div>

      <div class="perm-opinion"><strong>យោបល់:</strong> ${esc(opinionText)}</div>
      ${closingText ? `<div class="perm-closing">${esc(closingText)}</div>` : ""}
    </div>

    ${footerText ? `<div class="perm-footer">${esc(footerText)}</div>` : ""}
  </div>
  ${permActionBar.script}
</body>
</html>`);
  win.document.close();
}

async function openPermissionLetterDrawer(
  existing,
  { diagnosis = "", medications = null, patient = null, onBack = null } = {}
) {
  if (!existing || !existing.appointment_id) return;
  const [detail, doctors] = await Promise.all([
    patient ? Promise.resolve({ patient }) : api(`/api/patients/${encodeURIComponent(existing.patient_id)}`).catch(() => ({})),
    api("/api/doctors").catch(() => []),
  ]);
  const pat = detail.patient || patient || {};
  const saved = existing.permission_letter && typeof existing.permission_letter === "object" ? existing.permission_letter : {};
  const doctorOptions = doctors.map((d) => d.full_name).filter(Boolean);
  if (existing.doctor_name && !doctorOptions.includes(existing.doctor_name)) {
    doctorOptions.unshift(existing.doctor_name);
  }

  const patName = pat.full_name || existing.patient_name || existing.patient_id || "";
  const patSexKh = _formatKhmerGender(pat.gender || existing.gender);
  const ageNum = _calcAgeNumber(pat.dob, existing.appointment_date);
  const patAgeKh = ageNum !== null ? _toKhmerDigits(ageNum) : "—";
  const patCode = pat.patient_id || existing.patient_id || "";
  const visitIso = existing.appointment_date || new Date().toISOString().slice(0, 10);
  const letterIso = saved.letter_date || new Date().toISOString().slice(0, 10);
  const symptomStr = (existing.chief_complaint || "").trim();

  const defaultIntro =
    `${patName} ភេទ${patSexKh} អាយុ ${patAgeKh} ឆ្នាំ អត្តលេខ ${_toKhmerDigits(patCode)} ` +
    `បានមកពិនិត្យ និង ព្យាបាល និងតាមដាននៅ CABINET របស់យើងខ្ញុំចាប់ពីថ្ងៃទី ${visitIso}` +
    (symptomStr ? ` ដោយមានអាការៈដូចជា ៖ ${symptomStr} ។` : " ។");

  const medsArr = Array.isArray(medications)
    ? medications
    : Array.isArray(existing.medications)
    ? existing.medications
    : [];
  const defaultMedsText = medsArr
    .map((m) => {
      const nameDose = [m.name, m.dosage && !String(m.name || "").toLowerCase().includes(String(m.dosage).toLowerCase()) ? m.dosage : ""].filter(Boolean).join(" ");
      const qtyStr = m.qty ? ` ចំនួន ${m.qty}` : "";
      const noteStr = m.notes ? ` ${m.notes}` : m.frequency ? ` (${m.frequency})` : "";
      return `${nameDose}${qtyStr}${noteStr}`.trim();
    })
    .filter(Boolean)
    .join("\n");

  let rememberedFooter = "";
  try {
    rememberedFooter = localStorage.getItem(PERMISSION_FOOTER_KEY) || "";
  } catch (_) {}

  const initTitle = saved.title || "លិខិតបញ្ជាក់";
  const initDateDisplay = saved.date_display || _formatKhmerDate(letterIso);
  const initIntro = saved.intro_text || defaultIntro;
  const initDiag = saved.diagnosis_text || diagnosis || existing.diagnosis || "";
  const initTreatment = saved.treatment_text || defaultMedsText;
  const initOpinion = saved.opinion_text || "សំរាក តាមដានបន្តតាមវេជ្ជបញ្ជាក្នុងករណីចាំបាច់ ។";
  const initClosing = saved.closing_text || "លិខិតបញ្ជាក់នេះចេញឲ្យសាម៉ី ខ្លួនប្រើជាសេចក្ដីជូនដំណឹងដល់អង្គភាព ។";
  const initFooter = saved.footer_text || rememberedFooter;

  const drawerPanel = document.querySelector(".drawer-panel");
  if (drawerPanel) drawerPanel.classList.add("drawer-wide");

  openDrawer(
    `Permission Letter (លិខិតបញ្ជាក់): ${patName} (${existing.appointment_id})`,
    `
      <form id="permissionLetterForm" class="drawer-form">
        <div class="appt-summary-strip">
          <span><strong>Patient:</strong> ${esc(patName)} (${esc(patCode)})</span>
          <span><strong>Gender / Age:</strong> ${esc(patSexKh)} / ${esc(patAgeKh)} ឆ្នាំ</span>
        </div>

        <div class="appt-section">
          <div class="appt-section-title">Input Fields for Permission Letter</div>
          <div class="form-grid">
            <div class="form-group">
              <label>Docteur</label>
              ${renderDoctorComboHtml({ value: existing.doctor_name || "", options: doctorOptions })}
            </div>
            <div class="form-group">
              <label>Letter Title</label>
              <input name="perm_title" class="fluent-input" value="${esc(initTitle)}" placeholder="លិខិតបញ្ជាក់" />
            </div>
            <div class="form-group">
              <label>Letter Date</label>
              <input name="perm_date" id="permLetterDateInput" type="date" class="fluent-input" value="${esc(letterIso)}" />
            </div>
            <div class="form-group">
              <label>Display Date (Khmer / Custom)</label>
              <input name="perm_date_display" id="permDateDisplayInput" class="fluent-input" value="${esc(initDateDisplay)}" />
            </div>
            <div class="form-group full">
              <label>សូមបញ្ជាក់ថា (Opening Statement) <span class="req">*</span></label>
              <textarea name="perm_intro" rows="3" class="fluent-textarea">${esc(initIntro)}</textarea>
            </div>
            <div class="form-group full">
              <label>រោគវិនិច្ឆ័យ (Diagnosis — one item per line)</label>
              <textarea name="perm_diagnosis" rows="3" class="fluent-textarea" placeholder="e.g. Hépatite B chronique...&#10;Hypocortisolisme">${esc(initDiag)}</textarea>
            </div>
            <div class="form-group full">
              <label>ការព្យាបាល / វេជ្ជបញ្ជា (Treatment — one item per line)</label>
              <textarea name="perm_treatment" rows="4" class="fluent-textarea" placeholder="e.g. ESOME 20 mg ចំនួន ២០គ្រាប់...">${esc(initTreatment)}</textarea>
            </div>
            <div class="form-group full">
              <label>យោបល់ (Recommendation / Rest Days)</label>
              <textarea name="perm_opinion" rows="2" class="fluent-textarea">${esc(initOpinion)}</textarea>
            </div>
            <div class="form-group full">
              <label>Closing Statement</label>
              <input name="perm_closing" class="fluent-input" value="${esc(initClosing)}" />
            </div>
            <div class="form-group full">
              <label>Footer Address (auto-remembered for future letters)</label>
              <input name="perm_footer" class="fluent-input" value="${esc(initFooter)}" placeholder="e.g. អាស័យដ្ឋាន: # ០៧៩ ផ្លូវជាតិលេខ ២ សង្កាត់ព្រែកឬស្សី ក្រុងតាខ្មៅ ខេត្តកណ្តាល ទូរស័ព្ទ: ..." />
            </div>
          </div>
        </div>

        <div class="drawer-footer" style="justify-content:space-between; flex-wrap:wrap; gap:8px">
          <div>
            ${onBack ? `<button type="button" id="btnPermBack" class="btn btn-subtle">&larr; Back</button>` : `<button type="button" class="btn btn-subtle" onclick="closeDrawer()">Cancel</button>`}
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap">
            <button type="submit" class="btn btn-outline">Save Draft</button>
            <button type="button" id="btnSaveAndPrintPerm" class="btn btn-primary">&#128424; Save &amp; Print</button>
          </div>
        </div>
      </form>
    `
  );

  bindDoctorComboboxes();
  let latestRecord = { ...existing };

  const dateEl = document.getElementById("permLetterDateInput");
  const dateDispEl = document.getElementById("permDateDisplayInput");
  if (dateEl && dateDispEl) {
    dateEl.addEventListener("change", () => {
      if (dateEl.value) dateDispEl.value = _formatKhmerDate(dateEl.value);
    });
  }

  const backBtn = document.getElementById("btnPermBack");
  if (backBtn && onBack) {
    backBtn.addEventListener("click", () => onBack(latestRecord));
  }

  const savePermLetter = async (doPrint = false) => {
    const fd = new FormData(document.getElementById("permissionLetterForm"));
    const letterData = {
      title: (fd.get("perm_title") || "").trim() || "លិខិតបញ្ជាក់",
      letter_date: (fd.get("perm_date") || "").trim(),
      date_display: (fd.get("perm_date_display") || "").trim(),
      intro_text: (fd.get("perm_intro") || "").trim(),
      diagnosis_text: (fd.get("perm_diagnosis") || "").trim(),
      treatment_text: (fd.get("perm_treatment") || "").trim(),
      opinion_text: (fd.get("perm_opinion") || "").trim(),
      closing_text: (fd.get("perm_closing") || "").trim(),
      footer_text: (fd.get("perm_footer") || "").trim(),
    };
    const docVal = (fd.get("doctor_name") || "").trim();

    if (doPrint && !letterData.intro_text) {
      notify("Please enter the opening statement (សូមបញ្ជាក់ថា) before printing.", "error");
      return;
    }

    try {
      localStorage.setItem(PERMISSION_FOOTER_KEY, letterData.footer_text);
    } catch (_) {}

    try {
      const updated = await api(`/api/appointments/${encodeURIComponent(existing.appointment_id)}`, {
        method: "PUT",
        body: JSON.stringify({
          doctor_name: docVal,
          permission_letter: letterData,
        }),
      });
      latestRecord = updated;
      notify("Permission Letter saved.");
      if (state.screen === "appointments") {
        await renderAppointmentsPage();
      } else if (state.screen === "dashboard") {
        await renderDashboard();
      }
      if (doPrint) {
        printPermissionLetterSlip(updated, letterData, pat);
      }
    } catch (err) {
      notify(err.message, "error");
    }
  };

  document.getElementById("permissionLetterForm").addEventListener("submit", (e) => {
    e.preventDefault();
    savePermLetter(false);
  });
  document.getElementById("btnSaveAndPrintPerm").addEventListener("click", () => savePermLetter(true));
}

async function openGiveMedicineDrawer(existing) {
  if (!existing || !existing.appointment_id) return;
  const selectedPid = existing.patient_id;
  const canPrescribe = state.role === "Doctor" || state.role === "Admin";
  const detail = await api(`/api/patients/${encodeURIComponent(selectedPid)}`).catch(() => ({
    testResults: [],
    medicalReports: [],
  }));

  let medications = Array.isArray(existing.medications) && existing.medications.length
    ? existing.medications.map((m) => ({ ...m }))
    : [];

  const drawerPanel = document.querySelector(".drawer-panel");
  if (drawerPanel) drawerPanel.classList.add("drawer-wide");

  const renderMedsTable = () => {
    if (!medications.length) {
      return canPrescribe
        ? `<div class="muted" style="font-size:12.5px; padding:8px 0">No medicine added yet. Click a quick medicine chip above or use the form below to add medicine for the Nurse to dispense.</div>`
        : `<div class="appt-order-banner" style="margin:6px 0 0">
             <div class="appt-order-label">Waiting for Doctor Approval</div>
             <div class="appt-order-text" style="font-size:12.5px">Doctor has not added/approved medicines for this patient yet. Once the Doctor saves the prescription, you can print and accept it here.</div>
           </div>`;
    }
    return `
      <div class="mini-table-scroll">
      <table class="appt-mini-table med-rx-table">
        <thead>
          <tr>
            <th>#</th>
            <th>Medicine</th>
            <th>Dosage</th>
            <th>Frequency</th>
            <th>Days</th>
            <th>Qty</th>
            <th>Note</th>
            <th>Given</th>
            ${canPrescribe ? `<th></th>` : ""}
          </tr>
        </thead>
        <tbody>
          ${medications
            .map(
              (m, idx) => `
            <tr class="${m.dispensed ? "med-dispensed-row" : ""}">
              <td>${idx + 1}</td>
              <td>
                ${
                  canPrescribe
                    ? `<input class="fluent-input scan-cell med-edit-inp" style="min-width:140px" data-idx="${idx}" data-field="name" value="${esc(m.name || "")}" placeholder="Medicine name" />`
                    : `<strong>${esc(m.name)}</strong>`
                }
              </td>
              <td>
                ${
                  canPrescribe
                    ? `<input class="fluent-input scan-cell med-edit-inp" style="width:68px" data-idx="${idx}" data-field="dosage" value="${esc(m.dosage || "")}" placeholder="1 tab" />`
                    : esc(m.dosage || "—")
                }
              </td>
              <td>
                ${
                  canPrescribe
                    ? `<input class="fluent-input scan-cell med-edit-inp" style="min-width:145px" list="medFreqList" data-idx="${idx}" data-field="frequency" value="${esc(m.frequency || "")}" placeholder="Select or type..." />`
                    : esc(m.frequency || "—")
                }
              </td>
              <td>
                ${
                  canPrescribe
                    ? `<input class="fluent-input scan-cell med-edit-inp" style="width:52px" type="number" min="1" data-idx="${idx}" data-field="days" value="${esc(m.days || "")}" />`
                    : esc(m.days ? `${m.days}d` : "—")
                }
              </td>
              <td>
                ${
                  canPrescribe
                    ? `<input class="fluent-input scan-cell med-edit-inp" style="width:68px" data-idx="${idx}" data-field="qty" value="${esc(m.qty || "")}" placeholder="14 cpr" />`
                    : esc(m.qty || "—")
                }
              </td>
              <td>
                ${
                  canPrescribe
                    ? `<input class="fluent-input scan-cell med-edit-inp" style="min-width:170px" list="khmerMedNotesList" data-idx="${idx}" data-field="notes" value="${esc(m.notes || "")}" placeholder="Enter note..." />`
                    : `<span class="muted">${esc(m.notes || "—")}</span>`
                }
              </td>
              <td style="text-align:center">
                <input type="checkbox" class="med-disp-cb" data-idx="${idx}" ${m.dispensed ? "checked" : ""} title="Mark medicine given to patient" />
              </td>
              ${
                canPrescribe
                  ? `<td><button type="button" class="btn btn-subtle btn-sm med-rm-btn" data-idx="${idx}" title="Remove">&times;</button></td>`
                  : ""
              }
            </tr>`
            )
            .join("")}
        </tbody>
      </table>
      </div>
    `;
  };

  openDrawer(
    canPrescribe
      ? `Doctor Prescribe Medicine (Rx): ${existing.patient_name || existing.patient_id}`
      : `Nurse Dispense Medicine: ${existing.patient_name || existing.patient_id}`,
    `
      <form id="giveMedicineForm" class="drawer-form">
        <div class="appt-summary-strip">
          <span><strong>Patient:</strong> ${esc(existing.patient_name || existing.patient_id)} (${esc(existing.patient_id)})</span>
          <span><strong>Doctor:</strong> ${esc(existing.doctor_name || "Unassigned")}</span>
          <span><strong>Date:</strong> ${esc(existing.appointment_date)}</span>
          ${
            !canPrescribe
              ? medications.length
                ? `<span class="badge badge-Normal">&#10003; Approved by Doctor</span>`
                : `<span class="badge badge-High">&#9203; Waiting for Doctor</span>`
              : `<span class="badge badge-info">5. Give Medicine</span>`
          }
        </div>

        <details class="appt-section appt-collapsible" ${canPrescribe ? "open" : ""}>
          <summary class="appt-section-title appt-collapse-summary">
            <span>
              <span class="appt-collapse-caret">&#9656;</span>
              1. Final Diagnosis &amp; Lab Results Review
            </span>
            <span class="appt-collapse-meta">
              ${existing.diagnosis ? `<span class="badge badge-info">${esc(existing.diagnosis)}</span>` : ""}
              <span class="badge badge-Low">${(detail.testResults || []).length} Lab</span>
              <span class="badge badge-info">${(detail.medicalReports || []).length} Scans</span>
              <span class="muted" style="font-size:11px; font-weight:500; text-transform:none">(Click to expand / collapse)</span>
            </span>
          </summary>
          <div class="appt-collapse-body">
            <div class="form-group">
              <label>Final Diagnosis</label>
              <input name="diagnosis" id="medDiagnosisInput" class="fluent-input" ${canPrescribe ? "" : "readonly"} value="${esc(existing.diagnosis || "")}" placeholder="${canPrescribe ? "Confirmed diagnosis after test results" : "No diagnosis recorded yet"}" />
            </div>
            ${renderApptLabSummaryHtml(detail, existing.appointment_date, existing.appointment_id)}
          </div>
        </details>

        <div class="appt-section">
          <div class="appt-section-title">${canPrescribe ? "2. Doctor Add Medicine (Approve for Nurse)" : "2. Doctor Approved Prescription (Print & Give to Patient)"}</div>
          ${
            canPrescribe
              ? `
                <div class="doc-order-label">Quick-Add Common Medicines (Click to add)</div>
                <div class="doc-chip-grid" id="quickMedChips">
                  ${QUICK_MEDICINES.map(
                    (qm, i) => `<button type="button" class="doc-test-chip" data-qmed-idx="${i}">+ ${esc(qm.name)}</button>`
                  ).join("")}
                </div>

                <div class="med-add-grid" style="margin-top:10px">
                  <div class="form-group">
                    <label>Medicine Name <span class="req">*</span></label>
                    <input id="medNameInput" class="fluent-input" placeholder="e.g. Paracetamol 500mg" />
                  </div>
                  <div class="form-group">
                    <label>Dosage</label>
                    <input id="medDosageInput" class="fluent-input" value="1 tab" placeholder="e.g. 1 tab / 5ml" />
                  </div>
                  <div class="form-group">
                    <label>Frequency</label>
                    <input id="medFreqSelect" list="medFreqList" class="fluent-input" value="${esc(MED_FREQUENCIES[0])}" placeholder="Select or type..." />
                    <datalist id="medFreqList">
                      ${MED_FREQUENCIES.map((f) => `<option value="${esc(f)}"></option>`).join("")}
                    </datalist>
                  </div>
                  <div class="form-group">
                    <label>Days</label>
                    <input id="medDaysInput" type="number" min="1" class="fluent-input" value="5" placeholder="Days" />
                  </div>
                  <div class="form-group">
                    <label>Qty</label>
                    <input id="medQtyInput" type="number" min="1" class="fluent-input" value="15" placeholder="Total Qty" />
                  </div>
                  <div class="form-group">
                    <label>Note</label>
                    <input id="medNotesInput" list="khmerMedNotesList" class="fluent-input" value="" placeholder="Enter note..." />
                    <datalist id="khmerMedNotesList">
                      ${KHMER_MED_NOTE_SUGGESTIONS.map((s) => `<option value="${esc(s)}"></option>`).join("")}
                    </datalist>
                  </div>
                </div>
                <div style="margin-top:8px; display:flex; justify-content:flex-end">
                  <button type="button" id="btnAddMedicineRow" class="btn btn-outline btn-sm">+ Add Medicine to Prescription</button>
                </div>
              `
              : ""
          }

          <div style="margin-top:10px">
            <div class="doc-order-label">Prescription List (<span id="medCountBadge">${medications.length}</span>)</div>
            <div id="medsTableHost">${renderMedsTable()}</div>
          </div>
        </div>

        ${
          canPrescribe
            ? `
              <div class="appt-section">
                <div class="appt-section-title">3. Next Follow-up &amp; Finish</div>
                <div class="form-grid">
                  <div class="form-group">
                    <label>Next Appointment Date</label>
                    <input name="next_appointment_date" type="date" class="fluent-input" value="${esc(existing.next_appointment_date || "")}" />
                  </div>
                  <div class="form-group">
                    <label>Follow-up Notes</label>
                    <input name="next_notes" class="fluent-input" value="${esc(existing.next_notes || "")}" placeholder="e.g. Return in 2 weeks if symptoms persist" />
                  </div>
                </div>
                <label class="perm-item" style="margin-top:8px">
                  <input type="checkbox" name="create_followup" />
                  <span>Auto-create next follow-up appointment at <strong>Register</strong> stage</span>
                </label>
              </div>
            `
            : ""
        }

        <div class="drawer-footer" style="justify-content:space-between; flex-wrap:wrap; gap:8px">
          <div style="display:flex; gap:6px; flex-wrap:wrap">
            <button type="button" class="btn btn-subtle" onclick="closeDrawer()">Cancel</button>
            <button type="button" id="btnPrintRx" class="btn btn-outline" ${!medications.length ? "disabled" : ""}>&#128424; Print Rx</button>
            <button type="button" id="btnPrintMedReqRx" class="btn btn-outline">&#128221; Préscription demandée</button>
            <button type="button" id="btnPrintMedPerm" class="btn btn-outline">&#128196; Permission Letter</button>
          </div>
          <div style="display:flex; gap:8px">
            ${
              canPrescribe
                ? `
                  <button type="submit" class="btn btn-outline">Approve &amp; Save for Nurse</button>
                  <button type="button" id="btnGiveAndFinish" class="btn btn-primary">Give Medicine &amp; Finish &rarr;</button>
                `
                : `
                  <button type="button" id="btnGiveAndFinish" class="btn btn-primary" ${!medications.length ? "disabled" : ""}>&#10003; Accept &amp; Give to Patient &rarr; Finish</button>
                `
            }
          </div>
        </div>
      </form>
    `
  );

  const refreshMedsUi = () => {
    document.getElementById("medsTableHost").innerHTML = renderMedsTable();
    document.getElementById("medCountBadge").textContent = String(medications.length);
    const printBtn = document.getElementById("btnPrintRx");
    if (printBtn) printBtn.disabled = !medications.length;
    if (!canPrescribe) {
      const finBtn = document.getElementById("btnGiveAndFinish");
      if (finBtn) finBtn.disabled = !medications.length;
    }
    document.querySelectorAll("#medsTableHost .med-edit-inp").forEach((el) => {
      const handler = () => {
        const i = Number(el.dataset.idx);
        const f = el.dataset.field;
        if (!medications[i]) return;
        medications[i][f] = el.value;
      };
      el.addEventListener(el.tagName === "SELECT" ? "change" : "input", handler);
    });
    document.querySelectorAll("#medsTableHost .med-disp-cb").forEach((cb) => {
      cb.addEventListener("change", () => {
        const i = Number(cb.dataset.idx);
        if (medications[i]) medications[i].dispensed = cb.checked;
        refreshMedsUi();
      });
    });
    document.querySelectorAll("#medsTableHost .med-rm-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        medications.splice(Number(btn.dataset.idx), 1);
        refreshMedsUi();
      });
    });
  };
  refreshMedsUi();

  document.querySelectorAll("#quickMedChips [data-qmed-idx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tpl = QUICK_MEDICINES[Number(btn.dataset.qmedIdx)];
      if (!tpl) return;
      medications.push({ ...tpl, dispensed: false });
      refreshMedsUi();
    });
  });

  const addMedBtn = document.getElementById("btnAddMedicineRow");
  if (addMedBtn) {
    addMedBtn.addEventListener("click", () => {
      const nameEl = document.getElementById("medNameInput");
      const name = (nameEl.value || "").trim();
      if (!name) {
        notify("Please enter a Medicine Name.", "error");
        nameEl.focus();
        return;
      }
      const freqVal = (document.getElementById("medFreqSelect").value || "").trim();
      medications.push({
        name,
        dosage: (document.getElementById("medDosageInput").value || "").trim(),
        frequency: freqVal,
        days: (document.getElementById("medDaysInput").value || "").trim(),
        qty: (document.getElementById("medQtyInput").value || "").trim(),
        notes: (document.getElementById("medNotesInput").value || "").trim(),
        dispensed: false,
      });
      nameEl.value = "";
      document.getElementById("medNotesInput").value = "";
      refreshMedsUi();
      nameEl.focus();
    });
  }

  document.getElementById("btnPrintRx").addEventListener("click", () => {
    if (!medications.length) {
      notify("No doctor-approved medicines to print yet.", "error");
      return;
    }
    const diag = document.getElementById("medDiagnosisInput")?.value || existing.diagnosis || "";
    printPrescriptionSlip(existing, medications, diag, detail.patient || null);
  });
  document.getElementById("btnPrintMedReqRx").addEventListener("click", () => {
    const diag = document.getElementById("medDiagnosisInput")?.value || existing.diagnosis || "";
    openRequestedPrescriptionDrawer(existing, {
      diagnosis: diag,
      content: existing.requested_rx_body || existing.consultation_notes || existing.ordered_tests || "",
      patient: detail.patient || null,
      onBack: (updated) => openGiveMedicineDrawer(updated || existing),
    });
  });
  document.getElementById("btnPrintMedPerm").addEventListener("click", () => {
    const diag = document.getElementById("medDiagnosisInput")?.value || existing.diagnosis || "";
    openPermissionLetterDrawer(existing, {
      diagnosis: diag,
      medications,
      patient: detail.patient || null,
      onBack: (updated) => openGiveMedicineDrawer(updated || existing),
    });
  });

  const saveMedicine = async (finishVisit = false) => {
    if (!canPrescribe && !medications.length) {
      notify("Waiting for Doctor to add/approve medicine before dispensing.", "error");
      return;
    }
    if (canPrescribe && finishVisit && !medications.length && !confirm("No medicine added yet. Finish this appointment anyway?")) {
      return;
    }
    const fd = new FormData(document.getElementById("giveMedicineForm"));
    const finalMeds = finishVisit
      ? medications.map((m) => ({ ...m, dispensed: true }))
      : medications;
    const payload = canPrescribe
      ? {
          diagnosis: (fd.get("diagnosis") || "").trim(),
          medications: finalMeds,
          next_appointment_date: (fd.get("next_appointment_date") || "").trim(),
          next_notes: (fd.get("next_notes") || "").trim(),
          create_followup: fd.get("create_followup") === "on",
          stage: finishVisit ? "Finish" : "Give Medicine",
        }
      : {
          medications: finalMeds,
          stage: "Finish",
        };
    try {
      const res = await api(`/api/appointments/${encodeURIComponent(existing.appointment_id)}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      notify(
        res.followup_created
          ? `Medicine given & finished! Follow-up ${res.followup_created} registered.`
          : finishVisit
          ? `Accepted & medicine given to ${existing.patient_name || existing.patient_id}.`
          : `Prescription approved & saved for Nurse (${finalMeds.length} medicine(s)).`
      );
      closeDrawer();
      if (state.screen === "appointments") {
        await renderAppointmentsPage();
      } else if (state.screen === "dashboard") {
        await renderDashboard();
      } else {
        navigate("appointments");
      }
    } catch (err) {
      notify(err.message, "error");
    }
  };

  document.getElementById("giveMedicineForm").addEventListener("submit", (e) => {
    e.preventDefault();
    saveMedicine(false);
  });
  document.getElementById("btnGiveAndFinish").addEventListener("click", () => saveMedicine(true));
}

// ============================================================================
// 2C. DOCTOR DISCUSS RESULT DRAWER (Patient Returns After Test to Discuss Problem)
// ============================================================================
// Builds an automatic doctor-facing summary of the results received for one appointment.
function buildAppointmentResultSummary(detail, appt) {
  const allResults = detail?.testResults || [];
  const reports = (detail?.medicalReports || []).filter((r) => r.appointment_id === appt.appointment_id);
  const current = allResults.filter((r) => r.appointment_id === appt.appointment_id);
  const fmtVal = (r) =>
    r.result_value !== null && r.result_value !== undefined
      ? `${r.result_value}${r.unit ? ` ${r.unit}` : ""}`
      : r.qualitative_value || "—";

  const rows = current.map((r) => {
    const key = String(r.test_name || "").trim().toLowerCase();
    const prev = allResults.find(
      (x) => x.appointment_id !== appt.appointment_id && String(x.test_name || "").trim().toLowerCase() === key
    );
    let trend = "";
    if (prev && r.result_value != null && prev.result_value != null) {
      const diff = Number((r.result_value - prev.result_value).toFixed(2));
      const arrow = diff > 0 ? "↑" : diff < 0 ? "↓" : "→";
      trend = diff === 0 ? "unchanged vs previous" : `${arrow} ${diff > 0 ? "+" : ""}${diff} vs previous (${fmtVal(prev)}, ${prev.test_date})`;
    } else if (prev) {
      trend = `previous: ${fmtVal(prev)} (${prev.test_date})`;
    }
    let dev = "";
    if (r.result_value != null && r.status !== "Normal") {
      if (r.normal_max != null && r.result_value > r.normal_max) dev = `above max ${r.normal_max}`;
      else if (r.normal_min != null && r.result_value < r.normal_min) dev = `below min ${r.normal_min}`;
    }
    return { r, prev, trend, dev, abnormal: r.status && r.status !== "Normal" };
  });

  const abnormal = rows.filter((x) => x.abnormal);
  const critical = abnormal.filter((x) => x.r.status === "Critical");
  const normalCount = rows.length - abnormal.length;

  const lines = [];
  if (!rows.length && !reports.length) {
    lines.push("No lab results or scans received for this visit yet.");
  } else {
    lines.push(
      `Results reviewed: ${rows.length} lab test(s) (${normalCount} normal, ${abnormal.length} abnormal${critical.length ? `, ${critical.length} critical` : ""})` +
        (reports.length ? `, ${reports.length} scan/report(s).` : ".")
    );
    abnormal.forEach((x) => {
      lines.push(
        `- ${x.r.test_name}: ${fmtVal(x.r)} [${x.r.status}${x.dev ? `, ${x.dev}` : ""}]${x.trend ? ` — ${x.trend}` : ""}`
      );
    });
    if (!abnormal.length && rows.length) lines.push("All lab values are within reference range.");
    if (detail?.patient?.chronic_condition) {
      lines.push(`Context: known chronic condition — ${detail.patient.chronic_condition}.`);
    }
  }
  const text = lines.join("\n");

  const tone = critical.length ? "Critical" : abnormal.length ? "High" : "Normal";
  const headline = !rows.length && !reports.length
    ? "No results received yet"
    : critical.length
    ? `${critical.length} critical finding${critical.length > 1 ? "s" : ""} need attention`
    : abnormal.length
    ? `${abnormal.length} abnormal finding${abnormal.length > 1 ? "s" : ""} to review`
    : "All results normal";

  const abnormalHtml = abnormal.length
    ? `<div class="overview-problem-list" style="margin-top:8px">${abnormal
        .map(
          (x) => `
        <div class="overview-problem-item is-abnormal">
          <div>
            <strong>${esc(x.r.test_name)}</strong>: <strong>${esc(fmtVal(x.r))}</strong>
            <div class="muted" style="font-size:11.5px">
              ${x.dev ? `${esc(x.dev)}` : ""}${x.dev && x.trend ? " · " : ""}${esc(x.trend)}
            </div>
          </div>
          ${renderStatusBadge(x.r.status)}
        </div>`
        )
        .join("")}</div>`
    : rows.length
    ? `<div class="overview-callout is-clear" style="margin-top:8px">&#10003; All lab values are within reference range.</div>`
    : "";

  const html = `
    <div class="appt-section" style="border-left:4px solid ${tone === "Normal" ? "#107C10" : tone === "Critical" ? "#8B0000" : "#D13438"}">
      <div class="appt-section-title" style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap">
        <span>Result Summary</span>
        <span class="badge badge-${tone}">${esc(headline)}</span>
      </div>
      <div style="font-size:13px">
        <strong>${rows.length}</strong> lab test(s) · <strong>${normalCount}</strong> normal ·
        <strong>${abnormal.length}</strong> abnormal · <strong>${reports.length}</strong> scan/report(s)
      </div>
      ${abnormalHtml}
      ${detail?.patient?.chronic_condition ? `<div class="muted" style="font-size:12px; margin-top:8px">Chronic condition: <strong>${esc(detail.patient.chronic_condition)}</strong></div>` : ""}
      ${rows.length || reports.length ? `<div style="margin-top:10px"><button type="button" class="btn btn-outline btn-sm" id="btnInsertResultSummary">Insert summary into discussion notes</button></div>` : ""}
    </div>
  `;
  return { html, text };
}

async function openDiscussResultDrawer(existing) {
  if (!existing || !existing.appointment_id) return;
  const selectedPid = existing.patient_id;
  const detail = await api(`/api/patients/${encodeURIComponent(selectedPid)}`).catch(() => ({
    testResults: [],
    medicalReports: [],
  }));

  const results = detail.testResults || [];
  const criticalCnt = results.filter((r) => r.status === "Critical").length;
  const highLowCnt = results.filter((r) => r.status === "High" || r.status === "Low").length;

  const resultSummary = buildAppointmentResultSummary(detail, existing);

  const drawerPanel = document.querySelector(".drawer-panel");
  if (drawerPanel) drawerPanel.classList.add("drawer-wide");

  openDrawer(
    `Discuss Test Results: ${existing.patient_name || existing.patient_id} (${existing.appointment_id})`,
    `
      <form id="discussResultForm" class="drawer-form">
        <div class="appt-summary-strip">
          <span><strong>Patient:</strong> ${esc(existing.patient_name || existing.patient_id)} (${esc(existing.patient_id)})</span>
          <span><strong>Doctor:</strong> ${esc(existing.doctor_name || "Unassigned")}</span>
          <span><strong>Chief Complaint:</strong> ${esc(existing.chief_complaint || "—")}</span>
          ${
            criticalCnt
              ? `<span class="badge badge-Critical">${criticalCnt} Critical</span>`
              : highLowCnt
              ? `<span class="badge badge-High">${highLowCnt} Abnormal</span>`
              : `<span class="badge badge-Normal">All Normal</span>`
          }
        </div>

        ${resultSummary.html}

        <div class="appt-section">
          <div class="appt-section-title">1. Completed Lab &amp; Imaging Results</div>
          ${renderApptLabSummaryHtml(detail, existing.appointment_date, existing.appointment_id)}
        </div>

        <div class="appt-section">
          <div class="appt-section-title">2. Post-Test Discussion &amp; Problem Assessment</div>
          <div class="form-group">
            <label>Confirmed Diagnosis / Clinical Impression</label>
            <input name="diagnosis" class="fluent-input" value="${esc(existing.diagnosis || "")}" placeholder="Diagnosis after reviewing test results" />
          </div>
          <div class="form-group" style="margin-top:8px">
            <label>Discussion with Patient / Problem &amp; Advice Notes</label>
            <textarea name="consultation_notes" rows="3" class="fluent-textarea" placeholder="Explain lab/scan findings, patient questions, lifestyle advice, or treatment plan...">${esc(existing.consultation_notes || "")}</textarea>
          </div>
        </div>

        <div class="appt-section">
          <div class="appt-section-title">3. Follow-up (Optional if Finishing Without Medicine)</div>
          <div class="form-grid">
            <div class="form-group">
              <label>Next Appointment Date</label>
              <input name="next_appointment_date" type="date" class="fluent-input" value="${esc(existing.next_appointment_date || "")}" />
            </div>
            <div class="form-group">
              <label>Follow-up Notes</label>
              <input name="next_notes" class="fluent-input" value="${esc(existing.next_notes || "")}" placeholder="e.g. Recheck in 3 months" />
            </div>
          </div>
          <label class="perm-item" style="margin-top:8px">
            <input type="checkbox" name="create_followup" />
            <span>Auto-create next follow-up appointment at <strong>Register</strong> stage</span>
          </label>
        </div>

        <div class="drawer-footer" style="justify-content:space-between; flex-wrap:wrap; gap:8px">
          <div style="display:flex; gap:6px; flex-wrap:wrap">
            <button type="button" class="btn btn-subtle" onclick="closeDrawer()">Cancel</button>
            <button type="button" id="btnPrintDiscussReqRx" class="btn btn-outline">&#128221; Préscription demandée</button>
            <button type="button" id="btnPrintDiscussPerm" class="btn btn-outline">&#128196; Permission Letter</button>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap">
            <button type="submit" class="btn btn-outline">Save Discussion</button>
            <button type="button" id="btnDiscussFinishOnly" class="btn btn-outline">&#10003; Finish (No Medicine)</button>
            <button type="button" id="btnDiscussToMedicine" class="btn btn-primary">Prescribe &rarr; Give Medicine</button>
          </div>
        </div>
      </form>
    `
  );

  const saveDiscussion = async (targetStage) => {
    const fd = new FormData(document.getElementById("discussResultForm"));
    const payload = {
      diagnosis: (fd.get("diagnosis") || "").trim(),
      consultation_notes: (fd.get("consultation_notes") || "").trim(),
      next_appointment_date: (fd.get("next_appointment_date") || "").trim(),
      next_notes: (fd.get("next_notes") || "").trim(),
      create_followup: fd.get("create_followup") === "on",
      stage: targetStage,
    };
    try {
      const res = await api(`/api/appointments/${encodeURIComponent(existing.appointment_id)}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      notify(
        res.followup_created
          ? `Discussion saved (${targetStage}) & follow-up ${res.followup_created} registered.`
          : `Discussion saved → moved to '${targetStage}'.`
      );
      closeDrawer();
      if (state.screen === "appointments") {
        await renderAppointmentsPage();
      } else if (state.screen === "dashboard") {
        await renderDashboard();
      } else {
        navigate("appointments");
      }
    } catch (err) {
      notify(err.message, "error");
    }
  };

  document.getElementById("discussResultForm").addEventListener("submit", (e) => {
    e.preventDefault();
    saveDiscussion(existing.stage || "Discuss Result");
  });
  const insertSummaryBtn = document.getElementById("btnInsertResultSummary");
  if (insertSummaryBtn) {
    insertSummaryBtn.addEventListener("click", () => {
      const ta = document.querySelector("#discussResultForm textarea[name='consultation_notes']");
      if (!ta) return;
      const marker = "Results reviewed:";
      if (ta.value.includes(marker)) {
        notify("Result summary is already in the notes.", "info");
        return;
      }
      ta.value = `${resultSummary.text}${ta.value.trim() ? `\n\n${ta.value.trim()}` : ""}`;
      notify("Result summary added to discussion notes.");
    });
  }
  document.getElementById("btnPrintDiscussReqRx").addEventListener("click", () => {
    const fd = new FormData(document.getElementById("discussResultForm"));
    openRequestedPrescriptionDrawer(existing, {
      diagnosis: (fd.get("diagnosis") || "").trim() || existing.diagnosis || "",
      content: existing.requested_rx_body || (fd.get("consultation_notes") || "").trim() || existing.consultation_notes || "",
      patient: detail.patient || null,
      onBack: (updated) => openDiscussResultDrawer(updated || existing),
    });
  });
  document.getElementById("btnPrintDiscussPerm").addEventListener("click", () => {
    const fd = new FormData(document.getElementById("discussResultForm"));
    openPermissionLetterDrawer(existing, {
      diagnosis: (fd.get("diagnosis") || "").trim() || existing.diagnosis || "",
      patient: detail.patient || null,
      onBack: (updated) => openDiscussResultDrawer(updated || existing),
    });
  });
  document.getElementById("btnDiscussFinishOnly").addEventListener("click", () => saveDiscussion("Finish"));
  document.getElementById("btnDiscussToMedicine").addEventListener("click", () => saveDiscussion("Give Medicine"));
}

// ============================================================================
// 2D. COMPLETED VISIT REPORT DRAWER & PRINTABLE SUMMARY (AFTER FINISH)
// ============================================================================
function printVisitReport(appt, detail) {
  const win = window.open("", "_blank", "width=820,height=720");
  if (!win) {
    notify("Popup blocked — please allow popups to print visit report.", "error");
    return;
  }
  const meds = Array.isArray(appt.medications) ? appt.medications : [];
  const displayResults = (detail?.testResults || []).filter((r) => appt.appointment_id && r.appointment_id === appt.appointment_id);

  const medRows = meds.length
    ? meds
        .map(
          (m, i) => `<tr>
            <td>${i + 1}</td>
            <td><strong>${esc(m.name)}</strong>${m.notes ? `<div style="font-size:11px;color:#555">${esc(m.notes)}</div>` : ""}</td>
            <td>${esc(m.dosage || "—")}</td>
            <td>${esc(m.frequency || "—")}</td>
            <td>${esc(m.days ? `${m.days}d` : "—")}</td>
            <td>${esc(m.qty || "—")}</td>
          </tr>`
        )
        .join("")
    : `<tr><td colspan="6">${esc(appt.prescription || "No medications prescribed.")}</td></tr>`;

  const labRows = displayResults.length
    ? displayResults
        .map((r) => {
          const val = r.result_value !== null && r.result_value !== undefined ? `${r.result_value} ${esc(r.unit || "")}` : esc(r.qualitative_value || "—");
          const rng = r.normal_min !== null && r.normal_max !== null ? `${r.normal_min} – ${r.normal_max}` : "—";
          return `<tr><td><strong>${esc(r.test_name)}</strong></td><td>${val}</td><td>${rng}</td><td>${esc(r.test_date || "")}</td><td><strong>${esc(r.status)}</strong></td></tr>`;
        })
        .join("")
    : `<tr><td colspan="5">No lab test results for this visit.</td></tr>`;

  const bodyHtml = `
    <div class="meta">
      <div><strong>Patient:</strong> ${esc(appt.patient_name || appt.patient_id)} (${esc(appt.patient_id)})</div>
      <div><strong>Doctor:</strong> ${esc(appt.doctor_name || "—")}</div>
      <div><strong>Chief Complaint:</strong> ${esc(appt.chief_complaint || "—")}</div>
      <div><strong>Vitals:</strong> ${esc(appt.vitals || "—")}</div>
      <div><strong>Diagnosis:</strong> ${esc(appt.diagnosis || "—")}</div>
      <div><strong>Next Follow-up:</strong> ${esc(appt.next_appointment_date || "As needed")}</div>
    </div>
    ${appt.consultation_notes ? `<h3>Consultation &amp; Discussion Notes</h3><div style="font-size:13px">${esc(appt.consultation_notes)}</div>` : ""}
    <h3>Lab Test Results</h3>
    <table><thead><tr><th>Test</th><th>Value</th><th>Range</th><th>Date</th><th>Status</th></tr></thead><tbody>${labRows}</tbody></table>
    <h3>Prescribed Medicine (Rx)</h3>
    <table><thead><tr><th>#</th><th>Medicine</th><th>Dosage</th><th>Frequency</th><th>Days</th><th>Qty</th></tr></thead><tbody>${medRows}</tbody></table>
    <div class="sig">
      <div></div>
      <div>Doctor Signature: _______________________</div>
    </div>`;

  const shareText = [
    `Visit Report — ${appt.patient_name || appt.patient_id || "—"} (${appt.patient_id || "—"})`,
    `Date: ${appt.appointment_date || "—"}${appt.doctor_name ? ` | Doctor: ${fmtDoctor(appt.doctor_name)}` : ""}`,
    appt.diagnosis ? `Diagnosis: ${appt.diagnosis}` : "",
    displayResults.length
      ? "Lab Results:\n" +
        displayResults
          .map((r) => {
            const val = r.result_value !== null && r.result_value !== undefined ? `${r.result_value} ${r.unit || ""}` : r.qualitative_value || "—";
            return `- ${r.test_name}: ${val} [${r.status}]`;
          })
          .join("\n")
      : "",
    meds.length
      ? "Prescription:\n" + meds.map((m, i) => `${i + 1}. ${m.name} ${m.dosage || ""} (${m.frequency || ""})`).join("\n")
      : appt.prescription
      ? `Prescription: ${appt.prescription}`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  win.document.write(buildBrandedPrintHtml(appt, { bodyHtml, shareText, reportType: "visit_report" }));
  win.document.close();
}

async function openVisitReportDrawer(existing) {
  if (!existing || !existing.appointment_id) return;
  const detail = await api(`/api/patients/${encodeURIComponent(existing.patient_id)}`).catch(() => ({
    testResults: [],
    medicalReports: [],
  }));
  const meds = Array.isArray(existing.medications) ? existing.medications : [];

  const drawerPanel = document.querySelector(".drawer-panel");
  if (drawerPanel) drawerPanel.classList.add("drawer-wide");

  openDrawer(
    `Visit Report: ${existing.patient_name || existing.patient_id} (${existing.appointment_id})`,
    `
      <div class="drawer-form">
        <div class="appt-summary-strip">
          <span><strong>Patient:</strong> ${esc(existing.patient_name || existing.patient_id)} (${esc(existing.patient_id)})</span>
          <span><strong>Doctor:</strong> ${esc(existing.doctor_name || "—")}</span>
          <span><strong>Date:</strong> ${esc(existing.appointment_date)} ${esc(existing.appointment_time || "")}</span>
          <span class="badge badge-Normal">&#10003; Finished</span>
        </div>

        <div class="appt-section">
          <div class="appt-section-title">Clinical Summary</div>
          <div class="form-grid">
            <div><span class="muted">Chief Complaint:</span> <strong>${esc(existing.chief_complaint || "—")}</strong></div>
            <div><span class="muted">Vitals:</span> <strong>${esc(existing.vitals || "—")}</strong></div>
            <div><span class="muted">Diagnosis:</span> <strong>${esc(existing.diagnosis || "—")}</strong></div>
            <div><span class="muted">Next Follow-up:</span> <strong>${esc(existing.next_appointment_date || "—")}</strong></div>
          </div>
          ${existing.consultation_notes ? `<div style="margin-top:8px; font-size:13px"><span class="muted">Consultation Notes:</span> ${esc(existing.consultation_notes)}</div>` : ""}
        </div>

        <div class="appt-section">
          <div class="appt-section-title">Prescribed Medicine (${meds.length})</div>
          ${
            meds.length
              ? `<div class="mini-table-scroll"><table class="appt-mini-table">
                  <thead><tr><th>#</th><th>Medicine</th><th>Dosage</th><th>Frequency</th><th>Days</th><th>Qty</th></tr></thead>
                  <tbody>${meds.map((m, i) => `<tr><td>${i + 1}</td><td><strong>${esc(m.name)}</strong></td><td>${esc(m.dosage || "—")}</td><td>${esc(m.frequency || "—")}</td><td>${esc(m.days ? `${m.days}d` : "—")}</td><td>${esc(m.qty || "—")}</td></tr>`).join("")}</tbody>
                </table></div>`
              : `<div class="muted" style="font-size:12.5px">${esc(existing.prescription || "No medications prescribed for this visit.")}</div>`
          }
        </div>

        <details class="appt-section appt-collapsible" open>
          <summary class="appt-section-title appt-collapse-summary">
            <span><span class="appt-collapse-caret">&#9656;</span>Lab &amp; Imaging Results</span>
            <span class="appt-collapse-meta">
              <span class="badge badge-Low">${(detail.testResults || []).length} Lab</span>
              <span class="badge badge-info">${(detail.medicalReports || []).length} Scans</span>
            </span>
          </summary>
          ${renderApptLabSummaryHtml(detail, existing.appointment_date, existing.appointment_id)}
        </details>

        <div class="drawer-footer" style="justify-content:space-between; flex-wrap:wrap; gap:8px">
          <button type="button" class="btn btn-subtle" onclick="closeDrawer()">Close</button>
          <div style="display:flex; gap:8px; flex-wrap:wrap">
            <button type="button" class="btn btn-outline" onclick="closeDrawer(); navigate('patient-detail',{patientId:'${esc(existing.patient_id)}'})">Open Patient Timeline</button>
            ${meds.length ? `<button type="button" id="btnPrintCompletedOrdonnance" class="btn btn-outline">&#128138; Print Ordonnance</button>` : ""}
            <button type="button" id="btnPrintCompletedReqRx" class="btn btn-outline">&#128221; Préscription demandée</button>
            <button type="button" id="btnPrintCompletedPerm" class="btn btn-outline">&#128196; Permission Letter</button>
            <button type="button" id="btnPrintVisitReport" class="btn btn-primary">&#128424; Print Visit Report</button>
          </div>
        </div>
      </div>
    `
  );

  const ordBtn = document.getElementById("btnPrintCompletedOrdonnance");
  if (ordBtn) {
    ordBtn.addEventListener("click", () => {
      printPrescriptionSlip(existing, meds, existing.diagnosis || "", detail.patient || null);
    });
  }
  document.getElementById("btnPrintCompletedReqRx").addEventListener("click", () => {
    openRequestedPrescriptionDrawer(existing, {
      diagnosis: existing.diagnosis || "",
      content: existing.requested_rx_body || existing.consultation_notes || existing.ordered_tests || "",
      patient: detail.patient || null,
      onBack: (updated) => openVisitReportDrawer(updated || existing),
    });
  });
  document.getElementById("btnPrintCompletedPerm").addEventListener("click", () => {
    openPermissionLetterDrawer(existing, {
      diagnosis: existing.diagnosis || "",
      medications: meds,
      patient: detail.patient || null,
      onBack: (updated) => openVisitReportDrawer(updated || existing),
    });
  });
  document.getElementById("btnPrintVisitReport").addEventListener("click", () => {
    printVisitReport(existing, detail);
  });
}

// ============================================================================
// 2. LAB / TESTING DRAWER (STEP 4: TEST — Blood Tests & Scans / X-Ray)
// ============================================================================
async function openAppointmentTestingDrawer(existing) {
  if (!existing || !existing.appointment_id) return;
  const selectedPid = existing.patient_id;
  const detail = await api(`/api/patients/${encodeURIComponent(selectedPid)}`).catch(() => ({
    testResults: [],
    medicalReports: [],
  }));
  let labOrders = parseInitialTestOrders(existing);

  const drawerPanel = document.querySelector(".drawer-panel");
  if (drawerPanel) drawerPanel.classList.add("drawer-wide");

  const renderLabChecklist = () => {
    if (!labOrders.length) {
      return `<div class="muted" style="font-size:12.5px">No structured tests ordered by doctor yet — record blood tests or scans below.</div>`;
    }
    const doneCnt = labOrders.filter((o) => o.status === "Done").length;
    return `
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px">
        <span class="appt-order-label" style="margin:0">Doctor's Ordered Tests Checklist</span>
        <span class="badge ${doneCnt === labOrders.length ? "badge-Normal" : "badge-Low"}">${doneCnt} / ${labOrders.length} Done</span>
      </div>
      <div class="test-order-list">
        ${labOrders
          .map(
            (o, idx) => `
          <label class="test-order-item ${o.status === "Done" ? "is-done" : ""}">
            <input type="checkbox" class="lab-check-cb" data-idx="${idx}" ${o.status === "Done" ? "checked" : ""} />
            <span class="test-order-name">${esc(o.name)}</span>
            <span class="badge ${o.type === "Imaging / Scan" ? "badge-info" : "badge-Low"}">${esc(o.type)}</span>
            ${o.notes ? `<span class="muted" style="font-size:11.5px">· ${esc(o.notes)}</span>` : ""}
            <span class="badge ${o.status === "Done" ? "badge-Normal" : "badge-High"}" style="margin-left:auto">${esc(o.status)}</span>
          </label>`
          )
          .join("")}
      </div>
    `;
  };

  openDrawer(
    `Lab & Testing: ${existing.patient_name || existing.patient_id} (${existing.appointment_id})`,
    `
      <form id="apptTestingForm" class="drawer-form">
        <div class="appt-summary-strip">
          <span><strong>Patient:</strong> ${esc(existing.patient_name || existing.patient_id)} (${esc(existing.patient_id)})</span>
          <span><strong>Doctor:</strong> ${esc(existing.doctor_name || "Unassigned")}</span>
          <span><strong>Date:</strong> ${esc(existing.appointment_date)} ${esc(existing.appointment_time || "")}</span>
          <span class="badge badge-Low">4. Test</span>
        </div>

        <div class="appt-order-banner">
          <div id="labOrderChecklistHost">${renderLabChecklist()}</div>
          ${existing.diagnosis ? `<div class="muted" style="font-size:12px; margin-top:6px"><strong>Diagnosis:</strong> ${esc(existing.diagnosis)}</div>` : ""}
        </div>

        <div class="appt-section">
          <div class="appt-section-title" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px">
            <span>Record Test Results &amp; Scans</span>
            <span style="display:inline-flex; gap:6px; flex-wrap:wrap">
              ${state.caps.canAutoReadResults ? `<button type="button" class="btn btn-primary btn-sm" id="btnTestAutoRead">&#128247; Auto-Read Lab Image</button>` : ""}
              ${state.caps.canWriteResults ? `<button type="button" class="btn btn-outline btn-sm" id="btnTestAddBlood">+ Add Blood Test</button>` : ""}
              ${state.caps.canWriteReports ? `<button type="button" class="btn btn-outline btn-sm" id="btnTestUploadScan">+ Upload Scan / X-Ray</button>` : ""}
            </span>
          </div>
          ${renderApptLabSummaryHtml(detail, existing.appointment_date, existing.appointment_id)}
        </div>

        <div class="appt-section">
          <div class="appt-section-title">Lab / Testing Summary Notes</div>
          <div class="form-group">
            <input name="ordered_tests" class="fluent-input" value="${esc(existing.ordered_tests || "")}" placeholder="Update ordered tests or lab summary notes..." />
          </div>
        </div>

        <div class="drawer-footer" style="justify-content:space-between; flex-wrap:wrap; gap:8px">
          <div style="display:flex; gap:8px; flex-wrap:wrap">
            <button type="button" class="btn btn-subtle" onclick="closeDrawer()">Cancel</button>
            <button type="button" id="btnPrintLabOrderInTesting" class="btn btn-outline">&#128424; Print Lab Order</button>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap">
            ${state.caps.canWriteAppointments ? `<button type="submit" class="btn btn-outline">Save</button>` : ""}
            ${state.caps.canWriteAppointments && existing.stage !== "Waiting Result" ? `<button type="button" id="btnSendHomeWaitResult" class="btn btn-outline" title="Patient goes home to wait for lab result">&#127968; Send Home (Wait Result)</button>` : ""}
            ${state.caps.canWriteAppointments ? `<button type="button" id="btnResultToDiscuss" class="btn btn-primary">Result Ready &rarr; Discuss Result</button>` : ""}
            ${state.caps.canWriteAppointments ? `<button type="button" id="btnCompleteTesting" class="btn btn-outline">Direct &rarr; Give Medicine</button>` : ""}
          </div>
        </div>
      </form>
    `
  );

  const bindLabCheckboxes = () => {
    document.querySelectorAll("#labOrderChecklistHost .lab-check-cb").forEach((cb) => {
      cb.addEventListener("change", () => {
        const idx = Number(cb.dataset.idx);
        if (labOrders[idx]) {
          labOrders[idx].status = cb.checked ? "Done" : "Pending";
          document.getElementById("labOrderChecklistHost").innerHTML = renderLabChecklist();
          bindLabCheckboxes();
        }
      });
    });
  };
  bindLabCheckboxes();

  const launchSubTool = (fn) => {
    state.returnToApptTesting = { ...existing, test_orders: labOrders };
    fn();
  };
  const btnAuto = document.getElementById("btnTestAutoRead");
  if (btnAuto) btnAuto.addEventListener("click", () => launchSubTool(() => openAutoScanResultDrawer(selectedPid, existing.appointment_id)));
  const btnBlood = document.getElementById("btnTestAddBlood");
  if (btnBlood) btnBlood.addEventListener("click", () => launchSubTool(() => openResultModal(null, selectedPid, existing.appointment_id)));
  const btnScan = document.getElementById("btnTestUploadScan");
  if (btnScan) btnScan.addEventListener("click", () => launchSubTool(() => openUploadReportModal(selectedPid, existing.appointment_id)));

  const saveTesting = async (targetStage = null) => {
    const fd = new FormData(document.getElementById("apptTestingForm"));
    const markAllDone = targetStage === "Discuss Result" || targetStage === "Give Medicine";
    const finalOrders = markAllDone
      ? labOrders.map((o) => ({ ...o, status: "Done" }))
      : labOrders;
    const nextStage = targetStage || existing.stage || "Test";
    const payload = {
      ordered_tests: (fd.get("ordered_tests") || "").trim() || finalOrders.map((o) => o.name).join(", "),
      test_orders: finalOrders,
      stage: nextStage,
    };
    try {
      await api(`/api/appointments/${encodeURIComponent(existing.appointment_id)}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      notify(
        nextStage === "Waiting Result"
          ? `${existing.patient_name || existing.patient_id} sent home to wait for test results.`
          : nextStage === "Discuss Result"
          ? `Results ready for ${existing.patient_name || existing.patient_id} → sent to Doctor (Discuss Result).`
          : nextStage === "Give Medicine"
          ? `Testing completed for ${existing.patient_name || existing.patient_id} → sent to Give Medicine.`
          : "Testing checklist saved."
      );
      closeDrawer();
      if (state.screen === "appointments") {
        await renderAppointmentsPage();
      } else if (state.screen === "dashboard") {
        await renderDashboard();
      } else {
        navigate("appointments");
      }
    } catch (err) {
      notify(err.message, "error");
    }
  };

  document.getElementById("btnPrintLabOrderInTesting").addEventListener("click", () => {
    printLabOrderSlip(existing, labOrders, existing.diagnosis || "", existing.consultation_notes || "");
  });
  document.getElementById("apptTestingForm").addEventListener("submit", (e) => {
    e.preventDefault();
    saveTesting(null);
  });
  const btnWaitHome = document.getElementById("btnSendHomeWaitResult");
  if (btnWaitHome) btnWaitHome.addEventListener("click", () => saveTesting("Waiting Result"));
  const btnToDiscuss = document.getElementById("btnResultToDiscuss");
  if (btnToDiscuss) btnToDiscuss.addEventListener("click", () => saveTesting("Discuss Result"));
  const btnComplete = document.getElementById("btnCompleteTesting");
  if (btnComplete) btnComplete.addEventListener("click", () => saveTesting("Give Medicine"));
}

// ============================================================================
// 3. DOCTOR CHECKUP DRAWER: Meet Doctor -> Consultant -> Test -> Give Medicine -> Finish
// ============================================================================
async function openDoctorCheckupDrawer(existing) {
  if (!existing || !existing.appointment_id) {
    return openRegisterAppointmentDrawer(null);
  }
  let currentStage = existing.stage === "Register" ? "Meet Doctor" : (existing.stage || "Meet Doctor");
  const selectedPid = existing.patient_id;
  const [detail, catalog, doctors] = await Promise.all([
    api(`/api/patients/${encodeURIComponent(selectedPid)}`).catch(() => ({
      testResults: [],
      medicalReports: [],
    })),
    state.catalog?.length ? Promise.resolve(state.catalog) : api("/api/catalog").catch(() => []),
    api("/api/doctors").catch(() => []),
  ]);
  const doctorOptions = doctors.map((d) => d.full_name).filter(Boolean);
  if (existing.doctor_name && !doctorOptions.includes(existing.doctor_name)) {
    doctorOptions.unshift(existing.doctor_name);
  }
  let testOrders = parseInitialTestOrders(existing);

  const drawerPanel = document.querySelector(".drawer-panel");
  if (drawerPanel) drawerPanel.classList.add("drawer-wide");

  const hasOrder = (name) => testOrders.some((o) => o.name.toLowerCase() === name.toLowerCase());

  const renderOrderBuilderHtml = () => `
    <div class="doc-order-group">
      <div class="doc-order-label">Blood / Lab Tests (Click to check/order)</div>
      <div class="doc-chip-grid">
        ${QUICK_BLOOD_TESTS.map(
          (t) => `<button type="button" class="doc-test-chip ${hasOrder(t) ? "selected" : ""}" data-quick-test="${esc(t)}" data-quick-type="Blood Test">${hasOrder(t) ? "&#10003; " : "+ "}${esc(t)}</button>`
        ).join("")}
      </div>
    </div>
    <div class="doc-order-group" style="margin-top:8px">
      <div class="doc-order-label">Imaging &amp; Non-Blood Scans</div>
      <div class="doc-chip-grid">
        ${QUICK_IMAGING_TESTS.map(
          (t) => `<button type="button" class="doc-test-chip scan ${hasOrder(t) ? "selected" : ""}" data-quick-test="${esc(t)}" data-quick-type="Imaging / Scan">${hasOrder(t) ? "&#10003; " : "+ "}${esc(t)}</button>`
        ).join("")}
      </div>
    </div>
    <div class="doc-custom-order-row" style="margin-top:8px">
      <select id="docCatalogTestSelect" class="fluent-select" style="flex:1; min-width:160px">
        <option value="">-- Add specific test from catalog --</option>
        ${catalog.map((c) => `<option value="${esc(c.test_name)}">${esc(c.test_name)} (${esc(c.category || "Lab")})</option>`).join("")}
      </select>
      <input id="docCustomTestInput" class="fluent-input" style="flex:1; min-width:150px" placeholder="Or type custom test..." />
      <select id="docCustomTestType" class="fluent-select" style="width:140px">
        <option value="Blood Test">Blood Test</option>
        <option value="Imaging / Scan">Imaging / Scan</option>
      </select>
      <button type="button" id="btnAddDocTestOrder" class="btn btn-outline btn-sm">+ Add</button>
    </div>
    <div class="test-order-list" style="margin-top:8px">
      ${
        testOrders.length
          ? testOrders
              .map(
                (o, idx) => `
              <div class="test-order-item ${o.status === "Done" ? "is-done" : ""}">
                <span class="test-order-name">${esc(o.name)}</span>
                <span class="badge ${o.type === "Imaging / Scan" ? "badge-info" : "badge-Low"}">${esc(o.type)}</span>
                <span class="badge ${o.status === "Done" ? "badge-Normal" : "badge-High"}">${esc(o.status)}</span>
                <input type="text" class="fluent-input doc-order-note-input" data-note-idx="${idx}" value="${esc(o.notes || "")}" placeholder="Optional note (e.g. Fasting)" />
                <button type="button" class="btn btn-subtle btn-sm doc-order-rm" data-rm-idx="${idx}" title="Remove">&times;</button>
              </div>`
              )
              .join("")
          : `<div class="muted" style="font-size:12px">No tests ordered yet. Click any test above to add to this patient's test order.</div>`
      }
    </div>
  `;

  const activeWfNames = getActiveWorkflowStages().map((s) => s.stage_name);

  const renderStepperHtml = (stage) => {
    const curIdx = Math.max(0, activeWfNames.indexOf(stage));
    return `
      <div class="appt-stepper" id="apptStepper" style="--stepper-cols:${Math.max(1, activeWfNames.length)}">
        ${activeWfNames.map((s, idx) => {
          const cls = idx < curIdx ? "done" : idx === curIdx ? "active" : "";
          return `
            <button type="button" class="appt-step ${cls}" data-set-stage="${esc(s)}">
              <span class="appt-step-num">${idx < curIdx ? "&#10003;" : idx + 1}</span>
              <span class="appt-step-label">${esc(s)}</span>
            </button>`;
        }).join("")}
      </div>
    `;
  };

  openDrawer(
    `Doctor Checkup: ${existing.patient_name || existing.patient_id} (${existing.appointment_id})`,
    `
      <form id="apptWorkflowForm" class="drawer-form">
        <div id="apptStepperHost">${renderStepperHtml(currentStage)}</div>
        <input type="hidden" name="stage" id="apptStageInput" value="${esc(currentStage)}" />
        <input type="hidden" name="patient_id" value="${esc(selectedPid)}" />

        <div class="appt-summary-strip">
          <span><strong>Patient:</strong> ${esc(existing.patient_name || existing.patient_id)} (${esc(existing.patient_id)})</span>
          <span style="display:inline-flex; align-items:center; gap:5px">
            <strong>Doctor:</strong>
            ${renderDoctorComboHtml({ value: existing.doctor_name || "", options: doctorOptions, style: "width:185px; min-width:155px" })}
          </span>
          <span><strong>Visit:</strong> ${esc(existing.appointment_date)} ${esc(existing.appointment_time || "")}</span>
        </div>

        <div class="appt-section">
          <div class="appt-section-title">2. Meet Doctor &amp; 3. Consultant</div>
          <div class="form-grid">
            <div class="form-group">
              <label>Chief Complaint (CC)</label>
              <input name="chief_complaint" class="fluent-input" value="${esc(existing.chief_complaint || "")}" placeholder="Patient's main complaint" />
            </div>
            <div class="form-group">
              <label>Diagnosis</label>
              <input name="diagnosis" class="fluent-input" value="${esc(existing.diagnosis || "")}" placeholder="Clinical impression / diagnosis" />
            </div>
            <div class="form-group full">
              <label>Consultation Notes</label>
              <input name="consultation_notes" class="fluent-input" value="${esc(existing.consultation_notes || "")}" placeholder="Exam findings & notes" />
            </div>
          </div>
          <div class="doc-order-label" style="margin-top:10px">Patient Vitals</div>
          ${renderVitalsFieldsHtml(existing)}
        </div>

        <div class="appt-section">
          <div class="appt-section-title" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px">
            <span>4. Doctor Test Order Form &amp; Results (Lab &amp; Imaging)</span>
            <span style="display:inline-flex; gap:6px; flex-wrap:wrap">
              ${state.caps.canAutoReadResults ? `<button type="button" class="btn btn-outline btn-sm" id="btnApptAutoRead">&#128247; Auto-Read Lab</button>` : ""}
              ${state.caps.canWriteResults ? `<button type="button" class="btn btn-outline btn-sm" id="btnApptAddTest">+ Add Test</button>` : ""}
              ${state.caps.canWriteReports ? `<button type="button" class="btn btn-outline btn-sm" id="btnApptAddScan">+ Upload Scan</button>` : ""}
            </span>
          </div>
          <div id="docOrderBuilderHost">${renderOrderBuilderHtml()}</div>
          ${renderApptLabSummaryHtml(detail, existing.appointment_date, existing.appointment_id)}
        </div>

        <div class="appt-section">
          <div class="appt-section-title">5. Give Medicine (Prescription)</div>
          <div class="form-group">
            <label>Prescription / Medication Instructions</label>
            <textarea name="prescription" rows="2" class="fluent-textarea" placeholder="e.g. 1. Augmentin 625mg 1x2 (7d), 2. Paracetamol 500mg PRN">${esc(existing.prescription || "")}</textarea>
          </div>
        </div>

        <div class="appt-section">
          <div class="appt-section-title">6. Finish (Follow-up)</div>
          <div class="form-grid">
            <div class="form-group">
              <label>Next Appointment Date</label>
              <input name="next_appointment_date" type="date" class="fluent-input" value="${esc(existing.next_appointment_date || "")}" />
            </div>
            <div class="form-group">
              <label>Follow-up Notes</label>
              <input name="next_notes" class="fluent-input" value="${esc(existing.next_notes || "")}" placeholder="e.g. Recheck HbA1c in 3 months" />
            </div>
          </div>
          <label class="perm-item" style="margin-top:8px">
            <input type="checkbox" name="create_followup" />
            <span>Auto-create next follow-up appointment at <strong>Register</strong> stage</span>
          </label>
        </div>

        <div class="drawer-footer" style="justify-content:space-between; flex-wrap:wrap; gap:8px">
          <div style="display:flex; gap:6px; flex-wrap:wrap">
            <button type="button" class="btn btn-subtle" onclick="closeDrawer()">Cancel</button>
            <button type="button" id="btnPrintCheckupReqRx" class="btn btn-outline">&#128221; Préscription demandée</button>
            <button type="button" id="btnPrintCheckupPerm" class="btn btn-outline">&#128196; Permission Letter</button>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap">
            <button type="submit" class="btn btn-outline">Save Checkup</button>
            ${
              (state.role === "Doctor" || state.role === "Admin") && (currentStage === "Meet Doctor" || currentStage === "Consultant")
                ? `<button type="button" id="btnCheckupSkipToMed" class="btn btn-outline">&#128138; No Test &rarr; Give Medicine</button>`
                : ""
            }
            <button type="button" id="btnSaveAndNextStage" class="btn btn-primary">Save &amp; Next Step &rarr;</button>
          </div>
        </div>
      </form>
    `
  );

  const bindStepperClicks = () => {
    document.querySelectorAll("#apptStepper .appt-step").forEach((btn) => {
      btn.addEventListener("click", () => {
        currentStage = btn.dataset.setStage;
        document.getElementById("apptStageInput").value = currentStage;
        document.getElementById("apptStepperHost").innerHTML = renderStepperHtml(currentStage);
        bindStepperClicks();
        syncNextBtn();
      });
    });
  };

  const syncNextBtn = () => {
    const nextBtn = document.getElementById("btnSaveAndNextStage");
    if (!nextBtn) return;
    const idx = activeWfNames.indexOf(currentStage);
    if (idx >= 0 && idx < activeWfNames.length - 1) {
      nextBtn.classList.remove("hidden");
      nextBtn.innerHTML = `Save &rarr; ${esc(activeWfNames[idx + 1])}`;
    } else {
      nextBtn.classList.add("hidden");
    }
  };

  bindStepperClicks();
  syncNextBtn();
  bindDoctorComboboxes();

  const bindOrderBuilder = () => {
    const host = document.getElementById("docOrderBuilderHost");
    if (!host) return;
    host.querySelectorAll("[data-quick-test]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const name = btn.dataset.quickTest;
        const type = btn.dataset.quickType || "Blood Test";
        const idx = testOrders.findIndex((o) => o.name.toLowerCase() === name.toLowerCase());
        if (idx >= 0) testOrders.splice(idx, 1);
        else testOrders.push({ name, type, status: "Pending", notes: "" });
        host.innerHTML = renderOrderBuilderHtml();
        bindOrderBuilder();
      });
    });
    const catSel = document.getElementById("docCatalogTestSelect");
    if (catSel) {
      catSel.addEventListener("change", () => {
        const val = catSel.value.trim();
        if (!val) return;
        if (!hasOrder(val)) {
          testOrders.push({ name: val, type: "Blood Test", status: "Pending", notes: "" });
        }
        host.innerHTML = renderOrderBuilderHtml();
        bindOrderBuilder();
      });
    }
    const addBtn = document.getElementById("btnAddDocTestOrder");
    if (addBtn) {
      addBtn.addEventListener("click", () => {
        const inp = document.getElementById("docCustomTestInput");
        const typeSel = document.getElementById("docCustomTestType");
        const name = (inp?.value || "").trim();
        if (!name) return;
        if (!hasOrder(name)) {
          testOrders.push({ name, type: typeSel?.value || "Blood Test", status: "Pending", notes: "" });
        }
        host.innerHTML = renderOrderBuilderHtml();
        bindOrderBuilder();
      });
    }
    host.querySelectorAll(".doc-order-note-input").forEach((inp) => {
      inp.addEventListener("input", () => {
        const i = Number(inp.dataset.noteIdx);
        if (testOrders[i]) testOrders[i].notes = inp.value;
      });
    });
    host.querySelectorAll(".doc-order-rm").forEach((btn) => {
      btn.addEventListener("click", () => {
        const i = Number(btn.dataset.rmIdx);
        testOrders.splice(i, 1);
        host.innerHTML = renderOrderBuilderHtml();
        bindOrderBuilder();
      });
    });
  };
  bindOrderBuilder();

  const launchCheckupSub = (fn) => {
    state.returnToApptCheckup = { ...existing, test_orders: testOrders };
    fn();
  };
  const btnAuto = document.getElementById("btnApptAutoRead");
  if (btnAuto) btnAuto.addEventListener("click", () => launchCheckupSub(() => openAutoScanResultDrawer(selectedPid, existing.appointment_id)));
  const btnTest = document.getElementById("btnApptAddTest");
  if (btnTest) btnTest.addEventListener("click", () => launchCheckupSub(() => openResultModal(null, selectedPid, existing.appointment_id)));
  const btnScan = document.getElementById("btnApptAddScan");
  if (btnScan) btnScan.addEventListener("click", () => launchCheckupSub(() => openUploadReportModal(selectedPid, existing.appointment_id)));

  const submitWorkflow = async (advanceToNext = false) => {
    const form = document.getElementById("apptWorkflowForm");
    const fd = new FormData(form);
    const payload = Object.fromEntries(fd.entries());
    payload.create_followup = fd.get("create_followup") === "on";
    payload.test_orders = testOrders;
    payload.ordered_tests = testOrders.map((o) => o.name).join(", ");

    if (advanceToNext) {
      const idx = activeWfNames.indexOf(currentStage);
      if (idx >= 0 && idx < activeWfNames.length - 1) {
        payload.stage = activeWfNames[idx + 1];
      }
    }

    try {
      const res = await api(`/api/appointments/${encodeURIComponent(existing.appointment_id)}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      notify(
        res.followup_created
          ? `Updated (${payload.stage}) & created follow-up ${res.followup_created}.`
          : `Checkup saved (${payload.stage}).`
      );
      closeDrawer();
      if (state.screen === "appointments") {
        await renderAppointmentsPage();
      } else if (state.screen === "dashboard") {
        await renderDashboard();
      } else {
        navigate("appointments");
      }
    } catch (err) {
      notify(err.message, "error");
    }
  };

  document.getElementById("apptWorkflowForm").addEventListener("submit", (e) => {
    e.preventDefault();
    submitWorkflow(false);
  });
  const skipToMedBtn = document.getElementById("btnCheckupSkipToMed");
  if (skipToMedBtn) {
    skipToMedBtn.addEventListener("click", async () => {
      const fd = new FormData(document.getElementById("apptWorkflowForm"));
      const payload = Object.fromEntries(fd.entries());
      payload.stage = "Give Medicine";
      payload.create_followup = false;
      try {
        const updated = await api(`/api/appointments/${encodeURIComponent(existing.appointment_id)}`, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
        notify(`Consultation saved (no test) → opened Give Medicine.`);
        await renderAppointmentsPage();
        openGiveMedicineDrawer(updated);
      } catch (err) {
        notify(err.message, "error");
      }
    });
  }
  document.getElementById("btnPrintCheckupReqRx").addEventListener("click", () => {
    const fd = new FormData(document.getElementById("apptWorkflowForm"));
    const selectedDoc = (fd.get("doctor_name") || "").trim();
    const notesVal = (fd.get("consultation_notes") || "").trim();
    const orderLines = testOrders.map((o, i) => `${i + 1}- ${o.name}${o.notes ? ` (${o.notes})` : ""}`).join("\n");
    openRequestedPrescriptionDrawer(
      { ...existing, doctor_name: selectedDoc || existing.doctor_name },
      {
        diagnosis: (fd.get("diagnosis") || "").trim() || existing.diagnosis || "",
        content: existing.requested_rx_body || notesVal || orderLines,
        patient: detail.patient || null,
        onBack: (updated) => openDoctorCheckupDrawer(updated || existing),
      }
    );
  });
  document.getElementById("btnPrintCheckupPerm").addEventListener("click", () => {
    const fd = new FormData(document.getElementById("apptWorkflowForm"));
    const selectedDoc = (fd.get("doctor_name") || "").trim();
    openPermissionLetterDrawer(
      { ...existing, doctor_name: selectedDoc || existing.doctor_name },
      {
        diagnosis: (fd.get("diagnosis") || "").trim() || existing.diagnosis || "",
        patient: detail.patient || null,
        onBack: (updated) => openDoctorCheckupDrawer(updated || existing),
      }
    );
  });
  document.getElementById("btnSaveAndNextStage").addEventListener("click", () => submitWorkflow(true));
}

// Backwards-compatible alias
const openAppointmentDrawer = openDoctorCheckupDrawer;
