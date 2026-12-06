// ============================================================================
// SCREEN 1: DASHBOARD (WITH PENDING APPOINTMENTS CALENDAR)
// ============================================================================
const _dashCalState = {
  monthKey: "",
  selectedDate: "",
  doctorFilter: "",
  viewMode: "day", // "day" | "all"
};

function _todayIso() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function _shiftMonthKey(monthKey, delta) {
  const [y, m] = monthKey.split("-").map(Number);
  const dt = new Date(y, m - 1 + delta, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}`;
}

function _formatMonthLabel(monthKey) {
  const [y, m] = monthKey.split("-").map(Number);
  const dt = new Date(y, m - 1, 1);
  return dt.toLocaleDateString("en-US", { month: "long", year: "numeric" });
}

function _buildCalendarMatrix(monthKey) {
  const [y, m] = monthKey.split("-").map(Number);
  const firstDay = new Date(y, m - 1, 1);
  const startDow = firstDay.getDay(); // 0=Sun
  const startDate = new Date(y, m - 1, 1 - startDow);
  const daysInMonth = new Date(y, m, 0).getDate();
  const weekRows = Math.ceil((startDow + daysInMonth) / 7);
  const cells = [];
  for (let i = 0; i < weekRows * 7; i++) {
    const dt = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + i);
    const iso = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
    cells.push({
      iso,
      day: dt.getDate(),
      inMonth: dt.getMonth() === m - 1,
    });
  }
  return cells;
}

function _renderPendingCalendarSection(pendingAppointments) {
  const host = document.getElementById("dashCalendarHost");
  if (!host) return;

  const today = _todayIso();
  if (!_dashCalState.monthKey) _dashCalState.monthKey = today.slice(0, 7);
  if (!_dashCalState.selectedDate) _dashCalState.selectedDate = today;

  const docNamesSet = new Set();
  (state.users || [])
    .filter((u) => u.role === "Doctor" && u.is_active)
    .forEach((u) => docNamesSet.add(u.full_name));
  pendingAppointments.forEach((a) => {
    if (a.doctor_name) docNamesSet.add(a.doctor_name);
  });
  const doctorNames = Array.from(docNamesSet).sort();

  const filteredPending = _dashCalState.doctorFilter
    ? pendingAppointments.filter((a) => a.doctor_name === _dashCalState.doctorFilter)
    : pendingAppointments;

  const byDate = new Map();
  filteredPending.forEach((a) => {
    const d = (a.appointment_date || "").slice(0, 10);
    if (!d) return;
    if (!byDate.has(d)) byDate.set(d, []);
    byDate.get(d).push(a);
  });

  const cells = _buildCalendarMatrix(_dashCalState.monthKey);
  const myDocName = state.role === "Doctor" ? (state.caps?.user?.full_name || "") : "";
  const showMyQueueBtn = Boolean(myDocName && doctorNames.includes(myDocName));

  const agendaItems =
    _dashCalState.viewMode === "all"
      ? filteredPending
      : byDate.get(_dashCalState.selectedDate) || [];

  const stages = typeof getActiveWorkflowStages === "function" ? getActiveWorkflowStages() : [];

  host.innerHTML = `
    <div class="dash-cal-toolbar">
      <div class="dash-cal-nav">
        <button type="button" class="btn btn-subtle btn-sm" id="dashCalPrev" title="Previous Month">&larr;</button>
        <div class="dash-cal-month-title">${esc(_formatMonthLabel(_dashCalState.monthKey))}</div>
        <button type="button" class="btn btn-subtle btn-sm" id="dashCalNext" title="Next Month">&rarr;</button>
        <button type="button" class="btn btn-outline btn-sm" id="dashCalToday">Today</button>
      </div>
      <div class="dash-cal-filters">
        ${
          showMyQueueBtn
            ? `<button type="button" id="dashCalMyQueue" class="btn btn-sm ${_dashCalState.doctorFilter === myDocName ? "btn-primary" : "btn-outline"}">My Queue</button>`
            : ""
        }
        <select id="dashCalDoctorSelect" class="fluent-select" style="max-width:200px">
          <option value="">All Doctors (${pendingAppointments.length})</option>
          ${doctorNames.map((d) => `<option value="${esc(d)}" ${_dashCalState.doctorFilter === d ? "selected" : ""}>${esc(d)}</option>`).join("")}
        </select>
        ${
          state.caps.canWriteAppointments
            ? `<button type="button" class="btn btn-primary btn-sm" onclick="openRegisterAppointmentDrawer(null)">+ New Appointment</button>`
            : ""
        }
      </div>
    </div>

    <div class="dash-cal-layout">
      <div class="dash-cal-grid-wrap">
        <div class="dash-cal-weekdays">
          ${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => `<div class="dash-cal-weekday">${d}</div>`).join("")}
        </div>
        <div class="dash-cal-days">
          ${cells
            .map((c) => {
              const appts = byDate.get(c.iso) || [];
              const cls = [
                "dash-cal-cell",
                c.inMonth ? "" : "is-outside",
                c.iso === today ? "is-today" : "",
                c.iso === _dashCalState.selectedDate && _dashCalState.viewMode === "day" ? "is-selected" : "",
              ]
                .filter(Boolean)
                .join(" ");
              const previewHtml = appts
                .slice(0, 2)
                .map((a) => {
                  const urgent = a.stage === "Meet Doctor" || a.stage === "Discuss Result";
                  const first = String(a.patient_name || a.patient_id || "").trim().split(/\s+/)[0];
                  const label = `${a.appointment_time ? `${a.appointment_time} ` : ""}${first}`;
                  const full = `${a.appointment_time || ""} ${a.patient_name || a.patient_id}`.trim();
                  return `<div class="dash-cal-event-chip ${urgent ? "is-urgent" : ""}" title="${esc(full)} (${esc(a.stage)})">${esc(label)}</div>`;
                })
                .join("");
              const moreHtml = appts.length > 2 ? `<div class="dash-cal-more">+${appts.length - 2} more</div>` : "";
              return `
                <button type="button" class="${cls}" data-cal-date="${esc(c.iso)}">
                  <div class="dash-cal-day-top">
                    <span class="dash-cal-day-num">${c.day}</span>
                    ${appts.length ? `<span class="dash-cal-count-pill">${appts.length}</span>` : ""}
                  </div>
                  <div class="dash-cal-events">${previewHtml}</div>
                  ${moreHtml}
                </button>
              `;
            })
            .join("")}
        </div>
      </div>

      <div class="dash-cal-side">
        <div class="dash-cal-legend">
          <span><i class="dot dot-urgent"></i> Needs doctor</span>
          <span><i class="dot dot-normal"></i> In progress</span>
          <span><i class="dot dot-today"></i> Today</span>
        </div>
        <div class="dash-cal-agenda">
        <div class="dash-cal-agenda-head">
          <div>
            ${
              _dashCalState.viewMode === "all"
                ? `<div class="dash-agenda-title">All pending</div><div class="muted">${agendaItems.length} appointment${agendaItems.length === 1 ? "" : "s"}</div>`
                : `<div class="dash-agenda-title">${esc(new Date(`${_dashCalState.selectedDate}T00:00:00`).toLocaleDateString("en-US", { weekday: "long", day: "numeric", month: "short", year: "numeric" }))}</div><div class="muted">${agendaItems.length} pending appointment${agendaItems.length === 1 ? "" : "s"}</div>`
            }
          </div>
          <div class="seg-toggle">
            <button type="button" class="seg-btn ${_dashCalState.viewMode === "day" ? "active" : ""}" id="dashAgendaDayBtn">Selected Day</button>
            <button type="button" class="seg-btn ${_dashCalState.viewMode === "all" ? "active" : ""}" id="dashAgendaAllBtn">All (${filteredPending.length})</button>
          </div>
        </div>

        <div class="dash-cal-agenda-list">
          ${
            agendaItems.length
              ? agendaItems
                  .map((a) => {
                    const stCfg = stages.find((s) => s.stage_name === a.stage);
                    const fkey = stCfg ? stCfg.function_key : "doctor_checkup";
                    const canAct =
                      state.caps.canWriteAppointments &&
                      (typeof canCurrentUserActOnStage !== "function" || canCurrentUserActOnStage(stCfg));
                    const tone = stCfg?.badge_tone || "info";
                    return `
                      <div class="dash-appt-item">
                        <div class="dash-appt-time">
                          <strong>${esc(a.appointment_time || "--:--")}</strong>
                          ${_dashCalState.viewMode === "all" ? `<span>${esc(a.appointment_date)}</span>` : ""}
                        </div>
                        <div class="dash-appt-body">
                          <div class="dash-appt-top">
                            <a href="javascript:void(0)" class="dash-appt-patient" onclick="navigate('patient-detail',{patientId:'${esc(a.patient_id)}'})">${esc(a.patient_name || a.patient_id)}</a>
                            <span class="badge badge-${esc(tone)}">${esc(a.stage)}</span>
                          </div>
                          <div class="dash-appt-meta">
                            <span>${esc(a.patient_id)}</span>
                            ${a.doctor_name ? `<span>&middot; ${esc(fmtDoctor(a.doctor_name))}</span>` : ""}
                            ${a.patient_type ? `<span class="badge ${a.patient_type === "Home" ? "badge-Normal" : "badge-info"}">${esc(a.patient_type)}</span>` : ""}
                            ${a.chronic_condition ? `<span class="badge badge-Low">${esc(a.chronic_condition)}</span>` : ""}
                          </div>
                          ${a.chief_complaint ? `<div class="dash-appt-cc">&ldquo;${esc(a.chief_complaint)}&rdquo;</div>` : ""}
                          <div class="dash-appt-actions">
                            ${
                              canAct && typeof openAppointmentStageFunction === "function"
                                ? `<button type="button" class="btn btn-primary btn-sm dash-open-appt-btn" data-appt-id="${esc(a.appointment_id)}" data-fkey="${esc(fkey)}">Open ${esc(a.stage)} &rarr;</button>`
                                : ""
                            }
                            <button type="button" class="btn btn-subtle btn-sm" onclick="navigate('patient-detail',{patientId:'${esc(a.patient_id)}'})">Patient</button>
                          </div>
                        </div>
                      </div>
                    `;
                  })
                  .join("")
              : `<div class="overview-empty">&#127881; No pending appointments${_dashCalState.viewMode === "day" ? ` on this day` : ""}.</div>`
          }
        </div>
        </div>
      </div>
    </div>
  `;

  document.getElementById("dashCalPrev").addEventListener("click", () => {
    _dashCalState.monthKey = _shiftMonthKey(_dashCalState.monthKey, -1);
    _renderPendingCalendarSection(pendingAppointments);
  });
  document.getElementById("dashCalNext").addEventListener("click", () => {
    _dashCalState.monthKey = _shiftMonthKey(_dashCalState.monthKey, 1);
    _renderPendingCalendarSection(pendingAppointments);
  });
  document.getElementById("dashCalToday").addEventListener("click", () => {
    const t = _todayIso();
    _dashCalState.monthKey = t.slice(0, 7);
    _dashCalState.selectedDate = t;
    _dashCalState.viewMode = "day";
    _renderPendingCalendarSection(pendingAppointments);
  });
  document.getElementById("dashAgendaDayBtn").addEventListener("click", () => {
    _dashCalState.viewMode = "day";
    _renderPendingCalendarSection(pendingAppointments);
  });
  document.getElementById("dashAgendaAllBtn").addEventListener("click", () => {
    _dashCalState.viewMode = "all";
    _renderPendingCalendarSection(pendingAppointments);
  });
  document.getElementById("dashCalDoctorSelect").addEventListener("change", (e) => {
    _dashCalState.doctorFilter = e.target.value;
    _renderPendingCalendarSection(pendingAppointments);
  });
  const myQueueBtn = document.getElementById("dashCalMyQueue");
  if (myQueueBtn) {
    myQueueBtn.addEventListener("click", () => {
      _dashCalState.doctorFilter = _dashCalState.doctorFilter === myDocName ? "" : myDocName;
      _renderPendingCalendarSection(pendingAppointments);
    });
  }
  host.querySelectorAll("[data-cal-date]").forEach((btn) => {
    btn.addEventListener("click", () => {
      _dashCalState.selectedDate = btn.dataset.calDate;
      _dashCalState.monthKey = btn.dataset.calDate.slice(0, 7);
      _dashCalState.viewMode = "day";
      _renderPendingCalendarSection(pendingAppointments);
    });
  });
  host.querySelectorAll(".dash-open-appt-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const appt = pendingAppointments.find((x) => x.appointment_id === btn.dataset.apptId);
      if (appt) openAppointmentStageFunction(appt, btn.dataset.fkey);
    });
  });
}

async function renderDashboard() {
  const [data, wfData] = await Promise.all([
    api("/api/dashboard"),
    api("/api/workflow/appointments").catch(() => null),
  ]);
  if (wfData && Array.isArray(wfData.stages)) {
    state.apptWorkflow = wfData.stages.filter((s) => s.is_active);
  }
  const m = data.metrics;
  const pendingAppointments = data.pendingAppointments || [];
  const root = document.getElementById("screenRoot");

  root.innerHTML = `
    <div class="kpi-grid">
      ${renderKpiCard("Total Patients", m.totalPatients, "Active clinic registry")}
      ${renderKpiCard("Pending Appointments", m.pendingAppointmentsCount ?? pendingAppointments.length, "Awaiting completion", (m.pendingAppointmentsCount || 0) > 0 ? "warning" : "success")}
      ${renderKpiCard("Total Test Results", m.totalTestResults, `${m.normalResultsCount} Normal`)}
      ${renderKpiCard("Total Medical Reports", m.totalMedicalReports, "Images & PDF attachments")}
      ${renderKpiCard("Abnormal Results", m.abnormalResultsCount, `${m.highResultsCount} High · ${m.lowResultsCount} Low · ${m.criticalResultsCount} Critical`, "danger")}
    </div>

    <div class="card">
      <div class="card-header">
        <h2 class="card-title">&#128197; Pending Appointments Calendar</h2>
        <button class="btn btn-outline btn-sm" onclick="navigate('appointments')">Open All Appointments</button>
      </div>
      <div id="dashCalendarHost"></div>
    </div>

    <div class="grid-3">
      <div class="card">
        <div class="card-header"><h2 class="card-title">Test Results by Month</h2></div>
        <div class="chart-box">${renderBarChart(data.charts.resultsByMonth, "month", "total")}</div>
      </div>
      <div class="card">
        <div class="card-header"><h2 class="card-title">Top Test Types</h2></div>
        <div class="chart-box">${renderBarChart(data.charts.topTestTypes, "test_name", "count")}</div>
      </div>
      <div class="card">
        <div class="card-header"><h2 class="card-title">Abnormal Results Trend</h2></div>
        <div class="chart-box">${renderBarChart(data.charts.abnormalTrend, "month", "abnormal", true)}</div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <h2 class="card-title">Recent Uploaded Scans &amp; Reports</h2>
        <button class="btn btn-outline btn-sm" onclick="navigate('patients')">Open Patients</button>
      </div>
      ${DataTable.render("dashboard_reports", data.recentReports)}
    </div>
  `;

  _renderPendingCalendarSection(pendingAppointments);
  applyAllTableColumnPrefs();
}

