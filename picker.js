/**
 * picker.js — Emoji + GIF picker panel (WhatsApp-style)
 * Usage:  openPicker(inputEl, insertFn)
 *   insertFn(text) is called with the emoji string or "[GIF]<url>"
 * The panel is appended to document.body and positioned near inputEl.
 *
 * GIF search uses Tenor API. Replace TENOR_KEY with your free key from
 * https://tenor.com/developer/keyregistration
 */

import { containsNSFWStrict } from "./filter.js";

// Get a free key at https://developers.giphy.com → Create App → API (not SDK)
const GIPHY_KEY    = "z6TNo5Q7Kh0IMlII2lxGdjYEwaEtV0Hs"; // ← paste your free Giphy API key
const GIPHY_RATING = "g";                   // always enforced — never raised

/* ── EMOJI CATALOGUE ────────────────────────────────────────────────────── */
const EMOJI_CATEGORIES = [
  { label: "😊 Smileys", emojis: ["😀","😁","😂","🤣","😃","😄","😅","😆","😉","😊","😋","😎","😍","😘","🥰","😗","😙","😚","🙂","🤗","🤩","🤔","🤨","😐","😑","😶","🙄","😏","😣","😥","😮","🤐","😯","😪","😫","😴","😌","😛","😜","😝","🤤","😒","😓","😔","😕","🙃","🤑","😲","☹️","🙁","😖","😞","😟","😤","😢","😭","😦","😧","😨","😩","🤯","😬","😰","😱","🥵","🥶","😳","🤪","😵","🥴","😠","😡","🤬","😷","🤒","🤕","🤢","🤮","🤧","😇","🥳","🥺","🤠","🤡","🤥","🤫","🤭","🧐","🤓"] },
  { label: "👋 People",   emojis: ["👋","🤚","🖐","✋","🖖","👌","🤌","🤏","✌️","🤞","🤟","🤘","🤙","👈","👉","👆","🖕","👇","☝️","👍","👎","✊","👊","🤛","🤜","👏","🙌","👐","🤲","🤝","🙏","✍️","💅","🤳","💪","🦾","🦿","🦵","🦶","👂","🦻","👃","🧠","🫀","🫁","🦷","🦴","👀","👁","👅","👄","💋","🫦"] },
  { label: "❤️ Hearts",   emojis: ["❤️","🧡","💛","💚","💙","💜","🖤","🤍","🤎","💔","❣️","💕","💞","💓","💗","💖","💘","💝","💟","☮️","✝️","☪️","🕉","☸️","✡️","🔯","🕎","☯️","☦️","🛐","⛎","♈","♉","♊","♋","♌","♍","♎","♏","♐","♑","♒","♓"] },
  { label: "🎉 Fun",      emojis: ["🎉","🎊","🎈","🎁","🎀","🎗","🎟","🎫","🎖","🏆","🥇","🥈","🥉","🏅","🎯","🎮","🎲","🧩","🃏","🀄","🎴","🎭","🎨","🖼","🎪","🎤","🎧","🎼","🎹","🥁","🎷","🎺","🎸","🎻","🪕","🎬","🎥","📽","🎞","📺","📷","📸","📹","🎠","🎡","🎢","💒","🏟","🌠","🎇","🎆","🌅","🌄","🌠"] },
  { label: "🔥 Trending", emojis: ["🔥","💯","✨","⭐","🌟","💫","⚡","🌈","☀️","🌙","❄️","🌊","🌪","🌤","⛅","🌥","☁️","🌦","🌧","⛈","🌩","🌨","❄️","🌬","💨","🌫","🌈","☔","⛱","⚡","🔥","💧","🌊","🍀","🌸","🌺","🌻","🌼","🌷","🌹","🥀","🌾","🍁","🍂","🍃","🌿","☘️","🎋","🎍"] },
  { label: "😂 Memes",   emojis: ["💀","☠️","😤","🫡","🫠","🥲","😮‍💨","🫣","🤡","💩","👻","💥","🫶","🤌","🙆","🤦","🤷","🙅","🙋","🧏","🙎","🙍","💁","🫙","🪬","🫧","🪩","🥹","🫥"] },
];

/* ── STICKER CATALOGUE (emoji rendered large — zero dependencies) ────────── */
const STICKERS = [
  "👍","👎","🔥","💯","👏","👋","🙏","🎉","💪","👀",
  "❤️","💔","😂","😎","🤔","🤷","🤦","🤯","👻","🚀",
  "⭐","☕","😴","😠","😢","😉","👌","✌️","🤗","💀",
  "🫡","🥺","🫶","🤌","😤","😏","🥰","🫠","🤡","💩",
];

