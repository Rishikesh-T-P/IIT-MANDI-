/* =============================================================
   timetable-card.js — canvas week card, WhatsApp-forwardable.

   A separate file rather than a new export on share-cards.js:
   that module is served immutable for a year, so returning
   browsers would import a cached copy without the new export and
   the share button would silently do nothing.
   ============================================================= */

import { allBlocks, hueAngleFor, toMin } from "./timetable-store.js";
import { TT_META } from "./timetable-data.js";

const W = 1080, H = 1350;
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri"];
const START = 8 * 60, END = 18 * 60;

const PAD = 56;
const GRID_TOP = 300;
const GUTTER = 74;

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function fitText(ctx, text, maxW) {
  let t = String(text);
  if (ctx.measureText(t).width <= maxW) return t;
  while (t.length > 1 && ctx.measureText(t + "…").width > maxW) t = t.slice(0, -1);
  return t + "…";
}

function render(store) {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  const font = "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";

  // Background
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#14161d");
  bg.addColorStop(1, "#1b1d27");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Header
  ctx.fillStyle = "#dde1f0";
  ctx.font = `800 62px ${font}`;
  ctx.textBaseline = "alphabetic";
  ctx.fillText("My Timetable", PAD, 132);

  ctx.fillStyle = "#a0a5bf";
  ctx.font = `600 30px ${font}`;
  ctx.fillText(TT_META.term || "Aug–Nov 2026", PAD, 180);

  const blocks = allBlocks(store).filter(b => b.day >= 1 && b.day <= 5);
  const courses = [...new Set(blocks.filter(b => b.isCourse).map(b => b.code))];
  ctx.fillStyle = "#7c81a0";
  ctx.font = `600 26px ${font}`;
  ctx.fillText(`${courses.length} course${courses.length === 1 ? "" : "s"} · IIT Mandi`, PAD, 224);

  // Grid geometry
  const gridW = W - PAD * 2 - GUTTER;
  const colW = gridW / 5;
  const gridH = H - GRID_TOP - 130;
  const pxPerMin = gridH / (END - START);

  // Day headers
  ctx.font = `800 26px ${font}`;
  ctx.textAlign = "center";
  for (let d = 0; d < 5; d++) {
    ctx.fillStyle = "#7c81a0";
    ctx.fillText(DAYS[d].toUpperCase(), PAD + GUTTER + colW * d + colW / 2, GRID_TOP - 26);
  }

  // Hour rules + labels
  ctx.textAlign = "right";
  ctx.font = `600 22px ${font}`;
  for (let m = START; m <= END; m += 60) {
    const y = GRID_TOP + (m - START) * pxPerMin;
    ctx.strokeStyle = "rgba(255,255,255,.06)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(PAD + GUTTER, y);
    ctx.lineTo(W - PAD, y);
    ctx.stroke();

    const h = Math.floor(m / 60);
    const ap = h >= 12 ? "pm" : "am";
    const hh = h % 12 === 0 ? 12 : h % 12;
    ctx.fillStyle = "#5f637d";
    ctx.fillText(`${hh}${ap}`, PAD + GUTTER - 16, y + 8);
  }

  // Blocks
  ctx.textAlign = "left";
  for (const b of blocks) {
    const top = GRID_TOP + (toMin(b.start) - START) * pxPerMin;
    const height = Math.max(46, (toMin(b.end) - toMin(b.start)) * pxPerMin);
    if (top < GRID_TOP - 2 || top > GRID_TOP + gridH) continue;

    const x = PAD + GUTTER + colW * (b.day - 1) + 4;
    const w = colW - 8;
    const hue = hueAngleFor(b.code);

    ctx.fillStyle = `hsla(${hue}, 62%, 34%, .5)`;
    roundRect(ctx, x, top + 3, w, height - 6, 12);
    ctx.fill();

    ctx.fillStyle = `hsl(${hue}, 70%, 62%)`;
    roundRect(ctx, x, top + 3, 6, height - 6, 3);
    ctx.fill();

    ctx.fillStyle = `hsl(${hue}, 60%, 88%)`;
    ctx.font = `800 23px ${font}`;
    ctx.fillText(fitText(ctx, b.code, w - 26), x + 16, top + 34);

    if (b.room && height > 62) {
      ctx.fillStyle = "rgba(221,225,240,.62)";
      ctx.font = `600 19px ${font}`;
      ctx.fillText(fitText(ctx, b.room, w - 26), x + 16, top + 60);
    }
  }

  // Footer
  ctx.textAlign = "center";
  ctx.fillStyle = "#5f637d";
  ctx.font = `600 24px ${font}`;
  ctx.fillText("iitmandiforum.pages.dev · make yours in a minute", W / 2, H - 56);

  return canvas;
}

/** Build the card and hand it to the app's existing share sheet. */
export async function shareTimetableCard(store) {
  const canvas = render(store);
  const blob = await new Promise(res => canvas.toBlob(res, "image/png", 0.94));
  if (!blob) throw new Error("canvas encode failed");

  const file = new File([blob], "my-timetable.png", { type: "image/png" });

  // Native share with the image attached, where supported.
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({
        files: [file],
        title: "My Timetable — IIT Mandi",
        text: "My class timetable this sem 🗓️",
      });
      return;
    } catch (err) {
      if (err && err.name === "AbortError") return;
    }
  }

  // Otherwise download the image and open the normal share sheet for the link.
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "my-timetable.png";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  try {
    const { openShareSheet } = await import("./share.js");
    await openShareSheet({
      title: "My Timetable — IIT Mandi",
      // openShareSheet substitutes {link} with the referral link.
      text: "My class timetable this sem 🗓️ make yours: {link}",
      path: "/study/timetable.html",
    });
  } catch (_) { /* share sheet unavailable — the image still downloaded */ }
}
