// ============================================================================
// GLOBAL SEARCHABLE DROPDOWN ENHANCER (Zero-Dependency Fluent Select + Search)
// Automatically enhances every <select class="fluent-select"> across the app
// while preserving native FormData, .value, disabled, and 'change' events.
// ============================================================================
(function () {
  let menuEl = null;
  let activeSelect = null;
  let activeTrigger = null;
  let highlightIdx = -1;
  let filteredOpts = [];

  function ensureMenu() {
    if (menuEl) return menuEl;
    menuEl = document.createElement("div");
    menuEl.id = "globalSearchSelectMenu";
    menuEl.className = "ss-menu hidden";
    menuEl.innerHTML = `
      <div class="ss-search-wrap">
        <input type="search" class="ss-search-input" placeholder="Search..." autocomplete="off" />
      </div>
      <div class="ss-options" role="listbox"></div>
    `;
    document.body.appendChild(menuEl);

    const searchInput = menuEl.querySelector(".ss-search-input");
    searchInput.addEventListener("input", () => renderOptions(searchInput.value));
    searchInput.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        moveHighlight(1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        moveHighlight(-1);
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (highlightIdx >= 0 && filteredOpts[highlightIdx]) {
          selectOption(filteredOpts[highlightIdx].value);
        } else if (activeSelect && activeSelect.dataset.allowCustom === "true") {
          const customBtn = menuEl.querySelector(".ss-add-custom");
          if (customBtn) selectCustomOption(customBtn.dataset.customVal);
        }
      } else if (e.key === "Escape") {
        e.preventDefault();
        closeMenu();
        if (activeTrigger) activeTrigger.focus();
      }
    });

    menuEl.addEventListener("mousedown", (e) => {
      // Keep focus inside menu when clicking option or scrollbar
      if (e.target.closest(".ss-option")) {
        e.preventDefault();
      }
    });

    document.addEventListener("mousedown", (e) => {
      if (!menuEl || menuEl.classList.contains("hidden")) return;
      if (menuEl.contains(e.target)) return;
      if (activeTrigger && activeTrigger.contains(e.target)) return;
      closeMenu();
    });

    window.addEventListener("resize", () => closeMenu());
    window.addEventListener(
      "scroll",
      (e) => {
        if (!menuEl || menuEl.classList.contains("hidden")) return;
        if (menuEl.contains(e.target)) return;
        positionMenu();
      },
      true
    );

    return menuEl;
  }

  function getSelectedLabel(select) {
    const opt = select.options[select.selectedIndex];
    return opt ? opt.textContent.trim() : "";
  }

  function syncTrigger(select) {
    const trigger = select._ssTrigger;
    if (!trigger) return;
    const labelEl = trigger.querySelector(".ss-label");
    if (labelEl) labelEl.textContent = getSelectedLabel(select) || "-- Select --";
    trigger.disabled = Boolean(select.disabled);
    trigger.classList.toggle("ss-disabled", Boolean(select.disabled));
  }

  function positionMenu() {
    if (!menuEl || !activeTrigger) return;
    const rect = activeTrigger.getBoundingClientRect();
    const maxAllowedW = Math.max(160, window.innerWidth - 16);
    const minW = Math.min(Math.max(rect.width, 190), maxAllowedW);
    const maxW = Math.min(maxAllowedW, Math.max(minW, 340));
    menuEl.style.minWidth = `${minW}px`;
    menuEl.style.maxWidth = `${maxW}px`;

    const menuH = Math.min(menuEl.offsetHeight || 260, 290);
    const spaceBelow = window.innerHeight - rect.bottom - 8;
    const openUp = spaceBelow < Math.min(menuH, 180) && rect.top > spaceBelow;

    let left = rect.left;
    if (left + minW > window.innerWidth - 8) {
      left = Math.max(8, window.innerWidth - minW - 8);
    }
    menuEl.style.left = `${left}px`;
    if (openUp) {
      menuEl.style.top = "auto";
      menuEl.style.bottom = `${window.innerHeight - rect.top + 4}px`;
    } else {
      menuEl.style.bottom = "auto";
      menuEl.style.top = `${rect.bottom + 4}px`;
    }
  }

  function selectCustomOption(rawValue) {
    if (!activeSelect) return;
    const val = String(rawValue || "").trim();
    if (!val) return;
    let existing = Array.from(activeSelect.options).find(
      (o) => o.value.toLowerCase() === val.toLowerCase()
    );
    if (!existing) {
      existing = new Option(val, val, true, true);
      activeSelect.add(existing);
    }
    selectOption(existing.value);
  }

  function renderOptions(query) {
    if (!activeSelect || !menuEl) return;
    const allowCustom = activeSelect.dataset.allowCustom === "true";
    const typed = (query || "").trim();
    const q = typed.toLowerCase();
    const listEl = menuEl.querySelector(".ss-options");
    const allOpts = Array.from(activeSelect.options).filter((o) => !o.hidden);
    filteredOpts = q
      ? allOpts.filter((o) => o.textContent.toLowerCase().includes(q) || String(o.value).toLowerCase().includes(q))
      : allOpts;

    const hasExact = typed && allOpts.some((o) => String(o.value).trim().toLowerCase() === q || o.textContent.trim().toLowerCase() === q);
    const customRowHtml =
      allowCustom && typed && !hasExact
        ? `<button type="button" class="ss-option ss-add-custom ${!filteredOpts.length ? "highlighted" : ""}" data-custom-val="${escapeHtml(typed)}" style="color:var(--blue-primary,#0078D4); font-weight:600">
             <span>+ Add &amp; Use &ldquo;${escapeHtml(typed)}&rdquo;</span>
           </button>`
        : "";

    if (!filteredOpts.length && !customRowHtml) {
      highlightIdx = -1;
      listEl.innerHTML = `<div class="ss-empty">No matching options</div>`;
      return;
    }

    const curVal = activeSelect.value;
    highlightIdx = filteredOpts.length
      ? Math.max(
          0,
          filteredOpts.findIndex((o) => o.value === curVal)
        )
      : -1;

    listEl.innerHTML =
      customRowHtml +
      filteredOpts
        .map((opt, idx) => {
          const isSel = opt.value === curVal;
          const isHi = idx === highlightIdx;
          return `<button type="button" class="ss-option ${isSel ? "selected" : ""} ${isHi ? "highlighted" : ""}" data-idx="${idx}" ${opt.disabled ? "disabled" : ""}>
            <span>${escapeHtml(opt.textContent.trim())}</span>
            ${isSel ? `<span class="ss-check">&#10003;</span>` : ""}
          </button>`;
        })
        .join("");

    const customBtn = listEl.querySelector(".ss-add-custom");
    if (customBtn) {
      customBtn.addEventListener("click", () => selectCustomOption(customBtn.dataset.customVal));
    }

    listEl.querySelectorAll(".ss-option:not(.ss-add-custom)").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.idx);
        const opt = filteredOpts[idx];
        if (opt && !opt.disabled) selectOption(opt.value);
      });
    });

    const activeEl = listEl.querySelector(".ss-option.highlighted");
    if (activeEl) activeEl.scrollIntoView({ block: "nearest" });
  }

  function moveHighlight(delta) {
    if (!filteredOpts.length || !menuEl) return;
    highlightIdx = (highlightIdx + delta + filteredOpts.length) % filteredOpts.length;
    const btns = menuEl.querySelectorAll(".ss-option");
    btns.forEach((b, i) => b.classList.toggle("highlighted", i === highlightIdx));
    if (btns[highlightIdx]) btns[highlightIdx].scrollIntoView({ block: "nearest" });
  }

  function selectOption(value) {
    if (!activeSelect) return;
    const changed = activeSelect.value !== value;
    activeSelect.value = value;
    syncTrigger(activeSelect);
    const sel = activeSelect;
    const trig = activeTrigger;
    closeMenu();
    if (changed) {
      sel.dispatchEvent(new Event("change", { bubbles: true }));
    }
    if (trig) trig.focus();
  }

  function openMenu(select, trigger) {
    if (select.disabled) return;
    if (activeSelect === select && menuEl && !menuEl.classList.contains("hidden")) {
      closeMenu();
      return;
    }
    ensureMenu();
    activeSelect = select;
    activeTrigger = trigger;
    trigger.classList.add("open");
    trigger.setAttribute("aria-expanded", "true");

    const searchInput = menuEl.querySelector(".ss-search-input");
    searchInput.placeholder = select.dataset.allowCustom === "true" ? "Search or type new name..." : "Search...";
    searchInput.value = "";
    renderOptions("");
    menuEl.classList.remove("hidden");
    positionMenu();
    requestAnimationFrame(() => searchInput.focus());
  }

  function closeMenu() {
    if (menuEl) menuEl.classList.add("hidden");
    if (activeTrigger) {
      activeTrigger.classList.remove("open");
      activeTrigger.setAttribute("aria-expanded", "false");
    }
    activeSelect = null;
    activeTrigger = null;
  }

  function escapeHtml(s) {
    return String(s ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  }

  function enhanceSelect(select) {
    if (!select || select.dataset.ssEnhanced === "1" || select.dataset.noSearch === "true") return;
    if (select.multiple) return;

    select.dataset.ssEnhanced = "1";

    const wrap = document.createElement("div");
    wrap.className = "ss-wrap";
    // Preserve layout sizing styles (e.g. max-width, width, flex) from the original select
    if (select.style.maxWidth) wrap.style.maxWidth = select.style.maxWidth;
    if (select.style.minWidth) wrap.style.minWidth = select.style.minWidth;
    if (select.style.width) wrap.style.width = select.style.width;
    if (select.style.flex) wrap.style.flex = select.style.flex;

    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "ss-trigger";
    trigger.setAttribute("aria-haspopup", "listbox");
    trigger.setAttribute("aria-expanded", "false");
    trigger.innerHTML = `<span class="ss-label"></span><span class="ss-caret" aria-hidden="true">&#9662;</span>`;

    select.parentNode.insertBefore(wrap, select);
    wrap.appendChild(select);
    wrap.appendChild(trigger);

    select.classList.add("ss-native-hidden");
    select._ssTrigger = trigger;
    syncTrigger(select);

    trigger.addEventListener("click", (e) => {
      e.preventDefault();
      openMenu(select, trigger);
    });
    trigger.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openMenu(select, trigger);
      }
    });

    select.addEventListener("change", () => syncTrigger(select));
  }

  function enhanceAll(root = document) {
    root.querySelectorAll("select.fluent-select:not([data-ss-enhanced='1'])").forEach(enhanceSelect);
  }

  let rafPending = false;
  function scheduleEnhance() {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(() => {
      rafPending = false;
      enhanceAll(document);
    });
  }

  const observer = new MutationObserver(() => scheduleEnhance());

  function init() {
    enhanceAll(document);
    if (document.body) {
      observer.observe(document.body, { childList: true, subtree: true });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  window.SearchableSelect = { enhanceAll, enhanceSelect, close: closeMenu, sync: syncTrigger };
})();
