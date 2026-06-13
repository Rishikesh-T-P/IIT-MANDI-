/**
 * lost.js — IIT Mandi Lost & Found
 * Report lost/found items, message the reporter, mark reunited.
 * Mirrors the marketplace pattern: Firestore reads 60/load, cached 5 min.
 */

import { db, getDeviceId, getMyNickname, escapeHtml, showToast, timeAgo, verifyAdminSession, loadFilterSetting, loadFeatureToggle, checkDailyLimit, trackFeatureOpen } from "./firebase-config.js";
trackFeatureOpen("lostFound");
import { containsNSFWStrict, setFilterEnabled } from "./filter.js";
import { compressAndUpload } from "./upload.js";
import { fireWithSW, shouldNotify } from "./notifications-2.js";

loadFilterSetting(setFilterEnabled).catch(() => {});
import {
  collection, addDoc, getDocs, query,
  orderBy, limit, updateDoc, doc, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

const myId   = getDeviceId();
const myNick = getMyNickname();
let isAdmin  = false;

const CACHE_KEY = "lost_cache_v1";
const CACHE_TTL = 5 * 60 * 1000; // 5 min

const CAT_ICONS = {
  electronics: "📱",
  idcard:      "🪪",
  keys:        "🔑",
  wallet:      "👛",
  clothing:    "🧥",
  other:       "📦",
};

let allItems = [];
let currentTab = "all";
let reportType = "lost";

/* ── INIT ── */
async function init() {
  const enabled = await loadFeatureToggle("lostFoundEnabled", true);
  if (!enabled) {
    document.querySelector(".lf-page").innerHTML = `
      <div style="text-align:center;padding:80px 20px">
        <div style="font-size:48px;margin-bottom:16px">🧳</div>
        <h2 style="color:var(--text);margin-bottom:8px">Lost &amp; Found is currently disabled</h2>
        <p style="color:var(--text3);font-size:14px">The admin has temporarily turned off this board. Check back later!</p>
        <a href="/" class="btn-primary" style="display:inline-block;margin-top:16px;text-decoration:none">← Back to Home</a>
      </div>`;
    return;
  }

  isAdmin = await verifyAdminSession();

  const cached = getCache();
  if (cached) {
    allItems = cached;
    renderGrid(allItems);
    checkPotentialMatches(allItems);
    return;
  }
  await loadItems();
}

/* ── LOST↔FOUND MATCH ALERTS ──
 * Compares my open reports against everyone else's opposite-type reports
 * (same category + overlapping words) and notifies once per pair. */
function checkPotentialMatches(items) {
  try {
    const mine = items.filter(i => i.reporterId === myId && i.status === "open");
    if (!mine.length) return;
    const notified = JSON.parse(localStorage.getItem("lf_match_notified") || "[]");
    const tokens = t => new Set((t || "").toLowerCase().match(/[a-z0-9]{3,}/g) || []);

    for (const my of mine) {
      const myWords = new Set([...tokens(my.title), ...tokens(my.description)]);
      const candidates = items.filter(o =>
        o.reporterId !== myId &&
        o.status === "open" &&
        o.type !== my.type &&
        o.category === my.category
      );
      for (const other of candidates) {
        const pairKey = my.id + "_" + other.id;
        if (notified.includes(pairKey)) continue;
        const otherWords = [...tokens(other.title), ...tokens(other.description)];
        const overlap = otherWords.filter(w => myWords.has(w)).length;
        if (overlap < 1) continue;
        notified.push(pairKey);
        showToast(`🧳 Possible match for your ${my.type} "${my.title}" — check "${other.title}"!`);
        if (shouldNotify("tool")) {
          fireWithSW("🧳 Lost & Found — possible match!", {
            body: `Your ${my.type} "${my.title}" might match "${other.title}". Tap to check.`,
            icon: "/icon.svg",
            badge: "/icon.svg",
            tag: "lf-match-" + pairKey,
            data: { url: "/lost.html" },
          });
        }
      }
    }
    localStorage.setItem("lf_match_notified", JSON.stringify(notified.slice(-100)));
  } catch (_) {}
}

/* ── FETCH ── */
async function loadItems() {
  try {
    const snap = await getDocs(query(
      collection(db, "lostFound"),
      orderBy("createdAt", "desc"),
      limit(60)
    ));
    allItems = snap.docs
      .map(d => ({ id: d.id, ...d.data() }))
      .filter(i => i.status !== "deleted");
    setCache(allItems);
    renderGrid(allItems);
    checkPotentialMatches(allItems);
  } catch (e) {
    document.getElementById("itemGrid").innerHTML =
      `<div class="market-empty">Couldn't load reports. Please try again.</div>`;
  }
}

/* ── CACHE ── */
function getCache() {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const { ts, data } = JSON.parse(raw);
    if (Date.now() - ts > CACHE_TTL) { sessionStorage.removeItem(CACHE_KEY); return null; }
    return data;
  } catch { return null; }
}
function setCache(data) {
  try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ ts: Date.now(), data })); } catch {}
}
function invalidateCache() { sessionStorage.removeItem(CACHE_KEY); }

