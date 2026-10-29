import {
  getDeviceId, getMyNickname, escapeHtml, timeAgo,
  showToast, trackEvent, loadFilterSetting, checkDailyLimit, trackFeatureOpen
} from "./firebase-config.js";
trackFeatureOpen("dm");
import { containsNSFW, setFilterEnabled } from "./filter.js";
import { openPicker } from "./picker.js";
import {
  createTypingChannel,
  fetchConversationByKey,
  fetchConversationMessages,
  fetchInboxRows,
  getConversationKey,
  markConversationRead,
  sendDm,
  subscribeConversationMessages,
  subscribeInbox,
  toTimeAgoTimestamp
} from "./dm-2.js";

loadFilterSetting(setFilterEnabled).catch(() => {});

function gifToWebp(url) {
  if (url.includes("giphy.com") && url.endsWith(".gif")) return url.slice(0, -4) + ".webp";
  return url;
}

function renderMsgContent(text) {
  if (typeof text === "string") {
    if (text.startsWith("[GIF]")) {
      const url = gifToWebp(escapeHtml(text.slice(5)));
      return `<img class="msg-gif" src="${url}" loading="lazy" alt="Animated GIF sent in chat" role="img">`;
    }
    if (text.startsWith("[STICKER]")) {
      const emoji = escapeHtml(text.slice(9));
      return `<span class="msg-sticker">${emoji}</span>`;
    }
  }
  return escapeHtml(text || "");
}

const myId = getDeviceId();
const myNick = getMyNickname();
const params = new URLSearchParams(window.location.search);
const toId = params.get("to") || "";
const toNick = params.get("nick") || "Anonymous";
const conversationKey = toId ? getConversationKey(myId, toId) : "";

let currentConversationId = null;
let currentMessages = [];
let messageUnsub = null;
let bootstrapUnsub = null;
let inboxUnsub = null;
let inboxRows = [];
let chatSearchQuery = "";
let inboxSearchQuery = "";
let typingChannel = null;
let typingHideTimer = null;
let lastTypingSentAt = 0;

/* ── HIDDEN CONVERSATIONS (per-device "delete"; auto-unhides on a new message) ── */
function getHiddenConvos() {
  try { return JSON.parse(localStorage.getItem("hiddenConversations") || "{}"); }
  catch { return {}; }
}

function isConvoHidden(row) {
  const hiddenAt = getHiddenConvos()[row.conversation_id];
  if (!hiddenAt) return false;
  const lastMs = new Date(row.last_message_at || 0).getTime();
  return lastMs <= new Date(hiddenAt).getTime();
}

function hideConversation(row) {
  const hidden = getHiddenConvos();
  hidden[row.conversation_id] = row.last_message_at || new Date().toISOString();
  localStorage.setItem("hiddenConversations", JSON.stringify(hidden));
}

if (toId && toId !== myId) {
  initChat().catch(() => {
    showToast("Could not load messages. Please try again.", "error");
  });
} else if (toId && toId === myId) {
  showToast("You can't message yourself.", "error");
  setTimeout(() => { window.location.href = "/"; }, 1500);
} else {
  initInbox().catch(() => {
    const loading = document.getElementById("inboxLoading");
    if (loading) {
      loading.innerHTML = `<p style="color:var(--text3)">Could not load messages.<br>
       <a href="/" class="btn-primary" style="display:inline-block;margin-top:12px">← Go Home</a></p>`;
    }
  });
}

function getTs(value) {
  if (!value) return null;
  if (value.seconds) return value;
  return toTimeAgoTimestamp(value);
}

function updateUnreadCountFromRows(rows) {
  const total = rows.reduce((sum, row) => sum + Number(row.unread_count || 0), 0);
  localStorage.setItem("unreadMsgCount", String(total));
}

async function refreshUnreadBadge() {
  try {
    updateUnreadCountFromRows(await fetchInboxRows(myId, 100));
  } catch (_) {}
}

function sortMessages(messages) {
  return [...messages].sort((a, b) => {
    const aMs = new Date(a.created_at || 0).getTime();
    const bMs = new Date(b.created_at || 0).getTime();
    return aMs - bMs;
  });
}

