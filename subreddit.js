import { db, getDeviceId, getMyNickname, setMyNickname, nicknames, timeAgo, hashPassword, showToast, escapeHtml, verifyAdminSession, setModSession, verifyModSession, trackEvent, logAdminAction, loadFilterSetting, checkDailyLimit, trackFeatureOpen } from "./firebase-config.js";
trackFeatureOpen("communities");
import { containsNSFW, isForbiddenUsername, setFilterEnabled } from "./filter.js";

loadFilterSetting(setFilterEnabled).catch(() => {});
import { compressAndUpload } from "./upload.js";
import { openPicker } from "./picker.js";
import { buildFeedPostSummary, syncFeedPostPatch, syncFeedPostSummary } from "./feed-posts.js";
import {
  collection, addDoc, getDocs, query, onSnapshot, limit,
  serverTimestamp, updateDoc, doc, increment, orderBy, startAfter,
  arrayUnion, arrayRemove, where, deleteDoc, getDoc, setDoc
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

const deviceId = getDeviceId();
const _params  = new URLSearchParams(window.location.search);
const subSlug  = _params.get("sub");
const deepPostId = _params.get("post") || null; // set when arriving from hot feed

/** Convert URLs in text to clickable links (safe — all non-URL parts are escapeHtml'd) */
function linkifyText(text) {
  if (!text) return "";
  const urlRegex = /https?:\/\/[^\s<>"'`\u200B]+/g;
  let result = "", lastIndex = 0, match;
  while ((match = urlRegex.exec(text)) !== null) {
    result += escapeHtml(text.slice(lastIndex, match.index));
    let url = match[0].replace(/[.,!?;:)}\]]+$/, ""); // trim trailing punctuation
    const safeHref = escapeHtml(url);
    const display  = url.length > 50 ? escapeHtml(url.slice(0, 50)) + "…" : escapeHtml(url);
    result += `<a href="${safeHref}" target="_blank" rel="noopener noreferrer" class="post-link">${display}</a>`;
    lastIndex = match.index + url.length;
    urlRegex.lastIndex = lastIndex;
  }
  result += escapeHtml(text.slice(lastIndex));
  return result;
}

/** Render comment/reply text: GIF prefix → <img>, plain text → escaped */
/** Markdown-lite: **bold**, *italic*, `code` — applied AFTER escapeHtml for XSS safety */
function formatMarkdownLite(html) {
  return html
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/`(.+?)`/g, '<code style="background:var(--surface3);padding:1px 4px;border-radius:3px;font-size:0.9em">$1</code>');
}

/** Convert Giphy .gif URLs to .webp on render — 50-80% smaller, loads faster */
function gifToWebp(url) {
  if (url.includes("giphy.com") && url.endsWith(".gif")) return url.slice(0, -4) + ".webp";
  return url;
}

function renderCommentContent(text) {
  if (typeof text === "string") {
    if (text.startsWith("[GIF]")) {
      const url = gifToWebp(escapeHtml(text.slice(5)));
      return `<img class="msg-gif" src="${url}" loading="lazy" alt="GIF">`;
    }
    if (text.startsWith("[STICKER]")) {
      const emoji = escapeHtml(text.slice(9));
      return `<span class="msg-sticker">${emoji}</span>`;
    }
  }
  return formatMarkdownLite(escapeHtml(text || ""));
}

function renderPostMessage(message) {
  if (!message) return "";
  if (message.startsWith("[GIF]")) {
    const url = gifToWebp(escapeHtml(message.slice(5)));
    return `<img class="msg-gif" src="${url}" loading="lazy" alt="GIF">`;
  }
  if (message.startsWith("[STICKER]")) {
    const emoji = escapeHtml(message.slice(9));
    return `<span class="msg-sticker" style="font-size:64px;line-height:1">${emoji}</span>`;
  }
  return formatMarkdownLite(linkifyText(message));
}

let subredditId = null;
let subredditData = null;
let allPosts = [];
let currentFilter = "hot";
let isMod = false;
let isAdmin = false;
let isBlocked = false;
let lastKnownCount = 0;
let pendingPosts = null;
let searchQuery = "";
let activeFlairFilter = "";

// ── Numbered pagination (Google-style page tabs) ──
const PAGE_SIZE = 50;     // posts shown per page
let currentPage = 1;      // 1-based current page
let _firstSnap = true;    // first realtime snapshot only sets _allLoaded
let _deepHandled = false; // jump to a ?post= deep link's page only once

const AWARDS = [
  { key: "fire",      emoji: "🔥", label: "Fire" },
  { key: "facts",     emoji: "💯", label: "Facts" },
  { key: "love",      emoji: "❤️", label: "Love" },
  { key: "funny",     emoji: "😂", label: "Funny" },
  { key: "mindblown", emoji: "🤯", label: "Mind blown" },
];

// Track loaded comment listeners — prevents duplicate onSnapshot per post
const loadedReplies = new Set();
// Store unsubscribe functions for comment listeners (keyed by postId)
const replyUnsubs = new Map();
// Cache comment counts so they survive re-renders
const commentCounts = new Map();

/* ── LOAD SUBREDDIT ── */
async function loadSubreddit() {
  if (!subSlug) { window.location.href = "/"; return; }

  isAdmin = await verifyAdminSession();

  const snap = await getDocs(query(collection(db, "subreddits"), where("slug", "==", subSlug)));
  if (snap.empty) {
    document.getElementById("loadingState").innerHTML =
      `<h2>Community not found.</h2><br><a href="/" class="btn-primary">← Go Home</a>`;
    return;
  }

  const d = snap.docs[0];
  subredditId = d.id;
  subredditData = d.data();

  // Verify mod session token against community's modPasswordHash
  if (!isAdmin) {
    isMod = await verifyModSession(subSlug, subredditData.modPasswordHash || "");
  }

  await checkBlocked();

  document.getElementById("loadingState").style.display = "none";
  document.getElementById("mainContent").style.display = "block";

  // Mark this community as visited so the home page new-posts dot is cleared
  localStorage.setItem(`lastVisit_${subSlug}`, Date.now().toString());

  applyBranding();
  renderSidebar();
  populateFlairChips();
  showSkeletonLoading();  // show placeholder while Firestore loads
  startPostListener();
}

const DEFAULT_FLAIRS = ["Discussion", "Question", "Meme", "Rant", "Resource"];
const SLUG_FLAIRS = {
  memes: ["Meme", "Shitpost", "OC", "Template", "Meta"],
  academics: ["Question", "Resource", "Notes", "Discussion", "Help"],
  placements: ["Internship", "FTE", "Resource", "Experience", "Question"],
  sports: ["Cricket", "Football", "Badminton", "Fitness", "Discussion"],
  gaming: ["PC", "Mobile", "Console", "Discussion", "LFG"],
  lostandfound: ["Lost", "Found", "Searching"],
  lumiere: ["Landscape", "Portrait", "Night", "Street", "Abstract"],
  confessions: ["Confession", "Rant", "Wholesome", "Question"],
};

function populateFlairChips() {
  const container = document.getElementById("flairChips");
  if (!container) return;
  const flairs = SLUG_FLAIRS[subSlug] || DEFAULT_FLAIRS;
  container.innerHTML = flairs.map(f =>
    `<button type="button" class="flair-chip" onclick="document.getElementById('flairInput').value='${f}'">${f}</button>`
  ).join("");
}

/* ── BLOCKED CHECK ── */
async function checkBlocked() {
  try {
    const snap = await getDoc(doc(db, "blockedUsers", deviceId));
    if (snap.exists()) {
      isBlocked = true;
    }
  } catch (_) {}
}

function showBlockedNotice() {
  const bar = document.querySelector(".create-post-bar");
  if (bar) bar.style.display = "none";
  const postForm = document.getElementById("postForm");
  if (postForm) postForm.style.display = "none";

  const feed = document.getElementById("postList");
  if (feed) {
    const notice = document.createElement("div");
    notice.className = "blocked-banner";
    notice.innerHTML = "🚫 Your access has been restricted by a moderator. You can read posts but cannot post.";
    feed.parentNode.insertBefore(notice, feed);
  }
}

function applyBranding() {
  const s = subredditData;
  document.title = `r/${s.name} — IIT Mandi Campus`;
  document.getElementById("navSubLabel").textContent = `r/${s.name}`;
  document.getElementById("subredditBanner").style.background = s.color;
  document.getElementById("subredditIcon").textContent = s.icon;
  document.getElementById("subredditTitle").textContent = `r/${s.name}`;
  document.getElementById("subredditDesc").textContent = s.description;
  document.getElementById("memberCount").textContent = (s.memberCount || 0).toLocaleString();
  document.getElementById("memberCountSidebar").textContent = (s.memberCount || 0).toLocaleString();
  document.getElementById("flairInput").placeholder = `Flair (e.g. Question, ${s.name}, Meme)`;
  document.getElementById("createPlaceholder").placeholder = `Create a post in r/${s.name}…`;

  const myNick = getMyNickname();
  const label = document.getElementById("postingAsLabel");
  if (label) label.textContent = `Posting as ${myNick}`;

  // Navbar nickname chip
  updateNicknameDisplay();

  const joined = JSON.parse(localStorage.getItem("joinedSubs") || "[]");
  const btn = document.getElementById("joinBtn");
  const hasJoined = joined.includes(subredditId);
  if (hasJoined) { btn.textContent = "Joined"; btn.classList.add("joined"); }

  // Show/hide post creation UI based on membership
  const createBar = document.getElementById("createPostWrapper") || document.querySelector(".create-post-bar");
  const fab       = document.getElementById("fabBtn");
  if (!hasJoined) {
    if (createBar) { createBar.style.opacity = "0.45"; createBar.style.pointerEvents = "none"; createBar.title = "Join this community to post"; }
    if (fab) { fab.style.display = "none"; }
    const label = document.getElementById("postingAsLabel");
    if (label) label.textContent = "Join to post";
    const ph = document.getElementById("createPlaceholder");
    if (ph) ph.placeholder = "Join this community to post…";
  }

  if (isBlocked) showBlockedNotice();
}

function updateNicknameDisplay() {
  const myNick = getMyNickname();
  const navEl = document.getElementById("navNickname");
  if (navEl) navEl.textContent = myNick;
  const sidebarEl = document.getElementById("sidebarNicknameDisplay");
  if (sidebarEl) sidebarEl.textContent = myNick;
  const profileLink = document.getElementById("sidebarProfileLink");
  if (profileLink) profileLink.href = `profile.html?nick=${encodeURIComponent(myNick)}`;
  const label = document.getElementById("postingAsLabel");
  if (label) label.textContent = `Posting as ${myNick}`;
}

function renderSidebar() {
  const s = subredditData;

  const weekAgo = Date.now() / 1000 - 7 * 86400;
  const postsThisWeek = allPosts.filter(p => (p.createdAt?.seconds || 0) > weekAgo).length;
  const ageMs = s.createdAt ? Date.now() - s.createdAt.seconds * 1000 : 0;
  const ageDays = Math.floor(ageMs / 86400000);
  const ageLabel = ageDays < 1 ? "Created today" : ageDays < 30 ? `${ageDays}d old` : `${Math.floor(ageDays / 30)}mo old`;

  document.getElementById("sidebarAbout").innerHTML = `
    <h3 class="sidebar-title">About r/${escapeHtml(s.name)}</h3>
    <p class="sidebar-desc">${escapeHtml(s.description)}</p>
    <div class="sidebar-meta">
      ${s.isDefault ? "⚡ Default community" : "🌱 Student-created community"}
      ${s.createdAt ? ` · 📅 ${ageLabel}` : ""}
    </div>
    ${postsThisWeek > 0 ? `<div class="sidebar-meta" style="margin-top:4px">📊 ${postsThisWeek} post${postsThisWeek !== 1 ? "s" : ""} this week</div>` : ""}
    <button class="btn-ghost full-width" id="muteCommunityBtn" style="margin-top:10px" onclick="toggleMuteCommunity()"></button>
  `;
  updateMuteCommunityBtn();

  if (s.rules && s.rules.length) {
    const rc = document.getElementById("rulesCard");
    rc.style.display = "block";
    document.getElementById("sidebarRules").innerHTML = `
      <h4 class="sidebar-section-title">📋 Rules</h4>
      <ol class="rules-list">${s.rules.map(r => `<li>${escapeHtml(r)}</li>`).join("")}</ol>
    `;
  }

  renderModPanel();
}

