// ============================================================================
// SETTINGS: APPOINTMENT WORKFLOW BUILDER (DRAG & DROP + FUNCTION + USER/ROLE PERMISSIONS)
// ============================================================================
let _wfStages = [];
let _wfFunctions = [];
let _wfRoles = [];
let _wfUsers = [];
let _wfSelectedIdx = 0;
let _wfDragIdx = null;

async function renderWorkflowBuilderPage() {
  const [wfData, roles, users] = await Promise.all([
    api("/api/workflow/appointments"),
    api("/api/roles").catch(() => []),
    api("/api/users").catch(() => []),
  ]);

  _wfStages = (wfData.stages || []).map((s) => ({
    ...s,
    allowed_roles: Array.isArray(s.allowed_roles) ? [...s.allowed_roles] : [],
    allowed_users: Array.isArray(s.allowed_users) ? [...s.allowed_users] : [],
  }));
  _wfFunctions = wfData.functions || [];
  _wfRoles = roles || [];
  _wfUsers = users || [];
  if (_wfSelectedIdx >= _wfStages.length) _wfSelectedIdx = Math.max(0, _wfStages.length - 1);

  drawWorkflowBuilder();
}

function getWfFuncLabel(fkey) {
  const found = _wfFunctions.find((f) => f.key === fkey);
  return found ? found.label : fkey;
}

