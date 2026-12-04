// ============================================================================
// FLOW 1 (EXCEL IMPORT) & FLOW 2 (OCR MEDICAL REPORT) MODALS
// ============================================================================
function openExcelImportModal() {
  openModal(
    "Flow 1: Excel Import (Doctor .xlsm Workbook or Standard 7-Col Table)",
    `
      <p class="muted" style="margin-bottom:14px">
        Upload either a <strong>Doctor Clinical Workbook (.xlsm / .xlsx)</strong> like <code>2073- MORM Pheareach M29.xlsm</code>
        or a standard 7-column table (<code>PatientID, TestName, ResultValue, Unit, NormalMin, NormalMax, TestDate</code>).
      </p>
      <form id="excelImportForm" class="form-grid">
        <div class="form-group full">
          <label>Select Excel / CSV File <span class="req">*</span></label>
          <input name="file" type="file" accept=".xlsm,.xlsx,.csv" class="fluent-input" required />
        </div>
        <div class="form-group full" style="flex-direction:row; justify-content:flex-end; gap:10px">
          <button type="button" class="btn btn-subtle" onclick="closeModal()">Cancel</button>
          <button type="submit" class="btn btn-primary">Run Excel Import Flow</button>
        </div>
      </form>
    `
  );

  document.getElementById("excelImportForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const res = await api("/api/flows/excel-import", { method: "POST", body: new FormData(e.target) });
      notify(`Imported (${res.format}): ${res.resultsCreated} test results, ${res.visitsCreated} visits, ${res.reportsCreated} reports.`);
      closeModal();
      if (res.patientId) navigate("patient-detail", { patientId: res.patientId });
      else renderCurrentScreen();
    } catch (err) {
      notify(err.message, "error");
    }
  });
}

async function openOcrModal() {
  const patients = await api("/api/patients");
  openModal(
    "Flow 2: OCR Medical Report Extraction",
    `
      <p class="muted" style="margin-bottom:12px">
        Upload a scanned lab report (JPG/PNG/PDF) or paste extracted lab text. Recognized biomarkers are automatically matched to normal ranges and saved to <strong>TestResults</strong>.
      </p>
      <form id="ocrForm" class="form-grid">
        <div class="form-group">
          <label>Patient <span class="req">*</span></label>
          <select name="patient_id" class="fluent-select" required>
            ${patients.map((p) => `<option value="${esc(p.patient_id)}">${esc(p.full_name)} (${esc(p.patient_id)})</option>`).join("")}
          </select>
        </div>
        <div class="form-group">
          <label>Test Date</label>
          <input name="test_date" type="date" class="fluent-input" value="${new Date().toISOString().slice(0, 10)}" />
        </div>
        <div class="form-group full">
          <label>Upload Report Image / PDF (Optional)</label>
          <input name="file" type="file" accept=".jpg,.jpeg,.png,.pdf,.txt" class="fluent-input" />
        </div>
        <div class="form-group full">
          <label>OCR Text / Lab Report Snippet</label>
          <textarea name="ocr_text" rows="4" class="fluent-textarea" placeholder="Example:&#10;Glucose: 142 mg/dL&#10;HbA1c: 6.5 %&#10;Hemoglobin: 11.4 g/dL&#10;CRP: 28.5 mg/L"></textarea>
        </div>
        <div class="form-group full" style="flex-direction:row; justify-content:flex-end; gap:10px">
          <button type="button" class="btn btn-subtle" onclick="closeModal()">Cancel</button>
          <button type="submit" class="btn btn-primary">Extract &amp; Save Results</button>
        </div>
      </form>
    `
  );

  document.getElementById("ocrForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const res = await api("/api/flows/ocr-extract", { method: "POST", body: new FormData(e.target) });
      notify(`OCR Flow extracted and saved ${res.extractedCount} test result(s).`);
      closeModal();
      navigate("patient-detail", { patientId: res.patientId });
    } catch (err) {
      notify(err.message, "error");
    }
  });
}

