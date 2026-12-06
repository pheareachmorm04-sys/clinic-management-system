/* Doctor Test Results Management System — 7-Screen Responsive Fluent UI SPA */

const state = {
  screen: "dashboard",
  role: localStorage.getItem("clinic_role") || "Admin",
  activeUsername: localStorage.getItem("clinic_username") || "admin",
  caps: {},
  columnPrefs: {},
  tableSort: {},
  tableSearch: {},
  users: [],
  roles: [],
  catalog: [],
  selectedPatientId: null,
  editingPatient: null,
  detailTab: "overview",
  adminTab: "users",
  patientsSearch: "",
  patientsTypeFilter: "",
  patientsChronicFilter: "",
  patientsSort: "full_name",
  resultsFilter: { test_name: "", status: "", date_from: "", date_to: "" },
  analyticsFilter: { date_from: "", date_to: "", gender: "", test_name: "" },
};

// ============================================================================
// API CLIENT + LOADING INDICATOR + TOAST NOTIFICATIONS
// ============================================================================
function setLoading(active) {
  const bar = document.getElementById("loadingBar");
  bar.classList.toggle("active", active);
}

function notify(message, type = "success") {
  const container = document.getElementById("toastContainer");
  const el = document.createElement("div");
  el.className = `toast toast-${type}`;
  el.setAttribute("role", type === "error" ? "alert" : "status");
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 4200);
}

async function api(url, options = {}) {
  setLoading(true);
  try {
    const headers = Object.assign({}, options.headers || {});
    if (options.body && !(options.body instanceof FormData) && !headers["Content-Type"]) {
      headers["Content-Type"] = "application/json";
    }
    const resp = await fetch(url, { ...options, headers, credentials: "same-origin" });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      if (resp.status === 401 && url !== "/api/login" && url !== "/api/me") {
        showLogin("Your session expired. Please sign in again.");
      }
      throw new Error(data.error || `Request failed (${resp.status})`);
    }
    return data;
  } finally {
    setLoading(false);
  }
}