function renderMessages(allMessages) {
  const list = document.getElementById("messagesList");
  const empty = document.getElementById("chatEmpty");
  if (!list || !empty) return;

  const messages = chatSearchQuery
    ? allMessages.filter(m => (m.message || "").toLowerCase().includes(chatSearchQuery))
    : allMessages;

  if (!messages.length) {
    empty.style.display = "block";
    list.querySelectorAll(".msg-bubble-wrap").forEach(node => node.remove());
    return;
  }

  empty.style.display = "none";
  list.querySelectorAll(".msg-bubble-wrap").forEach(node => node.remove());

  messages.forEach(msg => {
    if (msg.deleted) return;
    const isMine = msg.sender_device_id === myId;
    const wrap = document.createElement("div");
    wrap.className = `msg-bubble-wrap ${isMine ? "mine" : "theirs"}`;
    wrap.dataset.msgid = msg.id;
    wrap.innerHTML = `
      <div class="msg-bubble ${isMine ? "mine" : "theirs"}">
        <div class="msg-text">${renderMsgContent(msg.message)}</div>
        <div class="msg-time">${timeAgo(getTs(msg.created_at))}${isMine ? (msg.read ? " ✓✓" : " ✓") : ""}</div>
      </div>`;
    list.appendChild(wrap);
  });

  list.scrollTop = list.scrollHeight;
}

function upsertMessage(message) {
  const idx = currentMessages.findIndex(row => row.id === message.id);
  if (idx === -1) currentMessages.push(message);
  else currentMessages[idx] = { ...currentMessages[idx], ...message };
  currentMessages = sortMessages(currentMessages);
  renderMessages(currentMessages);
}

async function syncConversationState() {
  const convo = await fetchConversationByKey(conversationKey);
  if (!convo) {
    currentConversationId = null;
    currentMessages = [];
    renderMessages(currentMessages);
    return null;
  }

  currentConversationId = convo.id;
  currentMessages = sortMessages(await fetchConversationMessages(convo.id, 200));
  renderMessages(currentMessages);
  await markCurrentConversationRead();
  ensureConversationSubscription();
  return convo;
}

async function markCurrentConversationRead() {
  if (!currentConversationId) return;
  const hasUnread = currentMessages.some(msg => msg.receiver_device_id === myId && !msg.read);
  if (!hasUnread) return;
  try {
    await markConversationRead(currentConversationId, myId);
    await refreshUnreadBadge();
  } catch (_) {}
}

function ensureConversationSubscription() {
  if (!currentConversationId) return;
  if (messageUnsub) messageUnsub();
  messageUnsub = subscribeConversationMessages(currentConversationId, payload => {
    const row = payload.new || payload.record;
    if (!row?.id) return;
    upsertMessage(row);
    if (payload.eventType === "INSERT" && row.receiver_device_id === myId) {
      markCurrentConversationRead().catch(() => {});
    }
  }, currentMessages);
}

function watchConversationBootstrap() {
  if (!toId || bootstrapUnsub) return;
  bootstrapUnsub = subscribeInbox(myId, payload => {
    const row = payload.new || payload.record;
    if (!row || row.other_device_id !== toId) return;
    if (!currentConversationId) {
      syncConversationState().catch(() => {});
    }
  });
}

async function initChat() {
  const blockedIds = JSON.parse(localStorage.getItem("blockedUserIds") || "[]");
  if (blockedIds.includes(toId)) {
    showToast("You've blocked this user. Unblock them first to chat.", "error");
    setTimeout(() => { window.location.href = "chat.html"; }, 1800);
    return;
  }

  refreshUnreadBadge().catch(() => {});

  const chatView = document.getElementById("chatView");
  chatView.style.display = "flex";
  chatView.style.flexDirection = "column";
  chatView.style.height = "100vh";
  document.title = `Chat with ${toNick} — IIT Mandi`;

  const emojiMatch = toNick.match(/\p{Emoji_Presentation}/u);
  document.getElementById("recipientAvatar").textContent = emojiMatch ? emojiMatch[0] : "👤";
  document.getElementById("recipientName").textContent = toNick;
  document.getElementById("recipientProfileLink").href =
    `profile.html?id=${encodeURIComponent(toId)}&nick=${encodeURIComponent(toNick)}`;

  const chatInput = document.getElementById("chatInput");
  const pickerBtn = document.getElementById("chatPickerBtn");
  if (pickerBtn && chatInput) {
    pickerBtn.addEventListener("click", e => {
      e.stopPropagation();
      openPicker(chatInput, val => {
        if (val.startsWith("[GIF]")) {
          chatInput.value = val;
          window.sendMsg();
        } else {
          chatInput.value += val;
          chatInput.focus();
        }
      });
    });
  }

  chatInput.focus();
  chatInput.addEventListener("keydown", e => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      window.sendMsg();
    }
  });

  // Typing indicator — ephemeral broadcast, throttled to one ping per 1.5s
  typingChannel = createTypingChannel(conversationKey, myId, () => {
    const sub = document.getElementById("recipientSub");
    if (!sub) return;
    sub.textContent = "typing…";
    if (typingHideTimer) clearTimeout(typingHideTimer);
    typingHideTimer = setTimeout(() => { sub.textContent = "Anonymous · IIT Mandi"; }, 3000);
  });
  chatInput.addEventListener("input", () => {
    const now = Date.now();
    if (now - lastTypingSentAt < 1500) return;
    lastTypingSentAt = now;
    typingChannel?.sendTyping();
  });
  window.addEventListener("beforeunload", () => { typingChannel?.cleanup(); });

  // In-conversation message search
  const searchBtn = document.getElementById("chatSearchBtn");
  const searchBar = document.getElementById("chatSearchBar");
  const searchInput = document.getElementById("chatSearchInput");
  if (searchBtn && searchBar && searchInput) {
    searchBtn.addEventListener("click", () => {
      const open = searchBar.style.display !== "none";
      searchBar.style.display = open ? "none" : "";
      if (open) {
        chatSearchQuery = "";
        searchInput.value = "";
        renderMessages(currentMessages);
      } else {
        searchInput.focus();
      }
    });
    searchInput.addEventListener("input", () => {
      chatSearchQuery = searchInput.value.trim().toLowerCase();
      renderMessages(currentMessages);
    });
  }

  await syncConversationState();
  watchConversationBootstrap();
}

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
  const text = input.value.trim();
  if (!text) return;

  if (!text.startsWith("[GIF]") && containsNSFW(text)) {
    showToast("⚠️ Message contains inappropriate language. Keep it respectful!", "error");
    return;
  }

  lastMsgTime = now;
  const btn = document.getElementById("sendBtn");
  btn.disabled = true;
  input.value = "";

  try {
    const result = await sendDm({
      p_sender_id: myId,
      p_receiver_id: toId,
      p_sender_nick: myNick,
      p_receiver_nick: toNick,
      p_message: text.slice(0, 500)
    });

    if (result?.conversation_id && result.conversation_id !== currentConversationId) {
      currentConversationId = result.conversation_id;
      ensureConversationSubscription();
    }
    if (result?.message) upsertMessage(result.message);
    trackEvent("messages").catch(() => {});
  } catch (_) {
    showToast("Failed to send. Please try again.", "error");
    input.value = text;
  } finally {
    btn.disabled = false;
    input.focus();
  }
};

