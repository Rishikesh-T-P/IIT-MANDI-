import { db, getDeviceId, getMyNickname, escapeHtml, timeAgo, showToast, checkDailyLimit, verifyAdminSession, loadFeatureToggle, trackFeatureOpen } from "./firebase-config.js";
trackFeatureOpen("reviews");
import { containsNSFWStrict } from "./filter.js";
import {
  collection, addDoc, getDocs, query, orderBy, limit, serverTimestamp,
  doc, updateDoc, arrayUnion, arrayRemove
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

const deviceId = getDeviceId();
const myNick   = getMyNickname();
let isAdmin = false;

let allReviews = [];
let activeDept = "all";
let searchTerm = "";

/* ── LOAD REVIEWS ── */
const CACHE_KEY = "iitmandi_reviews_v1";
const CACHE_TTL = 3 * 60 * 1000; // 3 min

async function loadReviews() {
  // Try cache first
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (raw) {
      const { ts, data } = JSON.parse(raw);
      if (Date.now() - ts < CACHE_TTL) {
        allReviews = data;
        render();
        return;
      }
    }
  } catch (_) {}

  try {
    const snap = await getDocs(query(
      collection(db, "reviews"),
      orderBy("createdAt", "desc"),
      limit(500)
    ));
    allReviews = snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(r => r.status !== "deleted");
    sessionStorage.setItem(CACHE_KEY, JSON.stringify({ ts: Date.now(), data: allReviews }));
    render();
  } catch (err) {
    console.error("Failed to load reviews:", err);
    document.getElementById("reviewsList").innerHTML =
      `<div class="reviews-empty">Failed to load reviews. <a href="javascript:location.reload()">Retry</a></div>`;
  }
}

/* ── RENDER ── */
function render() {
  const container = document.getElementById("reviewsList");
  let filtered = allReviews;

  // Department filter
  if (activeDept !== "all") {
    filtered = filtered.filter(r => getDept(r.courseCode) === activeDept);
  }

  // Search filter
  if (searchTerm) {
    const q = searchTerm.toLowerCase();
    filtered = filtered.filter(r =>
      (r.courseCode || "").toLowerCase().includes(q) ||
      (r.courseName || "").toLowerCase().includes(q) ||
      (r.professor || "").toLowerCase().includes(q)
    );
  }

  if (filtered.length === 0) {
    container.innerHTML = `<div class="reviews-empty">
      ${allReviews.length === 0
        ? '📚 No reviews yet — be the first to review a course!<br><br><button class="btn-primary" onclick="openReviewModal()">+ Write Review</button>'
        : '🔍 No reviews match your search.'}
    </div>`;
    return;
  }

  // Group by course code
  const grouped = {};
  for (const r of filtered) {
    const key = (r.courseCode || "MISC").toUpperCase();
    if (!grouped[key]) grouped[key] = { code: key, name: r.courseName, reviews: [] };
    grouped[key].reviews.push(r);
  }

  // Sort course groups by number of reviews (most reviewed first)
  const courses = Object.values(grouped).sort((a, b) => b.reviews.length - a.reviews.length);

  container.innerHTML = courses.map(course => {
    const reviews = course.reviews;
    const avg = avgRating(reviews, "overall");
    const avgDiff = avgRating(reviews, "difficulty");
    const avgWork = avgRating(reviews, "workload");
    const avgTeach = avgRating(reviews, "teaching");

    // Professors for this course
    const profs = [...new Set(reviews.map(r => r.professor).filter(Boolean))];

    return `
      <div class="course-card">
        <div class="course-top">
          <span class="course-code">${escapeHtml(course.code)}</span>
          <span class="course-name">${escapeHtml(course.name || "")}</span>
          <span class="review-count-badge">${reviews.length} review${reviews.length !== 1 ? "s" : ""}</span>
        </div>
        ${profs.length ? `<div class="course-prof">👨‍🏫 ${profs.map(p => escapeHtml(p)).join(", ")}</div>` : ""}

        <div class="course-summary">
          <div style="text-align:center">
            <div class="summary-avg">${avg.toFixed(1)}</div>
            <div class="summary-stars">${starsHtml(avg)}</div>
            <div class="summary-count">Overall</div>
          </div>
          <div class="summary-bars">
            <div class="bar-row">
              <span class="bar-label">Difficulty</span>
              <div class="bar-track"><div class="bar-fill" style="width:${(avgDiff / 5 * 100).toFixed(0)}%"></div></div>
              <span class="bar-val">${avgDiff.toFixed(1)}</span>
            </div>
            <div class="bar-row">
              <span class="bar-label">Workload</span>
              <div class="bar-track"><div class="bar-fill" style="width:${(avgWork / 5 * 100).toFixed(0)}%"></div></div>
              <span class="bar-val">${avgWork.toFixed(1)}</span>
            </div>
            <div class="bar-row">
              <span class="bar-label">Teaching</span>
              <div class="bar-track"><div class="bar-fill" style="width:${(avgTeach / 5 * 100).toFixed(0)}%"></div></div>
              <span class="bar-val">${avgTeach.toFixed(1)}</span>
            </div>
          </div>
        </div>

        ${reviews.slice(0, 3).map(r => renderReview(r)).join("")}
        ${reviews.length > 3 ? `<div style="text-align:center;padding-top:8px">
          <button class="btn-ghost" onclick="this.parentElement.previousElementSibling.style.display='none';this.parentElement.innerHTML='${reviews.slice(3).map(r => renderReview(r).replace(/'/g, "\\'").replace(/\n/g, "")).join("")}'">Show ${reviews.length - 3} more</button>
        </div>` : ""}
      </div>
    `;
  }).join("");
}

