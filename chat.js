import { db, getDeviceId, escapeHtml, timeAgo, showToast, trackEvent, loadFilterSetting, checkDailyLimit } from "./firebase-config.js";
import { containsNSFW, setFilterEnabled } from "./filter.js";

loadFilterSetting(setFilterEnabled).catch(() => {});
import { openPicker } from "./picker.js";

/** Convert Giphy .gif URLs to .webp — 50-80% smaller */
function gifToWebp(url) {
  if (url.includes("giphy.com") && url.endsWith(".gif")) return url.slice(0, -4) + ".webp";
  return url;
}

/** Render message text: GIF/sticker prefix → rendered element, plain text → escaped */
function renderMsgContent(text) {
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
  return escapeHtml(text || "");
}
import {
  collection, addDoc, query, where, onSnapshot,
  serverTimestamp, orderBy, getDocs, writeBatch, doc, limit
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

const myId  = getDeviceId();
const myNick = localStorage.getItem("userNickname") || "Anonymous";
const params = new URLSearchParams(window.location.search);
const toId   = params.get("to")   || "";
const toNick = params.get("nick") || "Anonymous";

/* chatId is deterministic: sorted concat so both parties share the same doc path */
function getChatId(a, b) {
  return [a, b].sort().join("__");
}

/* ─────────────────────────────────────
   ROUTE: chat with someone vs inbox
───────────────────────────────────── */
if (toId && toId !== myId) {
  initChat();
} else if (toId && toId === myId) {
  // Can't message yourself
  showToast("You can't message yourself.", "error");
  setTimeout(() => { window.location.href = "/"; }, 1500);
} else {
  initInbox();
}

/* ═══════════════════════════════════
   CHAT VIEW
═══════════════════════════════════ */
function initChat() {
  // Check if user is blocked
  const blockedIds = JSON.parse(localStorage.getItem("blockedUserIds") || "[]");
  if (blockedIds.includes(toId)) {
    showToast("You've blocked this user. Unblock them first to chat.", "error");
    setTimeout(() => { window.location.href = "chat.html"; }, 1800);
    return;
  }

  // Clear the badge when actively chatting (inbox visit will recalculate)
  // We only zero it out here so the badge doesn't persist after reading messages
  localStorage.setItem("unreadMsgCount", "0");

  const chatView = document.getElementById("chatView");
  chatView.style.display = "flex";
  chatView.style.flexDirection = "column";
  chatView.style.height = "100vh";
  document.title = `Chat with ${toNick} — IIT Mandi`;

  const emojiMatch = toNick.match(/\p{Emoji_Presentation}/u);
  document.getElementById("recipientAvatar").textContent = emojiMatch ? emojiMatch[0] : "👤";
  document.getElementById("recipientName").textContent   = toNick;
  document.getElementById("recipientProfileLink").href   =
    `profile.html?id=${encodeURIComponent(toId)}&nick=${encodeURIComponent(toNick)}`;

  // Wire emoji/GIF picker to chat input
  const chatInput = document.getElementById("chatInput");
  const pickerBtn = document.getElementById("chatPickerBtn");
  if (pickerBtn && chatInput) {
    pickerBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      openPicker(chatInput, (val) => {
        if (val.startsWith("[GIF]")) {
          // Send GIF immediately
          chatInput.value = val;
          window.sendMsg();
        } else {
          chatInput.value += val;
          chatInput.focus();
        }
      });
    });
  }

  const chatId = getChatId(myId, toId);

  // Try with orderBy first; fall back to client-side sort if no index
  const qOrdered = query(
    collection(db, "messages"),
    where("chatId", "==", chatId),
    orderBy("createdAt")
  );

  let unsubscribe = onSnapshot(
    qOrdered,
    snap => { renderMessages(snap.docs); markRead(snap.docs); },
    () => {
      // Fallback without orderBy
      unsubscribe = onSnapshot(
        query(collection(db, "messages"), where("chatId", "==", chatId)),
        snap => {
          const sorted = snap.docs.slice().sort((a, b) =>
            (a.data().createdAt?.seconds || 0) - (b.data().createdAt?.seconds || 0));
          renderMessages(sorted);
          markRead(snap.docs);
        }
      );
    }
  );

  const chatIn = document.getElementById("chatInput");
  chatIn.focus();
  chatIn.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      window.sendMsg();
    }
  });
}