async function initInbox() {
  document.getElementById("inboxView").style.display = "block";
  document.title = "Messages — IIT Mandi Campus";
  document.getElementById("inboxLoading").style.display = "block";
  const searchInput = document.getElementById("inboxSearchInput");
  searchInput?.addEventListener("input", () => {
    inboxSearchQuery = searchInput.value.trim().toLowerCase();
    renderInbox();
  });
  await refreshInbox();
  inboxUnsub = subscribeInbox(myId, payload => {
    const row = payload.new || payload.record;
    if (!row?.conversation_id && payload.eventType !== "DELETE") return;
    if (payload.eventType === "DELETE") {
      const oldRow = payload.old || {};
      inboxRows = inboxRows.filter(item => item.conversation_id !== oldRow.conversation_id);
    } else {
      const idx = inboxRows.findIndex(item => item.conversation_id === row.conversation_id);
      if (idx === -1) inboxRows.push(row);
      else inboxRows[idx] = row;
    }
    renderInbox();
  }, inboxRows);
}

async function refreshInbox() {
  inboxRows = await fetchInboxRows(myId, 100);
  renderInbox();
}

/* P1.12 — unread filter chip */
let _inboxUnreadOnly = false;
window.toggleInboxUnreadFilter = function() {
  _inboxUnreadOnly = !_inboxUnreadOnly;
  document.getElementById("inboxFilterAll")?.classList.toggle("active", !_inboxUnreadOnly);
  document.getElementById("inboxFilterUnread")?.classList.toggle("active", _inboxUnreadOnly);
  renderInbox();
};

function ensureInboxFilterRow() {
  if (document.getElementById("inboxFilterRow")) return;
  const list = document.getElementById("inboxList");
  if (!list) return;
  const row = document.createElement("div");
  row.id = "inboxFilterRow";
  row.className = "inbox-filter-row";
  row.innerHTML = `
    <button id="inboxFilterAll" class="inbox-filter-chip active" type="button" onclick="toggleInboxUnreadFilter()" aria-pressed="true">All</button>
    <button id="inboxFilterUnread" class="inbox-filter-chip" type="button" onclick="toggleInboxUnreadFilter()" aria-pressed="false">Unread only</button>
  `;
  list.parentNode?.insertBefore(row, list);
}

