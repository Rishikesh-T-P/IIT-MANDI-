/**
 * meetup.js — IIT Mandi Campus Meetups
 * Create events, vote on time/place, group chat, DM participants.
 * Uses Supabase for all data (free tier friendly).
 */

import { db, getDeviceId, getMyNickname, escapeHtml, showToast, timeAgo, verifyAdminSession, loadFeatureToggle, checkDailyLimit, trackFeatureOpen } from "./firebase-config.js";
trackFeatureOpen("meetup");
import { getSupabase, getSupabaseConfig } from "./supabase-config.js";
import { containsNSFW, containsNSFWStrict, setFilterEnabled } from "./filter.js";
import { openPicker } from "./picker.js";

const supabase = getSupabase();
const { supabaseUrl, supabaseAnonKey } = getSupabaseConfig();
const myId = getDeviceId();
const myNick = getMyNickname();

let allMeetups = [];
let currentCategory = "all";
let currentMeetupId = null;
let currentMeetupData = null;
let currentParticipants = [];
let currentOptions = [];
let currentVotes = [];
let isCreator = false;
let isAdmin = false;
let isParticipant = false;
let messagePollTimer = null;
let seenMessageIds = new Set();
let currentChatPollVotes = [];
let notifChannel = null;

const MSG_COOLDOWN = 1500;
const MEETUP_CHAT_POLL_PREFIX = "[POLL]";
let lastMsgTime = 0;

const CAT = {
  sports:  { label: "Sports",  emoji: "⚽" },
  study:   { label: "Study",   emoji: "📖" },
  food:    { label: "Food",    emoji: "🍕" },
  hangout: { label: "Hangout", emoji: "🎯" },
  other:   { label: "Other",   emoji: "📌" },
};

function encodeMeetupChatPoll(question, options) {
  return `${MEETUP_CHAT_POLL_PREFIX}${JSON.stringify({ question, options })}`;
}

function parseMeetupChatPoll(rawMessage) {
  if (typeof rawMessage !== "string" || !rawMessage.startsWith(MEETUP_CHAT_POLL_PREFIX)) return null;
  try {
    const parsed = JSON.parse(rawMessage.slice(MEETUP_CHAT_POLL_PREFIX.length));
    const question = String(parsed?.question || "").trim();
    const options = Array.isArray(parsed?.options)
      ? parsed.options.map(opt => String(opt || "").trim()).filter(Boolean).slice(0, 4)
      : [];
    if (!question || options.length < 2) return null;
    return { question, options };
  } catch {
    return null;
  }
}

function getMeetupChatPollVotes(messageId) {
  return currentChatPollVotes.filter(v => v.message_id === messageId);
}

function getMeetupNotificationBody(msg) {
  const poll = parseMeetupChatPoll(msg.message);
  if (poll) return `${msg.sender_nick} posted a poll: ${poll.question}`;
  return `${msg.sender_nick}: ${String(msg.message || "").slice(0, 80)}`;
}

/* ── SUPABASE RPC HELPER ── */
async function callSupabaseRpc(fnName, body) {
  const resp = await fetch(`${supabaseUrl}/rest/v1/rpc/${fnName}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: supabaseAnonKey,
      Authorization: `Bearer ${supabaseAnonKey}`
    },
    body: JSON.stringify(body)
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(data?.message || `status_${resp.status}`);
  return data;
}

/* ── INIT ── */
async function init() {
  const enabled = await loadFeatureToggle("meetupEnabled", true);
  if (!enabled) {
    document.getElementById("browseView").innerHTML = `
      <div style="text-align:center;padding:80px 20px">
        <div style="font-size:48px;margin-bottom:16px">🤝</div>
        <h2 style="color:var(--text);margin-bottom:8px">Campus Meetups is currently disabled</h2>
        <p style="color:var(--text3);font-size:14px">The admin has temporarily turned off meetups. Check back later!</p>
        <a href="/" class="btn-primary" style="display:inline-block;margin-top:16px;text-decoration:none">← Back to Home</a>
      </div>`;
    return;
  }

  isAdmin = await verifyAdminSession();

  // Close expired meetups lazily
  try { await callSupabaseRpc("close_expired_meetups", {}); } catch (_) {}

  await loadMeetups();
  setupMeetupNotifications();

  // Check URL for direct meetup link
  const urlParams = new URLSearchParams(window.location.search);
  const meetupId = urlParams.get("id");
  if (meetupId) {
    openMeetupDetail(meetupId);
  }
}

/* ── LOAD MEETUPS ── */
async function loadMeetups() {
  try {
    const { data: meetups, error } = await supabase
      .from("meetups")
      .select("*")
      .eq("status", "active")
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) throw error;

    // Load participant counts
    const meetupIds = meetups.map(m => m.id);
    let participantCounts = {};
    if (meetupIds.length > 0) {
      const { data: pData } = await supabase
        .from("meetup_participants")
        .select("meetup_id")
        .in("meetup_id", meetupIds);
      if (pData) {
        pData.forEach(p => {
          participantCounts[p.meetup_id] = (participantCounts[p.meetup_id] || 0) + 1;
        });
      }
    }

    // Load my participations
    let myMeetupIds = new Set();
    if (meetupIds.length > 0) {
      const { data: myParts } = await supabase
        .from("meetup_participants")
        .select("meetup_id")
        .eq("device_id", myId)
        .in("meetup_id", meetupIds);
      if (myParts) myParts.forEach(p => myMeetupIds.add(p.meetup_id));
    }

    // Load finalized options
    let finalizedOptions = {};
    const finalizedMeetups = meetups.filter(m => m.finalized_option_id);
    if (finalizedMeetups.length > 0) {
      const optionIds = finalizedMeetups.map(m => m.finalized_option_id);
      const { data: opts } = await supabase
        .from("meetup_options")
        .select("id, label")
        .in("id", optionIds);
      if (opts) opts.forEach(o => { finalizedOptions[o.id] = o.label; });
    }

    allMeetups = meetups.map(m => ({
      ...m,
      participantCount: participantCounts[m.id] || 0,
      isJoined: myMeetupIds.has(m.id),
      finalizedLabel: m.finalized_option_id ? finalizedOptions[m.finalized_option_id] || null : null
    }));

    renderMeetupGrid(allMeetups);
  } catch (e) {
    document.getElementById("meetupGrid").innerHTML =
      `<div class="meetup-empty">Couldn't load meetups. Please try again.</div>`;
  }
}

