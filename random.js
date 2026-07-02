/**
 * random.js - Omegle-style anonymous random chat
 * Queue + live chat migrated to Supabase.
 */

import { db, getDeviceId, getMyNickname, showToast, escapeHtml, loadFeatureToggle, loadFilterSetting, checkDailyLimit, trackFeatureOpen } from "./firebase-config.js";
import { doc, setDoc, increment, arrayUnion, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";
trackFeatureOpen("randomChat");
import { getSupabase, getSupabaseConfig } from "./supabase-config.js";
import { containsNSFW, containsNSFWStrict, setFilterEnabled } from "./filter.js";
import { openPicker } from "./picker.js";

loadFilterSetting(setFilterEnabled).catch(() => {});

const supabase = getSupabase();
const { supabaseUrl, supabaseAnonKey } = getSupabaseConfig();
const myId = getDeviceId();
const myNick = getMyNickname();

let currentChatId = null;
let currentChatMeta = null;
let partnerId = null;
let partnerNick = null;
let skipCooldown = false;
let filterEnabled = true;
let matchRetryTimer = null;
let typingTimer = null;
let chatPollTimer = null;
let messagePollTimer = null;
let chatStartTime = null;
let msgCount = 0;
let isEnteringQueue = false;
let lastQueueJoinAt = 0;
let aloneStreak = 0;   // consecutive match attempts where this user is the only one queued
let seenRandomMessageIds = new Set();

const MSG_COOLDOWN = 1500;
let lastMsgTime = 0;

/* ── SAFETY: blocklist + last-chat memory (for reporting after a chat ends) ── */
const BLOCKED_KEY = "rc_blocked_ids";
let recentMessages = [];
let lastChatInfo = null;

function getBlockedIds() {
  try { return JSON.parse(localStorage.getItem(BLOCKED_KEY) || "[]"); }
  catch { return []; }
}

function addBlockedId(id) {
  if (!id) return;
  const ids = new Set(getBlockedIds());
  ids.add(id);
  localStorage.setItem(BLOCKED_KEY, JSON.stringify([...ids]));
}

/* ── VOICE RECORDING STATE ── */
let voiceChannel = null;
let mediaRecorder = null;
let audioChunks = [];
let isRecording = false;
let recordingTimerInterval = null;
let recordingStartTime = null;
const MAX_VOICE_DURATION = 20; // seconds
const HAS_MEDIA_RECORDER = typeof window.MediaRecorder !== "undefined";

loadFeatureToggle("randomChatFilterEnabled", true).then(v => { filterEnabled = v; }).catch(() => {});

async function callSupabaseRpc(fnName, body, keepalive = false) {
  const resp = await fetch(`${supabaseUrl}/rest/v1/rpc/${fnName}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: supabaseAnonKey,
      Authorization: `Bearer ${supabaseAnonKey}`
    },
    body: JSON.stringify(body),
    keepalive
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.message || data?.error || JSON.stringify(data) || `status_${resp.status}`);
  }
  return data;
}

function getFriendlyRandomChatError(err) {
  const msg = String(err?.message || "");
  if (
    msg.includes("RESOURCE_EXHAUSTED") ||
    msg.includes("Quota exceeded") ||
    msg.includes("status_429")
  ) {
    return "Random chat is temporarily busy. Please try again in a few minutes.";
  }
  if (msg.includes("supabase_not_configured")) {
    return "Random chat is not configured yet. Please contact admin.";
  }
  return "Failed to enter queue. Try again.";
}

function updateQueueCount(count) {
  const el = document.getElementById("queueOnline");
  if (!el) return;
  if (typeof count !== "number" || count <= 0) {
    const waitedSeconds = lastQueueJoinAt ? Math.max(0, Math.floor((Date.now() - lastQueueJoinAt) / 1000)) : 0;
    el.textContent = waitedSeconds > 0 ? `Waiting for ${waitedSeconds}s` : "";
    return;
  }
  el.textContent = `${count} student${count > 1 ? "s" : ""} waiting`;
}

// Toggle the "you're the only one live — try Ask Campus" prompt in the queue view.
// When alone, also soften the headline so it doesn't read like an active search is failing.
function showQueueAlone(show) {
  const box = document.getElementById("queueAloneBox");
  if (box) box.style.display = show ? "" : "none";
  const qText = document.getElementById("queueText");
  const qSub = document.getElementById("queueSub");
  if (show) {
    if (qText) qText.textContent = "No one else is online";
    if (qSub) qSub.textContent = "We'll connect you the second another student joins";
  }
}

function getMyTypingField() {
  if (!currentChatMeta) return "typing1";
  return currentChatMeta.user1_device_id === myId ? "typing1" : "typing2";
}

function getPartnerTypingField() {
  if (!currentChatMeta) return "typing2";
  return currentChatMeta.user1_device_id === myId ? "typing2" : "typing1";
}

function getDmConversationKey(a, b) {
  return [a, b].sort().join("__");
}

async function ensureDmConversation(aId, bId) {
  const conversationKey = getDmConversationKey(aId, bId);
  const { data: existingConversation, error: fetchError } = await supabase
    .from("dm_conversations")
    .select("id")
    .eq("conversation_key", conversationKey)
    .maybeSingle();

  if (fetchError) throw fetchError;
  if (existingConversation?.id) return existingConversation.id;

  const participant1 = aId < bId ? aId : bId;
  const participant2 = aId < bId ? bId : aId;
  const { data: insertedConversation, error: insertError } = await supabase
    .from("dm_conversations")
    .insert({
      conversation_key: conversationKey,
      participant_1_device_id: participant1,
      participant_2_device_id: participant2
    })
    .select("id")
    .single();

  if (!insertError && insertedConversation?.id) return insertedConversation.id;

  const { data: retryConversation, error: retryError } = await supabase
    .from("dm_conversations")
    .select("id")
    .eq("conversation_key", conversationKey)
    .maybeSingle();

  if (retryError || !retryConversation?.id) throw insertError || retryError || new Error("dm_conversation_create_failed");
  return retryConversation.id;
}

async function fetchChatMeta(chatId) {
  const { data, error } = await supabase
    .from("random_chats")
    .select("*")
    .eq("id", chatId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

async function refreshCurrentChatMeta() {
  if (!currentChatId) return null;
  currentChatMeta = await fetchChatMeta(currentChatId);
  if (currentChatMeta) {
    partnerId = currentChatMeta.user1_device_id === myId
      ? currentChatMeta.user2_device_id
      : currentChatMeta.user1_device_id;
    partnerNick = currentChatMeta.user1_device_id === myId
      ? currentChatMeta.nick2
      : currentChatMeta.nick1;
  }
  return currentChatMeta;
}

async function pollChatState() {
  if (!currentChatId) return;
  try {
    const data = await refreshCurrentChatMeta();
    if (!data) return;
    if (data.status === "ended") {
      showEnded("The stranger disconnected");
      return;
    }
    const typingEl = document.getElementById("typingIndicator");
    if (typingEl) typingEl.style.display = data[getPartnerTypingField()] ? "" : "none";
  } catch (_) {}
}

async function pollChatMessages() {
  if (!currentChatId) return;
  const { data, error } = await supabase
    .from("random_chat_messages")
    .select("*")
    .eq("chat_id", currentChatId)
    .order("created_at", { ascending: true });

  if (error) return;

  data.forEach(msg => {
    if (seenRandomMessageIds.has(msg.id)) return;
    seenRandomMessageIds.add(msg.id);
    appendMessage({
      senderId: msg.sender_device_id,
      message: msg.message
    });
  });
}

function resetQueueUI() {
  const queueText = document.getElementById("queueText");
  const queueSub = document.getElementById("queueSub");
  const startBtn = document.getElementById("queueStartBtn");
  const cancelBtn = document.getElementById("queueCancelBtn");
  queueText.textContent = "Ready to chat?";
  queueSub.textContent = "You'll be matched with a random anonymous student";
  startBtn.style.display = "";
  cancelBtn.style.display = "none";
  document.getElementById("queueOnline").textContent = "";
  const pulse = document.querySelector(".queue-pulse");
  if (pulse) pulse.classList.remove("searching", "matched");
  aloneStreak = 0;
  showQueueAlone(false);
}

(async () => {
  const enabled = await loadFeatureToggle("randomChatEnabled", true);
  if (!enabled) {
    document.getElementById("queueView").innerHTML = `
      <header class="navbar">
        <a href="/" class="nav-left nav-link">
          <div class="nav-logo">🏔️</div>
          <span class="nav-brand">IIT Mandi <strong>Campus</strong></span>
        </a>
        <div class="nav-right"><a href="/" class="btn-ghost">← Back</a></div>
      </header>
      <div style="text-align:center;padding:80px 20px">
        <div style="font-size:48px;margin-bottom:16px">🎲</div>
        <h2 style="color:var(--text);margin-bottom:8px">Random Chat Disabled</h2>
        <p style="color:var(--text2);font-size:14px">The admin has temporarily disabled random chat.</p>
        <a href="/" class="btn-ghost" style="margin-top:16px;display:inline-block">← Back to Home</a>
      </div>`;
    return;
  }

  if (!localStorage.getItem("rc_safety_seen")) {
    const banner = document.getElementById("rcSafetyBanner");
    if (banner) banner.style.display = "";
  }

  const pickerBtn = document.getElementById("randomPickerBtn");
  const chatInput = document.getElementById("rchatInput");
  if (pickerBtn && chatInput) {
    pickerBtn.addEventListener("click", () => {
      openPicker(pickerBtn, (val) => {
        if (val.startsWith("[GIF]") || val.startsWith("[STICKER]")) {
          chatInput.value = val;
          window.sendRandomMsg();
        } else {
          chatInput.value += val;
          chatInput.focus();
        }
      });
    });
  }

  chatInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      window.sendRandomMsg();
    }
  });

  chatInput?.addEventListener("input", () => {
    if (!currentChatId) return;
    if (typingTimer) clearTimeout(typingTimer);
    setTyping(true);
    typingTimer = setTimeout(() => setTyping(false), 2500);
  });
})();

window.enterQueue = async function() {
  if (isEnteringQueue || currentChatId) return;
  if (!checkDailyLimit("randomChat")) return;

  isEnteringQueue = true;
  aloneStreak = 0;
  showQueueAlone(false);
  showView("queue");
  document.getElementById("queueText").textContent = "Looking for someone...";
  document.getElementById("queueSub").textContent = "Hold on, matching you with a random student";
  document.getElementById("queueStartBtn").style.display = "none";
  document.getElementById("queueCancelBtn").style.display = "";
  document.querySelector(".queue-pulse")?.classList.add("searching");

  try {
    await callSupabaseRpc("join_random_queue", { p_device_id: myId, p_nickname: myNick });
    lastQueueJoinAt = Date.now();
  } catch (e) {
    showToast(getFriendlyRandomChatError(e), "error");
    resetQueueUI();
    isEnteringQueue = false;
    return;
  }

  await triggerBackendMatch();
  isEnteringQueue = false;
};

async function triggerBackendMatch() {
  if (currentChatId) return;
  if (matchRetryTimer) {
    clearTimeout(matchRetryTimer);
    matchRetryTimer = null;
  }

  try {
    const data = await callSupabaseRpc("try_match_random_queue", {
      p_device_id: myId,
      p_nickname: myNick
    });

    updateQueueCount(data.waiting_count);

    if (data.status === "matched" && data.chat_id && data.matched_with) {
      if (getBlockedIds().includes(data.matched_with)) {
        // Matched with someone this user blocked — end silently and requeue.
        try { await supabase.from("random_chats").update({ status: "ended" }).eq("id", data.chat_id); } catch (_) {}
        try { await callSupabaseRpc("join_random_queue", { p_device_id: myId, p_nickname: myNick }); } catch (_) {}
        matchRetryTimer = setTimeout(triggerBackendMatch, 1500 + Math.random() * 1000);
        return;
      }
      currentChatId = data.chat_id;
      partnerId = data.matched_with;
      await refreshCurrentChatMeta();
      document.querySelector(".queue-pulse")?.classList.remove("searching");
      document.querySelector(".queue-pulse")?.classList.add("matched");
      const qText = document.getElementById("queueText");
      if (qText) qText.textContent = "Match found!";
      const qSub = document.getElementById("queueSub");
      if (qSub) qSub.textContent = "Connecting you now...";
      aloneStreak = 0;
      showQueueAlone(false);
      setTimeout(() => startChat(), 800);
      return;
    }

    // No match yet. If this user is the ONLY one in the queue for a few tries, surface the
    // "you're alone — try Ask Campus" prompt (but keep matching so a late joiner still connects).
    if ((data.waiting_count || 0) <= 1) {
      if (++aloneStreak >= 3) showQueueAlone(true);
    } else {
      aloneStreak = 0;
      showQueueAlone(false);
    }

    matchRetryTimer = setTimeout(triggerBackendMatch, 1800 + Math.random() * 1400);
  } catch (e) {
    console.warn("Supabase match attempt failed:", e);
    matchRetryTimer = setTimeout(triggerBackendMatch, 2500 + Math.random() * 2000);
  }
}

window.leaveQueue = async function() {
  if (matchRetryTimer) {
    clearTimeout(matchRetryTimer);
    matchRetryTimer = null;
  }
  try {
    await callSupabaseRpc("leave_random_queue", { p_device_id: myId });
  } catch (_) {}
  isEnteringQueue = false;
  resetQueueUI();
};

function showView(view) {
  document.getElementById("queueView").style.display = view === "queue" ? "" : "none";
  document.getElementById("chatScreen").style.display = view === "chat" ? "flex" : "none";
  document.getElementById("endedScreen").style.display = view === "ended" ? "flex" : "none";
}

function startChat() {
  showView("chat");
  chatStartTime = Date.now();
  msgCount = 0;
  seenRandomMessageIds = new Set();
  recentMessages = [];
  const msgList = document.getElementById("rchatMessages");
  msgList.innerHTML = `<div class="rchat-system">You're now chatting with a random student. Say hi! 👋</div>`;

  pollChatMessages().catch(() => {});
  pollChatState().catch(() => {});
  if (messagePollTimer) clearInterval(messagePollTimer);
  if (chatPollTimer) clearInterval(chatPollTimer);
  messagePollTimer = setInterval(() => { pollChatMessages().catch(() => {}); }, 1000);
  chatPollTimer = setInterval(() => { pollChatState().catch(() => {}); }, 1200);
  document.getElementById("rchatInput")?.focus();

  // Voice: show mic button + subscribe to broadcast channel
  if (HAS_MEDIA_RECORDER && currentChatId) {
    const micBtn = document.getElementById("randomMicBtn");
    if (micBtn) micBtn.style.display = "";
    voiceChannel = supabase.channel(`voice-${currentChatId}`);
    voiceChannel.on("broadcast", { event: "voice_msg" }, (payload) => {
      handleIncomingVoice(payload.payload);
    });
    voiceChannel.subscribe();
  }
}

function appendMessage(msg) {
  const msgList = document.getElementById("rchatMessages");
  const isMine = msg.senderId === myId;
  msgCount++;
  recentMessages.push({ mine: isMine, text: String(msg.message || "").slice(0, 120) });
  if (recentMessages.length > 10) recentMessages.shift();

  const div = document.createElement("div");
  div.className = `rchat-msg ${isMine ? "mine" : "theirs"}`;
  div.innerHTML = renderMsgContent(msg.message);

  if (!isMine) {
    const typingEl = document.getElementById("typingIndicator");
    if (typingEl) typingEl.style.display = "none";
  }

  msgList.appendChild(div);
  msgList.scrollTop = msgList.scrollHeight;
}

function renderMsgContent(text) {
  if (typeof text === "string") {
    if (text.startsWith("[GIF]")) {
      let url = escapeHtml(text.slice(5));
      if (url.includes("giphy.com") && url.endsWith(".gif")) url = url.slice(0, -4) + ".webp";
      return `<img class="msg-gif" src="${url}" loading="lazy" alt="GIF">`;
    }
    if (text.startsWith("[STICKER]")) {
      return `<span class="msg-sticker">${escapeHtml(text.slice(9))}</span>`;
    }
  }
  return escapeHtml(text || "");
}

async function setTyping(isTyping) {
  if (!currentChatId || !currentChatMeta) return;
  try {
    const field = getMyTypingField();
    await supabase.from("random_chats").update({ [field]: isTyping }).eq("id", currentChatId);
  } catch (_) {}
}

window.sendRandomMsg = async function() {
  if (!currentChatId) return;

  const now = Date.now();
  if (now - lastMsgTime < MSG_COOLDOWN) {
    showToast("Slow down! Wait a moment.", "error");
    return;
  }

  const input = document.getElementById("rchatInput");
  const text = input.value.trim();
  if (!text) return;

  const isMedia = text.startsWith("[GIF]") || text.startsWith("[STICKER]");
  if (!isMedia) {
    if (filterEnabled && containsNSFW(text)) {
      showToast("Message contains inappropriate content.", "error");
      return;
    }
    if (containsNSFWStrict(text)) {
      showToast("That language is not allowed.", "error");
      return;
    }
  }

  input.value = "";
  lastMsgTime = now;
  if (typingTimer) {
    clearTimeout(typingTimer);
    typingTimer = null;
  }
  setTyping(false);

  const { error } = await supabase.from("random_chat_messages").insert({
    chat_id: currentChatId,
    sender_device_id: myId,
    message: text.slice(0, 500)
  });

  if (error) {
    showToast("Failed to send message.", "error");
    input.value = text;
    return;
  }

  pollChatMessages().catch(() => {});
};

window.reportRandomChat = async function() {
  const info = currentChatId && partnerId
    ? { chatId: currentChatId, partnerId, partnerNick: partnerNick || "Stranger", transcript: recentMessages.slice() }
    : lastChatInfo;
  if (!info) { showToast("Nothing to report yet.", "error"); return; }
  const key = "reported_rc_" + info.chatId;
  if (localStorage.getItem(key)) {
    showToast("You've already reported this chat.", "error");
    return;
  }
  const reason = prompt(
    "Why are you reporting this chat?\n\n" +
    "1 = NSFW / Inappropriate\n2 = Harassment\n3 = Spam\n4 = Threats / unsafe\n\nEnter number (1-4):"
  );
  if (!reason) return;
  const reasonMap = { "1": "nsfw", "2": "harassment", "3": "spam", "4": "unsafe" };
  const reasonKey = reasonMap[reason.trim()] || "other";
  const preview = info.transcript
    .map(m => `${m.mine ? "me" : "them"}: ${m.text}`)
    .join(" | ")
    .slice(0, 150);
  try {
    await setDoc(doc(db, "reports", "random_" + info.chatId), {
      type: "random_chat",
      targetDeviceId: info.partnerId,
      postMessage: preview || "[no messages]",
      postFrom: info.partnerNick,
      reportCount: increment(1),
      reporterIds: arrayUnion(myId),
      reasons: { [reasonKey]: increment(1) },
      lastReportedAt: serverTimestamp()
    }, { merge: true });
    localStorage.setItem(key, "1");
    showToast("🚩 Report submitted. Moderators will review it.");
  } catch (_) {
    showToast("Report failed. Please try again.", "error");
  }
};

window.blockAndSkipRandom = async function() {
  if (!currentChatId || !partnerId) return;
  if (!confirm("Block this stranger? You'll never be matched with them again.")) return;
  addBlockedId(partnerId);
  showToast("🚫 Blocked. Finding someone new...");
  if (currentChatId) {
    await supabase.from("random_chats").update({ status: "ended" }).eq("id", currentChatId);
  }
  cleanup();
  enterQueue();
};

window.skipChat = async function() {
  if (skipCooldown) {
    showToast("Wait a few seconds before skipping again.", "error");
    return;
  }

  if (currentChatId) {
    await supabase.from("random_chats").update({ status: "ended" }).eq("id", currentChatId);
  }

  cleanup();
  skipCooldown = true;
  setTimeout(() => { skipCooldown = false; }, 3000);
  enterQueue();
};

window.saveChat = async function() {
  if (!currentChatId || !partnerId) return;

  const saveChatId = currentChatId;
  const savePartnerId = partnerId;
  const savePartnerNick = partnerNick || "Stranger";

  const btn = document.querySelector(".rchat-btn.save");
  if (btn) { btn.disabled = true; btn.textContent = "Saving..."; }

  try {
    const { data: messages, error } = await supabase
      .from("random_chat_messages")
      .select("*")
      .eq("chat_id", saveChatId)
      .order("created_at", { ascending: true });

    if (error) throw error;

    if (!messages || messages.length === 0) {
      showToast("No messages to save.", "error");
      if (btn) { btn.disabled = false; btn.textContent = "Save 💬"; }
      return;
    }

    const conversationId = await ensureDmConversation(myId, savePartnerId);
    const dmMessages = messages.map(msg => ({
      conversation_id: conversationId,
      sender_device_id: msg.sender_device_id,
      receiver_device_id: msg.sender_device_id === myId ? savePartnerId : myId,
      sender_nick: msg.sender_device_id === myId ? myNick : savePartnerNick,
      receiver_nick: msg.sender_device_id === myId ? savePartnerNick : myNick,
      message: msg.message,
      deleted: false,
      read: true,
      created_at: msg.created_at || new Date().toISOString()
    }));

    const { error: messageInsertError } = await supabase
      .from("dm_messages")
      .insert(dmMessages);
    if (messageInsertError) throw messageInsertError;

    const lastMessage = dmMessages[dmMessages.length - 1];
    const conversationPatch = {
      last_message_text: lastMessage.message,
      last_message_at: lastMessage.created_at,
      last_sender_device_id: lastMessage.sender_device_id,
      updated_at: lastMessage.created_at
    };

    const { error: conversationUpdateError } = await supabase
      .from("dm_conversations")
      .update(conversationPatch)
      .eq("id", conversationId);
    if (conversationUpdateError) throw conversationUpdateError;

    const { error: inboxError } = await supabase
      .from("dm_inbox")
      .upsert([
        {
          device_id: myId,
          conversation_id: conversationId,
          other_device_id: savePartnerId,
          other_nick: savePartnerNick,
          last_message_text: lastMessage.message,
          last_message_at: lastMessage.created_at,
          last_sender_device_id: lastMessage.sender_device_id,
          unread_count: 0,
          updated_at: lastMessage.created_at
        },
        {
          device_id: savePartnerId,
          conversation_id: conversationId,
          other_device_id: myId,
          other_nick: myNick,
          last_message_text: lastMessage.message,
          last_message_at: lastMessage.created_at,
          last_sender_device_id: lastMessage.sender_device_id,
          unread_count: 0,
          updated_at: lastMessage.created_at
        }
      ], { onConflict: "device_id,conversation_id" });
    if (inboxError) throw inboxError;

    await supabase.from("random_chats").update({ status: "saved" }).eq("id", saveChatId);

    cleanup();
    showToast(`Saved ${dmMessages.length} messages to inbox!`);
    setTimeout(() => {
      window.location.href = `chat.html?to=${encodeURIComponent(savePartnerId)}&nick=${encodeURIComponent(savePartnerNick)}`;
    }, 1000);
  } catch (e) {
    console.error("Save failed:", e);
    showToast("Failed to save chat. Try again.", "error");
    if (btn) { btn.disabled = false; btn.textContent = "Save 💬"; }
  }
};

function showEnded(reason) {
  const duration = chatStartTime ? Math.floor((Date.now() - chatStartTime) / 1000) : 0;
  const durationText = duration >= 60 ? `${Math.floor(duration / 60)}m ${duration % 60}s` : `${duration}s`;
  cleanup();
  showView("ended");
  document.getElementById("endedText").textContent = reason || "Chat ended";
  const statsEl = document.getElementById("endedStats");
  if (statsEl) statsEl.textContent = msgCount > 0 ? `${msgCount} messages · ${durationText}` : "";
}

function cleanup() {
  if (currentChatId && partnerId) {
    lastChatInfo = {
      chatId: currentChatId,
      partnerId,
      partnerNick: partnerNick || "Stranger",
      transcript: recentMessages.slice()
    };
  }
  if (matchRetryTimer) {
    clearTimeout(matchRetryTimer);
    matchRetryTimer = null;
  }
  if (chatPollTimer) {
    clearInterval(chatPollTimer);
    chatPollTimer = null;
  }
  if (messagePollTimer) {
    clearInterval(messagePollTimer);
    messagePollTimer = null;
  }
  // Voice cleanup
  if (voiceChannel) { supabase.removeChannel(voiceChannel); voiceChannel = null; }
  if (mediaRecorder && mediaRecorder.state !== "inactive") { try { mediaRecorder.stop(); } catch (_) {} }
  mediaRecorder = null;
  audioChunks = [];
  isRecording = false;
  if (recordingTimerInterval) { clearInterval(recordingTimerInterval); recordingTimerInterval = null; }
  const recBar = document.getElementById("voiceRecordingBar");
  if (recBar) recBar.classList.remove("active");
  const micBtn = document.getElementById("randomMicBtn");
  if (micBtn) { micBtn.classList.remove("recording"); micBtn.style.display = "none"; }

  currentChatId = null;
  currentChatMeta = null;
  partnerId = null;
  partnerNick = null;
  isEnteringQueue = false;
  seenRandomMessageIds = new Set();
}

async function cleanupStaleEntry() {
  // Queue cleanup is handled in the database function.
}

window.addEventListener("beforeunload", () => {
  if (currentChatId) {
    supabase.from("random_chats").update({ status: "ended" }).eq("id", currentChatId).then(() => {});
  }
  try {
    callSupabaseRpc("leave_random_queue", { p_device_id: myId }, true);
  } catch (_) {}
  cleanup();
});

/* ── VOICE RECORDING ── */
window.toggleVoiceRecording = function() {
  if (!currentChatId || !HAS_MEDIA_RECORDER) return;
  if (isRecording) {
    stopVoiceRecording();
  } else {
    startVoiceRecording();
  }
};

async function startVoiceRecording() {
  if (isRecording) return;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });

    // Determine supported MIME type
    let mimeType = "audio/webm;codecs=opus";
    if (!MediaRecorder.isTypeSupported(mimeType)) {
      mimeType = "audio/webm";
      if (!MediaRecorder.isTypeSupported(mimeType)) {
        mimeType = "audio/ogg;codecs=opus";
        if (!MediaRecorder.isTypeSupported(mimeType)) {
          mimeType = ""; // let browser choose
        }
      }
    }

    const options = mimeType
      ? { mimeType, audioBitsPerSecond: 16000 }
      : { audioBitsPerSecond: 16000 };

    mediaRecorder = new MediaRecorder(stream, options);
    audioChunks = [];

    mediaRecorder.ondataavailable = (e) => {
      if (e.data.size > 0) audioChunks.push(e.data);
    };

    mediaRecorder.onstop = () => {
      // Stop all tracks
      stream.getTracks().forEach(t => t.stop());
      finishRecording();
    };

    mediaRecorder.start(100); // collect chunks every 100ms
    isRecording = true;
    recordingStartTime = Date.now();

    // UI: show recording state
    const micBtn = document.getElementById("randomMicBtn");
    if (micBtn) micBtn.classList.add("recording");
    const recBar = document.getElementById("voiceRecordingBar");
    if (recBar) recBar.classList.add("active");
    updateRecordingTimer();
    recordingTimerInterval = setInterval(updateRecordingTimer, 200);

    // Auto-stop after MAX_VOICE_DURATION
    setTimeout(() => {
      if (isRecording && mediaRecorder && mediaRecorder.state === "recording") {
        stopVoiceRecording();
      }
    }, MAX_VOICE_DURATION * 1000);

  } catch (e) {
    if (e.name === "NotAllowedError" || e.name === "PermissionDeniedError") {
      showToast("Microphone access is needed for voice messages.", "error");
    } else {
      showToast("Could not start recording.", "error");
    }
  }
}

