/**
 * Cloudflare Pages Worker — handles /api/admin-auth
 * Place this file in the root of the upload folder (public/).
 * It intercepts only the admin-auth route; everything else is served as static files.
 *
 * Required CF Pages environment variable:
 *   ADMIN_HASH — 64-char SHA-256 hex string of (password + "_iitmandi_salt")
 *
 * To compute your hash, run in any browser console:
 *   const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("yourpassword_iitmandi_salt"));
 *   console.log([...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,'0')).join(''));
 */

const JSON_HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };

function respond(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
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

    // All other requests → serve static files normally
    return env.ASSETS.fetch(request);
  },
};
