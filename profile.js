import { db, getDeviceId, getMyNickname, setMyNickname, nicknames, showToast, timeAgo, escapeHtml, getStreak } from "./firebase-config.js";
import { isForbiddenUsername } from "./filter.js";
import { getNotifPrefs, saveNotifPrefs } from "./notifications-2.js";
import { openShareSheet, getRefLink, showQrOverlay } from "./share.js";
import {
  REFERRAL_TIERS, STREAK_TIERS, REWARD_THEMES, HOSTELS, canonicalHostel, NICK_COLORS,
  getRewardState, unlockedThemes, applyRewardTheme, setNickColor, setHostel
} from "./rewards.js";
import {
  collectionGroup, query, where, getDocs, limit
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

const myId = getDeviceId();
const params = new URLSearchParams(window.location.search);

function computeBadges(posts, comments, karma, streak) {
  const b = [];
  if (posts.length >= 1)  b.push({ icon: "🏅", name: "First Post", desc: "Posted for the first time" });
  if (posts.length >= 10) b.push({ icon: "✍️", name: "Prolific", desc: "10+ posts" });
  if (posts.length >= 50) b.push({ icon: "📝", name: "Storyteller", desc: "50+ posts" });
  if (comments.length >= 10) b.push({ icon: "💬", name: "Conversationalist", desc: "10+ comments" });
  if (comments.length >= 50) b.push({ icon: "🗣️", name: "Debater", desc: "50+ comments" });
  if (karma >= 50)  b.push({ icon: "⭐", name: "Rising Star", desc: "50+ karma" });
  if (karma >= 200) b.push({ icon: "👑", name: "Karma King", desc: "200+ karma" });
  if (streak >= 3)  b.push({ icon: "🔥", name: "On Fire", desc: "3-day streak" });
  if (streak >= 7)  b.push({ icon: "💎", name: "Streak Master", desc: "7-day streak" });
  // Night owl: check if any post was created between 12am-5am
  const nightPosts = posts.filter(p => {
    if (!p.createdAt) return false;
    const h = new Date(p.createdAt.seconds * 1000).getHours();
    return h >= 0 && h < 5;
  });
  if (nightPosts.length >= 3) b.push({ icon: "🦉", name: "Night Owl", desc: "3+ posts between midnight and 5am" });
  return b;
}

// Support ?id=DEVICE_ID (primary) and ?nick=NICKNAME (legacy fallback)
const profileId  = params.get("id")   || "";
const profileNick = params.get("nick") || "";

// If no params at all, show own profile
const targetId   = profileId || myId;
const isOwnProfile = targetId === myId;

let displayNick = isOwnProfile ? getMyNickname() : (profileNick || "");
let currentTab  = "posts";

const AVATARS = ["🐼","🐯","🦉","🦋","🦅","🐺","🦁","🐸","🦊","🐙","🦄","🦀","🦩","🐬","🦚"];

function pickAvatar(nick) {
  if (!nick) return "👤";
  // Try to extract an emoji from the nickname itself
  const m = nick.match(/\p{Emoji_Presentation}/u);
  if (m) return m[0];
  const idx = (nick.length + (nick.charCodeAt(0) || 0)) % AVATARS.length;
  return AVATARS[idx];
}

async function loadProfile() {
  try {
    let posts = [];
    let comments = [];

    if (profileId) {
      // Primary: query by authorId (works for all posts created after the feature was added)
      const [postsSnap, commentsSnap] = await Promise.all([
        getDocs(query(collectionGroup(db, "posts"),    where("authorId", "==", profileId), limit(50))),
        getDocs(query(collectionGroup(db, "comments"), where("authorId", "==", profileId), limit(50)))
      ]);
      postsSnap.forEach(d => posts.push({ ...d.data(), id: d.id }));
      commentsSnap.forEach(d => comments.push({ ...d.data(), id: d.id }));
      // Derive nickname from most recent post/comment if not in URL
      if (!displayNick) {
        const all = [...posts, ...comments].sort((a, b) =>
          (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
        displayNick = all[0]?.from || "Anonymous";
      }
    } else if (profileNick) {
      // Legacy: query by nickname
      const snap = await getDocs(
        query(collectionGroup(db, "posts"), where("from", "==", profileNick))
      );
      snap.forEach(d => posts.push({ ...d.data(), id: d.id }));
      displayNick = profileNick;
    } else {
      window.location.href = "/";
      return;
    }

    renderProfile(posts, comments);
  } catch (err) {
    console.error("Profile load error:", err);
    document.getElementById("profileLoading").innerHTML =
      `<p style="color:var(--text3)">Could not load profile.<br>
       <small style="font-size:11px;opacity:.7">Please try refreshing the page.</small><br>
       <a href="/" class="btn-primary" style="display:inline-block;margin-top:12px">← Go Home</a></p>`;
  }
}

function renderProfile(posts, comments) {
  document.getElementById("profileLoading").style.display = "none";

  // Filter out removed posts
  const visiblePosts = posts.filter(p => p.message && p.message !== "[Removed by moderator]");

  // Update metadata
  document.title = `${displayNick || "Anonymous"} — IIT Mandi Campus`;
  document.getElementById("profileName").textContent = displayNick || "Anonymous";
  document.getElementById("profileAvatar").textContent = pickAvatar(displayNick);

  const totalLikes = visiblePosts.reduce((s, p) => s + (p.likes || 0), 0);
  const karma = totalLikes + (comments.length * 2);
  document.getElementById("statPosts").textContent    = visiblePosts.length;
  document.getElementById("statComments").textContent = comments.length;
  document.getElementById("statKarma").textContent    = karma;

  if (isOwnProfile) {
    const streak = getStreak();
    if (streak > 0) {
      document.getElementById("streakStat").style.display = "";
      document.getElementById("statStreak").textContent = streak;
    }
  }

  // Compute and display achievement badges
  const badges = computeBadges(visiblePosts, comments, karma, isOwnProfile ? getStreak() : 0);
  const badgesEl = document.getElementById("profileBadges");
  if (badgesEl && badges.length > 0) {
    badgesEl.style.display = "flex";
    badgesEl.innerHTML = badges.map(b => `<span class="profile-badge" title="${b.desc}">${b.icon} ${b.name}</span>`).join("");
  }

  if (isOwnProfile) {
    document.getElementById("youBadge").style.display = "inline-flex";
    document.getElementById("profileActions").innerHTML = `
      <button type="button" class="btn-primary" onclick="openNicknameModal()">✏️ Edit Nickname</button>
    `;
    document.getElementById("ptab-rewards").style.display = "";
    document.getElementById("ptab-settings").style.display = "";
  } else {
    const blockedUsers = JSON.parse(localStorage.getItem("blockedUserIds") || "[]");
    const isBlocked = blockedUsers.includes(targetId);
    document.getElementById("profileActions").innerHTML = `
      <a href="chat.html?to=${encodeURIComponent(targetId)}&nick=${encodeURIComponent(displayNick)}"
         class="btn-primary profile-msg-btn" id="profileMsgBtn"
         ${isBlocked ? 'style="display:none"' : ''}>💬 Send Message</a>
      <button type="button" class="btn-block-user ${isBlocked ? "blocked" : ""}" id="blockUserBtn"
        onclick="toggleBlockUser('${targetId}', '${displayNick.replace(/'/g, "\\'")}')">
        ${isBlocked ? "🔓 Unblock User" : "🚫 Block User"}
      </button>
    `;
  }

  document.getElementById("profilePage").style.display = "block";

  renderPosts(visiblePosts);
  renderComments(comments);
}

function renderPosts(posts) {
  const el = document.getElementById("profilePostsList");
  if (posts.length === 0) {
    el.innerHTML = `<div class="empty-state">No posts yet.</div>`;
    return;
  }
  const sorted = [...posts].sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
  el.innerHTML = sorted.map(p => `
    <div class="profile-post-card" onclick="window.location.href='r.html?sub=${encodeURIComponent(p.subredditSlug || '')}'">
      <div class="profile-post-meta">
        ${p.flair ? `<span class="post-flair" style="background:${p.subredditColor || "#FF4500"}">${escapeHtml(p.flair)}</span>` : ""}
        <span class="post-sub-tag">r/${escapeHtml(p.subredditName || p.subredditSlug || "unknown")}</span>
        <span class="profile-ts">${timeAgo(p.createdAt)}</span>
      </div>
      <div class="profile-post-text">${escapeHtml(p.message || "")}</div>
      <div class="profile-post-footer">
        <span>⬆️ ${p.likes || 0} upvotes</span>
        <span class="profile-view-link">View post →</span>
      </div>
    </div>
  `).join("");
}

function renderComments(comments) {
  const el = document.getElementById("profileCommentsList");
  if (comments.length === 0) {
    el.innerHTML = `<div class="empty-state">No comments yet.</div>`;
    return;
  }
  const sorted = [...comments].sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
  el.innerHTML = sorted.map(c => `
    <div class="profile-post-card">
      <div class="profile-post-meta">
        <span class="profile-comment-label">💬 Comment</span>
        <span class="profile-ts">${timeAgo(c.createdAt)}</span>
      </div>
      <div class="profile-post-text">${escapeHtml(c.text || "")}</div>
    </div>
  `).join("");
}

window.switchProfileTab = function(tab) {
  currentTab = tab;
  document.getElementById("profilePostsSection").style.display    = tab === "posts"    ? "block" : "none";
  document.getElementById("profileCommentsSection").style.display = tab === "comments" ? "block" : "none";
  document.getElementById("profileSavedSection").style.display    = tab === "saved"    ? "block" : "none";
  document.getElementById("profileRewardsSection").style.display  = tab === "rewards"  ? "block" : "none";
  document.getElementById("profileSettingsSection").style.display = tab === "settings" ? "block" : "none";
  document.getElementById("ptab-posts").classList.toggle("active",    tab === "posts");
  document.getElementById("ptab-comments").classList.toggle("active", tab === "comments");
  document.getElementById("ptab-saved").classList.toggle("active",    tab === "saved");
  document.getElementById("ptab-rewards").classList.toggle("active",  tab === "rewards");
  document.getElementById("ptab-settings").classList.toggle("active", tab === "settings");
  if (tab === "saved") renderSavedPosts();
  if (tab === "rewards") renderRewards();
  if (tab === "settings") renderSettings();
};

/* ── REWARDS TAB ─────────────────────────────────────────────────────────── */
async function renderRewards() {
  const body = document.getElementById("profileRewardsBody");
  const state = await getRewardState(true);
  const next = REFERRAL_TIERS.find(t => state.activated < t.need);
  const prevNeed = [...REFERRAL_TIERS].reverse().find(t => state.activated >= t.need)?.need || 0;
  const pct = next ? Math.round(((state.activated - prevNeed) / (next.need - prevNeed)) * 100) : 100;
  const refLink = await getRefLink("/");
  const currentTheme = localStorage.getItem("theme") || "auto";
  const unlocked = new Set(unlockedThemes(state).map(t => t.id));
  const myColor = localStorage.getItem("nickColor") || "";

  body.innerHTML = `
    <div class="profile-post-card" style="cursor:default">
      <h3 style="margin:0 0 4px;font-size:15px">🎁 Invite friends, earn rewards</h3>
      <p style="font-size:13px;color:var(--text2);margin:0 0 10px">
        <b style="color:var(--accent2)">${state.activated}</b> friend${state.activated === 1 ? "" : "s"} joined through your link
        ${next ? `· <b>${next.need - state.activated}</b> more for <b>${next.emoji} ${next.name}</b>` : "· all tiers earned 👑"}
      </p>
      <div class="reward-progress"><div class="reward-progress-fill" style="width:${pct}%"></div></div>
      ${REFERRAL_TIERS.map(t => `
        <div class="reward-tier ${state.activated >= t.need ? "earned" : "locked"}">
          <span class="reward-tier-emoji">${t.emoji}</span>
          <div><div class="reward-tier-name">${t.name}</div><div class="reward-tier-desc">${t.unlock}</div></div>
          <span class="reward-tier-need">${state.activated >= t.need ? "✓ earned" : t.need + " invite" + (t.need > 1 ? "s" : "")}</span>
        </div>`).join("")}
      <div style="display:flex;gap:8px;margin-top:12px">
        <button type="button" class="btn-primary" style="flex:1" id="rwShareBtn">📲 Share invite link</button>
        <button type="button" class="btn-ghost" id="rwQrBtn">🔳 QR</button>
        <button type="button" class="btn-ghost" id="rwCopyBtn">📋</button>
      </div>
      <p style="font-size:12px;color:var(--text3);margin:10px 0 0">
        A friend counts after they open your link and come back the next day (or install the app).
        <a href="leaderboard.html">See the leaderboard →</a>
      </p>
    </div>

    <div class="profile-post-card" style="cursor:default">
      <h3 style="margin:0 0 10px;font-size:15px">🎨 Exclusive themes</h3>
      <div class="theme-pick-row">
        ${REWARD_THEMES.map(t => `
          <button type="button" class="theme-pick ${currentTheme === t.id ? "active" : ""} ${unlocked.has(t.id) ? "" : "locked"}" data-theme-id="${t.id}">
            ${t.emoji} ${t.name} ${unlocked.has(t.id) ? "" : "🔒"}
          </button>`).join("")}
      </div>
      <p style="font-size:12px;color:var(--text3);margin:8px 0 0">Aurora &amp; Parashar unlock at 5 invites · Midnight+ at a 14-day streak</p>
    </div>

    <div class="profile-post-card" style="cursor:default">
      <h3 style="margin:0 0 10px;font-size:15px">✨ Nickname color ${state.activated >= 3 ? "" : "🔒 (3 invites)"}</h3>
      <div class="nick-color-row">
        ${NICK_COLORS.map(c => `
          <button type="button" class="nick-color-dot ${myColor === c ? "active" : ""}" data-color="${c}" title="${c}">
            <span class="nick-${c}">Aa</span>
          </button>`).join("")}
        <button type="button" class="nick-color-dot ${myColor === "" ? "active" : ""}" data-color="" title="Default">✕</button>
      </div>
    </div>

    <div class="profile-post-card" style="cursor:default">
      <h3 style="margin:0 0 6px;font-size:15px">🏠 Rep your hostel</h3>
      <p style="font-size:12.5px;color:var(--text2);margin:0 0 10px">Every friend you invite scores for your hostel on the <a href="leaderboard.html">hostel leaderboard</a>.</p>
      <select id="rwHostelSel" class="nav-search" style="width:100%;max-width:280px">
        <option value="">— pick your hostel —</option>
        ${HOSTELS.map(h => `<option value="${h}" ${canonicalHostel(state.hostel) === h ? "selected" : ""}>${h}</option>`).join("")}
      </select>
    </div>`;

  document.getElementById("rwShareBtn").addEventListener("click", () => openShareSheet({ context: "reward", path: "/" }));
  document.getElementById("rwQrBtn").addEventListener("click", () => showQrOverlay(refLink));
  document.getElementById("rwCopyBtn").addEventListener("click", () => {
    navigator.clipboard?.writeText(refLink).then(() => showToast("📋 Invite link copied!"));
  });
  body.querySelectorAll("[data-theme-id]").forEach(btn => btn.addEventListener("click", () => {
    if (applyRewardTheme(btn.dataset.themeId, state)) renderRewards();
  }));
  body.querySelectorAll("[data-color]").forEach(btn => btn.addEventListener("click", () => {
    if (setNickColor(btn.dataset.color, state)) renderRewards();
  }));
  document.getElementById("rwHostelSel").addEventListener("change", (e) => {
    if (e.target.value) setHostel(e.target.value);
  });
}

/* ── SETTINGS TAB (own profile) ── */
function renderSettings() {
  const prefs = getNotifPrefs();
  const quietEnabled = document.getElementById("setQuietEnabled");
  const quietStart = document.getElementById("setQuietStart");
  const quietEnd = document.getElementById("setQuietEnd");
  const muteDm = document.getElementById("setMuteDm");
  const muteComments = document.getElementById("setMuteComments");
  const muteRandom = document.getElementById("setMuteRandom");

  quietEnabled.checked = !!prefs.quietEnabled;
  quietStart.value = prefs.quietStart || "23:00";
  quietEnd.value = prefs.quietEnd || "07:00";
  muteDm.checked = !!prefs.muteDm;
  muteComments.checked = !!prefs.muteComments;
  muteRandom.checked = !!prefs.muteRandom;

  const save = () => {
    saveNotifPrefs({
      ...getNotifPrefs(),
      quietEnabled: quietEnabled.checked,
      quietStart: quietStart.value || "23:00",
      quietEnd: quietEnd.value || "07:00",
      muteDm: muteDm.checked,
      muteComments: muteComments.checked,
      muteRandom: muteRandom.checked
    });
  };
  [quietEnabled, quietStart, quietEnd, muteDm, muteComments, muteRandom].forEach(el => { el.onchange = save; });

  renderMutedCommunities();
  renderBlockedUsers();
}

function renderMutedCommunities() {
  const el = document.getElementById("mutedCommunitiesList");
  const muted = getNotifPrefs().mutedCommunities || [];
  if (!muted.length) {
    el.innerHTML = `<span style="color:var(--text3)">None — you get reply notifications from every community.</span>`;
    return;
  }
  el.innerHTML = "";
  muted.forEach(slug => {
    const chip = document.createElement("span");
    chip.style.cssText = "display:inline-flex;align-items:center;gap:6px;padding:3px 10px;border:1px solid var(--border);border-radius:16px";
    chip.innerHTML = `🔕 r/${escapeHtml(slug)} <button style="background:none;border:none;cursor:pointer;color:var(--text2);font-size:13px;padding:0" title="Unmute" aria-label="Unmute r/${escapeHtml(slug)}">✕</button>`;
    chip.querySelector("button").onclick = () => {
      const prefs = getNotifPrefs();
      prefs.mutedCommunities = (prefs.mutedCommunities || []).filter(s => s !== slug);
      saveNotifPrefs(prefs);
      renderMutedCommunities();
      showToast(`r/${slug} unmuted.`);
    };
    el.appendChild(chip);
  });
}

function renderBlockedUsers() {
  const el = document.getElementById("blockedUsersList");
  const blocked = JSON.parse(localStorage.getItem("blockedUserIds") || "[]");
  const nicks = JSON.parse(localStorage.getItem("blockedUserNicks") || "{}");
  if (!blocked.length) {
    el.innerHTML = `<span style="color:var(--text3)">You haven't blocked anyone.</span>`;
    return;
  }
  el.innerHTML = "";
  blocked.forEach(id => {
    const row = document.createElement("div");
    row.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:10px";
    const label = nicks[id] || (id.slice(0, 8) + "…");
    row.innerHTML = `<span>🚫 ${escapeHtml(label)}</span><button class="btn-ghost" style="padding:4px 12px;font-size:12px">Unblock</button>`;
    row.querySelector("button").onclick = () => {
      const ids = JSON.parse(localStorage.getItem("blockedUserIds") || "[]").filter(x => x !== id);
      localStorage.setItem("blockedUserIds", JSON.stringify(ids));
      delete nicks[id];
      localStorage.setItem("blockedUserNicks", JSON.stringify(nicks));
      renderBlockedUsers();
      showToast(`${label} unblocked.`);
    };
    el.appendChild(row);
  });
}

/* ── IDENTITY BACKUP / RESTORE (full localStorage snapshot) ── */
window.exportIdentity = function() {
  const data = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    data[key] = localStorage.getItem(key);
  }
  const bundle = {
    app: "iitmandi-campus",
    version: 1,
    exportedAt: new Date().toISOString(),
    data
  };
  const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `iitmandi-campus-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
  showToast("💾 Backup downloaded. Keep it somewhere safe!");
};

document.getElementById("identityImportFile")?.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  e.target.value = "";
  if (!file) return;
  try {
    const bundle = JSON.parse(await file.text());
    if (bundle.app !== "iitmandi-campus" || !bundle.data) {
      showToast("That doesn't look like a Campus backup file.", "error");
      return;
    }
    if (!confirm("Restore this backup? Your current identity on this device will be replaced.")) return;
    Object.entries(bundle.data).forEach(([key, value]) => {
      try { localStorage.setItem(key, value); } catch (_) {}
    });
    showToast("✅ Backup restored! Reloading…");
    setTimeout(() => window.location.reload(), 800);
  } catch (_) {
    showToast("Could not read that backup file.", "error");
  }
});

function renderSavedPosts() {
  const list = document.getElementById("profileSavedList");
  if (!list) return;
  const saved = JSON.parse(localStorage.getItem("savedPosts") || "[]");
  if (!saved.length) {
    list.innerHTML = `<div class="empty-state"><span class="empty-state-icon">🔖</span><div class="empty-state-text">No saved posts yet</div></div>`;
    return;
  }
  list.innerHTML = "";
  saved.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
  saved.forEach(s => {
    const card = document.createElement("div");
    card.className = "profile-post-card";
    card.style.cursor = "pointer";
    card.innerHTML = `
      <div class="profile-post-meta">
        ${s.flair ? `<span class="post-flair" style="background:var(--accent);font-size:11px;padding:1px 8px">${escapeHtml(s.flair)}</span>` : ""}
        <span>r/${escapeHtml(s.subSlug || "")}</span>
        <span>•</span>
        <span>by ${escapeHtml(s.from || "Anonymous")}</span>
      </div>
      <div class="profile-post-text">${escapeHtml(s.message || "")}</div>
      <div class="profile-post-stats">👍 ${s.likes || 0}</div>
    `;
    card.onclick = () => { window.location.href = `r.html?sub=${encodeURIComponent(s.subSlug || "")}&post=${encodeURIComponent(s.postId)}`; };
    list.appendChild(card);
  });
}

/* ── Nickname modal ── */
window.openNicknameModal = function() {
  document.getElementById("nicknameModalInput").value = getMyNickname();
  document.getElementById("nicknameModal").style.display = "flex";
};
window.closeNicknameModal = function() {
  document.getElementById("nicknameModal").style.display = "none";
};
window.saveNickname = function() {
  const val = document.getElementById("nicknameModalInput").value.trim();
  if (!val)         { showToast("Nickname can't be empty.", "error"); return; }
  if (val.length > 30) { showToast("Max 30 characters.", "error"); return; }
  if (isForbiddenUsername(val)) {
    showToast("That nickname is not allowed. Avoid names like 'admin', 'mod', 'owner', or inappropriate words.", "error");
    return;
  }
  setMyNickname(val);
  displayNick = val;
  document.getElementById("profileName").textContent   = val;
  document.getElementById("profileAvatar").textContent = pickAvatar(val);
  // Update URL so refreshing keeps the new nickname
  const url = new URL(window.location);
  url.searchParams.set("nick", val);
  window.history.replaceState(null, "", url);
  closeNicknameModal();
  showToast("Nickname updated!");
};
window.randomizeNickname = function() {
  document.getElementById("nicknameModalInput").value =
    nicknames[Math.floor(Math.random() * nicknames.length)];
};

/* ── User-to-user block (client-side) ── */
function rememberBlockedNick(userId, userNick) {
  try {
    const nicks = JSON.parse(localStorage.getItem("blockedUserNicks") || "{}");
    nicks[userId] = userNick;
    localStorage.setItem("blockedUserNicks", JSON.stringify(nicks));
  } catch (_) {}
}

window.toggleBlockUser = function(userId, userNick) {
  const blocked = JSON.parse(localStorage.getItem("blockedUserIds") || "[]");
  const idx = blocked.indexOf(userId);
  const btn = document.getElementById("blockUserBtn");
  const msgBtn = document.getElementById("profileMsgBtn");
  if (idx === -1) {
    if (!confirm(`Block "${userNick}"? You won't see their messages and they won't be able to message you.`)) return;
    blocked.push(userId);
    localStorage.setItem("blockedUserIds", JSON.stringify(blocked));
    rememberBlockedNick(userId, userNick);
    if (btn) { btn.textContent = "🔓 Unblock User"; btn.classList.add("blocked"); }
    if (msgBtn) msgBtn.style.display = "none";
    showToast(`🚫 ${userNick} blocked.`);
  } else {
    blocked.splice(idx, 1);
    localStorage.setItem("blockedUserIds", JSON.stringify(blocked));
    if (btn) { btn.textContent = "🚫 Block User"; btn.classList.remove("blocked"); }
    if (msgBtn) msgBtn.style.display = "";
    showToast(`${userNick} unblocked.`);
  }
};

loadProfile();

/* ── Accent Color Picker ── */
(function initAccentPicker() {
  const picker = document.getElementById("accentPicker");
  if (!picker) return;
  const accentMap = {
    "#d4704a": { accent2: "#e8895e", bg: "rgba(212,112,74,.12)" },
    "#4a90d4": { accent2: "#6ba8e8", bg: "rgba(74,144,212,.12)" },
    "#4aad5a": { accent2: "#6cc47a", bg: "rgba(74,173,90,.12)" },
    "#9b59b6": { accent2: "#b577d0", bg: "rgba(155,89,182,.12)" },
    "#e84393": { accent2: "#f06aad", bg: "rgba(232,67,147,.12)" },
    "#00cec9": { accent2: "#33e0dc", bg: "rgba(0,206,201,.12)" },
  };
  function applyAccent(color, save) {
    const r = document.documentElement.style;
    r.setProperty("--accent", color);
    const map = accentMap[color];
    if (map) {
      r.setProperty("--accent2", map.accent2);
      r.setProperty("--accent-bg", map.bg);
      if (save) {
        localStorage.setItem("iitmandi_accent2", map.accent2);
        localStorage.setItem("iitmandi_accent_bg", map.bg);
      }
    }
  }
  const dots = picker.querySelectorAll(".accent-dot");
  const current = localStorage.getItem("iitmandi_accent") || "#d4704a";
  if (current !== "#d4704a") applyAccent(current, false);
  dots.forEach(d => {
    if (d.dataset.color === current) d.classList.add("active");
    d.addEventListener("click", () => {
      dots.forEach(x => x.classList.remove("active"));
      d.classList.add("active");
      const color = d.dataset.color;
      localStorage.setItem("iitmandi_accent", color);
      applyAccent(color, true);
    });
  });
})();
