// ============================================================================
// SETTINGS: DATABASE BACKUP & RESTORE
// ============================================================================
function formatBytes(bytes) {
  const b = Number(bytes) || 0;
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}

async function renderBackupPage() {
  const info = await api("/api/backup/info");
  const c = info.counts || {};
  const r2 = info.r2 || {};
  const root = document.getElementById("screenRoot");

  root.innerHTML = `
    <div class="kpi-grid">
      ${renderKpiCard("Database Size", formatBytes(info.db_size_bytes), "SQLite clinic.db")}
      ${renderKpiCard("Uploaded Files", info.upload_files_count || 0, formatBytes(info.upload_total_bytes))}
      ${renderKpiCard("Cloudflare R2", r2.configured ? "Connected" : "Local Only", r2.configured ? `Bucket: ${r2.bucket}` : "Set R2_* env vars on Railway", r2.configured ? "success" : "")}
      ${renderKpiCard("Lab Results / Scans", `${c.test_results || 0} / ${c.medical_reports || 0}`, `${c.patients || 0} patients · ${c.appointments || 0} appts`)}
    </div>

    <div class="card" style="margin-bottom:16px">
      <div class="wf-col-head">
        <span>&#9729; Cloudflare R2 Cloud Sync (10 GB Free Storage)</span>
        <span class="badge ${r2.configured ? "badge-Normal" : "badge-Low"}">${r2.configured ? `Connected (${esc(r2.bucket)})` : "Not Configured"}</span>
      </div>
      ${
        r2.configured
          ? `
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px">
              <div style="font-size:13px">
                Automatic cloud sync is <strong>active</strong>. Database changes sync to Cloudflare R2 automatically, and uploaded X-Rays/Scans/Lab Images are stored directly in R2 (no local disk needed).
                <div class="muted" style="font-size:12px; margin-top:4px">
                  Last Sync: <strong>${esc(r2.last_sync_at || "Pending first write")}</strong> · Syncs: <strong>${r2.sync_count || 0}</strong>
                  ${r2.last_error ? ` · <span style="color:#D13438">Error: ${esc(r2.last_error)}</span>` : ""}
                </div>
              </div>
              <div style="display:flex; gap:8px; flex-wrap:wrap">
                <button type="button" id="btnR2CheckUnused" class="btn btn-outline btn-sm">&#128269; Check Unused R2 Images</button>
                <button type="button" id="btnR2SyncNow" class="btn btn-primary btn-sm">&#9729; Sync Database to R2</button>
              </div>
            </div>
            <div id="r2UnusedBox" class="hidden" style="margin-top:12px"></div>
          `
          : `
            <div class="muted" style="font-size:12.5px">
              To connect Cloudflare R2 (10 GB free) on Railway, add these 4 Variables in Railway → <strong>Variables</strong>:
              <code>R2_ACCOUNT_ID</code>, <code>R2_ACCESS_KEY_ID</code>, <code>R2_SECRET_ACCESS_KEY</code>, <code>R2_BUCKET_NAME</code>.
            </div>
          `
      }
    </div>

    <div class="grid-2">
      <div class="card">
        <div class="wf-col-head">
          <span>&#128190; Backup Database &amp; Uploads</span>
          <span class="badge badge-Normal">Safe Hot Backup</span>
        </div>
        <p class="muted" style="font-size:13px; margin-bottom:14px">
          Create a consistent snapshot of your clinic database while the system is running.
          Use <strong>Full Backup (.zip)</strong> to include all uploaded X-Rays, scans, PDFs, and clinic logo.
        </p>
        <div style="display:flex; flex-direction:column; gap:10px">
          <a href="/api/backup/download?format=zip" class="btn btn-primary" style="text-decoration:none; justify-content:center">
            &#11015; Download Full Backup (.zip — DB + Uploads)
          </a>
          <a href="/api/backup/download?format=db" class="btn btn-outline" style="text-decoration:none; justify-content:center">
            &#11015; Download Database Only (.db)
          </a>
        </div>
        <div class="muted" style="font-size:11.5px; margin-top:12px">
          <strong>Database Path:</strong> <code>${esc(info.db_path || "")}</code>
        </div>
      </div>

      <div class="card">
        <div class="wf-col-head">
          <span>&#9888; Restore Database from Backup</span>
          <span class="badge badge-High">Admin Only</span>
        </div>
        <div class="appt-order-banner" style="margin-bottom:12px">
          <div class="appt-order-label">Safety Protection Enabled</div>
          <div style="font-size:12.5px">
            Before restoring, the system validates SQLite integrity and automatically saves a
            <strong>pre-restore safety backup</strong> of your current database.
          </div>
        </div>
        <form id="restoreBackupForm" class="drawer-form" style="gap:10px">
          <div class="form-group">
            <label>Select Backup File (<code>.zip</code> or <code>.db</code>) <span class="req">*</span></label>
            <input id="restoreFileInput" name="file" type="file" accept=".zip,.db,.sqlite,.sqlite3" class="fluent-input" required />
          </div>
          <div style="display:flex; justify-content:flex-end">
            <button type="submit" id="btnRestoreDb" class="btn btn-danger">&#11014; Restore Database</button>
          </div>
        </form>
        <div id="restoreResultBox" class="hidden" style="margin-top:12px"></div>
      </div>
    </div>

    <div class="card" style="margin-top:16px">
      <div class="wf-col-head">
        <span>Database Tables &amp; Automatic Safety Snapshots</span>
      </div>
      <div class="grid-2">
        <div>
          <div class="doc-order-label">Current Table Record Counts</div>
          <table class="appt-mini-table">
            <thead><tr><th>Table</th><th>Records</th></tr></thead>
            <tbody>
              <tr><td>Patients</td><td><strong>${c.patients || 0}</strong></td></tr>
              <tr><td>Appointments</td><td><strong>${c.appointments || 0}</strong></td></tr>
              <tr><td>Clinical Visits Timeline</td><td><strong>${c.clinical_visits || 0}</strong></td></tr>
              <tr><td>Blood / Lab Test Results</td><td><strong>${c.test_results || 0}</strong></td></tr>
              <tr><td>Scans &amp; Medical Reports</td><td><strong>${c.medical_reports || 0}</strong></td></tr>
              <tr><td>Users / Roles</td><td><strong>${c.users || 0} / ${c.roles || 0}</strong></td></tr>
              <tr><td>Auto-Learned OCR Test Keys</td><td><strong>${c.learned_test_aliases || 0}</strong></td></tr>
            </tbody>
          </table>
        </div>
        <div>
          <div class="doc-order-label">Auto Safety Backups (Saved Before Restore)</div>
          ${
            (info.safety_backups || []).length
              ? `<table class="appt-mini-table">
                  <thead><tr><th>Snapshot</th><th>Size</th><th>Created</th></tr></thead>
                  <tbody>
                    ${info.safety_backups
                      .map((sb) => `<tr><td><code>${esc(sb.name)}</code></td><td>${formatBytes(sb.size_bytes)}</td><td class="muted">${esc(sb.created_at)}</td></tr>`)
                      .join("")}
                  </tbody>
                </table>`
              : `<div class="muted" style="font-size:12.5px; padding:8px 0">No pre-restore safety snapshots yet. One is automatically created whenever you restore a backup.</div>`
          }
        </div>
      </div>
    </div>
  `;

  const btnR2Sync = document.getElementById("btnR2SyncNow");
  if (btnR2Sync) {
    btnR2Sync.addEventListener("click", async () => {
      btnR2Sync.disabled = true;
      btnR2Sync.textContent = "Syncing DB...";
      try {
        const res = await api("/api/backup/r2-sync", { method: "POST", body: "{}" });
        notify(`Synced clinic.db (${formatBytes(res.bytes)}) to Cloudflare R2!`);
        await renderBackupPage();
      } catch (err) {
        notify(err.message, "error");
        btnR2Sync.disabled = false;
        btnR2Sync.textContent = "☁ Sync Database to R2";
      }
    });
  }

  const btnR2Check = document.getElementById("btnR2CheckUnused");
  if (btnR2Check) {
    btnR2Check.addEventListener("click", async () => {
      btnR2Check.disabled = true;
      btnR2Check.textContent = "Checking R2...";
      try {
        const res = await api("/api/backup/r2-unused");
        const box = document.getElementById("r2UnusedBox");
        box.classList.remove("hidden");
        if (!res.unused_count) {
          box.innerHTML = `
            <div class="appt-summary-strip" style="background:#F1FAF1; border-color:#C8E6C9">
              <span><strong>&#10003; Clean!</strong> All ${res.total_r2_images} image(s) in R2 are currently used in the database.</span>
            </div>
          `;
        } else {
          box.innerHTML = `
            <div class="appt-order-banner" style="margin:0">
              <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px">
                <div>
                  <div class="appt-order-label">Found ${res.unused_count} Unused Image(s) in Cloudflare R2 (${formatBytes(res.unused_bytes)})</div>
                  <div class="muted" style="font-size:12px">Total in R2: ${res.total_r2_images} · Referenced in DB: ${res.used_images} · Orphan/Unused: ${res.unused_count}</div>
                </div>
                <button type="button" id="btnR2DeleteUnused" class="btn btn-danger btn-sm">&#128465; Delete ${res.unused_count} Unused from R2</button>
              </div>
              <table class="appt-mini-table">
                <thead><tr><th>Unused R2 Path</th><th>Size</th><th>Last Modified</th></tr></thead>
                <tbody>
                  ${res.unused_files
                    .slice(0, 30)
                    .map((f) => `<tr><td><code>${esc(f.key)}</code></td><td>${formatBytes(f.size)}</td><td class="muted">${esc((f.last_modified || "").slice(0, 19).replace("T", " "))}</td></tr>`)
                    .join("")}
                </tbody>
              </table>
            </div>
          `;
          document.getElementById("btnR2DeleteUnused").addEventListener("click", async () => {
            if (!confirm(`Permanently delete ${res.unused_count} unused image(s) (${formatBytes(res.unused_bytes)}) from Cloudflare R2?`)) return;
            const delBtn = document.getElementById("btnR2DeleteUnused");
            delBtn.disabled = true;
            delBtn.textContent = "Deleting...";
            try {
              const delRes = await api("/api/backup/r2-cleanup", { method: "POST", body: "{}" });
              notify(`Deleted ${delRes.deleted_count} unused image(s) from R2 (freed ${formatBytes(delRes.freed_bytes)}).`);
              box.innerHTML = `
                <div class="appt-summary-strip" style="background:#F1FAF1; border-color:#C8E6C9">
                  <span><strong>&#10003; Cleaned!</strong> Deleted ${delRes.deleted_count} unused image(s) from R2 (freed ${formatBytes(delRes.freed_bytes)}).</span>
                </div>
              `;
            } catch (err) {
              notify(err.message, "error");
              delBtn.disabled = false;
              delBtn.textContent = `🗑 Delete ${res.unused_count} Unused from R2`;
            }
          });
        }
      } catch (err) {
        notify(err.message, "error");
      } finally {
        btnR2Check.disabled = false;
        btnR2Check.textContent = "🔍 Check Unused R2 Images";
      }
    });
  }

  document.getElementById("restoreBackupForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fileInput = document.getElementById("restoreFileInput");
    if (!fileInput.files || !fileInput.files.length) {
      notify("Please select a .zip or .db backup file.", "error");
      return;
    }
    const fname = fileInput.files[0].name;
    if (!confirm(`Restore database from "${fname}"?\n\nThis will replace current clinic data (an automatic safety backup will be saved first).`)) {
      return;
    }
    const btn = document.getElementById("btnRestoreDb");
    btn.disabled = true;
    btn.textContent = "Restoring...";
    try {
      const fd = new FormData();
      fd.append("file", fileInput.files[0]);
      const res = await api("/api/backup/restore", { method: "POST", body: fd });
      notify(`Database restored from ${res.sourceFile}! Safety copy: ${res.safetyBackup}`);
      const box = document.getElementById("restoreResultBox");
      if (box) {
        box.classList.remove("hidden");
        box.innerHTML = `
          <div class="appt-summary-strip" style="background:#F1FAF1; border-color:#C8E6C9">
            <span><strong>&#10003; Restore Successful!</strong></span>
            <span>Safety copy: <code>${esc(res.safetyBackup)}</code></span>
            <span>Uploads restored: <strong>${res.uploadsRestored || 0}</strong></span>
          </div>
        `;
      }
      await loadBranding();
      await renderBackupPage();
    } catch (err) {
      notify(err.message, "error");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "⬆ Restore Database";
      }
    }
  });
}
