/**
 * marketplace.js — IIT Mandi Campus Marketplace
 * Buy/sell books, electronics, clothing between students.
 * Firestore reads: 30 per load, cached 5 min in sessionStorage.
 * Writes: 1 per listing, 1 per mark-as-sold.
 */

import { db, getDeviceId, getMyNickname, escapeHtml, showToast, timeAgo, verifyAdminSession, loadFilterSetting, loadFeatureToggle, checkDailyLimit } from "./firebase-config.js";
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

    card.innerHTML = `
      <div class="item-card-header">
        <span class="item-cat-icon">${icon}</span>
        <span class="item-price ${isFree ? "free" : ""}">${isFree ? "Free" : "₹" + Number(item.price).toLocaleString()}</span>
      </div>
      ${item.imageUrl ? `<img class="item-photo" src="${escapeHtml(item.imageUrl)}" loading="lazy" alt="${escapeHtml(item.title)}">` : ""}
      <div class="item-card-body">
        <div class="item-title">${escapeHtml(item.title)}</div>
        <div class="item-desc">${escapeHtml(item.description || "")}</div>
        <div class="item-badges">
          <span class="item-badge ${cond.cls}">${cond.label}</span>
          ${isSold ? '<span class="item-badge sold">Sold</span>' : ""}
          ${isMine ? '<span class="item-badge">Your listing</span>' : ""}
        </div>
      </div>
      <div class="item-footer">
        <span class="item-seller">🕐 ${timeAgo(item.createdAt)}</span>
        ${isSold ? "" : chatUrl ? `<button class="btn-dm-seller" onclick="dmSeller('${encodeURIComponent(item.sellerId)}','${encodeURIComponent(item.sellerNick || "Seller")}')">💬 Message</button>` : ""}
        ${isMine && !isSold ? `<button class="btn-mark-sold" onclick="markSold('${item.id}', this)">Mark Sold</button>` : ""}
        ${isAdmin ? `<button class="btn-mark-sold" style="border-color:#ff4444;color:#ff4444" onclick="adminDeleteItem('${item.id}', '${escapeHtml(item.title)}')">🗑 Remove</button>` : ""}
      </div>
    `;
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

let _marketImgFile = null;

window.previewMarketImage = function(input) {
  const file = input.files?.[0];
  if (!file) return;
  _marketImgFile = file;
  const wrap = document.getElementById("marketImgPreviewWrap");
  const img  = document.getElementById("marketImgPreview");
  if (img.src.startsWith("blob:")) URL.revokeObjectURL(img.src);
  img.src = URL.createObjectURL(file);
  wrap.style.display = "flex";
};

window.removeMarketImage = function() {
  const input = document.getElementById("marketImgPicker");
  const wrap  = document.getElementById("marketImgPreviewWrap");
  const img   = document.getElementById("marketImgPreview");
  if (input) input.value = "";
  if (img?.src.startsWith("blob:")) URL.revokeObjectURL(img.src);
  if (img) img.src = "";
  if (wrap) wrap.style.display = "none";
  _marketImgFile = null;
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

  const btn = document.getElementById("listingSubmitBtn");
  btn.disabled = true;
  btn.textContent = "Listing…";

  try {
    let imageUrl = null;
    if (_marketImgFile) {
      btn.textContent = "Uploading photo…";
      const tempId = crypto.randomUUID();
      imageUrl = await compressAndUpload(_marketImgFile, "marketplace", tempId);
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
    if (imageUrl) listingData.imageUrl = imageUrl;

    const docRef = await addDoc(collection(db, "marketplace"), listingData);

    // Add to local list and re-render
    const newItem = {
      id: docRef.id, title, description: desc, price, category,
      condition, sellerId: myId, sellerNick: myNick, status: "available",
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
    document.getElementById("titleCharHint").textContent = "0 / 60";
    document.getElementById("descCharHint").textContent = "0 / 300";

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
