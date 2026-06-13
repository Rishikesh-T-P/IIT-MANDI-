/**
 * marketplace.js — IIT Mandi Campus Marketplace
 * Buy/sell books, electronics, clothing between students.
 * Firestore reads: 30 per load, cached 5 min in sessionStorage.
 * Writes: 1 per listing, 1 per mark-as-sold.
 */

import { db, getDeviceId, getMyNickname, escapeHtml, showToast, timeAgo, verifyAdminSession, loadFilterSetting, loadFeatureToggle, checkDailyLimit, trackFeatureOpen } from "./firebase-config.js";
trackFeatureOpen("marketplace");
import { containsNSFWStrict, containsProhibitedListing, setFilterEnabled } from "./filter.js";
import { compressAndUpload } from "./upload.js";

loadFilterSetting(setFilterEnabled).catch(() => {});
import {
  collection, addDoc, getDocs, query,
  orderBy, limit, updateDoc, doc, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

const myId   = getDeviceId();
const myNick = getMyNickname();
let isAdmin  = false;

const CACHE_KEY = "market_cache_v1";
const CACHE_TTL = 5 * 60 * 1000; // 5 min

const CAT_ICONS = {
  books:       "📚",
  electronics: "💻",
  clothing:    "👕",
  accessories: "🎒",
  other:       "📦",
};

const COND_LABELS = {
  "new":      { label: "New",      cls: "new-item" },
  "like-new": { label: "Like New", cls: "like-new" },
  "good":     { label: "Good",     cls: "" },
  "fair":     { label: "Fair",     cls: "" },
};

let allItems = [];    // full fetched list
let currentCat = "all";

/* ── INIT ── */
async function init() {
  // Check if marketplace is enabled by admin
  const enabled = await loadFeatureToggle("marketplaceEnabled", true);
  if (!enabled) {
    document.querySelector(".market-page").innerHTML = `
      <div style="text-align:center;padding:80px 20px">
        <div style="font-size:48px;margin-bottom:16px">🛒</div>
        <h2 style="color:var(--text);margin-bottom:8px">Marketplace is currently disabled</h2>
        <p style="color:var(--text3);font-size:14px">The admin has temporarily turned off the marketplace. Check back later!</p>
        <a href="/" class="btn-primary" style="display:inline-block;margin-top:16px;text-decoration:none">← Back to Home</a>
      </div>`;
    return;
  }

  isAdmin = await verifyAdminSession();

  const cached = getCache();
  if (cached) {
    allItems = cached;
    renderGrid(allItems);
    return;
  }
  await loadItems();
}

/* ── FETCH ── */
async function loadItems() {
  try {
    // Use only orderBy (no compound where+orderBy) to avoid requiring a composite index.
    // Filter out deleted items client-side; sold items are kept so owners can see their history.
    const snap = await getDocs(query(
      collection(db, "marketplace"),
      orderBy("createdAt", "desc"),
      limit(60)
    ));
    allItems = snap.docs
      .map(d => ({ id: d.id, ...d.data() }))
      .filter(i => i.status !== "deleted");
    setCache(allItems);
    renderGrid(allItems);
  } catch (e) {
    document.getElementById("itemGrid").innerHTML =
      `<div class="market-empty">Couldn't load listings. Please try again.</div>`;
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

  if (currentCat === "mine") {
    list = items.filter(i => i.sellerId === myId);
  } else if (currentCat !== "all") {
    list = items.filter(i => i.category === currentCat && i.status === "available");
  } else {
    list = items.filter(i => i.status === "available");
  }

  if (!list.length) {
    const msg = currentCat === "mine"
      ? "You haven't listed anything yet."
      : "No items in this category yet. List one!";
    grid.innerHTML = `<div class="market-empty">${msg}</div>`;
    return;
  }

  grid.innerHTML = "";
  list.forEach(item => {
    const card = document.createElement("div");
    card.className = "item-card";

    const icon  = CAT_ICONS[item.category] || "📦";
    const cond  = COND_LABELS[item.condition] || { label: item.condition, cls: "" };
    const isFree = !item.price || item.price === 0;
    const isSold = item.status === "sold";
    const isMine = item.sellerId === myId;

    const chatUrl = !isMine
      ? `chat.html?to=${encodeURIComponent(item.sellerId)}&nick=${encodeURIComponent(item.sellerNick || "Seller")}`
      : null;

    if (isSold) card.classList.add("market-card", "sold");
    else card.classList.add("market-card");
    const photos = Array.isArray(item.imageUrls) && item.imageUrls.length ? item.imageUrls : (item.imageUrl ? [item.imageUrl] : []);
    const extraPhotos = Math.max(0, photos.length - 1);
    const phone = (item.contactPhone || "").replace(/[^0-9+\- ]/g, "");
    const phoneDigits = phone.replace(/[^0-9+]/g, "");
    card.innerHTML = `
      <div class="item-card-header">
        <span class="item-cat-icon">${icon}</span>
        <span class="item-price ${isFree ? "free" : ""}">${isFree ? "Free" : "₹" + Number(item.price).toLocaleString()}</span>
      </div>
      ${photos[0] ? `
        <div class="item-photo-wrap">
          <img class="item-photo" src="${escapeHtml(photos[0])}" loading="lazy" alt="${escapeHtml(item.title)} — ${cond.label} ${escapeHtml(item.category || "item")}">
          ${extraPhotos > 0 ? `<span class="item-photo-count" aria-label="${extraPhotos + 1} photos in total">+${extraPhotos}</span>` : ""}
        </div>` : ""}
      <div class="item-card-body">
        <div class="item-title">${escapeHtml(item.title)}</div>
        <div class="item-desc">${escapeHtml(item.description || "")}</div>
        <div class="item-badges">
          <span class="item-badge ${cond.cls}">${cond.label}</span>
          ${isSold ? '<span class="item-badge sold">Sold</span>' : ""}
          ${isMine ? '<span class="item-badge">Your listing</span>' : ""}
        </div>
        ${isMine ? `
          <div class="owner-actions">
            ${!isSold ? `<button onclick="markSold('${item.id}', this)" aria-label="Mark item as sold">✅ Mark sold</button>` : ""}
            <button class="danger" onclick="deleteOwnItem('${item.id}', this)" aria-label="Delete this listing">🗑 Delete</button>
          </div>` : ""}
      </div>
      <div class="item-footer">
        <span class="item-seller">🕐 ${timeAgo(item.createdAt)}</span>
        ${isSold ? "" : chatUrl ? `<button class="btn-dm-seller" onclick="dmSeller('${encodeURIComponent(item.sellerId)}','${encodeURIComponent(item.sellerNick || "Seller")}')">💬 Message</button>` : ""}
        ${!isSold && phone && !isMine ? `<a class="btn-dm-seller" href="tel:${escapeHtml(phoneDigits)}" aria-label="Call seller">📞 ${escapeHtml(phone)}</a>` : ""}
        ${isAdmin ? `<button class="btn-mark-sold" style="border-color:#ff4444;color:#ff4444" onclick="adminDeleteItem('${item.id}', '${escapeHtml(item.title)}')" aria-label="Admin: remove listing">🗑 Remove</button>` : ""}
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

/* ── CATEGORY FILTER ── */
window.filterCat = function(cat, el) {
  currentCat = cat;
  document.querySelectorAll(".cat-tab").forEach(t => t.classList.remove("active"));
  el.classList.add("active");
  renderGrid(allItems);
};

/* ── DM SELLER ── */
window.dmSeller = function(sellerId, sellerNick) {
  window.location.href = `chat.html?to=${sellerId}&nick=${sellerNick}`;
};

/* ── MARK SOLD ── */
window.markSold = async function(itemId, btn) {
  if (!confirm("Mark this item as sold? It will be hidden from the listing.")) return;
  btn.disabled = true;
  try {
    await updateDoc(doc(db, "marketplace", itemId), { status: "sold", _sellerAuth: myId });
    // Update local cache
    const idx = allItems.findIndex(i => i.id === itemId);
    if (idx !== -1) allItems[idx].status = "sold";
    invalidateCache();
    renderGrid(allItems);
    showToast("✅ Marked as sold!");
  } catch {
    showToast("Failed. Please try again.", "error");
    btn.disabled = false;
  }
};

/* ── DELETE OWN LISTING (P1.3) ── */
window.deleteOwnItem = async function(itemId, btn) {
  const item = allItems.find(i => i.id === itemId);
  if (!item || item.sellerId !== myId) return;
  if (!confirm(`Delete "${item.title}"? This cannot be undone.`)) return;
  if (btn) btn.disabled = true;
  try {
    await updateDoc(doc(db, "marketplace", itemId), { status: "deleted", _sellerAuth: myId });
    const idx = allItems.findIndex(i => i.id === itemId);
    if (idx !== -1) allItems.splice(idx, 1);
    invalidateCache();
    document.getElementById("item-" + itemId)?.remove();
    showToast("Listing deleted.");
  } catch {
    if (btn) btn.disabled = false;
    showToast("Delete failed. Please try again.", "error");
  }
};

/* ── ADMIN DELETE LISTING ── */
window.adminDeleteItem = async function(itemId, itemTitle) {
  if (!isAdmin) return;
  if (!confirm(`Remove listing "${itemTitle}"? It will be hidden from all students.`)) return;
  try {
    await updateDoc(doc(db, "marketplace", itemId), { status: "deleted" });
    const idx = allItems.findIndex(i => i.id === itemId);
    if (idx !== -1) allItems.splice(idx, 1);
    invalidateCache();
    document.getElementById("item-" + itemId)?.remove();
    showToast("🗑 Listing removed.");
  } catch {
    showToast("Remove failed. Please try again.", "error");
  }
};

/* ── LISTING MODAL ── */
window.openListingModal = function() {
  document.getElementById("listingModal").classList.add("open");
};

window.closeListingModal = function() {
  document.getElementById("listingModal").classList.remove("open");
  removeMarketImage();
};

/* Up to 3 photos per listing. First photo is the card thumbnail. */
const MAX_PHOTOS = 3;
const MAX_BYTES  = 5 * 1024 * 1024;
let _marketImgFiles = []; // Array<File>

function renderPhotoPreviews() {
  const wrap = document.getElementById("marketImgPreviewWrap");
  const hint = document.getElementById("photoCountHint");
  const addBtn = document.getElementById("marketAddPhotoBtn");
  if (!wrap) return;

  // revoke any old object URLs to avoid leaks before re-rendering
  wrap.querySelectorAll("img").forEach(img => {
    if (img.src.startsWith("blob:")) URL.revokeObjectURL(img.src);
  });

  if (!_marketImgFiles.length) {
    wrap.style.display = "none";
    wrap.innerHTML = "";
  } else {
    wrap.style.display = "grid";
    wrap.innerHTML = _marketImgFiles.map((f, i) => `
      <div class="market-img-cell">
        <img src="${URL.createObjectURL(f)}" alt="Photo ${i + 1}">
        ${i === 0 ? `<span class="market-img-cover">cover</span>` : ""}
        <button type="button" class="market-img-remove" data-i="${i}" aria-label="Remove photo ${i + 1}">×</button>
      </div>
    `).join("");
    wrap.querySelectorAll(".market-img-remove").forEach(btn => {
      btn.addEventListener("click", () => {
        _marketImgFiles.splice(+btn.dataset.i, 1);
        renderPhotoPreviews();
      });
    });
  }
  if (hint) hint.textContent = `(${_marketImgFiles.length} / ${MAX_PHOTOS}${_marketImgFiles.length ? " — first one is the cover" : " — first one is the cover"})`;
  if (addBtn) {
    addBtn.disabled = _marketImgFiles.length >= MAX_PHOTOS;
    addBtn.textContent = _marketImgFiles.length >= MAX_PHOTOS ? "📷 Max 3 photos" : "📷 Add Photo";
  }
}

window.previewMarketImage = function(input) {
  const picked = Array.from(input.files || []);
  if (!picked.length) return;
  for (const file of picked) {
    if (_marketImgFiles.length >= MAX_PHOTOS) {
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
    _marketImgFiles.push(file);
  }
  input.value = ""; // reset so re-picking the same file fires onchange
  renderPhotoPreviews();
};

window.removeMarketImage = function() {
  // legacy entry point — clears all photos
  _marketImgFiles.forEach(() => {});
  _marketImgFiles = [];
  renderPhotoPreviews();
};

const LISTING_COOLDOWN = 60_000; // 60 seconds between new listings

window.submitListing = async function() {
  // Daily limit check
  if (!checkDailyLimit("listing")) return;
  // Rate limit: 1 listing per 60 seconds
  const lastListing = parseInt(localStorage.getItem("lastListingTime") || "0");
  const sinceLastMs = Date.now() - lastListing;
  if (sinceLastMs < LISTING_COOLDOWN) {
    const secsLeft = Math.ceil((LISTING_COOLDOWN - sinceLastMs) / 1000);
    showToast(`⏳ Please wait ${secsLeft}s before listing another item.`, "error");
    return;
  }

  const title     = document.getElementById("itemTitle").value.trim();
  const category  = document.getElementById("itemCategory").value;
  const condition = document.getElementById("itemCondition").value;
  const priceRaw  = document.getElementById("itemPrice").value;
  const desc      = document.getElementById("itemDesc").value.trim();
  const phoneRaw  = (document.getElementById("itemPhone")?.value || "").trim();

  if (!title) { showToast("Please enter a title.", "error"); return; }
  if (title.length > 60) { showToast("Title too long.", "error"); return; }
  if (!desc)  { showToast("Please add a description.", "error"); return; }

  // Per-user listing cap: max 5 active listings (client-side check, 0 extra reads)
  const myActiveCount = allItems.filter(i => i.sellerId === myId && i.status === "available").length;
  if (myActiveCount >= 5) {
    showToast("You already have 5 active listings. Mark some as sold before adding more.", "error");
    return;
  }

  // Marketplace always enforces NSFW filter regardless of global toggle
  if (containsNSFWStrict(title) || containsNSFWStrict(desc)) {
    showToast("⚠️ Listing contains inappropriate language.", "error");
    return;
  }

  // Prohibited items and personal info check
  const prohibited = containsProhibitedListing(title + " " + desc);
  if (prohibited.blocked) {
    showToast("⚠️ " + prohibited.reason, "error");
    return;
  }

  const price = parseFloat(priceRaw) || 0;
  if (price < 0 || price > 100000) { showToast("Price must be 0–1,00,000.", "error"); return; }

  // Optional phone — must look like a real number (7-15 digits, may include + - space)
  let phone = "";
  if (phoneRaw) {
    const digits = phoneRaw.replace(/[^0-9]/g, "");
    if (digits.length < 7 || digits.length > 15) {
      showToast("Phone number looks invalid (7–15 digits).", "error");
      return;
    }
    phone = phoneRaw.replace(/[^0-9+\- ]/g, "").slice(0, 15);
  }

  const btn = document.getElementById("listingSubmitBtn");
  btn.disabled = true;
  btn.textContent = "Listing…";

  try {
    const imageUrls = [];
    for (let i = 0; i < _marketImgFiles.length; i++) {
      btn.textContent = `Uploading ${i + 1}/${_marketImgFiles.length}…`;
      const tempId = crypto.randomUUID();
      const url = await compressAndUpload(_marketImgFiles[i], "marketplace", tempId);
      imageUrls.push(url);
    }

    const listingData = {
      title,
      description: desc,
      price,
      category,
      condition,
      sellerId:   myId,
      sellerNick: myNick,
      status:     "available",
      createdAt:  serverTimestamp()
    };
    if (imageUrls.length) {
      listingData.imageUrl  = imageUrls[0];   // back-compat: first photo is the cover
      listingData.imageUrls = imageUrls;       // new: full gallery (≤ 3)
    }
    if (phone) listingData.contactPhone = phone;

    const docRef = await addDoc(collection(db, "marketplace"), listingData);

    // Add to local list and re-render
    const newItem = {
      id: docRef.id, title, description: desc, price, category,
      condition, sellerId: myId, sellerNick: myNick, status: "available",
      imageUrl: imageUrls[0], imageUrls,
      contactPhone: phone || undefined,
      createdAt: { seconds: Math.floor(Date.now() / 1000) }
    };
    allItems.unshift(newItem);
    invalidateCache();
    renderGrid(allItems);
    closeListingModal();
    localStorage.setItem("lastListingTime", Date.now().toString());

    // Reset form
    document.getElementById("itemTitle").value = "";
    document.getElementById("itemDesc").value = "";
    document.getElementById("itemPrice").value = "";
    if (document.getElementById("itemPhone")) document.getElementById("itemPhone").value = "";
    document.getElementById("titleCharHint").textContent = "0 / 60";
    document.getElementById("descCharHint").textContent = "0 / 300";
    _marketImgFiles = [];
    renderPhotoPreviews();

    showToast("🎉 Item listed! Students can now see and message you.");
  } catch {
    showToast("Failed to list. Please try again.", "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "List Item";
  }
};

// Close modal on overlay click
document.getElementById("listingModal").addEventListener("click", e => {
  if (e.target === e.currentTarget) closeListingModal();
});

init();