function esc(val) {
  return String(val ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

// Doctor names may already start with "Dr." — normalize to a single "Dr. Name".
function fmtDoctor(name) {
  const clean = String(name || "").trim().replace(/^(dr\.?\s+)+/i, "");
  return clean ? `Dr. ${clean}` : "";
}

const CHRONIC_CONDITION_SUGGESTIONS = [
  "Type 2 Diabetes",
  "Hypertension",
  "Asthma",
  "Heart Disease",
  "Chronic Kidney Disease",
  "COPD",
  "Hyperlipidemia",
  "Thyroid Disorder",
];

function chronicDatalistHtml(listId) {
  return `<datalist id="${listId}">${CHRONIC_CONDITION_SUGGESTIONS.map((c) => `<option value="${esc(c)}"></option>`).join("")}</datalist>`;
}

// ============================================================================
// REUSABLE UI COMPONENTS: KPI CARD, SEARCH BAR, STATUS BADGE, BAR CHART
// ============================================================================
function renderKpiCard(label, value, sub = "", tone = "") {
  return `
    <div class="kpi-card ${tone}">
      <div class="kpi-label">${esc(label)}</div>
      <div class="kpi-value">${esc(value)}</div>
      ${sub ? `<div class="kpi-sub">${esc(sub)}</div>` : ""}
    </div>
  `;
}

function renderStatusBadge(status) {
  return `<span class="badge badge-${esc(status)}">${esc(status)}</span>`;
}

// Table operations delegated to modular DataTable (static/modules/dataTable.js + tableSchemas.js)
const applyTableColumnVisibility = (tableKey) => DataTable.enhance(tableKey);
const applyAllTableColumnPrefs = () => DataTable.enhanceAll();
const filterTableByVisibleColumns = (tableKey, query) => DataTable.filterVisible(tableKey, query);

function renderBarChart(items, labelKey, valueKey, abnormal = false) {
  if (!items || !items.length) return `<p class="muted">No data available yet.</p>`;
  const max = Math.max(...items.map((i) => Number(i[valueKey]) || 0), 1);
  return items
    .map((item) => {
      const val = Number(item[valueKey]) || 0;
      const pct = Math.round((val / max) * 100);
      return `
        <div class="bar-row">
          <div class="bar-label" title="${esc(item[labelKey])}">${esc(item[labelKey])}</div>
          <div class="bar-track"><div class="bar-fill ${abnormal ? "abnormal" : ""}" style="width:${pct}%"></div></div>
          <div class="bar-num">${val}</div>
        </div>
      `;
    })
    .join("");
}

function calcClientStatus(val, min, max) {
  if (val === "" || val === null || isNaN(Number(val))) return "Normal";
  const v = Number(val);
  const lo = min !== "" && min !== null ? Number(min) : null;
  const hi = max !== "" && max !== null ? Number(max) : null;
  if (hi !== null && v > hi) {
    if (lo !== null && hi - lo > 0 && v >= hi + (hi - lo) * 1.5) return "Critical";
    return "High";
  }
  if (lo !== null && v < lo) {
    if (hi !== null && hi - lo > 0 && v <= lo - (hi - lo)) return "Critical";
    return "Low";
  }
  return "Normal";
}

// ============================================================================
// NAVIGATION & RBAC VISIBILITY
// ============================================================================
function applyRoleVisibility() {
  // 1. Apply action button visibility
  document.querySelectorAll("[data-perm]").forEach((el) => {
    const perm = el.getAttribute("data-perm");
    el.classList.toggle("hidden", !state.caps[perm]);
  });

  // 2. Apply dynamic Role Menu Visibility (Hide or Open Menu)
  const menus = state.caps.menus || {};
  document.querySelectorAll("#navMenu .nav-item[data-screen]").forEach((btn) => {
    const key = btn.dataset.screen;
    const isOpen = menus[key] !== undefined ? Boolean(menus[key]) : true;
    btn.classList.toggle("hidden", !isOpen);
  });
  document.querySelectorAll("[data-menu-key]").forEach((el) => {
    const key = el.getAttribute("data-menu-key");
    const isOpen = menus[key] !== undefined ? Boolean(menus[key]) : true;
    el.classList.toggle("hidden", !isOpen);
  });
  document.querySelectorAll("#navMenu .nav-group[data-menu-keys]").forEach((grp) => {
    const keys = grp.getAttribute("data-menu-keys").split(",");
    const anyOpen = keys.some((k) => (menus[k] !== undefined ? Boolean(menus[k]) : true));
    grp.classList.toggle("hidden", !anyOpen);
  });

  // 3. If current screen's menu is hidden (excluding patient-detail sub-screen), move to first open menu
  if (state.screen !== "patient-detail" && menus[state.screen] === false) {
    const firstOpen = Object.keys(menus).find((k) => menus[k] === true);
    if (firstOpen) {
      state.screen = firstOpen;
      window.history.replaceState({ screen: firstOpen, patientId: null }, "", getPathForScreen(firstOpen));
      syncActiveNavItem();
    }
  }
}

function getInitials(name) {
  const parts = String(name || "U").trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  return parts[0].slice(0, 2).toUpperCase();
}

function renderRoleSwitcher() {
  const current = state.caps.user || {
    username: state.activeUsername || "admin",
    full_name: "Dr. Admin Director",
    email: "admin@clinic.local",
    role: state.role || "Admin",
  };

  const avatarEl = document.getElementById("userAvatar");
  const nameEl = document.getElementById("userDisplayName");
  const roleEl = document.getElementById("userRolePill");
  const emailEl = document.getElementById("userEmail");
  const popName = document.getElementById("popoverUserName");
  const popMeta = document.getElementById("popoverUserMeta");

  if (avatarEl) avatarEl.innerHTML = `${esc(getInitials(current.full_name))}<span class="avatar-status"></span>`;
  if (nameEl) nameEl.textContent = current.full_name;
  if (roleEl) roleEl.textContent = current.role;
  if (emailEl) emailEl.textContent = current.email || "";
  if (popName) popName.textContent = current.full_name;
  if (popMeta) popMeta.textContent = `${current.role} · ${current.email || current.username}`;
}

function closeAccountPopover() {
  const pop = document.getElementById("accountPopover");
  const trig = document.getElementById("userAccountTrigger");
  if (pop) pop.classList.add("hidden");
  if (trig) trig.setAttribute("aria-expanded", "false");
}

// ============================================================================
// URL ROUTING (KEEP CURRENT ROUTE ON REFRESH + BACK/FORWARD SUPPORT)
// ============================================================================
const SCREEN_TO_PATH = {
  dashboard: "/dashboard",
  patients: "/patients",
  appointments: "/appointments",
  results: "/results",
  reports: "/reports",
  analytics: "/analytics",
  users: "/settings/users",
  roles: "/settings/roles",
  branding: "/settings/branding",
  api_keys: "/settings/api-keys",
  workflow: "/settings/workflow",
  backup: "/settings/backup",
};

function parseRouteFromLocation() {
  const raw = window.location.pathname.replace(/\/+$/, "") || "/";
  if (raw === "/" || raw === "/dashboard") return { screen: "dashboard", patientId: null };
  if (raw === "/patients") return { screen: "patients", patientId: null };
  if (raw === "/appointments") return { screen: "appointments", patientId: null };
  if (raw.startsWith("/patients/")) {
    return { screen: "patient-detail", patientId: decodeURIComponent(raw.slice("/patients/".length)) };
  }
  if (raw === "/results") return { screen: "results", patientId: null };
  if (raw === "/reports") return { screen: "patients", patientId: null };
  if (raw === "/analytics") return { screen: "analytics", patientId: null };
  if (raw === "/settings/users") return { screen: "users", patientId: null };
  if (raw === "/settings/roles") return { screen: "roles", patientId: null };
  if (raw === "/settings/branding") return { screen: "branding", patientId: null };
  if (raw === "/settings/api-keys") return { screen: "api_keys", patientId: null };
  if (raw === "/settings/workflow") return { screen: "workflow", patientId: null };
  if (raw === "/settings/backup") return { screen: "backup", patientId: null };
  return { screen: "dashboard", patientId: null };
}

function getPathForScreen(screen, patientId = null) {
  if (screen === "patient-detail" && patientId) {
    return `/patients/${encodeURIComponent(patientId)}`;
  }
  return SCREEN_TO_PATH[screen] || "/dashboard";
}

function syncActiveNavItem() {
  const navScreen = state.screen === "patient-detail" ? "patients" : state.screen;
  document.querySelectorAll(".nav-item[data-screen]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.screen === navScreen);
  });
}

function navigate(screen, opts = {}) {
  state.screen = screen;
  if (opts.patientId !== undefined) state.selectedPatientId = opts.patientId;
  if (opts.editingPatient !== undefined) state.editingPatient = opts.editingPatient;

  if (!opts.skipPushState) {
    const targetPath = getPathForScreen(state.screen, state.selectedPatientId);
    if (window.location.pathname !== targetPath) {
      window.history.pushState({ screen: state.screen, patientId: state.selectedPatientId }, "", targetPath);
    }
  }

  syncActiveNavItem();
  closeMobileSidebar();
  renderCurrentScreen();
}

function closeMobileSidebar() {
  document.getElementById("sidebar").classList.remove("open");
  document.getElementById("sidebarBackdrop").classList.remove("open");
}

function openModal(title, html) {
  document.getElementById("modalTitle").textContent = title;
  document.getElementById("modalBody").innerHTML = html;
  document.getElementById("modalOverlay").classList.remove("hidden");
}

function closeModal() {
  document.getElementById("modalOverlay").classList.add("hidden");
}

function openDrawer(title, html) {
  document.getElementById("drawerTitle").textContent = title;
  document.getElementById("drawerBody").innerHTML = html;
  document.getElementById("drawerOverlay").classList.remove("hidden");
}

function closeDrawer() {
  document.getElementById("drawerOverlay").classList.add("hidden");
  const panel = document.querySelector(".drawer-panel");
  if (panel) panel.classList.remove("drawer-wide");
}

async function renderCurrentScreen() {
  const titles = {
    dashboard: ["Dashboard", "Clinical overview, KPIs, and real-time test result trends"],
    patients: ["Patient List", "Search, sort, and open complete patient medical records"],
    appointments: ["Appointments", "Clinic visit workflow: Register → Meet Doctor → Consultant → Test → Give Medicine → Finish"],
    "patient-detail": ["Patient Detail", "Complete medical history, longitudinal visits, lab results & reports"],
    results: ["Test Results", "Manage lab values with automatic Normal / High / Low / Critical classification"],
    reports: ["Medical Reports", "Upload, view, and download JPG, PNG, and PDF medical reports"],
    analytics: ["Analytics", "Population health metrics, average biomarkers, and high-risk patient cohorts"],
    users: ["User Management", "Create, edit, activate, or remove clinic user accounts"],
    roles: ["Role & Menu Control", "Create roles and open or hide sidebar menus per role"],
    branding: ["Clinic Branding", "Customize clinic logo, brand name, subtitle, and primary theme color"],
    api_keys: ["API Keys Setup", "Configure Groq or Gemini AI Vision API keys for automatic lab report reading"],
    workflow: ["Workflow Builder", "Drag-and-drop appointment stages, bind clinic functions, and assign Role & User permissions"],
    backup: ["Backup & Restore", "Download full database + uploads backups and safely restore from backup files"],
  };
  const [t, sub] = titles[state.screen] || titles.dashboard;
  document.getElementById("pageTitle").textContent = t;
  document.getElementById("pageSubtitle").textContent = sub;

  try {
    if (state.screen === "dashboard") await renderDashboard();
    else if (state.screen === "patients") await renderPatients();
    else if (state.screen === "appointments") await renderAppointmentsPage();
    else if (state.screen === "patient-detail") await renderPatientDetail();
    else if (state.screen === "results") await renderTestResults();
    else if (state.screen === "analytics") await renderAnalytics();
    else if (state.screen === "users") await renderUsersPage();
    else if (state.screen === "roles") await renderRolesPage();
    else if (state.screen === "branding") await renderBrandingPage();
    else if (state.screen === "api_keys") await renderApiKeysPage();
    else if (state.screen === "workflow") await renderWorkflowBuilderPage();
    else if (state.screen === "backup") await renderBackupPage();
    applyAllTableColumnPrefs();
  } catch (err) {
    notify(err.message, "error");
  }
}


// ============================================================================
// BOOTSTRAP
// ============================================================================
async function initApp() {
  DataTable.init({ state, api, notify });
  const accountTrigger = document.getElementById("userAccountTrigger");
  const accountPopover = document.getElementById("accountPopover");
  if (accountTrigger && accountPopover) {
    accountTrigger.addEventListener("click", (e) => {
      e.stopPropagation();
      const willOpen = accountPopover.classList.contains("hidden");
      if (willOpen) {
        renderRoleSwitcher();
        const rect = accountTrigger.getBoundingClientRect();
        accountPopover.style.left = `${rect.left}px`;
        accountPopover.style.width = `${rect.width}px`;
        accountPopover.style.bottom = `${window.innerHeight - rect.top + 6}px`;
      }
      accountPopover.classList.toggle("hidden", !willOpen);
      accountTrigger.setAttribute("aria-expanded", String(willOpen));
    });
    document.addEventListener("click", (e) => {
      if (!accountPopover.contains(e.target) && !accountTrigger.contains(e.target)) {
        closeAccountPopover();
      }
    });
  }

  document.querySelectorAll(".nav-item[data-screen]").forEach((btn) => {
    btn.addEventListener("click", () => navigate(btn.dataset.screen, { editingPatient: null }));
  });

  const settingsToggle = document.getElementById("settingsMenuToggle");
  if (settingsToggle) {
    settingsToggle.addEventListener("click", () => {
      const grp = settingsToggle.closest(".nav-group");
      const collapsed = grp.classList.toggle("collapsed");
      settingsToggle.setAttribute("aria-expanded", String(!collapsed));
    });
  }

  document.getElementById("openSidebarBtn").addEventListener("click", () => {
    document.getElementById("sidebar").classList.add("open");
    document.getElementById("sidebarBackdrop").classList.add("open");
  });
  document.getElementById("closeSidebarBtn").addEventListener("click", closeMobileSidebar);
  document.getElementById("sidebarBackdrop").addEventListener("click", closeMobileSidebar);
  document.getElementById("modalCloseBtn").addEventListener("click", closeModal);
  document.getElementById("modalOverlay").addEventListener("click", (e) => {
    if (e.target.id === "modalOverlay") closeModal();
  });
  document.getElementById("drawerCloseBtn").addEventListener("click", closeDrawer);
  document.getElementById("drawerOverlay").addEventListener("click", (e) => {
    if (e.target.id === "drawerOverlay") closeDrawer();
  });
  document.addEventListener("click", () => {
    document.querySelectorAll(".col-picker-menu").forEach((m) => m.classList.add("hidden"));
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeDrawer();
      closeModal();
      document.querySelectorAll(".col-picker-menu").forEach((m) => m.classList.add("hidden"));
    }
  });
  const excelBtn = document.getElementById("btnOpenExcelFlow");
  if (excelBtn) excelBtn.addEventListener("click", openExcelImportModal);

  const signOutBtn = document.getElementById("btnSignOut");
  if (signOutBtn) signOutBtn.addEventListener("click", signOut);

  const loginForm = document.getElementById("loginForm");
  loginForm.addEventListener("submit", submitLogin);
  document.getElementById("loginTogglePw").addEventListener("click", () => {
    const pw = document.getElementById("loginPassword");
    const show = pw.type === "password";
    pw.type = show ? "text" : "password";
    document.getElementById("loginTogglePw").textContent = show ? "Hide" : "Show";
  });

  await Promise.all([loadBranding(), bootApp()]);
}

