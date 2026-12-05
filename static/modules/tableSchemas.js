/**
 * Declarative Table Column Schemas Module
 * Each table defines its database columns (excluding internal auto-increment `id`),
 * default visibility, and cell renderer in one central place.
 */
(function (global) {
  "use strict";

  function esc(val) {
    return String(val ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  }

  function statusBadge(status) {
    return `<span class="badge badge-${esc(status)}">${esc(status)}</span>`;
  }

  function patientTypeBadge(pt) {
    if (!pt) return "—";
    const cls = pt === "Home" ? "badge-Normal" : "badge-info";
    return `<span class="badge ${cls}">${esc(pt)}</span>`;
  }

  function chronicBadge(val) {
    const clean = String(val || "").trim();
    return clean ? `<span class="badge badge-Low">${esc(clean)}</span>` : "—";
  }

  const TABLE_SCHEMAS = {
    patients: {
      emptyText: "No matching patients found.",
      rowAttrs: (p) => `class="clickable" onclick="navigate('patient-detail', {patientId: '${esc(p.patient_id)}'})"`,
      columns: [
        { key: "patient_id", label: "PatientID", defaultVisible: true, render: (p) => `<strong>${esc(p.patient_id)}</strong>` },
        { key: "full_name", label: "FullName", defaultVisible: true, render: (p) => esc(p.full_name) },
        { key: "gender", label: "Gender", defaultVisible: true, render: (p) => esc(p.gender) },
        { key: "patient_type", label: "Patient Type", defaultVisible: true, render: (p) => patientTypeBadge(p.patient_type) },
        { key: "dob", label: "DOB", defaultVisible: false, render: (p) => esc(p.dob || "—") },
        { key: "phone", label: "Phone", defaultVisible: true, render: (p) => esc(p.phone || "—") },
        { key: "address", label: "Address", defaultVisible: false, render: (p) => esc(p.address || "—") },
        { key: "blood_group", label: "Blood Group", defaultVisible: true, render: (p) => (p.blood_group ? `<span class="badge badge-info">${esc(p.blood_group)}</span>` : "—") },
        { key: "height_cm", label: "Height (cm)", defaultVisible: false, render: (p) => esc(p.height_cm ?? "—") },
        { key: "weight_kg", label: "Weight (kg)", defaultVisible: false, render: (p) => esc(p.weight_kg ?? "—") },
        { key: "chronic_condition", label: "Chronic Condition", defaultVisible: true, render: (p) => chronicBadge(p.chronic_condition) },
        { key: "medical_history", label: "Medical History", defaultVisible: false, render: (p) => esc(p.medical_history || "—") },
        { key: "created_date", label: "Created Date", defaultVisible: false, render: (p) => esc(p.created_date || "—") },
        { key: "test_count", label: "Tests", defaultVisible: true, render: (p) => esc(p.test_count ?? 0) },
        {
          key: "abnormal_count",
          label: "Abnormal",
          defaultVisible: true,
          render: (p) => (p.abnormal_count > 0 ? `<span class="badge badge-High">${p.abnormal_count}</span>` : `<span class="badge badge-Normal">0</span>`),
        },
        { key: "report_count", label: "Reports", defaultVisible: false, render: (p) => esc(p.report_count ?? 0) },
        {
          key: "actions",
          label: "Actions",
          defaultVisible: true,
          sortable: false,
          searchable: false,
          tdAttrs: () => `style="white-space:nowrap" onclick="event.stopPropagation()"`,
          render: (p, ctx) => `
            <button class="btn btn-subtle btn-sm" onclick="navigate('patient-detail', {patientId: '${esc(p.patient_id)}'})">Open</button>
            ${ctx.caps.canWriteAppointments ? `<button class="btn btn-primary btn-sm" onclick="openPatientAppointmentDrawer('${esc(p.patient_id)}')" title="Add patient to Appointment">+ Appt</button>` : ""}
            ${ctx.caps.canWritePatients ? `<button class="btn btn-outline btn-sm" onclick='editPatientById(${JSON.stringify(p)})'>Edit</button>` : ""}
          `,
        },
      ],
    },

    results: {
      emptyText: "No test results found.",
      columns: [
        { key: "result_id", label: "ResultID", defaultVisible: false, render: (r) => esc(r.result_id) },
        {
          key: "patient",
          label: "Patient",
          defaultVisible: true,
          tdAttrs: (r) => `class="clickable" onclick="navigate('patient-detail',{patientId:'${esc(r.patient_id)}'})"`,
          render: (r) => `<strong>${esc(r.patient_name || r.patient_id)}</strong> <span class="muted">(${esc(r.patient_id)})</span>`,
        },
        { key: "test_name", label: "Test Name", defaultVisible: true, render: (r) => `<strong>${esc(r.test_name)}</strong>` },
        { key: "test_category", label: "Category", defaultVisible: false, render: (r) => esc(r.test_category || "—") },
        { key: "result_value", label: "Value", defaultVisible: true, render: (r) => `<strong>${r.result_value ?? esc(r.qualitative_value || "—")}</strong> ${esc(r.unit || "")}` },
        { key: "qualitative_value", label: "Qualitative", defaultVisible: false, render: (r) => esc(r.qualitative_value || "—") },
        { key: "unit", label: "Unit", defaultVisible: false, render: (r) => esc(r.unit || "—") },
        { key: "normal_min", label: "Normal Min", defaultVisible: false, render: (r) => esc(r.normal_min ?? "—") },
        { key: "normal_max", label: "Normal Max", defaultVisible: false, render: (r) => esc(r.normal_max ?? "—") },
        {
          key: "normal_range",
          label: "Normal Range",
          defaultVisible: true,
          render: (r) => (r.normal_min !== null && r.normal_max !== null ? `${r.normal_min} – ${r.normal_max} ${esc(r.unit || "")}` : "—"),
        },
        { key: "test_date", label: "Test Date", defaultVisible: true, render: (r) => esc(r.test_date) },
        { key: "appointment_id", label: "Appointment", defaultVisible: true, render: (r) => (r.appointment_id ? `<span class="badge badge-info">${esc(r.appointment_id)}</span>` : `<span class="muted">—</span>`) },
        { key: "status", label: "Status", defaultVisible: true, render: (r) => statusBadge(r.status) },
        {
          key: "image_path",
          label: "Image",
          defaultVisible: true,
          sortable: false,
          searchable: false,
          render: (r) =>
            r.image_path
              ? `<button class="btn btn-subtle btn-sm" onclick="previewResultImage('${esc(r.result_id)}','${esc(r.image_path)}')" title="View attached lab image">&#128444; View</button>`
              : `<span class="muted">—</span>`,
        },
        { key: "source", label: "Source", defaultVisible: true, render: (r) => `<span class="muted">${esc(r.source || "Manual")}</span>` },
        { key: "created_at", label: "Created At", defaultVisible: false, render: (r) => esc(r.created_at || "—") },
        {
          key: "actions",
          label: "Actions",
          defaultVisible: true,
          sortable: false,
          searchable: false,
          render: (r, ctx) => `
            ${ctx.caps.canWriteResults ? `<button class="btn btn-outline btn-sm" onclick='openResultModal(${JSON.stringify(r)}, "${esc(r.patient_id)}")'>Edit</button>` : ""}
            ${ctx.caps.canDeleteResults ? `<button class="btn btn-danger btn-sm" onclick="deleteResult('${esc(r.result_id)}')">Del</button>` : ""}
          `,
        },
      ],
    },

    reports: {
      emptyText: "No medical reports uploaded.",
      columns: [
        { key: "report_id", label: "Report ID", defaultVisible: true, render: (r) => `<strong>${esc(r.report_id)}</strong>` },
        {
          key: "patient",
          label: "Patient",
          defaultVisible: true,
          render: (r) => `${esc(r.patient_name || r.patient_id)} <span class="muted">(${esc(r.patient_id)})</span>`,
        },
        { key: "report_type", label: "Type", defaultVisible: true, render: (r) => `<span class="badge badge-info">${esc(r.report_type)}</span>` },
        { key: "upload_date", label: "Upload Date", defaultVisible: true, render: (r) => esc(r.upload_date) },
        { key: "appointment_id", label: "Appointment", defaultVisible: true, render: (r) => (r.appointment_id ? `<span class="badge badge-info">${esc(r.appointment_id)}</span>` : `<span class="muted">—</span>`) },
        { key: "file_name", label: "Attachment", defaultVisible: true, render: (r) => (r.file_name ? esc(r.file_name) : `<span class="muted">Note only</span>`) },
        { key: "mime_type", label: "MIME Type", defaultVisible: false, render: (r) => esc(r.mime_type || "—") },
        { key: "file_size", label: "File Size", defaultVisible: false, render: (r) => (r.file_size ? `${Math.round(r.file_size / 1024)} KB` : "—") },
        { key: "notes", label: "Notes", defaultVisible: true, render: (r) => esc(r.notes || "—") },
        { key: "created_at", label: "Created At", defaultVisible: false, render: (r) => esc(r.created_at || "—") },
        {
          key: "actions",
          label: "Actions",
          defaultVisible: true,
          sortable: false,
          searchable: false,
          tdAttrs: () => `style="white-space:nowrap"`,
          render: (r, ctx) => `
            ${r.file_path ? `<button class="btn btn-outline btn-sm" onclick="previewAttachment('${esc(r.report_id)}','${esc(r.file_name)}','${esc(r.mime_type || "")}')">View</button>
            <a class="btn btn-subtle btn-sm" href="/api/reports/${encodeURIComponent(r.report_id)}/download">Download</a>` : ""}
            ${ctx.caps.canDeleteReports ? `<button class="btn btn-danger btn-sm" onclick="deleteReport('${esc(r.report_id)}')">Del</button>` : ""}
          `,
        },
      ],
    },

    dashboard_reports: {
      emptyText: "No reports uploaded yet.",
      rowAttrs: (r) => `class="clickable" onclick="navigate('patient-detail', {patientId: '${esc(r.patient_id)}'})"`,
      columns: [
        { key: "report_id", label: "Report ID", defaultVisible: true, render: (r) => `<strong>${esc(r.report_id)}</strong>` },
        {
          key: "patient",
          label: "Patient",
          defaultVisible: true,
          render: (r) => `${esc(r.patient_name || r.patient_id)} <span class="muted">(${esc(r.patient_id)})</span>`,
        },
        { key: "report_type", label: "Type", defaultVisible: true, render: (r) => `<span class="badge badge-info">${esc(r.report_type)}</span>` },
        { key: "upload_date", label: "Upload Date", defaultVisible: true, render: (r) => esc(r.upload_date) },
        { key: "file_name", label: "File Name", defaultVisible: false, render: (r) => esc(r.file_name || "—") },
        { key: "mime_type", label: "MIME Type", defaultVisible: false, render: (r) => esc(r.mime_type || "—") },
        { key: "file_size", label: "File Size", defaultVisible: false, render: (r) => (r.file_size ? `${Math.round(r.file_size / 1024)} KB` : "—") },
        { key: "notes", label: "Notes", defaultVisible: true, render: (r) => esc((r.notes || "").slice(0, 80)) },
        { key: "created_at", label: "Created At", defaultVisible: false, render: (r) => esc(r.created_at || "—") },
      ],
    },

    visits: {
      emptyText: "No clinical visits recorded yet. Import a Doctor Workbook (.xlsm) to populate longitudinal encounters.",
      columns: [
        { key: "visit_id", label: "Visit ID", defaultVisible: false, render: (v) => esc(v.visit_id || "—") },
        { key: "visit_date", label: "Date", defaultVisible: true, render: (v) => `<strong>${esc(v.visit_date)}</strong>` },
        { key: "chief_complaint", label: "Chief Complaint (CC)", defaultVisible: true, render: (v) => esc(v.chief_complaint || "—") },
        { key: "weight_kg", label: "Weight (kg)", defaultVisible: true, render: (v) => esc(v.weight_kg ?? "—") },
        { key: "blood_pressure", label: "Blood Pressure", defaultVisible: true, render: (v) => esc(v.blood_pressure || "—") },
        { key: "heart_rate", label: "Heart Rate (bpm)", defaultVisible: true, render: (v) => esc(v.heart_rate ?? "—") },
        { key: "sao2", label: "Oxygen Saturation (SpO2)", defaultVisible: false, render: (v) => (v.sao2 !== null && v.sao2 !== undefined ? `${v.sao2}%` : "—") },
        { key: "temperature_c", label: "Temperature (°C)", defaultVisible: true, render: (v) => (v.temperature_c !== null && v.temperature_c !== undefined ? `${v.temperature_c}°C` : "—") },
        { key: "blood_glucose", label: "Blood Glucose (mg/dL)", defaultVisible: true, render: (v) => (v.blood_glucose !== null && v.blood_glucose !== undefined ? `${v.blood_glucose} mg/dL` : "—") },
        { key: "diagnosis", label: "Diagnosis", defaultVisible: true, render: (v) => esc(v.diagnosis || "—") },
        { key: "management_plan", label: "Management Plan", defaultVisible: true, render: (v) => esc(v.management_plan || "—") },
      ],
    },

    users: {
      emptyText: "No users found.",
      columns: [
        { key: "username", label: "Username", defaultVisible: true, render: (u) => `<strong>${esc(u.username)}</strong>` },
        { key: "full_name", label: "Full Name", defaultVisible: true, render: (u) => esc(u.full_name) },
        { key: "email", label: "Email", defaultVisible: true, render: (u) => esc(u.email) },
        { key: "role", label: "Role", defaultVisible: true, render: (u) => `<span class="badge badge-info">${esc(u.role)}</span>` },
        {
          key: "is_active",
          label: "Status",
          defaultVisible: true,
          render: (u) => (u.is_active ? `<span class="badge badge-Normal">Active</span>` : `<span class="badge badge-Low">Inactive</span>`),
        },
        {
          key: "actions",
          label: "Actions",
          defaultVisible: true,
          sortable: false,
          searchable: false,
          tdAttrs: () => `style="white-space:nowrap"`,
          render: (u, ctx) => `
            ${ctx.caps.canManageUsers ? `<button class="btn btn-outline btn-sm" onclick='openUserModal(${JSON.stringify(u)})'>Edit</button>` : ""}
            ${ctx.caps.canManageUsers && u.username !== "admin" ? `<button class="btn btn-danger btn-sm" onclick="deleteUser(${u.id}, '${esc(u.username)}')">Del</button>` : ""}
          `,
        },
      ],
    },

    high_risk: {
      emptyText: "No high-risk patients in current filter.",
      rowAttrs: (p) => `class="clickable" onclick="navigate('patient-detail',{patientId:'${esc(p.patient_id)}'})"`,
      columns: [
        {
          key: "patient",
          label: "Patient",
          defaultVisible: true,
          render: (p) => `<strong>${esc(p.full_name)}</strong> <span class="muted">(${esc(p.patient_id)})</span>`,
        },
        { key: "gender", label: "Gender", defaultVisible: true, render: (p) => esc(p.gender) },
        {
          key: "critical_count",
          label: "Critical",
          defaultVisible: true,
          render: (p) => (p.critical_count > 0 ? `<span class="badge badge-Critical">${p.critical_count}</span>` : "0"),
        },
        { key: "abnormal_count", label: "Abnormal", defaultVisible: true, render: (p) => `<span class="badge badge-High">${p.abnormal_count}</span>` },
      ],
    },

    ai_providers: {
      emptyText: "No AI providers configured yet. Click '+ Add AI Provider' to add Groq, Gemini, OpenAI, or OpenRouter.",
      columns: [
        { key: "name", label: "AI Name", defaultVisible: true, render: (a) => `<strong>${esc(a.name)}</strong>` },
        { key: "provider", label: "Provider", defaultVisible: true, render: (a) => `<span class="badge badge-info">${esc(a.provider.toUpperCase())}</span>` },
        { key: "masked_key", label: "API Key", defaultVisible: true, render: (a) => `<code>${esc(a.masked_key || "—")}</code>` },
        { key: "model", label: "Model", defaultVisible: true, render: (a) => (a.model ? `<code>${esc(a.model)}</code>` : `<span class="muted">Auto</span>`) },
        { key: "base_url", label: "Base URL", defaultVisible: false, render: (a) => esc(a.base_url || "—") },
        {
          key: "is_default",
          label: "Default",
          defaultVisible: true,
          render: (a) => (a.is_default ? `<span class="badge badge-Normal">&#9733; Default</span>` : `<span class="muted">—</span>`),
        },
        {
          key: "is_active",
          label: "Status",
          defaultVisible: true,
          render: (a) => (a.is_active ? `<span class="badge badge-Normal">Active</span>` : `<span class="badge badge-Low">Inactive</span>`),
        },
        { key: "created_at", label: "Created At", defaultVisible: false, render: (a) => esc(a.created_at || "—") },
        {
          key: "actions",
          label: "Actions",
          defaultVisible: true,
          sortable: false,
          searchable: false,
          tdAttrs: () => `style="white-space:nowrap"`,
          render: (a, ctx) => `
            ${ctx.caps.canManageApiKeys && !a.is_default ? `<button class="btn btn-subtle btn-sm" onclick="setDefaultAiProvider(${a.id}, '${esc(a.name)}')">Set Default</button>` : ""}
            ${ctx.caps.canManageApiKeys ? `<button class="btn btn-outline btn-sm" onclick='openAiProviderDrawer(${JSON.stringify(a)})'>Edit</button>` : ""}
            ${ctx.caps.canManageApiKeys ? `<button class="btn btn-danger btn-sm" onclick="deleteAiProvider(${a.id}, '${esc(a.name)}')">Del</button>` : ""}
          `,
        },
      ],
    },
  };

  const STAGE_ORDER = ["Register", "Meet Doctor", "Consultant", "Test", "Give Medicine", "Finish"];

  function getDynamicStages() {
    if (typeof getActiveWorkflowStages === "function") return getActiveWorkflowStages();
    return STAGE_ORDER.map((name, idx) => ({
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
    }));
  }

  function stageBadge(stage) {
    const stages = getDynamicStages();
    const idx = stages.findIndex((s) => s.stage_name === stage);
    const num = idx >= 0 ? `${idx + 1}. ` : "";
    const tone = idx >= 0 ? (stages[idx].badge_tone || "info") : "info";
    return `<span class="badge badge-${esc(tone)}">${num}${esc(stage)}</span>`;
  }

  const FUNC_BTN_LABEL = {
    register: "Edit",
    doctor_checkup: "Checkup",
    order_test: "&#128203; Order Test",
    lab_testing: "&#129514; Lab / Testing",
    waiting_result: "&#129514; Upload Result",
    discuss_result: "&#128172; Discuss Result",
    give_medicine: "&#128138; Give Medicine",
    finish: "Checkup",
  };

  TABLE_SCHEMAS.appointments = {
    emptyText: "No appointments yet. Click '+ Register Appointment' to start a patient visit.",
    columns: [
      { key: "appointment_id", label: "Appt ID", defaultVisible: true, render: (a) => `<strong>${esc(a.appointment_id)}</strong>` },
      {
        key: "patient",
        label: "Patient",
        defaultVisible: true,
        tdAttrs: (a) => `class="clickable" onclick="navigate('patient-detail',{patientId:'${esc(a.patient_id)}'})"`,
        render: (a) => `<strong>${esc(a.patient_name || a.patient_id)}</strong> <span class="muted">(${esc(a.patient_id)})</span>`,
      },
      { key: "appointment_date", label: "Date", defaultVisible: true, render: (a) => esc(a.appointment_date) },
      { key: "appointment_time", label: "Time", defaultVisible: true, render: (a) => esc(a.appointment_time || "—") },
      { key: "doctor_name", label: "Doctor", defaultVisible: true, render: (a) => esc(a.doctor_name || "—") },
      { key: "stage", label: "Workflow Stage", defaultVisible: true, render: (a) => stageBadge(a.stage) },
      { key: "chief_complaint", label: "Chief Complaint", defaultVisible: true, render: (a) => esc(a.chief_complaint || "—") },
      { key: "vitals", label: "Vitals", defaultVisible: false, render: (a) => esc(a.vitals || "—") },
      { key: "diagnosis", label: "Diagnosis", defaultVisible: false, render: (a) => esc(a.diagnosis || "—") },
      { key: "ordered_tests", label: "Ordered Tests", defaultVisible: false, render: (a) => esc(a.ordered_tests || "—") },
      { key: "prescription", label: "Medicine / Rx", defaultVisible: false, render: (a) => esc(a.prescription || "—") },
      { key: "next_appointment_date", label: "Next Visit", defaultVisible: true, render: (a) => esc(a.next_appointment_date || "—") },
      { key: "patient_type", label: "Patient Type", defaultVisible: false, render: (a) => patientTypeBadge(a.patient_type) },
      { key: "chronic_condition", label: "Chronic Condition", defaultVisible: false, render: (a) => chronicBadge(a.chronic_condition) },
      { key: "phone", label: "Phone", defaultVisible: false, render: (a) => esc(a.phone || "—") },
      {
        key: "actions",
        label: "Actions",
        defaultVisible: true,
        sortable: false,
        searchable: false,
        tdAttrs: () => `style="white-space:nowrap"`,
        render: (a, ctx) => {
          const stages = getDynamicStages();
          const curIdx = stages.findIndex((s) => s.stage_name === a.stage);
          const stageCfg = curIdx >= 0 ? stages[curIdx] : null;
          const nextStage = curIdx >= 0 && curIdx < stages.length - 1 ? stages[curIdx + 1].stage_name : null;
          const canAct = ctx.caps.canWriteAppointments && (typeof canCurrentUserActOnStage !== "function" || canCurrentUserActOnStage(stageCfg));
          const fkey = stageCfg ? stageCfg.function_key : "doctor_checkup";
          const fnLabel = FUNC_BTN_LABEL[fkey] || "Open";

          if (!canAct) {
            return `
              <span class="muted" style="font-size:11.5px">&#128274; Restricted</span>
              ${ctx.caps.canDeleteAppointments ? `<button class="btn btn-danger btn-sm" onclick="deleteAppointment('${esc(a.appointment_id)}')">Del</button>` : ""}
            `;
          }
          if (fkey === "register") {
            return `
              <button class="btn btn-outline btn-sm" onclick='openAppointmentStageFunction(${JSON.stringify(a)},"register")'>Edit</button>
              ${nextStage ? `<button class="btn btn-primary btn-sm" onclick="advanceAppointmentStage('${esc(a.appointment_id)}','${esc(nextStage)}')" title="Move to ${esc(nextStage)}">${esc(nextStage)} &rarr;</button>` : ""}
              ${ctx.caps.canDeleteAppointments ? `<button class="btn btn-danger btn-sm" onclick="deleteAppointment('${esc(a.appointment_id)}')">Del</button>` : ""}
            `;
          }
          if (fkey === "waiting_result") {
            return `
              <button class="btn btn-outline btn-sm" onclick='openAppointmentStageFunction(${JSON.stringify(a)},"waiting_result")'>${fnLabel}</button>
              ${nextStage ? `<button class="btn btn-primary btn-sm" onclick="advanceAppointmentStage('${esc(a.appointment_id)}','${esc(nextStage)}')" title="Result received — send patient to ${esc(nextStage)}">${esc(nextStage)} &rarr;</button>` : ""}
              ${ctx.caps.canDeleteAppointments ? `<button class="btn btn-danger btn-sm" onclick="deleteAppointment('${esc(a.appointment_id)}')">Del</button>` : ""}
            `;
          }
          if (fkey === "order_test") {
            return `
              <button class="btn btn-outline btn-sm" onclick='openDoctorCheckupDrawer(${JSON.stringify(a)})'>Checkup</button>
              <button class="btn btn-primary btn-sm" onclick='openAppointmentStageFunction(${JSON.stringify(a)},"order_test")'>${fnLabel}</button>
              ${state.role === "Doctor" || state.role === "Admin" ? `<button class="btn btn-outline btn-sm" onclick='openSkipTestToMedicine(${JSON.stringify(a)})' title="No test needed — go straight to Give Medicine">&#128138; Give Medicine</button>` : ""}
              ${ctx.caps.canDeleteAppointments ? `<button class="btn btn-danger btn-sm" onclick="deleteAppointment('${esc(a.appointment_id)}')">Del</button>` : ""}
            `;
          }
          if (fkey === "finish") {
            return `
              <button class="btn btn-primary btn-sm" onclick='openVisitReportDrawer(${JSON.stringify(a)})' title="View & Print Completed Visit Report">&#128196; Visit Report</button>
              <button class="btn btn-outline btn-sm" onclick='openDoctorCheckupDrawer(${JSON.stringify(a)})'>Checkup</button>
              ${ctx.caps.canDeleteAppointments ? `<button class="btn btn-danger btn-sm" onclick="deleteAppointment('${esc(a.appointment_id)}')">Del</button>` : ""}
            `;
          }
          if (fkey === "lab_testing" || fkey === "discuss_result" || fkey === "give_medicine") {
            return `
              <button class="btn btn-outline btn-sm" onclick='openDoctorCheckupDrawer(${JSON.stringify(a)})'>Checkup</button>
              <button class="btn btn-primary btn-sm" onclick='openAppointmentStageFunction(${JSON.stringify(a)},"${esc(fkey)}")'>${fnLabel}</button>
              ${ctx.caps.canDeleteAppointments ? `<button class="btn btn-danger btn-sm" onclick="deleteAppointment('${esc(a.appointment_id)}')">Del</button>` : ""}
            `;
          }
          return `
            <button class="btn btn-outline btn-sm" onclick='openAppointmentStageFunction(${JSON.stringify(a)},"${esc(fkey)}")'>${fnLabel}</button>
            ${nextStage ? `<button class="btn btn-primary btn-sm" onclick="advanceAppointmentStage('${esc(a.appointment_id)}','${esc(nextStage)}')" title="Move to ${esc(nextStage)}">${esc(nextStage)} &rarr;</button>` : ""}
            ${ctx.caps.canDeleteAppointments ? `<button class="btn btn-danger btn-sm" onclick="deleteAppointment('${esc(a.appointment_id)}')">Del</button>` : ""}
          `;
        },
      },
    ],
  };

  // Patient Detail sub-tables reuse results & reports schemas without the Patient column
  TABLE_SCHEMAS.patient_results = {
    emptyText: TABLE_SCHEMAS.results.emptyText,
    columns: TABLE_SCHEMAS.results.columns.filter((c) => c.key !== "patient"),
  };
  TABLE_SCHEMAS.patient_reports = {
    emptyText: TABLE_SCHEMAS.reports.emptyText,
    columns: TABLE_SCHEMAS.reports.columns.filter((c) => c.key !== "patient"),
  };

  global.TABLE_SCHEMAS = TABLE_SCHEMAS;
})(window);
