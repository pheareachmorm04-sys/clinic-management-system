// ============================================================================
// SCREEN 5: TEST RESULTS
// ============================================================================
let _resultsSearchTimer = null;

async function refreshResultsTable() {
  const host = document.getElementById("resultsTableHost");
  if (!host) return;
  const { status, date_from, date_to } = state.resultsFilter;
  const qs = new URLSearchParams({ status, date_from, date_to });
  const results = await api(`/api/results?${qs}`);
  host.innerHTML = renderResultsTable(results, true);
  applyTableColumnVisibility("results");
}

async function renderTestResults() {
  const { status, date_from, date_to } = state.resultsFilter;
  const qs = new URLSearchParams({ status, date_from, date_to });
  const results = await api(`/api/results?${qs}`);
  const root = document.getElementById("screenRoot");
  const currentQ = state.tableSearch.results || "";

  root.innerHTML = `
    <div class="card">
      <div class="toolbar toolbar-compact">
        <div class="search-bar">
          <input id="resTestFilter" class="fluent-input" type="search" placeholder="Search test results..." value="${esc(currentQ)}" />
        </div>
        <select id="resStatusFilter" class="fluent-select" style="max-width:125px">
          <option value="">All Statuses</option>
          ${["Normal", "High", "Low", "Critical"].map((s) => `<option value="${s}" ${state.resultsFilter.status === s ? "selected" : ""}>${s}</option>`).join("")}
        </select>
        <input id="resDateFrom" type="date" class="fluent-input" style="max-width:132px" value="${esc(state.resultsFilter.date_from)}" title="From Date" />
        <input id="resDateTo" type="date" class="fluent-input" style="max-width:132px" value="${esc(state.resultsFilter.date_to)}" title="To Date" />
        ${state.caps.canAutoReadResults ? `<button class="btn btn-outline btn-sm" onclick="openAutoScanResultDrawer()">&#128247; Auto-Read</button>` : ""}
        ${state.caps.canWriteResults ? `<button class="btn btn-primary btn-sm" onclick="openResultModal(null, '')">+ Add Test</button>` : ""}
      </div>
      <div id="resultsTableHost">${renderResultsTable(results, true)}</div>
    </div>
  `;

  document.getElementById("resTestFilter").addEventListener("input", (e) => {
    filterTableByVisibleColumns("results", e.target.value);
  });

  const bind = (id, key) => {
    document.getElementById(id).addEventListener("change", (e) => {
      state.resultsFilter[key] = e.target.value;
      refreshResultsTable().catch((err) => notify(err.message, "error"));
    });
  };
  bind("resStatusFilter", "status");
  bind("resDateFrom", "date_from");
  bind("resDateTo", "date_to");
  applyAllTableColumnPrefs();
}

function previewResultImage(resultId, imagePath) {
  const url = `/api/results/${encodeURIComponent(resultId)}/image`;
  const isPdf = String(imagePath || "").toLowerCase().endsWith(".pdf");
  openModal(
    `Test Result Attachment (${resultId})`,
    isPdf
      ? `<iframe src="${url}" style="width:100%;height:70vh;border:1px solid #ddd"></iframe>`
      : `<img src="${url}" alt="Lab Result Image" style="max-width:100%;border-radius:6px" />`
  );
}

function renderResultsTable(rows, showPatient) {
  return DataTable.render(showPatient ? "results" : "patient_results", rows);
}

async function openResultModal(existing, defaultPid, defaultApptId = "") {
  const patients = await api("/api/patients");
  const isEdit = Boolean(existing && existing.result_id);
  const pid = existing?.patient_id || defaultPid || (patients[0]?.patient_id || "");
  const apptId = existing?.appointment_id || defaultApptId || "";

  if (isEdit) {
    openDrawer(
      `Edit Test Result (${existing.result_id})`,
      `
        <form id="resultForm" class="drawer-form">
          <input type="hidden" name="appointment_id" value="${esc(apptId)}" />
          ${apptId ? `<div class="appt-summary-strip" style="margin-bottom:4px"><span><strong>Linked Appointment:</strong> <span class="badge badge-info">${esc(apptId)}</span></span></div>` : ""}
          <div class="form-group">
            <label>Patient <span class="req">*</span></label>
            <select name="patient_id" class="fluent-select" disabled required>
              ${patients.map((p) => `<option value="${esc(p.patient_id)}" ${p.patient_id === pid ? "selected" : ""}>${esc(p.full_name)} (${esc(p.patient_id)})</option>`).join("")}
            </select>
          </div>
          <div class="form-group">
            <label>Test Name <span class="req">*</span></label>
            <input name="test_name" id="fTestName" list="catalogList" class="fluent-input" required value="${esc(existing?.test_name || "")}" placeholder="Select or type test..." />
            <datalist id="catalogList">
              ${state.catalog.map((c) => `<option value="${esc(c.test_name)}"></option>`).join("")}
            </datalist>
          </div>
          <div class="form-grid">
            <div class="form-group">
              <label>Result Value</label>
              <input name="result_value" id="fVal" type="number" step="0.01" class="fluent-input" value="${esc(existing?.result_value ?? "")}" />
            </div>
            <div class="form-group">
              <label>Unit</label>
              <input name="unit" id="fUnit" class="fluent-input" value="${esc(existing?.unit || "")}" />
            </div>
            <div class="form-group">
              <label>Normal Min</label>
              <input name="normal_min" id="fMin" type="number" step="0.01" class="fluent-input" value="${esc(existing?.normal_min ?? "")}" />
            </div>
            <div class="form-group">
              <label>Normal Max</label>
              <input name="normal_max" id="fMax" type="number" step="0.01" class="fluent-input" value="${esc(existing?.normal_max ?? "")}" />
            </div>
            <div class="form-group">
              <label>Test Date <span class="req">*</span></label>
              <input name="test_date" type="date" class="fluent-input" required value="${esc(existing?.test_date || new Date().toISOString().slice(0, 10))}" />
            </div>
            <div class="form-group">
              <label>Auto-Calculated Status</label>
              <div id="liveStatusPreview" style="padding-top:6px">${renderStatusBadge(existing?.status || "Normal")}</div>
            </div>
          </div>
          <div class="form-group">
            <label>Attach Lab Result Image / PDF (Optional — stored in R2)</label>
            <input id="fResultImage" type="file" accept=".jpg,.jpeg,.png,.pdf" class="fluent-input" />
            ${
              existing?.image_path
                ? `<div style="margin-top:6px"><button type="button" class="btn btn-outline btn-sm" onclick="previewResultImage('${esc(existing.result_id)}','${esc(existing.image_path)}')">&#128444; View Current Image</button></div>`
                : ""
            }
          </div>
          <div class="drawer-footer">
            <button type="button" class="btn btn-subtle" onclick="closeDrawer()">Cancel</button>
            <button type="submit" class="btn btn-primary">Update Result</button>
          </div>
        </form>
      `
    );

    const updatePreview = () => {
      const st = calcClientStatus(
        document.getElementById("fVal").value,
        document.getElementById("fMin").value,
        document.getElementById("fMax").value
      );
      document.getElementById("liveStatusPreview").innerHTML = renderStatusBadge(st);
    };

    document.getElementById("fTestName").addEventListener("change", (e) => {
      const found = state.catalog.find((c) => c.test_name.toLowerCase() === e.target.value.toLowerCase());
      if (found) {
        document.getElementById("fUnit").value = found.default_unit || "";
        document.getElementById("fMin").value = found.normal_min ?? "";
        document.getElementById("fMax").value = found.normal_max ?? "";
        updatePreview();
      }
    });
    ["fVal", "fMin", "fMax"].forEach((id) => document.getElementById(id).addEventListener("input", updatePreview));

    document.getElementById("resultForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const payload = Object.fromEntries(new FormData(e.target).entries());
      try {
        const imgInput = document.getElementById("fResultImage");
        if (imgInput && imgInput.files && imgInput.files[0]) {
          let imgFile = imgInput.files[0];
          if (typeof compressImageIfNeeded === "function") {
            imgFile = await compressImageIfNeeded(imgFile, { maxDim: 1800, quality: 0.85, minBytes: 800 * 1024 });
          }
          const upFd = new FormData();
          upFd.append("file", imgFile, imgFile.name);
          const upRes = await api("/api/results/upload-image", { method: "POST", body: upFd });
          payload.image_path = upRes.image_path;
        }
        await api(`/api/results/${encodeURIComponent(existing.result_id)}`, { method: "PUT", body: JSON.stringify(payload) });
        notify("Test result updated.");
        closeDrawer();
        if (typeof resumeAppointmentDrawerIfPending === "function" && resumeAppointmentDrawerIfPending()) return;
        renderCurrentScreen();
      } catch (err) {
        notify(err.message, "error");
      }
    });
    return;
  }

  // Multi-row Add New Test Results Drawer — preloaded with all default catalog tests
  const drawerPanel = document.querySelector(".drawer-panel");
  if (drawerPanel) drawerPanel.classList.add("drawer-wide");

  const todayStr = new Date().toISOString().slice(0, 10);
  const catalogList = Array.isArray(state.catalog) && state.catalog.length ? state.catalog : [];
  const categories = Array.from(new Set(catalogList.map((c) => c.category || "Other"))).sort();
  const rows = catalogList.length
    ? catalogList.map((c) => ({
        testName: c.test_name || "",
        category: c.category || "Other",
        value: "",
        unit: c.default_unit || "",
        normalMin: c.normal_min ?? "",
        normalMax: c.normal_max ?? "",
        isCustom: false,
      }))
    : [{ testName: "", category: "Other", value: "", unit: "", normalMin: "", normalMax: "", isCustom: true }];

  let filterText = "";
  let filterCat = "";
  let showFilledOnly = false;

  openDrawer(
    apptId ? `Add Test Results (${apptId})` : "Add New Test Results",
    `
      <form id="resultForm" class="drawer-form">
        <input type="hidden" name="appointment_id" value="${esc(apptId)}" />
        ${apptId ? `<div class="appt-summary-strip" style="margin-bottom:4px"><span><strong>Linked Appointment:</strong> <span class="badge badge-info">${esc(apptId)}</span></span></div>` : ""}
        <div class="form-grid">
          <div class="form-group">
            <label>Patient <span class="req">*</span></label>
            <select name="patient_id" id="multiResPatient" class="fluent-select" required>
              ${patients.map((p) => `<option value="${esc(p.patient_id)}" ${p.patient_id === pid ? "selected" : ""}>${esc(p.full_name)} (${esc(p.patient_id)})</option>`).join("")}
            </select>
          </div>
          <div class="form-group">
            <label>Test Date <span class="req">*</span></label>
            <input name="test_date" id="multiResDate" type="date" class="fluent-input" required value="${todayStr}" />
          </div>
        </div>

        <datalist id="catalogList">
          ${catalogList.map((c) => `<option value="${esc(c.test_name)}"></option>`).join("")}
        </datalist>

        <div class="toolbar" style="margin-bottom:8px">
          <div class="search-bar">
            <input id="multiResSearch" type="search" class="fluent-input" placeholder="Search default tests (e.g. WBC, Glucose, AST)..." />
          </div>
          <select id="multiResCatFilter" class="fluent-select" style="max-width:175px">
            <option value="">All Categories</option>
            ${categories.map((cat) => `<option value="${esc(cat)}">${esc(cat)}</option>`).join("")}
          </select>
          <button type="button" id="btnToggleFilledOnly" class="btn btn-subtle btn-sm">Filled (0)</button>
          <button type="button" id="btnAddMultiResRow" class="btn btn-outline btn-sm">+ Custom Test</button>
        </div>

        <div class="table-wrap overview-table-wrap" style="max-height:380px">
          <table class="scan-edit-table">
            <thead>
              <tr>
                <th>Test Name</th>
                <th>Value</th>
                <th>Unit</th>
                <th>Min</th>
                <th>Max</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody id="multiResRowsBody"></tbody>
          </table>
        </div>

        <div class="form-group">
          <label>Attach Lab Result Image / PDF (Optional — applies to saved rows, stored in R2)</label>
          <input id="fResultImage" type="file" accept=".jpg,.jpeg,.png,.pdf" class="fluent-input" />
        </div>

        <div class="drawer-footer">
          <button type="button" class="btn btn-subtle" onclick="closeDrawer()">Cancel</button>
          <button type="submit" id="btnSaveMultiResults" class="btn btn-primary">Save 0 Results</button>
        </div>
      </form>
    `
  );

  const getFilledCount = () => rows.filter((r) => r.testName.trim() && String(r.value ?? "").trim() !== "").length;

  const updateSummaryButtons = () => {
    const filledCnt = getFilledCount();
    const saveBtn = document.getElementById("btnSaveMultiResults");
    if (saveBtn) saveBtn.textContent = filledCnt === 1 ? "Save 1 Result" : `Save ${filledCnt} Results`;
    const filledBtn = document.getElementById("btnToggleFilledOnly");
    if (filledBtn) {
      filledBtn.textContent = showFilledOnly ? `Showing Filled (${filledCnt})` : `Filled (${filledCnt})`;
      filledBtn.classList.toggle("btn-primary", showFilledOnly);
      filledBtn.classList.toggle("btn-subtle", !showFilledOnly);
    }
  };

  const renderRows = (focusFirstCustom = false) => {
    const tbody = document.getElementById("multiResRowsBody");
    const q = filterText.trim().toLowerCase();
    const visibleIndexes = [];
    rows.forEach((r, idx) => {
      const hasVal = String(r.value ?? "").trim() !== "";
      if (showFilledOnly && !hasVal) return;
      if (filterCat && (r.category || "Other") !== filterCat) return;
      if (q && !r.testName.toLowerCase().includes(q) && !(r.category || "").toLowerCase().includes(q)) return;
      visibleIndexes.push(idx);
    });

    updateSummaryButtons();

    if (!visibleIndexes.length) {
      tbody.innerHTML = `<tr><td colspan="7" class="muted" style="text-align:center; padding:16px">No matching tests. Clear the filter or click "+ Custom Test".</td></tr>`;
      return;
    }

    tbody.innerHTML = visibleIndexes
      .map((idx) => {
        const r = rows[idx];
        const rawVal = String(r.value ?? "").trim();
        const hasVal = rawVal !== "";
        const isNum = hasVal && !Number.isNaN(Number(rawVal));
        const stHtml = hasVal
          ? renderStatusBadge(isNum ? calcClientStatus(rawVal, r.normalMin, r.normalMax) : "Normal")
          : `<span class="muted">—</span>`;
        return `
          <tr class="${hasVal ? "multi-res-filled" : ""}" data-row-idx="${idx}">
            <td>
              ${
                r.isCustom
                  ? `<input class="fluent-input scan-cell multi-res-cell" style="min-width:150px" list="catalogList"
                            data-idx="${idx}" data-field="testName" value="${esc(r.testName)}" placeholder="Enter test name..." />`
                  : `<div><strong>${esc(r.testName)}</strong><div class="muted" style="font-size:10.5px">${esc(r.category || "")}</div></div>`
              }
            </td>
            <td>
              <input class="fluent-input scan-cell multi-res-cell" style="width:86px" inputmode="decimal"
                     data-idx="${idx}" data-field="value" value="${esc(r.value)}" placeholder="Enter..." />
            </td>
            <td>
              <input class="fluent-input scan-cell multi-res-cell" style="width:76px"
                     data-idx="${idx}" data-field="unit" value="${esc(r.unit)}" placeholder="Unit" />
            </td>
            <td>
              <input class="fluent-input scan-cell multi-res-cell" style="width:66px" type="number" step="0.01"
                     data-idx="${idx}" data-field="normalMin" value="${esc(r.normalMin)}" />
            </td>
            <td>
              <input class="fluent-input scan-cell multi-res-cell" style="width:66px" type="number" step="0.01"
                     data-idx="${idx}" data-field="normalMax" value="${esc(r.normalMax)}" />
            </td>
            <td data-status-cell="${idx}">${stHtml}</td>
            <td>
              ${r.isCustom ? `<button type="button" class="icon-btn" style="color:#D13438; font-size:16px" data-rm-multi="${idx}" title="Remove custom row">&times;</button>` : ""}
            </td>
          </tr>
        `;
      })
      .join("");

    tbody.querySelectorAll(".multi-res-cell").forEach((inp) => {
      const syncField = (e, autoFillCatalog) => {
        const i = Number(e.target.dataset.idx);
        const f = e.target.dataset.field;
        rows[i][f] = e.target.value;
        if (autoFillCatalog && f === "testName") {
          const found = catalogList.find((c) => c.test_name.toLowerCase() === e.target.value.trim().toLowerCase());
          if (found) {
            rows[i].unit = found.default_unit || "";
            rows[i].normalMin = found.normal_min ?? "";
            rows[i].normalMax = found.normal_max ?? "";
            renderRows(false);
            return;
          }
        }
        const rawVal = String(rows[i].value ?? "").trim();
        const hasVal = rawVal !== "";
        const tr = tbody.querySelector(`tr[data-row-idx="${i}"]`);
        if (tr) tr.classList.toggle("multi-res-filled", hasVal);
        const stCell = tbody.querySelector(`[data-status-cell="${i}"]`);
        if (stCell) {
          const isNum = hasVal && !Number.isNaN(Number(rawVal));
          stCell.innerHTML = hasVal
            ? renderStatusBadge(isNum ? calcClientStatus(rawVal, rows[i].normalMin, rows[i].normalMax) : "Normal")
            : `<span class="muted">—</span>`;
        }
        updateSummaryButtons();
      };
      inp.addEventListener("input", (e) => syncField(e, false));
      inp.addEventListener("change", (e) => syncField(e, true));
    });

    tbody.querySelectorAll("[data-rm-multi]").forEach((btn) => {
      btn.addEventListener("click", () => {
        rows.splice(Number(btn.dataset.rmMulti), 1);
        renderRows(false);
      });
    });

    if (focusFirstCustom) {
      const firstInp = tbody.querySelector('input[data-field="testName"]');
      if (firstInp) firstInp.focus();
    }
  };

  renderRows(false);

  document.getElementById("multiResSearch").addEventListener("input", (e) => {
    filterText = e.target.value;
    renderRows(false);
  });
  document.getElementById("multiResCatFilter").addEventListener("change", (e) => {
    filterCat = e.target.value;
    renderRows(false);
  });
  document.getElementById("btnToggleFilledOnly").addEventListener("click", () => {
    showFilledOnly = !showFilledOnly;
    renderRows(false);
  });
  document.getElementById("btnAddMultiResRow").addEventListener("click", () => {
    filterText = "";
    filterCat = "";
    showFilledOnly = false;
    document.getElementById("multiResSearch").value = "";
    document.getElementById("multiResCatFilter").value = "";
    rows.unshift({ testName: "", category: "Custom", value: "", unit: "", normalMin: "", normalMax: "", isCustom: true });
    renderRows(true);
  });

  document.getElementById("resultForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const targetPid = document.getElementById("multiResPatient").value;
    const testDate = document.getElementById("multiResDate").value;
    const validItems = rows
      .filter((r) => r.testName.trim() && String(r.value ?? "").trim() !== "")
      .map((r) => {
        const rawVal = String(r.value ?? "").trim();
        const isNum = rawVal !== "" && !Number.isNaN(Number(rawVal));
        return {
          testName: r.testName.trim(),
          resultValue: isNum ? Number(rawVal) : null,
          qualitativeValue: !isNum && rawVal ? rawVal : null,
          unit: String(r.unit || "").trim(),
          normalMin: r.normalMin === "" || r.normalMin === null ? null : Number(r.normalMin),
          normalMax: r.normalMax === "" || r.normalMax === null ? null : Number(r.normalMax),
        };
      });

    if (!validItems.length) {
      notify("Please enter a Value for at least one test before saving.", "error");
      return;
    }

    const saveBtn = document.getElementById("btnSaveMultiResults");
    saveBtn.disabled = true;
    try {
      let savedImgPath = "";
      const imgInput = document.getElementById("fResultImage");
      if (imgInput && imgInput.files && imgInput.files[0]) {
        let imgFile = imgInput.files[0];
        if (typeof compressImageIfNeeded === "function") {
          imgFile = await compressImageIfNeeded(imgFile, { maxDim: 1800, quality: 0.85, minBytes: 800 * 1024 });
        }
        const upFd = new FormData();
        upFd.append("file", imgFile, imgFile.name);
        const upRes = await api("/api/results/upload-image", { method: "POST", body: upFd });
        savedImgPath = upRes.image_path || "";
      }

      const res = await api("/api/results/batch", {
        method: "POST",
        body: JSON.stringify({
          patient_id: targetPid,
          appointment_id: apptId,
          image_path: savedImgPath,
          test_date: testDate,
          items: validItems,
          source: "Manual",
        }),
      });
      notify(`Saved ${res.savedCount} test result(s) with automatic status.`);
      closeDrawer();
      if (typeof resumeAppointmentDrawerIfPending === "function" && resumeAppointmentDrawerIfPending()) return;
      renderCurrentScreen();
    } catch (err) {
      notify(err.message, "error");
    } finally {
      saveBtn.disabled = false;
    }
  });
}

async function deleteResult(rid) {
  if (!confirm(`Delete test result ${rid}?`)) return;
  try {
    await api(`/api/results/${encodeURIComponent(rid)}`, { method: "DELETE" });
    notify("Test result deleted.");
    renderCurrentScreen();
  } catch (err) {
    notify(err.message, "error");
  }
}

// ============================================================================
// AUTO-READ ANY CLINIC LAB IMAGE / PDF / FILE (FLAT RIGHT-SIDE DRAWER)
// ============================================================================
async function openAutoScanResultDrawer(defaultPid = "", defaultApptId = "") {
  const patients = await api("/api/patients");
  const lockedPid = Boolean(defaultPid);
  const selectedPid = defaultPid || (patients[0]?.patient_id || "");
  const drawerPanel = document.querySelector(".drawer-panel");
  if (drawerPanel) drawerPanel.classList.add("drawer-wide");

  openDrawer(
    defaultApptId ? `Auto-Read Lab Report (${defaultApptId})` : "Auto-Read Clinic Lab Report (Any Template)",
    `
      <div class="drawer-form">
        <p class="muted">
          Upload a lab report <strong>image (JPG, PNG)</strong>, <strong>PDF</strong>, or <strong>Excel/CSV</strong> from any clinic.
          The system automatically detects test names, values, units, and each clinic's printed Reference Range.
        </p>

        <form id="autoScanUploadForm" class="scan-upload-box">
          <div class="form-grid">
            <div class="form-group full">
              <label>Upload Report Image or File <span class="req">*</span></label>
              <input name="file" id="scanFileInput" type="file" accept=".jpg,.jpeg,.png,.webp,.pdf,.txt,.csv,.xlsx,.xlsm" class="fluent-input" required />
            </div>
          </div>
          <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; margin-top:10px; flex-wrap:wrap">
            <span id="scanEngineBadge" class="muted" style="font-size:12px">Engine: Auto (AI Vision / Windows &amp; macOS OCR / Multi-Page PDF)</span>
            <button type="submit" id="btnRunAutoScan" class="btn btn-primary btn-sm">&#9889; Auto-Extract Results</button>
          </div>
        </form>

        <div id="scanReviewSection" class="hidden">
          <div id="scanMetaBanner" class="scan-meta-banner"></div>

          <div class="form-grid" style="margin-top:12px">
            <div class="form-group">
              <label>Assign to Patient <span class="req">*</span></label>
              <select id="scanPatientSelect" class="fluent-select" ${lockedPid ? "disabled" : ""}>
                ${patients.map((p) => `<option value="${esc(p.patient_id)}" ${p.patient_id === selectedPid ? "selected" : ""}>${esc(p.full_name)} (${esc(p.patient_id)})</option>`).join("")}
              </select>
            </div>
            <div class="form-group">
              <label>Test Date <span class="req">*</span></label>
              <input id="scanTestDate" type="date" class="fluent-input" value="${new Date().toISOString().slice(0, 10)}" />
            </div>
          </div>

          <div style="display:flex; justify-content:space-between; align-items:center; margin:14px 0 8px">
            <strong style="font-size:13.5px">Extracted Test Results (<span id="scanRowCount">0</span>)</strong>
            <button type="button" id="btnScanAddRow" class="btn btn-outline btn-sm">+ Add Row</button>
          </div>

          <div class="table-wrap" style="max-height:300px; overflow-y:auto">
            <table class="scan-edit-table">
              <thead>
                <tr><th>Test Name</th><th>Value</th><th>Unit</th><th>Min</th><th>Max</th><th>Status</th><th></th></tr>
              </thead>
              <tbody id="scanRowsBody"></tbody>
            </table>
          </div>

          <details style="margin-top:10px">
            <summary class="muted" style="cursor:pointer; font-size:12px">View Raw OCR Text</summary>
            <pre id="scanRawText" class="scan-raw-pre"></pre>
          </details>

          <div class="drawer-footer">
            <button type="button" class="btn btn-subtle" onclick="closeAutoScanDrawer()">Cancel</button>
            <button type="button" id="btnSaveScanBatch" class="btn btn-primary">Save All Results</button>
          </div>
        </div>

        ${
          state.caps.canManageApiKeys
            ? `<div style="margin-top:6px; border-top:1px solid var(--border-subtle); padding-top:10px; font-size:12px" class="muted">
                 Need to configure Groq / Gemini API Key?
                 <a href="/settings/api-keys" onclick="event.preventDefault(); closeAutoScanDrawer(); navigate('api_keys');" style="color:var(--blue-primary); font-weight:600">Open Settings &rarr; API Keys</a>
               </div>`
            : ""
        }
      </div>
    `
  );

  let extractedRows = [];
  let scannedFileToSave = null;

  const renderScanRows = () => {
    const tbody = document.getElementById("scanRowsBody");
    document.getElementById("scanRowCount").textContent = String(extractedRows.length);
    if (!extractedRows.length) {
      tbody.innerHTML = `<tr><td colspan="7" class="muted">No rows detected yet. Click "+ Add Row" or configure AI Vision Key for faded scans.</td></tr>`;
      return;
    }
    tbody.innerHTML = extractedRows
      .map((r, idx) => {
        const st = calcClientStatus(r.resultValue ?? "", r.normalMin ?? "", r.normalMax ?? "");
        return `
          <tr>
            <td><input class="fluent-input scan-cell" data-idx="${idx}" data-field="testName" value="${esc(r.testName || "")}" /></td>
            <td><input class="fluent-input scan-cell" style="width:76px" type="number" step="0.01" data-idx="${idx}" data-field="resultValue" value="${esc(r.resultValue ?? "")}" /></td>
            <td><input class="fluent-input scan-cell" style="width:78px" data-idx="${idx}" data-field="unit" value="${esc(r.unit || "")}" /></td>
            <td><input class="fluent-input scan-cell" style="width:66px" type="number" step="0.01" data-idx="${idx}" data-field="normalMin" value="${esc(r.normalMin ?? "")}" /></td>
            <td><input class="fluent-input scan-cell" style="width:66px" type="number" step="0.01" data-idx="${idx}" data-field="normalMax" value="${esc(r.normalMax ?? "")}" /></td>
            <td>${renderStatusBadge(st)}</td>
            <td><button type="button" class="icon-btn" style="color:#D13438; font-size:16px" data-rm-scan="${idx}">&times;</button></td>
          </tr>`;
      })
      .join("");

    tbody.querySelectorAll(".scan-cell").forEach((inp) => {
      inp.addEventListener("change", (e) => {
        const i = Number(e.target.dataset.idx);
        const f = e.target.dataset.field;
        extractedRows[i][f] = e.target.type === "number" ? (e.target.value === "" ? null : Number(e.target.value)) : e.target.value;
        renderScanRows();
      });
    });
    tbody.querySelectorAll("[data-rm-scan]").forEach((btn) => {
      btn.addEventListener("click", () => {
        extractedRows.splice(Number(btn.dataset.rmScan), 1);
        renderScanRows();
      });
    });
  };

  document.getElementById("btnScanAddRow").addEventListener("click", () => {
    extractedRows.push({ testName: "", resultValue: null, unit: "", normalMin: null, normalMax: null });
    renderScanRows();
  });

  document.getElementById("autoScanUploadForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fileInput = document.getElementById("scanFileInput");
    const file = fileInput.files[0];
    if (!file) return;

    const ext = file.name.split(".").pop().toLowerCase();
    // If Excel/CSV file, delegate directly to Flow 1 Excel Import!
    if (["xlsm", "xlsx", "csv"].includes(ext)) {
      try {
        const res = await api("/api/flows/excel-import", { method: "POST", body: new FormData(e.target) });
        notify(`Imported (${res.format}): ${res.resultsCreated} test results.`);
        closeAutoScanDrawer();
        renderCurrentScreen();
      } catch (err) {
        notify(err.message, "error");
      }
      return;
    }

    const btn = document.getElementById("btnRunAutoScan");
    btn.disabled = true;
    btn.textContent = "Reading report...";
    try {
      const fd = new FormData(e.target);
      let uploadFile = file;
      if (typeof compressImageIfNeeded === "function") {
        const compressed = await compressImageIfNeeded(file, { maxDim: 1800, quality: 0.85, minBytes: 800 * 1024 });
        if (compressed !== file) {
          fd.set("file", compressed, compressed.name);
          uploadFile = compressed;
        }
      }
      scannedFileToSave = uploadFile;
      const data = await api("/api/flows/ocr-preview", { method: "POST", body: fd });
      document.getElementById("scanEngineBadge").textContent = `Engine: ${data.engine}`;
      document.getElementById("scanReviewSection").classList.remove("hidden");

      const m = data.metadata || {};
      const parts = [
        m.clinicName ? `<strong>Clinic:</strong> ${esc(m.clinicName)}` : "",
        m.patientName ? `<strong>Name:</strong> ${esc(m.patientName)}` : "",
        m.patientId ? `<strong>ID:</strong> ${esc(m.patientId)}` : "",
        m.diagnosis ? `<strong>Diagnosis:</strong> ${esc(m.diagnosis)}` : "",
      ].filter(Boolean);
      document.getElementById("scanMetaBanner").innerHTML = parts.length
        ? parts.join(" &nbsp;·&nbsp; ")
        : "Report scanned — verify the extracted rows below before saving.";

      if (m.testDate) document.getElementById("scanTestDate").value = m.testDate;
      if (!lockedPid && (m.patientId || m.patientName)) {
        const match = patients.find(
          (p) =>
            (m.patientId && p.patient_id.toLowerCase() === m.patientId.toLowerCase()) ||
            (m.patientName && p.full_name.toLowerCase().includes(m.patientName.toLowerCase()))
        );
        if (match) document.getElementById("scanPatientSelect").value = match.patient_id;
      }

      document.getElementById("scanRawText").textContent = data.ocrPreview || "";
      extractedRows = data.extractedResults || [];
      renderScanRows();
      if (data.aiError) {
        notify(`AI Vision fallback (${data.aiError})`, "error");
      } else {
        notify(`Extracted ${extractedRows.length} test result(s) using ${data.engine}.`, "info");
      }
    } catch (err) {
      notify(err.message, "error");
    } finally {
      btn.disabled = false;
      btn.textContent = "⚡ Auto-Extract Results";
    }
  });

  document.getElementById("btnSaveScanBatch").addEventListener("click", async () => {
    const pid = document.getElementById("scanPatientSelect").value;
    const tdate = document.getElementById("scanTestDate").value;
    const valid = extractedRows.filter((r) => r.testName && r.testName.trim());
    if (!valid.length) {
      notify("Add at least one test result row before saving.", "error");
      return;
    }
    try {
      let savedImgPath = "";
      if (scannedFileToSave) {
        const upFd = new FormData();
        upFd.append("file", scannedFileToSave, scannedFileToSave.name);
        const upRes = await api("/api/results/upload-image", { method: "POST", body: upFd });
        savedImgPath = upRes.image_path || "";
      }
      const res = await api("/api/results/batch", {
        method: "POST",
        body: JSON.stringify({
          patient_id: pid,
          appointment_id: defaultApptId || "",
          image_path: savedImgPath,
          test_date: tdate,
          items: valid,
          source: "Auto Lab Scan",
        }),
      });
      notify(`Saved ${res.savedCount} test result(s) for patient ${pid}.`);
      closeAutoScanDrawer();
      if (typeof resumeAppointmentDrawerIfPending === "function" && resumeAppointmentDrawerIfPending()) return;
      renderCurrentScreen();
    } catch (err) {
      notify(err.message, "error");
    }
  });

  const saveKeyBtn = document.getElementById("btnSaveAiKey");
  if (saveKeyBtn) {
    saveKeyBtn.addEventListener("click", async () => {
      const apiKey = document.getElementById("aiOcrKeyInput").value.trim();
      try {
        await api("/api/settings/ai-ocr", { method: "PUT", body: JSON.stringify({ api_key: apiKey }) });
        const label = apiKey.startsWith("gsk_") ? "Groq AI Vision" : "Gemini AI Vision";
        notify(apiKey ? `${label} key saved! Click Auto-Extract Results to read with AI.` : "AI Vision key cleared.");
      } catch (err) {
        notify(err.message, "error");
      }
    });
  }
}

function closeAutoScanDrawer() {
  const drawerPanel = document.querySelector(".drawer-panel");
  if (drawerPanel) drawerPanel.classList.remove("drawer-wide");
  closeDrawer();
}