function renderModPanel() {
  const panel = document.getElementById("modPanel");
  const mobileBtn = document.getElementById("modLoginMobile");

  if (isMod) {
    panel.innerHTML = `
      <h4 class="sidebar-section-title">👑 Mod Panel</h4>
      <p style="margin-bottom:10px;font-size:12px;color:var(--text3)">You are the moderator of r/${escapeHtml(subredditData.name)}</p>
      <button class="btn-ghost full-width" onclick="editDescription()" style="margin-bottom:6px">✏️ Edit Description</button>
      <button class="btn-ghost full-width" onclick="editRules()">📋 Edit Rules</button>
    `;
    if (mobileBtn) mobileBtn.style.display = "none";
  } else if (isAdmin) {
    panel.innerHTML = `
      <h4 class="sidebar-section-title">👑 Admin Panel</h4>
      <p style="margin-bottom:10px;font-size:12px;color:#FF4500">Site admin mode active</p>
    `;
    if (mobileBtn) mobileBtn.style.display = "none";
  } else {
    panel.innerHTML = `
      <h4 class="sidebar-section-title">🛡️ Moderation</h4>
      <button class="btn-ghost full-width" onclick="loginMod()">Login as Mod</button>
    `;
    // Mobile button stays visible — already shown via CSS
  }
}

/* ── PER-COMMUNITY NOTIFICATION MUTE ── */
function getNotifPrefsLocal() {
  try { return JSON.parse(localStorage.getItem("notif_prefs") || "{}"); }
  catch { return {}; }
}

function isCommunityMuted() {
  return (getNotifPrefsLocal().mutedCommunities || []).includes(subSlug);
}

function updateMuteCommunityBtn() {
  const btn = document.getElementById("muteCommunityBtn");
  if (!btn) return;
  btn.textContent = isCommunityMuted() ? "🔔 Unmute notifications" : "🔕 Mute notifications";
  btn.title = isCommunityMuted()
    ? "Get reply notifications from this community again"
    : "Stop reply notifications from this community";
}

window.toggleMuteCommunity = function() {
  const prefs = getNotifPrefsLocal();
  const muted = prefs.mutedCommunities || [];
  if (muted.includes(subSlug)) {
    prefs.mutedCommunities = muted.filter(s => s !== subSlug);
    showToast(`🔔 r/${subredditData?.name || subSlug} unmuted.`);
  } else {
    prefs.mutedCommunities = [...muted, subSlug];
    showToast(`🔕 r/${subredditData?.name || subSlug} muted — no more reply notifications from here.`);
  }
  localStorage.setItem("notif_prefs", JSON.stringify(prefs));
  updateMuteCommunityBtn();
};

/* ── JOIN ── */
window.toggleJoinSub = function() {
  const joined     = JSON.parse(localStorage.getItem("joinedSubs")     || "[]");
  const joinedSlugs = JSON.parse(localStorage.getItem("joinedSubSlugs") || "[]");
  const btn = document.getElementById("joinBtn");
  const idx = joined.indexOf(subredditId);
  if (idx === -1) {
    joined.push(subredditId);
    if (!joinedSlugs.includes(subSlug)) joinedSlugs.push(subSlug);
    btn.textContent = "Joined";
    btn.classList.add("joined");
    showToast(`Joined r/${subredditData.name}! ⭐`);
    // Increment memberCount in Firestore
    updateDoc(doc(db, "subreddits", subredditId), { memberCount: increment(1) })
      .then(() => {
        const el = document.getElementById("memberCount");
        const el2 = document.getElementById("memberCountSidebar");
        const cur = parseInt(el?.textContent?.replace(/,/g, "") || "0");
        if (el)  el.textContent  = (cur + 1).toLocaleString();
        if (el2) el2.textContent = (cur + 1).toLocaleString();
      }).catch(() => {});
    // Restore post creation UI
    const createBar = document.querySelector(".create-post-bar");
    const fab = document.getElementById("fabBtn");
    if (createBar) { createBar.style.opacity = ""; createBar.style.pointerEvents = ""; createBar.title = ""; }
    if (fab) { fab.style.display = ""; }
    const label = document.getElementById("postingAsLabel");
    if (label) label.textContent = `Posting as ${getMyNickname()}`;
    const ph = document.getElementById("createPlaceholder");
    if (ph) ph.placeholder = `Create a post in r/${subredditData.name}…`;
  } else {
    joined.splice(idx, 1);
    const si = joinedSlugs.indexOf(subSlug);
    if (si !== -1) joinedSlugs.splice(si, 1);
    btn.textContent = "Join";
    btn.classList.remove("joined");
    // Decrement memberCount in Firestore
    updateDoc(doc(db, "subreddits", subredditId), { memberCount: increment(-1) })
      .then(() => {
        const el = document.getElementById("memberCount");
        const el2 = document.getElementById("memberCountSidebar");
        const cur = parseInt(el?.textContent?.replace(/,/g, "") || "1");
        if (el)  el.textContent  = Math.max(0, cur - 1).toLocaleString();
        if (el2) el2.textContent = Math.max(0, cur - 1).toLocaleString();
      }).catch(() => {});
    // Disable post creation UI
    const createBar = document.querySelector(".create-post-bar");
    const fab = document.getElementById("fabBtn");
    if (createBar) { createBar.style.opacity = "0.45"; createBar.style.pointerEvents = "none"; createBar.title = "Join this community to post"; }
    if (fab) { fab.style.display = "none"; }
    const label = document.getElementById("postingAsLabel");
    if (label) label.textContent = "Join to post";
  }
  localStorage.setItem("joinedSubs",     JSON.stringify(joined));
  localStorage.setItem("joinedSubSlugs", JSON.stringify(joinedSlugs));
  // Bust subs cache so home page shows updated count
  sessionStorage.removeItem("iitmandi_subs_v1");
};

