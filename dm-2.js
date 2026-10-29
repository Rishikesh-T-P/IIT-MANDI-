import { getSupabase, getSupabaseConfig } from "./supabase-config.js";
import { getDeviceId } from "./firebase-config.js";

/*
 * Private messages client (P5-SEC-1).
 *
 * The dm_ tables are not readable by anon any more (supabase/dm_secure_stage2.sql).
 * Every read and write goes through security-definer RPCs that take this
 * device's id plus a per-device secret (`dmSecret`, trust on first use; see
 * supabase/dm_secure_stage1.sql). Live updates arrive as content-free
 * broadcast pings ({conversation_id, kind}) on a random per-device topic
 * returned by dm_register; on each ping we re-fetch through the RPCs.
 * A slow poll backs the pings up in case Realtime broadcast is unavailable.
 */

let supabase = null;
let supabaseUrl = "";
let supabaseAnonKey = "";

function getDmEnv() {
  if (!supabase || !supabaseUrl || !supabaseAnonKey) {
    const config = getSupabaseConfig();
    supabase = getSupabase();
    supabaseUrl = config.supabaseUrl;
    supabaseAnonKey = config.supabaseAnonKey;
  }
  return { supabase, supabaseUrl, supabaseAnonKey };
}

async function callDmRpc(fnName, body) {
  const { supabaseUrl: url, supabaseAnonKey: anonKey } = getDmEnv();
  const resp = await fetch(`${url}/rest/v1/rpc/${fnName}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: anonKey,
      Authorization: `Bearer ${anonKey}`
    },
    body: JSON.stringify(body)
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(data?.message || data?.error || `status_${resp.status}`);
  return data;
}

/* ── Device secret + registration ─────────────────────────────────────────── */

const SECRET_KEY = "dmSecret";
const SECRET_RE = /^[A-Za-z0-9_-]{43}$/;

function readSecret() {
  try {
    const s = localStorage.getItem(SECRET_KEY);
    return s && SECRET_RE.test(s) ? s : null;
  } catch (_) {
    return null;
  }
}

function newSecret() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let bin = "";
  bytes.forEach(b => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function registerDevice() {
  const deviceId = getDeviceId();
  let secret = readSecret();
  if (!secret) {
    secret = newSecret();
    localStorage.setItem(SECRET_KEY, secret);
  }
  const data = await callDmRpc("dm_register", { p_device: deviceId, p_secret: secret });
  if (!data?.topic) throw new Error("dm_register_failed");
  return { deviceId, secret, topic: data.topic };
}

let authPromise = null;

/** Resolves to { deviceId, secret, topic }. Registers this device on first use. */
function ensureDmAuth() {
  if (!authPromise) {
    // The lock stops two tabs from each minting a secret on a brand-new device,
    // which would lock the loser out (the server keeps the first one it sees).
    const run = navigator.locks?.request
      ? navigator.locks.request("dm-secret", registerDevice)
      : registerDevice();
    authPromise = run.catch(err => {
      authPromise = null;
      throw err;
    });
  }
  return authPromise;
}

async function callAuthedRpc(fnName, body) {
  const { deviceId, secret } = await ensureDmAuth();
  return callDmRpc(fnName, { p_device: deviceId, p_secret: secret, ...body });
}

/* ── Helpers ─────────────────────────────────────────────────────────────── */

export function getConversationKey(a, b) {
  return [a, b].sort().join("__");
}

export function toTimeAgoTimestamp(value) {
  if (!value) return null;
  const ms = new Date(value).getTime();
  if (!Number.isFinite(ms)) return null;
  return { seconds: Math.floor(ms / 1000) };
}

/* ── Reads (RPC only) ────────────────────────────────────────────────────── */

export async function fetchConversationByKey(conversationKey) {
  const rows = await callAuthedRpc("dm_fetch_conversation", { p_key: conversationKey });
  return Array.isArray(rows) ? rows[0] || null : null;
}

// deviceId is kept for call-site compatibility; the server only ever returns
// the authenticated device's own inbox.
export async function fetchInboxRows(deviceId, rowLimit = 100) {
  const rows = await callAuthedRpc("dm_fetch_inbox", { p_limit: rowLimit });
  return Array.isArray(rows) ? rows : [];
}

/** Latest `rowLimit` messages of a conversation, oldest first. */
export async function fetchConversationMessages(conversationId, rowLimit = 200) {
  const rows = await callAuthedRpc("dm_fetch_messages", {
    p_conversation_id: conversationId,
    p_limit: rowLimit
  });
  return Array.isArray(rows) ? rows : [];
}

/* ── Writes ──────────────────────────────────────────────────────────────── */

// payload: { p_sender_id, p_receiver_id, p_sender_nick, p_receiver_nick, p_message }
export async function sendDm(payload) {
  const { deviceId, secret } = await ensureDmAuth();
  return callDmRpc("send_dm_v2", { ...payload, p_sender_id: deviceId, p_secret: secret });
}

export async function markConversationRead(conversationId, readerId) {
  const { deviceId, secret } = await ensureDmAuth();
  return callDmRpc("mark_dm_read_v2", {
    p_conversation_id: conversationId,
    p_reader_id: deviceId,
    p_secret: secret
  });
}

/** Copies a random chat this device took part in into a DM conversation. */
export async function saveRandomChatToDm(chatId, myNick) {
  return callAuthedRpc("dm_save_random_chat", { p_chat_id: chatId, p_my_nick: myNick });
}

/* ── Live pings: one broadcast channel per page on the device's secret topic ── */

const hub = { channel: null, starting: false, listeners: new Set(), lastPingAt: 0 };

function startHub() {
  if (hub.channel || hub.starting) return;
  hub.starting = true;
  ensureDmAuth()
    .then(({ topic }) => {
      hub.starting = false;
      if (hub.channel || !hub.listeners.size) return;
      const { supabase: sb } = getDmEnv();
      hub.channel = sb
        .channel(topic)
        .on("broadcast", { event: "dm" }, msg => {
          hub.lastPingAt = Date.now();
          const ping = msg?.payload || {};
          hub.listeners.forEach(fn => { try { fn(ping); } catch (_) {} });
        })
        .subscribe();
    })
    .catch(() => { hub.starting = false; });
}

function addPingListener(fn) {
  hub.listeners.add(fn);
  startHub();
  return () => {
    hub.listeners.delete(fn);
    if (!hub.listeners.size && hub.channel) {
      try { getDmEnv().supabase.removeChannel(hub.channel); } catch (_) {}
      hub.channel = null;
    }
  };
}

// Poll faster until a ping proves broadcast works on this page.
function broadcastHealthy() {
  return hub.lastPingAt > 0 && Date.now() - hub.lastPingAt < 10 * 60 * 1000;
}

/**
 * Runs `refresh` on matching pings (debounced), on a timer, and when the tab
 * becomes visible again. Never overlaps two refreshes. Returns stop().
 */
function createWatcher({ refresh, fastMs, slowMs, matchPing }) {
  let stopped = false;
  let running = false;
  let queued = false;
  let pollTimer = null;
  let pingTimer = null;

  async function run() {
    if (stopped) return;
    if (running) { queued = true; return; }
    running = true;
    try { await refresh(); } catch (_) {}
    running = false;
    if (queued && !stopped) { queued = false; run(); }
  }

  function schedule() {
    if (stopped) return;
    pollTimer = setTimeout(() => {
      if (!document.hidden) run();
      schedule();
    }, broadcastHealthy() ? slowMs : fastMs);
  }

  const offPing = addPingListener(ping => {
    if (matchPing && !matchPing(ping)) return;
    clearTimeout(pingTimer);
    pingTimer = setTimeout(run, 250);
  });

  const onVisible = () => { if (!document.hidden) run(); };
  document.addEventListener("visibilitychange", onVisible);

  run();
  schedule();

  return () => {
    stopped = true;
    clearTimeout(pollTimer);
    clearTimeout(pingTimer);
    offPing();
    document.removeEventListener("visibilitychange", onVisible);
  };
}

/* ── Shared inbox watcher (one fetch per ping/poll, fanned out) ──────────── */

const inboxWatch = { subs: new Set(), stop: null, lastRows: null };

function subscribeInboxRows(onRows) {
  inboxWatch.subs.add(onRows);
  if (inboxWatch.stop && inboxWatch.lastRows) {
    // Late joiner on a running watcher: hand it the latest snapshot now.
    const rows = inboxWatch.lastRows;
    queueMicrotask(() => { if (inboxWatch.subs.has(onRows)) { try { onRows(rows); } catch (_) {} } });
  }
  if (!inboxWatch.stop) {
    inboxWatch.stop = createWatcher({
      fastMs: 30000,
      slowMs: 60000,
      matchPing: null, // every ping (message or inbox) may change the inbox
      refresh: async () => {
        const rows = await fetchInboxRows(null, 200);
        inboxWatch.lastRows = rows;
        inboxWatch.subs.forEach(fn => { try { fn(rows); } catch (_) {} });
      }
    });
  }
  return () => {
    inboxWatch.subs.delete(onRows);
    if (!inboxWatch.subs.size && inboxWatch.stop) {
      inboxWatch.stop();
      inboxWatch.stop = null;
      inboxWatch.lastRows = null;
    }
  };
}

function inboxSig(row) {
  return [row.updated_at, row.last_message_at, row.unread_count, row.other_nick, row.last_message_text].join("|");
}

function messageSig(row) {
  return [row.read ? 1 : 0, row.deleted ? 1 : 0, row.message].join("|");
}

/* ── Subscriptions (callback payloads keep the postgres_changes shape:
      { eventType: "INSERT" | "UPDATE" | "DELETE", new, old }) ───────────── */

/**
 * Emits a payload for each message row that is new or changed since the last
 * check. Pass the rows already on screen as `initialRows` so they are not
 * re-emitted.
 */
export function subscribeConversationMessages(conversationId, onEvent, initialRows = []) {
  const known = new Map();
  (initialRows || []).forEach(row => { if (row?.id) known.set(row.id, messageSig(row)); });

  return createWatcher({
    fastMs: 4000,
    slowMs: 15000,
    matchPing: ping => ping.conversation_id === conversationId,
    refresh: async () => {
      const rows = await fetchConversationMessages(conversationId, 60);
      rows.forEach(row => {
        if (!row?.id) return;
        const sig = messageSig(row);
        const prev = known.get(row.id);
        if (prev === sig) return;
        known.set(row.id, sig);
        onEvent({ eventType: prev === undefined ? "INSERT" : "UPDATE", new: row, old: {} });
      });
    }
  });
}

/**
 * Emits INSERT/UPDATE/DELETE for this device's inbox rows. Without
 * `initialRows`, the first fetch emits every row as INSERT.
 */
export function subscribeInbox(deviceId, onEvent, initialRows = null) {
  const known = new Map();
  (initialRows || []).forEach(row => { if (row?.conversation_id) known.set(row.conversation_id, { sig: inboxSig(row), row }); });

  return subscribeInboxRows(rows => {
    const seen = new Set();
    rows.forEach(row => {
      if (!row?.conversation_id) return;
      seen.add(row.conversation_id);
      const sig = inboxSig(row);
      const prev = known.get(row.conversation_id);
      if (prev?.sig === sig) return;
      known.set(row.conversation_id, { sig, row });
      onEvent({ eventType: prev ? "UPDATE" : "INSERT", new: row, old: prev?.row || {} });
    });
    // Only rows inside the fetched window can be judged gone.
    if (rows.length < 200) {
      [...known.keys()].forEach(id => {
        if (seen.has(id)) return;
        const prev = known.get(id);
        known.delete(id);
        onEvent({ eventType: "DELETE", new: {}, old: prev.row });
      });
    }
  });
}

/**
 * Emits { eventType: "INSERT", new: messageRow } for each message received by
 * this device after the subscription started.
 */
export function subscribeIncomingMessages(deviceId, onEvent) {
  const lastAt = new Map();   // conversation_id -> last_message_at already handled
  const emitted = new Set();
  const sinceMs = Date.now();
  let primed = false;

  return subscribeInboxRows(async rows => {
    const me = getDeviceId();
    const changed = [];
    rows.forEach(row => {
      if (!row?.conversation_id || !row.last_message_at) return;
      const prev = lastAt.get(row.conversation_id);
      if (prev === row.last_message_at) return;
      lastAt.set(row.conversation_id, row.last_message_at);
      // First snapshot: only activity newer than the subscription counts.
      if (!primed && new Date(row.last_message_at).getTime() <= sinceMs) return;
      if (row.last_sender_device_id === me) return;
      // A conversation first seen after priming is new: all of it counts.
      const afterMs = prev ? new Date(prev).getTime() : (primed ? 0 : sinceMs);
      changed.push({ conversationId: row.conversation_id, afterMs });
    });
    primed = true;

    for (const { conversationId, afterMs } of changed) {
      let msgs = [];
      try { msgs = await fetchConversationMessages(conversationId, 20); } catch (_) { continue; }
      msgs.forEach(msg => {
        if (!msg?.id || emitted.has(msg.id)) return;
        if (msg.receiver_device_id !== me) return;
        if (new Date(msg.created_at).getTime() <= afterMs) return;
        emitted.add(msg.id);
        onEvent({ eventType: "INSERT", new: msg, old: {} });
      });
    }
  });
}

/* ── Typing indicator ─────────────────────────────────────────────────────
 * Ephemeral broadcast, no table writes. The channel name is a SHA-256 of the
 * conversation key so it does not spell out the two device ids.
 */
async function typingTopic(conversationKey) {
  const bytes = new TextEncoder().encode(`dm-typing:${conversationKey}`);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const hex = [...digest].map(b => b.toString(16).padStart(2, "0")).join("");
  return `dm-typing-${hex.slice(0, 32)}`;
}

export function createTypingChannel(conversationKey, myId, onTyping) {
  const { supabase: sb } = getDmEnv();
  let channel = null;
  let closed = false;

  typingTopic(conversationKey)
    .then(topic => {
      if (closed) return;
      channel = sb.channel(topic);
      channel.on("broadcast", { event: "typing" }, payload => {
        if (payload.payload?.senderId && payload.payload.senderId !== myId) onTyping();
      });
      channel.subscribe();
    })
    .catch(() => {});

  return {
    sendTyping() {
      if (!channel) return;
      try {
        channel.send({ type: "broadcast", event: "typing", payload: { senderId: myId } });
      } catch (_) {}
    },
    cleanup() {
      closed = true;
      if (channel) sb.removeChannel(channel);
      channel = null;
    }
  };
}