function drawWorkflowBuilder() {
  const root = document.getElementById("screenRoot");
  const activeStages = _wfStages.filter((s) => s.is_active);
  const sel = _wfStages[_wfSelectedIdx] || null;

  root.innerHTML = `
    <div class="card" style="margin-bottom:14px">
      <div class="toolbar" style="margin-bottom:10px">
        <div>
          <strong style="font-size:14px">Live Appointment Workflow Preview</strong>
          <div class="muted" style="font-size:12px">Drag &amp; drop stages below to reorder, bind each stage to a clinic function, and set Role / User permissions.</div>
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap">
          <button type="button" class="btn btn-outline btn-sm" id="btnWfAddStage">+ Add Stage</button>
          <button type="button" class="btn btn-subtle btn-sm" id="btnWfReset">&#8634; Reset Default</button>
          <button type="button" class="btn btn-primary btn-sm" id="btnWfSave">&#128190; Save &amp; Apply Workflow</button>
        </div>
      </div>

      <div class="stage-pipeline-bar" style="margin-bottom:0">
        ${
          activeStages.length
            ? activeStages
                .map(
                  (s, idx) => `
                  ${idx > 0 ? `<span class="stage-arrow" aria-hidden="true">&rarr;</span>` : ""}
                  <button type="button" class="stage-pill ${sel && sel === s ? "active" : ""}" onclick="selectWfStageByRef(${_wfStages.indexOf(s)})">
                    <span>${idx + 1}. ${esc(s.stage_name)}</span>
                  </button>`
                )
                .join("")
            : `<span class="muted">No active stages.</span>`
        }
      </div>
    </div>

    <div class="wf-builder-grid">
      <div class="card">
        <div class="wf-col-head">
          <span>Workflow Stages (${_wfStages.length})</span>
          <span class="muted" style="font-size:11.5px">Drag &#10303; to reorder</span>
        </div>
        <div id="wfStageList" class="wf-stage-list">
          ${_wfStages
            .map((s, idx) => {
              const isSel = idx === _wfSelectedIdx;
              const roleSummary = s.allowed_roles.length ? s.allowed_roles.join(", ") : "Any Role";
              const userBadge = s.allowed_users.length ? ` · +${s.allowed_users.length} user(s)` : "";
              return `
                <div class="wf-stage-card ${isSel ? "selected" : ""} ${s.is_active ? "" : "inactive"}"
                     draggable="true" data-wf-idx="${idx}">
                  <span class="wf-drag-handle" title="Drag to reorder">&#10303;</span>
                  <span class="wf-step-badge">${idx + 1}</span>
                  <div class="wf-stage-info">
                    <div class="wf-stage-title">
                      <strong>${esc(s.stage_name || "Untitled Stage")}</strong>
                      <span class="badge badge-${esc(s.badge_tone || "info")}">${esc(getWfFuncLabel(s.function_key))}</span>
                      ${!s.is_active ? `<span class="badge badge-Low">Disabled</span>` : ""}
                    </div>
                    <div class="muted" style="font-size:11.5px; margin-top:2px">
                      &#128274; ${esc(roleSummary)}${esc(userBadge)}
                    </div>
                  </div>
                  <div class="wf-stage-actions">
                    <button type="button" class="btn btn-subtle btn-sm" onclick="event.stopPropagation(); moveWfStage(${idx}, -1)" ${idx === 0 ? "disabled" : ""} title="Move Up">&uarr;</button>
                    <button type="button" class="btn btn-subtle btn-sm" onclick="event.stopPropagation(); moveWfStage(${idx}, 1)" ${idx === _wfStages.length - 1 ? "disabled" : ""} title="Move Down">&darr;</button>
                    <button type="button" class="btn btn-danger btn-sm" onclick="event.stopPropagation(); removeWfStage(${idx})" ${_wfStages.length <= 1 ? "disabled" : ""} title="Delete Stage">&times;</button>
                  </div>
                </div>`;
            })
            .join("")}
        </div>
      </div>

      <div class="card">
        <div class="wf-col-head">
          <span>Stage Settings &amp; Permissions</span>
          ${sel ? `<span class="badge badge-info">Step #${_wfSelectedIdx + 1}</span>` : ""}
        </div>
        ${
          sel
            ? `
          <div class="drawer-form" style="gap:12px">
            <div class="form-grid">
              <div class="form-group">
                <label>Stage Name <span class="req">*</span></label>
                <input id="wfStageNameInput" class="fluent-input" value="${esc(sel.stage_name)}" placeholder="e.g. Register, Triage, Lab Test..." />
              </div>
              <div class="form-group">
                <label>Badge Color</label>
                <select id="wfBadgeToneSelect" class="fluent-select">
                  <option value="info" ${sel.badge_tone === "info" ? "selected" : ""}>Blue (Default)</option>
                  <option value="Low" ${sel.badge_tone === "Low" ? "selected" : ""}>Amber (Pending / Lab)</option>
                  <option value="Normal" ${sel.badge_tone === "Normal" ? "selected" : ""}>Green (Completed / Finish)</option>
                  <option value="High" ${sel.badge_tone === "High" ? "selected" : ""}>Orange (Attention)</option>
                  <option value="Critical" ${sel.badge_tone === "Critical" ? "selected" : ""}>Red (Urgent)</option>
                </select>
              </div>
            </div>

            <div class="form-group">
              <label>Apply to Function (Action opened on this step)</label>
              <select id="wfFunctionSelect" class="fluent-select">
                ${_wfFunctions
                  .map(
                    (f) => `<option value="${esc(f.key)}" ${sel.function_key === f.key ? "selected" : ""}>${esc(f.label)}</option>`
                  )
                  .join("")}
              </select>
            </div>

            <label class="perm-item">
              <input type="checkbox" id="wfActiveCheck" ${sel.is_active ? "checked" : ""} />
              <span><strong>Active Stage</strong> (visible in Appointments pipeline)</span>
            </label>

            <div class="appt-section" style="margin-bottom:0">
              <div class="appt-section-title">Permissions by Role</div>
              <div class="muted" style="font-size:11.5px; margin-bottom:6px">Select which roles can open and process appointments at this stage (Admin always has full access).</div>
              <div class="wf-perm-grid">
                ${_wfRoles
                  .map((r) => {
                    const checked = sel.allowed_roles.includes(r.name);
                    return `
                      <label class="perm-item">
                        <input type="checkbox" class="wf-role-cb" value="${esc(r.name)}" ${checked ? "checked" : ""} />
                        <span>${esc(r.name)}</span>
                      </label>`;
                  })
                  .join("")}
              </div>
            </div>

            <div class="appt-section" style="margin-bottom:0">
              <div class="appt-section-title">Permissions by Specific User (Optional)</div>
              <div class="muted" style="font-size:11.5px; margin-bottom:6px">Grant individual users access to this stage even if their role is not checked above.</div>
              <div class="wf-perm-grid">
                ${_wfUsers
                  .filter((u) => u.is_active)
                  .map((u) => {
                    const checked = sel.allowed_users.includes(u.username);
                    return `
                      <label class="perm-item">
                        <input type="checkbox" class="wf-user-cb" value="${esc(u.username)}" ${checked ? "checked" : ""} />
                        <span><strong>${esc(u.full_name)}</strong> <span class="muted">(${esc(u.username)} · ${esc(u.role)})</span></span>
                      </label>`;
                  })
                  .join("")}
              </div>
            </div>
          </div>
        `
            : `<p class="muted">Select a stage on the left to configure its function and permissions.</p>`
        }
      </div>
    </div>
  `;

  bindWorkflowBuilderEvents();
}

function selectWfStageByRef(idx) {
  _wfSelectedIdx = idx;
  drawWorkflowBuilder();
}

function moveWfStage(idx, delta) {
  const target = idx + delta;
  if (target < 0 || target >= _wfStages.length) return;
  const [moved] = _wfStages.splice(idx, 1);
  _wfStages.splice(target, 0, moved);
  _wfSelectedIdx = target;
  drawWorkflowBuilder();
}

function removeWfStage(idx) {
  if (_wfStages.length <= 1) return;
  _wfStages.splice(idx, 1);
  if (_wfSelectedIdx >= _wfStages.length) _wfSelectedIdx = _wfStages.length - 1;
  drawWorkflowBuilder();
}

function bindWorkflowBuilderEvents() {
  // Drag and Drop stage reordering
  document.querySelectorAll("#wfStageList .wf-stage-card").forEach((card) => {
    const idx = Number(card.dataset.wfIdx);
    card.addEventListener("click", () => {
      _wfSelectedIdx = idx;
      drawWorkflowBuilder();
    });
    card.addEventListener("dragstart", (e) => {
      _wfDragIdx = idx;
      card.classList.add("dragging");
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", String(idx));
    });
    card.addEventListener("dragover", (e) => {
      e.preventDefault();
      if (_wfDragIdx === null || _wfDragIdx === idx) return;
      card.classList.add("drag-over");
    });
    card.addEventListener("dragleave", () => card.classList.remove("drag-over"));
    card.addEventListener("drop", (e) => {
      e.preventDefault();
      card.classList.remove("drag-over");
      if (_wfDragIdx === null || _wfDragIdx === idx) return;
      const [moved] = _wfStages.splice(_wfDragIdx, 1);
      _wfStages.splice(idx, 0, moved);
      _wfSelectedIdx = idx;
      _wfDragIdx = null;
      drawWorkflowBuilder();
    });
    card.addEventListener("dragend", () => {
      card.classList.remove("dragging");
      _wfDragIdx = null;
    });
  });

  // Inspector live bindings
  const sel = _wfStages[_wfSelectedIdx];
  if (sel) {
    const nameInp = document.getElementById("wfStageNameInput");
    if (nameInp) {
      nameInp.addEventListener("input", () => {
        sel.stage_name = nameInp.value;
        // Update card title & preview text live without losing cursor focus
        const cardTitle = document.querySelector(`.wf-stage-card[data-wf-idx="${_wfSelectedIdx}"] .wf-stage-title strong`);
        if (cardTitle) cardTitle.textContent = sel.stage_name || "Untitled Stage";
      });
    }
    const funcSel = document.getElementById("wfFunctionSelect");
    if (funcSel) {
      funcSel.addEventListener("change", () => {
        sel.function_key = funcSel.value;
        drawWorkflowBuilder();
      });
    }
    const toneSel = document.getElementById("wfBadgeToneSelect");
    if (toneSel) {
      toneSel.addEventListener("change", () => {
        sel.badge_tone = toneSel.value;
        drawWorkflowBuilder();
      });
    }
    const actCb = document.getElementById("wfActiveCheck");
    if (actCb) {
      actCb.addEventListener("change", () => {
        sel.is_active = actCb.checked;
        drawWorkflowBuilder();
      });
    }
    document.querySelectorAll(".wf-role-cb").forEach((cb) => {
      cb.addEventListener("change", () => {
        const set = new Set(sel.allowed_roles);
        if (cb.checked) set.add(cb.value);
        else set.delete(cb.value);
        sel.allowed_roles = Array.from(set);
        drawWorkflowBuilder();
      });
    });
    document.querySelectorAll(".wf-user-cb").forEach((cb) => {
      cb.addEventListener("change", () => {
        const set = new Set(sel.allowed_users);
        if (cb.checked) set.add(cb.value);
        else set.delete(cb.value);
        sel.allowed_users = Array.from(set);
        drawWorkflowBuilder();
      });
    });
  }

  // Toolbar buttons
  document.getElementById("btnWfAddStage").addEventListener("click", () => {
    const n = _wfStages.length + 1;
    _wfStages.push({
      stage_key: `custom_stage_${Date.now()}`,
      stage_name: `New Stage ${n}`,
      function_key: "doctor_checkup",
      badge_tone: "info",
      allowed_roles: ["Admin", "Doctor"],
      allowed_users: [],
      is_active: true,
    });
    _wfSelectedIdx = _wfStages.length - 1;
    drawWorkflowBuilder();
  });

  document.getElementById("btnWfReset").addEventListener("click", async () => {
    if (!confirm("Reset appointment workflow back to the default 6 stages?")) return;
    try {
      const res = await api("/api/workflow/appointments/reset", { method: "POST", body: "{}" });
      _wfStages = res.stages || [];
      state.apptWorkflow = _wfStages.filter((s) => s.is_active);
      _wfSelectedIdx = 0;
      notify("Workflow reset to default 6 stages.");
      drawWorkflowBuilder();
    } catch (err) {
      notify(err.message, "error");
    }
  });

  document.getElementById("btnWfSave").addEventListener("click", async () => {
    try {
      const res = await api("/api/workflow/appointments", {
        method: "PUT",
        body: JSON.stringify({ stages: _wfStages }),
      });
      _wfStages = res.stages || [];
      state.apptWorkflow = _wfStages.filter((s) => s.is_active);
      notify("Appointment workflow saved & applied live!");
      drawWorkflowBuilder();
    } catch (err) {
      notify(err.message, "error");
    }
  });
}