/* ── RENDER GRID ── */
function renderMeetupGrid(meetups) {
  const grid = document.getElementById("meetupGrid");
  let list = meetups;

  if (currentCategory === "mine") {
    list = meetups.filter(m => m.isJoined || m.creator_device_id === myId);
  } else if (currentCategory !== "all") {
    list = meetups.filter(m => m.category === currentCategory);
  }

  if (!list.length) {
    const msg = currentCategory === "mine"
      ? "You haven't joined any meetups yet."
      : "No meetups in this category. Create one!";
    grid.innerHTML = `<div class="meetup-empty">${msg}</div>`;
    return;
  }

  grid.innerHTML = "";
  list.forEach(m => {
    const cat = CAT[m.category] || CAT.other;
    const card = document.createElement("div");
    card.className = "meetup-card";
    card.onclick = () => openMeetupDetail(m.id);

    const ago = m.created_at ? timeAgo({ seconds: new Date(m.created_at).getTime() / 1000 }) : "";

    card.innerHTML = `
      <div class="meetup-card-header">
        <span class="meetup-cat-icon">${cat.emoji}</span>
        <span class="meetup-cat-label">${cat.label}</span>
        ${m.finalized_option_id ? '<span class="meetup-status-badge finalized">✓ Confirmed</span>' : ""}
      </div>
      <div class="meetup-card-body">
        <div class="meetup-title">${escapeHtml(m.title)}</div>
        ${m.description ? `<div class="meetup-desc">${escapeHtml(m.description)}</div>` : ""}
        <div class="meetup-meta">
          ${m.finalizedLabel ? `<span class="meetup-meta-item">📍 ${escapeHtml(m.finalizedLabel)}</span>` : ""}
          <span class="meetup-meta-item">🕐 ${ago}</span>
        </div>
      </div>
      <div class="meetup-card-footer">
        <span class="meetup-participants">👥 ${m.participantCount}/${m.max_participants} joined</span>
        ${m.isJoined
          ? '<span class="meetup-join-btn joined">Joined ✓</span>'
          : `<span class="meetup-join-btn">Join</span>`
        }
      </div>
    `;
    grid.appendChild(card);
  });
}

/* ── CATEGORY FILTER ── */
window.filterCategory = function(cat, el) {
  currentCategory = cat;
  document.querySelectorAll(".cat-tab").forEach(t => t.classList.remove("active"));
  el.classList.add("active");
  renderMeetupGrid(allMeetups);
};

/* ── OPEN DETAIL ── */
async function openMeetupDetail(meetupId) {
  currentMeetupId = meetupId;
  seenMessageIds = new Set();
  currentChatPollVotes = [];

  try {
    // Load meetup data
    const { data: meetup, error } = await supabase
      .from("meetups")
      .select("*")
      .eq("id", meetupId)
      .maybeSingle();
    if (error || !meetup) throw error || new Error("Not found");
    currentMeetupData = meetup;

    // Load options, votes, participants in parallel
    const [optRes, voteRes, partRes] = await Promise.all([
      supabase.from("meetup_options").select("*").eq("meetup_id", meetupId).order("created_at", { ascending: true }),
      supabase.from("meetup_votes").select("*").eq("meetup_id", meetupId),
      supabase.from("meetup_participants").select("*").eq("meetup_id", meetupId).order("joined_at", { ascending: true })
    ]);

    currentOptions = optRes.data || [];
    currentVotes = voteRes.data || [];
    currentParticipants = partRes.data || [];

    isCreator = meetup.creator_device_id === myId;
    isParticipant = currentParticipants.some(p => p.device_id === myId);

    const isClosed = meetup.status === "closed" || meetup.status === "cancelled";

    // Render detail header
    renderDetailHeader(meetup, isClosed);

    // Render voting section
    renderVotingSection(isClosed);

    // Render participants
    renderParticipants(isClosed);

    // Render chat (only for participants)
    renderChat(isClosed);

    // Show detail view, hide browse
    document.getElementById("browseView").style.display = "none";
    document.getElementById("detailView").classList.add("active");

  } catch (e) {
    showToast("Failed to load meetup details.", "error");
  }
}