/* ── MOD LOGIN (P1.2 — modal instead of prompt, supports co-mod password) ── */
function showModLoginModal(name) {
  let overlay = document.getElementById("modLoginModal");
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.id = "modLoginModal";
    overlay.className = "modal-overlay";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.innerHTML = `
      <div class="modal" style="max-width:400px" onclick="event.stopPropagation()">
        <div class="modal-header">
          <h2 id="modLoginTitle">🛡️ Moderator Login</h2>
          <button type="button" class="modal-close" aria-label="Close dialog" id="modLoginClose">✕</button>
        </div>
        <div class="modal-body" style="gap:10px">
          <label for="modLoginPwInput">Mod or co-mod password for <strong id="modLoginSubName"></strong></label>
          <input id="modLoginPwInput" type="password" class="form-input" autocomplete="current-password" placeholder="Enter password" />
          <p style="font-size:12px;color:var(--text3)">Lost it? Mod passwords can't be recovered. Try the co-mod password if your community has one.</p>
        </div>
        <div class="modal-footer">
          <button class="btn-ghost" id="modLoginCancel">Cancel</button>
          <button class="btn-primary" id="modLoginSubmit">Sign in</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    overlay.addEventListener("click", e => { if (e.target === overlay) overlay.style.display = "none"; });
  }
  overlay.style.display = "flex";
  document.getElementById("modLoginSubName").textContent = "r/" + name;
  const input = document.getElementById("modLoginPwInput");
  input.value = "";
  setTimeout(() => input.focus(), 30);

  const close = () => { overlay.style.display = "none"; };
  document.getElementById("modLoginClose").onclick = close;
  document.getElementById("modLoginCancel").onclick = close;

  const submit = async () => {
    const pass = input.value.trim();
    if (!pass) { showToast("Enter the password.", "error"); return; }
    const btn = document.getElementById("modLoginSubmit");
    btn.disabled = true; btn.textContent = "Checking…";
    try {
      const hash = await hashPassword(pass);
      const matchesMain = hash === subredditData.modPasswordHash;
      const matchesCoMod = subredditData.coModPasswordHash && hash === subredditData.coModPasswordHash;
      if (matchesMain || matchesCoMod) {
        isMod = true;
        // Persist the matched hash so the mod session sticks
        await setModSession(subSlug, matchesMain ? subredditData.modPasswordHash : subredditData.coModPasswordHash);
        close();
        showToast(matchesCoMod ? "👑 Co-mod access granted!" : "👑 Mod access granted!");
        renderModPanel();
        render();
      } else {
        showToast("Wrong password.", "error");
      }
    } finally {
      btn.disabled = false; btn.textContent = "Sign in";
    }
  };
  document.getElementById("modLoginSubmit").onclick = submit;
  input.onkeydown = e => {
    if (e.key === "Enter") { e.preventDefault(); submit(); }
    if (e.key === "Escape") { e.preventDefault(); close(); }
  };
}

window.loginMod = function() {
  showModLoginModal(subredditData.name);
};

window.editDescription = async function() {
  const newDesc = prompt("New description:", subredditData.description);
  if (!newDesc || newDesc.trim() === subredditData.description) return;
  const trimmed = newDesc.trim().slice(0, 500);
  if (containsNSFW(trimmed)) { showToast("⚠️ Description contains inappropriate language.", "error"); return; }
  await updateDoc(doc(db, "subreddits", subredditId), { description: trimmed });
  subredditData.description = trimmed;
  document.getElementById("subredditDesc").textContent = trimmed;
  document.getElementById("sidebarAbout").querySelector(".sidebar-desc").textContent = trimmed;
  showToast("Description updated!");
};

window.editRules = async function() {
  const current = (subredditData.rules || []).join("\n");
  const input = prompt("Enter rules (one per line, max 5):", current);
  if (input === null) return;
  const newRules = input.split("\n").map(r => r.trim()).filter(Boolean).slice(0, 5);
  for (const r of newRules) {
    if (containsNSFW(r)) { showToast("⚠️ A rule contains inappropriate language.", "error"); return; }
  }
  await updateDoc(doc(db, "subreddits", subredditId), { rules: newRules });
  subredditData.rules = newRules;
  document.getElementById("sidebarRules").innerHTML = `
    <h4 class="sidebar-section-title">📋 Rules</h4>
    <ol class="rules-list">${newRules.map(r => `<li>${escapeHtml(r)}</li>`).join("")}</ol>
  `;
  showToast("Rules updated!");
};

/* ── POSTS LISTENER ── */
function startPostListener() {
  let retried = false;
  const firstPageQuery = query(
    collection(db, "subreddits", subredditId, "posts"),
    orderBy("createdAt", "desc"),
    limit(PAGE_SIZE)
  );
  function listen(q) {
    onSnapshot(q,
      snap => {
        // The realtime listener only watches the newest PAGE_SIZE posts. Track the
        // first-page cursor only on the FIRST snapshot — once the user paginates,
        // the cursor + _allLoaded are owned by fetchMorePosts().
        if (_firstSnap) {
          _lastPostCursor = snap.docs[snap.docs.length - 1] || null;
          _lastPostCreatedAt = _lastPostCursor?.data()?.createdAt || null;
          _allLoaded = snap.size < PAGE_SIZE;
          _firstSnap = false;
        }
        const incoming = [];
        snap.forEach(d => incoming.push({ ...d.data(), id: d.id }));

        // Detect genuinely new posts (ids we haven't seen) for the "new posts" banner.
        const prevIds = new Set(allPosts.map(p => p.id));
        const newOnes = incoming.filter(p => !prevIds.has(p.id));

        if (lastKnownCount > 0 && newOnes.length > 0 && window.scrollY > 300 && currentPage === 1) {
          // Defer the merge so we don't yank the page out from under the reader.
          pendingPosts = mergePosts(allPosts, incoming);
          const banner = document.getElementById("newPostsBanner");
          if (banner) {
            banner.textContent = `↑ ${newOnes.length} new post${newOnes.length > 1 ? "s" : ""} — click to see`;
            banner.style.display = "block";
          }
        } else {
          // Merge (don't replace) so already-loaded pages survive live updates.
          allPosts = mergePosts(allPosts, incoming);
          lastKnownCount = allPosts.length;
          pendingPosts = null;
          render();
        }
      },
      async err => {
        console.error("Posts listener error:", err);
        if (!retried) {
          retried = true;
          try {
            const retrySnap = await getDocs(firstPageQuery);
            _lastPostCursor = retrySnap.docs[retrySnap.docs.length - 1] || null;
            _lastPostCreatedAt = _lastPostCursor?.data()?.createdAt || null;
            _allLoaded = retrySnap.size < PAGE_SIZE;
            _firstSnap = false;
            const incoming = [];
            retrySnap.forEach(d => incoming.push({ ...d.data(), id: d.id }));
            allPosts = mergePosts(allPosts, incoming);
            lastKnownCount = allPosts.length;
            pendingPosts = null;
            render();
          } catch (retryErr) {
            console.error("Posts fallback error:", retryErr);
            showToast("Posts are temporarily unavailable while the Firestore index is building.", "error");
          }
        }
      }
    );
  }
  listen(firstPageQuery);
}

window.dismissNewPostsBanner = function() {
  if (pendingPosts) {
    allPosts = pendingPosts;
    lastKnownCount = allPosts.length;
    pendingPosts = null;
    currentPage = 1;
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  const banner = document.getElementById("newPostsBanner");
  if (banner) banner.style.display = "none";
};

/* ── SEARCH ── */
window.updateSearch = function(val) {
  searchQuery = val.trim().toLowerCase();
  currentPage = 1;
  const clearBtn = document.getElementById("postSearchClear");
  if (clearBtn) clearBtn.style.display = val ? "block" : "none";
  render();
};

/* ── FILTER ── */
window.setFilter = function(type) {
  currentFilter = type;
  currentPage = 1;
  document.querySelectorAll(".filter-btn").forEach(b => b.classList.remove("active"));
  document.getElementById("filter-" + type)?.classList.add("active");
  render();
};

/* ── FLAIR FILTER ── */
window.filterByFlair = function(flair) {
  activeFlairFilter = flair;
  currentPage = 1;
  const bar = document.getElementById("flairFilterBar");
  const label = document.getElementById("flairFilterLabel");
  if (bar && label) {
    label.textContent = flair;
    bar.style.display = "flex";
  }
  render();
};

window.clearFlairFilter = function() {
  activeFlairFilter = "";
  currentPage = 1;
  const bar = document.getElementById("flairFilterBar");
  if (bar) bar.style.display = "none";
  render();
};

function filtersActive() { return !!searchQuery || !!activeFlairFilter; }

/* ── CHAR COUNTER ── */
window.updateCharCount = function(textarea) {
  const counter = document.getElementById("charCounter");
  if (!counter) return;
  const len = textarea.value.length;
  counter.textContent = `${len} / 400`;
  counter.className = "char-counter" + (len >= 400 ? " danger" : len >= 350 ? " warn" : "");
};

/* ── JOIN CHECK ── */
function isJoined() {
  const joined = JSON.parse(localStorage.getItem("joinedSubs") || "[]");
  return joined.includes(subredditId);
}

/* ── RATE LIMIT HELPERS ── */
const COOLDOWNS = { post: 8000, comment: 3000, vote: 1000, award: 2000 };
function checkCooldown(action) {
  const key = `cd_${action}`;
  const last = parseInt(localStorage.getItem(key) || "0", 10);
  const now = Date.now();
  if (now - last < COOLDOWNS[action]) {
    const wait = Math.ceil((COOLDOWNS[action] - (now - last)) / 1000);
    showToast(`⏳ Slow down! Wait ${wait}s before ${action === "post" ? "posting" : action + "ing"} again.`, "error");
    return false;
  }
  localStorage.setItem(key, now.toString());
  return true;
}

/* ── ADD POST ── */
window.addPost = async function() {
  if (isBlocked) { showToast("You are restricted from posting.", "error"); return; }
  if (!isJoined()) { showToast("Join this community first to post.", "error"); return; }
  if (!checkCooldown("post")) return;
  if (!checkDailyLimit("post")) return;

  const flair   = document.getElementById("flairInput").value.trim();
  const message = document.getElementById("messageInput").value.trim();
  const imgFile = _croppedBlob ?? (document.getElementById("imgPicker")?.files?.[0] ?? null);

  if (!message && !imgFile) {
    showToast("Write something or add a photo.", "error");
    return;
  }

  if (message && containsNSFW(message)) {
    showToast("⚠️ Your post contains inappropriate language. Please keep it clean!", "error");
    return;
  }
  if (flair && containsNSFW(flair)) {
    showToast("⚠️ Flair contains inappropriate language.", "error");
    return;
  }

  const btn = document.querySelector("#postForm .btn-primary");
  btn.disabled = true;
  btn.textContent = "Posting…";

  const myNick = getMyNickname();

  try {
    // Upload image first if present; generate a temporary ID to use as storage path
    let imageUrl = null;
    if (imgFile) {
      btn.textContent = "Uploading image…";
      const tempId = crypto.randomUUID();
      imageUrl = await compressAndUpload(imgFile, subredditId, tempId, subSlug === "lumiere");
    }

    const postData = {
      flair: flair || subredditData.name,
      message: message || "",
      from: myNick,
      authorId: deviceId,
      likes: 0,
      likedBy: [],
      dislikedBy: [],
      awards: {},
      awardedBy: [],
      commentCount: 0,
      createdAt: serverTimestamp(),
      pinned: false,
      subredditSlug: subSlug,
      subredditName: subredditData.name
    };
    if (imageUrl) postData.imageUrl = imageUrl;

    const postRef = doc(collection(db, "subreddits", subredditId, "posts"));
    await setDoc(postRef, postData);
    syncFeedPostSummary(buildFeedPostSummary({
      postId: postRef.id,
      subredditId,
      subredditSlug: subSlug,
      subredditName: subredditData.name,
      subColor: subredditData.color,
      subIcon: subredditData.icon,
      postData
    })).catch(() => {});
    // Update lastPostAt on the subreddit so home page can show new-posts dot
    updateDoc(doc(db, "subreddits", subredditId), { lastPostAt: serverTimestamp() }).catch(() => {});

    document.getElementById("flairInput").value = "";
    document.getElementById("messageInput").value = "";
    document.getElementById("charCounter").textContent = "0 / 400";
    document.getElementById("charCounter").className = "char-counter";
    removePostImage();
    document.getElementById("postForm").style.display = "none";
    showToast("Posted! 🎉");
    trackEvent("posts").catch(() => {});
  } catch (err) {
    showToast(err.message || "Post failed. Please try again.", "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "Post";
  }
};

/* ── IMAGE CROP MODAL ─────────────────────────────────────────────────── */
let _cropImg  = null;   // HTMLImageElement being cropped
let _cropBox  = null;   // { x, y, w, h } in canvas display pixels
let _cropDrag = null;   // drag state
let _croppedBlob = null; // final cropped Blob passed to upload

const _HANDLE_R = 9;   // corner handle hit radius in px
const _MIN_CROP = 30;  // minimum crop side length in px

window.previewPostImage = function(input) {
  const file = input.files?.[0];
  if (!file) return;
  if (!["image/jpeg","image/png","image/gif","image/webp"].includes(file.type)) {
    showToast("Only JPEG, PNG, GIF or WebP allowed.", "error"); return;
  }
  if (file.size > 5 * 1024 * 1024) {
    showToast("Max file size is 5 MB.", "error"); return;
  }
  if (file.type === "image/gif") {
    // GIFs can't be cropped (animation); use as-is
    _croppedBlob = file;
    const wrap = document.getElementById("imgPreviewWrap");
    const img  = document.getElementById("imgPreview");
    if (img.src.startsWith("blob:")) URL.revokeObjectURL(img.src);
    img.src = URL.createObjectURL(file);
    wrap.style.display = "flex";
    return;
  }
  _openCropModal(file);
};

function _openCropModal(file) {
  _croppedBlob = null;
  const canvas = document.getElementById("cropCanvas");
  const ctx    = canvas.getContext("2d");
  const imgEl  = new Image();
  _cropImg = imgEl;

  const blobUrl = URL.createObjectURL(file);
  imgEl.onload = () => {
    URL.revokeObjectURL(blobUrl);
    const maxW = Math.min(520, window.innerWidth - 64);
    const maxH = 420;
    let dw = imgEl.naturalWidth, dh = imgEl.naturalHeight;
    const r = Math.min(maxW / dw, maxH / dh, 1);
    dw = Math.floor(dw * r); dh = Math.floor(dh * r);
    canvas.width = dw; canvas.height = dh;
    canvas.style.width = dw + "px"; canvas.style.height = dh + "px";
    _cropBox = { x: 0, y: 0, w: dw, h: dh };
    _drawCrop(canvas, ctx);
    document.getElementById("cropModal").style.display = "flex";
  };
  imgEl.src = blobUrl;

  // Mouse
  canvas.onmousedown  = e => _cropDown(e.offsetX, e.offsetY, canvas, ctx);
  canvas.onmousemove  = e => _cropMove(e.offsetX, e.offsetY, canvas, ctx);
  canvas.onmouseup    = () => { _cropDrag = null; };
  canvas.onmouseleave = () => { _cropDrag = null; };
  // Touch
  const rect = () => canvas.getBoundingClientRect();
  canvas.ontouchstart = e => { e.preventDefault(); const t = e.touches[0], rc = rect(); _cropDown(t.clientX - rc.left, t.clientY - rc.top, canvas, ctx); };
  canvas.ontouchmove  = e => { e.preventDefault(); const t = e.touches[0], rc = rect(); _cropMove(t.clientX - rc.left, t.clientY - rc.top, canvas, ctx); };
  canvas.ontouchend   = () => { _cropDrag = null; };
}

function _drawCrop(canvas, ctx) {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(_cropImg, 0, 0, canvas.width, canvas.height);
  const { x, y, w, h } = _cropBox;
  // Dim outside
  ctx.fillStyle = "rgba(0,0,0,0.55)";
  ctx.fillRect(0, 0, canvas.width, y);
  ctx.fillRect(0, y + h, canvas.width, canvas.height - y - h);
  ctx.fillRect(0, y, x, h);
  ctx.fillRect(x + w, y, canvas.width - x - w, h);
  // Border
  ctx.strokeStyle = "#fff"; ctx.lineWidth = 2;
  ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
  // Rule-of-thirds
  ctx.strokeStyle = "rgba(255,255,255,0.3)"; ctx.lineWidth = 1;
  for (let i = 1; i < 3; i++) {
    ctx.beginPath(); ctx.moveTo(x + w*i/3, y); ctx.lineTo(x + w*i/3, y+h); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x, y+h*i/3);   ctx.lineTo(x+w, y+h*i/3); ctx.stroke();
  }
  // Corner handles
  ctx.fillStyle = "#fff";
  [[x,y],[x+w,y],[x,y+h],[x+w,y+h]].forEach(([cx,cy]) => {
    ctx.fillRect(cx - _HANDLE_R, cy - _HANDLE_R, _HANDLE_R*2, _HANDLE_R*2);
  });
}

function _getHandle(px, py) {
  const { x, y, w, h } = _cropBox;
  const corners = [["tl",x,y],["tr",x+w,y],["bl",x,y+h],["br",x+w,y+h]];
  for (const [name,cx,cy] of corners) {
    if (Math.abs(px-cx) <= _HANDLE_R+4 && Math.abs(py-cy) <= _HANDLE_R+4) return name;
  }
  return null;
}

function _clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

function _cropDown(px, py, canvas, ctx) {
  const handle = _getHandle(px, py);
  const { x, y, w, h } = _cropBox;
  const inBox = px >= x && px <= x+w && py >= y && py <= y+h;
  if (handle) {
    _cropDrag = { type: handle, startX: px, startY: py, startBox: { ..._cropBox } };
  } else if (inBox) {
    _cropDrag = { type: "move", startX: px, startY: py, startBox: { ..._cropBox } };
  } else {
    _cropDrag = { type: "new", startX: px, startY: py };
    _cropBox = { x: px, y: py, w: 0, h: 0 };
  }
}

function _cropMove(px, py, canvas, ctx) {
  if (!_cropDrag) return;
  px = _clamp(px, 0, canvas.width); py = _clamp(py, 0, canvas.height);
  const dx = px - _cropDrag.startX, dy = py - _cropDrag.startY;
  const sb = _cropDrag.startBox;
  const cw = canvas.width, ch = canvas.height;

  if (_cropDrag.type === "new") {
    _cropBox = { x: Math.min(_cropDrag.startX, px), y: Math.min(_cropDrag.startY, py),
                 w: Math.abs(px - _cropDrag.startX), h: Math.abs(py - _cropDrag.startY) };
  } else if (_cropDrag.type === "move") {
    _cropBox.x = _clamp(sb.x + dx, 0, cw - sb.w);
    _cropBox.y = _clamp(sb.y + dy, 0, ch - sb.h);
  } else if (_cropDrag.type === "tl") {
    const nx = _clamp(sb.x + dx, 0, sb.x + sb.w - _MIN_CROP);
    const ny = _clamp(sb.y + dy, 0, sb.y + sb.h - _MIN_CROP);
    _cropBox = { x: nx, y: ny, w: sb.x + sb.w - nx, h: sb.y + sb.h - ny };
  } else if (_cropDrag.type === "tr") {
    const ny = _clamp(sb.y + dy, 0, sb.y + sb.h - _MIN_CROP);
    _cropBox = { x: sb.x, y: ny, w: _clamp(sb.w + dx, _MIN_CROP, cw - sb.x), h: sb.y + sb.h - ny };
  } else if (_cropDrag.type === "bl") {
    const nx = _clamp(sb.x + dx, 0, sb.x + sb.w - _MIN_CROP);
    _cropBox = { x: nx, y: sb.y, w: sb.x + sb.w - nx, h: _clamp(sb.h + dy, _MIN_CROP, ch - sb.y) };
  } else if (_cropDrag.type === "br") {
    _cropBox = { x: sb.x, y: sb.y, w: _clamp(sb.w + dx, _MIN_CROP, cw - sb.x), h: _clamp(sb.h + dy, _MIN_CROP, ch - sb.y) };
  }
  _drawCrop(canvas, ctx);
}

window.closeCropModal = function() {
  document.getElementById("cropModal").style.display = "none";
  const input = document.getElementById("imgPicker");
  if (input) input.value = "";
  _cropImg = null; _cropBox = null; _cropDrag = null; _croppedBlob = null;
};

window.resetCrop = function() {
  const canvas = document.getElementById("cropCanvas");
  _cropBox = { x: 0, y: 0, w: canvas.width, h: canvas.height };
  _drawCrop(canvas, canvas.getContext("2d"));
};

window.confirmCrop = function() {
  if (!_cropImg || !_cropBox || _cropBox.w < _MIN_CROP || _cropBox.h < _MIN_CROP) {
    showToast("Drag to select a crop area first.", "error"); return;
  }
  const canvas = document.getElementById("cropCanvas");
  const scale = _cropImg.naturalWidth / canvas.width; // natural-to-display ratio
  const srcX = _cropBox.x * scale, srcY = _cropBox.y * scale;
  const srcW = _cropBox.w * scale, srcH = _cropBox.h * scale;
  const out = document.createElement("canvas");
  out.width = srcW; out.height = srcH;
  out.getContext("2d").drawImage(_cropImg, srcX, srcY, srcW, srcH, 0, 0, srcW, srcH);
  out.toBlob(blob => {
    if (!blob) { showToast("Crop failed — try again.", "error"); return; }
    _croppedBlob = blob;
    const wrap = document.getElementById("imgPreviewWrap");
    const img  = document.getElementById("imgPreview");
    if (img.src.startsWith("blob:")) URL.revokeObjectURL(img.src);
    img.src = URL.createObjectURL(blob);
    wrap.style.display = "flex";
    document.getElementById("cropModal").style.display = "none";
  }, "image/jpeg", 0.92);
};

window.removePostImage = function() {
  const input = document.getElementById("imgPicker");
  const wrap  = document.getElementById("imgPreviewWrap");
  const img   = document.getElementById("imgPreview");
  if (input) input.value = "";
  if (img && img.src.startsWith("blob:")) URL.revokeObjectURL(img.src);
  if (img) img.src = "";
  if (wrap) wrap.style.display = "none";
  _croppedBlob = null;
};

/* ── CLIPBOARD PASTE IMAGE ── */
document.addEventListener("paste", (e) => {
  const postForm = document.getElementById("postForm");
  if (!postForm || postForm.style.display === "none") return;
  const items = e.clipboardData?.items;
  if (!items) return;
  for (const item of items) {
    if (item.type.startsWith("image/")) {
      e.preventDefault();
      const file = item.getAsFile();
      if (!file) return;
      if (file.size > 10 * 1024 * 1024) { showToast("Pasted image is too large (max 10 MB).", "error"); return; }
      if (file.type === "image/gif") {
        _croppedBlob = file;
        const wrap = document.getElementById("imgPreviewWrap");
        const img  = document.getElementById("imgPreview");
        if (img.src.startsWith("blob:")) URL.revokeObjectURL(img.src);
        img.src = URL.createObjectURL(file);
        wrap.style.display = "flex";
      } else {
        _openCropModal(file);
      }
      showToast("Image pasted! Crop or post it.");
      return;
    }
  }
});

/* ── POST FORM EMOJI/GIF PICKER ── */
document.addEventListener("DOMContentLoaded", () => {
  const btn = document.getElementById("postFormPickerBtn");
  if (!btn) return;
  const input = document.getElementById("messageInput");

  /* Auto-grow textarea as user types */
  input.addEventListener("input", () => {
    input.style.height = "auto";
    input.style.height = Math.min(input.scrollHeight, 200) + "px";
  });

  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    openPicker(input, (val) => {
      if (val.startsWith("[GIF]") || val.startsWith("[STICKER]")) {
        input.value = val;
      } else {
        input.value += val;
      }
      input.focus();
      const counter = document.getElementById("charCounter");
      if (counter) counter.textContent = `${input.value.length} / 400`;
    });
  });
});

/* ── ENTER TO SUBMIT COMMENT ── */
document.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || e.shiftKey) return;
  const el = e.target;
  if (el.id && el.id.startsWith("replyInput-")) {
    e.preventDefault();
    const postId = el.id.replace("replyInput-", "");
    window.addReply(postId);
  }
});

/* ── IMAGE LIGHTBOX ── */
window.openLightbox = function(src) {
  const lb  = document.getElementById("imgLightbox");
  const img = document.getElementById("imgLightboxImg");
  if (!lb || !img) return;
  img.src = src;
  lb.style.display = "flex";
};

/* ── COMMENT LIKE ── */
window.likeComment = async function(postId, commentId, btn) {
  const ref = doc(db, "subreddits", subredditId, "posts", postId, "comments", commentId);
  const key = `liked_c_${commentId}`;
  const liked = !!localStorage.getItem(key);
  try {
    if (liked) {
      await updateDoc(ref, { likes: increment(-1), likedBy: arrayRemove(deviceId) });
      localStorage.removeItem(key);
      btn.classList.remove("c-liked");
      btn.textContent = `👍 ${Math.max(0, parseInt(btn.dataset.likes || "0") - 1)}`;
      btn.dataset.likes = Math.max(0, parseInt(btn.dataset.likes || "0") - 1);
    } else {
      await updateDoc(ref, { likes: increment(1), likedBy: arrayUnion(deviceId) });
      localStorage.setItem(key, "1");
      btn.classList.add("c-liked");
      btn.textContent = `👍 ${parseInt(btn.dataset.likes || "0") + 1}`;
      btn.dataset.likes = parseInt(btn.dataset.likes || "0") + 1;
    }
  } catch (_) {}
};

window.toggleReaction = async function(postId, commentId, emoji, btn) {
  const ref = doc(db, "subreddits", subredditId, "posts", postId, "comments", commentId);
  const key = `reaction_${commentId}_${emoji}`;
  const reacted = !!localStorage.getItem(key);
  try {
    const field = `reactions.${emoji}`;
    if (reacted) {
      await updateDoc(ref, { [field]: arrayRemove(deviceId) });
      localStorage.removeItem(key);
      btn.classList.remove("reacted");
    } else {
      await updateDoc(ref, { [field]: arrayUnion(deviceId) });
      localStorage.setItem(key, "1");
      btn.classList.add("reacted");
    }
    const countMatch = btn.textContent.match(/\d+/);
    const oldCount = countMatch ? parseInt(countMatch[0]) : 0;
    const newCount = reacted ? Math.max(0, oldCount - 1) : oldCount + 1;
    btn.textContent = emoji + (newCount > 0 ? " " + newCount : "");
  } catch (_) {}
};

/* ── VOTE ── */
window.upvote = async function(id) {
  if (!checkCooldown("vote")) return;
  const post = allPosts.find(p => p.id === id);
  if (!post) return;
  const liked = (post.likedBy || []).includes(deviceId);
  if (liked) return;
  const disliked = (post.dislikedBy || []).includes(deviceId);
  const ref = doc(db, "subreddits", subredditId, "posts", id);
  if (disliked) {
    await updateDoc(ref, { likes: increment(2), likedBy: arrayUnion(deviceId), dislikedBy: arrayRemove(deviceId) });
    syncFeedPostPatch(id, { likes: increment(2) }).catch(() => {});
  } else {
    await updateDoc(ref, { likes: increment(1), likedBy: arrayUnion(deviceId) });
    syncFeedPostPatch(id, { likes: increment(1) }).catch(() => {});
  }
};

window.downvote = async function(id) {
  if (!checkCooldown("vote")) return;
  const post = allPosts.find(p => p.id === id);
  if (!post) return;
  const disliked = (post.dislikedBy || []).includes(deviceId);
  if (disliked) return;
  const liked = (post.likedBy || []).includes(deviceId);
  const ref = doc(db, "subreddits", subredditId, "posts", id);
  if (liked) {
    await updateDoc(ref, { likes: increment(-2), dislikedBy: arrayUnion(deviceId), likedBy: arrayRemove(deviceId) });
    syncFeedPostPatch(id, { likes: increment(-2) }).catch(() => {});
  } else {
    await updateDoc(ref, { likes: increment(-1), dislikedBy: arrayUnion(deviceId) });
    syncFeedPostPatch(id, { likes: increment(-1) }).catch(() => {});
  }
};

/* ── AWARDS ── */
window.giveAward = async function(postId, awardKey) {
  if (!checkCooldown("award")) return;
  const post = allPosts.find(p => p.id === postId);
  if (!post) return;
  const compoundKey = `${deviceId}_${awardKey}`;
  if ((post.awardedBy || []).includes(compoundKey)) {
    showToast("Already gave this reaction!", "error");
    return;
  }
  const ref = doc(db, "subreddits", subredditId, "posts", postId);
  await updateDoc(ref, {
    [`awards.${awardKey}`]: increment(1),
    awardedBy: arrayUnion(compoundKey)
  });
  const award = AWARDS.find(a => a.key === awardKey);
  showToast(`${award?.emoji} ${award?.label} reaction given!`);
};

/* ── BOOKMARKS ── */
window.toggleBookmark = function(postId, btn) {
  const bookmarks = JSON.parse(localStorage.getItem("bookmarks") || "[]");
  const savedPosts = JSON.parse(localStorage.getItem("savedPosts") || "[]");
  const idx = bookmarks.indexOf(postId);
  if (idx === -1) {
    bookmarks.push(postId);
    // Enrich saved data for profile page
    const post = allPosts.find(p => p.id === postId);
    if (post) {
      savedPosts.push({
        postId, subId: subredditId, subSlug: subSlug,
        from: post.from, message: (post.message || "").slice(0, 150),
        flair: post.flair, likes: post.likes || 0,
        savedAt: Date.now()
      });
      localStorage.setItem("savedPosts", JSON.stringify(savedPosts));
    }
    btn.textContent = "🔖 Saved";
    btn.classList.add("bookmarked");
    showToast("Post saved! 🔖");
  } else {
    bookmarks.splice(idx, 1);
    const sIdx = savedPosts.findIndex(s => s.postId === postId);
    if (sIdx !== -1) savedPosts.splice(sIdx, 1);
    localStorage.setItem("savedPosts", JSON.stringify(savedPosts));
    btn.textContent = "🔖 Bookmark";
    btn.classList.remove("bookmarked");
    showToast("Removed bookmark.");
  }
  localStorage.setItem("bookmarks", JSON.stringify(bookmarks));
};

/* ── POLL MODAL ── */
function createPollModalDOM() {
  if (document.getElementById("pollModal")) return;
  const el = document.createElement("div");
  el.className = "modal-overlay";
  el.id = "pollModal";
  el.style.display = "none";
  el.innerHTML = `
    <div class="modal" style="max-width:460px" onclick="event.stopPropagation()">
      <div class="modal-header">
        <h2>📊 Create a Poll</h2>
        <span class="modal-close" onclick="closePollModal()">✕</span>
      </div>
      <div class="modal-body" style="gap:10px">
        <input id="pollQuestion" class="form-input" maxlength="200" placeholder="Ask a question… (e.g. Which mess is better?)">
        <input id="pollOpt0" class="form-input" maxlength="80" placeholder="Option 1 *">
        <input id="pollOpt1" class="form-input" maxlength="80" placeholder="Option 2 *">
        <input id="pollOpt2" class="form-input" maxlength="80" placeholder="Option 3 (optional)">
        <input id="pollOpt3" class="form-input" maxlength="80" placeholder="Option 4 (optional)">
        <p style="font-size:12px;color:var(--text2)">* Required. Each person can vote once. Mods can remove polls.</p>
      </div>
      <div class="modal-footer">
        <button class="btn-ghost" onclick="closePollModal()">Cancel</button>
        <button class="btn-primary" id="pollSubmitBtn" onclick="createPoll()">Launch Poll</button>
      </div>
    </div>`;
  el.onclick = (e) => { if (e.target === el) closePollModal(); };
  document.body.appendChild(el);
}

window.openPollModal = function() {
  createPollModalDOM();
  document.getElementById("pollModal").style.display = "flex";
  document.getElementById("pollQuestion").focus();
};

window.closePollModal = function() {
  const m = document.getElementById("pollModal");
  if (m) m.style.display = "none";
};

window.createPoll = async function() {
  if (isBlocked) { showToast("You are restricted from posting.", "error"); return; }
  if (!isJoined()) { showToast("Join this community first to create a poll.", "error"); return; }
  if (!checkCooldown("post")) return;

  const question = document.getElementById("pollQuestion").value.trim();
  const opts = [
    document.getElementById("pollOpt0").value.trim(),
    document.getElementById("pollOpt1").value.trim(),
    document.getElementById("pollOpt2").value.trim(),
    document.getElementById("pollOpt3").value.trim(),
  ].filter(Boolean);

  if (!question) { showToast("Please enter a question.", "error"); return; }
  if (opts.length < 2) { showToast("Add at least 2 options.", "error"); return; }

  if (containsNSFW(question)) { showToast("⚠️ Question contains inappropriate language.", "error"); return; }
  for (const o of opts) {
    if (containsNSFW(o)) { showToast("⚠️ An option contains inappropriate language.", "error"); return; }
  }

  const btn = document.getElementById("pollSubmitBtn");
  btn.disabled = true; btn.textContent = "Launching…";

  const votesObj = {};
  opts.forEach((_, i) => { votesObj[i] = 0; });

  try {
    const pollData = {
      type: "poll",
      question,
      options: opts,
      votes: votesObj,
      voterIds: [],
      message: question,          // required by Firestore rules (hasAll check)
      flair: "📊 Poll",
      from: getMyNickname(),
      authorId: deviceId,
      likes: 0, likedBy: [], dislikedBy: [],
      awards: {}, awardedBy: [],
      pinned: false,
      subredditSlug: subSlug,
      subredditName: subredditData.name,
      createdAt: serverTimestamp(),
      commentCount: 0,
    };
    const postRef = doc(collection(db, "subreddits", subredditId, "posts"));
    await setDoc(postRef, pollData);
    syncFeedPostSummary(buildFeedPostSummary({
      postId: postRef.id,
      subredditId,
      subredditSlug: subSlug,
      subredditName: subredditData.name,
      subColor: subredditData.color,
      subIcon: subredditData.icon,
      postData: pollData
    })).catch(() => {});
    updateDoc(doc(db, "subreddits", subredditId), { lastPostAt: serverTimestamp() }).catch(() => {});
    closePollModal();
    // Clear inputs
    ["pollQuestion","pollOpt0","pollOpt1","pollOpt2","pollOpt3"].forEach(id => {
      const el = document.getElementById(id); if (el) el.value = "";
    });
    showToast("Poll launched! 📊");
  } catch (_) {
    showToast("Failed to create poll. Please try again.", "error");
  } finally {
    btn.disabled = false; btn.textContent = "Launch Poll";
  }
};

window.votePoll = async function(postId, optionIndex) {
  if (isBlocked) { showToast("You are restricted from posting.", "error"); return; }
  if (!checkCooldown("vote")) return;
  const post = allPosts.find(p => p.id === postId);
  if (!post) return;
  const alreadyVoted = (post.voterIds || []).some(id => id.startsWith(deviceId + "_"));
  if (alreadyVoted) { showToast("You've already voted in this poll!", "error"); return; }
  const ref = doc(db, "subreddits", subredditId, "posts", postId);
  try {
    await updateDoc(ref, {
      [`votes.${optionIndex}`]: increment(1),
      voterIds: arrayUnion(`${deviceId}_${optionIndex}`),
    });
    showToast("✅ Vote recorded!");
  } catch (_) {
    showToast("Vote failed. Please try again.", "error");
  }
};

/* ── SHARE WHOLE COMMUNITY ── */
window.shareSub = function() {
  const url = window.location.origin + window.location.pathname + "?sub=" + encodeURIComponent(subSlug);
  const title = "r/" + subSlug + " — IIT Mandi Campus";
  const text = "Join r/" + subSlug + " on IIT Mandi Campus 🏔️";
  if (navigator.share) {
    navigator.share({ title, text, url }).catch(() => {});
  } else if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(url).then(() => showToast("📋 Link copied — paste it in any chat!"));
  } else {
    const ta = document.createElement("textarea");
    ta.value = url;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); showToast("📋 Link copied!"); } catch (_) {}
    ta.remove();
  }
};

/* ── SHARE ── */
window.sharePost = function(postId) {
  const base = window.location.origin + window.location.pathname + "?sub=" + encodeURIComponent(subSlug);
  const url = postId ? base + "&post=" + encodeURIComponent(postId) : base;
  if (navigator.share) {
    navigator.share({ title: "Post on r/" + subSlug, url }).catch(() => {});
  } else if (navigator.clipboard) {
    navigator.clipboard.writeText(url).then(() => showToast("📋 Link copied to clipboard!"));
  } else {
    const ta = document.createElement("textarea");
    ta.value = url;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
    showToast("📋 Link copied!");
  }
};

/* ── MOD / ADMIN ACTIONS ── */
window.deletePost = async function(id) {
  if (!isMod && !isAdmin) return;
  if (!confirm("Remove this post? It will be marked as [Removed by moderator].")) return;
  try {
    const postData = allPosts.find(p => p.id === id);
    await updateDoc(doc(db, "subreddits", subredditId, "posts", id), {
      message: "[Removed by moderator]",
      flair: ""
    });
    syncFeedPostPatch(id, {
      message: "[Removed by moderator]",
      flair: "",
      deleted: true
    }).catch(() => {});
    logAdminAction("delete_post", id, postData?.from || "").catch(() => {});
    sessionStorage.removeItem("iitmandi_hot_v1"); // invalidate cross-community hot feed cache
    showToast("Post removed.");
  } catch (_) {
    showToast("Remove failed. Please try again.", "error");
  }
};

window.deleteComment = async function(postId, commentId) {
  if (!isMod && !isAdmin) return;
  if (!confirm("Remove this comment?")) return;
  try {
    await updateDoc(doc(db, "subreddits", subredditId, "posts", postId, "comments", commentId), {
      text: "[Removed by moderator]"
    });
    showToast("Comment removed.");
  } catch (_) {
    showToast("Remove failed. Please try again.", "error");
  }
};

/* ── SELF-EDIT (author, within 15 min) ── */
window.editPost = function(id) {
  const post = allPosts.find(p => p.id === id);
  if (!post || post.authorId !== deviceId) return;
  const textEl = document.getElementById("postText-" + id);
  if (!textEl || textEl.querySelector(".edit-inline")) return; // already editing

  const currentText = post.message || "";
  textEl.innerHTML = `
    <div class="edit-inline">
      <textarea class="form-textarea edit-textarea" maxlength="400">${escapeHtml(currentText)}</textarea>
      <div class="edit-actions">
        <span class="char-counter">${currentText.length} / 400</span>
        <button class="btn-ghost" onclick="cancelEdit('${id}')">Cancel</button>
        <button class="btn-primary" onclick="saveEdit('${id}')">Save</button>
      </div>
    </div>`;
  const ta = textEl.querySelector("textarea");
  ta.focus();
  ta.addEventListener("input", () => {
    textEl.querySelector(".char-counter").textContent = `${ta.value.length} / 400`;
  });
};

window.cancelEdit = function(id) {
  const post = allPosts.find(p => p.id === id);
  const textEl = document.getElementById("postText-" + id);
  if (textEl && post) textEl.innerHTML = renderPostMessage(post.message || "");
};

window.saveEdit = async function(id) {
  const textEl = document.getElementById("postText-" + id);
  const ta = textEl?.querySelector("textarea");
  if (!ta) return;
  const newText = ta.value.trim();
  if (!newText || newText.length > 400) { showToast("Post must be 1-400 characters.", "error"); return; }
  if (containsNSFW(newText)) { showToast("Post contains inappropriate language.", "error"); return; }
  try {
    await updateDoc(doc(db, "subreddits", subredditId, "posts", id), {
      message: newText,
      editedAt: serverTimestamp()
    });
    syncFeedPostPatch(id, { message: newText }).catch(() => {});
    showToast("Post updated.");
  } catch (_) {
    showToast("Edit failed. Time window may have expired.", "error");
  }
};

/* ── SELF-DELETE (author) ── */
window.selfDeletePost = async function(id) {
  if (!confirm("Delete your post? This cannot be undone.")) return;
  try {
    const postData = { message: "[Deleted by author]", flair: "", imageUrl: "" };
    await updateDoc(doc(db, "subreddits", subredditId, "posts", id), postData);
    syncFeedPostPatch(id, {
      ...postData,
      deleted: true
    }).catch(() => {});
    showToast("Post deleted.");
  } catch (_) {
    showToast("Delete failed. Please try again.", "error");
  }
};

/* ── SELF-EDIT COMMENT (author, within 15 min) ── */
window.editComment = async function(postId, commentId, currentText) {
  const newText = prompt("Edit your comment:", currentText || "");
  if (newText === null) return;
  const trimmed = newText.trim();
  if (!trimmed || trimmed.length > 300) { showToast("Comment must be 1-300 characters.", "error"); return; }
  if (trimmed === currentText) return;
  if (containsNSFW(trimmed)) { showToast("Comment contains inappropriate language.", "error"); return; }
  try {
    await updateDoc(doc(db, "subreddits", subredditId, "posts", postId, "comments", commentId), {
      text: trimmed,
      editedAt: serverTimestamp()
    });
    showToast("Comment updated.");
  } catch (_) {
    showToast("Edit failed. Please try again.", "error");
  }
};

window.selfDeleteComment = async function(postId, commentId) {
  if (!confirm("Delete your comment?")) return;
  try {
    await updateDoc(doc(db, "subreddits", subredditId, "posts", postId, "comments", commentId), {
      text: "[Deleted by author]"
    });
    showToast("Comment deleted.");
  } catch (_) {
    showToast("Delete failed. Please try again.", "error");
  }
};

window.pinPost = async function(id) {
  if (!isMod && !isAdmin) return;
  const post = allPosts.find(p => p.id === id);
  if (!post) return;
  await updateDoc(doc(db, "subreddits", subredditId, "posts", id), { pinned: !post.pinned });
  showToast(post.pinned ? "Post unpinned." : "Post pinned! 📌");
};

window.blockUser = async function(authorId, authorName) {
  if (!isAdmin) return;
  if (!authorId) { showToast("No device ID on this post.", "error"); return; }
  if (!confirm(`Block "${authorName}"? They won't be able to post.`)) return;
  const adminToken = sessionStorage.getItem("adminToken");
  if (!adminToken || adminToken.length !== 64) {
    showToast("Admin session expired. Please log in again.", "error");
    return;
  }
  try {
    await setDoc(doc(db, "blockedUsers", authorId), {
      blockedAt: serverTimestamp(),
      blockedBy: "admin",
      nickname: authorName,
      adminToken
    });
    logAdminAction("block_user", authorId, authorName).catch(() => {});
    showToast(`🚫 ${authorName} has been blocked.`);
  } catch (_) {
    showToast("Block failed. Please try again.", "error");
  }
};

