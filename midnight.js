/* =============================================================
   midnight.js — Midnight Mode feed
   Layered entirely on top of existing infrastructure.
   - New Firestore collection: midnight-posts
   - Reported collection:       midnight-reported
   - Time gate from midnight-gate.js
   - 50 posts per window (localStorage), unlimited voting
   ============================================================= */
import {
  db,
  getDeviceId,
  getMyNickname,
  escapeHtml,
  timeAgo,
  showToast,
  trackEvent,
  verifyAdminSession,
  trackFeatureOpen
} from "./firebase-config.js";
trackFeatureOpen("midnight");
import { containsNSFW } from "./filter.js";
import {
  collection,
  doc,
  addDoc,
  setDoc,
  getDoc,
  getDocs,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  updateDoc,
  increment,
  arrayUnion,
  arrayRemove,
  serverTimestamp,
  Timestamp,
  runTransaction,
  writeBatch
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

/* ---------- Constants ---------- */
const COL_POSTS    = "midnight-posts";
const COL_REPORTED = "midnight-reported";
const CONFIG_DOC   = ["config", "midnight"]; // admin kill-switch
const MAX_CHARS    = 280;
const MAX_POSTS    = 50;
const PAGE_SIZE    = 25;

const DAILY_PROMPTS = [
  "Worst mess dish this week — go.",
  "Confess a crush. No names. No hints.",
  "Dumbest thing you did this sem.",
  "Rate your wifi right now.",
  "What's the weirdest thing you've seen on campus?",
  "Hot take on your branch (you'll never say this in daylight).",
  "Which prof secretly runs the campus?",
  "Spill: worst hostel floor and why."
];

/* Rotating teaser lines for the Random Chat CTA — midnight FOMO hooks. */
const RANDOM_CHAT_TEASERS = [
  { title: "Someone's waiting to talk to you 👀", sub: "A stranger on campus just joined. Say hi before they leave." },
  { title: "Your match might already be online 🌙", sub: "Anonymous 1-on-1 chat — no names, no traces." },
  { title: "Too shy to post? Slide into a DM instead", sub: "Get matched with a random student right now." },
  { title: "Midnight confession, 1-on-1", sub: "Tap in. You'll never know who they were." },
 // { title: "3 strangers are online right now", sub: "Tap to get matched instantly — it's quietly hot tonight." },
  { title: "Someone just typed 'hey' into the void", sub: "Be the one who answers. Anonymous chat, campus only." },
  { title: "It's midnight. Who's up with you? 🌙", sub: "Match with a random student and find out." }
];

function pickRandomChatTeaser() {
  return RANDOM_CHAT_TEASERS[Math.floor(Math.random() * RANDOM_CHAT_TEASERS.length)];
}

const deviceId = getDeviceId();
let isAdmin = false;

/* ---------- Storage adapter (Firestore impl) ----------
   Thin surface so we can swap to Supabase later without
   touching UI code. See plan §Scale fallback. */
const midnightStore = {
  async list({ activeOnly = true } = {}) {
    const now = Timestamp.now();
    const q = activeOnly
      ? query(
          collection(db, COL_POSTS),
          where("expiresAt", ">", now),
          orderBy("expiresAt", "desc"),
          limit(PAGE_SIZE)
        )
      : query(collection(db, COL_POSTS), orderBy("createdAt", "desc"), limit(PAGE_SIZE));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  },

  subscribe(cb) {
    const now = Timestamp.now();
    const q = query(
      collection(db, COL_POSTS),
      where("expiresAt", ">", now),
      orderBy("expiresAt", "desc"),
      limit(PAGE_SIZE)
    );
    return onSnapshot(q, (snap) => {
      const items = [];
      snap.forEach((d) => items.push({ id: d.id, ...d.data() }));
      // Client-side sort by createdAt desc (composite index not needed)
      items.sort((a, b) => {
        const at = a.createdAt?.toMillis?.() || 0;
        const bt = b.createdAt?.toMillis?.() || 0;
        return bt - at;
      });
      cb(items);
    });
  },

  async create({ message, sessionDay, expiresAt }) {
    const ref = await addDoc(collection(db, COL_POSTS), {
      message,
      authorId: deviceId,
      from: getMyNickname() || "anon",
      likes: 0,
      likedBy: [],
      dislikedBy: [],
      createdAt: serverTimestamp(),
      expiresAt: Timestamp.fromDate(expiresAt),
      sessionDay,
      reportCount: 0,
      replyCount: 0
    });
    return ref.id;
  },

  async deletePost(id) {
    await deleteDoc(doc(db, COL_POSTS, id));
  },

  subscribeReplies(postId, cb) {
    const q = query(
      collection(db, COL_POSTS, postId, "replies"),
      orderBy("createdAt", "asc"),
      limit(100)
    );
    return onSnapshot(q, (snap) => {
      const items = [];
      snap.forEach((d) => items.push({ id: d.id, ...d.data() }));
      cb(items);
    });
  },

  async createReply(postId, { message, expiresAt }) {
    const ref = await addDoc(collection(db, COL_POSTS, postId, "replies"), {
      message,
      authorId: deviceId,
      from: getMyNickname() || "anon",
      createdAt: serverTimestamp(),
      expiresAt: Timestamp.fromDate(expiresAt)
    });
    await updateDoc(doc(db, COL_POSTS, postId), { replyCount: increment(1) }).catch(() => {});
    return ref.id;
  },

  async deleteReply(postId, replyId) {
    await deleteDoc(doc(db, COL_POSTS, postId, "replies", replyId));
    await updateDoc(doc(db, COL_POSTS, postId), { replyCount: increment(-1) }).catch(() => {});
  },

  async vote(id, direction /* "up" | "down" */) {
    const ref = doc(db, COL_POSTS, id);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const d = snap.data();
    const up   = (d.likedBy    || []).includes(deviceId);
    const down = (d.dislikedBy || []).includes(deviceId);

    if (direction === "up") {
      if (up) {
        await updateDoc(ref, { likes: increment(-1), likedBy: arrayRemove(deviceId) });
      } else if (down) {
        await updateDoc(ref, { likes: increment(2), likedBy: arrayUnion(deviceId), dislikedBy: arrayRemove(deviceId) });
      } else {
        await updateDoc(ref, { likes: increment(1), likedBy: arrayUnion(deviceId) });
      }
    } else {
      if (down) {
        await updateDoc(ref, { likes: increment(1), dislikedBy: arrayRemove(deviceId) });
      } else if (up) {
        await updateDoc(ref, { likes: increment(-2), dislikedBy: arrayUnion(deviceId), likedBy: arrayRemove(deviceId) });
      } else {
        await updateDoc(ref, { likes: increment(-1), dislikedBy: arrayUnion(deviceId) });
      }
    }
  },

  async report(id) {
    // Atomic: move into midnight-reported, delete original.
    const src = doc(db, COL_POSTS, id);
    return runTransaction(db, async (tx) => {
      const snap = await tx.get(src);
      if (!snap.exists()) return false;
      const data = snap.data();
      const adminExpiresAt = new Date();
      adminExpiresAt.setDate(adminExpiresAt.getDate() + 1); // +24h
      tx.set(doc(db, COL_REPORTED, id), {
        ...data,
        reportedAt: serverTimestamp(),
        reportedBy: arrayUnion(deviceId),
        adminExpiresAt: Timestamp.fromDate(adminExpiresAt)
      });
      tx.delete(src);
      return true;
    });
  },

  async cleanupExpired() {
    const now = Timestamp.now();
    const q = query(collection(db, COL_POSTS), where("expiresAt", "<=", now), limit(400));
    const snap = await getDocs(q);
    if (snap.empty) return 0;
    const batch = writeBatch(db);
    snap.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    return snap.size;
  }
};

/* ---------- Rate limit (localStorage, 50/window) ---------- */
function midnightPostCount(sessionDay) {
  return parseInt(localStorage.getItem(`midnight_posts_${sessionDay}`) || "0", 10);
}
function bumpMidnightPostCount(sessionDay) {
  const n = midnightPostCount(sessionDay) + 1;
  localStorage.setItem(`midnight_posts_${sessionDay}`, String(n));
  return n;
}

/* ---------- Aura color per post (per-thread identity) ---------- */
function auraFor(authorId, postId) {
  let h = 0;
  const s = (authorId || "") + "|" + (postId || "");
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  const hue = h % 360;
  return `hsl(${hue}, 70%, 68%)`;
}

/* ---------- Rendering ---------- */
function renderClosed(root) {
  document.body.classList.remove("midnight-mode");
  const s = window.MidnightGate.midnightState();
  const target = s.opensAt;
  const promptSeed = DAILY_PROMPTS[Math.floor(Math.random() * DAILY_PROMPTS.length)];

  root.innerHTML = `
    <div class="midnight-closed">
      <div class="moon-art">🌙</div>
      <h1>Midnight Mode is sleeping</h1>
      <div class="big-countdown" id="midnightBigCountdown">—</div>
      <p class="sub">Opens every night at 11 PM, wipes at 1 AM sharp.
      Nothing archives. Post what you'd never post in daylight.</p>
      <div class="midnight-last-night">Tonight's prompt · <em>${escapeHtml(promptSeed)}</em></div>
      <a href="random.html" class="midnight-randomchat-cta compact">
        🎲 Someone might be waiting — try Random Chat <span class="midnight-rc-arrow">→</span>
      </a>
    </div>
  `;
  // Apply moonlight theme even when closed, for visual continuity
  document.body.classList.add("midnight-mode");

  function tick() {
    const el = document.getElementById("midnightBigCountdown");
    if (!el) return;
    el.textContent = window.MidnightGate.fmtRemaining(target);
    const curr = window.MidnightGate.midnightState();
    if (curr.open) { location.reload(); }
  }
  tick();
  setInterval(tick, 1000);
}

function renderOpen(root) {
  document.body.classList.add("midnight-mode");
  const prompt = DAILY_PROMPTS[new Date().getDate() % DAILY_PROMPTS.length];
  const teaser = pickRandomChatTeaser();

  root.innerHTML = `
    <div class="midnight-banner" id="midnightBanner">
      <h1>🌙 Midnight Mode</h1>
      <p><span class="midnight-countdown" id="midnightCountdown">—</span> left · What happens here, stays here.</p>
      <p style="margin-top:10px"><strong>Tonight's prompt:</strong> ${escapeHtml(prompt)}</p>
    </div>

    <a href="random.html" class="midnight-randomchat-cta live" aria-label="Open Random Chat">
      <div class="midnight-rc-icon">🎲<span class="midnight-rc-livedot"></span></div>
      <div class="midnight-rc-body">
        <div class="midnight-rc-title">${escapeHtml(teaser.title)}</div>
        <div class="midnight-rc-sub">${escapeHtml(teaser.sub)}</div>
      </div>
      <div class="midnight-rc-arrow">→</div>
    </a>

    <div class="midnight-composer">
      <textarea
        id="midnightComposer"
        maxlength="${MAX_CHARS}"
        placeholder="Drop a thought. It's gone at 1 AM."
        aria-label="Midnight post"></textarea>
      <div class="midnight-composer-bar">
        <span class="midnight-charcount" id="midnightCharCount">0 / ${MAX_CHARS}</span>
        <button type="button" class="midnight-post-btn" id="midnightPostBtn" disabled>Post</button>
      </div>
    </div>

    <div class="midnight-feed" id="midnightFeed">
      <div class="midnight-empty">
        <div class="moon-art">🌙</div>
        <div>Be the first to post tonight.</div>
      </div>
    </div>
  `;

  wireComposer();
  subscribeFeed();
  startCountdown();
  // One-shot cleanup at load — cheap, amortized to near zero
  midnightStore.cleanupExpired().catch(() => {});
}

/* ---------- Composer ---------- */
function wireComposer() {
  const ta   = document.getElementById("midnightComposer");
  const cnt  = document.getElementById("midnightCharCount");
  const btn  = document.getElementById("midnightPostBtn");
  if (!ta || !cnt || !btn) return;

  function update() {
    const len = ta.value.trim().length;
    cnt.textContent = `${len} / ${MAX_CHARS}`;
    cnt.classList.toggle("warn", len > MAX_CHARS * 0.8);
    cnt.classList.toggle("bad",  len >= MAX_CHARS);
    btn.disabled = len === 0;
  }
  ta.addEventListener("input", update);
  btn.addEventListener("click", submitPost);
  update();
}

async function submitPost() {
  const ta  = document.getElementById("midnightComposer");
  const btn = document.getElementById("midnightPostBtn");
  const msg = (ta.value || "").trim();
  if (!msg) return;
  if (msg.length > MAX_CHARS) {
    showToast(`Max ${MAX_CHARS} characters.`, "error");
    return;
  }

  const state = window.MidnightGate.midnightState();
  if (!state.open) {
    showToast("Midnight Mode just closed. See you at 11 PM.", "error");
    setTimeout(() => location.reload(), 1200);
    return;
  }

  if (midnightPostCount(state.sessionDay) >= MAX_POSTS) {
    showToast(`Tonight's limit hit (${MAX_POSTS} posts).`, "error");
    return;
  }

  if (containsNSFW && containsNSFW(msg)) {
    showToast("Post blocked by campus filter.", "error");
    return;
  }

  btn.disabled = true;
  try {
    await midnightStore.create({
      message: msg,
      sessionDay: state.sessionDay,
      expiresAt: state.expiresAt
    });
    bumpMidnightPostCount(state.sessionDay);
    trackEvent && trackEvent("posts").catch?.(() => {});
    ta.value = "";
    document.getElementById("midnightCharCount").textContent = `0 / ${MAX_CHARS}`;
    if (window.Micro && window.Micro.rocket) window.Micro.rocket();
    showToast("Sent to the void 🌙");
  } catch (e) {
    console.error(e);
    showToast("Couldn't post. Try again.", "error");
  } finally {
    btn.disabled = false;
  }
}

/* ---------- Feed subscription ---------- */
let _unsub = null;
function subscribeFeed() {
  if (_unsub) { _unsub(); _unsub = null; }
  try {
    _unsub = midnightStore.subscribe(renderFeed);
  } catch (e) {
    console.warn("subscribe failed, falling back to one-shot read", e);
    midnightStore.list().then(renderFeed).catch(() => {});
  }
}

function renderFeed(items) {
  const root = document.getElementById("midnightFeed");
  if (!root) return;
  if (!items.length) {
    root.innerHTML = `
      <div class="midnight-empty">
        <div class="moon-art">🌙</div>
        <div>Quiet so far. Break the silence.</div>
      </div>
    `;
    return;
  }

  root.innerHTML = items.map((p) => {
    const up   = (p.likedBy    || []).includes(deviceId);
    const down = (p.dislikedBy || []).includes(deviceId);
    const aura = auraFor(p.authorId, p.id);
    const when = p.createdAt && p.createdAt.seconds ? timeAgo(p.createdAt) : "just now";
    const nick = escapeHtml(p.from || "anon");
    const canDM = p.authorId && p.authorId !== deviceId;
    const dmHref = canDM
      ? `chat.html?to=${encodeURIComponent(p.authorId)}&nick=${encodeURIComponent(p.from || "")}`
      : null;
    const nickEl = dmHref
      ? `<a class="midnight-author" href="${dmHref}" title="Message ${nick}">${nick}</a>`
      : `<span class="midnight-author">${nick}</span>`;
    const adminBtn = isAdmin
      ? `<button type="button" class="midnight-admin-btn" data-mnadmin-del="${p.id}" title="Admin delete">🗑 Remove</button>`
      : "";
    const replyCount = p.replyCount || 0;
    return `
      <article class="midnight-post" data-id="${p.id}">
        <div class="vote-col">
          <button type="button" class="vote-btn up ${up ? "voted" : ""}"
            data-mnvote="up" data-id="${p.id}" aria-label="Upvote">▲</button>
          <span class="vote-score">${p.likes || 0}</span>
          <button type="button" class="vote-btn down ${down ? "voted-down" : ""}"
            data-mnvote="down" data-id="${p.id}" aria-label="Downvote">▼</button>
        </div>
        <div class="midnight-post-body">
          <div class="midnight-post-meta">
            <span class="midnight-anon-dot" style="--aura:${aura}"></span>
            ${nickEl}
            <span>·</span>
            <span>${escapeHtml(when)}</span>
          </div>
          <div class="midnight-post-text">${escapeHtml(p.message || "")}</div>
          <div class="midnight-post-actions">
            <button type="button" class="midnight-reply-toggle" data-mnreplies="${p.id}">
              💬 <span>${replyCount}</span> ${replyCount === 1 ? "reply" : "replies"}
            </button>
            <button type="button" class="midnight-report-btn" data-mnreport="${p.id}">⚑ Report</button>
            ${adminBtn}
          </div>
          <div class="midnight-replies" id="midnightReplies-${p.id}" hidden></div>
        </div>
      </article>
    `;
  }).join("");
}

/* ---------- Replies ---------- */
const _replyUnsubs = new Map();

function toggleReplies(postId) {
  const panel = document.getElementById(`midnightReplies-${postId}`);
  if (!panel) return;
  if (!panel.hidden) {
    panel.hidden = true;
    const unsub = _replyUnsubs.get(postId);
    if (unsub) { unsub(); _replyUnsubs.delete(postId); }
    return;
  }
  panel.hidden = false;
  panel.innerHTML = `
    <div class="midnight-reply-list" id="midnightReplyList-${postId}">
      <div class="midnight-empty" style="padding:18px 10px"><div>Loading…</div></div>
    </div>
    <div class="midnight-reply-composer">
      <textarea maxlength="${MAX_CHARS}" placeholder="Reply anonymously…"
        data-mnreply-input="${postId}" aria-label="Reply"></textarea>
      <button type="button" class="midnight-post-btn" data-mnreply-submit="${postId}">Reply</button>
    </div>
  `;
  const unsub = midnightStore.subscribeReplies(postId, (replies) => renderReplies(postId, replies));
  _replyUnsubs.set(postId, unsub);
}

function renderReplies(postId, replies) {
  const list = document.getElementById(`midnightReplyList-${postId}`);
  if (!list) return;
  if (!replies.length) {
    list.innerHTML = `<div class="midnight-empty" style="padding:14px 10px"><div>No replies yet.</div></div>`;
    return;
  }
  list.innerHTML = replies.map((r) => {
    const when = r.createdAt && r.createdAt.seconds ? timeAgo(r.createdAt) : "just now";
    const nick = escapeHtml(r.from || "anon");
    const aura = auraFor(r.authorId, r.id);
    const canDM = r.authorId && r.authorId !== deviceId;
    const dmHref = canDM
      ? `chat.html?to=${encodeURIComponent(r.authorId)}&nick=${encodeURIComponent(r.from || "")}`
      : null;
    const nickEl = dmHref
      ? `<a class="midnight-author" href="${dmHref}" title="Message ${nick}">${nick}</a>`
      : `<span class="midnight-author">${nick}</span>`;
    const adminBtn = isAdmin
      ? `<button type="button" class="midnight-admin-btn" data-mnadmin-delreply="${postId}:${r.id}" title="Admin delete">🗑</button>`
      : "";
    return `
      <div class="midnight-reply">
        <div class="midnight-post-meta">
          <span class="midnight-anon-dot" style="--aura:${aura}"></span>
          ${nickEl}
          <span>·</span>
          <span>${escapeHtml(when)}</span>
          ${adminBtn}
        </div>
        <div class="midnight-post-text">${escapeHtml(r.message || "")}</div>
      </div>
    `;
  }).join("");
}

async function submitReply(postId) {
  const ta = document.querySelector(`[data-mnreply-input="${postId}"]`);
  if (!ta) return;
  const msg = (ta.value || "").trim();
  if (!msg) return;
  if (msg.length > MAX_CHARS) { showToast(`Max ${MAX_CHARS} chars.`, "error"); return; }
  const state = window.MidnightGate.midnightState();
  if (!state.open) { showToast("Midnight Mode just closed.", "error"); return; }
  if (containsNSFW && containsNSFW(msg)) { showToast("Reply blocked by campus filter.", "error"); return; }
  try {
    await midnightStore.createReply(postId, { message: msg, expiresAt: state.expiresAt });
    ta.value = "";
    trackEvent && trackEvent("posts").catch?.(() => {});
  } catch (e) {
    console.error(e);
    showToast("Couldn't reply.", "error");
  }
}

/* ---------- Vote + report event delegation ---------- */
document.addEventListener("click", async (e) => {
  const voteBtn = e.target.closest("[data-mnvote]");
  if (voteBtn) {
    const id = voteBtn.dataset.id;
    const dir = voteBtn.dataset.mnvote;
    // Optimistic feel — Micro library already fires burst via its own delegation.
    try {
      await midnightStore.vote(id, dir);
      trackEvent && trackEvent("votes").catch?.(() => {});
    } catch (err) {
      console.error(err);
      showToast("Vote failed.", "error");
    }
    return;
  }

  const reportBtn = e.target.closest("[data-mnreport]");
  if (reportBtn) {
    const id = reportBtn.dataset.mnreport;
    if (!confirm("Report this post? Admins can review it for 24h before deletion.")) return;
    try {
      await midnightStore.report(id);
      showToast("Reported. Thanks for looking out.");
    } catch (err) {
      console.error(err);
      showToast("Report failed.", "error");
    }
    return;
  }

  const replyToggle = e.target.closest("[data-mnreplies]");
  if (replyToggle) {
    toggleReplies(replyToggle.dataset.mnreplies);
    return;
  }

  const replySubmit = e.target.closest("[data-mnreply-submit]");
  if (replySubmit) {
    submitReply(replySubmit.dataset.mnreplySubmit);
    return;
  }

  const adminDel = e.target.closest("[data-mnadmin-del]");
  if (adminDel) {
    if (!isAdmin) return;
    if (!confirm("Admin: delete this post permanently?")) return;
    try {
      await midnightStore.deletePost(adminDel.dataset.mnadminDel);
      showToast("Post removed.");
    } catch (err) { console.error(err); showToast("Delete failed.", "error"); }
    return;
  }

  const adminDelReply = e.target.closest("[data-mnadmin-delreply]");
  if (adminDelReply) {
    if (!isAdmin) return;
    const [postId, replyId] = adminDelReply.dataset.mnadminDelreply.split(":");
    if (!confirm("Admin: delete this reply?")) return;
    try {
      await midnightStore.deleteReply(postId, replyId);
      showToast("Reply removed.");
    } catch (err) { console.error(err); showToast("Delete failed.", "error"); }
  }
});

/* ---------- Countdown + window-close watcher ---------- */
function startCountdown() {
  const cntEl = document.getElementById("midnightCountdown");
  const banner = document.getElementById("midnightBanner");
  function tick() {
    const s = window.MidnightGate.midnightState();
    if (!s.open) {
      if (_unsub) { _unsub(); _unsub = null; }
      showToast("See you tomorrow at 11 PM 🌙");
      setTimeout(() => { location.href = "/"; }, 1800);
      return;
    }
    if (cntEl) cntEl.textContent = window.MidnightGate.fmtRemaining(s.closesAt);
    const msLeft = s.closesAt - new Date();
    if (banner) banner.classList.toggle("last-call", msLeft < 5 * 60 * 1000);
  }
  tick();
  setInterval(tick, 1000);
}

/* ---------- Admin kill-switch ---------- */
async function checkAdminDisabled() {
  try {
    const snap = await getDoc(doc(db, CONFIG_DOC[0], CONFIG_DOC[1]));
    if (!snap.exists()) return { disabled: false };
    const d = snap.data();
    return {
      disabled: d.enabled === false,
      message: d.message || "Midnight Mode is paused by admins tonight.",
    };
  } catch {
    return { disabled: false };
  }
}

function renderDisabled(root, message) {
  document.body.classList.add("midnight-mode");
  root.innerHTML = `
    <div class="midnight-closed">
      <div class="moon-art">🌙</div>
      <h1>Midnight Mode is paused</h1>
      <p class="sub">${escapeHtml(message)}</p>
      <div class="midnight-last-night">Check back another night.</div>
    </div>
  `;
}

/* ---------- Bootstrap ---------- */
async function boot() {
  const root = document.getElementById("midnightRoot");
  if (!root) return;
  try { isAdmin = await verifyAdminSession(); } catch { isAdmin = false; }
  const admin = await checkAdminDisabled();
  if (admin.disabled) {
    renderDisabled(root, admin.message);
    return;
  }
  const s = window.MidnightGate.midnightState();
  if (s.open) renderOpen(root);
  else        renderClosed(root);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", boot);
} else {
  boot();
}
