import { escapeHtml, loadFeatureToggle, showToast, trackFeatureOpen } from "./firebase-config.js";
trackFeatureOpen("directory");
import {
  DIRECTORY_ENTRIES,
  DIRECTORY_SOURCE,
  formatDirectoryEmails,
  formatDirectoryPhones,
  getDirectoryEntries,
  getDirectoryEntryById,
  getPrimaryDialPhone,
  getPrimaryPhone,
  searchDirectoryEntries
} from "./directory-data.js";

const pageEl = document.getElementById("directoryPage");
const listEl = document.getElementById("directoryList");
const countEl = document.getElementById("directoryCount");
const searchEl = document.getElementById("directorySearch");
const clearBtn = document.getElementById("directoryClearBtn");
const sourceLinkEl = document.getElementById("directorySourceLink");

let currentQuery = "";
let activeEntryId = "";

(async function initDirectory() {
  const enabled = await loadFeatureToggle("directoryEnabled", true);
  if (!enabled) {
    renderDisabledState();
    return;
  }

  sourceLinkEl.href = DIRECTORY_SOURCE.sourceUrl;

  const params = new URLSearchParams(window.location.search);
  currentQuery = (params.get("q") || "").trim();
  activeEntryId = (params.get("entry") || "").trim();
  searchEl.value = currentQuery;

  searchEl.addEventListener("input", () => {
    currentQuery = searchEl.value.trim();
    activeEntryId = "";
    renderDirectory();
  });

  clearBtn.addEventListener("click", () => {
    currentQuery = "";
    activeEntryId = "";
    searchEl.value = "";
    renderDirectory();
    searchEl.focus();
  });

  listEl.addEventListener("click", async (event) => {
    const copyBtn = event.target.closest("[data-copy]");
    if (copyBtn) {
      const value = copyBtn.getAttribute("data-copy") || "";
      const label = copyBtn.getAttribute("data-copy-label") || "value";
      if (!value) return;
      try {
        await navigator.clipboard.writeText(value);
        showToast(`${label} copied`);
      } catch (_) {
        showToast(`Couldn't copy ${label}`, "error");
      }
      return;
    }

    const focusBtn = event.target.closest("[data-focus-entry]");
    if (focusBtn) {
      activeEntryId = focusBtn.getAttribute("data-focus-entry") || "";
      syncUrl();
      focusActiveEntry();
    }
  });

  renderDirectory();
})();

function renderDisabledState() {
  pageEl.innerHTML = `
    <div style="text-align:center;padding:84px 20px">
      <div style="font-size:48px;margin-bottom:16px">📞</div>
      <h2 style="color:var(--text);margin-bottom:8px">Campus Directory Disabled</h2>
      <p style="color:var(--text2);font-size:14px">The admin has temporarily disabled the campus directory.</p>
      <a href="/" class="btn-ghost" style="margin-top:16px;display:inline-block">← Back to Home</a>
    </div>
  `;
}

function getVisibleEntries() {
  let entries = currentQuery ? searchDirectoryEntries(currentQuery, 500) : getDirectoryEntries();
  if (activeEntryId) {
    const selected = getDirectoryEntryById(activeEntryId);
    if (selected && !entries.some((entry) => entry.id === selected.id)) {
      entries = [selected, ...entries];
    }
  }
  return entries;
}

function renderDirectory() {
  const entries = getVisibleEntries();
  const countLabel = currentQuery
    ? `${entries.length} match${entries.length === 1 ? "" : "es"} for "${escapeHtml(currentQuery)}"`
    : `${DIRECTORY_ENTRIES.length} directory entries`;

  countEl.innerHTML = countLabel;

  if (!entries.length) {
    listEl.innerHTML = `
      <div class="directory-empty">
        <div style="font-size:32px;margin-bottom:10px">🔎</div>
        <div style="font-weight:700;color:var(--text);margin-bottom:4px">No directory matches</div>
        <div>Try a name, section, office, phone number, or extension.</div>
      </div>
    `;
    syncUrl();
    return;
  }

  listEl.innerHTML = entries.map((entry) => renderCard(entry)).join("");
  syncUrl();
  requestAnimationFrame(focusActiveEntry);
}

