// ============================================================================
// SCREEN 7: ANALYTICS
// ============================================================================
async function renderAnalytics() {
  const qs = new URLSearchParams(state.analyticsFilter);
  const data = await api(`/api/analytics?${qs}`);
  const s = data.summary;
  const root = document.getElementById("screenRoot");

  root.innerHTML = `
    <div class="card">
      <div class="toolbar">
        <input id="anaDateFrom" type="date" class="fluent-input" style="max-width:160px" value="${esc(state.analyticsFilter.date_from)}" />
        <input id="anaDateTo" type="date" class="fluent-input" style="max-width:160px" value="${esc(state.analyticsFilter.date_to)}" />
        <select id="anaGender" class="fluent-select" style="max-width:150px">
          <option value="">All Genders</option>
          ${["Male", "Female", "Other"].map((g) => `<option value="${g}" ${state.analyticsFilter.gender === g ? "selected" : ""}>${g}</option>`).join("")}
        </select>
        <select id="anaTest" class="fluent-select" style="max-width:200px">
          <option value="">All Test Names</option>
          ${data.availableTestNames.map((t) => `<option value="${esc(t)}" ${state.analyticsFilter.test_name === t ? "selected" : ""}>${esc(t)}</option>`).join("")}
        </select>
        <button class="btn btn-subtle btn-sm" id="btnResetAnalytics">Reset Filters</button>
      </div>

      <div class="kpi-grid">
        ${renderKpiCard("Total Patients", s.totalPatients)}
        ${renderKpiCard("Filtered Tests", s.monthlyTests)}
        ${renderKpiCard("Avg Glucose", s.avgGlucose !== null ? `${s.avgGlucose} mg/dL` : "—", "Target: 70–100 mg/dL")}
        ${renderKpiCard("Avg Hemoglobin", s.avgHemoglobin !== null ? `${s.avgHemoglobin} g/dL` : "—", "Target: 12.0–17.5 g/dL")}
        ${renderKpiCard("High-Risk Patients", s.highRiskPatientsCount, "Critical or >=2 Abnormal", "danger")}
        ${renderKpiCard("Abnormal Results", s.abnormalResults, "High / Low / Critical", "warning")}
      </div>
    </div>

    <div class="grid-2">
      <div class="card">
        <div class="card-header"><h2 class="card-title">Monthly Tests Volume</h2></div>
        <div class="chart-box">${renderBarChart(data.monthlyBreakdown, "month", "total")}</div>
      </div>
      <div class="card">
        <div class="card-header"><h2 class="card-title">High-Risk Patients</h2></div>
        ${DataTable.render("high_risk", data.highRiskPatients)}
      </div>
    </div>
  `;

  const bind = (id, key) => {
    document.getElementById(id).addEventListener("change", (e) => {
      state.analyticsFilter[key] = e.target.value;
      renderAnalytics();
    });
  };
  bind("anaDateFrom", "date_from");
  bind("anaDateTo", "date_to");
  bind("anaGender", "gender");
  bind("anaTest", "test_name");
  document.getElementById("btnResetAnalytics").addEventListener("click", () => {
    state.analyticsFilter = { date_from: "", date_to: "", gender: "", test_name: "" };
    renderAnalytics();
  });
  applyAllTableColumnPrefs();
}