/* ── RENDER ── */
function renderGrid(items) {
  const grid = document.getElementById("itemGrid");
  let list = items;

  if (currentTab === "mine") {
    list = items.filter(i => i.reporterId === myId);
  } else if (currentTab !== "all") {
    list = items.filter(i => i.type === currentTab && i.status === "open");
  } else {
    list = items.filter(i => i.status === "open");
  }

  if (!list.length) {
    const msg = currentTab === "mine"
      ? "You haven't reported anything yet."
      : currentTab === "found"
        ? "No found items posted yet. Found something? Report it!"
        : "Nothing here yet. Lost or found something? Report it!";
    grid.innerHTML = `<div class="market-empty">${msg}</div>`;
    return;
  }

  grid.innerHTML = "";
  list.forEach(item => {
    const card = document.createElement("div");
    card.className = "lf-card " + (item.type === "found" ? "found" : "lost");

    const icon       = CAT_ICONS[item.category] || "📦";
    const isResolved = item.status === "resolved";
    const isMine     = item.reporterId === myId;
    if (isResolved) card.classList.add("resolved");

    const photos = Array.isArray(item.imageUrls) && item.imageUrls.length ? item.imageUrls : (item.imageUrl ? [item.imageUrl] : []);
    const extraPhotos = Math.max(0, photos.length - 1);
    const phone = (item.contactPhone || "").replace(/[^0-9+\- ]/g, "");
    const phoneDigits = phone.replace(/[^0-9+]/g, "");

    card.innerHTML = `
      <div class="lf-card-header">
        <span class="lf-cat-icon">${icon}</span>
        <span class="lf-type-badge ${item.type === "found" ? "found" : "lost"}">${item.type === "found" ? "FOUND" : "LOST"}</span>
      </div>
      ${photos[0] ? `
        <div class="item-photo-wrap">
          <img class="item-photo" src="${escapeHtml(photos[0])}" loading="lazy" alt="${escapeHtml(item.title)}">
          ${extraPhotos > 0 ? `<span class="item-photo-count" aria-label="${extraPhotos + 1} photos in total">+${extraPhotos}</span>` : ""}
        </div>` : ""}
      <div class="lf-card-body">
        <div class="lf-title">${escapeHtml(item.title)}</div>
        ${item.location ? `<span class="lf-location">📍 ${escapeHtml(item.location)}</span>` : ""}
        <div class="lf-desc">${escapeHtml(item.description || "")}</div>
        <div class="item-badges">
          ${isResolved ? '<span class="item-badge reunited">🎉 Reunited</span>' : ""}
          ${isMine ? '<span class="item-badge">Your report</span>' : ""}
        </div>
        ${isMine ? `
          <div class="owner-actions">
            ${!isResolved ? `<button onclick="markReunited('${item.id}', this)" aria-label="Mark item as reunited">🎉 Mark reunited</button>` : ""}
            <button class="danger" onclick="deleteOwnReport('${item.id}', this)" aria-label="Delete this report">🗑 Delete</button>
          </div>` : ""}
      </div>
      <div class="item-footer">
        <span class="item-seller">🕐 ${timeAgo(item.createdAt)}</span>
        ${!isResolved && !isMine ? `<button class="btn-dm-seller" onclick="dmReporter('${encodeURIComponent(item.reporterId)}','${encodeURIComponent(item.reporterNick || "Student")}')">💬 Message</button>` : ""}
        ${!isResolved && phone && !isMine ? `<a class="btn-dm-seller" href="tel:${escapeHtml(phoneDigits)}" aria-label="Call reporter">📞 Call</a>` : ""}
        ${isAdmin ? `<button class="btn-admin-remove" onclick="adminDeleteReport('${item.id}', '${escapeHtml(item.title)}')" aria-label="Admin: remove report">🗑 Remove</button>` : ""}
      </div>
    `;
    if (photos.length > 1) {
      const wrapEl = card.querySelector(".item-photo-wrap");
      if (wrapEl) {
        let idx = 0;
        wrapEl.style.cursor = "pointer";
        wrapEl.addEventListener("click", () => {
          idx = (idx + 1) % photos.length;
          const imgEl = wrapEl.querySelector("img");
          if (imgEl) imgEl.src = photos[idx];
          const cnt = wrapEl.querySelector(".item-photo-count");
          if (cnt) cnt.textContent = `${idx + 1} / ${photos.length}`;
        });
      }
    }
    card.id = "item-" + item.id;
    grid.appendChild(card);
  });
}

