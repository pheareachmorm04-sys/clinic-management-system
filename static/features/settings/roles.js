// ============================================================================
// SCREEN 9: ROLE & MENU CONTROL PAGE (SEPARATE PAGE UNDER USER IN SETTINGS)
// ============================================================================
async function renderRolesPage() {
  state.roles = await api("/api/roles");
  const menuDefs = state.caps.menuDefinitions || [];
  const root = document.getElementById("screenRoot");

  root.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Roles &amp; Menu Control (${state.roles.length})</h2>
          <p class="muted" style="margin-top:4px">
            Toggle any switch below to <strong>Open</strong> or <strong>Hide</strong> that menu item for a role.
          </p>
        </div>
        ${state.caps.canManageUsers ? `<button class="btn btn-primary" onclick="openRoleModal(null)">+ Create Role</button>` : ""}
      </div>

      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Role</th>
              ${menuDefs.map((m) => `<th>${esc(m.label)}</th>`).join("")}
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${state.roles
              .map(
                (r) => `
              <tr>
                <td>
                  <strong>${esc(r.name)}</strong>
                  <div class="muted" style="font-size:11.5px">${esc(r.description || "")}</div>
                </td>
                ${menuDefs
                  .map((m) => {
                    const isOpen = Boolean(r.menus && r.menus[m.key]);
                    const locked = r.name === "Admin" && m.key === "roles";
                    return `
                    <td>
                      <label class="switch" title="${isOpen ? "Menu Open" : "Menu Hidden"}">
                        <input type="checkbox" ${isOpen ? "checked" : ""} ${locked || !state.caps.canManageUsers ? "disabled" : ""}
                               onchange="toggleRoleMenu('${esc(r.name)}', '${esc(m.key)}', this.checked)" />
                        <span class="switch-track"></span>
                        <span class="switch-state ${isOpen ? "open" : "closed"}">${isOpen ? "Open" : "Hidden"}</span>
                      </label>
                    </td>`;
                  })
                  .join("")}
                <td style="white-space:nowrap">
                  ${state.caps.canManageUsers ? `<button class="btn btn-outline btn-sm" onclick='openRoleModal(${JSON.stringify(r)})'>Edit</button>` : ""}
                  ${state.caps.canManageUsers && !r.is_system ? `<button class="btn btn-danger btn-sm" onclick="deleteRole('${esc(r.name)}')">Del</button>` : ""}
                </td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

async function switchToUser(username, role) {
  state.activeUsername = username;
  state.role = role;
  localStorage.setItem("clinic_username", username);
  localStorage.setItem("clinic_role", role);
  state.caps = await api("/api/me");
  renderRoleSwitcher();
  applyRoleVisibility();
  notify(`Switched to ${username} (${role})`, "info");
  renderCurrentScreen();
}

async function toggleRoleMenu(roleName, menuKey, isOpen) {
  const roleObj = state.roles.find((r) => r.name === roleName);
  if (!roleObj) return;
  const updatedMenus = { ...roleObj.menus, [menuKey]: isOpen };
  try {
    await api(`/api/roles/${encodeURIComponent(roleName)}`, {
      method: "PUT",
      body: JSON.stringify({ menus: updatedMenus }),
    });
    notify(`Menu '${menuKey}' ${isOpen ? "opened" : "hidden"} for ${roleName}.`);
    if (state.role === roleName) {
      state.caps = await api("/api/me");
      applyRoleVisibility();
    }
    await renderRolesPage();
  } catch (err) {
    notify(err.message, "error");
    await renderRolesPage();
  }
}


// Standard Read / Create-Edit / Delete actions apply uniformly to EVERY menu.
// Any permission outside these 3 standard actions (e.g. import:excel, ocr:extract, visits:*, reports:print)
// is treated as a Special Key chip under its parent menu.
const SPECIAL_KEY_MENU_MAP = {
  "visits:read": "patients",
  "visits:write": "patients",
  "visits:delete": "patients",
  "reports:read": "patients",
  "reports:write": "patients",
  "reports:delete": "patients",
  "import:excel": "results",
  "results:auto_read": "results",
  "ocr:extract": "results",
  "users:manage": "users",
};

function getStandardMenuPerms(menuKey) {
  return [
    { key: `${menuKey}:read`, label: "Read" },
    { key: `${menuKey}:write`, label: "Create / Edit" },
    { key: `${menuKey}:delete`, label: "Delete" },
  ];
}

function openRoleModal(existing) {
  const isEdit = Boolean(existing && existing.name);
  const menuDefs = state.caps.menuDefinitions || [];
  const currentMenus = existing?.menus || { dashboard: true, patients: true, results: true };
  const currentPerms = new Set(
    existing?.permissions || ["dashboard:read", "patients:read", "results:read", "reports:read", "analytics:read"]
  );

  // Only <menu>:read, <menu>:write, <menu>:delete are standard checkboxes;
  // every other permission key is grouped as a Special Key chip under its menu.
  const standardKeys = new Set();
  const menuKeysSet = new Set(menuDefs.map((m) => m.key));
  menuDefs.forEach((m) => {
    getStandardMenuPerms(m.key).forEach((p) => standardKeys.add(p.key));
  });

  const customByMenu = {};
  menuDefs.forEach((m) => { customByMenu[m.key] = []; });
  const allRolePerms = new Set(currentPerms);
  (state.roles || []).forEach((r) => {
    (r.permissions || []).forEach((p) => allRolePerms.add(p));
  });
  Array.from(allRolePerms).forEach((k) => {
    if (standardKeys.has(k)) return;
    const prefix = k.split(":")[0];
    const mapped = SPECIAL_KEY_MENU_MAP[k] || (menuKeysSet.has(prefix) ? prefix : (menuDefs[0]?.key || "dashboard"));
    if (customByMenu[mapped] && !customByMenu[mapped].includes(k)) {
      customByMenu[mapped].push(k);
    }
  });

  openDrawer(
    isEdit ? `Edit Role: ${existing.name}` : "Create New Role",
    `
      <form id="roleForm" class="drawer-form">
        <div class="form-group">
          <label>Role Name <span class="req">*</span></label>
          <input name="name" class="fluent-input" required ${isEdit ? "readonly" : ""} value="${esc(existing?.name || "")}" placeholder="e.g. Receptionist" />
        </div>
        <div class="form-group">
          <label>Description</label>
          <input name="description" class="fluent-input" value="${esc(existing?.description || "")}" placeholder="Short role summary" />
        </div>
        <div class="form-group">
          <label>Menus &amp; Action Permissions (Read / Create-Edit / Delete + Special Keys)</label>
          <div class="menu-perm-tree">
            ${menuDefs
              .map((m) => {
                const isOpen = Boolean(currentMenus[m.key]);
                const locked = isEdit && existing.name === "Admin" && m.key === "roles";
                const stdPerms = getStandardMenuPerms(m.key);
                return `
                  <div class="menu-perm-card ${isOpen ? "" : "is-hidden-menu"}" data-menu-card="${esc(m.key)}">
                    <div class="menu-perm-parent">
                      <label class="menu-perm-parent-left">
                        <input type="checkbox" class="menu-parent-cb" data-menu-key="${esc(m.key)}"
                               name="menu_${esc(m.key)}" ${isOpen ? "checked" : ""} ${locked ? "disabled checked" : ""} />
                        <span>${esc(m.label)}</span>
                      </label>
                      <button type="button" class="menu-add-special-btn" data-toggle-special="${esc(m.key)}" title="Add custom special key for ${esc(m.label)}">+ Special Key</button>
                    </div>
                    <div class="menu-perm-children" data-children-for="${esc(m.key)}">
                      ${stdPerms
                        .map(
                          (p) => `
                        <label class="menu-perm-child">
                          <input type="checkbox" class="role-perm-cb" value="${esc(p.key)}" ${currentPerms.has(p.key) ? "checked" : ""} />
                          <span>${esc(p.label)}</span>
                        </label>`
                        )
                        .join("")}
                      <span class="menu-custom-specials" data-custom-specials="${esc(m.key)}" style="display:inline-flex; flex-wrap:wrap; gap:6px"></span>
                    </div>
                    <div class="menu-special-input-row hidden" data-special-row="${esc(m.key)}">
                      <span class="menu-special-prefix">${esc(m.key)}:</span>
                      <input type="text" class="fluent-input" style="padding:4px 8px; font-size:12.5px"
                             data-special-input="${esc(m.key)}" placeholder="e.g. export, approve, print" />
                      <button type="button" class="btn btn-primary btn-sm" data-special-save="${esc(m.key)}">Add</button>
                    </div>
                  </div>`;
              })
              .join("")}
          </div>
        </div>

        <div class="drawer-footer">
          <button type="button" class="btn btn-subtle" onclick="closeDrawer()">Cancel</button>
          <button type="submit" class="btn btn-primary">${isEdit ? "Save Role" : "Create Role"}</button>
        </div>
      </form>
    `
  );

  // Render custom special keys inside each menu card
  const renderMenuCustomKeys = (menuKey) => {
    const holder = document.querySelector(`[data-custom-specials="${menuKey}"]`);
    if (!holder) return;
    const list = customByMenu[menuKey] || [];
    holder.innerHTML = list
      .map(
        (fullKey, idx) => `
        <label class="menu-special-chip" title="${esc(fullKey)}">
          <input type="checkbox" class="role-perm-cb" value="${esc(fullKey)}" ${currentPerms.has(fullKey) ? "checked" : ""} />
          <span>${esc(fullKey)}</span>
          <button type="button" class="rm-special-btn" data-rm-menu="${esc(menuKey)}" data-rm-idx="${idx}" title="Remove">&times;</button>
        </label>`
      )
      .join("");

    holder.querySelectorAll(".rm-special-btn").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const removed = customByMenu[btn.dataset.rmMenu].splice(Number(btn.dataset.rmIdx), 1)[0];
        if (removed) currentPerms.delete(removed);
        renderMenuCustomKeys(btn.dataset.rmMenu);
      });
    });
  };

  menuDefs.forEach((m) => renderMenuCustomKeys(m.key));

  // Toggle "+ Special Key" inline input under each menu
  document.querySelectorAll("[data-toggle-special]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const mkey = btn.dataset.toggleSpecial;
      const row = document.querySelector(`[data-special-row="${mkey}"]`);
      if (!row) return;
      const willShow = row.classList.contains("hidden");
      row.classList.toggle("hidden", !willShow);
      if (willShow) {
        const inp = row.querySelector(`[data-special-input="${mkey}"]`);
        if (inp) inp.focus();
      }
    });
  });

  // Add special key prefixed with menuKey (e.g. 'export' -> 'patients:export')
  const addSpecialKeyForMenu = (mkey) => {
    const inp = document.querySelector(`[data-special-input="${mkey}"]`);
    if (!inp) return;
    let raw = inp.value.trim().toLowerCase().replace(/\s+/g, "_");
    if (!raw) return;
    const fullKey = raw.includes(":") ? raw : `${mkey}:${raw}`;
    if (!/^[a-z0-9_-]+:[a-z0-9_-]+$/.test(fullKey)) {
      notify("Use letters, numbers, underscores or hyphens (e.g. export, approve).", "error");
      return;
    }
    if (!customByMenu[mkey].includes(fullKey)) {
      customByMenu[mkey].push(fullKey);
    }
    currentPerms.add(fullKey);
    renderMenuCustomKeys(mkey);
    notify(`Added special key '${fullKey}' (click Save Role to persist).`, "info");
    inp.value = "";
    // Auto-open parent menu if it was hidden
    const parentCb = document.querySelector(`.menu-parent-cb[data-menu-key="${mkey}"]`);
    if (parentCb && !parentCb.checked) {
      parentCb.checked = true;
      parentCb.closest(".menu-perm-card")?.classList.remove("is-hidden-menu");
    }
  };

  document.querySelectorAll("[data-special-save]").forEach((btn) => {
    btn.addEventListener("click", () => addSpecialKeyForMenu(btn.dataset.specialSave));
  });
  document.querySelectorAll("[data-special-input]").forEach((inp) => {
    inp.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        addSpecialKeyForMenu(inp.dataset.specialInput);
      }
    });
  });

  // Toggling a parent menu dims/clears its child actions when hidden, or auto-checks Read when opened
  document.querySelectorAll("#roleForm .menu-parent-cb").forEach((cb) => {
    cb.addEventListener("change", () => {
      const card = cb.closest(".menu-perm-card");
      if (!card) return;
      card.classList.toggle("is-hidden-menu", !cb.checked);
      const childBoxes = card.querySelectorAll(".menu-perm-children input[type='checkbox']");
      if (!cb.checked) {
        childBoxes.forEach((c) => { c.checked = false; });
      } else if (childBoxes.length && !Array.from(childBoxes).some((c) => c.checked)) {
        childBoxes[0].checked = true;
      }
    });
  });

  document.getElementById("roleForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    // Auto-flush any text typed into a "+ Special Key" input even if user clicked Save Role directly
    document.querySelectorAll("#roleForm [data-special-input]").forEach((inp) => {
      if (inp.value.trim()) {
        addSpecialKeyForMenu(inp.dataset.specialInput);
      }
    });

    const fd = new FormData(e.target);
    const menus = {};
    menuDefs.forEach((m) => {
      const lockedAdminRole = isEdit && existing.name === "Admin" && m.key === "roles";
      menus[m.key] = lockedAdminRole ? true : fd.get(`menu_${m.key}`) === "on";
    });
    const permissions = Array.from(
      new Set(Array.from(document.querySelectorAll("#roleForm .role-perm-cb:checked")).map((c) => c.value))
    );
    const payload = {
      name: fd.get("name"),
      description: fd.get("description"),
      menus,
      permissions,
    };

    try {
      let saved;
      if (isEdit) {
        saved = await api(`/api/roles/${encodeURIComponent(existing.name)}`, { method: "PUT", body: JSON.stringify(payload) });
      } else {
        saved = await api("/api/roles", { method: "POST", body: JSON.stringify(payload) });
      }
      const savedSet = new Set((saved && saved.permissions) || []);
      const dropped = permissions.filter((p) => !savedSet.has(p));
      if (dropped.length) {
        notify(`Server ignored custom key(s): ${dropped.join(", ")}. Please restart 'python run.py'.`, "error");
      } else {
        notify(isEdit ? `Role '${existing.name}' updated.` : `Role '${payload.name}' created.`);
      }
      if (state.role === payload.name) {
        state.caps = await api("/api/me");
        applyRoleVisibility();
      }
      closeDrawer();
      await renderRolesPage();
    } catch (err) {
      notify(err.message, "error");
    }
  });
}

async function deleteRole(roleName) {
  if (!confirm(`Delete custom role '${roleName}'?`)) return;
  try {
    await api(`/api/roles/${encodeURIComponent(roleName)}`, { method: "DELETE" });
    notify(`Role '${roleName}' deleted.`);
    await renderRolesPage();
  } catch (err) {
    notify(err.message, "error");
  }
}

