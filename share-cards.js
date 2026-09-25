/* =============================================================================
   share-cards.js — canvas-rendered, WhatsApp-forwardable image cards.
   Images spread in campus groups far better than links, and are useful even
   to people who don't have the app yet — every card carries the app URL and
   the sharer's QR referral link, so a forwarded menu card recruits users.
   Bare-specifier module: listed in _headers (max-age=0) + sw.js FORCE_RELOAD.
   ============================================================================= */

import { getRefCode, showToast, trackGrowth } from "./firebase-config.js";
import { messForDay } from "./mess-menu-data.js";
import { getNextBuses, getTodayLabel } from "./bus-data.js";

const ORIGIN = "https://iitmandiforum.pages.dev";
const W = 1080;

/* ── canvas helpers ── */

function makeCanvas(h) {
  const c = document.createElement("canvas");
  c.width = W;
  c.height = h;
  const ctx = c.getContext("2d");
  ctx.textBaseline = "top";
  return [c, ctx];
}

function paintBase(ctx, h, emoji, title, subtitle) {
  // Background + accent band
  ctx.fillStyle = "#111318";
  ctx.fillRect(0, 0, W, h);
  const grad = ctx.createLinearGradient(0, 0, W, 0);
  grad.addColorStop(0, "#d4704a");
  grad.addColorStop(1, "#8a4a86");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, 14);
  // Header
  ctx.font = "72px sans-serif";
  ctx.fillText(emoji, 64, 64);
  ctx.fillStyle = "#dde1f0";
  ctx.font = "800 56px Inter, sans-serif";
  ctx.fillText(title, 170, 70);
  ctx.fillStyle = "#a0a5bf";
  ctx.font = "500 32px Inter, sans-serif";
  ctx.fillText(subtitle, 170, 138);
}

function wrapText(ctx, text, x, y, maxWidth, lineHeight, maxLines = 4) {
  const words = String(text).split(" ");
  let line = "", lines = 0;
  for (const word of words) {
    const test = line ? line + " " + word : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, y);
      y += lineHeight;
      line = word;
      if (++lines >= maxLines - 1) {
        // last allowed line — ellipsize the rest
        let rest = word;
        for (const w2 of words.slice(words.indexOf(word) + 1)) rest += " " + w2;
        while (ctx.measureText(rest + "…").width > maxWidth && rest.length > 1) rest = rest.slice(0, -1);
        ctx.fillText(rest + "…", x, y);
        return y + lineHeight;
      }
    } else {
      line = test;
    }
  }
  if (line) { ctx.fillText(line, x, y); y += lineHeight; }
  return y;
}

let _qrLibPromise = null;
function loadQrLib() {
  if (window.qrcode) return Promise.resolve(window.qrcode);
  if (!_qrLibPromise) {
    _qrLibPromise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "/vendor/qrcode/qrcode.js";
      s.onload = () => resolve(window.qrcode);
      s.onerror = reject;
      document.head.appendChild(s);
    });
  }
  return _qrLibPromise;
}

/** Footer: app URL + scannable referral QR. Returns nothing; draws in place. */
async function paintFooter(ctx, h, refLink) {
  const y = h - 190;
  ctx.strokeStyle = "#2c2f3f";
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(64, y); ctx.lineTo(W - 64, y); ctx.stroke();

  ctx.fillStyle = "#dde1f0";
  ctx.font = "700 40px Inter, sans-serif";
  ctx.fillText("IIT Mandi Campus 🏔️", 64, y + 36);
  ctx.fillStyle = "#d4704a";
  ctx.font = "600 32px Inter, sans-serif";
  ctx.fillText("iitmandiforum.pages.dev", 64, y + 96);
  ctx.fillStyle = "#7c81a0";
  ctx.font = "400 26px Inter, sans-serif";
  ctx.fillText("bus · mess · PYQs · forum · marketplace — no login", 64, y + 140);

  // QR of the referral link, bottom-right
  try {
    const qrcode = await loadQrLib();
    const qr = qrcode(0, "M");
    qr.addData(refLink);
    qr.make();
    const n = qr.getModuleCount();
    const size = 150;
    const cell = size / n;
    const qx = W - 64 - size, qy = y + 24;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(qx - 10, qy - 10, size + 20, size + 20);
    ctx.fillStyle = "#111318";
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      if (qr.isDark(r, c)) ctx.fillRect(qx + c * cell, qy + r * cell, Math.ceil(cell), Math.ceil(cell));
    }
  } catch (_) { /* QR is decoration — card still works without it */ }
}

/** Share the canvas as an image file (native share → download fallback). */
async function shareCanvas(canvas, filename, text) {
  trackGrowth("cardShares");
  const blob = await new Promise(res => canvas.toBlob(res, "image/png"));
  if (!blob) { showToast("Couldn't render the card", "error"); return; }
  const file = new File([blob], filename, { type: "image/png" });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text });
      return;
    } catch (_) { /* cancelled or unsupported — fall through to download */ }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  showToast("📥 Card saved — forward it to your group!");
}