/* ── PANEL CREATION ─────────────────────────────────────────────────────── */
let _panel = null;
let _activeInput = null;
let _insertFn = null;
let _gifTimeout = null;
let _currentTab = "emoji";

function closePanel() {
  if (_panel) {
    _panel.remove();
    _panel = null;
    _activeInput = null;
    _insertFn = null;
    clearTimeout(_gifTimeout);
  }
}

export function openPicker(inputEl, insertFn) {
  // Toggle off if already open for same input
  if (_panel && _activeInput === inputEl) { closePanel(); return; }
  closePanel();

  _activeInput = inputEl;
  _insertFn    = insertFn;

  _panel = document.createElement("div");
  _panel.className = "picker-panel";
  _panel.innerHTML = `
    <div class="picker-tabs">
      <button type="button" class="picker-tab active" data-tab="emoji">😊 Emoji</button>
      <button type="button" class="picker-tab" data-tab="sticker">🌟 Stickers</button>
      <button type="button" class="picker-tab" data-tab="gif">GIF</button>
    </div>
    <div class="picker-body">
      <div class="picker-section emoji-section">
        ${EMOJI_CATEGORIES.map(cat => `
          <div class="emoji-cat-label">${cat.label}</div>
          <div class="emoji-grid">
            ${cat.emojis.map(e => `<button type="button" class="emoji-btn" data-e="${e}">${e}</button>`).join("")}
          </div>
        `).join("")}
      </div>
      <div class="picker-section sticker-section" style="display:none">
        <div class="sticker-grid">
          ${STICKERS.map(s => `<button type="button" class="sticker-btn" data-s="${s}">${s}</button>`).join("")}
        </div>
      </div>
      <div class="picker-section gif-section" style="display:none">
        <input type="text" class="gif-search-input" placeholder="Search GIFs…">
        <div class="gif-grid"></div>
        <div class="gif-empty" style="display:none">No GIFs found.</div>
      </div>
    </div>
  `;

  // Tab switching
  _panel.querySelectorAll(".picker-tab").forEach(btn => {
    btn.addEventListener("click", () => {
      _currentTab = btn.dataset.tab;
      _panel.querySelectorAll(".picker-tab").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      _panel.querySelector(".emoji-section").style.display   = _currentTab === "emoji"   ? "" : "none";
      _panel.querySelector(".sticker-section").style.display = _currentTab === "sticker" ? "" : "none";
      _panel.querySelector(".gif-section").style.display     = _currentTab === "gif"     ? "" : "none";
      if (_currentTab === "gif") loadTrendingGifs();
    });
  });

  // Sticker click
  _panel.addEventListener("click", e => {
    const btn = e.target.closest(".sticker-btn");
    if (btn) { _insertFn(`[STICKER]${btn.dataset.s}`); closePanel(); }
  });

  // Emoji click
  _panel.querySelector(".emoji-grid") && _panel.querySelectorAll(".emoji-btn").forEach(btn => {
    btn.addEventListener("click", () => { _insertFn(btn.dataset.e); closePanel(); });
  });
  // Delegate emoji clicks (all grids)
  _panel.addEventListener("click", e => {
    const btn = e.target.closest(".emoji-btn");
    if (btn) { _insertFn(btn.dataset.e); closePanel(); }
  });

  // GIF search
  const gifInput = _panel.querySelector(".gif-search-input");
  gifInput.addEventListener("input", () => {
    clearTimeout(_gifTimeout);
    _gifTimeout = setTimeout(() => {
      const q = gifInput.value.trim();
      if (q) searchGifs(q); else loadTrendingGifs();
    }, 400);
  });

  document.body.appendChild(_panel);
  positionPanel(inputEl);

  // Close on outside click or Escape
  setTimeout(() => {
    document.addEventListener("click", outsideClick);
    document.addEventListener("keydown", escapeClose);
  }, 0);
}

function outsideClick(e) {
  if (_panel && !_panel.contains(e.target) && e.target !== _activeInput) {
    closePanel();
    document.removeEventListener("click", outsideClick);
    document.removeEventListener("keydown", escapeClose);
  }
}
function escapeClose(e) {
  if (e.key === "Escape") {
    closePanel();
    document.removeEventListener("click", outsideClick);
    document.removeEventListener("keydown", escapeClose);
  }
}