/* ── REPORT POST ── */
window.reportPost = async function(postId, subredditId, subredditSlug, postMessage, postFrom) {
  const key = "reported_" + postId;
  if (localStorage.getItem(key)) {
    showToast("You've already reported this post.", "error");
    return;
  }

  // Simple reason picker
  const reason = prompt(
    "Why are you reporting this post?\n\n" +
    "1 = Spam\n2 = NSFW / Inappropriate\n3 = Harassment\n4 = Misinformation\n\nEnter number (1-4):"
  );
  if (!reason) return;
  const reasonMap = { "1": "spam", "2": "nsfw", "3": "harassment", "4": "misinformation" };
  const reasonKey = reasonMap[reason.trim()] || "other";

  try {
    const reportRef = doc(db, "reports", postId);
    await setDoc(reportRef, {
      postId,
      subredditId,
      subredditSlug,
      postMessage: (postMessage || "").slice(0, 150),
      postFrom: postFrom || "unknown",
      reportCount: increment(1),
      reporterIds: arrayUnion(deviceId),
      reasons: { [reasonKey]: increment(1) },
      lastReportedAt: serverTimestamp()
    }, { merge: true });
    localStorage.setItem(key, "1");
    showToast("🚩 Report submitted. Moderators will review it.");
  } catch (_) {
    showToast("Report failed. Please try again.", "error");
  }
};