let renderedIds = new Set();

function renderMessages(docs) {
  const list  = document.getElementById("messagesList");
  const empty = document.getElementById("chatEmpty");

  if (docs.length === 0) {
    empty.style.display = "block";
    return;
  }
  empty.style.display = "none";

  docs.forEach(d => {
    if (renderedIds.has(d.id)) {
      // Update read-receipt tick on own messages
      const existing = list.querySelector(`[data-msgid="${d.id}"] .msg-time`);
      if (existing && d.data().senderId === myId) {
        existing.textContent = timeAgo(d.data().createdAt) + (d.data().read ? " ✓✓" : " ✓");
      }
      return;
    }
    renderedIds.add(d.id);

    const msg   = d.data();
    if (msg.deleted) { renderedIds.add(d.id); return; } // skip cleansed messages
    const isMine = msg.senderId === myId;
    const wrap  = document.createElement("div");
    wrap.className = `msg-bubble-wrap ${isMine ? "mine" : "theirs"}`;
    wrap.dataset.msgid = d.id;
    wrap.innerHTML = `
      <div class="msg-bubble ${isMine ? "mine" : "theirs"}">
        <div class="msg-text">${renderMsgContent(msg.message)}</div>
        <div class="msg-time">${timeAgo(msg.createdAt)}${isMine ? (msg.read ? " ✓✓" : " ✓") : ""}</div>
      </div>`;
    list.appendChild(wrap);
  });

  list.scrollTop = list.scrollHeight;
}

async function markRead(docs) {
  const batch = writeBatch(db);
  let hasUnread = false;
  docs.forEach(d => {
    if (d.data().receiverId === myId && d.data().read === false) {
      batch.update(doc(db, "messages", d.id), { read: true });
      hasUnread = true;
    }
  });
  if (hasUnread) {
    try { await batch.commit(); } catch (_) {}
  }
}

/* ── MSG RATE LIMIT ── */
const MSG_COOLDOWN = 1500;
let lastMsgTime = 0;

window.sendMsg = async function() {
  const now = Date.now();
  if (now - lastMsgTime < MSG_COOLDOWN) {
    showToast("⏳ Slow down! Wait a moment before sending again.", "error");
    return;
  }
  if (!checkDailyLimit("message")) return;

  const input = document.getElementById("chatInput");
  const text  = input.value.trim();
  if (!text) return;

  // GIFs are safe (URL only); only check NSFW on plain text messages
  if (!text.startsWith("[GIF]") && containsNSFW(text)) {
    showToast("⚠️ Message contains inappropriate language. Keep it respectful!", "error");
    return;
  }

  lastMsgTime = now;
  const btn = document.getElementById("sendBtn");
  btn.disabled = true;
  input.value = "";

  try {
    const chatId = getChatId(myId, toId);
    await addDoc(collection(db, "messages"), {
      chatId,
      senderId:       myId,
      receiverId:     toId,
      participantIds: [myId, toId],
      senderNick:     myNick,
      receiverNick:   toNick,
      message:        text.slice(0, 500),
      createdAt:      serverTimestamp(),
      read:           false
    });
    trackEvent("messages").catch(() => {});
  } catch (_) {
    showToast("Failed to send. Please try again.", "error");
    input.value = text;
  } finally {
    btn.disabled = false;
    input.focus();
  }
};