function renderInbox() {
  const loading = document.getElementById("inboxLoading");
  const empty = document.getElementById("inboxEmpty");
  const list = document.getElementById("inboxList");
  if (!list || !loading || !empty) return;

  loading.style.display = "none";
  list.innerHTML = "";
  ensureInboxFilterRow();

  inboxRows = [...inboxRows].sort((a, b) => {
    const aMs = new Date(a.last_message_at || 0).getTime();
    const bMs = new Date(b.last_message_at || 0).getTime();
    return bMs - aMs;
  });
  updateUnreadCountFromRows(inboxRows);

  if (!inboxRows.length) {
    localStorage.setItem("unreadMsgCount", "0");
    empty.style.display = "block";
    return;
  }

  empty.style.display = "none";
  const blockedIds = JSON.parse(localStorage.getItem("blockedUserIds") || "[]");
  let visibleRows = inboxRows.filter(r => !isConvoHidden(r));
  if (_inboxUnreadOnly) visibleRows = visibleRows.filter(r => Number(r.unread_count || 0) > 0);
  if (inboxSearchQuery) {
    visibleRows = visibleRows.filter(r =>
      (r.other_nick || "").toLowerCase().includes(inboxSearchQuery) ||
      (r.last_message_text || "").toLowerCase().includes(inboxSearchQuery)
    );
  }
  if (!visibleRows.length) {
    list.innerHTML = `<div class="empty-state" style="margin:24px"><span class="empty-state-icon">📬</span><div>${inboxSearchQuery ? "No conversations match your search." : "No unread conversations."}</div></div>`;
    return;
  }

  visibleRows.forEach(row => {
    const isBlocked = blockedIds.includes(row.other_device_id);
    const otherNick = row.other_nick || "Anonymous";
    const emojiMatch = otherNick.match(/\p{Emoji_Presentation}/u);
    const avatar = emojiMatch ? emojiMatch[0] : "👤";
    const div = document.createElement("div");
    div.className = "convo-item" + (row.unread_count > 0 && !isBlocked ? " unread" : "") + (isBlocked ? " convo-blocked" : "");
    div.innerHTML = `
      <div class="convo-avatar">${avatar}</div>
      <div class="convo-info">
        <div class="convo-name">${escapeHtml(otherNick)}${isBlocked ? ' <span class="blocked-tag">Blocked</span>' : ""}</div>
        <div class="convo-preview">${isBlocked ? "You've blocked this user" : escapeHtml(row.last_message_text || "")}</div>
      </div>
      <div class="convo-meta">
        <div class="convo-time">${timeAgo(getTs(row.last_message_at))}</div>
        ${row.unread_count > 0 && !isBlocked ? `<div class="convo-unread-badge" aria-label="${row.unread_count} unread message${row.unread_count === 1 ? '' : 's'}">${row.unread_count > 9 ? "9+" : row.unread_count}<span class="sr-only"> unread</span></div>` : ""}
        <button class="convo-block-btn ${isBlocked ? "unblock" : ""}"
          title="${isBlocked ? "Unblock" : "Block user"}"
          data-user-id="${escapeHtml(row.other_device_id || "")}"
          data-user-nick="${escapeHtml(otherNick)}"
        >${isBlocked ? "🔓" : "🚫"}</button>
        <button class="convo-block-btn convo-hide-btn" title="Hide conversation">🗑</button>
      </div>`;

    const blockBtn = div.querySelector(".convo-block-btn");
    blockBtn.addEventListener("click", e => {
      e.stopPropagation();
      toggleInboxBlock(blockBtn.dataset.userId, blockBtn.dataset.userNick);
    });
    const hideBtn = div.querySelector(".convo-hide-btn");
    hideBtn.addEventListener("click", e => {
      e.stopPropagation();
      if (!confirm(`Hide your conversation with "${otherNick}"? It comes back if they message you again.`)) return;
      hideConversation(row);
      renderInbox();
      showToast("Conversation hidden.");
    });
    div.onclick = e => {
      if (e.target.closest(".convo-block-btn")) return;
      if (isBlocked) {
        showToast("Unblock this user to chat again.", "error");
        return;
      }
      window.location.href = `chat.html?to=${encodeURIComponent(row.other_device_id || "")}&nick=${encodeURIComponent(otherNick)}`;
    };
    list.appendChild(div);
  });
}

function toggleInboxBlock(userId, userNick) {
  const blocked = JSON.parse(localStorage.getItem("blockedUserIds") || "[]");
  const idx = blocked.indexOf(userId);
  if (idx === -1) {
    if (!confirm(`Block "${userNick}"? You won't receive their messages.`)) return;
    blocked.push(userId);
    try {
      const nicks = JSON.parse(localStorage.getItem("blockedUserNicks") || "{}");
      nicks[userId] = userNick;
      localStorage.setItem("blockedUserNicks", JSON.stringify(nicks));
    } catch (_) {}
    showToast(`🚫 ${userNick} blocked.`);
  } else {
    blocked.splice(idx, 1);
    showToast(`${userNick} unblocked.`);
  }
  localStorage.setItem("blockedUserIds", JSON.stringify(blocked));
  renderInbox();
}