async function refLinkFor(path) {
  const code = await getRefCode();
  const url = new URL(path, ORIGIN);
  url.searchParams.set("ref", code);
  return url.toString();
}

/* ── CARD: today's mess menu ─────────────────────────────────────────────── */

export async function shareMessMenuCard() {
  const menu = messForDay(new Date());
  if (!menu) { showToast("No menu found for today", "error"); return; }
  const dateStr = new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" });

  const H = 1350;
  const [canvas, ctx] = makeCanvas(H);
  paintBase(ctx, H, "🍛", "Today's Mess Menu", dateStr);

  const meals = [
    ["🌅 Breakfast", menu.breakfast],
    ["☀️ Lunch", menu.lunch],
    ["🌙 Dinner", menu.dinner],
  ];
  let y = 240;
  for (const [label, items] of meals) {
    ctx.fillStyle = "#21232e";
    const boxTop = y;
    ctx.fillStyle = "#d4704a";
    ctx.font = "700 38px Inter, sans-serif";
    ctx.fillText(label, 64, y);
    y += 58;
    ctx.fillStyle = "#dde1f0";
    ctx.font = "400 34px Inter, sans-serif";
    y = wrapText(ctx, items, 64, y, W - 128, 48, 5);
    y += 44;
    void boxTop;
  }
  await paintFooter(ctx, H, await refLinkFor("/ask-campus.html"));
  await shareCanvas(canvas, "iitmandi-mess-menu.png", "Aaj ka mess menu 🍛 — full app: " + await refLinkFor("/"));
}

/* ── CARD: next bus departures ───────────────────────────────────────────── */

export async function shareBusCard() {
  const buses = getNextBuses("all", 6);
  const H = 1350;
  const [canvas, ctx] = makeCanvas(H);
  const label = (() => { try { return getTodayLabel(); } catch (_) { return ""; } })();
  paintBase(ctx, H, "🚌", "Next Buses", `${new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "short" })}${label ? " · " + label : ""}`);

  let y = 250;
  if (!buses.length) {
    ctx.fillStyle = "#a0a5bf";
    ctx.font = "500 40px Inter, sans-serif";
    ctx.fillText("No more buses today 😴", 64, y);
  }
  for (const b of buses.slice(0, 6)) {
    ctx.fillStyle = "#1a1c24";
    roundRect(ctx, 64, y, W - 128, 120, 18);
    ctx.fill();
    ctx.fillStyle = "#d4704a";
    ctx.font = "800 48px Inter, sans-serif";
    ctx.fillText(b.time, 96, y + 34);
    ctx.fillStyle = "#dde1f0";
    ctx.font = "500 36px Inter, sans-serif";
    ctx.fillText(b.route, 320, y + 24);
    ctx.fillStyle = "#7c81a0";
    ctx.font = "400 28px Inter, sans-serif";
    ctx.fillText((Array.isArray(b.buses) ? b.buses.join(", ") : b.buses) + (b.arrives ? ` · reaches ${b.arrives}` : ""), 320, y + 70);
    y += 142;
  }
  ctx.fillStyle = "#7c81a0";
  ctx.font = "400 28px Inter, sans-serif";
  ctx.fillText("Live bus location → app 📍", 64, y + 10);

  await paintFooter(ctx, H, await refLinkFor("/bus.html"));
  await shareCanvas(canvas, "iitmandi-bus-timings.png", "Bus timings 🚌 live map: " + await refLinkFor("/bus.html"));
}

/* ── CARD: streak / milestone brag ───────────────────────────────────────── */

export async function shareStreakCard(count) {
  const H = 1080;
  const [canvas, ctx] = makeCanvas(H);
  ctx.fillStyle = "#111318";
  ctx.fillRect(0, 0, W, H);
  // Radial glow
  const g = ctx.createRadialGradient(W / 2, 380, 60, W / 2, 380, 520);
  g.addColorStop(0, "rgba(212,112,74,.45)");
  g.addColorStop(1, "rgba(212,112,74,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  ctx.textAlign = "center";
  ctx.font = "220px sans-serif";
  ctx.fillText("🔥", W / 2, 160);
  ctx.fillStyle = "#dde1f0";
  ctx.font = "800 120px Inter, sans-serif";
  ctx.fillText(`${count}-DAY STREAK`, W / 2, 430);
  ctx.fillStyle = "#a0a5bf";
  ctx.font = "500 44px Inter, sans-serif";
  ctx.fillText("on IIT Mandi Campus", W / 2, 580);
  ctx.fillStyle = "#d4704a";
  ctx.font = "700 40px Inter, sans-serif";
  ctx.fillText("Think you can beat it? 😏", W / 2, 680);
  ctx.textAlign = "left";

  await paintFooter(ctx, H, await refLinkFor("/"));
  await shareCanvas(canvas, "iitmandi-streak.png", `🔥 ${count}-day streak on IIT Mandi Campus. Beat it: ` + await refLinkFor("/"));
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
