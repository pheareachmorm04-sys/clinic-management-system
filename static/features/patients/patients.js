// ============================================================================
// SCREEN 2: PATIENT LIST
// ============================================================================
function buildPatientsTableHtml(patients) {
  return DataTable.render("patients", patients);
}

async function refreshPatientsTable() {
  const host = document.getElementById("patientsTableHost");
  if (!host) return;
  const qs = new URLSearchParams({
    search: state.patientsSearch || "",
    patient_type: state.patientsTypeFilter || "",
    chronic: state.patientsChronicFilter || "",
  });
  const patients = await api(`/api/patients?${qs}`);
  host.innerHTML = buildPatientsTableHtml(patients);
  applyTableColumnVisibility("patients");
  const q = state.tableSearch.patients || "";
  if (q) filterTableByVisibleColumns("patients", q);
}

async function renderPatients() {
  const qs = new URLSearchParams({
    patient_type: state.patientsTypeFilter || "",
    chronic: state.patientsChronicFilter || "",
  });
  const patients = await api(`/api/patients?${qs}`);
  const root = document.getElementById("screenRoot");
  const currentQ = state.tableSearch.patients || "";

  root.innerHTML = `
    <div class="card">
      <div class="toolbar">
        <div class="search-bar">
          <input id="patientSearchInput" class="fluent-input" type="search"
                 placeholder="Quick search across all visible columns..." value="${esc(currentQ)}" />
        </div>
        <select id="patientTypeFilter" class="fluent-select" style="max-width:140px" title="Filter by Patient Type">
          <option value="">All Types</option>
          ${["Home", "Work"].map((t) => `<option value="${t}" ${state.patientsTypeFilter === t ? "selected" : ""}>${t}</option>`).join("")}
        </select>
        <select id="patientChronicFilter" class="fluent-select" style="max-width:160px" title="Filter by Chronic Condition">
          <option value="">All Conditions</option>
          <option value="yes" ${state.patientsChronicFilter === "yes" ? "selected" : ""}>Has Chronic</option>
          <option value="no" ${state.patientsChronicFilter === "no" ? "selected" : ""}>No Chronic</option>
        </select>
        ${state.caps.canWritePatients ? `<button class="btn btn-primary" onclick="openPatientDrawer(null)">+ Add Patient</button>` : ""}
      </div>
      <div id="patientsTableHost">${buildPatientsTableHtml(patients)}</div>
    </div>
  `;

  document.getElementById("patientSearchInput").addEventListener("input", (e) => {
    filterTableByVisibleColumns("patients", e.target.value);
  });
  document.getElementById("patientTypeFilter").addEventListener("change", (e) => {
    state.patientsTypeFilter = e.target.value;
    refreshPatientsTable().catch((err) => notify(err.message, "error"));
  });
  document.getElementById("patientChronicFilter").addEventListener("change", (e) => {
    state.patientsChronicFilter = e.target.value;
    refreshPatientsTable().catch((err) => notify(err.message, "error"));
  });
  applyAllTableColumnPrefs();
  if (currentQ) filterTableByVisibleColumns("patients", currentQ);
}

function editPatientById(patient) {
  openPatientDrawer(patient);
}

function openPatientAppointmentDrawer(patientId) {
  if (typeof openRegisterAppointmentDrawer !== "function") {
    notify("Appointments module is not available.", "error");
    return;
  }
  openRegisterAppointmentDrawer(null, patientId).catch((err) => notify(err.message, "error"));
}