function positionPanel(inputEl) {
  // On narrow screens use a bottom-sheet so the picker never goes off-frame
  if (window.innerWidth <= 540) {
    _panel.style.top          = "auto";
    _panel.style.left         = "0";
    _panel.style.right        = "0";
    _panel.style.bottom       = "0";
    _panel.style.width        = "100%";
    _panel.style.borderRadius = "16px 16px 0 0";
    _panel.style.maxHeight    = "50dvh";  // dynamic vh — shrinks when keyboard opens
    // Dismiss keyboard so picker has room
    if (document.activeElement && document.activeElement.tagName === "INPUT" || document.activeElement?.tagName === "TEXTAREA") {
      document.activeElement.blur();
    }
    return;
  }
  // Desktop: position near the button, clamped to viewport
  _panel.style.bottom       = "";
  _panel.style.right        = "";
  _panel.style.width        = "320px";
  _panel.style.borderRadius = "";
  _panel.style.maxHeight    = "";

  const rect   = inputEl.getBoundingClientRect();
  const panelH = 320;
  const panelW = 320;
  let top  = rect.top + window.scrollY - panelH - 8;
  let left = rect.left + window.scrollX;

  if (top < window.scrollY + 8) top = rect.bottom + window.scrollY + 8;
  if (left + panelW > window.innerWidth - 8) left = window.innerWidth - panelW - 8;
  if (left < 8) left = 8;
  // Clamp bottom edge too
  if (top + panelH > window.scrollY + window.innerHeight - 8)
    top = window.scrollY + window.innerHeight - panelH - 8;

  _panel.style.top  = `${top}px`;
  _panel.style.left = `${left}px`;
}

/* ── GIPHY API (rating=g always enforced) ───────────────────────────────── */
async function fetchGifs(endpoint) {
  const grid  = _panel?.querySelector(".gif-grid");
  const empty = _panel?.querySelector(".gif-empty");
  if (!grid) return;

  grid.innerHTML = `<div class="gif-loading">Loading…</div>`;
  if (empty) empty.style.display = "none";

  if (GIPHY_KEY === "YOUR_GIPHY_KEY_HERE") {
    grid.innerHTML = `<div class="gif-loading">Get a free key at <strong>developers.giphy.com</strong> → Create App → API, then paste it into picker.js.</div>`;
    return;
  }

  try {
    const res  = await fetch(endpoint);
    const data = await res.json();
    const items = data.data || [];

    grid.innerHTML = "";
    if (items.length === 0) { if (empty) empty.style.display = ""; return; }

    items.forEach(item => {
      // Prefer WebP over GIF — 50-80% smaller, loads much faster on mobile
      const thumbUrl = item.images?.fixed_height_small?.webp || item.images?.fixed_height_small?.url || item.images?.fixed_height?.webp;
      const fullUrl  = item.images?.fixed_height?.webp || item.images?.fixed_height?.url || item.images?.downsized?.url;
      if (!fullUrl) return;

      const img = document.createElement("img");
      img.src       = thumbUrl || fullUrl;
      img.loading   = "lazy";
      img.className = "gif-thumb";
      img.alt       = item.title || "GIF";
      img.addEventListener("click", () => {
        _insertFn(`[GIF]${fullUrl}`);
        closePanel();
      });
      grid.appendChild(img);
    });
  } catch (_) {
    grid.innerHTML = `<div class="gif-loading">Could not load GIFs. Check your internet connection.</div>`;
  }
}

function loadTrendingGifs() {
  // rating=g is always enforced — never changed regardless of admin toggle
  fetchGifs(`https://api.giphy.com/v1/gifs/trending?api_key=${GIPHY_KEY}&limit=24&rating=${GIPHY_RATING}`);
}

function searchGifs(q) {
  // Block NSFW search queries regardless of the global filter setting
  if (containsNSFWStrict(q)) {
    const grid  = _panel?.querySelector(".gif-grid");
    const empty = _panel?.querySelector(".gif-empty");
    if (grid)  grid.innerHTML = `<div class="gif-loading">⚠️ That search term isn't allowed.</div>`;
    if (empty) empty.style.display = "none";
    return;
  }
  // rating=g is always enforced
  fetchGifs(`https://api.giphy.com/v1/gifs/search?api_key=${GIPHY_KEY}&q=${encodeURIComponent(q)}&limit=24&rating=${GIPHY_RATING}`);
}
