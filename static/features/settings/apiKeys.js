// ============================================================================
// SCREEN 11: SETTINGS > API KEYS (MULTIPLE AI PROVIDERS + SET DEFAULT)
// ============================================================================
async function renderApiKeysPage() {
  const providers = await api("/api/ai-providers");
  const root = document.getElementById("screenRoot");
  const currentQ = state.tableSearch.ai_providers || "";
  const activeDefault = providers.find((p) => p.is_default && p.is_active);

  root.innerHTML = `
    <div class="card">
      <div class="toolbar">
        <div class="search-bar">
          <input id="aiProvidersSearchInput" class="fluent-input" type="search"
                 placeholder="Quick search AI providers across visible columns..." value="${esc(currentQ)}" />
        </div>
        ${state.caps.canManageApiKeys ? `<button class="btn btn-primary" onclick="openAiProviderDrawer(null)">+ Add AI Provider</button>` : ""}
      </div>

      <div class="scan-meta-banner" style="margin-bottom:14px">
        ${
          activeDefault
            ? `<strong>Active Default AI for Auto-Read:</strong> ${esc(activeDefault.name)} (${esc(activeDefault.provider.toUpperCase())}${activeDefault.model ? ` · <code>${esc(activeDefault.model)}</code>` : " · Auto model"})`
            : `<strong>Active Default AI:</strong> None configured — Auto-Read will use offline Windows Built-in OCR.`
        }
      </div>

      ${DataTable.render("ai_providers", providers)}
    </div>
  `;

  document.getElementById("aiProvidersSearchInput").addEventListener("input", (e) => {
    filterTableByVisibleColumns("ai_providers", e.target.value);
  });
  applyAllTableColumnPrefs();
}

function openAiProviderDrawer(existing) {
  const isEdit = Boolean(existing && existing.id);
  const prov = existing?.provider || "groq";

  openDrawer(
    isEdit ? `Edit AI Provider: ${existing.name}` : "Add AI Provider",
    `
      <form id="aiProviderForm" class="drawer-form">
        <div class="form-group">
          <label>AI Name <span class="req">*</span></label>
          <input name="name" class="fluent-input" required value="${esc(existing?.name || "")}" placeholder="e.g. Groq Vision Primary, Gemini Clinic Backup" />
        </div>
        <div class="form-group">
          <label>Provider <span class="req">*</span></label>
          <select name="provider" id="aiProvSelect" class="fluent-select" required>
            <option value="groq" ${prov === "groq" ? "selected" : ""}>Groq Vision API (gsk_...)</option>
            <option value="gemini" ${prov === "gemini" ? "selected" : ""}>Google Gemini Vision API (AIza...)</option>
            <option value="openai" ${prov === "openai" ? "selected" : ""}>OpenAI Vision API (sk-...)</option>
            <option value="openrouter" ${prov === "openrouter" ? "selected" : ""}>OpenRouter Vision API</option>
            <option value="custom" ${prov === "custom" ? "selected" : ""}>Custom OpenAI-Compatible Endpoint</option>
          </select>
        </div>
        <div class="form-group">
          <label>${isEdit ? "New API Key (leave blank to keep current)" : "API Key"} ${isEdit ? "" : `<span class="req">*</span>`}</label>
          <div class="password-wrap">
            <input name="api_key" id="aiApiKeyInput" type="text" class="fluent-input" autocomplete="off" spellcheck="false"
                   data-lpignore="true" data-1p-ignore="true" ${isEdit ? "" : "required"}
                   style="-webkit-text-security: disc"
                   placeholder="${isEdit ? `Current: ${esc(existing.masked_key)}` : "Paste API key..."}" />
            <button type="button" id="aiToggleKeyBtn" class="pw-toggle-btn">Show</button>
          </div>
        </div>
        <div class="form-group">
          <label>Vision Model ID (Optional — leave blank for auto)</label>
          <input name="model" id="aiModelInput" class="fluent-input" value="${esc(existing?.model || "")}"
                 placeholder="e.g. qwen/qwen3.8-27b, gemini-2.0-flash, gpt-4o-mini" />
        </div>
        <div class="form-group" id="aiBaseUrlGroup" style="${prov === "custom" || existing?.base_url ? "" : "display:none"}">
          <label>Custom Chat Completions Base URL</label>
          <input name="base_url" id="aiBaseUrlInput" class="fluent-input" value="${esc(existing?.base_url || "")}"
                 placeholder="https://your-endpoint/v1/chat/completions" />
        </div>
        <div class="form-group">
          <label class="perm-item">
            <input type="checkbox" name="is_default" ${existing?.is_default ? "checked" : ""} />
            <span><strong>Set as Default AI</strong> (used automatically by Auto-Read Image / File)</span>
          </label>
        </div>
        <div class="form-group">
          <label class="perm-item">
            <input type="checkbox" name="is_active" ${!isEdit || existing?.is_active ? "checked" : ""} />
            <span>Active</span>
          </label>
        </div>
        <div class="drawer-footer">
          <button type="button" class="btn btn-subtle" onclick="closeDrawer()">Cancel</button>
          <button type="submit" class="btn btn-primary">${isEdit ? "Save Changes" : "Add AI Provider"}</button>
        </div>
      </form>
    `
  );

  const toggleKeyBtn = document.getElementById("aiToggleKeyBtn");
  const keyInp = document.getElementById("aiApiKeyInput");
  if (toggleKeyBtn && keyInp) {
    let hidden = true;
    toggleKeyBtn.addEventListener("click", () => {
      hidden = !hidden;
      keyInp.style.webkitTextSecurity = hidden ? "disc" : "none";
      toggleKeyBtn.textContent = hidden ? "Show" : "Hide";
    });
  }

  document.getElementById("aiProvSelect").addEventListener("change", (e) => {
    const grp = document.getElementById("aiBaseUrlGroup");
    if (grp) grp.style.display = e.target.value === "custom" ? "" : "none";
  });

  document.getElementById("aiProviderForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const payload = {
      name: fd.get("name"),
      provider: fd.get("provider"),
      api_key: fd.get("api_key"),
      model: fd.get("model"),
      base_url: fd.get("base_url") || "",
      is_default: fd.get("is_default") === "on",
      is_active: fd.get("is_active") === "on",
    };
    try {
      if (isEdit) {
        await api(`/api/ai-providers/${existing.id}`, { method: "PUT", body: JSON.stringify(payload) });
        notify(`AI provider '${payload.name}' updated.`);
      } else {
        await api("/api/ai-providers", { method: "POST", body: JSON.stringify(payload) });
        notify(`AI provider '${payload.name}' added.`);
      }
      closeDrawer();
      await renderApiKeysPage();
    } catch (err) {
      notify(err.message, "error");
    }
  });
}

async function setDefaultAiProvider(id, name) {
  try {
    await api(`/api/ai-providers/${id}/default`, { method: "POST", body: "{}" });
    notify(`'${name}' is now the default AI provider.`);
    await renderApiKeysPage();
  } catch (err) {
    notify(err.message, "error");
  }
}

async function deleteAiProvider(id, name) {
  if (!confirm(`Delete AI provider '${name}'?`)) return;
  try {
    await api(`/api/ai-providers/${id}`, { method: "DELETE" });
    notify(`AI provider '${name}' deleted.`);
    await renderApiKeysPage();
  } catch (err) {
    notify(err.message, "error");
  }
}