/* ── ESCAPE TO CLOSE MODALS ── */
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    document.querySelectorAll(".modal-overlay").forEach(m => { m.style.display = "none"; });
    document.getElementById("imgLightbox")?.style && (document.getElementById("imgLightbox").style.display = "none");
  }
});

/* ── NICKNAME MODAL ── */
window.openNicknameModal = function() {
  document.getElementById("nicknameModalInput").value = getMyNickname();
  document.getElementById("nicknameModal").style.display = "flex";
};

window.closeNicknameModal = function() {
  document.getElementById("nicknameModal").style.display = "none";
};

window.saveNickname = function() {
  const val = document.getElementById("nicknameModalInput").value.trim();
  if (!val) { showToast("Nickname can't be empty.", "error"); return; }
  if (val.length > 30) { showToast("Max 30 characters.", "error"); return; }
  if (isForbiddenUsername(val)) {
    showToast("⚠️ That nickname is not allowed. Avoid names like 'admin', 'mod', 'owner', or inappropriate words.", "error");
    return;
  }
  setMyNickname(val);
  updateNicknameDisplay();
  closeNicknameModal();
  showToast("Nickname updated! ✨");
};

window.randomizeNickname = function() {
  document.getElementById("nicknameModalInput").value =
    nicknames[Math.floor(Math.random() * nicknames.length)];
};