// ============================================================================
// SCREEN 3: ADD / EDIT PATIENT (FLAT RIGHT-SIDE DRAWER)
// ============================================================================
function openPatientDrawer(existing) {
  const p = existing || {};
  const isEdit = Boolean(p.patient_id);

  openDrawer(
    isEdit ? `Edit Patient: ${p.full_name}` : "Register New Patient",
    `
      <form id="patientForm" class="drawer-form">
        <div class="form-group">
          <label>PatientID ${isEdit ? "" : `<span class="muted">(Auto-generated)</span>`}</label>
          <input name="patient_id" class="fluent-input" readonly value="${esc(p.patient_id || "")}" placeholder="Auto-generated on save (e.g. PT-1004)" />
        </div>
        <div class="form-group">
          <label>FullName <span class="req">*</span></label>
          <input name="full_name" class="fluent-input" required value="${esc(p.full_name || "")}" placeholder="Full patient name" />
        </div>
        <div class="form-grid">
          <div class="form-group">
            <label>Gender <span class="req">*</span></label>
            <select name="gender" class="fluent-select">
              ${["Male", "Female", "Other"].map((g) => `<option value="${g}" ${p.gender === g ? "selected" : ""}>${g}</option>`).join("")}
            </select>
          </div>
          <div class="form-group">
            <label>Patient Type</label>
            <select name="patient_type" class="fluent-select">
              ${["Home", "Work"].map((t) => `<option value="${t}" ${(p.patient_type || "Home") === t ? "selected" : ""}>${t}</option>`).join("")}
            </select>
          </div>
          <div class="form-group">
            <label>Date of Birth (DOB)</label>
            <input name="dob" type="date" class="fluent-input" value="${esc(p.dob || "")}" />
          </div>
          <div class="form-group">
            <label>Phone</label>
            <input name="phone" class="fluent-input" value="${esc(p.phone || "")}" placeholder="+855 ..." />
          </div>
          <div class="form-group">
            <label>Blood Group</label>
            <select name="blood_group" class="fluent-select">
              <option value="">-- Select --</option>
              ${["O+", "O-", "A+", "A-", "B+", "B-", "AB+", "AB-"].map((bg) => `<option value="${bg}" ${p.blood_group === bg ? "selected" : ""}>${bg}</option>`).join("")}
            </select>
          </div>
          <div class="form-group">
            <label>Height (cm)</label>
            <input name="height_cm" type="number" step="0.1" class="fluent-input" value="${esc(p.height_cm ?? "")}" />
          </div>
          <div class="form-group">
            <label>Weight (kg)</label>
            <input name="weight_kg" type="number" step="0.1" class="fluent-input" value="${esc(p.weight_kg ?? "")}" />
          </div>
          <div class="form-group">
            <label>Temperature (&deg;C)</label>
            <input name="temperature_c" type="number" step="0.1" class="fluent-input" value="${esc(p.temperature_c ?? "")}" placeholder="e.g. 36.8" />
          </div>
        </div>
        <div class="form-group">
          <label>Chronic Condition</label>
          <input name="chronic_condition" list="chronicConditionSuggestions" class="fluent-input"
                 value="${esc(p.chronic_condition || "")}" placeholder="e.g. Type 2 Diabetes, Hypertension (blank if none)" />
          ${chronicDatalistHtml("chronicConditionSuggestions")}
        </div>
        <div class="form-group">
          <label>Address</label>
          <textarea name="address" rows="2" class="fluent-textarea">${esc(p.address || "")}</textarea>
        </div>
        <div class="form-group">
          <label>Medical History (ATCD)</label>
          <textarea name="medical_history" rows="3" class="fluent-textarea">${esc(p.medical_history || "")}</textarea>
        </div>
        <div class="drawer-footer" style="justify-content:space-between">
          <div>
            ${isEdit && state.caps.canDeletePatients ? `<button type="button" id="btnDeletePatient" class="btn btn-danger btn-sm">Delete Patient</button>` : ""}
          </div>
          <div style="display:flex; gap:10px">
            <button type="button" class="btn btn-subtle" onclick="closeDrawer()">Cancel</button>
            <button type="submit" class="btn btn-primary">${isEdit ? "Save Changes" : "Create Patient"}</button>
          </div>
        </div>
      </form>
    `
  );

  document.getElementById("patientForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const payload = Object.fromEntries(fd.entries());
    payload.height_cm = payload.height_cm ? Number(payload.height_cm) : null;
    payload.weight_kg = payload.weight_kg ? Number(payload.weight_kg) : null;
    payload.temperature_c = payload.temperature_c ? Number(payload.temperature_c) : null;

    if (!payload.full_name.trim()) {
      notify("FullName is required.", "error");
      return;
    }

    try {
      let targetPid = p.patient_id;
      if (isEdit) {
        await api(`/api/patients/${encodeURIComponent(p.patient_id)}`, { method: "PUT", body: JSON.stringify(payload) });
        notify("Patient updated successfully.");
      } else {
        delete payload.patient_id;
        const created = await api("/api/patients", { method: "POST", body: JSON.stringify(payload) });
        targetPid = created.patient_id;
        notify(`Patient created (${targetPid}).`);
      }
      closeDrawer();
      navigate("patient-detail", { patientId: targetPid });
    } catch (err) {
      notify(err.message, "error");
    }
  });

  const delBtn = document.getElementById("btnDeletePatient");
  if (delBtn) {
    delBtn.addEventListener("click", async () => {
      if (!confirm(`Delete patient ${p.full_name} and all linked results?`)) return;
      try {
        await api(`/api/patients/${encodeURIComponent(p.patient_id)}`, { method: "DELETE" });
        notify("Patient deleted.");
        closeDrawer();
        navigate("patients");
      } catch (err) {
        notify(err.message, "error");
      }
    });
  }
}