// ============================================================================
// AUTHENTICATION: LOGIN / LOGOUT / SESSION BOOT
// ============================================================================
function hideBootLoader() {
  document.body.classList.remove("booting");
  const loader = document.getElementById("appBootLoader");
  if (loader) loader.classList.add("hidden");
}

function showLogin(message = "") {
  hideBootLoader();
  closeModal();
  closeDrawer();
  closeAccountPopover();
  document.body.classList.add("logged-out");
  document.getElementById("loginScreen").classList.remove("hidden");
  const err = document.getElementById("loginError");
  err.textContent = message;
  err.classList.toggle("hidden", !message);
  const pw = document.getElementById("loginPassword");
  pw.value = "";
  const userEl = document.getElementById("loginUsername");
  const remEl = document.getElementById("loginRemember");
  const savedUser = localStorage.getItem("clinic_remember_username") || "";
  if (savedUser) {
    userEl.value = savedUser;
    if (remEl) remEl.checked = true;
    setTimeout(() => pw.focus(), 0);
  } else {
    if (remEl) remEl.checked = false;
    setTimeout(() => userEl.focus(), 0);
  }
}

function hideLogin() {
  hideBootLoader();
  document.body.classList.remove("logged-out");
  document.getElementById("loginScreen").classList.add("hidden");
}

