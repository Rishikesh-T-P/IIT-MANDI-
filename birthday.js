import { getDeviceId, escapeHtml, showToast, loadFeatureToggle, trackFeatureOpen } from "./firebase-config.js";
trackFeatureOpen("birthday");

const myId = getDeviceId();
let birthdayDays = [];
let flatPeople = [];
let activeDayKey = "today";
let wished = new Set(JSON.parse(localStorage.getItem("birthday_wished_v1") || "[]"));

function saveWished() {
  localStorage.setItem("birthday_wished_v1", JSON.stringify([...wished]));
}

async function api(path, init) {
  const resp = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...(init || {})
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || data.ok === false) throw new Error(data.error || `status_${resp.status}`);
  return data;
}

function renderStats() {
  const today = birthdayDays.find(day => day.key === "today");
  const todayCount = today?.people?.length || 0;
  const weekCount = flatPeople.length;
  const visibleWishes = flatPeople.reduce((sum, person) => sum + Number(person.likes || 0), 0);
  const stats = document.getElementById("birthdayStats");
  if (!stats) return;
  stats.innerHTML = `
    <div class="bday-stat"><strong>${todayCount}</strong><span>Today</span></div>
    <div class="bday-stat"><strong>${weekCount}</strong><span>This Week</span></div>
    <div class="bday-stat"><strong>${visibleWishes}</strong><span>Wishes</span></div>
  `;
}

function renderFilters() {
  const side = document.getElementById("birthdaySide");
  const controls = birthdayDays.map(day => {
    const active = day.key === activeDayKey ? "active" : "";
    const count = day.people?.length || 0;
    return `<button class="${active}" onclick="setBirthdayDay('${escapeHtml(day.key)}')">${escapeHtml(day.label)}<span>${count}</span></button>`;
  });
  if (side) side.innerHTML = controls.join("");
}

function renderDailyNote(day, count) {
  const note = document.getElementById("birthdayDailyNote");
  if (!note) return;
  const copy = {
    yesterday: "Missed someone yesterday? You can still wish them here.",
    today: count ? "Today's birthday board is live. Drop a wish and make the campus feel warmer." : "No birthdays today, but tomorrow's list is one tap away.",
    tomorrow: "Tomorrow's birthdays are visible early, so the celebrations can start before midnight.",
    dayAfter: "A quick look at who is celebrating next."
  };
  note.textContent = copy[day?.key] || "Pick a day to see the current birthday window.";
}

function celebrateWish(btn) {
  // Always run the confetti — phones with battery saver auto-enable
  // prefers-reduced-motion, which would otherwise silently skip the
  // celebration that students expect to see when they tap "Wish".
  const rect = btn.getBoundingClientRect();
  const centerX = rect.left + rect.width / 2;
  const centerY = rect.top + rect.height / 2;
  const colors = ["#f59e0b", "#22c55e", "#38bdf8", "#fb7185", "var(--accent)"];

  const burst = document.createElement("div");
  burst.className = "bday-burst-layer";
  burst.style.left = `${centerX}px`;
  burst.style.top = `${centerY}px`;
  burst.innerHTML = Array.from({ length: 12 }, (_, i) => {
    const angle = (Math.PI * 2 * i) / 12;
    const distance = 38 + Math.random() * 20;
    const dx = Math.cos(angle) * distance;
    const dy = Math.sin(angle) * distance;
    return `<span style="--dx:${dx}px;--dy:${dy}px;background:${colors[i % colors.length]}"></span>`;
  }).join("");
  document.body.appendChild(burst);
  setTimeout(() => burst.remove(), 700);

  const layer = document.createElement("div");
  layer.className = "bday-celebrate";
  layer.innerHTML = Array.from({ length: 22 }, (_, i) => {
    const left = 8 + Math.random() * 84;
    const delay = Math.random() * 0.22;
    const color = colors[i % colors.length];
    return `<span style="left:${left}%;animation-delay:${delay}s;background:${color}"></span>`;
  }).join("");
  document.body.appendChild(layer);
  setTimeout(() => layer.remove(), 1500);
}

function personMatches(person, query) {
  if (!query) return true;
  const hay = `${person.name} ${person.roll}`.toLowerCase();
  return hay.includes(query);
}

