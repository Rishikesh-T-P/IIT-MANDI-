import { db, getDeviceId, getMyNickname, setMyNickname, nicknames, showToast, timeAgo, escapeHtml } from "./firebase-config.js";
import { isForbiddenUsername } from "./filter.js";
import {
  collectionGroup, query, where, getDocs, limit
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

const myId = getDeviceId();
const params = new URLSearchParams(window.location.search);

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
      `<p style="color:#878a8c">Could not load profile.<br>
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
  document.getElementById("statPosts").textContent    = visiblePosts.length;
  document.getElementById("statComments").textContent = comments.length;
  document.getElementById("statLikes").textContent    = totalLikes;

  if (isOwnProfile) {
    document.getElementById("youBadge").style.display = "inline-flex";
    document.getElementById("profileActions").innerHTML = `
      <button type="button" class="btn-primary" onclick="openNicknameModal()">✏️ Edit Nickname</button>
    `;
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
  document.getElementById("ptab-posts").classList.toggle("active",    tab === "posts");
  document.getElementById("ptab-comments").classList.toggle("active", tab === "comments");
};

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
    showToast("⚠️ That nickname is not allowed. Avoid names like 'admin', 'mod', 'owner', or inappropriate words.", "error");
    return;
  }
  setMyNickname(val);
  document.getElementById("profileName").textContent   = val;
  document.getElementById("profileAvatar").textContent = pickAvatar(val);
  closeNicknameModal();
  showToast("Nickname updated! ✨");
};
window.randomizeNickname = function() {
  document.getElementById("nicknameModalInput").value =
    nicknames[Math.floor(Math.random() * nicknames.length)];
};

/* ── User-to-user block (client-side) ── */
window.toggleBlockUser = function(userId, userNick) {
  const blocked = JSON.parse(localStorage.getItem("blockedUserIds") || "[]");
  const idx = blocked.indexOf(userId);
  const btn = document.getElementById("blockUserBtn");
  const msgBtn = document.getElementById("profileMsgBtn");
  if (idx === -1) {
    if (!confirm(`Block "${userNick}"? You won't see their messages and they won't be able to message you.`)) return;
    blocked.push(userId);
    localStorage.setItem("blockedUserIds", JSON.stringify(blocked));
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
