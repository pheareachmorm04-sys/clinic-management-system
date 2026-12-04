// ============================================================================
// PATIENT IMAGING & NON-BLOOD REPORTS (X-RAY, CT SCAN, MRI, ULTRASOUND, ECG, ETC.)
// ============================================================================
const IMAGING_REPORT_TYPES = ["X-Ray", "CT Scan", "MRI", "Ultrasound", "ECG", "Endoscopy", "Other"];

function renderReportsTable(rows, showPatient) {
  return DataTable.render(showPatient ? "reports" : "patient_reports", rows);
}

async function openUploadReportModal(defaultPid = "", defaultApptId = "") {
  const patients = await api("/api/patients");
  const lockedPid = Boolean(defaultPid);
  const selectedPid = defaultPid || (patients[0]?.patient_id || "");

  openDrawer(
    defaultApptId ? `Upload Scan / Report (${defaultApptId})` : "Upload Imaging / Medical Report",
    `
      <form id="uploadReportForm" class="drawer-form">
        <input type="hidden" name="appointment_id" value="${esc(defaultApptId)}" />
        ${defaultApptId ? `<div class="appt-summary-strip" style="margin-bottom:4px"><span><strong>Linked Appointment:</strong> <span class="badge badge-info">${esc(defaultApptId)}</span></span></div>` : ""}
        <p class="muted">
          Upload non-blood clinical documents such as <strong>X-Ray, CT Scan, MRI, Ultrasound, ECG, Endoscopy</strong>, or other scan reports (JPG, PNG, PDF).
        </p>
        <div class="form-group">
          <label>Patient <span class="req">*</span></label>
          <select name="patient_id" class="fluent-select" ${lockedPid ? "disabled" : ""} required>
            ${patients.map((p) => `<option value="${esc(p.patient_id)}" ${p.patient_id === selectedPid ? "selected" : ""}>${esc(p.full_name)} (${esc(p.patient_id)})</option>`).join("")}
          </select>
          ${lockedPid ? `<input type="hidden" name="patient_id" value="${esc(selectedPid)}" />` : ""}
        </div>
        <div class="form-grid">
          <div class="form-group">
            <label>Report / Scan Type <span class="req">*</span></label>
            <select name="report_type" class="fluent-select" required>
              ${IMAGING_REPORT_TYPES.map((t) => `<option value="${t}">${t}</option>`).join("")}
            </select>
          </div>
          <div class="form-group">
            <label>Report Date</label>
            <input name="upload_date" type="date" class="fluent-input" value="${new Date().toISOString().slice(0, 10)}" />
          </div>
        </div>
        <div class="form-group">
          <label>Attachment (JPG, PNG, PDF)</label>
          <input name="file" type="file" accept=".jpg,.jpeg,.png,.pdf" class="fluent-input" />
        </div>
        <div class="form-group">
          <label>Findings / Clinical Notes</label>
          <textarea name="notes" rows="4" class="fluent-textarea" placeholder="Radiologist impression, scan summary, or clinical notes..."></textarea>
        </div>
        <div class="drawer-footer">
          <button type="button" class="btn btn-subtle" onclick="closeDrawer()">Cancel</button>
          <button type="submit" class="btn btn-primary">Upload Report</button>
        </div>
      </form>
    `
  );

  document.getElementById("uploadReportForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const fd = new FormData(e.target);
      const file = fd.get("file");
      if (file && file.size && typeof compressImageIfNeeded === "function") {
        const compressed = await compressImageIfNeeded(file, { maxDim: 2000, quality: 0.88, minBytes: 800 * 1024 });
        if (compressed !== file) {
          fd.set("file", compressed, compressed.name);
        }
      }
      await api("/api/reports", { method: "POST", body: fd });
      notify("Imaging / medical report uploaded successfully.");
      closeDrawer();
      if (typeof resumeAppointmentDrawerIfPending === "function" && resumeAppointmentDrawerIfPending()) return;
      renderCurrentScreen();
    } catch (err) {
      notify(err.message, "error");
    }
  });
}

function previewAttachment(rid, fileName, mime) {
  const url = `/api/reports/${encodeURIComponent(rid)}/view`;
  const isPdf = fileName.toLowerCase().endsWith(".pdf") || mime.includes("pdf");
  openModal(
    `Attachment: ${fileName}`,
    isPdf
      ? `<iframe src="${url}" style="width:100%;height:70vh;border:1px solid #ddd"></iframe>`
      : `<img src="${url}" alt="${esc(fileName)}" style="max-width:100%;border-radius:6px" />`
  );
}

async function deleteReport(rid) {
  if (!confirm(`Delete medical report ${rid}?`)) return;
  try {
    await api(`/api/reports/${encodeURIComponent(rid)}`, { method: "DELETE" });
    notify("Report deleted.");
    renderCurrentScreen();
  } catch (err) {
    notify(err.message, "error");
  }
}