function renderCard(entry) {
  const phones = formatDirectoryPhones(entry);
  const emails = formatDirectoryEmails(entry);
  const primaryPhone = getPrimaryPhone(entry);
  const dialPhone = getPrimaryDialPhone(entry);
  const phoneDisplay = escapeHtml(entry.contact || primaryPhone || "No number listed");
  const isActive = entry.id === activeEntryId;
  const badge = entry.category === "office" ? "Office" : "Person";

  return `
    <article class="directory-card ${isActive ? "directory-card-active" : ""}" id="${escapeAttr(entry.id)}" data-entry-id="${escapeAttr(entry.id)}">
      <div class="directory-top">
        <div>
          <h2 class="directory-name">${escapeHtml(entry.name)}</h2>
          <div class="directory-role">${escapeHtml(entry.role || entry.section || "Campus directory")}</div>
        </div>
        <div class="directory-badge">${escapeHtml(badge)}</div>
      </div>

      <div class="directory-meta">
        <span class="directory-chip">Section: ${escapeHtml(entry.section)}</span>
        <span class="directory-chip">Number: ${phoneDisplay}</span>
        ${entry.office ? `<span class="directory-chip">Location: ${escapeHtml(entry.office)}</span>` : ""}
      </div>

      <div class="directory-actions">
        ${dialPhone ? `<a class="directory-btn directory-btn-primary" href="tel:${escapeAttr(dialPhone)}">Call</a>` : `<button class="directory-btn directory-btn-primary" type="button" disabled>Call</button>`}
        <button class="directory-btn" type="button" data-copy="${escapeAttr(entry.contact || primaryPhone || "")}" data-copy-label="Number">Copy</button>
        <button class="directory-btn" type="button" data-focus-entry="${escapeAttr(entry.id)}">Highlight</button>
      </div>

      <details class="directory-details" ${isActive ? "open" : ""}>
        <summary>Details</summary>
        <div class="directory-details-grid">
          <div>
            <span class="directory-field-label">Section</span>
            <div>${escapeHtml(entry.section)}</div>
          </div>
          <div>
            <span class="directory-field-label">Role</span>
            <div>${escapeHtml(entry.role || "Not listed")}</div>
          </div>
          <div>
            <span class="directory-field-label">Numbers</span>
            <div>${phones.length ? phones.map(escapeHtml).join(", ") : "Not listed"}</div>
          </div>
          <div>
            <span class="directory-field-label">Emails</span>
            <div>${emails.length ? emails.map((email) => `<a href="mailto:${escapeAttr(email)}">${escapeHtml(email)}</a>`).join(", ") : "Not listed"}</div>
          </div>
          <div>
            <span class="directory-field-label">Location</span>
            <div>${escapeHtml(entry.office || "Not listed")}</div>
          </div>
        </div>
      </details>
    </article>
  `;
}

function focusActiveEntry() {
  if (!activeEntryId) return;
  const card = document.querySelector(`[data-entry-id="${cssEscape(activeEntryId)}"]`);
  if (!card) return;
  card.querySelector("details")?.setAttribute("open", "open");
  card.scrollIntoView({ behavior: "smooth", block: "center" });
}

function syncUrl() {
  const url = new URL(window.location.href);
  if (currentQuery) url.searchParams.set("q", currentQuery);
  else url.searchParams.delete("q");
  if (activeEntryId) url.searchParams.set("entry", activeEntryId);
  else url.searchParams.delete("entry");
  history.replaceState(null, "", url.pathname + url.search);
}

function escapeAttr(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function cssEscape(value) {
  if (window.CSS?.escape) return window.CSS.escape(value);
  return String(value || "").replace(/"/g, '\\"');
}