window.openMeetupDetail = openMeetupDetail;

function renderDetailHeader(meetup, isClosed) {
  const cat = CAT[meetup.category] || CAT.other;
  const ago = meetup.created_at ? timeAgo({ seconds: new Date(meetup.created_at).getTime() / 1000 }) : "";

  let statusText = "";
  if (meetup.status === "cancelled") statusText = `<span class="meetup-status-badge" style="background:#ff444422;color:#ff4444">Cancelled</span>`;
  else if (meetup.status === "closed") statusText = `<span class="meetup-status-badge">Closed</span>`;
  else if (meetup.finalized_option_id) statusText = `<span class="meetup-status-badge finalized">✓ Confirmed</span>`;

  const headerEl = document.getElementById("detailHeader");
  headerEl.innerHTML = `
    <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px">
      <span style="font-size:28px">${cat.emoji}</span>
      <span class="meetup-cat-label">${cat.label}</span>
      ${statusText}
    </div>
    <div class="meetup-detail-title">${escapeHtml(meetup.title)}</div>
    ${meetup.description ? `<div class="meetup-detail-desc">${escapeHtml(meetup.description)}</div>` : ""}
    <div class="meetup-detail-meta">
      <span>👤 Created by ${escapeHtml(meetup.creator_nick)}</span>
      <span>🕐 ${ago}</span>
      <span>👥 ${currentParticipants.length}/${meetup.max_participants}</span>
    </div>
    <div class="meetup-detail-actions" id="detailActions">
      ${!isClosed && !isParticipant && currentParticipants.length < meetup.max_participants
        ? `<button class="btn-primary" onclick="joinMeetup()">Join Meetup</button>` : ""}
      ${!isClosed && isParticipant && !isCreator
        ? `<button class="btn-ghost" onclick="leaveMeetup()">Leave Meetup</button>` : ""}
      ${!isClosed && (isCreator || isAdmin)
        ? `<button class="btn-danger" onclick="cancelMeetup()" style="padding:7px 18px;border-radius:20px;font-size:13px">Cancel Meetup</button>` : ""}
      ${!isParticipant && !isClosed && currentParticipants.length >= meetup.max_participants
        ? `<span style="font-size:13px;color:var(--text3)">Meetup is full</span>` : ""}
    </div>
  `;
}

/* ── VOTING ── */
function renderVotingSection(isClosed) {
  const section = document.getElementById("voteSection");
  if (!currentOptions.length) { section.style.display = "none"; return; }
  section.style.display = "";

  const isFinalized = !!currentMeetupData.finalized_option_id;
  const totalVoters = new Set(currentVotes.map(v => v.device_id)).size;

  let html = `<div class="vote-section-title">${isFinalized ? "✓ Confirmed Option" : "📊 Vote for your preferred option"}</div>`;

  currentOptions.forEach(opt => {
    const optVotes = currentVotes.filter(v => v.option_id === opt.id);
    const count = optVotes.length;
    const pct = totalVoters > 0 ? Math.round((count / totalVoters) * 100) : 0;
    const myVote = optVotes.some(v => v.device_id === myId);
    const isFinalizedOpt = currentMeetupData.finalized_option_id === opt.id;

    let cls = "vote-option";
    if (isFinalizedOpt) cls += " finalized";
    else if (isFinalized) cls += " greyed";
    else if (myVote) cls += " voted";

    const canVote = !isClosed && !isFinalized && (isParticipant || isAdmin);

    html += `
      <div class="${cls}" ${canVote ? `onclick="toggleVote('${encodeURIComponent(opt.id)}')"` : ""}>
        <div class="vote-bar" style="width:${pct}%"></div>
        <span class="vote-label">${escapeHtml(opt.label)}</span>
        ${myVote && !isFinalized ? '<span class="vote-check">✓</span>' : ""}
        <span class="vote-count">${count} vote${count !== 1 ? "s" : ""}${totalVoters > 0 ? ` (${pct}%)` : ""}</span>
        ${!isClosed && !isFinalized && (isCreator || isAdmin) ? `<button class="btn-finalize" onclick="event.stopPropagation();finalizeOption('${encodeURIComponent(opt.id)}')">Finalize</button>` : ""}
        ${isFinalizedOpt ? '<span class="vote-check" style="color:var(--success)">✓</span>' : ""}
      </div>
    `;
  });

  section.innerHTML = html;
}

