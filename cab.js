import { getDeviceId, getMyNickname, escapeHtml, showToast, loadFeatureToggle, verifyAdminSession, checkDailyLimit, trackFeatureOpen } from "./firebase-config.js";
trackFeatureOpen("cabPool");
import { getSupabase } from "./supabase-config.js";
import { containsNSFWStrict } from "./filter.js";

const supabase = getSupabase();
const myId = getDeviceId();
const myNick = getMyNickname();
const PRESETS = ["IIT Mandi", "Mandi", "Delhi", "Chandigarh", "Kullu", "Manali", "Kullu Airport", "Chandigarh Airport"];
const TABS = [
  ["all", "All"],
  ["today", "Today"],
  ["tomorrow", "Tomorrow"],
  ["delhi", "Delhi"],
  ["chandigarh", "Chandigarh"],
  ["kullu", "Kullu/Manali"],
  ["mine", "My Pools"]
];
const CAB_CHAT_POLL_PREFIX = "[CABPOLL]";

let allPools = [];
let activeTab = "all";
let isAdmin = false;
let currentPool = null;
let currentParticipants = [];
let currentMessages = [];
let currentPrivate = {};
let currentMessageSignature = null;
let currentPollVotes = [];
let messageTimer = null;
let lastMsgAt = 0;

function nowMs() { return Date.now(); }
function rideTime(pool) { return new Date(`${pool.ride_date}T${pool.ride_time || "00:00"}`).getTime(); }
function isToday(pool) { return new Date(rideTime(pool)).toDateString() === new Date().toDateString(); }
function isTomorrow(pool) {
  const t = new Date(Date.now() + 86400000);
  return new Date(rideTime(pool)).toDateString() === t.toDateString();
}
function leavingSoon(pool) {
  const diff = rideTime(pool) - nowMs();
  return diff > 0 && diff <= 6 * 60 * 60 * 1000;
}
function formatRide(pool) {
  const d = new Date(rideTime(pool));
  return d.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
}
function cleanPhone(raw) { return String(raw || "").replace(/[^\d+]/g, ""); }
function validPhone(raw) {
  if (!raw) return true;
  const cleaned = cleanPhone(raw);
  return /^\+?\d{7,15}$/.test(cleaned);
}
function whatsappUrl(raw) {
  const cleaned = cleanPhone(raw);
  const digits = cleaned.startsWith("+")
    ? cleaned.slice(1)
    : cleaned.length === 10
      ? `91${cleaned}`
      : cleaned;
  return digits ? `https://wa.me/${encodeURIComponent(digits)}` : "";
}
function validMapUrl(raw) {
  if (!raw) return true;
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase();
    return ["google.com", "www.google.com", "maps.google.com", "maps.app.goo.gl", "goo.gl"].some(h => host === h || host.endsWith("." + h));
  } catch {
    return false;
  }
}
function hasBadContact(text) {
  const s = String(text || "");
  return /https?:\/\//i.test(s) || /\b[\w.+-]+@[\w.-]+\.\w+\b/i.test(s) || /(?:instagram|insta|telegram|snapchat|upi|paytm|gpay|phonepe|wa\.me|whatsapp)/i.test(s);
}
function safeText(value, max) {
  return String(value || "").trim().slice(0, max);
}
function mineOrJoined(pool) {
  return pool.creator_device_id === myId || !!pool.isJoined || isAdmin;
}

function encodeCabPoll(question, options) {
  return `${CAB_CHAT_POLL_PREFIX}${JSON.stringify({ question, options })}`;
}