/* ── TYPE TAB FILTER ── */
window.filterType = function(tab, el) {
  currentTab = tab;
  document.querySelectorAll(".cat-tab").forEach(t => t.classList.remove("active"));
  el.classList.add("active");
  renderGrid(allItems);
};

/* ── DM REPORTER ── */
window.dmReporter = function(reporterId, reporterNick) {
  window.location.href = `chat.html?to=${reporterId}&nick=${reporterNick}`;
};

/* ── MARK REUNITED ── */
window.markReunited = async function(itemId, btn) {
  if (!confirm("Mark as reunited? 🎉 It will be hidden from the public board.")) return;
  btn.disabled = true;
  try {
    await updateDoc(doc(db, "lostFound", itemId), { status: "resolved", _reporterAuth: myId });
    const idx = allItems.findIndex(i => i.id === itemId);
    if (idx !== -1) allItems[idx].status = "resolved";
    invalidateCache();
    renderGrid(allItems);
    showToast("🎉 Reunited! Glad it found its way home.");
  } catch {
    showToast("Failed. Please try again.", "error");
    btn.disabled = false;
  }
};

/* ── DELETE OWN REPORT ── */
window.deleteOwnReport = async function(itemId, btn) {
  const item = allItems.find(i => i.id === itemId);
  if (!item || item.reporterId !== myId) return;
  if (!confirm(`Delete "${item.title}"? This cannot be undone.`)) return;
  if (btn) btn.disabled = true;
  try {
    await updateDoc(doc(db, "lostFound", itemId), { status: "deleted", _reporterAuth: myId });
    const idx = allItems.findIndex(i => i.id === itemId);
    if (idx !== -1) allItems.splice(idx, 1);
    invalidateCache();
    document.getElementById("item-" + itemId)?.remove();
    showToast("Report deleted.");
  } catch {
    if (btn) btn.disabled = false;
    showToast("Delete failed. Please try again.", "error");
  }
};

/* ── ADMIN REMOVE ── */
window.adminDeleteReport = async function(itemId, itemTitle) {
  if (!isAdmin) return;
  if (!confirm(`Remove report "${itemTitle}"? It will be hidden from all students.`)) return;
  try {
    await updateDoc(doc(db, "lostFound", itemId), { status: "deleted" });
    const idx = allItems.findIndex(i => i.id === itemId);
    if (idx !== -1) allItems.splice(idx, 1);
    invalidateCache();
    document.getElementById("item-" + itemId)?.remove();
    showToast("🗑 Report removed.");
  } catch {
    showToast("Remove failed. Please try again.", "error");
  }
};