/* ── SCROLL-TO-TOP BUTTON ── */
(function() {
  const btn = document.createElement("button");
  btn.className = "scroll-top-btn";
  btn.innerHTML = "↑";
  btn.title = "Scroll to top";
  btn.addEventListener("click", () => window.scrollTo({ top: 0, behavior: "smooth" }));
  document.body.appendChild(btn);
  let _stTick = false;
  window.addEventListener("scroll", () => {
    if (_stTick) return;
    _stTick = true;
    requestAnimationFrame(() => {
      btn.classList.toggle("visible", window.scrollY > 400);
      _stTick = false;
    });
  }, { passive: true });
})();

/* ── SKELETON LOADING ── */
function showSkeletonLoading() {
  const list = document.getElementById("postList");
  if (!list) return;
  list.innerHTML = Array.from({ length: 4 }, () => `
    <div class="skeleton-card">
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:12px">
        <span class="skeleton-line avatar"></span>
        <span class="skeleton-line short" style="margin:0;flex:1"></span>
      </div>
      <div class="skeleton-line long"></div>
      <div class="skeleton-line medium"></div>
      <div class="skeleton-line short"></div>
    </div>
  `).join("");
}

/* ── DOUBLE-TAP TO UPVOTE ── */
const _tapTimers = new Map();
function handleDoubleTap(postId, card) {
  const now = Date.now();
  const last = _tapTimers.get(postId) || 0;
  _tapTimers.set(postId, now);
  if (now - last < 350) {
    // Double tap detected — upvote
    _tapTimers.delete(postId);
    upvote(postId);
    // Show heart animation
    const heart = document.createElement("span");
    heart.className = "doubletap-heart";
    heart.textContent = "❤️";
    card.style.position = "relative";
    card.appendChild(heart);
    setTimeout(() => heart.remove(), 700);
    // Haptic feedback
    if (navigator.vibrate) navigator.vibrate(30);
  }
}

/* ── HOT SCORE ── */
function hotScore(p) {
  const age = (Date.now() / 1000) - (p.createdAt?.seconds || Date.now() / 1000);
  return (p.likes || 0) * 3 - age / 3600;
}