window.toggleVote = async function(rawOptionId) {
  if (!isParticipant && !isAdmin) { showToast("Join the meetup to vote.", "error"); return; }
  const optionId = decodeURIComponent(rawOptionId);

  const existing = currentVotes.find(v => v.option_id === optionId && v.device_id === myId);
  try {
    if (existing) {
      await supabase.from("meetup_votes").delete().eq("id", existing.id);
      currentVotes = currentVotes.filter(v => v.id !== existing.id);
    } else {
      const { data, error } = await supabase.from("meetup_votes").insert({
        option_id: optionId,
        meetup_id: currentMeetupId,
        device_id: myId
      }).select().single();
      if (error) throw error;
      currentVotes.push(data);
    }
    renderVotingSection(false);
  } catch (e) {
    showToast("Failed to vote. Try again.", "error");
  }
};

window.finalizeOption = async function(rawOptionId) {
  if (!isCreator && !isAdmin) return;
  const optionId = decodeURIComponent(rawOptionId);
  if (!confirm("Finalize this option? Voting will be locked.")) return;

  try {
    await supabase.from("meetups").update({ finalized_option_id: optionId }).eq("id", currentMeetupId);
    currentMeetupData.finalized_option_id = optionId;
    renderVotingSection(false);
    renderDetailHeader(currentMeetupData, false);
    showToast("Option finalized!");
  } catch (e) {
    showToast("Failed to finalize.", "error");
  }
};

/* ── PARTICIPANTS ── */
function renderParticipants(isClosed) {
  const section = document.getElementById("participantsSection");
  if (!currentParticipants.length) { section.style.display = "none"; return; }
  section.style.display = "";

  let html = `<div class="participants-title">👥 Participants (${currentParticipants.length})</div>`;

  currentParticipants.forEach(p => {
    const emojiMatch = p.nickname.match(/\p{Emoji_Presentation}/u);
    const avatar = emojiMatch ? emojiMatch[0] : "👤";
    const isSelf = p.device_id === myId;
    const isCreatorP = p.role === "creator";

    html += `
      <div class="participant-item">
        <span class="participant-avatar">${avatar}</span>
        <span class="participant-nick">${escapeHtml(p.nickname)}${isSelf ? " (you)" : ""}</span>
        ${isCreatorP ? '<span class="participant-role">Creator</span>' : ""}
        <div class="participant-actions">
          ${!isSelf ? `<button class="btn-dm-small" onclick="dmParticipant('${encodeURIComponent(p.device_id)}','${encodeURIComponent(p.nickname)}')">DM</button>` : ""}
          ${!isClosed && (isCreator || isAdmin) && !isSelf && !isCreatorP ? `<button class="btn-kick" onclick="kickParticipant('${encodeURIComponent(p.device_id)}','${encodeURIComponent(p.nickname)}')">Kick</button>` : ""}
        </div>
      </div>
    `;
  });

  section.innerHTML = html;
}

/* ── GROUP CHAT ── */
function renderChat(isClosed) {
  const section = document.getElementById("chatSection");
  if (!isParticipant && !isAdmin) { section.style.display = "none"; return; }
  section.style.display = "";

  const msgArea = document.getElementById("chatMessages");
  const inputBar = document.getElementById("chatInputBar");
  const pollBtn = document.getElementById("meetupPollBtn");

  if (isClosed) {
    msgArea.innerHTML = `<div class="meetup-chat-ended">This meetup has ended. Chat is read-only.</div>`;
    inputBar.style.display = "none";
    return;
  }

  if (!isParticipant && !isAdmin) {
    inputBar.style.display = "none";
    if (pollBtn) pollBtn.style.display = "none";
    msgArea.innerHTML = `<div class="meetup-chat-system">Only meetup participants can send messages or vote in chat polls.</div>`;
  } else {
    inputBar.style.display = "flex";
    if (pollBtn) pollBtn.style.display = "inline-flex";
    msgArea.innerHTML = `<div class="meetup-chat-system">Welcome to the group chat! Be respectful.</div>`;
  }

  // Start polling
  if (messagePollTimer) clearInterval(messagePollTimer);
  pollMeetupMessages().catch(() => {});
  messagePollTimer = setInterval(() => { pollMeetupMessages().catch(() => {}); }, 1000);

  // Setup picker
  const pickerBtn = document.getElementById("meetupPickerBtn");
  const chatInput = document.getElementById("meetupChatInput");
  if (pickerBtn && chatInput) {
    pickerBtn.onclick = () => {
      openPicker(pickerBtn, (val) => {
        if (val.startsWith("[GIF]") || val.startsWith("[STICKER]")) {
          chatInput.value = val;
          window.sendMeetupMessage();
        } else {
          chatInput.value += val;
          chatInput.focus();
        }
      });
    };
  }

  if (chatInput) {
    chatInput.onkeydown = (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        window.sendMeetupMessage();
      }
    };
  }
}