/* ── REPORT MODAL ── */
window.openReportModal = function() {
  document.getElementById("reportModal").classList.add("open");
};

window.closeReportModal = function() {
  document.getElementById("reportModal").classList.remove("open");
  _lfImgFiles = [];
  renderPhotoPreviews();
};

window.setReportType = function(type) {
  reportType = type;
  const lostEl = document.getElementById("typeLost");
  const foundEl = document.getElementById("typeFound");
  lostEl.classList.toggle("active", type === "lost");
  foundEl.classList.toggle("active", type === "found");
  lostEl.setAttribute("aria-checked", type === "lost" ? "true" : "false");
  foundEl.setAttribute("aria-checked", type === "found" ? "true" : "false");
};

/* Up to 2 photos per report. First photo is the card thumbnail. */
const MAX_PHOTOS = 2;
const MAX_BYTES  = 5 * 1024 * 1024;
let _lfImgFiles = [];

function renderPhotoPreviews() {
  const wrap = document.getElementById("lfImgPreviewWrap");
  const hint = document.getElementById("photoCountHint");
  const addBtn = document.getElementById("lfAddPhotoBtn");
  if (!wrap) return;

  wrap.querySelectorAll("img").forEach(img => {
    if (img.src.startsWith("blob:")) URL.revokeObjectURL(img.src);
  });

  if (!_lfImgFiles.length) {
    wrap.style.display = "none";
    wrap.innerHTML = "";
  } else {
    wrap.style.display = "grid";
    wrap.innerHTML = _lfImgFiles.map((f, i) => `
      <div class="market-img-cell">
        <img src="${URL.createObjectURL(f)}" alt="Photo ${i + 1}">
        <button type="button" class="market-img-remove" data-i="${i}" aria-label="Remove photo ${i + 1}">×</button>
      </div>
    `).join("");
    wrap.querySelectorAll(".market-img-remove").forEach(btn => {
      btn.addEventListener("click", () => {
        _lfImgFiles.splice(+btn.dataset.i, 1);
        renderPhotoPreviews();
      });
    });
  }
  if (hint) hint.textContent = `(${_lfImgFiles.length} / ${MAX_PHOTOS})`;
  if (addBtn) {
    addBtn.disabled = _lfImgFiles.length >= MAX_PHOTOS;
    addBtn.textContent = _lfImgFiles.length >= MAX_PHOTOS ? "📷 Max 2 photos" : "📷 Add Photo";
  }
}

window.previewLfImage = function(input) {
  const picked = Array.from(input.files || []);
  if (!picked.length) return;
  for (const file of picked) {
    if (_lfImgFiles.length >= MAX_PHOTOS) {
      showToast(`Maximum ${MAX_PHOTOS} photos.`, "error");
      break;
    }
    if (!/^image\//.test(file.type)) {
      showToast(`Skipped "${file.name}" — only image files are allowed.`, "error");
      continue;
    }
    if (file.size > MAX_BYTES) {
      showToast(`Skipped "${file.name}" — over 5 MB.`, "error");
      continue;
    }
    _lfImgFiles.push(file);
  }
  input.value = "";
  renderPhotoPreviews();
};

const REPORT_COOLDOWN = 60_000; // 60 seconds between reports

