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
          <h2 class="card-title">Live Preview &amp; Custom Logo</h2>
        </div>

        <p class="muted" style="margin-bottom:12px">Sidebar Header Preview:</p>
        <div id="brandLivePreview" class="sidebar-brand" style="border-radius:8px; background:${esc(b.primary_color || "#0078D4")}; max-width:300px; margin-bottom:20px">
          <div class="brand-logo" id="previewLogo">${renderLogoInner(b)}</div>
          <div>
            <div class="brand-title" id="previewTitle">${esc(b.brand_name)}</div>
            <div class="brand-sub" id="previewSub">${esc(b.brand_subtitle)}</div>
          </div>
        </div>

        <form id="brandLogoForm" class="drawer-form" style="border-top:1px solid var(--border-subtle); padding-top:16px">
          <div class="form-group">
            <label>Upload Custom Logo Image (PNG, JPG, SVG, WEBP)</label>
            <input name="file" id="brandLogoFile" type="file" accept=".png,.jpg,.jpeg,.svg,.webp" class="fluent-input" required />
          </div>
          <div style="display:flex; gap:10px; flex-wrap:wrap">
            <button type="submit" class="btn btn-outline">Upload Logo</button>
            ${b.logo_url ? `<button type="button" id="btnClearLogo" class="btn btn-danger btn-sm">Remove Logo Image</button>` : ""}
          </div>
        </form>
      </div>
    </div>
  `;

  const syncPreview = () => {
    const color = document.getElementById("bColor").value;
    document.getElementById("brandLivePreview").style.background = color;
    document.getElementById("previewTitle").textContent = document.getElementById("bName").value || "ClinicLab";
    document.getElementById("previewSub").textContent = document.getElementById("bSub").value || "";
    if (!b.logo_url) {
      document.getElementById("previewLogo").textContent = document.getElementById("bLogoText").value || "+";
    }
  };

  ["bName", "bSub", "bLogoText", "bColor"].forEach((id) => {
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
      notify("Clinic branding updated.");
    } catch (err) {
      notify(err.message, "error");
    }
  });

  document.getElementById("brandLogoForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const updated = await api("/api/branding/logo", { method: "POST", body: new FormData(e.target) });
      applyBranding(updated);
      notify("Custom logo uploaded.");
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
        notify("Custom logo removed.");
        await renderBrandingPage();
      } catch (err) {
        notify(err.message, "error");
      }
    });
  }

  document.getElementById("btnResetBrand").addEventListener("click", async () => {
    try {
      const updated = await api("/api/branding", {
        method: "PUT",
        body: JSON.stringify({
          brand_name: "ClinicLab",
          brand_subtitle: "Test Results System",
          logo_text: "+",
          primary_color: "#0078D4",
          clear_logo: true,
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
