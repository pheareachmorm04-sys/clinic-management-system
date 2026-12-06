// ============================================================================
// SCREEN 10: CLINIC BRANDING CUSTOMIZATION (LOGO, NAME, SUBTITLE, COLOR)
// ============================================================================
const BRAND_COLOR_PRESETS = [
  { name: "Fluent Blue", hex: "#0078D4" },
  { name: "Medical Teal", hex: "#008272" },
  { name: "Clinic Emerald", hex: "#107C10" },
  { name: "Hospital Navy", hex: "#1B365D" },
  { name: "Royal Indigo", hex: "#4F46E5" },
  { name: "Crimson Care", hex: "#C50F1F" },
];

function darkenHex(hex, amount = 22) {
  const clean = String(hex || "#0078D4").replace("#", "");
  if (clean.length !== 6) return "#005A9E";
  const r = Math.max(0, parseInt(clean.slice(0, 2), 16) - amount);
  const g = Math.max(0, parseInt(clean.slice(2, 4), 16) - amount);
  const b = Math.max(0, parseInt(clean.slice(4, 6), 16) - amount);
  return `#${[r, g, b].map((n) => n.toString(16).padStart(2, "0")).join("")}`;
}

function renderLogoInner(branding) {
  if (branding && branding.logo_url) {
    return `<img src="${esc(branding.logo_url)}" alt="Clinic logo" class="brand-logo-img" />`;
  }
  return esc((branding && branding.logo_text) || "+");
}

function applyBranding(branding) {
  if (!branding) return;
  state.branding = branding;

  const primary = branding.primary_color || "#0078D4";
  document.documentElement.style.setProperty("--blue-primary", primary);
  document.documentElement.style.setProperty("--blue-hover", darkenHex(primary, 16));
  document.documentElement.style.setProperty("--blue-dark", darkenHex(primary, 36));

  const name = branding.brand_name || "ClinicLab";
  const sub = branding.brand_subtitle || "Test Results System";
  const logoHtml = renderLogoInner(branding);

  const pairs = [
    ["sidebarBrandLogo", "sidebarBrandTitle", "sidebarBrandSub"],
    ["loginBrandLogo", "loginBrandTitle", "loginBrandSub"],
  ];
  pairs.forEach(([logoId, titleId, subId]) => {
    const l = document.getElementById(logoId);
    const t = document.getElementById(titleId);
    const s = document.getElementById(subId);
    if (l) l.innerHTML = logoHtml;
    if (t) t.textContent = name;
    if (s) s.textContent = sub;
  });

  document.title = `${name} — ${sub}`;
}

async function loadBranding() {
  try {
    const res = await fetch("/api/branding", { credentials: "same-origin" });
    if (res.ok) {
      const data = await res.json();
      applyBranding(data);
    }
  } catch (err) {
    /* keep defaults */
  }
}

