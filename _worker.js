/**
 * Cloudflare Pages Worker - handles /api/admin-auth, /api/random-queue/* and /api/random-match.
 * Place this file in the root of the upload folder (public/).
 * It intercepts only API routes; everything else is served as static files.
 *
 * Required CF Pages environment variable:
 *   ADMIN_HASH - 64-char SHA-256 hex string of (password + "_iitmandi_salt")
 *
 * Required for /api/random-match:
 *   FIREBASE_CLIENT_EMAIL
 *   FIREBASE_PRIVATE_KEY
 *
 * To compute your hash, run in any browser console:
 *   const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("yourpassword_iitmandi_salt"));
 *   console.log([...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,'0')).join(''));
 */

const JSON_HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };
const FIRESTORE_BASE = "https://firestore.googleapis.com/v1/projects/iit-mandi-valentine/databases/(default)/documents";
const FIRESTORE_SCOPE = "https://www.googleapis.com/auth/datastore";
const QUEUE_STALE_MS = 5 * 60 * 1000;

function respond(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
}

function base64UrlToUint8Array(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, c => c.charCodeAt(0));
}

function toBase64Url(bytes) {
  let binary = "";
  bytes.forEach(b => { binary += String.fromCharCode(b); });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function importServiceKey(pem) {
  const body = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "")
    .replace(/\s+/g, "");
  return crypto.subtle.importKey(
    "pkcs8",
    base64UrlToUint8Array(body),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
}

async function getGoogleAccessToken(env) {
  const clientEmail = env.FIREBASE_CLIENT_EMAIL;
  const privateKey = env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");
  if (!clientEmail || !privateKey) {
    throw new Error("firebase_env_missing");
  }

  const header = toBase64Url(new TextEncoder().encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const now = Math.floor(Date.now() / 1000);
  const payload = toBase64Url(new TextEncoder().encode(JSON.stringify({
    iss: clientEmail,
    scope: FIRESTORE_SCOPE,
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600
  })));
  const signingInput = `${header}.${payload}`;
  const key = await importServiceKey(privateKey);
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(signingInput)
  );
  const jwt = `${signingInput}.${toBase64Url(new Uint8Array(signature))}`;

  const resp = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt
    })
  });

  if (!resp.ok) {
    throw new Error(`token_failed:${await resp.text()}`);
  }

  const data = await resp.json();
  return data.access_token;
}