async function pollMeetupMessages() {
  if (!currentMeetupId) return;
  try {
    const [msgRes, voteRes] = await Promise.all([
      supabase
        .from("meetup_messages")
        .select("*")
        .eq("meetup_id", currentMeetupId)
        .eq("deleted", false)
        .order("created_at", { ascending: true })
        .limit(200),
      supabase
        .from("meetup_chat_poll_votes")
        .select("*")
        .eq("meetup_id", currentMeetupId)
        .limit(1000)
    ]);

    if (msgRes.error || !msgRes.data) return;
    currentChatPollVotes = voteRes.data || [];

    msgRes.data.forEach(msg => {
      const existing = document.getElementById(`msg-${msg.id}`);
      if (existing) {
        existing.innerHTML = renderChatMessageMarkup(msg);
        return;
      }
      seenMessageIds.add(msg.id);
      appendChatMessage(msg);
    });
  } catch (_) {}
}

function appendChatMessage(msg) {
  const msgArea = document.getElementById("chatMessages");
  const isMine = msg.sender_device_id === myId;

  const div = document.createElement("div");
  div.className = `meetup-msg ${isMine ? "mine" : "theirs"}`;
  div.id = `msg-${msg.id}`;
  div.innerHTML = renderChatMessageMarkup(msg);
  msgArea.appendChild(div);
  msgArea.scrollTop = msgArea.scrollHeight;
}

function renderChatMessageMarkup(msg) {
  const isMine = msg.sender_device_id === myId;
  let content = "";
  if (!isMine) {
    content += `<div class="meetup-msg-nick">${escapeHtml(msg.sender_nick)}</div>`;
  }

  const canDelete = (isCreator || isAdmin) && !isMine;
  if (canDelete) {
    content += `<span class="meetup-msg-del" onclick="event.stopPropagation();deleteMeetupMsg('${encodeURIComponent(msg.id)}')" title="Delete">✕</span>`;
  }

  content += renderMsgContent(msg.message, msg.id);
  return content;
}

