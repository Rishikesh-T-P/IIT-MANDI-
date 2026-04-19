/* =============================================================
   midnight-gate.js — shared time gate + navbar countdown
   Safe to include on any page. No-ops gracefully if the
   navbar link placeholder isn't present.
   ============================================================= */
(function () {
  "use strict";

  const OPEN_HOUR = 23;   // 23:00
  const CLOSE_HOUR = 1;   // 01:00 next day

  function pad(n) { return String(n).padStart(2, "0"); }

  function midnightState(now) {
    now = now || new Date();
    const h = now.getHours();
    const open = (h >= OPEN_HOUR) || (h < CLOSE_HOUR);

    // sessionDay anchors on the calendar day when the 23:00 window started
    let anchor;
    if (h < CLOSE_HOUR) {
      // past midnight — session started yesterday at 23:00
      anchor = new Date(now.getTime() - 24 * 3600 * 1000);
    } else {
      anchor = now;
    }
    const sessionDay = `${anchor.getFullYear()}-${pad(anchor.getMonth() + 1)}-${pad(anchor.getDate())}`;

    // closesAt — next 01:00
    const closesAt = new Date(now);
    if (h >= OPEN_HOUR) {
      closesAt.setDate(closesAt.getDate() + 1);
      closesAt.setHours(CLOSE_HOUR, 0, 0, 0);
    } else if (h < CLOSE_HOUR) {
      closesAt.setHours(CLOSE_HOUR, 0, 0, 0);
    } else {
      closesAt.setHours(CLOSE_HOUR, 0, 0, 0); // not used when !open
    }

    // opensAt — next 23:00
    const opensAt = new Date(now);
    if (!open) {
      if (h >= CLOSE_HOUR && h < OPEN_HOUR) {
        opensAt.setHours(OPEN_HOUR, 0, 0, 0);
      }
    }

    // Expiry for posts created now = the closesAt time
    const expiresAt = open ? closesAt : null;

    return { open, sessionDay, closesAt, opensAt, expiresAt };
  }

  function fmtRemaining(target, now) {
    let ms = target - (now || new Date());
    if (ms < 0) ms = 0;
    const totalMin = Math.floor(ms / 60000);
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    if (h > 0) return `${h}h ${m}m`;
    if (m > 0) return `${m}m`;
    const s = Math.max(0, Math.floor(ms / 1000));
    return `${s}s`;
  }

  function renderNavbarLink() {
    const link = document.getElementById("navMidnightLink");
    if (!link) return;
    const s = midnightState();
    if (s.open) {
      link.classList.add("open");
      link.classList.remove("closed");
      link.setAttribute("href", "midnight.html");
      link.setAttribute("title", "Midnight Mode — active now");
      link.textContent = `🌙 ${fmtRemaining(s.closesAt)} left`;
    } else {
      link.classList.add("closed");
      link.classList.remove("open");
      link.setAttribute("href", "midnight.html");
      link.setAttribute("title", "Midnight Mode — opens at 23:00 IST");
      link.textContent = `🌙 Opens in ${fmtRemaining(s.opensAt)}`;
    }
  }

  // Public API
  window.MidnightGate = { midnightState, fmtRemaining };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", renderNavbarLink);
  } else {
    renderNavbarLink();
  }
  setInterval(renderNavbarLink, 30 * 1000);
})();