async function bootApp() {
  try {
    state.caps = await api("/api/me");
  } catch (err) {
    showLogin();
    return;
  }
  state.role = state.caps.role;
  state.activeUsername = state.caps.user.username;
  state.columnPrefs = state.caps.columnPrefs || {};

  // Restore current route from URL pathname so refresh stays on the same page
  const route = parseRouteFromLocation();
  state.screen = route.screen;
  state.selectedPatientId = route.patientId;
  syncActiveNavItem();

  try {
    [state.catalog, state.users, state.roles] = await Promise.all([
      api("/api/catalog"),
      api("/api/users"),
      api("/api/roles"),
    ]);
    renderRoleSwitcher();
    applyRoleVisibility();
  } finally {
    hideLogin();
  }
  await renderCurrentScreen();
}

window.addEventListener("popstate", () => {
  if (!state.caps || !state.caps.user) return;
  const route = parseRouteFromLocation();
  navigate(route.screen, { patientId: route.patientId, skipPushState: true });
});

async function submitLogin(e) {
  e.preventDefault();
  const btn = document.getElementById("loginSubmit");
  const username = document.getElementById("loginUsername").value.trim();
  const password = document.getElementById("loginPassword").value;
  const remember = Boolean(document.getElementById("loginRemember")?.checked);
  const err = document.getElementById("loginError");
  err.classList.add("hidden");
  btn.disabled = true;
  btn.textContent = "Signing in...";
  try {
    await api("/api/login", { method: "POST", body: JSON.stringify({ username, password, remember }) });
    if (remember) {
      localStorage.setItem("clinic_remember_username", username);
    } else {
      localStorage.removeItem("clinic_remember_username");
    }
    await bootApp();
    notify(`Welcome, ${state.caps.user.full_name}`);
  } catch (ex) {
    err.textContent = ex.message;
    err.classList.remove("hidden");
    document.getElementById("loginPassword").select();
  } finally {
    btn.disabled = false;
    btn.textContent = "Sign in";
  }
}

async function signOut() {
  closeAccountPopover();
  try {
    await api("/api/logout", { method: "POST", body: "{}" });
  } catch (err) {
    /* session may already be gone */
  }
  state.caps = {};
  document.getElementById("screenRoot").innerHTML = "";
  showLogin();
}

window.addEventListener("DOMContentLoaded", initApp);