function parseCabPoll(raw) {
  if (typeof raw !== "string" || !raw.startsWith(CAB_CHAT_POLL_PREFIX)) return null;
  try {
    const parsed = JSON.parse(raw.slice(CAB_CHAT_POLL_PREFIX.length));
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

async function callRpc(fnName) {
  try { await supabase.rpc(fnName); } catch (_) {}
}

async function loadPrivateDetails(poolId) {
  currentPrivate = {};
  try {
    const { data, error } = await supabase.rpc("get_cab_pool_private_details", {
      p_pool_id: poolId,
      p_device_id: myId
    });
    if (error) throw error;
    const row = Array.isArray(data) ? data[0] : data;
    currentPrivate = row || {};
  } catch (_) {
    currentPrivate = {};
  }
}

async function init() {
  const enabled = await loadFeatureToggle("cabPoolEnabled", true);
  if (!enabled) {
    document.getElementById("cabPage").innerHTML = `<div class="cab-empty"><h2 style="color:var(--text);margin:0 0 8px">Cab Pool is currently disabled</h2><p>The admin has temporarily turned this feature off.</p><a href="/" class="btn-primary" style="display:inline-block;text-decoration:none;margin-top:12px">Back Home</a></div>`;
    return;
  }
  isAdmin = await verifyAdminSession();
  renderPresets();
  renderTabs();
  await callRpc("close_expired_cab_pools");
  await loadCabPools();
  const params = new URLSearchParams(location.search);
  if (params.get("id")) openCabDetail(params.get("id"));
}

function renderPresets() {
  const wrap = document.getElementById("cabPresets");
  wrap.innerHTML = PRESETS.map(p => `<button type="button" class="cab-preset" onclick="pickCabPreset('${escapeHtml(p)}')">${escapeHtml(p)}</button>`).join("");
}

window.pickCabPreset = function(place) {
  const from = document.getElementById("cabFrom");
  const to = document.getElementById("cabTo");
  if (!from.value.trim()) from.value = place;
  else to.value = place;
};

window.swapCabRoute = function() {
  const from = document.getElementById("cabFrom");
  const to = document.getElementById("cabTo");
  const oldFrom = from.value;
  from.value = to.value;
  to.value = oldFrom;
};

window.setCabDateOffset = function(days) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  document.getElementById("cabDate").value = date.toISOString().slice(0, 10);
};

function renderTabs() {
  const el = document.getElementById("cabTabs");
  el.innerHTML = TABS.map(([key, label]) => `<button class="cab-tab ${activeTab === key ? "active" : ""}" onclick="setCabTab('${key}')">${label}</button>`).join("");
}

window.setCabTab = function(tab) {
  activeTab = tab;
  renderTabs();
  renderCabGrid();
};

window.loadCabPools = loadCabPools;
async function loadCabPools() {
  try {
    const { data: pools, error } = await supabase
      .from("cab_pools")
      .select("*")
      .in("status", ["active", "full"])
      .order("ride_date", { ascending: true })
      .order("ride_time", { ascending: true })
      .limit(80);
    if (error) throw error;

    const ids = (pools || []).map(p => p.id);
    let counts = {}, joined = new Set();
    if (ids.length) {
      const [{ data: parts }, { data: mine }] = await Promise.all([
        supabase.from("cab_pool_participants").select("pool_id").in("pool_id", ids),
        supabase.from("cab_pool_participants").select("pool_id").eq("device_id", myId).in("pool_id", ids)
      ]);
      (parts || []).forEach(p => { counts[p.pool_id] = (counts[p.pool_id] || 0) + 1; });
      (mine || []).forEach(p => joined.add(p.pool_id));
    }

    allPools = (pools || []).map(p => ({ ...p, participantCount: counts[p.id] || 0, isJoined: joined.has(p.id) }));
    // Cache my pool ids so notifications.js can alert me about joins/messages site-wide
    const myPoolIds = allPools
      .filter(p => p.isJoined || p.creator_device_id === myId)
      .map(p => p.id);
    localStorage.setItem("my_cab_pool_ids", JSON.stringify(myPoolIds));
    renderCabGrid();
  } catch {
    document.getElementById("cabGrid").innerHTML = `<div class="cab-empty">Could not load cab pools. Please try again.</div>`;
  }
}

function filteredPools() {
  const q = document.getElementById("cabSearch").value.trim().toLowerCase();
  return allPools.filter(pool => {
    const hay = `${pool.from_place} ${pool.to_place} ${pool.pickup_text} ${pool.drop_text}`.toLowerCase();
    if (q && !hay.includes(q)) return false;
    if (activeTab === "today") return isToday(pool);
    if (activeTab === "tomorrow") return isTomorrow(pool);
    if (activeTab === "delhi") return hay.includes("delhi");
    if (activeTab === "chandigarh") return hay.includes("chandigarh");
    if (activeTab === "kullu") return hay.includes("kullu") || hay.includes("manali");
    if (activeTab === "mine") return pool.isJoined || pool.creator_device_id === myId;
    return true;
  });
}

function renderSoon(list) {
  const soon = list.filter(leavingSoon).slice(0, 6);
  const el = document.getElementById("cabSoon");
  if (!soon.length) {
    el.style.display = "none";
    return;
  }
  el.style.display = "block";
  el.innerHTML = `<strong>Leaving soon</strong><div class="cab-soon-list">${soon.map(p => `<span class="cab-soon-pill">${escapeHtml(p.from_place)} → ${escapeHtml(p.to_place)} · ${escapeHtml(p.ride_time || "")}</span>`).join("")}</div>`;
}

function renderCabGrid() {
  const list = filteredPools();
  const todayCount = allPools.filter(isToday).length;
  const tomorrowCount = allPools.filter(isTomorrow).length;
  document.getElementById("cabLiveStat").textContent = `${allPools.length} active · ${todayCount} today · ${tomorrowCount} tomorrow`;
  renderSoon(list);
  const grid = document.getElementById("cabGrid");
  if (!list.length) {
    grid.innerHTML = `<div class="cab-empty">No cab pools here yet. Create one and fill the seats.</div>`;
    return;
  }
  grid.innerHTML = list.map((pool, index) => {
    const count = pool.participantCount || 0;
    const pct = Math.min(100, (count / pool.total_seats) * 100);
    const full = count >= pool.total_seats || pool.status === "full";
    const joined = pool.isJoined || pool.creator_device_id === myId;
    return `<article class="cab-card ${leavingSoon(pool) ? "leaving-soon" : ""}" onclick="openCabDetail('${pool.id}')" style="animation-delay:${Math.min(index * 25, 180)}ms">
      <div class="cab-route">
        <div class="cab-place"><small>From</small><strong>${escapeHtml(pool.from_place)}</strong></div>
        <div class="cab-line">→</div>
        <div class="cab-place"><small>To</small><strong>${escapeHtml(pool.to_place)}</strong></div>
      </div>
      <div class="cab-meta">
        <span class="cab-chip ${leavingSoon(pool) ? "hot" : ""}">${escapeHtml(formatRide(pool))}</span>
        ${pool.fare_estimate ? `<span class="cab-chip">${escapeHtml(pool.fare_estimate)}</span>` : ""}
        ${pool.luggage ? `<span class="cab-chip">Luggage OK</span>` : ""}
      </div>
      <div class="cab-badges"><span class="cab-chip">Pickup: ${escapeHtml(pool.pickup_text)}</span></div>
      <div class="cab-progress"><span style="width:${pct}%"></span></div>
      <div class="cab-card-footer">
        <span class="cab-seat">${count}/${pool.total_seats} seats</span>
        <span class="cab-action ${joined ? "joined" : ""}">${joined ? "Open Chat" : full ? "Full" : "Join Pool"}</span>
      </div>
    </article>`;
  }).join("");
}

async function loadParticipants(poolId) {
  const { data } = await supabase.from("cab_pool_participants").select("*").eq("pool_id", poolId).order("joined_at", { ascending: true });
  currentParticipants = data || [];
}

window.openCabDetail = async function(poolId) {
  try {
    const { data: pool, error } = await supabase.from("cab_pools").select("*").eq("id", poolId).maybeSingle();
    if (error || !pool) throw error || new Error("not_found");
    currentPool = pool;
    currentMessageSignature = null;
    await loadParticipants(poolId);
    const joined = currentParticipants.some(p => p.device_id === myId) || pool.creator_device_id === myId;
    currentPool.isJoined = joined;
    currentPool.participantCount = currentParticipants.length;
    if (joined || isAdmin) await loadPrivateDetails(poolId);
    document.getElementById("browseView").style.display = "none";
    document.getElementById("detailView").classList.add("active");
    history.replaceState(null, "", `cab.html?id=${encodeURIComponent(poolId)}`);
    renderCabDetail();
    if (joined || isAdmin) {
      await pollCabMessages();
      if (messageTimer) clearInterval(messageTimer);
      messageTimer = setInterval(() => pollCabMessages().catch(() => {}), 1800);
    }
  } catch {
    showToast("Could not open cab pool.", "error");
  }
};

window.backToCabBrowse = function() {
  if (messageTimer) clearInterval(messageTimer);
  messageTimer = null;
  currentPool = null;
  currentMessageSignature = null;
  document.getElementById("detailView").classList.remove("active");
  document.getElementById("browseView").style.display = "";
  history.replaceState(null, "", "cab.html");
  loadCabPools();
};

function renderCabDetail() {
  const pool = currentPool;
  const joined = mineOrJoined(pool);
  const full = currentParticipants.length >= pool.total_seats;
  document.getElementById("cabDetailHeader").innerHTML = `
    <div class="cab-detail-route">${escapeHtml(pool.from_place)} → ${escapeHtml(pool.to_place)}</div>
    <div class="cab-detail-sub">${escapeHtml(formatRide(pool))} · ${currentParticipants.length}/${pool.total_seats} seats · Created by ${escapeHtml(pool.creator_nick || "Anonymous")}</div>
    ${pool.notes ? `<div class="cab-detail-sub" style="margin-top:8px">${escapeHtml(pool.notes)}</div>` : ""}
    <div class="cab-actions">
      ${!joined && !full && pool.status === "active" ? `<button class="btn-primary" onclick="joinCabPool()">Join Pool</button>` : ""}
      ${joined && pool.creator_device_id !== myId ? `<button class="btn-ghost" onclick="leaveCabPool()">Leave Pool</button>` : ""}
      ${(pool.creator_device_id === myId || isAdmin) && pool.status === "active" ? `<button class="btn-ghost" onclick="cancelCabPool()" style="color:var(--danger);border-color:var(--danger)">Cancel Pool</button>` : ""}
      <button class="btn-ghost" onclick="shareCabPool()">Share</button>
    </div>`;

  document.getElementById("cabParticipantsPanel").innerHTML = `
    <div class="cab-panel-title">Participants</div>
    ${currentParticipants.map(p => `<div class="cab-participant"><span>👤</span><strong>${escapeHtml(p.nickname || "Anonymous")}${p.role === "creator" ? " · creator" : ""}</strong>${p.device_id !== myId ? `<button onclick="event.stopPropagation();dmCabParticipant('${encodeURIComponent(p.device_id)}','${encodeURIComponent(p.nickname || "Anonymous")}')">DM</button>` : ""}</div>`).join("") || `<div class="cab-detail-sub">No participants yet.</div>`}`;

  const contact = document.getElementById("cabContactPanel");
  if (joined || isAdmin) {
    contact.style.display = "";
    contact.innerHTML = `
      <div class="cab-panel-title">Ride Details</div>
      <div class="cab-info-grid">
        <div class="cab-info"><span>Pickup</span><strong>${escapeHtml(pool.pickup_text)}</strong><br><a href="#" onclick="event.preventDefault();copyCabTextEncoded('${encodeURIComponent(pool.pickup_text)}','Pickup')">Copy Pickup</a>${pool.pickup_map_url ? `<br><a target="_blank" rel="noopener noreferrer" href="${escapeHtml(pool.pickup_map_url)}">Open Pickup Map</a>` : ""}</div>
        <div class="cab-info"><span>Drop-off</span><strong>${escapeHtml(pool.drop_text)}</strong><br><a href="#" onclick="event.preventDefault();copyCabTextEncoded('${encodeURIComponent(pool.drop_text)}','Drop-off')">Copy Drop-off</a>${pool.drop_map_url ? `<br><a target="_blank" rel="noopener noreferrer" href="${escapeHtml(pool.drop_map_url)}">Open Drop Map</a>` : ""}</div>
        ${currentPrivate.driver_number ? `<div class="cab-info"><span>Driver number</span><strong>${escapeHtml(currentPrivate.driver_number)}</strong><br><a href="#" onclick="event.preventDefault();copyCabTextEncoded('${encodeURIComponent(currentPrivate.driver_number)}','Driver number')">Copy Number</a></div>` : ""}
        ${currentPrivate.whatsapp_number ? `<div class="cab-info"><span>WhatsApp</span><a target="_blank" rel="noopener noreferrer" href="${escapeHtml(whatsappUrl(currentPrivate.whatsapp_number))}">Open WhatsApp</a></div>` : ""}
      </div>`;
  } else {
    contact.style.display = "none";
  }
  document.getElementById("cabChatPanel").style.display = (joined || isAdmin) ? "" : "none";
}

function updateMyPoolIdCache(poolId, add) {
  try {
    const ids = new Set(JSON.parse(localStorage.getItem("my_cab_pool_ids") || "[]"));
    if (add) ids.add(poolId); else ids.delete(poolId);
    localStorage.setItem("my_cab_pool_ids", JSON.stringify([...ids]));
  } catch (_) {}
}

window.joinCabPool = async function() {
  if (!currentPool) return;
  try {
    const { error } = await supabase.from("cab_pool_participants").insert({ pool_id: currentPool.id, device_id: myId, nickname: myNick, role: "member" });
    if (error) throw error;
    updateMyPoolIdCache(currentPool.id, true);
    showToast("Joined cab pool.");
    await openCabDetail(currentPool.id);
  } catch (e) {
    showToast(String(e.message || "").includes("full") ? "This cab is full." : "Could not join pool.", "error");
  }
};

window.leaveCabPool = async function() {
  if (!currentPool || !confirm("Leave this cab pool?")) return;
  try {
    await supabase.from("cab_pool_participants").delete().eq("pool_id", currentPool.id).eq("device_id", myId);
    updateMyPoolIdCache(currentPool.id, false);
    showToast("Left cab pool.");
    await openCabDetail(currentPool.id);
  } catch {
    showToast("Could not leave pool.", "error");
  }
};

window.cancelCabPool = async function() {
  if (!currentPool || !(currentPool.creator_device_id === myId || isAdmin) || !confirm("Cancel this cab pool?")) return;
  try {
    await supabase.from("cab_pools").update({ status: "cancelled" }).eq("id", currentPool.id);
    showToast("Cab pool cancelled.");
    window.backToCabBrowse();
  } catch {
    showToast("Could not cancel pool.", "error");
  }
};

window.dmCabParticipant = function(deviceId, nick) {
  location.href = `chat.html?to=${deviceId}&nick=${nick}`;
};

window.shareCabPool = async function() {
  const url = `${location.origin}/cab.html?id=${encodeURIComponent(currentPool.id)}`;
  try { await navigator.clipboard.writeText(url); showToast("Cab pool link copied."); }
  catch { showToast(url, "info"); }
};

window.copyCabText = async function(text, label) {
  try {
    await navigator.clipboard.writeText(text);
    showToast(`${label} copied.`);
  } catch {
    showToast(text, "info");
  }
};

window.copyCabTextEncoded = function(encoded, label) {
  window.copyCabText(decodeURIComponent(encoded), label);
};

async function pollCabMessages() {
  if (!currentPool) return;
  const [{ data }, { data: votes }] = await Promise.all([
    supabase.rpc("get_cab_pool_messages", {
      p_pool_id: currentPool.id,
      p_device_id: myId
    }),
    supabase.rpc("get_cab_pool_poll_votes", {
      p_pool_id: currentPool.id,
      p_device_id: myId
    })
  ]);
  const nextMessages = data || [];
  const nextVotes = votes || [];
  const nextSignature = [
    nextMessages.map(m => `${m.id}:${m.created_at}:${m.deleted}`).join("|"),
    nextVotes.map(v => `${v.message_id}:${v.device_id}:${v.option_index}`).join("|")
  ].join("::");
  if (nextSignature === currentMessageSignature) return;
  currentMessages = nextMessages;
  currentPollVotes = nextVotes;
  currentMessageSignature = nextSignature;
  renderCabMessages();
}

function renderCabMessages() {
  const box = document.getElementById("cabMessages");
  const wasNearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  if (!currentMessages.length) {
    box.innerHTML = `<div class="cab-detail-sub" style="text-align:center;padding:30px 8px">No messages yet. Say hi after joining.</div>`;
    return;
  }
  box.innerHTML = currentMessages.map(m => {
    const poll = parseCabPoll(m.message);
    if (poll) return renderCabPollMessage(m, poll);
    return `<div class="cab-msg ${m.sender_device_id === myId ? "mine" : "theirs"}"><small>${escapeHtml(m.sender_nick || "Anonymous")}</small>${escapeHtml(m.message)}</div>`;
  }).join("");
  if (wasNearBottom) box.scrollTop = box.scrollHeight;
}

function renderCabPollMessage(message, poll) {
  const votes = currentPollVotes.filter(v => v.message_id === message.id);
  const myVote = votes.find(v => v.device_id === myId);
  const total = votes.length;
  const optionHtml = poll.options.map((label, index) => {
    const count = votes.filter(v => v.option_index === index).length;
    const pct = total ? Math.round((count / total) * 100) : 0;
    const mine = myVote?.option_index === index;
    return `<button class="cab-poll-option ${mine ? "mine" : ""}" onclick="voteCabPoll('${message.id}',${index})">
      <span class="cab-poll-fill" style="width:${pct}%"></span>
      <span class="cab-poll-row"><strong>${escapeHtml(label)}</strong><em>${count} · ${pct}%</em></span>
    </button>`;
  }).join("");
  return `<div class="cab-msg ${message.sender_device_id === myId ? "mine" : "theirs"} cab-poll-msg">
    <small>${escapeHtml(message.sender_nick || "Anonymous")}</small>
    <div class="cab-poll-card">
      <div class="cab-poll-tag">Pool Poll</div>
      <div class="cab-poll-question">${escapeHtml(poll.question)}</div>
      <div class="cab-poll-options">${optionHtml}</div>
      <div class="cab-poll-foot">${total ? `${total} vote${total === 1 ? "" : "s"}` : "No votes yet"} · tap to vote</div>
    </div>
  </div>`;
}

// AFTER
window.voteCabPoll = async function(messageId, optionIndex) {
  if (!currentPool) return;
  try {
    const { error } = await supabase.rpc("cast_cab_poll_vote", {
      p_pool_id:      currentPool.id,
      p_message_id:   messageId,
      p_device_id:    myId,
      p_option_index: optionIndex
    });
    if (error) throw error;
    currentMessageSignature = null;
    await pollCabMessages();
  } catch {
    showToast("Could not save vote.", "error");
  }
};

window.sendCabMessage = async function() {
  if (!currentPool || Date.now() - lastMsgAt < 1500) return;
  const input = document.getElementById("cabChatInput");
  const msg = input.value.trim();
  if (!msg) return;
  if (containsNSFWStrict(msg) || hasBadContact(msg)) {
    showToast("Message contains blocked content.", "error");
    return;
  }
  lastMsgAt = Date.now();
  input.value = "";
  try {
    const { error } = await supabase.from("cab_pool_messages").insert({ pool_id: currentPool.id, sender_device_id: myId, sender_nick: myNick, message: msg });
    if (error) throw error;
    await pollCabMessages();
  } catch {
    showToast("Could not send message.", "error");
  }
};

function resetCabPollModal() {
  document.getElementById("cabPollQuestion").value = "";
  document.getElementById("cabPollOptions").innerHTML = `
    <div class="cab-poll-input-row"><input type="text" maxlength="80" class="cab-poll-option-input" placeholder="Option 1"></div>
    <div class="cab-poll-input-row"><input type="text" maxlength="80" class="cab-poll-option-input" placeholder="Option 2"></div>
  `;
}

window.openCabPollModal = function() {
  if (!currentPool || !mineOrJoined(currentPool)) {
    showToast("Join the pool to create a poll.", "error");
    return;
  }
  resetCabPollModal();
  document.getElementById("cabPollModal").classList.add("open");
  document.getElementById("cabPollQuestion").focus();
};

window.closeCabPollModal = function() {
  document.getElementById("cabPollModal").classList.remove("open");
  const btn = document.getElementById("cabPollSubmitBtn");
  if (btn) {
    btn.disabled = false;
    btn.textContent = "Post Poll";
  }
};

window.addCabPollOption = function() {
  const wrap = document.getElementById("cabPollOptions");
  const rows = wrap.querySelectorAll(".cab-poll-input-row");
  if (rows.length >= 4) {
    showToast("Maximum 4 options.", "error");
    return;
  }
  const row = document.createElement("div");
  row.className = "cab-poll-input-row";
  row.innerHTML = `<input type="text" maxlength="80" class="cab-poll-option-input" placeholder="Option ${rows.length + 1}"><button type="button" onclick="this.parentElement.remove()">×</button>`;
  wrap.appendChild(row);
};

window.submitCabPoll = async function() {
  if (!currentPool || !mineOrJoined(currentPool)) return;
  const question = safeText(document.getElementById("cabPollQuestion").value, 160);
  const options = Array.from(document.querySelectorAll(".cab-poll-option-input"))
    .map(input => safeText(input.value, 80))
    .filter(Boolean);
  if (!question || options.length < 2) {
    showToast("Add a question and at least 2 options.", "error");
    return;
  }
  if ([question, ...options].some(v => containsNSFWStrict(v) || hasBadContact(v))) {
    showToast("Poll contains blocked content.", "error");
    return;
  }
  const btn = document.getElementById("cabPollSubmitBtn");
  btn.disabled = true;
  btn.textContent = "Posting...";
  try {
    const { error } = await supabase.from("cab_pool_messages").insert({
      pool_id: currentPool.id,
      sender_device_id: myId,
      sender_nick: myNick,
      message: encodeCabPoll(question, options)
    });
    if (error) throw error;
    window.closeCabPollModal();
    currentMessageSignature = null;
    await pollCabMessages();
    showToast("Poll posted.");
  } catch {
    showToast("Could not post poll.", "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "Post Poll";
  }
};

window.openCabModal = function() {
  const d = document.getElementById("cabDate");
  if (!d.value) d.value = new Date().toISOString().slice(0, 10);
  document.getElementById("cabModal").classList.add("open");
};
window.closeCabModal = function() { document.getElementById("cabModal").classList.remove("open"); };

window.submitCabPool = async function() {
  if (!checkDailyLimit("cabPool")) return;
  const pool = {
    from_place: safeText(document.getElementById("cabFrom").value, 60),
    to_place: safeText(document.getElementById("cabTo").value, 60),
    pickup_text: safeText(document.getElementById("cabPickup").value, 120),
    pickup_map_url: safeText(document.getElementById("cabPickupMap").value, 300),
    drop_text: safeText(document.getElementById("cabDrop").value, 120),
    drop_map_url: safeText(document.getElementById("cabDropMap").value, 300),
    ride_date: document.getElementById("cabDate").value,
    ride_time: document.getElementById("cabTime").value,
    total_seats: Math.max(2, Math.min(6, parseInt(document.getElementById("cabSeats").value, 10) || 4)),
    fare_estimate: safeText(document.getElementById("cabFare").value, 40),
    notes: safeText(document.getElementById("cabNotes").value, 180),
    luggage: document.getElementById("cabLuggage").checked
  };
  const driverNumber = safeText(document.getElementById("cabDriver").value, 20);
  const whatsappNumber = safeText(document.getElementById("cabWhatsapp").value, 20);
  if (!pool.from_place || !pool.to_place || !pool.pickup_text || !pool.drop_text || !pool.ride_date || !pool.ride_time) {
    showToast("Fill from, to, pickup, drop, date and time.", "error");
    return;
  }
  const textFields = [pool.from_place, pool.to_place, pool.pickup_text, pool.drop_text, pool.fare_estimate, pool.notes];
  if (textFields.some(v => containsNSFWStrict(v)) || [pool.notes, pool.fare_estimate].some(hasBadContact)) {
    showToast("Cab pool contains blocked content.", "error");
    return;
  }
  if (!validMapUrl(pool.pickup_map_url) || !validMapUrl(pool.drop_map_url)) {
    showToast("Only Google Maps links are allowed.", "error");
    return;
  }
  if (!validPhone(driverNumber) || !validPhone(whatsappNumber)) {
    showToast("Enter a valid phone number or leave it blank.", "error");
    return;
  }
  const btn = document.getElementById("cabCreateBtn");
  btn.disabled = true;
  btn.textContent = "Creating...";
  try {
    const { data, error } = await supabase.from("cab_pools").insert({
      ...pool,
      creator_device_id: myId,
      creator_nick: myNick,
      status: "active"
    }).select().single();
    if (error) throw error;
    if (driverNumber || whatsappNumber) {
      const { error: contactError } = await supabase.from("cab_pool_contacts").insert({
        pool_id: data.id,
        driver_number: driverNumber,
        whatsapp_number: whatsappNumber
      });
      if (contactError) throw contactError;
    }
    const { error: joinError } = await supabase.from("cab_pool_participants").insert({ pool_id: data.id, device_id: myId, nickname: myNick, role: "creator" });
    if (joinError) throw joinError;
    updateMyPoolIdCache(data.id, true);
    window.closeCabModal();
    resetCabForm();
    showToast("Cab pool created.");
    await loadCabPools();
    openCabDetail(data.id);
  } catch {
    showToast("Could not create cab pool.", "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "Create Pool";
  }
};

function resetCabForm() {
  ["cabFrom", "cabTo", "cabPickup", "cabPickupMap", "cabDrop", "cabDropMap", "cabTime", "cabFare", "cabDriver", "cabWhatsapp", "cabNotes"].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = "";
  });
  document.getElementById("cabSeats").value = "4";
  document.getElementById("cabLuggage").checked = false;
}

document.getElementById("cabSearch")?.addEventListener("input", renderCabGrid);
document.getElementById("cabChatInput")?.addEventListener("keydown", e => {
  if (e.key === "Enter") window.sendCabMessage();
});

init().catch(() => {
  document.getElementById("cabGrid").innerHTML = `<div class="cab-empty">Cab Pool could not start. Please try again.</div>`;
});