function renderMsgContent(text, messageId) {
  const poll = parseMeetupChatPoll(text);
  if (poll) return renderMeetupChatPoll(messageId, poll);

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

function renderMeetupChatPoll(messageId, poll) {
  const votes = getMeetupChatPollVotes(messageId);
  const myVote = votes.find(v => v.device_id === myId);
  const totalVotes = votes.length;
  const canVote = !!currentMeetupData && currentMeetupData.status === "active" && isParticipant;

  const optionsHtml = poll.options.map((label, index) => {
    const count = votes.filter(v => v.option_index === index).length;
    const pct = totalVotes ? Math.round((count / totalVotes) * 100) : 0;
    const isMyVote = myVote?.option_index === index;
    const classes = ["meetup-chat-poll-option"];
    if (isMyVote) classes.push("my-vote");
    if (!canVote) classes.push("disabled");

    return `
      <div class="${classes.join(" ")}" ${canVote ? `onclick="voteMeetupChatPoll('${messageId}', ${index})"` : ""}>
        <div class="meetup-chat-poll-fill" style="width:${pct}%"></div>
        <div class="meetup-chat-poll-row">
          <span class="meetup-chat-poll-label">${escapeHtml(label)}</span>
          <span class="meetup-chat-poll-meta">${count} vote${count !== 1 ? "s" : ""}${isMyVote ? " • you" : ""}</span>
        </div>
      </div>
    `;
  }).join("");

  const footer = totalVotes
    ? `${totalVotes} total vote${totalVotes !== 1 ? "s" : ""}${canVote ? " • tap an option to change your vote" : ""}`
    : (canVote ? "No votes yet • tap an option to vote" : "No votes yet");

  return `
    <div class="meetup-chat-poll">
      <div class="meetup-chat-poll-tag">Poll</div>
      <div class="meetup-chat-poll-question">${escapeHtml(poll.question)}</div>
      <div class="meetup-chat-poll-options">${optionsHtml}</div>
      <div class="meetup-chat-poll-footer">${footer}</div>
    </div>
  `;
}

window.sendMeetupMessage = async function() {
  if (!currentMeetupId || (!isParticipant && !isAdmin)) return;

  const now = Date.now();
  if (now - lastMsgTime < MSG_COOLDOWN) {
    showToast("Slow down! Wait a moment.", "error");
    return;
  }

  const input = document.getElementById("meetupChatInput");
  const text = input.value.trim();
  if (!text) return;

  const isMedia = text.startsWith("[GIF]") || text.startsWith("[STICKER]");
  if (!isMedia) {
    if (containsNSFW(text)) {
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

  try {
    const { error } = await supabase.from("meetup_messages").insert({
      meetup_id: currentMeetupId,
      sender_device_id: myId,
      sender_nick: myNick,
      message: text.slice(0, 500)
    });
    if (error) throw error;
    pollMeetupMessages();
  } catch (e) {
    showToast("Failed to send message.", "error");
    input.value = text;
  }
};

window.voteMeetupChatPoll = async function(messageId, optionIndex) {
  if (!currentMeetupId || (!isParticipant && !isAdmin)) {
    showToast("Join the meetup to vote in polls.", "error");
    return;
  }
  if (!currentMeetupData || currentMeetupData.status !== "active") return;

  const existing = currentChatPollVotes.find(v => v.message_id === messageId && v.device_id === myId);
  if (existing?.option_index === optionIndex) return;

  try {
    const { data, error } = await supabase
      .from("meetup_chat_poll_votes")
      .upsert({
        meetup_id: currentMeetupId,
        message_id: messageId,
        device_id: myId,
        option_index: optionIndex
      }, { onConflict: "message_id,device_id" })
      .select()
      .single();

    if (error) throw error;

    currentChatPollVotes = currentChatPollVotes.filter(v => !(v.message_id === messageId && v.device_id === myId));
    if (data) currentChatPollVotes.push(data);
    await pollMeetupMessages();
  } catch (e) {
    showToast("Failed to record vote.", "error");
  }
};

window.deleteMeetupMsg = async function(rawMsgId) {
  if (!isCreator && !isAdmin) return;
  const msgId = decodeURIComponent(rawMsgId);
  try {
    await supabase.from("meetup_messages").update({ deleted: true }).eq("id", msgId);
    await supabase.from("meetup_chat_poll_votes").delete().eq("message_id", msgId);
    document.getElementById(`msg-${msgId}`)?.remove();
    seenMessageIds.delete(msgId);
    currentChatPollVotes = currentChatPollVotes.filter(v => v.message_id !== msgId);
  } catch (e) {
    showToast("Failed to delete message.", "error");
  }
};

/* ── JOIN / LEAVE / KICK ── */
window.joinMeetup = async function() {
  if (!currentMeetupId) return;
  if (currentParticipants.length >= currentMeetupData.max_participants) {
    showToast("Meetup is full.", "error");
    return;
  }

  try {
    const { data, error } = await supabase.from("meetup_participants").insert({
      meetup_id: currentMeetupId,
      device_id: myId,
      nickname: myNick,
      role: "member"
    }).select().single();
    if (error) throw error;

    showToast("Joined the meetup!");
    openMeetupDetail(currentMeetupId);
  } catch (e) {
    if (String(e.message).includes("duplicate")) {
      showToast("You've already joined.", "error");
    } else {
      showToast("Failed to join. Try again.", "error");
    }
  }
};

window.leaveMeetup = async function() {
  if (!currentMeetupId || isCreator) return;
  if (!confirm("Leave this meetup?")) return;

  try {
    await supabase.from("meetup_participants")
      .delete()
      .eq("meetup_id", currentMeetupId)
      .eq("device_id", myId);

    showToast("Left the meetup.");
    openMeetupDetail(currentMeetupId);
  } catch (e) {
    showToast("Failed to leave. Try again.", "error");
  }
};

window.kickParticipant = async function(rawDeviceId, rawNickname) {
  if (!isCreator && !isAdmin) return;
  const deviceId = decodeURIComponent(rawDeviceId);
  const nickname = decodeURIComponent(rawNickname);
  if (!confirm(`Remove ${nickname} from this meetup?`)) return;

  try {
    await supabase.from("meetup_participants")
      .delete()
      .eq("meetup_id", currentMeetupId)
      .eq("device_id", deviceId);

    // Also remove their votes
    await supabase.from("meetup_votes")
      .delete()
      .eq("meetup_id", currentMeetupId)
      .eq("device_id", deviceId);
    await supabase.from("meetup_chat_poll_votes")
      .delete()
      .eq("meetup_id", currentMeetupId)
      .eq("device_id", deviceId);

    showToast(`${nickname} has been removed.`);
    openMeetupDetail(currentMeetupId);
  } catch (e) {
    showToast("Failed to remove participant.", "error");
  }
};

/* ── CANCEL MEETUP ── */
window.cancelMeetup = async function() {
  if (!isCreator && !isAdmin) return;
  if (!confirm("Cancel this meetup? This cannot be undone.")) return;

  try {
    await supabase.from("meetups").update({ status: "cancelled" }).eq("id", currentMeetupId);
    showToast("Meetup cancelled.");
    openMeetupDetail(currentMeetupId);
  } catch (e) {
    showToast("Failed to cancel. Try again.", "error");
  }
};

/* ── DM PARTICIPANT ── */
window.dmParticipant = function(deviceId, nickname) {
  window.location.href = `chat.html?to=${deviceId}&nick=${nickname}`;
};

function resetMeetupPollModal() {
  document.getElementById("meetupPollQuestion").value = "";
  document.getElementById("meetupPollOptionInputs").innerHTML = `
    <div class="option-row"><input type="text" maxlength="80" class="meetup-poll-option-input" placeholder="Option 1"></div>
    <div class="option-row"><input type="text" maxlength="80" class="meetup-poll-option-input" placeholder="Option 2"></div>
  `;
}

window.openMeetupPollModal = function() {
  if (!currentMeetupId || (!isParticipant && !isAdmin)) {
    showToast("Join the meetup to create a poll.", "error");
    return;
  }
  resetMeetupPollModal();
  document.getElementById("meetupPollModal").classList.add("open");
  document.getElementById("meetupPollQuestion").focus();
};

window.closeMeetupPollModal = function() {
  document.getElementById("meetupPollModal").classList.remove("open");
  const btn = document.getElementById("meetupPollSubmitBtn");
  if (btn) {
    btn.disabled = false;
    btn.textContent = "Post Poll";
  }
};

window.addMeetupPollOptionRow = function() {
  const container = document.getElementById("meetupPollOptionInputs");
  const rows = container.querySelectorAll(".option-row");
  if (rows.length >= 4) {
    showToast("Maximum 4 poll options.", "error");
    return;
  }

  const row = document.createElement("div");
  row.className = "option-row";
  row.innerHTML = `
    <input type="text" maxlength="80" class="meetup-poll-option-input" placeholder="Option ${rows.length + 1}">
    <button type="button" class="option-remove" onclick="this.parentElement.remove()">✕</button>
  `;
  container.appendChild(row);
};

window.submitMeetupPoll = async function() {
  if (!currentMeetupId || (!isParticipant && !isAdmin)) return;

  const question = document.getElementById("meetupPollQuestion").value.trim();
  const options = Array.from(document.querySelectorAll(".meetup-poll-option-input"))
    .map(input => input.value.trim())
    .filter(Boolean);

  if (!question) {
    showToast("Please add a poll question.", "error");
    return;
  }
  if (options.length < 2) {
    showToast("Please add at least 2 options.", "error");
    return;
  }
  if (containsNSFWStrict(question) || options.some(opt => containsNSFWStrict(opt))) {
    showToast("Poll contains inappropriate language.", "error");
    return;
  }

  const btn = document.getElementById("meetupPollSubmitBtn");
  btn.disabled = true;
  btn.textContent = "Posting...";

  try {
    const { error } = await supabase.from("meetup_messages").insert({
      meetup_id: currentMeetupId,
      sender_device_id: myId,
      sender_nick: myNick,
      message: encodeMeetupChatPoll(question, options)
    });
    if (error) throw error;

    resetMeetupPollModal();
    window.closeMeetupPollModal();
    await pollMeetupMessages();
    showToast("Poll posted!");
  } catch (e) {
    showToast("Failed to post poll.", "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "Post Poll";
  }
};

/* ── CREATE MEETUP ── */
window.openCreateModal = function() {
  document.getElementById("createMeetupModal").classList.add("open");
};

window.closeCreateModal = function() {
  document.getElementById("createMeetupModal").classList.remove("open");
};

// Close modal on overlay click
document.getElementById("createMeetupModal")?.addEventListener("click", e => {
  if (e.target === e.currentTarget) window.closeCreateModal();
});
document.getElementById("meetupPollModal")?.addEventListener("click", e => {
  if (e.target === e.currentTarget) window.closeMeetupPollModal();
});

window.addOptionRow = function() {
  const container = document.getElementById("optionInputs");
  const rows = container.querySelectorAll(".option-row");
  if (rows.length >= 5) { showToast("Maximum 5 options.", "error"); return; }

  const row = document.createElement("div");
  row.className = "option-row";
  row.innerHTML = `
    <input type="text" placeholder="e.g. Library, 3 PM" maxlength="80" class="option-input">
    <button type="button" class="option-remove" onclick="this.parentElement.remove()">✕</button>
  `;
  container.appendChild(row);
};

window.submitMeetup = async function() {
  if (!checkDailyLimit("meetup")) return;

  const title = document.getElementById("meetupTitle").value.trim();
  const category = document.getElementById("meetupCategory").value;
  const desc = document.getElementById("meetupDesc").value.trim();
  const maxPart = parseInt(document.getElementById("meetupMaxParticipants").value) || 20;

  if (!title) { showToast("Please enter a title.", "error"); return; }
  if (title.length > 60) { showToast("Title too long (max 60).", "error"); return; }

  // Gather options
  const optionInputs = document.querySelectorAll(".option-input");
  const options = [];
  optionInputs.forEach(inp => {
    const val = inp.value.trim();
    if (val) options.push(val);
  });
  if (options.length === 0) { showToast("Add at least one time/place option.", "error"); return; }

  // NSFW check
  if (containsNSFWStrict(title) || containsNSFWStrict(desc)) {
    showToast("Content contains inappropriate language.", "error");
    return;
  }
  for (const opt of options) {
    if (containsNSFWStrict(opt)) {
      showToast("Option contains inappropriate language.", "error");
      return;
    }
  }

  const btn = document.getElementById("createMeetupBtn");
  btn.disabled = true;
  btn.textContent = "Creating...";

  try {
    // Insert meetup
    const { data: meetup, error } = await supabase.from("meetups").insert({
      creator_device_id: myId,
      creator_nick: myNick,
      title,
      description: desc,
      category,
      max_participants: Math.max(2, Math.min(50, maxPart))
    }).select().single();
    if (error) throw error;

    // Insert options
    const optionRows = options.map(label => ({
      meetup_id: meetup.id,
      label,
      option_type: "time_place"
    }));
    await supabase.from("meetup_options").insert(optionRows);

    // Auto-join creator as participant
    await supabase.from("meetup_participants").insert({
      meetup_id: meetup.id,
      device_id: myId,
      nickname: myNick,
      role: "creator"
    });

    // Store created meetup ID for notifications
    const myMeetupIds = JSON.parse(localStorage.getItem("myCreatedMeetups") || "[]");
    myMeetupIds.push(meetup.id);
    localStorage.setItem("myCreatedMeetups", JSON.stringify(myMeetupIds));

    showToast("Meetup created!");
    window.closeCreateModal();

    // Reset form
    document.getElementById("meetupTitle").value = "";
    document.getElementById("meetupDesc").value = "";
    document.getElementById("meetupMaxParticipants").value = "20";
    const optContainer = document.getElementById("optionInputs");
    optContainer.innerHTML = `<div class="option-row"><input type="text" placeholder="e.g. Football Ground, 5 PM" maxlength="80" class="option-input"></div>`;

    await loadMeetups();
    openMeetupDetail(meetup.id);
  } catch (e) {
    showToast("Failed to create meetup. Try again.", "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "Create Meetup";
  }
};

/* ── BACK TO BROWSE ── */
window.backToBrowse = function() {
  if (messagePollTimer) { clearInterval(messagePollTimer); messagePollTimer = null; }
  if (notifChannel) { supabase.removeChannel(notifChannel); notifChannel = null; }
  currentMeetupId = null;
  currentMeetupData = null;
  currentChatPollVotes = [];
  seenMessageIds = new Set();
  window.closeMeetupPollModal?.();
  document.getElementById("detailView").classList.remove("active");
  document.getElementById("browseView").style.display = "";
  // Remove ?id= from URL
  const url = new URL(window.location);
  url.searchParams.delete("id");
  history.replaceState(null, "", url.pathname + url.search);
  loadMeetups();
};

/* ── NOTIFICATIONS ── */
function setupMeetupNotifications() {
  try {
    const myCreated = JSON.parse(localStorage.getItem("myCreatedMeetups") || "[]");
    const myJoinedInit = JSON.parse(localStorage.getItem("myJoinedMeetups") || "[]");
    if (!myCreated.length && !myJoinedInit.length) return;

    notifChannel = supabase
      .channel("meetup-participant-notifs")
      .on("postgres_changes",
        { event: "INSERT", schema: "public", table: "meetup_participants" },
        (payload) => {
          const p = payload.new;
          if (p.device_id === myId) return; // Don't notify about own joins
          if (!myCreated.includes(p.meetup_id)) return; // Not my meetup

          if (Notification.permission === "granted" && localStorage.getItem("notif_enabled") === "1") {
            const meetup = allMeetups.find(m => m.id === p.meetup_id);
            const title = meetup ? meetup.title : "your meetup";
            new Notification("Someone joined your meetup!", {
              body: `${p.nickname} joined "${title}"`,
              icon: "/icon.svg",
              data: { url: `/meetup.html?id=${p.meetup_id}` }
            });
          }
        }
      )
      .on("postgres_changes",
        { event: "INSERT", schema: "public", table: "meetup_messages" },
        (payload) => {
          const msg = payload.new;
          if (msg.sender_device_id === myId) return;

          // Check if user is a participant in this meetup
          const myJoined = JSON.parse(localStorage.getItem("myJoinedMeetups") || "[]");
          const isMyMeetup = myCreated.includes(msg.meetup_id) || myJoined.includes(msg.meetup_id);
          if (!isMyMeetup) return;

          // Don't notify if already viewing this meetup's chat
          if (currentMeetupId === msg.meetup_id && document.visibilityState === "visible") return;

          if (Notification.permission === "granted" && localStorage.getItem("notif_enabled") === "1") {
            const meetup = allMeetups.find(m => m.id === msg.meetup_id);
            const meetupTitle = meetup ? meetup.title : "meetup";
            new Notification(`New message in "${meetupTitle}"`, {
              body: getMeetupNotificationBody(msg),
              icon: "/icon.svg",
              data: { url: `/meetup.html?id=${msg.meetup_id}` }
            });
          }
        }
      )
      .subscribe();
  } catch (_) {}
}

// Track joined meetups for notifications
function trackJoinedMeetup(meetupId) {
  const joined = JSON.parse(localStorage.getItem("myJoinedMeetups") || "[]");
  if (!joined.includes(meetupId)) {
    joined.push(meetupId);
    localStorage.setItem("myJoinedMeetups", JSON.stringify(joined));
  }
}

// Override joinMeetup to also track
const origJoin = window.joinMeetup;
window.joinMeetup = async function() {
  await origJoin();
  if (currentMeetupId) trackJoinedMeetup(currentMeetupId);
};

/* ── CLEANUP ── */
window.addEventListener("beforeunload", () => {
  if (messagePollTimer) clearInterval(messagePollTimer);
  if (notifChannel) supabase.removeChannel(notifChannel);
});

/* ── GO ── */
init();