function stopVoiceRecording() {
  if (!isRecording || !mediaRecorder) return;
  isRecording = false;
  if (recordingTimerInterval) { clearInterval(recordingTimerInterval); recordingTimerInterval = null; }
  const recBar = document.getElementById("voiceRecordingBar");
  if (recBar) recBar.classList.remove("active");
  const micBtn = document.getElementById("randomMicBtn");
  if (micBtn) micBtn.classList.remove("recording");

  if (mediaRecorder.state === "recording") {
    mediaRecorder.stop();
  }
}

window.cancelVoiceRecording = function() {
  if (!isRecording || !mediaRecorder) return;
  isRecording = false;
  audioChunks = []; // discard
  if (recordingTimerInterval) { clearInterval(recordingTimerInterval); recordingTimerInterval = null; }
  const recBar = document.getElementById("voiceRecordingBar");
  if (recBar) recBar.classList.remove("active");
  const micBtn = document.getElementById("randomMicBtn");
  if (micBtn) micBtn.classList.remove("recording");

  if (mediaRecorder.state === "recording") {
    mediaRecorder.stop();
  }
  // Since audioChunks is empty, finishRecording will do nothing
};

function updateRecordingTimer() {
  if (!recordingStartTime) return;
  const elapsed = Math.floor((Date.now() - recordingStartTime) / 1000);
  const mins = Math.floor(elapsed / 60);
  const secs = elapsed % 60;
  const el = document.getElementById("voiceRecTimer");
  if (el) el.textContent = `${mins}:${secs.toString().padStart(2, "0")}`;
}

