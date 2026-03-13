import { db, getDeviceId, getMyNickname, hashPassword, showToast, timeAgo, escapeHtml, setAdminSession, verifyAdminSession, trackEvent, logAdminAction } from "./firebase-config.js";
import { containsNSFW, isForbiddenUsername, isForbiddenCommunityName } from "./filter.js";
import {
  collection, addDoc, getDocs, query, limit, orderBy,
  serverTimestamp, where,
  doc, updateDoc
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

getDeviceId();

/* ── DEFAULT COMMUNITIES (seeded on first load) ── */
const DEFAULTS = [
  { name:"General",      slug:"general",      desc:"General campus discussion for IIT Mandi students.", icon:"🏔️", color:"#7b0000" },
  { name:"Academics",    slug:"academics",    desc:"Courses, exams, professors, and study tips.",        icon:"📚", color:"#0055cc" },
  { name:"Sports",       slug:"sports",       desc:"Campus sports, fitness, and tournaments.",            icon:"⚽", color:"#006400" },
  { name:"Arts",         slug:"arts",         desc:"Art, music, dance, drama, and all things creative.",  icon:"🎨", color:"#7700bb" },
  { name:"Gaming",       slug:"gaming",       desc:"Gaming, e-sports, and board games on campus.",        icon:"🎮", color:"#003080" },
  { name:"Food",         slug:"food",         desc:"Mess, canteen, and food spots around campus.",        icon:"🍕", color:"#b84800" },
  { name:"Events",       slug:"events",       desc:"Campus events, fests, workshops, and seminars.",      icon:"🎉", color:"#990077" },
  { name:"Memes",        slug:"memes",        desc:"IIT Mandi memes and quality shitposting.",            icon:"😂", color:"#8a6000" },
  { name:"Confessions",  slug:"confessions",  desc:"Share your anonymous confessions.",                   icon:"💌", color:"#aa0044" },
  { name:"Rants",        slug:"rants",        desc:"Vent it out. You are not alone.",                    icon:"😤", color:"#660000" },
  { name:"LostAndFound", slug:"lostandfound", desc:"Lost something? Found something? Post here.",         icon:"🔍", color:"#005555" },
  { name:"Placements",   slug:"placements",   desc:"Internships, placements, and career advice.",         icon:"💼", color:"#003388" },
];

async function seedDefaults() {
  // Prevent this device from seeding twice (guards against race on fast double-reload)
  if (localStorage.getItem("iitmandi_seeded")) return;
  const snap = await getDocs(collection(db, "subreddits"));
  if (!snap.empty) { localStorage.setItem("iitmandi_seeded", "1"); return; }
  localStorage.setItem("iitmandi_seeded", "1");
  // ⚠️  DB is already seeded — this block never runs on a live deployment.
  // If you ever need to re-seed: replace the hash below with SHA-256 of your
  // chosen password (do NOT put the plaintext password here).
  // Old default communities in Firestore already have their own modPasswordHash;
  // change each one through the mod panel if the old password was exposed.
  const hash = await hashPassword(Date.now().toString() + Math.random());
  for (const s of DEFAULTS) {
    await addDoc(collection(db, "subreddits"), {
      name: s.name, slug: s.slug, description: s.desc,
      icon: s.icon, color: s.color,
      modPasswordHash: hash,
      memberCount: Math.floor(Math.random() * 300) + 50,
      rules: ["Be respectful", "No spam", "Stay on topic"],
      createdAt: serverTimestamp(),
      isDefault: true
    });
  }
}

/* ── STATE ── */
let allSubs = [];
let currentTab = "communities";
let hotFeedLoaded = false;
let isAdmin = false;

/* ── INIT ── */
async function init() {
  await seedDefaults();
  startLiveCounter();
  if (await verifyAdminSession()) {
    isAdmin = true;
    showAdminBadge();
  }

  // Populate navbar profile link
  const myId   = getDeviceId();
  const myNick = getMyNickname();
  const profileLink = document.getElementById("navProfileLink");
  const profileNick = document.getElementById("navProfileNick");
  if (profileLink) profileLink.href = `profile.html?id=${encodeURIComponent(myId)}&nick=${encodeURIComponent(myNick)}`;
  if (profileNick) profileNick.textContent = myNick;

  await loadSubsFromCache();
}

/* ── LIVE COUNTER ── */
function startLiveCounter() {
  const el = document.getElementById("onlineCount");
  if (!el) return;
  // Seed in 52–58 range, drift slowly ±1 — stays natural in 50–60 band
  let count = 52 + Math.floor(Math.random() * 7);
  el.textContent = count;
  setInterval(() => {
    count += Math.floor(Math.random() * 3) - 1;
    count = Math.max(50, Math.min(60, count));
    el.textContent = count;
  }, 18000);
}


/* ── SUBS CACHE (saves Firebase reads) ── */
const SUBS_CACHE_KEY = "iitmandi_subs_v1";
const SUBS_CACHE_TTL = 4 * 60 * 1000; // 4 minutes

async function loadSubsFromCache() {
  try {
    const raw = sessionStorage.getItem(SUBS_CACHE_KEY);
    if (raw) {
      const { ts, data } = JSON.parse(raw);
      if (Date.now() - ts < SUBS_CACHE_TTL) {
        allSubs = data;
        applySubs();
        return;
      }
    }
  } catch (_) {}
  const snap = await getDocs(collection(db, "subreddits"));
  allSubs = [];
  snap.forEach(d => {
    const data = d.data();
    if (!data.deleted) allSubs.push({ ...data, id: d.id });
  });
  try {
    sessionStorage.setItem(SUBS_CACHE_KEY, JSON.stringify({ ts: Date.now(), data: allSubs }));
  } catch (_) {}
  applySubs();
}

function applySubs() {
  allSubs.sort((a, b) => (b.memberCount || 0) - (a.memberCount || 0));
  document.getElementById("communityCount").textContent = `${allSubs.length} communities`;
  if (currentTab === "communities") renderGrid(allSubs);
  else if (currentTab === "joined") renderJoined();
}

/* ── HOT FEED CACHE ── */
const HOT_CACHE_KEY = "iitmandi_hot_v1";
const HOT_CACHE_TTL = 5 * 60 * 1000; // 5 minutes

/* ── TABS ── */
window.switchTab = function(tab) {
  currentTab = tab;
  document.querySelectorAll(".home-tab").forEach(b => b.classList.remove("active"));
  document.getElementById(`tab-${tab}`)?.classList.add("active");

  document.getElementById("communitiesSection").style.display = tab === "communities" ? "block" : "none";
  document.getElementById("hotSection").style.display      = tab === "hot"          ? "block" : "none";
  document.getElementById("joinedSection").style.display   = tab === "joined"       ? "block" : "none";

  if (tab === "hot" && !hotFeedLoaded) loadHotFeed();
  if (tab === "joined") renderJoined();
};

/* ── HOT POSTS CROSS-COMMUNITY ── */
async function loadHotFeed() {
  hotFeedLoaded = true;
  const feed = document.getElementById("hotFeed");

  // Serve from 5-min cache to avoid re-reading all posts
  try {
    const raw = sessionStorage.getItem(HOT_CACHE_KEY);
    if (raw) {
      const { ts, html } = JSON.parse(raw);
      if (Date.now() - ts < HOT_CACHE_TTL && html) {
        feed.innerHTML = html;
        return;
      }
    }
  } catch (_) {}

  feed.innerHTML = `<div class="loading-state">Loading hot posts…</div>`;

  try {
    if (allSubs.length === 0) {
      feed.innerHTML = `<div class="empty-state">No posts yet — be the first to post in any community!</div>`;
      hotFeedLoaded = false;
      return;
    }

    // Fetch recent posts from each community directly (avoids needing a collection group index)
    const posts = [];
    await Promise.all(allSubs.map(async (sub) => {
      try {
        const snap = await getDocs(query(
          collection(db, "subreddits", sub.id, "posts"),
          orderBy("createdAt", "desc"),
          limit(8)
        ));
        snap.forEach(d => {
          const data = d.data();
          if (!data.message || data.message === "[Removed by moderator]") return;
          posts.push({ ...data, id: d.id, subName: sub.name, subSlug: sub.slug, subColor: sub.color, subIcon: sub.icon });
        });
      } catch (_) {}
    }));

    function hotScore(p) {
      const age = (Date.now() / 1000) - (p.createdAt?.seconds || Date.now() / 1000);
      return (p.likes || 0) * 3 - age / 3600;
    }
    posts.sort((a, b) => hotScore(b) - hotScore(a));
    const top = posts.slice(0, 30);

    if (top.length === 0) {
      feed.innerHTML = `<div class="empty-state">No posts yet — be the first to post in any community!</div>`;
      return;
    }

    feed.innerHTML = "";
    top.forEach(p => {
      const card = document.createElement("div");
      card.className = "post-card hot-post-card";
      card.onclick = () => window.location.href = `r.html?sub=${p.subSlug}`;
      card.innerHTML = `
        <div class="vote-col">
          <span class="vote-score-lg">${p.likes || 0}</span>
          <span class="vote-label">pts</span>
        </div>
        <div class="post-content-col">
          <div class="post-meta">
            <span class="post-sub-tag" style="background:${escapeHtml(p.subColor || '')}">${escapeHtml(p.subIcon || '')} r/${escapeHtml(p.subName || '')}</span>
            ${p.flair ? `<span class="post-flair" style="background:${escapeHtml(p.subColor || '')}">${escapeHtml(p.flair)}</span>` : ""}
            <span class="post-author">${escapeHtml(p.from || 'Anonymous')}</span>
            <span>• ${timeAgo(p.createdAt)}</span>
          </div>
          <div class="post-text hot-post-text">${escapeHtml(p.message || '')}</div>
        </div>
      `;
      feed.appendChild(card);
    });

    // Cache rendered HTML for 5 minutes
    try {
      sessionStorage.setItem(HOT_CACHE_KEY, JSON.stringify({ ts: Date.now(), html: feed.innerHTML }));
    } catch (_) {}

  } catch (err) {
    console.error("Hot posts error:", err);
    feed.innerHTML = `<div class="empty-state">🔥 Hot feed is warming up — try again in a moment.</div>`;
    hotFeedLoaded = false;
  }
}

/* ── JOINED TAB ── */
function renderJoined() {
  const joined = JSON.parse(localStorage.getItem("joinedSubs") || "[]");
  const joinedSubs = allSubs.filter(s => joined.includes(s.id));
  const grid = document.getElementById("joinedGrid");
  const count = document.getElementById("joinedCount");

  if (joinedSubs.length === 0) {
    if (count) count.textContent = "";
    grid.innerHTML = `<div class="loading-state" style="grid-column:1/-1">
      You haven't joined any communities yet.<br>
      <a href="#" onclick="switchTab('communities')" style="color:#FF4500;text-decoration:none">Browse all communities →</a>
    </div>`;
    return;
  }

  if (count) count.textContent = `${joinedSubs.length} joined`;
  renderGridInto(grid, joinedSubs);
}

/* ── RENDER GRID ── */
function renderGrid(subs) {
  const grid = document.getElementById("communityGrid");
  const search = document.getElementById("communitySearch")?.value?.toLowerCase() || "";
  let filtered = subs;
  if (search) {
    filtered = subs.filter(s =>
      s.name.toLowerCase().includes(search) ||
      s.description.toLowerCase().includes(search)
    );
  }
  renderGridInto(grid, filtered);
}

/* ── ADMIN BADGE — injected after login (not present in initial HTML) ── */
function showAdminBadge() {
  const btn = document.getElementById("adminLoginBtn");
  if (btn) btn.style.display = "none";
  // Only create the badge if it doesn't already exist
  if (!document.getElementById("adminBadge")) {
    const badge = document.createElement("div");
    badge.id = "adminBadge";
    badge.style.cssText = "font-size:12px;font-weight:700;color:#FF4500;text-align:center;padding:6px 0";
    badge.textContent = "👑 Admin Mode Active";
    btn?.parentNode?.appendChild(badge);

    const dashBtn = document.createElement("a");
    dashBtn.href = "admin.html";
    dashBtn.style.cssText = "display:block;margin:6px 0 0;text-align:center;font-size:13px;font-weight:600;color:#FF4500;text-decoration:none;padding:6px 10px;border:1px solid #FF4500;border-radius:6px;";
    dashBtn.textContent = "📊 Admin Dashboard";
    btn?.parentNode?.appendChild(dashBtn);
  }
}

/* ── ADMIN ── */
window.adminLogin = async function() {
  const pass = prompt("Enter admin password:");
  if (!pass) return;
  try {
    const ok = await setAdminSession(pass);
    if (ok) {
      isAdmin = true;
      showToast("👑 Admin mode activated!");
      showAdminBadge();
      renderGrid(allSubs);
    } else {
      sessionStorage.removeItem("adminToken");
      showToast("Wrong password.", "error");
    }
  } catch (err) {
    if (err.message === "function_not_found") {
      showToast("CF function not deployed — see console.", "error");
      console.error("Admin auth: /api/admin-auth returned 404. Make sure the functions/ directory is deployed to Cloudflare Pages.");
    } else if (err.message === "env_not_configured") {
      showToast("ADMIN_HASH not set in CF Pages env variables.", "error");
    } else {
      showToast("Login failed — check your connection.", "error");
    }
  }
};

window.deleteCommunity = async function(e, subId, subName) {
  e.stopPropagation();
  if (!isAdmin) return;
  if (!confirm(`Delete r/${subName}? This cannot be undone.`)) return;
  try {
    // Soft-delete: Firestore rules block hard deletes without auth.
    // Mark deleted=true; the community is hidden from all lists immediately.
    await updateDoc(doc(db, "subreddits", subId), { deleted: true });
    logAdminAction("delete_community", subId, subName).catch(() => {});
    sessionStorage.removeItem(SUBS_CACHE_KEY);
    sessionStorage.removeItem(HOT_CACHE_KEY);
    allSubs = allSubs.filter(s => s.id !== subId);
    applySubs();
    showToast(`r/${subName} deleted.`);
  } catch (err) {
    showToast("Delete failed. Please try again.", "error");
  }
};

function renderGridInto(grid, subs) {
  grid.innerHTML = "";
  if (subs.length === 0) {
    grid.innerHTML = `<div class="empty-state">No communities found.</div>`;
    return;
  }
  const joined = JSON.parse(localStorage.getItem("joinedSubs") || "[]");
  subs.forEach(s => {
    const isJoined = joined.includes(s.id);
    const card = document.createElement("div");
    card.className = "community-card";
    card.innerHTML = `
      <div class="community-card-banner" style="background:${s.color}">
        <span class="community-card-icon">${s.icon}</span>
        ${isAdmin ? `<button class="admin-delete-btn" onclick="deleteCommunity(event,'${s.id}','${s.name}')" title="Delete community">🗑</button>` : ""}
      </div>
      <div class="community-card-body">
        <div class="community-card-name">r/${s.name}</div>
        <div class="community-card-desc">${s.description}</div>
        <div class="community-card-footer">
          <span class="community-members">${(s.memberCount||0).toLocaleString()} members</span>
          <button class="join-btn ${isJoined ? "joined" : ""}"
            onclick="toggleJoin(event,'${s.id}',this)">${isJoined ? "Joined" : "Join"}</button>
        </div>
      </div>
    `;
    card.addEventListener("click", e => {
      if (!e.target.classList.contains("join-btn")) {
        window.location.href = `r.html?sub=${s.slug}`;
      }
    });
    grid.appendChild(card);
  });
}

window.toggleJoin = function(e, subId, btn) {
  e.stopPropagation();
  const joined = JSON.parse(localStorage.getItem("joinedSubs") || "[]");
  const idx = joined.indexOf(subId);
  if (idx === -1) {
    joined.push(subId);
    btn.textContent = "Joined";
    btn.classList.add("joined");
    showToast("Community joined! ⭐");
  } else {
    joined.splice(idx, 1);
    btn.textContent = "Join";
    btn.classList.remove("joined");
  }
  localStorage.setItem("joinedSubs", JSON.stringify(joined));
};

document.addEventListener("input", e => {
  if (e.target.id === "communitySearch") renderGrid(allSubs);
});

/* ── CREATE COMMUNITY MODAL ── */
const PRESET_ICONS = ["🏔️","📚","⚽","🎨","🎮","🍕","🎉","😂","💌","😤","🔍","💼","🎵","🏋️","🎭","🌿","🎬","🧪","🏠","💻","📷","🎲","🚀","🌟","🎓","♟️","🏊","🎯","🧠","🤝"];
const PRESET_COLORS = ["#7b0000","#0055cc","#006400","#7700bb","#003080","#b84800","#990077","#8a6000","#aa0044","#660000","#005555","#003388","#005500","#4d0099","#993300"];

let selectedIcon = "🏔️";
let selectedColor = "#7b0000";

window.openCreateModal = function() {
  document.getElementById("createModal").style.display = "flex";
  renderIconPicker();
  renderColorPicker();
};
window.closeCreateModal = function() {
  document.getElementById("createModal").style.display = "none";
};

function renderIconPicker() {
  document.getElementById("iconPicker").innerHTML = PRESET_ICONS.map(icon =>
    `<span class="icon-opt ${icon === selectedIcon ? "sel" : ""}" onclick="selectIcon('${icon}')">${icon}</span>`
  ).join("");
}
function renderColorPicker() {
  document.getElementById("colorPicker").innerHTML = PRESET_COLORS.map(c =>
    `<span class="color-opt ${c === selectedColor ? "sel" : ""}" style="background:${c}" onclick="selectColor('${c}')"></span>`
  ).join("");
}

window.selectIcon = function(icon) {
  selectedIcon = icon;
  renderIconPicker();
  document.getElementById("previewIcon").textContent = icon;
};
window.selectColor = function(color) {
  selectedColor = color;
  renderColorPicker();
  document.getElementById("previewBanner").style.background = color;
};

window.createCommunity = async function() {
  const name = document.getElementById("subName").value.trim();
  const desc = document.getElementById("subDesc").value.trim();
  const pass = document.getElementById("modPassword").value.trim();
  const r1 = document.getElementById("subRule1").value.trim();
  const r2 = document.getElementById("subRule2").value.trim();
  const r3 = document.getElementById("subRule3").value.trim();

  if (!name || !desc || !pass) {
    showToast("Please fill in name, description, and mod password.", "error");
    return;
  }
  if (!/^[a-zA-Z0-9_]+$/.test(name)) {
    showToast("Name must be alphanumeric only (underscores allowed).", "error");
    return;
  }
  if (name.length < 3) { showToast("Name must be at least 3 characters.", "error"); return; }
  if (name.length > 21) { showToast("Max 21 characters.", "error"); return; }
  if (pass.length < 6) {
    showToast("Mod password must be at least 6 characters.", "error");
    return;
  }
  if (containsNSFW(name) || containsNSFW(desc)) {
    showToast("⚠️ Community name or description contains inappropriate language.", "error");
    return;
  }
  // isForbiddenCommunityName normalizes leet-speak / homoglyphs before checking
  // reserved slugs, so "Genera1" and "G3neral" are also blocked.
  if (isForbiddenCommunityName(name)) {
    showToast("⚠️ That community name is reserved or already taken.", "error");
    return;
  }
  for (const r of [r1, r2, r3].filter(Boolean)) {
    if (containsNSFW(r)) {
      showToast("⚠️ A community rule contains inappropriate language.", "error");
      return;
    }
  }

  const slug = name.toLowerCase();

  const createBtn = document.getElementById("createSubmitBtn");
  createBtn.textContent = "Checking…";
  createBtn.disabled = true;

  try {
    // Live Firestore check — not cache — so stale data can't be exploited
    const existing = await getDocs(
      query(collection(db, "subreddits"), where("slug", "==", slug), limit(1))
    );
    if (!existing.empty) {
      showToast("A community with that name already exists!", "error");
      createBtn.textContent = "Create Community";
      createBtn.disabled = false;
      return;
    }

    createBtn.textContent = "Creating…";
    const hash = await hashPassword(pass);
    const rules = [r1, r2, r3].filter(Boolean);

    await addDoc(collection(db, "subreddits"), {
      name, slug, description: desc,
      icon: selectedIcon, color: selectedColor,
      modPasswordHash: hash,
      memberCount: 1,
      rules: rules.length ? rules : ["Be respectful", "No spam"],
      createdAt: serverTimestamp(),
      isDefault: false
    });

    trackEvent("communities").catch(() => {});
    sessionStorage.removeItem(SUBS_CACHE_KEY);
    sessionStorage.removeItem(HOT_CACHE_KEY);
    closeCreateModal();

    // Show mod password modal instead of alert
    document.getElementById("savedPassword").textContent = pass;
    const modal = document.getElementById("passwordModal");
    modal.style.display = "flex";
    document.getElementById("passwordModalDoneBtn").onclick = () => {
      modal.style.display = "none";
      window.location.href = `r.html?sub=${slug}`;
    };
  } catch (err) {
    console.error("Create community failed:", err);
    showToast("Something went wrong. Please try again.", "error");
    createBtn.textContent = "Create Community";
    createBtn.disabled = false;
  }
};

window.copyModPassword = function() {
  const pass = document.getElementById("savedPassword").textContent;
  navigator.clipboard.writeText(pass).then(() => {
    showToast("Password copied! 📋");
    document.getElementById("copyPwBtn").textContent = "✅ Copied";
  });
};

init();