// ============================================================================
// SCREEN 4: PATIENT DETAIL (3 TABS: OVERVIEW, TEST RESULTS, REPORTS)
// ============================================================================
async function renderPatientDetail() {
  if (!state.selectedPatientId) {
    navigate("patients");
    return;
  }
  const data = await api(`/api/patients/${encodeURIComponent(state.selectedPatientId)}`);
  const { patient: p, testResults, medicalReports, clinicalVisits } = data;
  const bmi = p.height_cm && p.weight_kg ? (p.weight_kg / Math.pow(p.height_cm / 100, 2)).toFixed(1) : "—";
  const root = document.getElementById("screenRoot");

  root.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 style="font-size:20px">${esc(p.full_name)} <span class="badge badge-info">${esc(p.patient_id)}</span> ${p.chronic_condition ? `<span class="badge badge-Low">${esc(p.chronic_condition)}</span>` : ""}</h2>
          <p class="muted" style="margin-top:4px">
            ${esc(p.gender)} · Type: <strong>${esc(p.patient_type || "—")}</strong> · DOB: ${esc(p.dob || "—")} · Blood: <strong>${esc(p.blood_group || "—")}</strong>
            · BMI: <strong>${bmi}</strong> · Phone: ${esc(p.phone || "—")}
          </p>
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap">
          <button class="btn btn-subtle btn-sm" onclick="navigate('patients')">&larr; Back</button>
          ${state.caps.canWriteAppointments ? `<button class="btn btn-primary btn-sm" onclick="openPatientAppointmentDrawer('${esc(p.patient_id)}')">+ Add to Appointment</button>` : ""}
          ${state.caps.canWritePatients ? `<button class="btn btn-outline btn-sm" onclick='editPatientById(${JSON.stringify(p)})'>Edit Patient</button>` : ""}
        </div>
      </div>

      <div class="tabs">
        <button class="tab-btn ${state.detailTab === "overview" ? "active" : ""}" onclick="switchDetailTab('overview')">Overview</button>
        <button class="tab-btn ${state.detailTab === "results" ? "active" : ""}" onclick="switchDetailTab('results')">Test Results (${testResults.length})</button>
        <button class="tab-btn ${state.detailTab === "reports" ? "active" : ""}" onclick="switchDetailTab('reports')">Scans &amp; Reports (${medicalReports.length})</button>
      </div>

      <div id="detailTabContent"></div>
    </div>
  `;

  const tabBox = document.getElementById("detailTabContent");
  if (state.detailTab === "overview") {
    tabBox.innerHTML = `
      <div class="grid-2">
        <div>
          <h3 class="card-title" style="margin-bottom:8px">Medical History &amp; Demographics</h3>
          <p class="muted" style="margin-bottom:12px">${esc(p.medical_history || "No medical history recorded.")}</p>
          <p class="muted"><strong>Patient Type:</strong> ${esc(p.patient_type || "—")}</p>
          <p class="muted"><strong>Chronic Condition:</strong> ${esc(p.chronic_condition || "None")}</p>
          <p class="muted"><strong>Address:</strong> ${esc(p.address || "—")}</p>
          <p class="muted"><strong>Height / Weight:</strong> ${p.height_cm || "—"} cm / ${p.weight_kg || "—"} kg</p>
        </div>
        <div>
          <h3 class="card-title" style="margin-bottom:8px">Latest Test Results</h3>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Test</th><th>Value</th><th>Date</th><th>Status</th></tr></thead>
              <tbody>
                ${
                  testResults.slice(0, 6).map((r) => `
                    <tr>
                      <td>${esc(r.test_name)}</td>
                      <td><strong>${r.result_value ?? esc(r.qualitative_value || "—")}</strong> ${esc(r.unit || "")}</td>
                      <td>${esc(r.test_date)}</td>
                      <td>${renderStatusBadge(r.status)}</td>
                    </tr>`).join("") || `<tr><td colspan="4" class="muted">No test results yet.</td></tr>`
                }
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <h3 class="card-title" style="margin:20px 0 10px">Clinical Visits Timeline (${clinicalVisits.length})</h3>
      ${DataTable.render("visits", clinicalVisits)}
    `;
  } else if (state.detailTab === "results") {
    renderPatientResultsTreeTab(tabBox, p, testResults);
  } else {
    renderPatientReportsTab(tabBox, p, medicalReports);
  }
  applyAllTableColumnPrefs();
}

function renderPatientReportsTab(container, patient, medicalReports) {
  const currentQ = state.tableSearch.patient_reports || "";
  const typeFilter = state.patientReportTypeFilter || "";
  const filtered = typeFilter
    ? medicalReports.filter((r) => r.report_type === typeFilter)
    : medicalReports;

  container.innerHTML = `
    <div class="toolbar" style="margin-bottom:10px">
      <div class="search-bar">
        <input id="patientReportsSearch" class="fluent-input" type="search"
               placeholder="Quick search X-Ray, CT Scan, MRI, Ultrasound, notes..." value="${esc(currentQ)}" />
      </div>
      <select id="patientReportTypeSelect" class="fluent-select" style="max-width:170px">
        <option value="">All Scan / Report Types</option>
        ${IMAGING_REPORT_TYPES.map((t) => `<option value="${t}" ${typeFilter === t ? "selected" : ""}>${t}</option>`).join("")}
      </select>
      ${state.caps.canWriteReports ? `<button class="btn btn-primary btn-sm" onclick="openUploadReportModal('${esc(patient.patient_id)}')">+ Upload Scan / Report</button>` : ""}
    </div>
    ${renderReportsTable(filtered, false)}
  `;

  document.getElementById("patientReportsSearch").addEventListener("input", (e) => {
    filterTableByVisibleColumns("patient_reports", e.target.value);
  });
  document.getElementById("patientReportTypeSelect").addEventListener("change", (e) => {
    state.patientReportTypeFilter = e.target.value;
    renderPatientReportsTab(container, patient, medicalReports);
    applyAllTableColumnPrefs();
  });
}

// ============================================================================
// PATIENT DETAIL > TEST RESULTS: TREE-NODE GROUP BY TEST DATE + SCROLL PAGINATION
// ============================================================================
const _dateNodeLimit = {}; // { [dateKey]: number }
let _treeDateGroupLimit = 10;
let _treeSearchQuery = "";

function renderPatientResultsTreeTab(container, patient, testResults) {
  const pid = patient.patient_id;
  const actionButtons = `
    ${state.caps.canAutoReadResults ? `<button type="button" class="btn btn-outline btn-sm" onclick="openAutoScanResultDrawer('${esc(pid)}')">&#128247; Auto-Read Image / File</button>` : ""}
    ${state.caps.canWriteResults ? `<button type="button" class="btn btn-primary btn-sm" onclick="openResultModal(null, '${esc(pid)}')">+ Add Test Result</button>` : ""}
  `;

  if (!testResults || !testResults.length) {
    container.innerHTML = `
      <div class="toolbar" style="margin-bottom:10px; justify-content:flex-end">${actionButtons}</div>
      <p class="muted">No test results recorded for this patient yet.</p>
    `;
    return;
  }

  // Group results by TestDate (newest first)
  const groupsMap = new Map();
  testResults.forEach((r) => {
    const d = r.test_date || "Unknown Date";
    if (!groupsMap.has(d)) groupsMap.set(d, []);
    groupsMap.get(d).push(r);
  });
  const allGroups = Array.from(groupsMap.entries()).sort((a, b) => b[0].localeCompare(a[0]));

  container.innerHTML = `
    <div class="toolbar" style="margin-bottom:10px">
      <div class="search-bar">
        <input id="patientTreeSearch" class="fluent-input" type="search"
               placeholder="Quick search test results across dates..." value="${esc(_treeSearchQuery)}" />
      </div>
      <button type="button" class="btn btn-subtle btn-sm" id="btnTreeExpandAll">Expand All</button>
      <button type="button" class="btn btn-subtle btn-sm" id="btnTreeCollapseAll">Collapse All</button>
      ${actionButtons}
    </div>
    <div id="patientDateTreeHost"></div>
  `;

  const renderTreeNodes = () => {
    const host = document.getElementById("patientDateTreeHost");
    if (!host) return;
    const terms = _treeSearchQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);

    const filteredGroups = allGroups
      .map(([d, rows]) => {
        if (!terms.length) return [d, rows];
        const matched = rows.filter((r) => {
          const hay = `${r.test_date} ${r.test_name} ${r.test_category || ""} ${r.result_value ?? ""} ${r.qualitative_value || ""} ${r.unit || ""} ${r.status} ${r.source || ""}`.toLowerCase();
          return terms.every((t) => hay.includes(t));
        });
        return [d, matched];
      })
      .filter(([, rows]) => rows.length > 0);

    if (!filteredGroups.length) {
      host.innerHTML = `<p class="muted" style="padding:12px">No test results match your search.</p>`;
      return;
    }

    const shownGroups = filteredGroups.slice(0, _treeDateGroupLimit);
    const hasMoreGroups = shownGroups.length < filteredGroups.length;

    host.innerHTML = `
      <div class="date-tree-list" id="patientDateTreeScroll">
        ${shownGroups
          .map(([d, rows], gIdx) => {
            const critCount = rows.filter((r) => r.status === "Critical").length;
            const abnCount = rows.filter((r) => r.status === "High" || r.status === "Low").length;
            const isExpanded = Boolean(terms.length) || gIdx === 0;
            const rowLimit = _dateNodeLimit[d] || 30;
            const shownRows = rows.slice(0, rowLimit);
            const hasMoreRows = shownRows.length < rows.length;

            return `
              <div class="date-tree-node ${isExpanded ? "" : "collapsed"}" data-date-node="${esc(d)}">
                <button type="button" class="date-tree-header" onclick="toggleDateTreeNode(this)">
                  <div class="date-tree-left">
                    <span class="date-tree-chevron">&#9662;</span>
                    <span>&#128197; ${esc(d)}</span>
                    <span class="badge badge-info">${rows.length} test${rows.length === 1 ? "" : "s"}</span>
                  </div>
                  <div class="date-tree-badges">
                    ${critCount > 0 ? `<span class="badge badge-Critical">${critCount} Critical</span>` : ""}
                    ${abnCount > 0 ? `<span class="badge badge-High">${abnCount} Abnormal</span>` : ""}
                    ${critCount === 0 && abnCount === 0 ? `<span class="badge badge-Normal">All Normal</span>` : ""}
                  </div>
                </button>
                <div class="date-tree-body">
                  <div class="table-wrap" data-node-scroll="${esc(d)}" data-node-total="${rows.length}">
                    <table>
                      <thead>
                        <tr>
                          <th>Test Name</th><th>Value</th><th>Normal Range</th><th>Status</th><th>Source</th><th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        ${shownRows
                          .map(
                            (r) => `
                          <tr>
                            <td><strong>${esc(r.test_name)}</strong></td>
                            <td><strong>${r.result_value ?? esc(r.qualitative_value || "—")}</strong> ${esc(r.unit || "")}</td>
                            <td>${r.normal_min !== null && r.normal_max !== null ? `${r.normal_min} – ${r.normal_max} ${esc(r.unit || "")}` : "—"}</td>
                            <td>${renderStatusBadge(r.status)}</td>
                            <td><span class="muted">${esc(r.source || "Manual")}</span></td>
                            <td style="white-space:nowrap">
                              ${state.caps.canWriteResults ? `<button class="btn btn-outline btn-sm" onclick='openResultModal(${JSON.stringify(r)}, "${esc(r.patient_id)}")'>Edit</button>` : ""}
                              ${state.caps.canDeleteResults ? `<button class="btn btn-danger btn-sm" onclick="deleteResult('${esc(r.result_id)}')">Del</button>` : ""}
                            </td>
                          </tr>`
                          )
                          .join("")}
                      </tbody>
                    </table>
                  </div>
                  <div class="table-pagination" style="padding:6px 4px 0">
                    <div class="pagination-left">
                      <span>Showing <strong>${shownRows.length}</strong> of <strong>${rows.length}</strong> on ${esc(d)}</span>
                    </div>
                    <div class="pagination-controls">
                      ${hasMoreRows ? `<button type="button" class="page-btn" data-load-date-rows="${esc(d)}">Load +${Math.min(30, rows.length - shownRows.length)} more</button>` : ""}
                    </div>
                  </div>
                </div>
              </div>`;
          })
          .join("")}
      </div>
      <div class="table-pagination">
        <div class="pagination-left">
          <span>Showing <strong>${shownGroups.length}</strong> of <strong>${filteredGroups.length}</strong> test date group${filteredGroups.length === 1 ? "" : "s"} (${testResults.length} total results)</span>
        </div>
        <div class="pagination-controls">
          ${hasMoreGroups ? `<button type="button" class="page-btn" id="btnLoadMoreDateGroups">Load +10 more dates</button>` : ""}
        </div>
      </div>
    `;

    // Scroll pagination inside each date node (loads +30 rows on scroll)
    host.querySelectorAll("[data-node-scroll]").forEach((wrap) => {
      wrap.addEventListener("scroll", () => {
        const d = wrap.dataset.nodeScroll;
        const total = Number(wrap.dataset.nodeTotal) || 0;
        const cur = _dateNodeLimit[d] || 30;
        if (cur < total && wrap.scrollTop + wrap.clientHeight >= wrap.scrollHeight - 30) {
          _dateNodeLimit[d] = cur + 30;
          renderTreeNodes();
        }
      });
    });

    host.querySelectorAll("[data-load-date-rows]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const d = btn.dataset.loadDateRows;
        _dateNodeLimit[d] = (_dateNodeLimit[d] || 30) + 30;
        renderTreeNodes();
      });
    });

    // Scroll pagination for date groups list (loads +10 date groups on scroll)
    const outerScroll = document.getElementById("patientDateTreeScroll");
    if (outerScroll) {
      outerScroll.addEventListener("scroll", () => {
        if (hasMoreGroups && outerScroll.scrollTop + outerScroll.clientHeight >= outerScroll.scrollHeight - 36) {
          _treeDateGroupLimit += 10;
          renderTreeNodes();
        }
      });
    }
    const moreGroupsBtn = document.getElementById("btnLoadMoreDateGroups");
    if (moreGroupsBtn) {
      moreGroupsBtn.addEventListener("click", () => {
        _treeDateGroupLimit += 10;
        renderTreeNodes();
      });
    }
  };

  renderTreeNodes();

  document.getElementById("patientTreeSearch").addEventListener("input", (e) => {
    _treeSearchQuery = e.target.value;
    renderTreeNodes();
  });
  document.getElementById("btnTreeExpandAll").addEventListener("click", () => {
    document.querySelectorAll("#patientDateTreeHost .date-tree-node").forEach((n) => n.classList.remove("collapsed"));
  });
  document.getElementById("btnTreeCollapseAll").addEventListener("click", () => {
    document.querySelectorAll("#patientDateTreeHost .date-tree-node").forEach((n) => n.classList.add("collapsed"));
  });
}

function toggleDateTreeNode(headerBtn) {
  const node = headerBtn.closest(".date-tree-node");
  if (node) node.classList.toggle("collapsed");
}

function switchDetailTab(tab) {
  state.detailTab = tab;
  renderPatientDetail();
}