async function finishRecording() {
  if (!audioChunks.length) return; // cancelled
  const duration = recordingStartTime ? Math.round((Date.now() - recordingStartTime) / 1000) : 0;
  recordingStartTime = null;

  const blob = new Blob(audioChunks, { type: audioChunks[0]?.type || "audio/webm" });
  audioChunks = [];

  // Convert to base64
  const reader = new FileReader();
  reader.onloadend = () => {
    const base64 = reader.result; // data:audio/webm;base64,...

    // Check size (~800KB safety limit for broadcast)
    if (base64.length > 800000) {
      showToast("Recording too long. Try a shorter message.", "error");
      return;
    }

    // Send via broadcast
    if (voiceChannel) {
      voiceChannel.send({
        type: "broadcast",
        event: "voice_msg",
        payload: { senderId: myId, audio: base64, duration }
      });
    }

    // Show locally
    appendVoiceMessage({ senderId: myId, audio: base64, duration });
  };
  reader.readAsDataURL(blob);
}

function handleIncomingVoice(payload) {
  if (!payload || payload.senderId === myId) return;
  appendVoiceMessage(payload);
}

function appendVoiceMessage(msg) {
  const msgList = document.getElementById("rchatMessages");
  if (!msgList) return;
  const isMine = msg.senderId === myId;
  msgCount++;

  const div = document.createElement("div");
  div.className = `rchat-msg ${isMine ? "mine" : "theirs"}`;

  const durationText = msg.duration ? `${Math.floor(msg.duration / 60)}:${(msg.duration % 60).toString().padStart(2, "0")}` : "0:00";

  div.innerHTML = `
    <div class="voice-player">
      <button class="voice-play-btn" data-playing="0">▶</button>
      <div class="voice-progress-wrap">
        <div class="voice-progress-fill"></div>
      </div>
      <span class="voice-duration">${durationText}</span>
    </div>
  `;

  // Create audio element
  const audioData = msg.audio;
  const playBtn = div.querySelector(".voice-play-btn");
  const progressFill = div.querySelector(".voice-progress-fill");
  const durationEl = div.querySelector(".voice-duration");
  let audio = null;

  playBtn.addEventListener("click", () => {
    if (!audio) {
      // Convert base64 data URL to blob
      const byteString = atob(audioData.split(",")[1]);
      const mimeString = audioData.split(",")[0].split(":")[1].split(";")[0];
      const ab = new ArrayBuffer(byteString.length);
      const ia = new Uint8Array(ab);
      for (let i = 0; i < byteString.length; i++) ia[i] = byteString.charCodeAt(i);
      const audioBlob = new Blob([ab], { type: mimeString });
      audio = new Audio(URL.createObjectURL(audioBlob));

      audio.addEventListener("timeupdate", () => {
        if (audio.duration) {
          const pct = (audio.currentTime / audio.duration) * 100;
          progressFill.style.width = pct + "%";
          const remaining = Math.ceil(audio.duration - audio.currentTime);
          durationEl.textContent = `${Math.floor(remaining / 60)}:${(remaining % 60).toString().padStart(2, "0")}`;
        }
      });

      audio.addEventListener("ended", () => {
        playBtn.textContent = "▶";
        playBtn.dataset.playing = "0";
        progressFill.style.width = "0%";
        durationEl.textContent = durationText;
      });
    }

    if (playBtn.dataset.playing === "1") {
      audio.pause();
      playBtn.textContent = "▶";
      playBtn.dataset.playing = "0";
    } else {
      audio.play();
      playBtn.textContent = "⏸";
      playBtn.dataset.playing = "1";
    }
  });

  // Click on progress bar to seek
  const progressWrap = div.querySelector(".voice-progress-wrap");
  progressWrap.addEventListener("click", (e) => {
    if (!audio || !audio.duration) return;
    const rect = progressWrap.getBoundingClientRect();
    const pct = (e.clientX - rect.left) / rect.width;
    audio.currentTime = pct * audio.duration;
  });

  msgList.appendChild(div);
  msgList.scrollTop = msgList.scrollHeight;
}

let visibilityLeaveTimer = null;
document.addEventListener("visibilitychange", () => {
  // Stop voice recording if tab goes hidden
  if (document.visibilityState === "hidden" && isRecording) {
    stopVoiceRecording();
  }
  if (document.visibilityState === "hidden" && !currentChatId) {
    visibilityLeaveTimer = setTimeout(() => {
      if (!currentChatId) {
        callSupabaseRpc("leave_random_queue", { p_device_id: myId }).catch(() => {});
        if (matchRetryTimer) {
          clearTimeout(matchRetryTimer);
          matchRetryTimer = null;
        }
      }
    }, 120000);
  } else if (document.visibilityState === "visible") {
    if (visibilityLeaveTimer) {
      clearTimeout(visibilityLeaveTimer);
      visibilityLeaveTimer = null;
    }
  }
});