async function renderBrandingPage() {
  const b = await api("/api/branding");
  applyBranding(b);
  const root = document.getElementById("screenRoot");

  root.innerHTML = `
    <div class="grid-2" style="align-items:start">
      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Customize Clinic Brand Header</h2>
          <button type="button" id="btnResetBrand" class="btn btn-subtle btn-sm">Reset Default</button>
        </div>

        <form id="brandingForm" class="drawer-form">
          <div class="form-group">
            <label>Clinic / Brand Name <span class="req">*</span></label>
            <input name="brand_name" id="bName" class="fluent-input" required maxlength="60" value="${esc(b.brand_name)}" placeholder="e.g. ClinicLab" />
          </div>
          <div class="form-group">
            <label>Subtitle</label>
            <input name="brand_subtitle" id="bSub" class="fluent-input" maxlength="80" value="${esc(b.brand_subtitle)}" placeholder="e.g. Test Results System" />
          </div>
          <div class="form-group">
            <label>Report Print Name (Header title on printed reports &amp; Ordonnance)</label>
            <input name="report_print_name" id="bPrintName" class="fluent-input" maxlength="120" value="${esc(b.report_print_name || "")}" placeholder="Defaults to Clinic / Brand Name if left empty" />
          </div>
          <div class="form-group">
            <label>Logo Symbol (shown when no image is uploaded)</label>
            <input name="logo_text" id="bLogoText" class="fluent-input" maxlength="4" value="${esc(b.logo_text || "+")}" placeholder="+" style="max-width:120px" />
          </div>
          <div class="form-group">
            <label>Primary Brand Color</label>
            <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap">
              <input name="primary_color" id="bColor" type="color" value="${esc(b.primary_color || "#0078D4")}" style="width:48px; height:36px; border:1px solid #8A8886; border-radius:4px; cursor:pointer; padding:2px" />
              <div class="color-preset-row">
                ${BRAND_COLOR_PRESETS.map(
                  (c) => `<button type="button" class="color-swatch" data-color="${c.hex}" title="${c.name}" style="background:${c.hex}"></button>`
                ).join("")}
              </div>
            </div>
          </div>
          <div class="drawer-footer">
            <button type="submit" class="btn btn-primary">Save Brand Settings</button>
          </div>
        </form>
      </div>

      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Live Preview &amp; Custom Logos</h2>
        </div>

        <p class="muted" style="margin-bottom:8px">Sidebar Header Preview:</p>
        <div id="brandLivePreview" class="sidebar-brand" style="border-radius:8px; background:${esc(b.primary_color || "#0078D4")}; max-width:300px; margin-bottom:14px">
          <div class="brand-logo" id="previewLogo">${renderLogoInner(b)}</div>
          <div>
            <div class="brand-title" id="previewTitle">${esc(b.brand_name)}</div>
            <div class="brand-sub" id="previewSub">${esc(b.brand_subtitle)}</div>
          </div>
        </div>

        <form id="brandLogoForm" class="drawer-form" style="border-top:1px solid var(--border-subtle); padding-top:12px; margin-bottom:14px">
          <div class="form-group">
            <label>Upload Sidebar Logo Image (PNG, JPG, SVG, WEBP)</label>
            <input name="file" id="brandLogoFile" type="file" accept=".png,.jpg,.jpeg,.svg,.webp" class="fluent-input" required />
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap">
            <button type="submit" class="btn btn-outline btn-sm">Upload Sidebar Logo</button>
            ${b.logo_url ? `<button type="button" id="btnClearLogo" class="btn btn-danger btn-sm">Remove Sidebar Logo</button>` : ""}
          </div>
        </form>

        <div style="border-top:1px solid var(--border-subtle); padding-top:12px">
          <p class="muted" style="margin-bottom:8px">Report Print Header Preview (Logo Header + Report Print Name):</p>
          <div id="printHeaderLivePreview" style="border:1px solid var(--border-subtle); border-radius:6px; padding:10px 12px; background:#fff; margin-bottom:10px">
            ${
              b.print_header_logo_url
                ? `<div id="previewBannerWrap" style="display:none; width:100%; padding:0; margin:0">
                     <img src="${esc(b.print_header_logo_url)}" alt="Report Header Banner" style="width:100%; height:auto; display:block; margin:0" />
                   </div>`
                : ""
            }
            <div id="previewPrintHeaderRow" style="display:flex; align-items:center; gap:10px; border-bottom:2px solid ${esc(b.primary_color || "#0078D4")}; padding-bottom:8px">
              ${
                b.print_header_logo_url
                  ? `<img id="previewPrintHeaderImg" src="${esc(b.print_header_logo_url)}" alt="Report Header Logo" style="max-height:48px; max-width:160px; object-fit:contain; display:block" />`
                  : b.logo_url
                  ? `<img src="${esc(b.logo_url)}" alt="Logo" style="max-height:40px; max-width:48px; object-fit:contain; display:block" />`
                  : `<div style="width:36px; height:36px; border-radius:6px; background:${esc(b.primary_color || "#0078D4")}; color:#fff; display:flex; align-items:center; justify-content:center; font-weight:700">${esc(b.logo_text || "+")}</div>`
              }
              <div style="min-width:0">
                <div id="previewPrintName" style="font-weight:700; font-size:14px; color:${esc(b.primary_color || "#0078D4")}">${esc(b.report_print_name || b.brand_name)}</div>
                <div id="previewPrintSub" style="font-size:11.5px; color:#64748B">${esc(b.brand_subtitle || "")}</div>
              </div>
            </div>
          </div>

          <form id="printHeaderLogoForm" class="drawer-form">
            <div class="form-group">
              <label>Upload Report Header Logo / Banner (PNG, JPG, SVG, WEBP)</label>
              <input name="file" id="printHeaderLogoFile" type="file" accept=".png,.jpg,.jpeg,.svg,.webp" class="fluent-input" required />
            </div>
            <div style="display:flex; gap:8px; flex-wrap:wrap">
              <button type="submit" class="btn btn-outline btn-sm">Upload Report Header Logo</button>
              ${b.print_header_logo_url ? `<button type="button" id="btnClearPrintHeaderLogo" class="btn btn-danger btn-sm">Remove Header Logo</button>` : ""}
            </div>
          </form>

          <div style="margin-top:12px; padding-top:10px; border-top:1px dashed var(--border-subtle)">
            <div style="font-size:12px; font-weight:600; margin-bottom:6px; color:var(--text-primary)">Apply Default Header Logo to:</div>
            <div style="display:flex; gap:12px; flex-wrap:wrap" id="printHeaderReportChecks">
              ${[
                ["ordonnance", "Ordonnance Médicale"],
                ["prescription_demandee", "Préscription demandée"],
                ["permission_letter", "Permission Letter (លិខិតបញ្ជាក់)"],
                ["lab_order", "Lab Order"],
                ["visit_report", "Visit Report"],
              ]
                .map(([key, label]) => {
                  const enabledList = String(b.print_header_logo_reports ?? "ordonnance,prescription_demandee,permission_letter,lab_order,visit_report")
                    .split(",")
                    .map((s) => s.trim())
                    .filter(Boolean);
                  const checked = enabledList.includes(key) ? "checked" : "";
                  return `<label style="display:inline-flex; align-items:center; gap:5px; font-size:12px; cursor:pointer">
                    <input type="checkbox" class="print-hdr-rpt-cb" value="${key}" ${checked} />
                    <span>${label}</span>
                  </label>`;
                })
                .join("")}
            </div>
          </div>

          <div style="margin-top:12px; padding-top:10px; border-top:1px dashed var(--border-subtle)">
            <div style="font-size:12px; font-weight:600; margin-bottom:6px; color:var(--text-primary)">Custom Logo per Report (Different Header Logo per Print):</div>
            <div style="display:flex; flex-direction:column; gap:8px">
              ${[
                ["ordonnance", "Ordonnance Médicale"],
                ["prescription_demandee", "Préscription demandée"],
                ["permission_letter", "Permission Letter (លិខិតបញ្ជាក់)"],
                ["lab_order", "Lab Order"],
                ["visit_report", "Visit Report"],
              ]
                .map(([key, label]) => {
                  const rUrl = (b.report_logo_urls && b.report_logo_urls[key]) || "";
                  return `
                    <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; padding:6px 8px; border:1px solid var(--border-subtle); border-radius:6px; background:#FAFAFA">
                      <div style="display:flex; align-items:center; gap:8px; min-width:165px">
                        ${
                          rUrl
                            ? `<img src="${esc(rUrl)}" alt="${esc(label)}" style="height:28px; max-width:95px; object-fit:contain; border-radius:3px; background:#fff; border:1px solid #E5E7EB" />`
                            : `<span class="badge badge-Low" style="font-size:10.5px">Default</span>`
                        }
                        <span style="font-size:12px; font-weight:600">${label}</span>
                      </div>
                      <form class="per-report-logo-form" data-report-type="${key}" style="display:flex; align-items:center; gap:6px; flex-wrap:wrap">
                        <input name="file" type="file" accept=".png,.jpg,.jpeg,.svg,.webp" class="fluent-input" style="max-width:195px; font-size:11px; padding:2px 6px" required />
                        <button type="submit" class="btn btn-outline btn-sm">Upload</button>
                        ${rUrl ? `<button type="button" class="btn btn-danger btn-sm btn-clear-rpt-logo" data-report-type="${key}" title="Use default logo again">&times;</button>` : ""}
                      </form>
                    </div>
                  `;
                })
                .join("")}
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  const syncPreview = () => {
    const color = document.getElementById("bColor").value;
    const brandName = document.getElementById("bName").value || "ClinicLab";
    const subVal = document.getElementById("bSub").value || "";
    const printName = (document.getElementById("bPrintName").value || "").trim() || brandName;
    document.getElementById("brandLivePreview").style.background = color;
    document.getElementById("previewTitle").textContent = brandName;
    document.getElementById("previewSub").textContent = subVal;
    const pNameEl = document.getElementById("previewPrintName");
    const pSubEl = document.getElementById("previewPrintSub");
    if (pNameEl) {
      pNameEl.textContent = printName;
      pNameEl.style.color = color;
    }
    if (pSubEl) pSubEl.textContent = subVal;
    if (!b.logo_url) {
      document.getElementById("previewLogo").textContent = document.getElementById("bLogoText").value || "+";
    }
  };

  ["bName", "bSub", "bPrintName", "bLogoText", "bColor"].forEach((id) => {
    document.getElementById(id).addEventListener("input", syncPreview);
  });

  document.querySelectorAll(".color-swatch").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.getElementById("bColor").value = btn.dataset.color;
      syncPreview();
    });
  });

  document.getElementById("brandingForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const payload = Object.fromEntries(new FormData(e.target).entries());
    try {
      const updated = await api("/api/branding", { method: "PUT", body: JSON.stringify(payload) });
      applyBranding(updated);
      notify("Clinic branding & report print name saved.");
    } catch (err) {
      notify(err.message, "error");
    }
  });

  document.getElementById("brandLogoForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const updated = await api("/api/branding/logo", { method: "POST", body: new FormData(e.target) });
      applyBranding(updated);
      notify("Sidebar logo uploaded.");
      await renderBrandingPage();
    } catch (err) {
      notify(err.message, "error");
    }
  });

  document.getElementById("printHeaderLogoForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const updated = await api("/api/branding/header-logo", { method: "POST", body: new FormData(e.target) });
      applyBranding(updated);
      notify("Report header logo saved for all future prints.");
      await renderBrandingPage();
    } catch (err) {
      notify(err.message, "error");
    }
  });

  const clearBtn = document.getElementById("btnClearLogo");
  if (clearBtn) {
    clearBtn.addEventListener("click", async () => {
      try {
        const updated = await api("/api/branding", { method: "PUT", body: JSON.stringify({ clear_logo: true }) });
        applyBranding(updated);
        notify("Sidebar logo removed.");
        await renderBrandingPage();
      } catch (err) {
        notify(err.message, "error");
      }
    });
  }

  const clearPrintBtn = document.getElementById("btnClearPrintHeaderLogo");
  if (clearPrintBtn) {
    clearPrintBtn.addEventListener("click", async () => {
      try {
        const updated = await api("/api/branding", { method: "PUT", body: JSON.stringify({ clear_print_header_logo: true }) });
        applyBranding(updated);
        notify("Report header logo removed.");
        await renderBrandingPage();
      } catch (err) {
        notify(err.message, "error");
      }
    });
  }

  // Promote wide letterhead banner in live preview
  const prevImg = document.getElementById("previewPrintHeaderImg");
  if (prevImg) {
    const syncBannerPreview = () => {
      if (prevImg.naturalWidth && prevImg.naturalHeight && prevImg.naturalWidth / prevImg.naturalHeight >= 2.2) {
        const bw = document.getElementById("previewBannerWrap");
        const row = document.getElementById("previewPrintHeaderRow");
        if (bw) bw.style.display = "block";
        if (row) row.style.display = "none";
      }
    };
    if (prevImg.complete) syncBannerPreview();
    else prevImg.addEventListener("load", syncBannerPreview);
  }

  document.querySelectorAll(".print-hdr-rpt-cb").forEach((cb) => {
    cb.addEventListener("change", async () => {
      const selected = Array.from(document.querySelectorAll(".print-hdr-rpt-cb:checked")).map((el) => el.value);
      try {
        const updated = await api("/api/branding", {
          method: "PUT",
          body: JSON.stringify({ print_header_logo_reports: selected }),
        });
        applyBranding(updated);
        notify("Updated which reports use the Header Logo.");
      } catch (err) {
        notify(err.message, "error");
      }
    });
  });

  document.querySelectorAll(".per-report-logo-form").forEach((form) => {
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const rptType = form.dataset.reportType;
      try {
        const updated = await api(`/api/branding/header-logo?report=${encodeURIComponent(rptType)}`, {
          method: "POST",
          body: new FormData(form),
        });
        applyBranding(updated);
        notify(`Saved custom header logo for ${rptType.replace("_", " ")}.`);
        await renderBrandingPage();
      } catch (err) {
        notify(err.message, "error");
      }
    });
  });

  document.querySelectorAll(".btn-clear-rpt-logo").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const rptType = btn.dataset.reportType;
      try {
        const updated = await api("/api/branding", {
          method: "PUT",
          body: JSON.stringify({ clear_report_logo: rptType }),
        });
        applyBranding(updated);
        notify("Removed custom report logo (reverted to default).");
        await renderBrandingPage();
      } catch (err) {
        notify(err.message, "error");
      }
    });
  });

  document.getElementById("btnResetBrand").addEventListener("click", async () => {
    try {
      const updated = await api("/api/branding", {
        method: "PUT",
        body: JSON.stringify({
          brand_name: "ClinicLab",
          brand_subtitle: "Test Results System",
          report_print_name: "",
          logo_text: "+",
          primary_color: "#0078D4",
          clear_logo: true,
          clear_print_header_logo: true,
          clear_all_report_logos: true,
          print_header_logo_reports: ["ordonnance", "prescription_demandee", "permission_letter", "lab_order", "visit_report"],
        }),
      });
      applyBranding(updated);
      notify("Branding reset to default.");
      await renderBrandingPage();
    } catch (err) {
      notify(err.message, "error");
    }
  });
}