function renderReview(r) {
  const helpful = (r.helpfulBy || []);
  const isHelpful = helpful.includes(deviceId);
  return `<div class="review-item">
    <div class="ratings-row">
      <div class="rating-item"><span class="rating-label">Overall</span><span class="rating-stars">${starsHtml(r.overall || 0)}</span></div>
      ${r.difficulty ? `<div class="rating-item"><span class="rating-label">Difficulty</span><span class="rating-stars">${starsHtml(r.difficulty)}</span></div>` : ""}
      ${r.teaching ? `<div class="rating-item"><span class="rating-label">Teaching</span><span class="rating-stars">${starsHtml(r.teaching)}</span></div>` : ""}
    </div>
    <div class="review-text">${escapeHtml(r.text || "")}</div>
    <div class="review-meta">
      <span>${escapeHtml(r.semester || "")}</span>
      <span>${r.professor ? "👨‍🏫 " + escapeHtml(r.professor) : ""}</span>
      <span>${timeAgo(r.createdAt)}</span>
      <button class="review-helpful ${isHelpful ? "voted" : ""}" onclick="toggleHelpful('${r.id}')">
        👍 Helpful${helpful.length ? ` (${helpful.length})` : ""}
      </button>
      ${isAdmin ? `<button class="review-helpful" style="color:var(--danger)" onclick="adminDeleteReview('${r.id}')">🗑 Delete</button>` : ""}
      ${r.authorId === deviceId ? `<button class="review-helpful" style="color:var(--danger)" onclick="deleteOwnReview('${r.id}')" aria-label="Delete your review">🗑 Remove mine</button>` : ""}
    </div>
  </div>`;
}

window.deleteOwnReview = async function(reviewId) {
  if (!confirm("Delete your review? This cannot be undone.")) return;
  try {
    const fb = await import("https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js");
    await fb.updateDoc(fb.doc(db, "reviews", reviewId), { status: "deleted" });
    showToast("Review removed.");
    setTimeout(() => location.reload(), 400);
  } catch {
    showToast("Could not delete. Try again.", "error");
  }
};

/* ── HELPERS ── */
function getDept(code) {
  if (!code) return "other";
  const prefix = code.replace(/[0-9]/g, "").toUpperCase().trim();
  const depts = ["CS", "EE", "ME", "CE", "MA", "PH", "HS", "DS", "BIO"];
  return depts.includes(prefix) ? prefix : "other";
}

function avgRating(reviews, field) {
  const vals = reviews.map(r => r[field] || 0).filter(v => v > 0);
  if (vals.length === 0) return 0;
  return vals.reduce((a, b) => a + b, 0) / vals.length;
}

function starsHtml(rating) {
  let s = "";
  for (let i = 1; i <= 5; i++) {
    s += i <= Math.round(rating) ? "★" : "☆";
  }
  return s;
}

/* ── STAR PICKER ── */
window.setStars = function(pickerId, value) {
  const picker = document.getElementById(pickerId);
  picker.dataset.rating = value;
  const spans = picker.querySelectorAll("span");
  spans.forEach((s, i) => s.classList.toggle("filled", i < value));
};

/* ── FILTER ── */
window.filterDept = function(dept, el) {
  activeDept = dept;
  document.querySelectorAll(".dept-tab").forEach(t => t.classList.remove("active"));
  el.classList.add("active");
  render();
};

window.filterReviews = function() {
  searchTerm = document.getElementById("reviewSearch").value.trim();
  render();
};

/* ── MODAL ── */
window.openReviewModal = function() {
  document.getElementById("reviewModal").classList.add("open");
};

window.closeReviewModal = function() {
  document.getElementById("reviewModal").classList.remove("open");
};

// Escape to close
document.addEventListener("keydown", e => {
  if (e.key === "Escape") closeReviewModal();
});