/* ═══════════════════════════════════
   INBOX VIEW
═══════════════════════════════════ */
async function initInbox() {
  document.getElementById("inboxView").style.display = "block";
  document.title = "Messages — IIT Mandi Campus";

  try {
    const [received, sent] = await Promise.all([
      getDocs(query(collection(db, "messages"), where("receiverId", "==", myId), limit(100))),
      getDocs(query(collection(db, "messages"), where("senderId",   "==", myId), limit(100)))
    ]);

    // Group by chatId, keep latest message per conversation
    const convos = new Map();

    const processDoc = (d, isReceived) => {
      const data = { ...d.data(), id: d.id };
      const chatId = data.chatId;
      if (!chatId) return;

      const otherId   = isReceived ? data.senderId   : data.receiverId;
      const otherNick = isReceived ? (data.senderNick   || "Anonymous")
                                   : (data.receiverNick || "Anonymous");
      const unread    = isReceived && !data.read ? 1 : 0;

      if (!convos.has(chatId)) {
        convos.set(chatId, { latest: data, otherId, otherNick, unread });
      } else {
        const c = convos.get(chatId);
        if ((data.createdAt?.seconds || 0) > (c.latest.createdAt?.seconds || 0)) {
          c.latest    = data;
          c.otherNick = otherNick;
        }
        c.unread += unread;
      }
    };

    received.forEach(d => processDoc(d, true));
    sent.forEach(d    => processDoc(d, false));

    document.getElementById("inboxLoading").style.display = "none";

    // Persist unread count for badge display on other pages
    let totalUnread = 0;
    convos.forEach(c => { totalUnread += c.unread; });
    localStorage.setItem("unreadMsgCount", totalUnread.toString());

    if (convos.size === 0) {
      // Clear badge when inbox is empty
      localStorage.setItem("unreadMsgCount", "0");
      document.getElementById("inboxEmpty").style.display = "block";
      return;
    }

    const list   = document.getElementById("inboxList");
    const sorted = [...convos.values()].sort(
      (a, b) => (b.latest.createdAt?.seconds || 0) - (a.latest.createdAt?.seconds || 0)
    );

    const blockedIds = JSON.parse(localStorage.getItem("blockedUserIds") || "[]");

    sorted.forEach(c => {
      const isBlocked = blockedIds.includes(c.otherId);
      const emojiMatch = c.otherNick.match(/\p{Emoji_Presentation}/u);
      const avatar     = emojiMatch ? emojiMatch[0] : "👤";
      const div        = document.createElement("div");
      div.className    = "convo-item" + (c.unread > 0 && !isBlocked ? " unread" : "") + (isBlocked ? " convo-blocked" : "");
      div.innerHTML = `
        <div class="convo-avatar">${avatar}</div>
        <div class="convo-info">
          <div class="convo-name">${escapeHtml(c.otherNick)}${isBlocked ? ' <span class="blocked-tag">Blocked</span>' : ""}</div>
          <div class="convo-preview">${isBlocked ? "You've blocked this user" : escapeHtml(c.latest.message || "")}</div>
        </div>
        <div class="convo-meta">
          <div class="convo-time">${timeAgo(c.latest.createdAt)}</div>
          ${c.unread > 0 && !isBlocked ? `<div class="convo-unread-badge">${c.unread > 9 ? "9+" : c.unread}</div>` : ""}
          <button class="convo-block-btn ${isBlocked ? "unblock" : ""}"
            title="${isBlocked ? "Unblock" : "Block user"}"
            data-user-id="${escapeHtml(c.otherId)}"
            data-user-nick="${escapeHtml(c.otherNick)}"
          >${isBlocked ? "🔓" : "🚫"}</button>
        </div>`;
      // Attach block button listener safely — no user data in onclick strings
      const blockBtn = div.querySelector(".convo-block-btn");
      blockBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        toggleInboxBlock(blockBtn.dataset.userId, blockBtn.dataset.userNick);
      });
      div.onclick = (e) => {
        if (e.target.closest(".convo-block-btn")) return;
        if (isBlocked) { showToast("Unblock this user to chat again.", "error"); return; }
        window.location.href =
          `chat.html?to=${encodeURIComponent(c.otherId)}&nick=${encodeURIComponent(c.otherNick)}`;
      };
      list.appendChild(div);
    });

  } catch (err) {
    document.getElementById("inboxLoading").innerHTML =
      `<p style="color:var(--text3)">Could not load messages.<br>
       <a href="/" class="btn-primary" style="display:inline-block;margin-top:12px">← Go Home</a></p>`;
  }
}

function toggleInboxBlock(userId, userNick) {
  const blocked = JSON.parse(localStorage.getItem("blockedUserIds") || "[]");
  const idx = blocked.indexOf(userId);
  if (idx === -1) {
    if (!confirm(`Block "${userNick}"? You won't receive their messages.`)) return;
    blocked.push(userId);
    localStorage.setItem("blockedUserIds", JSON.stringify(blocked));
    showToast(`🚫 ${userNick} blocked.`);
  } else {
    blocked.splice(idx, 1);
    localStorage.setItem("blockedUserIds", JSON.stringify(blocked));
    showToast(`${userNick} unblocked.`);
  }
  // Refresh inbox
  location.reload();
};