/* ── RENDER POSTS ── */
function render() {
  const list = document.getElementById("postList");
  if (!list) return;
  list.innerHTML = "";

  let sorted = [...allPosts];
  const pinned = sorted.filter(p => p.pinned);
  let regular = sorted.filter(p => !p.pinned);

  if (currentFilter === "top") regular.sort((a, b) => (b.likes || 0) - (a.likes || 0));
  else if (currentFilter === "hot") regular.sort((a, b) => hotScore(b) - hotScore(a));
  else regular.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));

  sorted = [...pinned, ...regular];

  if (searchQuery) {
    sorted = sorted.filter(p =>
      (p.message || "").toLowerCase().includes(searchQuery) ||
      (p.from || "").toLowerCase().includes(searchQuery) ||
      (p.flair || "").toLowerCase().includes(searchQuery)
    );
  }

  if (activeFlairFilter) {
    sorted = sorted.filter(p => (p.flair || "").toLowerCase() === activeFlairFilter.toLowerCase());
  }

  if (sorted.length === 0) {
    list.innerHTML = `<div class="empty-state">
      <span class="empty-state-icon">✨</span>
      <div class="empty-state-text">${activeFlairFilter ? `No posts with flair "${escapeHtml(activeFlairFilter)}"` : searchQuery ? "No posts match your search" : `No posts yet in r/${escapeHtml(subredditData?.name)}`}</div>
      ${!activeFlairFilter && !searchQuery ? `<button class="btn-primary" onclick="document.getElementById('postForm').style.display='block'; document.getElementById('messageInput').focus()">Create the first post</button>` : activeFlairFilter ? `<button class="btn-ghost" onclick="clearFlairFilter()">Clear filter</button>` : ""}
    </div>`;
    return;
  }

  // ── Deep-link: jump to the page holding ?post= (only once) ──
  if (typeof deepPostId !== "undefined" && deepPostId && !_deepHandled) {
    const idx = sorted.findIndex(p => p.id === deepPostId);
    if (idx >= 0) { currentPage = Math.floor(idx / PAGE_SIZE) + 1; _deepHandled = true; }
  }

  // ── Pagination slice (Google-style numbered pages) ──
  const pageCount = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  if (currentPage > pageCount) currentPage = pageCount;
  if (currentPage < 1) currentPage = 1;
  const pageItems = sorted.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  pageItems.forEach(p => {
    const upvoted = (p.likedBy || []).includes(deviceId);
    const downvoted = (p.dislikedBy || []).includes(deviceId);
    const card = document.createElement("div");
    card.className = "post-card" + (p.pinned ? " pinned" : "");
    card.id = "post-" + p.id;

    // ── POLL CARD ─────────────────────────────────────────────────────────────
    if (p.type === "poll" && p.message !== "[Removed by moderator]") {
      const totalVotes = Object.values(p.votes || {}).reduce((s, n) => s + n, 0);
      const myVoteEntry = (p.voterIds || []).find(v => v.startsWith(deviceId + "_"));
      const myVotedIndex = myVoteEntry != null ? parseInt(myVoteEntry.split("_")[1]) : -1;
      const canModerate = isMod || isAdmin;

      const optionsHtml = (p.options || []).map((opt, i) => {
        const count = p.votes?.[i] || 0;
        const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
        const isMyVote = myVotedIndex === i;
        const hasVoted = myVotedIndex !== -1;
        return `<div class="poll-option${isMyVote ? " my-vote" : ""}${hasVoted ? " voted" : ""}">
          <button class="poll-opt-btn" onclick="votePoll('${p.id}', ${i}); event.stopPropagation()" ${hasVoted ? "disabled" : ""}>
            ${isMyVote ? "✅ " : ""}${escapeHtml(opt)}
          </button>
          <div class="poll-bar-wrap">
            <div class="poll-bar-fill" style="width:${pct}%"></div>
          </div>
          <span class="poll-pct">${hasVoted ? `${pct}% · ${count}` : ""}</span>
        </div>`;
      }).join("");

      const profileUrl = p.authorId
        ? `profile.html?id=${encodeURIComponent(p.authorId)}&nick=${encodeURIComponent(p.from || "")}`
        : `profile.html?nick=${encodeURIComponent(p.from || "")}`;

      card.innerHTML = `
        <div class="poll-card-inner">
          ${p.pinned ? `<div class="pin-badge">📌 Pinned by moderator</div>` : ""}
          <div class="post-meta">
            <span class="post-flair" style="background:var(--accent)">📊 Poll</span>
            Posted by <a class="post-author" href="${profileUrl}" onclick="event.stopPropagation()">${escapeHtml(p.from || "Anonymous")}</a>
            <span>•</span><span>${timeAgo(p.createdAt)}</span>
          </div>
          <div class="poll-question">${escapeHtml(p.question || p.message)}</div>
          <div class="poll-options">${optionsHtml}</div>
          <div class="poll-footer">
            ${totalVotes} vote${totalVotes !== 1 ? "s" : ""}
            ${myVotedIndex !== -1 ? " · you voted" : " · tap an option to vote"}
          </div>
          <div class="post-actions">
            <span class="action-btn" onclick="toggleReplies('${p.id}'); event.stopPropagation()">
              💬 <span id="replyCount-${p.id}">${commentCounts.get(p.id) ?? (p.commentCount || 0)}</span> Comments
            </span>
            <span class="action-btn" onclick="sharePost('${p.id}'); event.stopPropagation()">🔗 Share</span>
            ${canModerate ? `<span class="action-btn delete" onclick="deletePost('${p.id}'); event.stopPropagation()">🗑 Remove</span>` : ""}
          </div>
          <div id="replySection-${p.id}" style="display:none" class="reply-section">
            <div class="replies" id="replies-${p.id}"></div>
            ${!isBlocked ? `<div class="reply-input-row">
              <input id="replyInput-${p.id}" placeholder="Add a comment…">
              <button class="btn-primary" onclick="addReply('${p.id}'); event.stopPropagation()">Reply</button>
            </div>` : ""}
          </div>
        </div>`;
      list.appendChild(card);
      const cachedCount = commentCounts.get(p.id);
      if (cachedCount !== undefined) {
        const el = document.getElementById("replyCount-" + p.id);
        if (el) el.textContent = cachedCount;
      }
      return; // Skip regular post rendering
    }
    // ── END POLL CARD ─────────────────────────────────────────────────────────

    const awardsHtml = AWARDS.map(a => {
      const count = p.awards?.[a.key] || 0;
      const given = (p.awardedBy || []).includes(`${deviceId}_${a.key}`);
      return `<button class="award-btn ${count > 0 ? "has-awards" : ""} ${given ? "given" : ""}"
        onclick="giveAward('${p.id}', '${a.key}'); event.stopPropagation()"
        title="${a.label}">${a.emoji}${count > 0 ? `<span class="award-count">${count}</span>` : ""}</button>`;
    }).join("");

    const profileUrl = p.authorId
      ? `profile.html?id=${encodeURIComponent(p.authorId)}&nick=${encodeURIComponent(p.from || "")}`
      : `profile.html?nick=${encodeURIComponent(p.from || "")}`;
    const chatUrl = p.authorId && p.authorId !== deviceId
      ? `chat.html?to=${encodeURIComponent(p.authorId)}&nick=${encodeURIComponent(p.from || "")}`
      : null;
    const authorLink = `<a class="post-author" href="${profileUrl}" onclick="event.stopPropagation()"
      >${escapeHtml(p.from || "Anonymous")}</a>${chatUrl ? `<a class="post-dm-btn" href="${chatUrl}" title="Send message" onclick="event.stopPropagation()">💬</a>` : ""}`;

    const canModerate = isMod || isAdmin;
    const modActions = canModerate ? `
      <span class="action-btn" onclick="pinPost('${p.id}'); event.stopPropagation()">${p.pinned ? "📌 Unpin" : "📌 Pin"}</span>
      <span class="action-btn delete" onclick="deletePost('${p.id}'); event.stopPropagation()">🗑 Remove</span>
    ` : "";
    // Block button uses data-* attrs — no user data in onclick strings
    const blockAction = isAdmin && p.authorId ? `
      <span class="action-btn block-btn js-block-post" data-author-id="${escapeHtml(p.authorId)}" data-author-name="${escapeHtml(p.from || "")}">🚫 Block</span>
    ` : "";

    const isRemoved = p.message === "[Removed by moderator]";

    card.innerHTML = `
      <div class="vote-col">
        <button class="vote-btn up ${upvoted ? "voted" : ""}" onclick="upvote('${p.id}'); event.stopPropagation()">▲</button>
        <span class="vote-score" style="color:${upvoted ? "#FF4500" : downvoted ? "#7193ff" : "var(--text)"}">${p.likes || 0}</span>
        <button class="vote-btn down ${downvoted ? "voted-down" : ""}" onclick="downvote('${p.id}'); event.stopPropagation()">▼</button>
      </div>
      <div class="post-content-col">
        ${p.pinned ? `<div class="pin-badge">📌 Pinned by moderator</div>` : ""}
        <div class="post-meta">
          ${p.flair && !isRemoved ? `<span class="post-flair clickable-flair" style="background:${subredditData?.color || "#FF4500"}" onclick="filterByFlair('${escapeHtml(p.flair)}'); event.stopPropagation()">${escapeHtml(p.flair)}</span>` : ""}
          Posted by ${authorLink}
          <span>•</span>
          <span>${timeAgo(p.createdAt)}</span>
          ${p.editedAt ? `<span class="edited-label">(edited)</span>` : ""}
        </div>
        <div class="post-text${isRemoved ? " removed-post" : ""}" id="postText-${p.id}">${isRemoved ? escapeHtml(p.message || "") : renderPostMessage(p.message || "")}</div>
        ${!isRemoved && p.imageUrl ? `<img class="post-image" src="${escapeHtml(p.imageUrl)}" loading="lazy" alt="post image" onclick="openLightbox('${escapeHtml(p.imageUrl)}'); event.stopPropagation()">` : ""}
        ${!isRemoved ? `<div class="award-row">${awardsHtml}</div>` : ""}
        <div class="post-actions">
          <span class="action-btn" onclick="toggleReplies('${p.id}'); event.stopPropagation()">
            💬 <span id="replyCount-${p.id}">${commentCounts.get(p.id) ?? (p.commentCount || 0)}</span> Comments
          </span>
          ${!isRemoved ? `<span class="action-btn" onclick="sharePost('${p.id}'); event.stopPropagation()">🔗 Share</span>` : ""}
          ${!isRemoved ? `<span class="action-btn${(JSON.parse(localStorage.getItem('bookmarks')||'[]').includes(p.id))?' bookmarked':''}" title="Save this post to your bookmarks" onclick="toggleBookmark('${p.id}', this); event.stopPropagation()">${(JSON.parse(localStorage.getItem('bookmarks')||'[]').includes(p.id))?'🔖 Bookmarked':'🔖 Bookmark'}</span>` : ""}
          ${!isRemoved && p.authorId !== deviceId ? `<span class="action-btn js-report-btn" data-post-id="${escapeHtml(p.id)}" data-sub-id="${escapeHtml(subredditId)}" data-sub-slug="${escapeHtml(subSlug)}" data-msg="${escapeHtml((p.message||'').slice(0,150))}" data-from="${escapeHtml(p.from||'')}">🚩 Report</span>` : ""}
          ${!isRemoved && p.authorId === deviceId && p.createdAt && (Date.now()/1000 - p.createdAt.seconds) < 900 ? `<span class="action-btn" onclick="editPost('${p.id}'); event.stopPropagation()">✏️ Edit</span>` : ""}
          ${!isRemoved && p.authorId === deviceId ? `<span class="action-btn delete" onclick="selfDeletePost('${p.id}'); event.stopPropagation()">🗑 Delete</span>` : ""}
          ${modActions}${blockAction}
        </div>
        <div id="replySection-${p.id}" style="display:none" class="reply-section">
          <div class="replies" id="replies-${p.id}"></div>
          ${!isBlocked ? `<div class="reply-input-row">
            <button type="button" class="picker-toggle-btn js-comment-picker" data-post-id="${p.id}" title="Emoji / GIF">🎭</button>
            <input id="replyInput-${p.id}" placeholder="Add a comment…">
            <button class="btn-primary" onclick="addReply('${p.id}'); event.stopPropagation()">Reply</button>
          </div>` : ""}
        </div>
      </div>
    `;
    // Attach block button listener safely — avoids user data in onclick strings
    const blockBtn = card.querySelector(".js-block-post");
    if (blockBtn) {
      blockBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        blockUser(blockBtn.dataset.authorId, blockBtn.dataset.authorName);
      });
    }
    // Attach report button listener safely
    const reportBtn = card.querySelector(".js-report-btn");
    if (reportBtn) {
      reportBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        reportPost(
          reportBtn.dataset.postId,
          reportBtn.dataset.subId,
          reportBtn.dataset.subSlug,
          reportBtn.dataset.msg,
          reportBtn.dataset.from
        );
      });
    }
    // Wire emoji/GIF picker to comment input on this card
    const pickerBtn = card.querySelector(".js-comment-picker");
    if (pickerBtn) {
      pickerBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        const postId   = pickerBtn.dataset.postId;
        const inputEl  = document.getElementById(`replyInput-${postId}`);
        if (!inputEl) return;
        openPicker(inputEl, (val) => {
          if (val.startsWith("[GIF]") || val.startsWith("[STICKER]")) {
            inputEl.value = val;
            addReply(postId);
          } else {
            inputEl.value += val;
            inputEl.focus();
          }
        });
      });
    }
    // Double-tap to upvote (mobile-friendly, Instagram-like)
    card.addEventListener("touchend", (e) => {
      if (e.target.closest("button, a, input, .award-btn, .vote-btn, .action-btn")) return;
      handleDoubleTap(p.id, card);
    });
    list.appendChild(card);
    // Update count display from cache (if listener already ran for this post)
    const cachedCount = commentCounts.get(p.id);
    if (cachedCount !== undefined) {
      const el = document.getElementById("replyCount-" + p.id);
      if (el) el.textContent = cachedCount;
    }
  });

  // Deep-link: scroll to and highlight the post if ?post= is in the URL
  if (deepPostId) {
    const target = document.getElementById("post-" + deepPostId);
    if (target) {
      target.scrollIntoView({ behavior: "smooth", block: "center" });
      target.classList.add("post-highlight");
      setTimeout(() => target.classList.remove("post-highlight"), 2500);
    }
  }

  // Numbered pagination bar (replaces the old "Load more" button).
  const moreExist = !_allLoaded && !filtersActive();
  if (pageCount > 1 || moreExist) {
    list.appendChild(buildPaginationBar(pageCount, moreExist));
  }
}

let _allLoaded = false;
let _lastPostCursor = null;
let _lastPostCreatedAt = null;
let _loadingMore = false;

/** Merge incoming posts into existing by id (newest data wins). Order doesn't
 *  matter here — render() re-sorts. Lets live updates refresh already-loaded
 *  pages instead of wiping them. */
function mergePosts(existing, incoming) {
  const map = new Map(existing.map(p => [p.id, p]));
  incoming.forEach(p => map.set(p.id, p));
  return Array.from(map.values());
}

/** Fetch the next page of older posts via cursor. Returns count added. */
async function fetchMorePosts() {
  if (_allLoaded || !_lastPostCreatedAt) return 0;
  try {
    const snap = await getDocs(query(
      collection(db, "subreddits", subredditId, "posts"),
      orderBy("createdAt", "desc"),
      startAfter(_lastPostCreatedAt),
      limit(PAGE_SIZE)
    ));
    if (snap.empty) { _allLoaded = true; return 0; }
    _lastPostCursor = snap.docs[snap.docs.length - 1] || _lastPostCursor;
    _lastPostCreatedAt = _lastPostCursor?.data()?.createdAt || _lastPostCreatedAt;
    if (snap.size < PAGE_SIZE) _allLoaded = true;
    const older = [];
    snap.forEach(d => { if (!allPosts.find(p => p.id === d.id)) older.push({ ...d.data(), id: d.id }); });
    if (older.length === 0) { _allLoaded = true; return 0; }
    allPosts.push(...older);
    lastKnownCount = allPosts.length;
    return older.length;
  } catch (err) {
    console.error("Load more posts error:", err);
    showToast("Couldn't load more posts. The Firestore index may still be building.", "error");
    return 0;
  }
}

/** Load enough pages so that page `n` (1-based) has data. */
async function ensurePageLoaded(n) {
  let guard = 0;
  while (allPosts.length < n * PAGE_SIZE && !_allLoaded && guard < 50) {
    const added = await fetchMorePosts();
    guard++;
    if (added === 0) break;
  }
}

/** Navigate to a page number — fetches more from Firestore on demand. */
window.gotoPage = async function(n) {
  if (n < 1 || _loadingMore) return;
  const bar = document.querySelector(".pagination-bar");
  if (bar) bar.classList.add("loading");
  _loadingMore = true;
  try {
    await ensurePageLoaded(n);
    currentPage = n;
    render();
    const list = document.getElementById("postList");
    if (list) list.scrollIntoView({ behavior: "smooth", block: "start" });
  } finally {
    _loadingMore = false;
  }
};

/** Build the Google-style numbered pagination bar.
 *  pageCount = pages over currently-loaded+filtered posts.
 *  moreExist = there are older posts not yet loaded (so a "next" can fetch). */
function buildPaginationBar(pageCount, moreExist) {
  const bar = document.createElement("div");
  bar.className = "pagination-bar";
  const cur = currentPage;

  const mkBtn = (label, page, { active = false, nav = false, disabled = false } = {}) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "page-btn" + (active ? " active" : "") + (nav ? " nav" : "");
    b.textContent = label;
    if (disabled) b.disabled = true;
    else b.onclick = () => window.gotoPage(page);
    return b;
  };
  const ellipsis = () => { const s = document.createElement("span"); s.className = "page-ellipsis"; s.textContent = "…"; return s; };

  // Prev
  bar.appendChild(mkBtn("‹", cur - 1, { nav: true, disabled: cur <= 1 }));

  // Windowed page numbers: 1 … (cur-2 … cur+2) … last
  const win = 2;
  const start = Math.max(1, cur - win);
  const end = Math.min(pageCount, cur + win);
  if (start > 1) { bar.appendChild(mkBtn("1", 1, { active: cur === 1 })); if (start > 2) bar.appendChild(ellipsis()); }
  for (let i = start; i <= end; i++) bar.appendChild(mkBtn(String(i), i, { active: i === cur }));
  if (end < pageCount) { if (end < pageCount - 1) bar.appendChild(ellipsis()); bar.appendChild(mkBtn(String(pageCount), pageCount, { active: cur === pageCount })); }
  // If more posts exist beyond what's loaded, hint with an ellipsis after the last known page.
  if (moreExist && end >= pageCount) bar.appendChild(ellipsis());

  // Next
  const canNext = cur < pageCount || moreExist;
  bar.appendChild(mkBtn("›", cur + 1, { nav: true, disabled: !canNext }));

  return bar;
}

/* ── REPLIES ── */
window.toggleReplies = function(id) {
  const s = document.getElementById("replySection-" + id);
  if (s.style.display === "none") {
    s.style.display = "block";
    // Start listener if not already running
    if (!loadedReplies.has(id)) {
      loadedReplies.add(id);
      loadReplies(id);
    }
  } else {
    s.style.display = "none";
    // Unsubscribe listener to stop burning Firebase reads while hidden
    const unsub = replyUnsubs.get(id);
    if (unsub) { unsub(); replyUnsubs.delete(id); }
    loadedReplies.delete(id);
  }
};

/* ── REPLY-TO-COMMENT (one level of threading) ── */
const replyTargets = new Map();

window.setReplyTarget = function(postId, commentId, from) {
  replyTargets.set(postId, { parentId: commentId, from });
  const row = document.querySelector(`#replySection-${postId} .reply-input-row`);
  if (!row) return;
  let tag = document.getElementById("replyingTo-" + postId);
  if (!tag) {
    tag = document.createElement("div");
    tag.id = "replyingTo-" + postId;
    tag.style.cssText = "font-size:12px;color:var(--text2);margin:6px 0 2px";
    row.insertAdjacentElement("beforebegin", tag);
  }
  tag.innerHTML = `↩ Replying to <strong>${escapeHtml(from || "comment")}</strong> <span class="action-btn" style="cursor:pointer">✕ cancel</span>`;
  tag.querySelector("span.action-btn").onclick = () => clearReplyTarget(postId);
  document.getElementById("replyInput-" + postId)?.focus();
};

window.clearReplyTarget = function(postId) {
  replyTargets.delete(postId);
  document.getElementById("replyingTo-" + postId)?.remove();
};

window.addReply = async function(postId) {
  if (isBlocked) { showToast("You are restricted from posting.", "error"); return; }
  if (!isJoined()) { showToast("Join this community first to comment.", "error"); return; }
  if (!checkCooldown("comment")) return;
  if (!checkDailyLimit("comment")) return;
  const input = document.getElementById("replyInput-" + postId);
  const text = input.value.trim();
  if (!text) return;
  // GIF comments are safe (URL only); only NSFW-check plain text
  if (!text.startsWith("[GIF]") && containsNSFW(text)) {
    showToast("⚠️ Comment contains inappropriate language. Keep it respectful!", "error");
    return;
  }
  const myNick = getMyNickname();
  const replyTarget = replyTargets.get(postId);
  await addDoc(collection(db, "subreddits", subredditId, "posts", postId, "comments"), {
    text,
    from: myNick,
    authorId: deviceId,
    ...(replyTarget ? { parentId: replyTarget.parentId } : {}),
    createdAt: serverTimestamp()
  });
  clearReplyTarget(postId);
  // Keep commentCount in sync so it shows without needing to expand
  updateDoc(doc(db, "subreddits", subredditId, "posts", postId), {
    commentCount: increment(1)
  }).catch(() => {});
  syncFeedPostPatch(postId, { commentCount: increment(1) }).catch(() => {});
  // Notify post author (fire-and-forget — never blocks the UI)
  getDoc(doc(db, "subreddits", subredditId, "posts", postId)).then(pSnap => {
    if (!pSnap.exists()) return;
    const authorId = pSnap.data().authorId;
    if (!authorId || authorId === deviceId) return; // don't notify yourself
    addDoc(collection(db, "notifications", authorId, "items"), {
      type: "comment",
      postId,
      subredditSlug: subSlug,
      commenterNick: myNick,
      preview: text.startsWith("[GIF]") ? "🎭 sent a GIF" : text.startsWith("[STICKER]") ? "🎭 sent a sticker" : text.slice(0, 100),
      createdAt: serverTimestamp(),
    }).catch(() => {});
  }).catch(() => {});
  input.value = "";
  trackEvent("comments").catch(() => {});
};

function loadReplies(postId) {
  const unsub = onSnapshot(
    collection(db, "subreddits", subredditId, "posts", postId, "comments"),
    snap => {
      const container = document.getElementById("replies-" + postId);
      if (!container) return;
      container.innerHTML = "";
      const canModerate = isMod || isAdmin;
      const docs = [];
      snap.forEach(s => docs.push({ id: s.id, ...s.data() }));
      const count = docs.length;
      // One level of threading: roots in snapshot order, children under their parent by time
      const byParent = new Map();
      docs.filter(c => c.parentId).forEach(c => {
        if (!byParent.has(c.parentId)) byParent.set(c.parentId, []);
        byParent.get(c.parentId).push(c);
      });
      byParent.forEach(arr => arr.sort((a, b) => (a.createdAt?.seconds || 0) - (b.createdAt?.seconds || 0)));
      const ordered = [];
      docs.filter(c => !c.parentId).forEach(root => {
        ordered.push({ d: root, isChild: false });
        (byParent.get(root.id) || []).forEach(ch => ordered.push({ d: ch, isChild: true }));
        byParent.delete(root.id);
      });
      // Orphans (parent comment doc no longer present) render as roots
      byParent.forEach(arr => arr.forEach(ch => ordered.push({ d: ch, isChild: false })));
      ordered.forEach(({ d, isChild }) => {
        const r = d;
        const div = document.createElement("div");
        div.className = "reply-card";
        if (isChild) {
          div.style.marginLeft = "26px";
          div.style.borderLeft = "2px solid var(--border)";
          div.style.paddingLeft = "10px";
        }
        const rProfileUrl = r.authorId
          ? `profile.html?id=${encodeURIComponent(r.authorId)}&nick=${encodeURIComponent(r.from || "")}`
          : `profile.html?nick=${encodeURIComponent(r.from || "")}`;
        const rChatUrl = r.authorId && r.authorId !== deviceId
          ? `chat.html?to=${encodeURIComponent(r.authorId)}&nick=${encodeURIComponent(r.from || "")}`
          : null;
        const authorLink = `<a class="reply-author-link" href="${rProfileUrl}"
          >${escapeHtml(r.from || "Anonymous")}</a>${rChatUrl ? `<a class="post-dm-btn" href="${rChatUrl}" title="Send message">💬</a>` : ""}`;
        // Block button uses data-* — no user data in onclick strings
        const blockReplyAction = isAdmin && r.authorId
          ? `<span class="action-btn block-btn reply-delete js-block-comment" data-author-id="${escapeHtml(r.authorId)}" data-author-name="${escapeHtml(r.from || "")}">🚫</span>`
          : "";
        const rIsGone = r.text === "[Deleted by author]" || r.text === "[Removed by moderator]";
        const rEditable = !rIsGone && r.authorId === deviceId && !r.text?.startsWith("[GIF]") && !r.text?.startsWith("[STICKER]")
          && r.createdAt && (Date.now() / 1000 - r.createdAt.seconds) < 900;
        div.innerHTML = `
          <div class="reply-meta">
            ${authorLink} • ${timeAgo(r.createdAt)}${r.editedAt ? ` <span class="edited-label">(edited)</span>` : ""}
            ${!isChild && !rIsGone && !isBlocked ? `<span class="action-btn reply-delete js-reply-to" data-from="${escapeHtml(r.from || "")}" title="Reply to this comment">↩ Reply</span>` : ""}
            ${rEditable ? `<span class="action-btn reply-delete js-edit-comment" data-text="${escapeHtml(r.text || "")}">✏️</span>` : ""}
            ${canModerate ? `<span class="action-btn delete reply-delete" onclick="deleteComment('${postId}','${d.id}')">🗑</span>` : ""}
            ${!canModerate && r.authorId === deviceId && r.text !== "[Deleted by author]" ? `<span class="action-btn delete reply-delete" onclick="selfDeleteComment('${postId}','${d.id}')">🗑</span>` : ""}
            ${blockReplyAction}
          </div>
          <div class="reply-text">${renderCommentContent(r.text)}</div>
          <button class="comment-like-btn ${localStorage.getItem('liked_c_'+d.id) ? 'c-liked' : ''}"
            data-likes="${r.likes||0}"
            onclick="likeComment('${postId}','${d.id}',this); event.stopPropagation()">👍 ${r.likes||0}</button>
          <span class="comment-reactions">
            ${["❤️","😂","😮","👏"].map(em => {
              const arr = (r.reactions && r.reactions[em]) || [];
              const voted = arr.includes(deviceId);
              return `<button class="reaction-btn${voted ? ' reacted' : ''}" onclick="toggleReaction('${postId}','${d.id}','${em}',this); event.stopPropagation()">${em}${arr.length ? ' ' + arr.length : ''}</button>`;
            }).join("")}
          </span>`;
        // Attach listener safely
        const cBlockBtn = div.querySelector(".js-block-comment");
        if (cBlockBtn) {
          cBlockBtn.addEventListener("click", () =>
            blockUser(cBlockBtn.dataset.authorId, cBlockBtn.dataset.authorName)
          );
        }
        const cEditBtn = div.querySelector(".js-edit-comment");
        if (cEditBtn) {
          cEditBtn.addEventListener("click", () =>
            editComment(postId, d.id, cEditBtn.dataset.text)
          );
        }
        const cReplyBtn = div.querySelector(".js-reply-to");
        if (cReplyBtn) {
          cReplyBtn.addEventListener("click", () =>
            setReplyTarget(postId, d.id, cReplyBtn.dataset.from)
          );
        }
        container.appendChild(div);
      });
      commentCounts.set(postId, count);
      const el = document.getElementById("replyCount-" + postId);
      if (el) el.textContent = count;
      // Backfill: if the displayed count was wrong (old post without commentCount field),
      // write the real count back so next page load shows it without a click.
      if (el && el.dataset.backfilled !== "1") {
        el.dataset.backfilled = "1";
        updateDoc(doc(db, "subreddits", subredditId, "posts", postId), {
          commentCount: count
        }).catch(() => {});
        syncFeedPostPatch(postId, { commentCount: count }).catch(() => {});
      }
    }
  );
  replyUnsubs.set(postId, unsub);
}

loadSubreddit();
