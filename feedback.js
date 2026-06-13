/**
 * feedback.js — student feedback flow for the home page.
 * Self-contained ES module (home.js is left untouched). Reuses the existing
 * modal + toast components and the warm Soft-Glass styling.
 * Writes one doc per submission to Firestore `feedback`.
 */
import { db, getDeviceId, getMyNickname, showToast, trackEvent } from "./firebase-config.js";
import { containsNSFWStrict } from "./filter.js";
import {
  collection, addDoc, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

const THROTTLE_KEY = "iitmandi_feedback_last";
const THROTTLE_MS  = 60 * 1000; // one submit per minute
const GIVEN_KEY    = "iitmandi_feedback_given"; // set once they've submitted

function hideInlineCard() {
  const card = document.getElementById("feedbackInlineCard");
  if (card) card.style.display = "none";
}

let selectedRating = 0;
let selectedCategory = "other";

/* ── STAR RENDERING (keeps inline card + modal in sync) ── */
function paintStars(rating) {
  document.querySelectorAll(".feedback-stars .fb-star").forEach(btn => {
    const v = parseInt(btn.dataset.val, 10);
    btn.classList.toggle("filled", v <= rating);
    btn.setAttribute("aria-checked", v === rating ? "true" : "false");
  });
}

function wireStars() {
  document.querySelectorAll(".feedback-stars").forEach(group => {
    group.querySelectorAll(".fb-star").forEach(btn => {
      const v = parseInt(btn.dataset.val, 10);
      // Hover preview (desktop only — pointer)
      btn.addEventListener("mouseenter", () => paintStars(v));
      btn.addEventListener("mouseleave", () => paintStars(selectedRating));
      btn.addEventListener("click", () => {
        selectedRating = v;
        paintStars(v);
        // Clicking a star on the inline card opens the modal pre-filled
        if (group.id === "feedbackInlineStars") window.openFeedback(v);
      });
    });
  });
}

function wireChips() {
  document.querySelectorAll("#feedbackChips .fb-chip").forEach(chip => {
    chip.addEventListener("click", () => {
      selectedCategory = chip.dataset.cat || "other";
      document.querySelectorAll("#feedbackChips .fb-chip").forEach(c =>
        c.classList.toggle("sel", c === chip));
    });
  });
}

/* ── OPEN / CLOSE ── */
window.openFeedback = function(preRating) {
  const modal = document.getElementById("feedbackModal");
  if (!modal) return;
  if (typeof preRating === "number" && preRating >= 1 && preRating <= 5) {
    selectedRating = preRating;
  }
  paintStars(selectedRating);
  // Default category highlight
  document.querySelectorAll("#feedbackChips .fb-chip").forEach(c =>
    c.classList.toggle("sel", c.dataset.cat === selectedCategory));
  // Sit above the PWA install overlay (z-index 999998) so a shared ?feedback link
  // always lands on the form, never behind another popup.
  modal.style.zIndex = "1000001";
  modal.style.display = "flex";
  setTimeout(() => document.getElementById("feedbackText")?.focus(), 40);
};

window.closeFeedback = function() {
  const modal = document.getElementById("feedbackModal");
  if (modal) modal.style.display = "none";
};

/* ── SUBMIT ── */
window.submitFeedback = async function() {
  const btn = document.getElementById("feedbackSubmitBtn");
  const textEl = document.getElementById("feedbackText");
  const message = (textEl?.value || "").trim();

  if (!selectedRating) {
    showToast("Pick a star rating first ⭐", "error");
    return;
  }
  // Anti-spam throttle
  const last = parseInt(localStorage.getItem(THROTTLE_KEY) || "0", 10);
  if (Date.now() - last < THROTTLE_MS) {
    showToast("Thanks! You just sent feedback — give it a minute 🙂", "error");
    return;
  }
  if (message && containsNSFWStrict(message)) {
    showToast("Let's keep it clean 🙏 — please reword your note.", "error");
    return;
  }

  if (btn) { btn.disabled = true; btn.textContent = "Sending…"; }
  try {
    await addDoc(collection(db, "feedback"), {
      rating: selectedRating,
      category: selectedCategory || "other",
      message: message.slice(0, 500),
      nickname: getMyNickname(),
      deviceId: getDeviceId(),
      page: location.pathname || "/",
      createdAt: serverTimestamp()
    });
    trackEvent("feedback").catch(() => {});
    localStorage.setItem(THROTTLE_KEY, String(Date.now()));
    localStorage.setItem(GIVEN_KEY, "1");
    hideInlineCard(); // they've given feedback — keep only the floating pill

    // Reset + close
    selectedRating = 0;
    selectedCategory = "other";
    if (textEl) textEl.value = "";
    const counter = document.getElementById("feedbackCount");
    if (counter) counter.textContent = "0";
    paintStars(0);
    window.closeFeedback();
    showToast("Thanks — we read every bit of this 💛");
  } catch (e) {
    showToast("Couldn't send that — check your connection and retry.", "error");
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = "Send feedback"; }
  }
};

/* ── INIT ── */
(function init() {
  wireStars();
  wireChips();
  const textEl = document.getElementById("feedbackText");
  const counter = document.getElementById("feedbackCount");
  if (textEl && counter) {
    textEl.addEventListener("input", () => { counter.textContent = String(textEl.value.length); });
  }

  // If they've already given feedback, drop the inline card (keep the floating pill).
  if (localStorage.getItem(GIVEN_KEY)) hideInlineCard();

  // Deep link — share this to open the feedback form directly:
  //   /?feedback=1   or   /#feedback   (works for the WhatsApp share link)
  const params = new URLSearchParams(location.search);
  const wantsFeedback = params.has("feedback") || location.hash === "#feedback";
  if (wantsFeedback) {
    // Wait for the boot splash to clear so the modal isn't hidden behind it.
    const open = () => setTimeout(() => window.openFeedback(), 700);
    if (document.readyState === "complete") open();
    else window.addEventListener("load", open, { once: true });
  }
})();
