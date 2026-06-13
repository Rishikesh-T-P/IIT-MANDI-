import { getSupabase, getSupabaseConfig } from "./supabase-config.js";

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

export function getConversationKey(a, b) {
  return [a, b].sort().join("__");
}

export function toTimeAgoTimestamp(value) {
  if (!value) return null;
  const ms = new Date(value).getTime();
  if (!Number.isFinite(ms)) return null;
  return { seconds: Math.floor(ms / 1000) };
}

export async function fetchConversationByKey(conversationKey) {
  const { supabase } = getDmEnv();
  const { data, error } = await supabase
    .from("dm_conversations")
    .select("*")
    .eq("conversation_key", conversationKey)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function fetchInboxRows(deviceId, rowLimit = 100) {
  const { supabase } = getDmEnv();
  const { data, error } = await supabase
    .from("dm_inbox")
    .select("*")
    .eq("device_id", deviceId)
    .order("last_message_at", { ascending: false, nullsFirst: false })
    .limit(rowLimit);
  if (error) throw error;
  return data || [];
}

export async function fetchConversationMessages(conversationId, rowLimit = 200) {
  const { supabase } = getDmEnv();
  const { data, error } = await supabase
    .from("dm_messages")
    .select("*")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true })
    .limit(rowLimit);
  if (error) throw error;
  return data || [];
}

export async function sendDm(payload) {
  return callDmRpc("send_dm", payload);
}

export async function markConversationRead(conversationId, readerId) {
  return callDmRpc("mark_dm_read", {
    p_conversation_id: conversationId,
    p_reader_id: readerId
  });
}

export function subscribeConversationMessages(conversationId, onEvent) {
  const { supabase } = getDmEnv();
  const channel = supabase
    .channel(`dm-messages-${conversationId}`)
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "dm_messages",
        filter: `conversation_id=eq.${conversationId}`
      },
      onEvent
    )
    .subscribe();
  return () => { supabase.removeChannel(channel); };
}

export function subscribeInbox(deviceId, onEvent) {
  const { supabase } = getDmEnv();
  const channel = supabase
    .channel(`dm-inbox-${deviceId}`)
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "dm_inbox",
        filter: `device_id=eq.${deviceId}`
      },
      onEvent
    )
    .subscribe();
  return () => { supabase.removeChannel(channel); };
}

/**
 * Ephemeral typing indicator over a broadcast channel — no table writes,
 * so it costs nothing against Supabase free-tier database limits.
 */
export function createTypingChannel(conversationKey, myId, onTyping) {
  const { supabase } = getDmEnv();
  const channel = supabase.channel(`dm-typing-${conversationKey}`);
  channel.on("broadcast", { event: "typing" }, payload => {
    if (payload.payload?.senderId && payload.payload.senderId !== myId) onTyping();
  });
  channel.subscribe();
  return {
    sendTyping() {
      try {
        channel.send({ type: "broadcast", event: "typing", payload: { senderId: myId } });
      } catch (_) {}
    },
    cleanup() { supabase.removeChannel(channel); }
  };
}

export function subscribeIncomingMessages(deviceId, onEvent) {
  const { supabase } = getDmEnv();
  const channel = supabase
    .channel(`dm-incoming-${deviceId}`)
    .on(
      "postgres_changes",
      {
        event: "INSERT",
        schema: "public",
        table: "dm_messages",
        filter: `receiver_device_id=eq.${deviceId}`
      },
      onEvent
    )
    .subscribe();
  return () => { supabase.removeChannel(channel); };
}