async function firestoreFetch(path, accessToken, init = {}) {
  return fetch(`${FIRESTORE_BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init.headers || {})
    }
  });
}

function fromFirestoreValue(value) {
  if (!value) return null;
  if ("stringValue" in value) return value.stringValue;
  if ("booleanValue" in value) return value.booleanValue;
  if ("timestampValue" in value) return value.timestampValue;
  if ("integerValue" in value) return Number(value.integerValue);
  if ("doubleValue" in value) return Number(value.doubleValue);
  if ("nullValue" in value) return null;
  return value;
}

function parseDocument(doc) {
  const fields = doc?.fields || {};
  return {
    id: doc.name?.split("/").pop(),
    deviceId: fromFirestoreValue(fields.deviceId),
    nickname: fromFirestoreValue(fields.nickname),
    status: fromFirestoreValue(fields.status),
    matchedWith: fromFirestoreValue(fields.matchedWith),
    chatId: fromFirestoreValue(fields.chatId),
    joinedAt: fromFirestoreValue(fields.joinedAt)
  };
}

function buildQueueBody(queueUser) {
  const fields = {
    deviceId: { stringValue: queueUser.deviceId },
    nickname: { stringValue: queueUser.nickname || "Stranger" },
    status: { stringValue: queueUser.status || "waiting" }
  };
  if (queueUser.matchedWith) fields.matchedWith = { stringValue: queueUser.matchedWith };
  if (queueUser.chatId) fields.chatId = { stringValue: queueUser.chatId };
  return { fields };
}

async function patchQueueDoc(accessToken, queueUser) {
  const params = new URLSearchParams();
  ["deviceId", "nickname", "status"].forEach(field => params.append("updateMask.fieldPaths", field));
  if (queueUser.matchedWith) params.append("updateMask.fieldPaths", "matchedWith");
  if (queueUser.chatId) params.append("updateMask.fieldPaths", "chatId");

  return firestoreFetch(`/randomQueue/${encodeURIComponent(queueUser.deviceId)}?${params.toString()}`, accessToken, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(buildQueueBody(queueUser))
  });
}

async function deleteQueueDoc(accessToken, deviceId) {
  await firestoreFetch(`/randomQueue/${encodeURIComponent(deviceId)}`, accessToken, { method: "DELETE" });
}

async function upsertQueueDoc(accessToken, queueUser) {
  return firestoreFetch(`/randomQueue/${encodeURIComponent(queueUser.deviceId)}`, accessToken, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      fields: {
        deviceId: { stringValue: queueUser.deviceId },
        nickname: { stringValue: queueUser.nickname || "Stranger" },
        joinedAt: { timestampValue: new Date().toISOString() },
        status: { stringValue: "waiting" }
      }
    })
  });
}

async function getQueueDoc(accessToken, deviceId) {
  const resp = await firestoreFetch(`/randomQueue/${encodeURIComponent(deviceId)}`, accessToken, { method: "GET" });
  if (resp.status === 404) return null;
  if (!resp.ok) throw new Error(`queue_get_failed:${await resp.text()}`);
  return parseDocument(await resp.json());
}

async function createChatDoc(accessToken, chatId, userA, userB) {
  return firestoreFetch(`/randomChats?documentId=${encodeURIComponent(chatId)}`, accessToken, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      fields: {
        user1: { stringValue: userA.deviceId },
        user2: { stringValue: userB.deviceId },
        nick1: { stringValue: userA.nickname || "Stranger" },
        nick2: { stringValue: userB.nickname || "Stranger" },
        createdAt: { timestampValue: new Date().toISOString() },
        status: { stringValue: "active" }
      }
    })
  });
}

async function runWaitingQuery(accessToken) {
  const resp = await firestoreFetch(":runQuery", accessToken, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: "randomQueue" }],
        where: {
          fieldFilter: {
            field: { fieldPath: "status" },
            op: "EQUAL",
            value: { stringValue: "waiting" }
          }
        },
        orderBy: [{ field: { fieldPath: "joinedAt" }, direction: "ASCENDING" }],
        limit: 20
      }
    })
  });

  if (!resp.ok) {
    throw new Error(`query_failed:${await resp.text()}`);
  }

  const rows = await resp.json();
  return rows.filter(row => row.document).map(row => parseDocument(row.document));
}

function isStale(joinedAtIso) {
  if (!joinedAtIso) return true;
  const joinedAtMs = Date.parse(joinedAtIso);
  if (Number.isNaN(joinedAtMs)) return true;
  return Date.now() - joinedAtMs > QUEUE_STALE_MS;
}

async function withAccessToken(env, fn) {
  let accessToken;
  try {
    accessToken = await getGoogleAccessToken(env);
  } catch (err) {
    const message = String(err?.message || "");
    return respond({ ok: false, error: message }, message === "firebase_env_missing" ? 503 : 502);
  }

  try {
    return await fn(accessToken);
  } catch (err) {
    return respond({ ok: false, error: String(err?.message || err || "random_queue_failed") }, 500);
  }
}

async function handleRandomQueueJoin(request, env) {
  if (request.method !== "POST") return respond({ ok: false }, 405);

  let body;
  try {
    body = await request.json();
  } catch {
    return respond({ ok: false, error: "invalid_json" }, 400);
  }

  const { deviceId, nickname } = body || {};
  if (typeof deviceId !== "string" || !deviceId || typeof nickname !== "string" || !nickname.trim()) {
    return respond({ ok: false, error: "invalid_payload" }, 400);
  }

  return withAccessToken(env, async accessToken => {
    const resp = await upsertQueueDoc(accessToken, { deviceId, nickname: nickname.trim() });
    if (!resp.ok) {
      throw new Error(`queue_join_failed:${await resp.text()}`);
    }
    return respond({ ok: true, status: "waiting" });
  });
}

async function handleRandomQueueLeave(request, env) {
  if (request.method !== "POST") return respond({ ok: false }, 405);

  let body;
  try {
    body = await request.json();
  } catch {
    return respond({ ok: false, error: "invalid_json" }, 400);
  }

  const { deviceId } = body || {};
  if (typeof deviceId !== "string" || !deviceId) {
    return respond({ ok: false, error: "invalid_payload" }, 400);
  }

  return withAccessToken(env, async accessToken => {
    await deleteQueueDoc(accessToken, deviceId).catch(() => {});
    return respond({ ok: true });
  });
}

async function handleRandomMatch(request, env) {
  if (request.method !== "POST") {
    return respond({ ok: false }, 405);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return respond({ ok: false, error: "invalid_json" }, 400);
  }

  const { deviceId, nickname } = body || {};
  if (typeof deviceId !== "string" || !deviceId || typeof nickname !== "string" || !nickname.trim()) {
    return respond({ ok: false, error: "invalid_payload" }, 400);
  }

  return withAccessToken(env, async accessToken => {
    const waitingUsers = await runWaitingQuery(accessToken);
    const freshWaiting = [];

    for (const user of waitingUsers) {
      if (isStale(user.joinedAt)) {
        await deleteQueueDoc(accessToken, user.deviceId).catch(() => {});
        continue;
      }
      freshWaiting.push(user);
    }

    const me = freshWaiting.find(user => user.deviceId === deviceId);
    if (!me) {
      return respond({ ok: false, error: "not_waiting", waitingCount: freshWaiting.length }, 409);
    }

    if (me.status === "matched" && me.chatId) {
      return respond({ ok: true, status: "matched", chatId: me.chatId, matchedWith: me.matchedWith, waitingCount: freshWaiting.length });
    }

    const oldestWaiting = freshWaiting[0];
    if (!oldestWaiting || oldestWaiting.deviceId !== deviceId) {
      return respond({ ok: true, status: "waiting", waitingCount: freshWaiting.length });
    }

    const candidate = freshWaiting[1];
    if (!candidate) {
      return respond({ ok: true, status: "waiting", waitingCount: freshWaiting.length });
    }

    const sortedIds = [me.deviceId, candidate.deviceId].sort();
    const chatId = `${sortedIds[0]}__${sortedIds[1]}__${Date.now()}`;

    const chatResp = await createChatDoc(accessToken, chatId, me, candidate);
    if (!chatResp.ok) {
      throw new Error(`chat_create_failed:${await chatResp.text()}`);
    }

    const [mineResp, theirsResp] = await Promise.all([
      patchQueueDoc(accessToken, {
        deviceId: me.deviceId,
        nickname: me.nickname || nickname.trim(),
        status: "matched",
        matchedWith: candidate.deviceId,
        chatId
      }),
      patchQueueDoc(accessToken, {
        deviceId: candidate.deviceId,
        nickname: candidate.nickname || "Stranger",
        status: "matched",
        matchedWith: me.deviceId,
        chatId
      })
    ]);

    if (!mineResp.ok || !theirsResp.ok) {
      throw new Error("queue_patch_failed");
    }

    return respond({
      ok: true,
      status: "matched",
      chatId,
      matchedWith: candidate.deviceId,
      waitingCount: Math.max(freshWaiting.length - 2, 0)
    });
  });
}

async function handleAdminAuth(request, env) {
  const expected = env.ADMIN_HASH;

  if (!expected || expected.length !== 64) {
    return respond({ ok: false, error: "ADMIN_HASH env variable not configured" }, 503);
  }

  if (request.method === "POST") {
    let body;
    try {
      body = await request.json();
    } catch {
      return respond({ ok: false }, 400);
    }
    const { passwordHash } = body || {};
    if (!passwordHash || typeof passwordHash !== "string" || passwordHash.length !== 64) {
      return respond({ ok: false }, 400);
    }
    if (passwordHash !== expected) {
      return respond({ ok: false }, 401);
    }
    return respond({ ok: true, token: expected });
  }

  if (request.method === "GET") {
    const auth = request.headers.get("Authorization") || "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
    if (!token || token.length !== 64 || token !== expected) {
      return respond({ ok: false }, 401);
    }
    return respond({ ok: true });
  }

  return respond({ ok: false }, 405);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/admin-auth") {
      return handleAdminAuth(request, env);
    }
    if (url.pathname === "/api/random-queue/join") {
      return handleRandomQueueJoin(request, env);
    }
    if (url.pathname === "/api/random-queue/leave") {
      return handleRandomQueueLeave(request, env);
    }
    if (url.pathname === "/api/random-match") {
      return handleRandomMatch(request, env);
    }

    return env.ASSETS.fetch(request);
  },
};
