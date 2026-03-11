import { db, getDeviceId, getMyNickname, setMyNickname, nicknames, timeAgo, hashPassword, showToast, escapeHtml, initAdminHash, setAdminSession, verifyAdminSession, setModSession, verifyModSession } from "./firebase-config.js";
import { containsNSFW, isForbiddenUsername } from "./filter.js";
import {
  collection, addDoc, getDocs, query, onSnapshot,
  serverTimestamp, updateDoc, doc, increment,
  arrayUnion, arrayRemove, where, deleteDoc, getDoc, setDoc
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

const deviceId = getDeviceId();
const subSlug = new URLSearchParams(window.location.search).get("sub");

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

const AWARDS = [
  { key: "fire",      emoji: "🔥", label: "Fire" },
  { key: "facts",     emoji: "💯", label: "Facts" },
  { key: "love",      emoji: "❤️", label: "Love" },
  { key: "funny",     emoji: "😂", label: "Funny" },
  { key: "mindblown", emoji: "🤯", label: "Mind blown" },
];

/* ── LOAD SUBREDDIT ── */
async function loadSubreddit() {
  if (!subSlug) { window.location.href = "/"; return; }

  // Register expected admin hash before verifying session
  await initAdminHash("@BosS@2027");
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

  applyBranding();
  renderSidebar();
  startPostListener();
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
  if (joined.includes(subredditId)) { btn.textContent = "Joined"; btn.classList.add("joined"); }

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

  document.getElementById("sidebarAbout").innerHTML = `
    <h3 class="sidebar-title">About r/${escapeHtml(s.name)}</h3>
    <p class="sidebar-desc">${escapeHtml(s.description)}</p>
    <div class="sidebar-meta">
      ${s.isDefault ? "⚡ Default community" : "🌱 Student-created community"}
    </div>
  `;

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
  if (isMod) {
    panel.innerHTML = `
      <h4 class="sidebar-section-title">👑 Mod Panel</h4>
      <p style="margin-bottom:10px;font-size:12px;color:#878a8c">You are the moderator of r/${escapeHtml(subredditData.name)}</p>
      <button class="btn-ghost full-width" onclick="editDescription()" style="margin-bottom:6px">✏️ Edit Description</button>
      <button class="btn-ghost full-width" onclick="editRules()">📋 Edit Rules</button>
    `;
  } else if (isAdmin) {
    panel.innerHTML = `
      <h4 class="sidebar-section-title">👑 Admin Panel</h4>
      <p style="margin-bottom:10px;font-size:12px;color:#FF4500">Site admin mode active</p>
    `;
  } else {
    panel.innerHTML = `
      <h4 class="sidebar-section-title">🛡️ Moderation</h4>
      <button class="btn-ghost full-width" onclick="loginMod()">Login as Mod</button>
    `;
  }
}

/* ── JOIN ── */
window.toggleJoinSub = function() {
  const joined = JSON.parse(localStorage.getItem("joinedSubs") || "[]");
  const btn = document.getElementById("joinBtn");
  const idx = joined.indexOf(subredditId);
  if (idx === -1) {
    joined.push(subredditId);
    btn.textContent = "Joined";
    btn.classList.add("joined");
    showToast(`Joined r/${subredditData.name}! ⭐`);
  } else {
    joined.splice(idx, 1);
    btn.textContent = "Join";
    btn.classList.remove("joined");
  }
  localStorage.setItem("joinedSubs", JSON.stringify(joined));
};

/* ── MOD LOGIN ── */
window.loginMod = async function() {
  const pass = prompt(`Enter mod password for r/${subredditData.name}:`);
  if (!pass) return;
  const hash = await hashPassword(pass);
  if (hash === subredditData.modPasswordHash) {
    isMod = true;
    await setModSession(subSlug, subredditData.modPasswordHash);
    showToast("👑 Mod access granted!");
    renderModPanel();
    render();
  } else {
    showToast("Wrong password.", "error");
  }
};

window.editDescription = async function() {
  const newDesc = prompt("New description:", subredditData.description);
  if (!newDesc || newDesc.trim() === subredditData.description) return;
  const trimmed = newDesc.trim().slice(0, 500);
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
  onSnapshot(
    collection(db, "subreddits", subredditId, "posts"),
    snap => {
      const incoming = [];
      snap.forEach(d => incoming.push({ ...d.data(), id: d.id }));

      if (lastKnownCount > 0 && incoming.length > lastKnownCount && window.scrollY > 300) {
        pendingPosts = incoming;
        const diff = incoming.length - lastKnownCount;
        const banner = document.getElementById("newPostsBanner");
        if (banner) {
          banner.textContent = `↑ ${diff} new post${diff > 1 ? "s" : ""} — click to see`;
          banner.style.display = "block";
        }
      } else {
        allPosts = incoming;
        lastKnownCount = allPosts.length;
        pendingPosts = null;
        render();
      }
    },
    err => console.error("Posts listener error:", err)
  );
}

window.dismissNewPostsBanner = function() {
  if (pendingPosts) {
    allPosts = pendingPosts;
    lastKnownCount = allPosts.length;
    pendingPosts = null;
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  const banner = document.getElementById("newPostsBanner");
  if (banner) banner.style.display = "none";
};

/* ── SEARCH ── */
window.updateSearch = function(val) {
  searchQuery = val.trim().toLowerCase();
  const clearBtn = document.getElementById("postSearchClear");
  if (clearBtn) clearBtn.style.display = val ? "block" : "none";
  render();
};

/* ── FILTER ── */
window.setFilter = function(type) {
  currentFilter = type;
  document.querySelectorAll(".filter-btn").forEach(b => b.classList.remove("active"));
  document.getElementById("filter-" + type)?.classList.add("active");
  render();
};

/* ── CHAR COUNTER ── */
window.updateCharCount = function(textarea) {
  const counter = document.getElementById("charCounter");
  if (!counter) return;
  const len = textarea.value.length;
  counter.textContent = `${len} / 400`;
  counter.className = "char-counter" + (len >= 400 ? " danger" : len >= 350 ? " warn" : "");
};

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
  if (!checkCooldown("post")) return;

  const flair = document.getElementById("flairInput").value.trim();
  const message = document.getElementById("messageInput").value.trim();
  if (!message) return;

  if (containsNSFW(message)) {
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
    await addDoc(collection(db, "subreddits", subredditId, "posts"), {
      flair: flair || subredditData.name,
      message,
      from: myNick,
      authorId: deviceId,
      likes: 0,
      likedBy: [],
      dislikedBy: [],
      awards: {},
      awardedBy: [],
      createdAt: serverTimestamp(),
      pinned: false,
      subredditSlug: subSlug,
      subredditName: subredditData.name
    });

    document.getElementById("flairInput").value = "";
    document.getElementById("messageInput").value = "";
    document.getElementById("charCounter").textContent = "0 / 400";
    document.getElementById("charCounter").className = "char-counter";
    document.getElementById("postForm").style.display = "none";
    showToast("Posted! 🎉");
  } catch (_) {
    showToast("Post failed. Please try again.", "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "Post";
  }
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
  } else {
    await updateDoc(ref, { likes: increment(1), likedBy: arrayUnion(deviceId) });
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
  } else {
    await updateDoc(ref, { likes: increment(-1), dislikedBy: arrayUnion(deviceId) });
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

/* ── SHARE ── */
window.sharePost = function() {
  const url = window.location.href;
  if (navigator.clipboard) {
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
    await updateDoc(doc(db, "subreddits", subredditId, "posts", id), {
      message: "[Removed by moderator]",
      flair: ""
    });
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
    showToast(`🚫 ${authorName} has been blocked.`);
  } catch (_) {
    showToast("Block failed. Please try again.", "error");
  }
};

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

  if (sorted.length === 0) {
    list.innerHTML = `<div class="empty-state">No posts yet — be the first to post in r/${escapeHtml(subredditData?.name)}!</div>`;
    return;
  }

  sorted.forEach(p => {
    const upvoted = (p.likedBy || []).includes(deviceId);
    const downvoted = (p.dislikedBy || []).includes(deviceId);
    const card = document.createElement("div");
    card.className = "post-card" + (p.pinned ? " pinned" : "");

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
        <span class="vote-score" style="color:${upvoted ? "#FF4500" : downvoted ? "#7193ff" : "#1c1c1c"}">${p.likes || 0}</span>
        <button class="vote-btn down ${downvoted ? "voted-down" : ""}" onclick="downvote('${p.id}'); event.stopPropagation()">▼</button>
      </div>
      <div class="post-content-col">
        ${p.pinned ? `<div class="pin-badge">📌 Pinned by moderator</div>` : ""}
        <div class="post-meta">
          ${p.flair && !isRemoved ? `<span class="post-flair" style="background:${subredditData?.color || "#FF4500"}">${escapeHtml(p.flair)}</span>` : ""}
          Posted by ${authorLink}
          <span>•</span>
          <span>${timeAgo(p.createdAt)}</span>
        </div>
        <div class="post-text${isRemoved ? " removed-post" : ""}">${escapeHtml(p.message || "")}</div>
        ${!isRemoved ? `<div class="award-row">${awardsHtml}</div>` : ""}
        <div class="post-actions">
          <span class="action-btn" onclick="toggleReplies('${p.id}'); event.stopPropagation()">
            💬 <span id="replyCount-${p.id}">0</span> Comments
          </span>
          ${!isRemoved ? `<span class="action-btn" onclick="sharePost(); event.stopPropagation()">🔗 Share</span>` : ""}
          ${modActions}${blockAction}
        </div>
        <div id="replySection-${p.id}" style="display:none" class="reply-section">
          <div class="replies" id="replies-${p.id}"></div>
          ${!isBlocked ? `<div class="reply-input-row">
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
    list.appendChild(card);
    loadReplies(p.id);
  });
}

/* ── REPLIES ── */
window.toggleReplies = function(id) {
  const s = document.getElementById("replySection-" + id);
  s.style.display = s.style.display === "none" ? "block" : "none";
};

window.addReply = async function(postId) {
  if (isBlocked) { showToast("You are restricted from posting.", "error"); return; }
  if (!checkCooldown("comment")) return;
  const input = document.getElementById("replyInput-" + postId);
  const text = input.value.trim();
  if (!text) return;
  if (containsNSFW(text)) {
    showToast("⚠️ Comment contains inappropriate language. Keep it respectful!", "error");
    return;
  }
  const myNick = getMyNickname();
  await addDoc(collection(db, "subreddits", subredditId, "posts", postId, "comments"), {
    text,
    from: myNick,
    authorId: deviceId,
    createdAt: serverTimestamp()
  });
  input.value = "";
};

function loadReplies(postId) {
  onSnapshot(
    collection(db, "subreddits", subredditId, "posts", postId, "comments"),
    snap => {
      const container = document.getElementById("replies-" + postId);
      if (!container) return;
      container.innerHTML = "";
      let count = 0;
      const canModerate = isMod || isAdmin;
      snap.forEach(d => {
        count++;
        const r = d.data();
        const div = document.createElement("div");
        div.className = "reply-card";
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
        div.innerHTML = `
          <div class="reply-meta">
            ${authorLink} • ${timeAgo(r.createdAt)}
            ${canModerate ? `<span class="action-btn delete reply-delete" onclick="deleteComment('${postId}','${d.id}')">🗑</span>` : ""}
            ${blockReplyAction}
          </div>
          <div class="reply-text">${escapeHtml(r.text || "")}</div>`;
        // Attach listener safely
        const cBlockBtn = div.querySelector(".js-block-comment");
        if (cBlockBtn) {
          cBlockBtn.addEventListener("click", () =>
            blockUser(cBlockBtn.dataset.authorId, cBlockBtn.dataset.authorName)
          );
        }
        container.appendChild(div);
      });
      const el = document.getElementById("replyCount-" + postId);
      if (el) el.innerText = count;
    }
  );
}

loadSubreddit();