window.submitReport = async function() {
  if (!checkDailyLimit("lostFound")) return;
  const lastReport = parseInt(localStorage.getItem("lastLostFoundTime") || "0");
  const sinceLastMs = Date.now() - lastReport;
  if (sinceLastMs < REPORT_COOLDOWN) {
    const secsLeft = Math.ceil((REPORT_COOLDOWN - sinceLastMs) / 1000);
    showToast(`⏳ Please wait ${secsLeft}s before posting another report.`, "error");
    return;
  }

  const title    = document.getElementById("lfTitle").value.trim();
  const category = document.getElementById("lfCategory").value;
  const location = document.getElementById("lfLocation").value.trim();
  const desc     = document.getElementById("lfDesc").value.trim();
  const phoneRaw = (document.getElementById("lfPhone")?.value || "").trim();

  if (!title) { showToast("Please describe what was lost/found.", "error"); return; }
  if (title.length > 60) { showToast("Title too long.", "error"); return; }
  if (!location) { showToast("Please add where it was lost/found.", "error"); return; }
  if (location.length > 60) { showToast("Location too long.", "error"); return; }
  if (!desc) { showToast("Please add a few details.", "error"); return; }

  // Per-user cap: max 5 open reports
  const myOpenCount = allItems.filter(i => i.reporterId === myId && i.status === "open").length;
  if (myOpenCount >= 5) {
    showToast("You already have 5 open reports. Resolve or delete some first.", "error");
    return;
  }

  // Always enforce NSFW filter on this board
  if (containsNSFWStrict(title) || containsNSFWStrict(desc) || containsNSFWStrict(location)) {
    showToast("⚠️ Report contains inappropriate language.", "error");
    return;
  }

  let phone = "";
  if (phoneRaw) {
    const digits = phoneRaw.replace(/[^0-9]/g, "");
    if (digits.length < 7 || digits.length > 15) {
      showToast("Phone number looks invalid (7–15 digits).", "error");
      return;
    }
    phone = phoneRaw.replace(/[^0-9+\- ]/g, "").slice(0, 15);
  }

  const btn = document.getElementById("reportSubmitBtn");
  btn.disabled = true;
  btn.textContent = "Posting…";

  try {
    const imageUrls = [];
    for (let i = 0; i < _lfImgFiles.length; i++) {
      btn.textContent = `Uploading ${i + 1}/${_lfImgFiles.length}…`;
      const tempId = crypto.randomUUID();
      const url = await compressAndUpload(_lfImgFiles[i], "lostfound", tempId);
      imageUrls.push(url);
    }

    const reportData = {
      type: reportType,
      title,
      description: desc,
      location,
      category,
      reporterId:   myId,
      reporterNick: myNick,
      status:       "open",
      createdAt:    serverTimestamp()
    };
    if (imageUrls.length) {
      reportData.imageUrl  = imageUrls[0];
      reportData.imageUrls = imageUrls;
    }
    if (phone) reportData.contactPhone = phone;

    const docRef = await addDoc(collection(db, "lostFound"), reportData);

    const newItem = {
      id: docRef.id, type: reportType, title, description: desc, location, category,
      reporterId: myId, reporterNick: myNick, status: "open",
      imageUrl: imageUrls[0], imageUrls,
      contactPhone: phone || undefined,
      createdAt: { seconds: Math.floor(Date.now() / 1000) }
    };
    allItems.unshift(newItem);
    invalidateCache();
    renderGrid(allItems);
    closeReportModal();
    localStorage.setItem("lastLostFoundTime", Date.now().toString());

    // Reset form
    document.getElementById("lfTitle").value = "";
    document.getElementById("lfLocation").value = "";
    document.getElementById("lfDesc").value = "";
    if (document.getElementById("lfPhone")) document.getElementById("lfPhone").value = "";
    document.getElementById("titleCharHint").textContent = "0 / 60";
    document.getElementById("descCharHint").textContent = "0 / 300";
    _lfImgFiles = [];
    renderPhotoPreviews();

    showToast(reportType === "lost"
      ? "🤞 Report posted! Fingers crossed someone finds it."
      : "💛 Posted! The owner can now reach you.");
  } catch {
    showToast("Failed to post. Please try again.", "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "Post Report";
  }
};

// Close modal on overlay click
document.getElementById("reportModal").addEventListener("click", e => {
  if (e.target === e.currentTarget) closeReportModal();
});

init();
