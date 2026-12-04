// ============================================================================
// SCREEN 1: DASHBOARD
// ============================================================================
async function renderDashboard() {
  const data = await api("/api/dashboard");
  const m = data.metrics;
  const root = document.getElementById("screenRoot");

  root.innerHTML = `
    <div class="kpi-grid">
      ${renderKpiCard("Total Patients", m.totalPatients, "Active clinic registry")}
      ${renderKpiCard("Total Test Results", m.totalTestResults, `${m.normalResultsCount} Normal`)}
      ${renderKpiCard("Total Medical Reports", m.totalMedicalReports, "Images & PDF attachments")}
      ${renderKpiCard("Abnormal Results", m.abnormalResultsCount, `${m.highResultsCount} High · ${m.lowResultsCount} Low · ${m.criticalResultsCount} Critical`, "danger")}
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
}

