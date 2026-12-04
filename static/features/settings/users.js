// ============================================================================
// SCREEN 8: USER MANAGEMENT PAGE (SEPARATE PAGE UNDER SETTINGS)
// ============================================================================
async function renderUsersPage() {
  [state.users, state.roles] = await Promise.all([api("/api/users"), api("/api/roles")]);
  renderRoleSwitcher();
  const root = document.getElementById("screenRoot");
  const currentQ = state.tableSearch.users || "";

  root.innerHTML = `
    <div class="card">
      <div class="toolbar">
        <div class="search-bar">
          <input id="usersSearchInput" class="fluent-input" type="search"
                 placeholder="Quick search across all visible columns..." value="${esc(currentQ)}" />
        </div>
        ${state.caps.canManageUsers ? `<button class="btn btn-primary" onclick="openUserModal(null)">+ Create User</button>` : ""}
      </div>
      ${DataTable.render("users", state.users)}
    </div>
  `;
  document.getElementById("usersSearchInput").addEventListener("input", (e) => {
    filterTableByVisibleColumns("users", e.target.value);
  });
  applyAllTableColumnPrefs();
}


function openUserModal(existing) {
  const isEdit = Boolean(existing && existing.id);
  openDrawer(
    isEdit ? `Edit User: ${existing.username}` : "Create New User",
    `
      <form id="userForm" class="drawer-form">
        <div class="form-group">
          <label>Username <span class="req">*</span></label>
          <input name="username" class="fluent-input" required ${isEdit ? "readonly" : ""} value="${esc(existing?.username || "")}" placeholder="e.g. dr.sopheak" />
        </div>
        <div class="form-group">
          <label>Full Name <span class="req">*</span></label>
          <input name="full_name" class="fluent-input" required value="${esc(existing?.full_name || "")}" placeholder="Dr. Sopheak Rath" />
        </div>
        <div class="form-group">
          <label>Email <span class="req">*</span></label>
          <input name="email" type="email" class="fluent-input" required value="${esc(existing?.email || "")}" placeholder="sopheak@clinic.local" />
        </div>
        <div class="form-group">
          <label>Role <span class="req">*</span></label>
          <select name="role" class="fluent-select" required>
            ${state.roles.map((r) => `<option value="${esc(r.name)}" ${existing?.role === r.name ? "selected" : ""}>${esc(r.name)}</option>`).join("")}
          </select>
        </div>
        <div class="form-group">
          <label>${isEdit ? "New Password" : "Password"} ${isEdit ? "" : `<span class="req">*</span>`}</label>
          <input name="password" type="password" class="fluent-input" autocomplete="new-password"
                 ${isEdit ? "" : "required"} minlength="6" placeholder="${isEdit ? "Leave blank to keep current" : "Min 6 characters"}" />
        </div>
        <div class="form-group">
          <label class="perm-item">
            <input type="checkbox" name="is_active" ${!isEdit || existing?.is_active ? "checked" : ""} />
            <span>Account Active</span>
          </label>
        </div>
        <div class="drawer-footer">
          <button type="button" class="btn btn-subtle" onclick="closeDrawer()">Cancel</button>
          <button type="submit" class="btn btn-primary">${isEdit ? "Save User" : "Create User"}</button>
        </div>
      </form>
    `
  );

  document.getElementById("userForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const payload = {
      username: fd.get("username"),
      full_name: fd.get("full_name"),
      email: fd.get("email"),
      role: fd.get("role"),
      password: fd.get("password"),
      is_active: fd.get("is_active") === "on",
    };
    try {
      if (isEdit) {
        await api(`/api/users/${existing.id}`, { method: "PUT", body: JSON.stringify(payload) });
        notify("User updated successfully.");
      } else {
        await api("/api/users", { method: "POST", body: JSON.stringify(payload) });
        notify(`User '${payload.username}' created successfully.`);
      }
      closeDrawer();
      await renderUsersPage();
    } catch (err) {
      notify(err.message, "error");
    }
  });
}

async function deleteUser(uid, username) {
  if (!confirm(`Delete user '${username}'?`)) return;
  try {
    await api(`/api/users/${uid}`, { method: "DELETE" });
    notify(`User '${username}' deleted.`);
    await renderUsersPage();
  } catch (err) {
    notify(err.message, "error");
  }
}