function render() {
  const query = document.getElementById("birthdaySearch").value.trim().toLowerCase();
  const root = document.getElementById("birthdaySections");
  const day = birthdayDays.find(item => item.key === activeDayKey) || birthdayDays[0];
  if (!day) return;
  const people = day.people.filter(person => personMatches(person, query));
  const cards = people.map((person, index) => {
    const isWished = wished.has(person.wishId);
    const initial = (person.name || "?").trim().charAt(0).toUpperCase() || "?";
    return `
      <article class="bday-card" id="bday-${escapeHtml(person.wishId)}" style="animation-delay:${Math.min(index * 28, 220)}ms">
        <div class="bday-card-head">
          <div class="bday-avatar" aria-hidden="true">${escapeHtml(initial)}</div>
          <div class="bday-name">${escapeHtml(person.name)}</div>
        </div>
        <div class="bday-meta">
          <span class="bday-chip">${escapeHtml(person.roll)}</span>
          <span class="bday-chip ${day.key === "today" ? "today" : ""}">${escapeHtml(person.dayLabel)}</span>
          <span class="bday-chip">${escapeHtml(person.dateLabel)}</span>
        </div>
        <div class="bday-actions">
          <span class="bday-count" id="count-${escapeHtml(person.wishId)}">${Number(person.likes || 0)} wishes</span>
          <button class="bday-wish ${isWished ? "wished" : ""}" id="btn-${escapeHtml(person.wishId)}" onclick="toggleBirthdayWish('${escapeHtml(person.wishId)}')">${isWished ? "Wished" : "Wish"}</button>
        </div>
      </article>`;
  }).join("");
  root.innerHTML = `
    <section class="bday-section">
      <div class="bday-section-head">
        <h2>${escapeHtml(day.label)} Birthdays</h2>
        <span>${escapeHtml(day.dateLabel)} &middot; ${people.length}</span>
      </div>
      <div class="bday-grid">${cards || `<div class="bday-empty">No matching birthdays here.</div>`}</div>
    </section>`;
  renderStats();
  renderFilters();
  renderDailyNote(day, people.length);
}

async function loadBirthdays() {
  const enabled = await loadFeatureToggle("birthdaysEnabled", true);
  if (!enabled) {
    document.getElementById("birthdayPage").innerHTML = `
      <div class="bday-empty">
        <h2 style="color:var(--text);margin:0 0 8px">Campus Birthdays is currently disabled</h2>
        <p>The admin has temporarily turned this feature off.</p>
        <a class="btn-primary" href="/" style="display:inline-block;text-decoration:none;margin-top:12px">Back Home</a>
      </div>`;
    return;
  }
  const data = await api(`/api/birthdays?deviceId=${encodeURIComponent(myId)}`);
  birthdayDays = data.days || [];
  flatPeople = birthdayDays.flatMap(day => day.people || []);
  flatPeople.forEach(person => {
    if (person.wished) wished.add(person.wishId);
  });
  saveWished();
  render();
}

window.setBirthdayDay = function(dayKey) {
  if (!birthdayDays.some(day => day.key === dayKey)) return;
  activeDayKey = dayKey;
  document.getElementById("birthdaySearch").value = "";
  render();
};

window.toggleBirthdayWish = async function(wishId) {
  const person = flatPeople.find(item => item.wishId === wishId);
  if (!person) return;
  const btn = document.getElementById("btn-" + wishId);
  if (btn) btn.disabled = true;
  try {
    const result = await api("/api/birthdays/wish", {
      method: "POST",
      body: JSON.stringify({ deviceId: myId, wishId })
    });
    person.likes = result.likes;
    if (result.wished) wished.add(wishId);
    else wished.delete(wishId);
    saveWished();
    const count = document.getElementById("count-" + wishId);
    if (count) count.textContent = `${result.likes} wishes`;
    if (btn) {
      btn.textContent = result.wished ? "Wished" : "Wish";
      btn.classList.toggle("wished", result.wished);
      btn.classList.add("pop");
      setTimeout(() => btn.classList.remove("pop"), 180);
      if (result.wished) celebrateWish(btn);
    }
    renderStats();
  } catch {
    showToast("Could not update wish. Try again.", "error");
  } finally {
    if (btn) btn.disabled = false;
  }
};

document.getElementById("birthdaySearch")?.addEventListener("input", render);

loadBirthdays().catch(() => {
  document.getElementById("birthdaySections").innerHTML = `<div class="bday-empty">Could not load birthdays. Please try again.</div>`;
});