/* ── SUBMIT REVIEW ── */
window.submitReview = async function() {
  const courseCode = document.getElementById("revCourseCode").value.trim().toUpperCase();
  const courseName = document.getElementById("revCourseName").value.trim();
  const professor  = document.getElementById("revProfessor").value.trim();
  const semester   = document.getElementById("revSemester").value;
  const difficulty = parseInt(document.getElementById("starDifficulty").dataset.rating) || 0;
  const workload   = parseInt(document.getElementById("starWorkload").dataset.rating) || 0;
  const teaching   = parseInt(document.getElementById("starTeaching").dataset.rating) || 0;
  const overall    = parseInt(document.getElementById("starOverall").dataset.rating) || 0;
  const text       = document.getElementById("revText").value.trim();

  if (!courseCode) { showToast("Please enter a course code.", "error"); return; }
  if (!courseName) { showToast("Please enter the course name.", "error"); return; }
  if (!professor)  { showToast("Please enter the professor's name.", "error"); return; }
  if (!overall)    { showToast("Please rate the course overall (stars).", "error"); return; }
  if (!text)       { showToast("Please write a short review.", "error"); return; }
  if (text.length < 10) { showToast("Review is too short (min 10 chars).", "error"); return; }

  if (containsNSFWStrict(text) || containsNSFWStrict(courseName) || containsNSFWStrict(professor)) {
    showToast("Review contains inappropriate language.", "error");
    return;
  }

  if (!checkDailyLimit("review")) return;

  const btn = document.getElementById("reviewSubmitBtn");
  btn.disabled = true;
  btn.textContent = "Submitting...";

  try {
    await addDoc(collection(db, "reviews"), {
      courseCode,
      courseName,
      professor,
      semester,
      difficulty,
      workload,
      teaching,
      overall,
      text: text.slice(0, 500),
      authorId: deviceId,
      createdAt: serverTimestamp(),
      helpfulBy: []
    });

    showToast("Review submitted! Thanks for helping fellow students. 📚");
    closeReviewModal();
    sessionStorage.removeItem(CACHE_KEY);

    // Reset form
    document.getElementById("revCourseCode").value = "";
    document.getElementById("revCourseName").value = "";
    document.getElementById("revProfessor").value = "";
    document.getElementById("revText").value = "";
    ["starDifficulty", "starWorkload", "starTeaching", "starOverall"].forEach(id => {
      document.getElementById(id).dataset.rating = "0";
      document.getElementById(id).querySelectorAll("span").forEach(s => s.classList.remove("filled"));
    });

    await loadReviews();
  } catch (err) {
    console.error("Review submit error:", err);
    showToast("Failed to submit. Please try again.", "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "Submit Review";
  }
};

/* ── HELPFUL TOGGLE ── */
window.toggleHelpful = async function(reviewId) {
  try {
    const ref = doc(db, "reviews", reviewId);
    const review = allReviews.find(r => r.id === reviewId);
    if (!review) return;
    const isHelpful = (review.helpfulBy || []).includes(deviceId);

    await updateDoc(ref, {
      helpfulBy: isHelpful ? arrayRemove(deviceId) : arrayUnion(deviceId)
    });

    // Optimistic update
    if (isHelpful) {
      review.helpfulBy = (review.helpfulBy || []).filter(id => id !== deviceId);
    } else {
      review.helpfulBy = [...(review.helpfulBy || []), deviceId];
    }
    render();
  } catch (_) {
    showToast("Could not update. Try again.", "error");
  }
};

/* ── ADMIN DELETE REVIEW (soft-delete) ── */
window.adminDeleteReview = async function(reviewId) {
  if (!isAdmin) return;
  if (!confirm("Remove this review? It will be hidden from all users.")) return;
  try {
    await updateDoc(doc(db, "reviews", reviewId), { status: "deleted" });
    allReviews = allReviews.filter(r => r.id !== reviewId);
    sessionStorage.removeItem(CACHE_KEY);
    render();
    showToast("Review removed.");
  } catch (_) {
    showToast("Failed to remove review.", "error");
  }
};

/* ── INIT ── */
(async () => {
  // Check if reviews feature is enabled by admin
  const enabled = await loadFeatureToggle("reviewsEnabled", true);
  if (!enabled) {
    document.querySelector(".reviews-page").innerHTML = `
      <div style="text-align:center;padding:80px 20px">
        <div style="font-size:48px;margin-bottom:16px">📚</div>
        <h2 style="color:var(--text);margin-bottom:8px">Course Reviews is currently disabled</h2>
        <p style="color:var(--text3);font-size:14px">The admin has temporarily turned off course reviews. Check back later!</p>
        <a href="/" class="btn-primary" style="display:inline-block;margin-top:16px;text-decoration:none">← Back to Home</a>
      </div>`;
    return;
  }

  isAdmin = await verifyAdminSession();
  loadReviews();
})();
