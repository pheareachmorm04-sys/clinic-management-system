/**
 * Reusable DataTable Module
 * Handles declarative table rendering, per-user column visibility,
 * drag-and-drop column reordering, click-to-sort headers, and visible-column quick search.
 */
(function (global) {
  "use strict";

  let _ctx = { state: null, api: null, notify: null };
  let _dragState = null;
  const DEFAULT_PAGE_SIZE = 30;
  const _pageState = {}; // { [tableKey]: { limit: 30, step: 30 } }

  function getPageInfo(tableKey) {
    if (!_pageState[tableKey]) {
      _pageState[tableKey] = { limit: DEFAULT_PAGE_SIZE, step: DEFAULT_PAGE_SIZE };
    }
    return _pageState[tableKey];
  }

  function esc(val) {
    return String(val ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  }

  function init(ctx) {
    _ctx = ctx;
  }

  function getSchema(tableKey) {
    return (global.TABLE_SCHEMAS && global.TABLE_SCHEMAS[tableKey]) || null;
  }

  function getDefaultHidden(tableKey) {
    const schema = getSchema(tableKey);
    if (!schema) return [];
    return schema.columns.filter((c) => c.defaultVisible === false).map((c) => c.key);
  }

  function getTablePref(tableKey) {
    const raw = _ctx.state.columnPrefs[tableKey];
    if (!raw) {
      return { hidden: getDefaultHidden(tableKey), order: [] };
    }
    if (Array.isArray(raw)) {
      return { hidden: [...raw], order: [] };
    }
    return {
      hidden: Array.isArray(raw.hidden) ? [...raw.hidden] : [],
      order: Array.isArray(raw.order) ? [...raw.order] : [],
    };
  }

  /**
   * Render a schema-driven HTML table string for `tableKey`.
   */
  function render(tableKey, rows) {
    const schema = getSchema(tableKey);
    if (!schema) {
      return `<p class="muted">Unknown table schema: ${esc(tableKey)}</p>`;
    }
    const cols = schema.columns;
    const renderCtx = { caps: _ctx.state.caps || {} };

    const theadHtml = cols
      .map(
        (c) =>
          `<th data-col-key="${esc(c.key)}" data-col-label="${esc(c.label)}"${c.sortable === false ? ' data-sortable="false"' : ""}${c.searchable === false ? ' data-searchable="false"' : ""}>${esc(c.label)}</th>`
      )
      .join("");

    const tbodyHtml =
      rows && rows.length
        ? rows
            .map((row) => {
              const rowAttr = typeof schema.rowAttrs === "function" ? ` ${schema.rowAttrs(row, renderCtx)}` : "";
              const tds = cols
                .map((c) => {
                  const tdAttr = typeof c.tdAttrs === "function" ? ` ${c.tdAttrs(row, renderCtx)}` : "";
                  return `<td${tdAttr}>${c.render(row, renderCtx)}</td>`;
                })
                .join("");
              return `<tr${rowAttr}>${tds}</tr>`;
            })
            .join("")
        : `<tr><td colspan="${cols.length}" class="muted">${esc(schema.emptyText || "No records found.")}</td></tr>`;

    return `
      <div class="table-wrap">
        <table data-table-key="${esc(tableKey)}">
          <thead><tr>${theadHtml}</tr></thead>
          <tbody>${tbodyHtml}</tbody>
        </table>
      </div>
      <div class="table-pagination" data-pagination-for="${esc(tableKey)}"></div>
    `;
  }

  function getDataHeaders(table) {
    return Array.from(table.querySelectorAll("thead th:not(.col-gear-th)"));
  }

  function getColKey(th, idx) {
    if (!th.dataset.colKey) {
      const label = (th.dataset.colLabel || th.textContent || "").trim();
      th.dataset.colLabel = label;
      th.dataset.colKey = label.toLowerCase().replace(/[^a-z0-9]+/g, "_") || `col_${idx}`;
    }
    return th.dataset.colKey;
  }

  function reorderColumns(table, desiredOrder) {
    if (!desiredOrder || !desiredOrder.length) return;
    const headRow = table.querySelector("thead tr");
    if (!headRow) return;
    const gearTh = headRow.querySelector("th.col-gear-th");
    const headers = getDataHeaders(table);
    const currentKeys = headers.map((th, i) => getColKey(th, i));

    const finalKeys = [];
    desiredOrder.forEach((k) => {
      if (currentKeys.includes(k) && !finalKeys.includes(k)) finalKeys.push(k);
    });
    currentKeys.forEach((k) => {
      if (!finalKeys.includes(k)) finalKeys.push(k);
    });

    const indexPerm = finalKeys.map((k) => currentKeys.indexOf(k));
    if (indexPerm.every((pos, i) => pos === i)) return;

    indexPerm.map((idx) => headers[idx]).forEach((th) => headRow.insertBefore(th, gearTh || null));

    table.querySelectorAll("tbody tr").forEach((tr) => {
      if (tr.children.length === 1 && tr.children[0].hasAttribute("colspan")) return;
      const gearTd = tr.querySelector("td.col-gear-td");
      const dataTds = Array.from(tr.querySelectorAll("td:not(.col-gear-td)"));
      if (dataTds.length !== headers.length) return;
      indexPerm.map((idx) => dataTds[idx]).forEach((td) => tr.insertBefore(td, gearTd || null));
    });
  }

  function enhanceHeader(table) {
    const tableKey = table.getAttribute("data-table-key");
    const headRow = table.querySelector("thead tr");
    if (!headRow || headRow.dataset.enhanced === "1") return;
    headRow.dataset.enhanced = "1";

    const headers = getDataHeaders(table);
    table.dataset.defaultOrder = JSON.stringify(headers.map((th, idx) => getColKey(th, idx)));

    headers.forEach((th, idx) => {
      const key = getColKey(th, idx);
      const isSortable = th.dataset.sortable !== "false" && key !== "actions";
      th.classList.add("draggable-th");
      th.setAttribute("draggable", "true");

      if (isSortable) {
        th.classList.add("sortable-th");
        const icon = document.createElement("span");
        icon.className = "sort-icon";
        icon.textContent = "⇅";
        th.appendChild(icon);
        th.title = `Click to sort · Drag to move '${th.dataset.colLabel}'`;
        th.addEventListener("click", () => {
          if (_dragState && _dragState.justDragged) return;
          sortBy(tableKey, key);
        });
      } else {
        th.title = "Drag to move column";
      }

      th.addEventListener("dragstart", (e) => {
        _dragState = { tableKey, sourceKey: key, justDragged: false };
        th.classList.add("dragging-col");
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", key);
      });

      th.addEventListener("dragover", (e) => {
        if (!_dragState || _dragState.tableKey !== tableKey || _dragState.sourceKey === key) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        const rect = th.getBoundingClientRect();
        const isRight = e.clientX > rect.left + rect.width / 2;
        th.classList.toggle("drag-over-right", isRight);
        th.classList.toggle("drag-over-left", !isRight);
      });

      th.addEventListener("dragleave", () => {
        th.classList.remove("drag-over-left", "drag-over-right");
      });

      th.addEventListener("drop", async (e) => {
        e.preventDefault();
        const dropRight = th.classList.contains("drag-over-right");
        th.classList.remove("drag-over-left", "drag-over-right");
        if (!_dragState || _dragState.tableKey !== tableKey || _dragState.sourceKey === key) return;

        const srcKey = _dragState.sourceKey;
        _dragState.justDragged = true;

        const curKeys = getDataHeaders(table).map((h, i) => getColKey(h, i));
        const withoutSrc = curKeys.filter((k) => k !== srcKey);
        let targetIdx = withoutSrc.indexOf(key);
        if (targetIdx < 0) return;
        if (dropRight) targetIdx += 1;
        withoutSrc.splice(targetIdx, 0, srcKey);

        reorderColumns(table, withoutSrc);
        const curPref = getTablePref(tableKey);
        _ctx.state.columnPrefs[tableKey] = { hidden: curPref.hidden, order: withoutSrc };

        const pickerMenu = document.getElementById("globalColPickerMenu");
        if (pickerMenu && !pickerMenu.classList.contains("hidden") && pickerMenu.dataset.activeTable === tableKey) {
          populatePickerMenu(tableKey);
        }

        try {
          await _ctx.api(`/api/preferences/columns/${encodeURIComponent(tableKey)}`, {
            method: "PUT",
            body: JSON.stringify({ hidden: curPref.hidden, order: withoutSrc }),
          });
        } catch (err) {
          _ctx.notify(err.message, "error");
        }
      });

      th.addEventListener("dragend", () => {
        th.classList.remove("dragging-col");
        table.querySelectorAll("th").forEach((h) => h.classList.remove("drag-over-left", "drag-over-right"));
        setTimeout(() => {
          _dragState = null;
        }, 60);
      });
    });

    const gearTh = document.createElement("th");
    gearTh.className = "col-gear-th";
    gearTh.innerHTML = `<button type="button" class="col-gear-btn" data-gear-for="${esc(tableKey)}" title="Show / Hide Columns" aria-label="Show or hide columns"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="1.5" y="2.5" width="13" height="11" rx="2"/><line x1="6" y1="2.5" x2="6" y2="13.5"/><line x1="10" y1="2.5" x2="10" y2="13.5"/></svg></button>`;
    gearTh.querySelector("button").addEventListener("click", (e) => openPicker(e, tableKey));
    headRow.appendChild(gearTh);

    table.querySelectorAll("tbody tr").forEach((tr) => {
      if (tr.children.length === 1 && tr.children[0].hasAttribute("colspan")) return;
      const td = document.createElement("td");
      td.className = "col-gear-td";
      tr.appendChild(td);
    });
  }

  function parseSortableValue(text) {
    const s = String(text || "").trim();
    if (!s || s === "—") return { type: "empty", val: "" };
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return { type: "num", val: Date.parse(s.slice(0, 10)) || 0 };
    const m = s.match(/^-?\d+(?:\.\d+)?/);
    if (m && s.length <= 24) return { type: "num", val: parseFloat(m[0]) };
    return { type: "str", val: s.toLowerCase() };
  }

  function sortBy(tableKey, colKey, forceDir = null) {
    const table = document.querySelector(`table[data-table-key="${tableKey}"]`);
    if (!table) return;
    const headers = getDataHeaders(table);
    const colIdx = headers.findIndex((th, i) => getColKey(th, i) === colKey);
    if (colIdx < 0) return;

    const prev = _ctx.state.tableSort[tableKey];
    const dir = forceDir || (prev && prev.colKey === colKey && prev.dir === "asc" ? "desc" : "asc");
    _ctx.state.tableSort[tableKey] = { colKey, dir };

    headers.forEach((th, i) => {
      const k = getColKey(th, i);
      const icon = th.querySelector(".sort-icon");
      if (!icon) return;
      if (k === colKey) {
        th.setAttribute("data-sort-dir", dir);
        icon.textContent = dir === "asc" ? "▲" : "▼";
      } else {
        th.removeAttribute("data-sort-dir");
        icon.textContent = "⇅";
      }
    });

    const tbody = table.querySelector("tbody");
    if (!tbody) return;
    const rows = Array.from(tbody.querySelectorAll("tr")).filter(
      (tr) => !(tr.children.length === 1 && tr.children[0].hasAttribute("colspan"))
    );
    if (rows.length <= 1) return;

    rows.sort((a, b) => {
      const av = parseSortableValue(a.children[colIdx]?.textContent);
      const bv = parseSortableValue(b.children[colIdx]?.textContent);
      let cmp = 0;
      if (av.type === "num" && bv.type === "num") cmp = av.val - bv.val;
      else cmp = String(av.val).localeCompare(String(bv.val), undefined, { numeric: true });
      return dir === "asc" ? cmp : -cmp;
    });
    rows.forEach((tr) => tbody.appendChild(tr));
    applyPagination(tableKey);
  }

  function openPicker(e, tableKey) {
    e.stopPropagation();
    const menu = document.getElementById("globalColPickerMenu");
    if (!menu) return;
    if (!menu.classList.contains("hidden") && menu.dataset.activeTable === tableKey) {
      menu.classList.add("hidden");
      return;
    }
    menu.dataset.activeTable = tableKey;
    populatePickerMenu(tableKey);
    menu.classList.remove("hidden");

    const btnRect = e.currentTarget.getBoundingClientRect();
    const menuW = Math.max(menu.offsetWidth, 225);
    const left = Math.max(12, Math.min(btnRect.right - menuW, window.innerWidth - menuW - 12));
    const top = Math.min(btnRect.bottom + 6, window.innerHeight - Math.min(menu.offsetHeight, 320) - 12);
    menu.style.left = `${left}px`;
    menu.style.top = `${Math.max(12, top)}px`;
  }

  function populatePickerMenu(tableKey) {
    const menu = document.getElementById("globalColPickerMenu");
    const table = document.querySelector(`table[data-table-key="${tableKey}"]`);
    if (!menu || !table) return;
    const headers = getDataHeaders(table);
    const hidden = new Set(getTablePref(tableKey).hidden);

    menu.innerHTML = `
      <div class="col-picker-head">
        <span>Columns (${headers.length - hidden.size}/${headers.length})</span>
        <button type="button" class="col-picker-reset" onclick="DataTable.resetColumns('${esc(tableKey)}')">Select All</button>
      </div>
      ${headers
        .map((th, idx) => {
          const key = getColKey(th, idx);
          const label = th.dataset.colLabel || `Column ${idx + 1}`;
          const checked = !hidden.has(key);
          return `
            <label class="col-picker-item">
              <input type="checkbox" ${checked ? "checked" : ""}
                     onchange="DataTable.toggleColumn('${esc(tableKey)}', '${esc(key)}', this.checked)" />
              <span>${esc(label)}</span>
            </label>`;
        })
        .join("")}
    `;
  }

  function enhance(tableKey) {
    const table = document.querySelector(`table[data-table-key="${tableKey}"]`);
    if (!table) return;
    enhanceHeader(table);

    const pref = getTablePref(tableKey);
    if (pref.order && pref.order.length) {
      reorderColumns(table, pref.order);
    }

    const hidden = new Set(pref.hidden);
    const headers = getDataHeaders(table);
    let visibleCount = 0;

    headers.forEach((th, idx) => {
      const key = getColKey(th, idx);
      const isHidden = hidden.has(key);
      th.classList.toggle("col-hidden", isHidden);
      if (!isHidden) visibleCount += 1;

      table.querySelectorAll("tbody tr").forEach((tr) => {
        if (tr.children.length === 1 && tr.children[0].hasAttribute("colspan")) return;
        const cell = tr.children[idx];
        if (cell) cell.classList.toggle("col-hidden", isHidden);
      });
    });

    table.querySelectorAll("tbody tr").forEach((tr) => {
      if (tr.children.length === 1 && tr.children[0].hasAttribute("colspan")) {
        tr.children[0].setAttribute("colspan", String(Math.max(visibleCount + 1, 1)));
      }
    });

    const gearBtn = table.querySelector(`[data-gear-for="${tableKey}"]`);
    if (gearBtn) {
      gearBtn.classList.toggle("has-hidden", visibleCount < headers.length || (pref.order && pref.order.length > 0));
      gearBtn.title =
        visibleCount < headers.length
          ? `Show / Hide Columns (${visibleCount}/${headers.length} visible) · Drag headers to reorder`
          : "Show / Hide Columns · Drag headers to reorder";
    }

    const savedSort = _ctx.state.tableSort[tableKey];
    if (savedSort) {
      sortBy(tableKey, savedSort.colKey, savedSort.dir);
    }

    if (_ctx.state.tableSearch[tableKey]) {
      filterVisible(tableKey, _ctx.state.tableSearch[tableKey], true);
    } else {
      applyPagination(tableKey);
    }
  }

  function enhanceAll() {
    document.querySelectorAll("table[data-table-key]").forEach((tbl) => {
      enhance(tbl.getAttribute("data-table-key"));
    });
  }

  function attachScrollPagination(table, tableKey) {
    const wrap = table.closest(".table-wrap");
    if (!wrap || wrap.dataset.scrollBound === "1") return;
    wrap.dataset.scrollBound = "1";
    wrap.addEventListener("scroll", () => {
      if (wrap.scrollTop + wrap.clientHeight >= wrap.scrollHeight - 36) {
        const info = getPageInfo(tableKey);
        const total = Array.from(table.querySelectorAll("tbody tr")).filter(
          (tr) => !(tr.children.length === 1 && tr.children[0].hasAttribute("colspan")) && !tr.classList.contains("row-hidden")
        ).length;
        if (info.limit < total) {
          info.limit = Math.min(total, info.limit + info.step);
          applyPagination(tableKey);
        }
      }
    });
  }

  function applyPagination(tableKey) {
    const table = document.querySelector(`table[data-table-key="${tableKey}"]`);
    if (!table) return;
    attachScrollPagination(table, tableKey);

    const tbody = table.querySelector("tbody");
    const pagerEl = document.querySelector(`[data-pagination-for="${tableKey}"]`);
    if (!tbody) return;

    const allDataRows = Array.from(tbody.querySelectorAll("tr")).filter(
      (tr) => !(tr.children.length === 1 && tr.children[0].hasAttribute("colspan"))
    );
    const matchingRows = allDataRows.filter((tr) => !tr.classList.contains("row-hidden"));
    const total = matchingRows.length;

    const info = getPageInfo(tableKey);
    const shownCount = Math.min(info.limit, total);

    allDataRows.forEach((tr) => tr.classList.add("page-hidden"));
    matchingRows.forEach((tr, idx) => {
      tr.classList.toggle("page-hidden", idx >= shownCount);
    });

    if (!pagerEl) return;
    if (total === 0) {
      pagerEl.innerHTML = "";
      return;
    }

    const hasMore = shownCount < total;
    pagerEl.innerHTML = `
      <div class="pagination-left">
        <span>Showing <strong>${shownCount}</strong> of <strong>${total}</strong>${hasMore ? " · Scroll down to load more" : " · All loaded"}</span>
        <label style="display:inline-flex; align-items:center; gap:6px">
          <span>Batch:</span>
          <select class="pagination-size" onchange="DataTable.setPageSize('${esc(tableKey)}', Number(this.value))">
            ${[10, 30, 50, 100].map((sz) => `<option value="${sz}" ${sz === info.step ? "selected" : ""}>+${sz}</option>`).join("")}
          </select>
        </label>
      </div>
      <div class="pagination-controls">
        ${hasMore ? `<button type="button" class="page-btn" onclick="DataTable.loadMore('${esc(tableKey)}')">Load +${Math.min(info.step, total - shownCount)} more</button>` : ""}
      </div>
    `;
  }

  function loadMore(tableKey) {
    const info = getPageInfo(tableKey);
    info.limit += info.step;
    applyPagination(tableKey);
  }

  function setPageSize(tableKey, size) {
    const info = getPageInfo(tableKey);
    const step = Math.max(1, Number(size) || DEFAULT_PAGE_SIZE);
    info.step = step;
    info.limit = step;
    applyPagination(tableKey);
  }

  function filterVisible(tableKey, rawQuery, keepPage = false) {
    _ctx.state.tableSearch[tableKey] = rawQuery || "";
    const table = document.querySelector(`table[data-table-key="${tableKey}"]`);
    if (!table) return;
    const tbody = table.querySelector("tbody");
    if (!tbody) return;

    const headers = getDataHeaders(table);
    const visibleIndices = [];
    headers.forEach((th, idx) => {
      const key = getColKey(th, idx);
      const isSearchable = th.dataset.searchable !== "false" && key !== "actions";
      if (!th.classList.contains("col-hidden") && isSearchable) {
        visibleIndices.push(idx);
      }
    });

    const terms = String(rawQuery || "")
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);

    const oldEmpty = tbody.querySelector("tr.search-empty-row");
    if (oldEmpty) oldEmpty.remove();

    const dataRows = Array.from(tbody.querySelectorAll("tr")).filter(
      (tr) => !(tr.children.length === 1 && tr.children[0].hasAttribute("colspan"))
    );
    if (!dataRows.length) return;

    let matched = 0;
    dataRows.forEach((tr) => {
      if (!terms.length) {
        tr.classList.remove("row-hidden");
        matched += 1;
        return;
      }
      const visibleText = visibleIndices
        .map((i) => (tr.children[i] ? tr.children[i].textContent : ""))
        .join(" ")
        .toLowerCase();
      const isMatch = terms.every((t) => visibleText.includes(t));
      tr.classList.toggle("row-hidden", !isMatch);
      if (isMatch) matched += 1;
    });

    if (terms.length && matched === 0) {
      const visibleTotal = headers.filter((th) => !th.classList.contains("col-hidden")).length + 1;
      const tr = document.createElement("tr");
      tr.className = "search-empty-row";
      tr.innerHTML = `<td colspan="${Math.max(visibleTotal, 1)}" class="muted">No matching rows found in visible columns.</td>`;
      tbody.appendChild(tr);
    }

    if (!keepPage) {
      const info = getPageInfo(tableKey);
      info.limit = info.step;
    }
    applyPagination(tableKey);
  }

  async function toggleColumn(tableKey, colKey, isVisible) {
    const pref = getTablePref(tableKey);
    const hidden = new Set(pref.hidden);
    const table = document.querySelector(`table[data-table-key="${tableKey}"]`);
    const totalCols = table ? getDataHeaders(table).length : 1;

    if (!isVisible) {
      if (hidden.size + 1 >= totalCols) {
        _ctx.notify("At least one column must remain visible.", "error");
        populatePickerMenu(tableKey);
        return;
      }
      hidden.add(colKey);
    } else {
      hidden.delete(colKey);
    }

    const nextHidden = Array.from(hidden);
    _ctx.state.columnPrefs[tableKey] = { hidden: nextHidden, order: pref.order };
    enhance(tableKey);
    try {
      await _ctx.api(`/api/preferences/columns/${encodeURIComponent(tableKey)}`, {
        method: "PUT",
        body: JSON.stringify({ hidden: nextHidden, order: pref.order }),
      });
    } catch (err) {
      _ctx.notify(err.message, "error");
    }
  }

  async function resetColumns(tableKey) {
    const table = document.querySelector(`table[data-table-key="${tableKey}"]`);
    if (table && table.dataset.defaultOrder) {
      reorderColumns(table, JSON.parse(table.dataset.defaultOrder));
    }
    _ctx.state.columnPrefs[tableKey] = { hidden: [], order: [] };
    enhance(tableKey);
    populatePickerMenu(tableKey);
    try {
      await _ctx.api(`/api/preferences/columns/${encodeURIComponent(tableKey)}`, {
        method: "PUT",
        body: JSON.stringify({ hidden: [], order: [] }),
      });
      _ctx.notify("All columns and default order restored.");
    } catch (err) {
      _ctx.notify(err.message, "error");
    }
  }

  global.DataTable = {
    init,
    render,
    enhance,
    enhanceAll,
    filterVisible,
    sortBy,
    loadMore,
    setPageSize,
    toggleColumn,
    resetColumns,
  };
})(window);
