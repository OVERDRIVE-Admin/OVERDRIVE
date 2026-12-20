/* OVERDRIVE / Hoop-Blitz — Real-Time Stall App (Firebase Auth + Realtime Database only) */
(() => {
  "use strict";

  const CFG = window.HOOP_BLITZ_CONFIG || {};
  const CURRENCY = CFG.currency || "₹";
  const SNOW_PREF_KEY = "hoop_blitz_snow_enabled";
  const ALERTS_PREF_KEY = "hoop_blitz_alerts_enabled";

  const STATUS_META = {
    in_stock: { label: "In Stock", short: "In Stock" },
    low_stock: { label: "Low Stock", short: "Low Stock" },
    out_of_stock: { label: "Out of Stock", short: "Out of Stock" }
  };

  // How each game records results:
  // - high-score: ranked numeric high scores (Hoop Blitz, Balloon Darts)
  // - winners: successful players with tries, scored-at time, and reward won (10 Sec Stop)
  // - none: no scores or high scores at all (Foosball, Wire Game / ring toss, Bottle Knocker)
  const GAME_MODES = {
    "high-score": { label: "High score table", short: "High score" },
    winners: { label: "Successful players (10 Sec Stop style)", short: "Winner records" },
    none: { label: "No scores — just for fun", short: "No scores" }
  };

  // Fallback for older database records that do not have a `mode` field yet.
  const LEGACY_GAME_MODES = {
    basketball: "high-score",
    foosball: "none",
    "wire-game": "none",
    "10-sec-stop": "winners",
    "balloon-darts": "high-score",
    "bottle-knocker": "none"
  };

  function getGameBadgeHtml(game) {
    if (game.id === "basketball" || game.source === "esp32") {
      return `<svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <rect x="6" y="7" width="36" height="22" rx="6" fill="#fff5e1" stroke="#e54242" stroke-width="2.5"/>
        <circle cx="24" cy="18" r="7" fill="#f06423" stroke="#7d2509" stroke-width="2"/>
        <path d="M16 26h16l-2.5 14h-11L16 26z" fill="none" stroke="#fff5e1" stroke-width="2.2" stroke-linejoin="round"/>
        <rect x="13" y="24" width="22" height="4.5" rx="2.2" fill="#e54242" stroke="#851923" stroke-width="1.3"/>
      </svg>`;
    }
    if (game.id === "foosball") {
      return `<svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <rect x="4" y="10" width="40" height="28" rx="9" fill="#1b9465" stroke="#0c5439" stroke-width="2.5"/>
        <path d="M24 11v26" stroke="#fff5e1" stroke-width="2" opacity="0.8"/>
        <circle cx="24" cy="24" r="6" stroke="#fff5e1" stroke-width="2" opacity="0.8"/>
        <rect x="4" y="18" width="40" height="3" fill="#dce5ee" opacity="0.85"/>
        <circle cx="15" cy="19.5" r="4.5" fill="#e54242" stroke="#851923" stroke-width="1.5"/>
        <circle cx="33" cy="28.5" r="4.5" fill="#f7b733" stroke="#996b08" stroke-width="1.5"/>
        <circle cx="24" cy="24" r="3" fill="#fffaf0"/>
      </svg>`;
    }
    if (game.id === "wire-game") {
      return `<svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <path d="M9 36c0-10 8-8 10-18s11-11 14-2 5 11 6 20" stroke="#2cd5cf" stroke-width="4" stroke-linecap="round"/>
        <circle cx="25" cy="21" r="6.5" stroke="#f7b733" stroke-width="3.2" fill="none"/>
        <path d="M29 26l6 11" stroke="#e54242" stroke-width="4" stroke-linecap="round"/>
        <circle cx="9" cy="36" r="3.5" fill="#fff5e1"/>
        <circle cx="39" cy="36" r="3.5" fill="#fff5e1"/>
      </svg>`;
    }
    if (game.id === "10-sec-stop") {
      return `<svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <rect x="19" y="4" width="10" height="4.5" rx="2" fill="#e0512d"/>
        <path d="M24 8.5v3.5" stroke="#fff5e1" stroke-width="2.6"/>
        <circle cx="24" cy="27" r="15" fill="#131918" stroke="#f4b334" stroke-width="3.2"/>
        <path d="M24 27v-8.5M24 27l6 4" stroke="#e0512d" stroke-width="3" stroke-linecap="round"/>
        <circle cx="24" cy="27" r="2.6" fill="#fff5e1"/>
      </svg>`;
    }
    if (game.id === "balloon-darts") {
      return `<svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <ellipse cx="19" cy="20" rx="11" ry="13" fill="#e54242" stroke="#851923" stroke-width="2.2"/>
        <ellipse cx="15" cy="15" rx="3.2" ry="5" transform="rotate(20 15 15)" fill="#ff9e9e" opacity="0.65"/>
        <path d="M19 33c-2 5 2 7 0 11" stroke="#fff5e1" stroke-width="2" stroke-linecap="round"/>
        <path d="M39 10L29 20" stroke="#2cd5cf" stroke-width="3.2" stroke-linecap="round"/>
        <path d="M35 8l7-2-2 7-5-5z" fill="#f7b733"/>
      </svg>`;
    }
    if (game.id === "bottle-knocker") {
      return `<svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <path d="M12 18h4l1 5v15h-6V23l1-5zM22 14h4l1 5v19h-6V19l1-5zM32 18h4l1 5v15h-6V23l1-5z" fill="#2cd5cf" stroke="#116a67" stroke-width="1.8" stroke-linejoin="round"/>
        <rect x="12" y="13" width="4" height="5" rx="1.2" fill="#fff5e1"/>
        <rect x="22" y="9" width="4" height="5" rx="1.2" fill="#fff5e1"/>
        <rect x="32" y="13" width="4" height="5" rx="1.2" fill="#fff5e1"/>
        <circle cx="31" cy="34" r="7.5" fill="#f7b733" stroke="#996b08" stroke-width="2"/>
      </svg>`;
    }
    return escapeHtml(game.icon || "🎯");
  }

  const state = {
    isFirebase: false,
    connectionState: "connecting", // connecting | live | unconfigured | error
    connectionError: "",
    auth: null,
    db: null,
    user: null,
    games: {},
    menu: {},
    scores: {},
    winners: {},
    adminNotes: {},
    announcement: null,
    filterGame: "all",
    sortMode: "highest",
    activeAdminTab: "menu",
    alertsEnabled: localStorage.getItem(ALERTS_PREF_KEY) === "true",
    swReg: null,
    initialized: false,
    prevStock: {},
    prevBest: {},
    prevAnnouncementTs: 0,
    dismissedAnnouncementTs: 0,
    flashingGames: new Set(),
    lastSyncAt: null
  };

  // ---------- Helpers ----------

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatPrice(amount) {
    const num = Number(amount);
    if (!Number.isFinite(num)) return `${CURRENCY}0`;
    return `${CURRENCY}${Number.isInteger(num) ? num : num.toFixed(2)}`;
  }

  function formatTime(ts) {
    if (!ts) return "Just now";
    const date = new Date(ts);
    if (Number.isNaN(date.getTime())) return "Just now";
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }

  function slugify(str) {
    return String(str || "")
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 32);
  }

  function makeId(prefix = "id") {
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  }

  function hasFirebaseConfigValues() {
    const fb = CFG.firebase;
    return Boolean(
      fb &&
      fb.apiKey &&
      !String(fb.apiKey).startsWith("YOUR_") &&
      fb.databaseURL &&
      !String(fb.databaseURL).includes("YOUR_PROJECT_ID") &&
      fb.projectId &&
      !String(fb.projectId).includes("YOUR_PROJECT_ID")
    );
  }

  function hasValidFirebaseConfig() {
    return hasFirebaseConfigValues() && typeof window.firebase !== "undefined";
  }

  function getAdminAllowlist() {
    return Array.isArray(CFG.adminEmails)
      ? CFG.adminEmails.map((email) => String(email).trim().toLowerCase()).filter(Boolean)
      : [];
  }

  function isAllowedAdminEmail(email) {
    const list = getAdminAllowlist();
    const normalized = String(email || "").trim().toLowerCase();
    return list.length > 0 && list.includes(normalized);
  }

  function isAdminSignedIn() {
    return Boolean(
      state.user &&
      isAllowedAdminEmail(state.user.email) &&
      state.user.emailVerified === true
    );
  }

  function isPendingVerification() {
    return Boolean(
      state.user &&
      isAllowedAdminEmail(state.user.email) &&
      state.user.emailVerified !== true
    );
  }

  function getGameMode(gameOrId) {
    if (typeof gameOrId === "string") {
      const game = state.games[gameOrId];
      if (game && GAME_MODES[game.mode]) return game.mode;
      return LEGACY_GAME_MODES[gameOrId] || "high-score";
    }
    if (gameOrId && GAME_MODES[gameOrId.mode]) return gameOrId.mode;
    if (gameOrId && gameOrId.id) return getGameMode(gameOrId.id);
    return "high-score";
  }

  function getGameModeShort(mode) {
    return (GAME_MODES[mode] && GAME_MODES[mode].short) || "High score";
  }

  function getGameName(gameId) {
    return (state.games[gameId] && state.games[gameId].name) || gameId;
  }

  function formatDateTime(ts) {
    const num = Number(ts);
    if (!num) return "—";
    const date = new Date(num);
    if (Number.isNaN(date.getTime())) return "—";
    const sameYear = date.getFullYear() === new Date().getFullYear();
    return date.toLocaleString([], sameYear
      ? { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }
      : { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
  }

  function toDateTimeLocalValue(ts = Date.now()) {
    const date = new Date(ts);
    const pad = (n) => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  function mapAuthError(err) {
    const code = err && err.code ? err.code : "";
    if (code === "auth/invalid-credential" || code === "auth/wrong-password" || code === "auth/user-not-found" || code === "auth/invalid-email") {
      return "Incorrect email or password. Please try again.";
    }
    if (code === "auth/too-many-requests") {
      return "Too many attempts. Please wait a moment and try again.";
    }
    if (code === "auth/network-request-failed") {
      return "Network error. Check your connection and try again.";
    }
    if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
      return "Sign-in popup was closed before finishing.";
    }
    if (code === "auth/operation-not-allowed") {
      return "This sign-in method is not enabled in Firebase Authentication yet.";
    }
    if (code === "auth/unauthorized-domain") {
      return "This website domain is not authorized in Firebase Authentication settings.";
    }
    return (err && err.message) || "Sign-in failed. Please try again.";
  }

  function getSortedGames(includeInactive = false) {
    return Object.entries(state.games || {})
      .map(([id, g]) => ({ id, ...g }))
      .filter((g) => includeInactive || g.active !== false)
      .sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || String(a.name).localeCompare(String(b.name)));
  }

  function getGamesByMode(mode, includeInactive = false) {
    return getSortedGames(includeInactive).filter((g) => getGameMode(g) === mode);
  }

  function getHighScoreGames(includeInactive = false) {
    return getGamesByMode("high-score", includeInactive);
  }

  function getWinnerGames(includeInactive = false) {
    return getGamesByMode("winners", includeInactive);
  }

  function getFunGames(includeInactive = false) {
    return getGamesByMode("none", includeInactive);
  }

  function getScoringGames(includeInactive = false) {
    return getSortedGames(includeInactive).filter((g) => {
      const mode = getGameMode(g);
      return mode === "high-score" || mode === "winners";
    });
  }

  function getSortedMenu() {
    return Object.entries(state.menu || {})
      .map(([id, item]) => ({ id, ...item }))
      .sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || String(a.name).localeCompare(String(b.name)));
  }

  // High-score entries only. Anything recorded for a no-score or winners-only game is ignored.
  function getScoresArray() {
    return Object.entries(state.scores || {})
      .map(([id, s]) => ({
        id,
        game: s.game || "basketball",
        score: Number(s.score) || 0,
        player: s.isAnonymous ? "Anonymous" : (s.player || "Anonymous"),
        isAnonymous: Boolean(s.isAnonymous || s.player === "Anonymous"),
        source: s.source || "manual",
        timestamp: Number(s.timestamp) || 0
      }))
      .filter((entry) => Boolean(state.games[entry.game]) && getGameMode(entry.game) === "high-score");
  }

  // 10 Sec Stop style successful-player records (name, tries, scored-at time, reward won).
  function getWinnersArray() {
    return Object.entries(state.winners || {})
      .map(([id, w]) => ({
        id,
        game: w.game || "10-sec-stop",
        player: w.isAnonymous ? "Anonymous" : (w.player || "Anonymous"),
        isAnonymous: Boolean(w.isAnonymous || w.player === "Anonymous"),
        tries: Number(w.tries) || 0,
        scoredAt: Number(w.scoredAt) || Number(w.timestamp) || 0,
        reward: String(w.reward || ""),
        timestamp: Number(w.timestamp) || 0
      }))
      .filter((entry) => Boolean(state.games[entry.game]) && getGameMode(entry.game) === "winners");
  }

  function getBestScoreByGame() {
    const best = {};
    for (const entry of getScoresArray()) {
      const current = best[entry.game];
      if (!current || entry.score > current.score || (entry.score === current.score && entry.timestamp > current.timestamp)) {
        best[entry.game] = entry;
      }
    }
    return best;
  }

  function updateSyncBadge() {
    const chip = document.getElementById("sync-status");
    const text = document.getElementById("sync-status-text");
    const modeOut = document.getElementById("admin-mode-readout");
    const syncOut = document.getElementById("admin-sync-readout");
    const notifOut = document.getElementById("admin-notif-readout");

    // Update `sync-status` class smoothly (supports both legacy and Bento classes)
    if (chip && text) {
      chip.classList.remove("live", "connecting", "offline");
      if (state.connectionState === "live") {
        chip.classList.add("live");
        text.textContent = "Live";
      } else if (state.connectionState === "connecting") {
        chip.classList.add("connecting");
        text.textContent = "Connecting...";
      } else if (state.connectionState === "error") {
        chip.classList.add("offline");
        text.textContent = "Offline";
      } else {
        chip.classList.add("offline");
        text.textContent = "Setup needed";
      }
    }
    if (modeOut) {
      if (!state.isFirebase) {
        modeOut.textContent = "Not connected";
      } else if (state.connectionState === "error") {
        modeOut.textContent = "Firebase (connection error)";
      } else if (window.firebase && window.firebase.__localBackend) {
        modeOut.textContent = "Firebase (local backend)";
      } else {
        modeOut.textContent = "Firebase Realtime DB";
      }
    }
    if (syncOut) {
      syncOut.textContent = state.lastSyncAt ? formatTime(state.lastSyncAt) : "Waiting...";
    }
    if (notifOut) {
      notifOut.textContent = "Notification" in window ? Notification.permission : "In-app toast only";
    }
  }

  // ---------- Toast & Browser Notifications ----------

  function showToast(title, message, variant = "gold") {
    const container = document.getElementById("toast-container");
    if (!container) return;

    const toast = document.createElement("div");
    toast.className = `toast toast-${variant}`;
    toast.innerHTML = `<strong>${escapeHtml(title)}</strong><span>${escapeHtml(message)}</span>`;
    container.appendChild(toast);

    if (window.HoopBlitzMotion) {
      window.HoopBlitzMotion.onToastShow(toast);
    }

    window.setTimeout(() => {
      if (window.HoopBlitzMotion) {
        window.HoopBlitzMotion.onToastHide(toast);
      } else {
        toast.remove();
      }
    }, 5200);
  }

  async function triggerNotification(title, body, variant = "gold", tag = "hoop-blitz") {
    showToast(title, body, variant);

    const canPush = "Notification" in window && Notification.permission === "granted" && state.alertsEnabled;
    if (!canPush) return;

    const options = {
      body,
      icon: "./favicon.svg",
      badge: "./favicon.svg",
      tag,
      renotify: true,
      data: { url: "./" }
    };

    try {
      if (state.swReg && typeof state.swReg.showNotification === "function") {
        await state.swReg.showNotification(title, options);
      } else {
        new Notification(title, options);
      }
    } catch {
      // Fallback already shown via in-app toast
    }
  }

  function refreshAlertsButton() {
    const btn = document.getElementById("enable-alerts-btn");
    const label = document.getElementById("enable-alerts-label");
    if (!btn || !label) return;

    const supported = "Notification" in window;
    if (!supported) {
      label.textContent = state.alertsEnabled ? "Alerts Active" : "Enable Live Alerts";
      return;
    }

    if (Notification.permission === "granted" && state.alertsEnabled) {
      label.textContent = "Live Alerts On";
    } else if (Notification.permission === "denied") {
      label.textContent = "In-App Alerts Only";
    } else {
      label.textContent = "Enable Live Alerts";
    }
  }

  async function handleEnableAlerts() {
    state.alertsEnabled = true;
    localStorage.setItem(ALERTS_PREF_KEY, "true");

    if (!("Notification" in window)) {
      showToast("Live alerts ready", "In-app alerts are active while this stall board is open.", "success");
      refreshAlertsButton();
      updateSyncBadge();
      return;
    }

    if (Notification.permission === "granted") {
      await triggerNotification("Live alerts active", "We will ping you for sold-out snacks and new records.", "success", "alerts-on");
      refreshAlertsButton();
      updateSyncBadge();
      return;
    }

    if (Notification.permission === "denied") {
      showToast("Notifications blocked", "In-app banners will still alert you live while this tab stays open.", "gold");
      refreshAlertsButton();
      updateSyncBadge();
      return;
    }

    try {
      const permission = await Notification.requestPermission();
      if (permission === "granted") {
        await triggerNotification("Live alerts enabled", "You will get alerts for sold-out items and new high scores.", "success", "alerts-on");
      } else {
        showToast("In-app alerts active", "You can still watch live banners and toasts on this page.", "gold");
      }
    } catch {
      showToast("In-app alerts active", "Live banners will appear here whenever the stall updates.", "gold");
    }

    refreshAlertsButton();
    updateSyncBadge();
  }

  // ---------- Change Detection for Live Alerts ----------

  function detectAndAlertChanges() {
    const currentBest = getBestScoreByGame();
    const currentStock = {};
    for (const [id, item] of Object.entries(state.menu || {})) {
      currentStock[id] = { status: item.status, name: item.name };
    }
    const annTs = state.announcement && state.announcement.timestamp ? Number(state.announcement.timestamp) : 0;

    if (!state.initialized) {
      state.prevBest = currentBest;
      state.prevStock = currentStock;
      state.prevAnnouncementTs = annTs;
      state.initialized = true;
      return;
    }

    // 1. Out of stock notifications + playful pulse on updated menu cards
    for (const [id, info] of Object.entries(currentStock)) {
      const prev = state.prevStock[id];
      if (!prev || prev.status !== info.status) {
        if (window.HoopBlitzMotion && window.HoopBlitzMotion.onStockChange) {
          window.requestAnimationFrame(() => window.HoopBlitzMotion.onStockChange(id));
        }
      }
      if (info.status === "out_of_stock" && (!prev || prev.status !== "out_of_stock")) {
        triggerNotification(
          `${info.name} — Out of Stock`,
          `${info.name} is officially out of stock!`,
          "danger",
          `stock-${id}`
        );
      }
    }

    // 2. New High Score detection
    for (const [gameId, record] of Object.entries(currentBest)) {
      const prev = state.prevBest[gameId];
      if (!prev || record.score > prev.score) {
        const gameName = (state.games[gameId] && state.games[gameId].name) || gameId;
        const msg = `${gameName}: ${record.score} pts by ${record.player}`;
        showHighScoreBanner(msg);
        flashGameCard(gameId);
        triggerNotification("New High Score!", msg, "gold", `record-${gameId}`);
      }
    }

    // 3. Admin announcement
    if (annTs > state.prevAnnouncementTs && state.announcement && state.announcement.message) {
      triggerNotification("Stall Announcement", state.announcement.message, "danger", "announcement");
    }

    state.prevBest = currentBest;
    state.prevStock = currentStock;
    state.prevAnnouncementTs = annTs;
  }

  function showHighScoreBanner(text) {
    const banner = document.getElementById("highscore-banner");
    const textEl = document.getElementById("highscore-banner-text");
    if (!banner || !textEl) return;
    textEl.textContent = text;
    banner.classList.remove("hidden");
    if (window.HoopBlitzMotion) {
      window.HoopBlitzMotion.onBannerShow(banner);
    }
  }

  function flashGameCard(gameId) {
    state.flashingGames.add(gameId);
    renderHighScores();
    if (window.HoopBlitzMotion) {
      window.HoopBlitzMotion.onNewHighScore(gameId);
    }
    window.setTimeout(() => {
      state.flashingGames.delete(gameId);
      const card = document.querySelector(`[data-game-card="${CSS.escape(gameId)}"]`);
      if (card) card.classList.remove("new-record-flash");
    }, 3000);
  }

  // ---------- Rendering ----------

  function renderAnnouncement() {
    const banner = document.getElementById("announcement-banner");
    const textEl = document.getElementById("announcement-banner-text");
    if (!banner || !textEl) return;

    const ann = state.announcement;
    if (!ann || !ann.message || Number(ann.timestamp) === state.dismissedAnnouncementTs) {
      banner.classList.add("hidden");
      return;
    }

    textEl.textContent = ann.message;
    banner.classList.remove("hidden");
  }

  function getFoodSvg(item) {
    const name = String(item.name || "").toLowerCase();
    if (name.includes("maggi") || name.includes("noodle")) {
      return `<svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <path d="M18 11c0-3 3-3 3-6M25 11c0-3 3-3 3-6M32 11c0-3 2-2 2-5" stroke="#d97706" stroke-width="2.4" stroke-linecap="round"/>
        <path d="M10 18h28l-4 22H14L10 18z" fill="#e54242" stroke="#8a1c1c" stroke-width="2.2" stroke-linejoin="round"/>
        <rect x="8" y="15" width="32" height="5" rx="2.5" fill="#f7b733" stroke="#996b08" stroke-width="1.8"/>
        <rect x="15" y="25" width="18" height="9" rx="3" fill="#fff5e1"/>
        <path d="M18 29h12" stroke="#e54242" stroke-width="2.4" stroke-linecap="round"/>
      </svg>`;
    }
    if (name.includes("parle") || name.includes("roll") || name.includes("choco")) {
      if (name.includes("muffin") || name.includes("lava") || name.includes("cake")) {
        return `<svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
          <path d="M12 24h24l-3 16H15l-3-16z" fill="#e54242" stroke="#8a1c1c" stroke-width="2.2" stroke-linejoin="round"/>
          <path d="M19 25v14M29 25v14" stroke="#fff5e1" stroke-width="2" opacity="0.6"/>
          <path d="M9 24c0-7 6.5-12 15-12s15 5 15 12H9z" fill="#5c3317" stroke="#361c0b" stroke-width="2.2"/>
          <path d="M18 16c2 3 4 4 6 3 2 2 5 1 6-2" stroke="#9e5a2b" stroke-width="2.2" stroke-linecap="round"/>
          <circle cx="24" cy="11" r="3" fill="#f7b733"/>
        </svg>`;
      }
      return `<svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <rect x="8" y="18" width="32" height="17" rx="8.5" fill="#d99345" stroke="#7d4a16" stroke-width="2.2"/>
        <ellipse cx="15" cy="26.5" rx="5.5" ry="7.2" fill="#542b12" stroke="#361a09" stroke-width="1.8"/>
        <path d="M24 19v15M31 19v15" stroke="#9c5d1d" stroke-width="2" stroke-linecap="round"/>
        <circle cx="15" cy="24" r="1.4" fill="#b87642"/>
      </svg>`;
    }
    if (name.includes("combo") || name.includes("pass")) {
      return `<svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <path d="M6 16a3 3 0 0 1 3-3h30a3 3 0 0 1 3 3v4a4 4 0 0 0 0 8v4a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3v-4a4 4 0 0 0 0-8v-4z" fill="#f7b733" stroke="#996b08" stroke-width="2.2"/>
        <path d="M29 14v20" stroke="#996b08" stroke-width="2" stroke-dasharray="3 3"/>
        <text x="17.5" y="29" text-anchor="middle" fill="#231812" font-size="13" font-weight="800">★</text>
      </svg>`;
    }
    return `<svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <circle cx="24" cy="24" r="16" fill="#2cd5cf" stroke="#116a67" stroke-width="2.2"/>
      <path d="M18 20h12M16 26h16M20 32h8" stroke="#fff5e1" stroke-width="2.5" stroke-linecap="round"/>
    </svg>`;
  }

  const POSTER_SHIELDS = {
    basketball: "./assets/game-hoop.webp",
    foosball: "./assets/game-foosball.webp",
    "wire-game": "./assets/game-wire.webp",
    "10-sec-stop": "./assets/game-10sec.webp",
    "balloon-darts": "./assets/game-darts.webp",
    "bottle-knocker": "./assets/game-bottles.webp"
  };

  function renderShieldArt(game) {
    const src = POSTER_SHIELDS[game.id];
    if (src) {
      return `<img src="${src}" alt="${escapeHtml(game.name)}" class="shield-art" width="280" height="390" loading="lazy" decoding="async">`;
    }
    return `<div class="shield-fallback" aria-hidden="true">${escapeHtml(game.icon || "🎯")}<span>${escapeHtml(game.name)}</span></div>`;
  }

  function getBoardNotice() {
    if (state.connectionState === "unconfigured") {
      return "Live scores are not connected yet. Add your Firebase project keys in config.js (see SETUP.md).";
    }
    if (state.connectionState === "error") {
      return state.connectionError || "Could not load live data from Firebase. Check config.js and your connection.";
    }
    return "";
  }

  function renderHighScores() {
    const grid = document.getElementById("highscore-grid");
    const best = getBestScoreByGame();

    const heroScoreEl = document.getElementById("hero-live-score");
    const heroHolderEl = document.getElementById("hero-live-holder");
    const bballRecord = best.basketball;
    if (heroScoreEl) {
      const prevNum = Number(heroScoreEl.textContent);
      const nextNum = bballRecord ? bballRecord.score : null;
      if (nextNum !== null && window.HoopBlitzMotion && Number.isFinite(prevNum) && nextNum > prevNum) {
        window.HoopBlitzMotion.animateNumber(heroScoreEl, prevNum, nextNum, 0.65);
      } else {
        heroScoreEl.textContent = nextNum !== null ? String(nextNum) : "—";
      }
    }
    if (heroHolderEl) {
      heroHolderEl.textContent = bballRecord ? bballRecord.player : "Waiting";
    }

    if (!grid) return;

    if (state.connectionState !== "live") {
      const notice = getBoardNotice() || "Connecting to the live board...";
      grid.innerHTML = `<p class="empty-state">${escapeHtml(notice)}</p>`;
      return;
    }

    const games = getHighScoreGames(false);
    if (!games.length) {
      grid.innerHTML = `<p class="empty-state">No high-score games are active right now.</p>`;
      return;
    }

    grid.innerHTML = games
      .map((game) => {
        const rec = best[game.id];
        const isEsp = game.source === "esp32";
        const flashing = state.flashingGames.has(game.id) ? " new-record-flash" : "";
        const scoreVal = rec ? rec.score : "—";
        const holder = rec ? escapeHtml(rec.player) : "Unclaimed";

        return `
          <article class="shield-card${isEsp ? " is-live" : ""}${flashing}" data-game-card="${escapeHtml(game.id)}" role="button" tabindex="0" aria-label="View ${escapeHtml(game.name)} scores on leaderboard">
            ${isEsp ? `<span class="live-tag"><i aria-hidden="true"></i>Live</span>` : ""}
            ${renderShieldArt(game)}
            <div class="shield-score-bar">
              <span class="shield-score">${scoreVal}</span>
              <span class="shield-holder">${holder}</span>
            </div>
            <span class="shield-hint">Tap to filter board</span>
          </article>
        `;
      })
      .join("");
  }

  function renderWinnersPanel() {
    const panel = document.getElementById("winners-panel");
    if (!panel) return;

    const games = state.connectionState === "live" ? getWinnerGames(false) : [];
    if (!games.length) {
      panel.classList.add("hidden");
      panel.innerHTML = "";
      return;
    }

    const winners = getWinnersArray();
    panel.classList.remove("hidden");
    panel.innerHTML = games
      .map((game) => {
        const rows = winners
          .filter((w) => w.game === game.id)
          .sort((a, b) => b.scoredAt - a.scoredAt || b.timestamp - a.timestamp);
        const countLabel = `${rows.length} ${rows.length === 1 ? "winner" : "winners"}`;
        const listHtml = rows.length
          ? `<ol class="winners-list">${rows
              .map((row, idx) => {
                const nameHtml = row.isAnonymous
                  ? `<span class="anon-label">Anonymous</span>`
                  : escapeHtml(row.player);
                return `
                  <li class="winner-row">
                    <span class="winner-rank" aria-hidden="true">${idx + 1}</span>
                    <div class="winner-main">
                      <strong class="winner-name">${nameHtml}</strong>
                      <span class="winner-tries">${row.tries} ${row.tries === 1 ? "try" : "tries"}</span>
                    </div>
                    <div class="winner-facts">
                      <span class="winner-fact"><span class="fact-label">Scored at</span><span class="fact-value">${escapeHtml(formatDateTime(row.scoredAt))}</span></span>
                      <span class="winner-fact"><span class="fact-label">Reward won</span><span class="fact-value reward">${escapeHtml(row.reward || "—")}</span></span>
                    </div>
                  </li>
                `;
              })
              .join("")}</ol>`
          : `<p class="winners-empty">No successful players recorded yet — be the first to get on the list!</p>`;

        return `
          <div class="winners-board" data-winners-game="${escapeHtml(game.id)}">
            <div class="winners-head">
              <div class="winners-shield">${renderShieldArt(game)}</div>
              <div class="winners-title-group">
                <span class="winners-kicker"><i data-lucide="medal" aria-hidden="true"></i> Winner records</span>
                <h3>${escapeHtml(game.name)} — Successful Players</h3>
                <p>${escapeHtml(game.tagline || "")}</p>
                <span class="winners-count">${countLabel}</span>
              </div>
            </div>
            ${listHtml}
          </div>
        `;
      })
      .join("");
  }

  function renderFunGamesPanel() {
    const panel = document.getElementById("fun-games-panel");
    if (!panel) return;

    const games = state.connectionState === "live" ? getFunGames(false) : [];
    if (!games.length) {
      panel.classList.add("hidden");
      panel.innerHTML = "";
      return;
    }

    const names = games.map((g) => g.name).join(", ");
    panel.classList.remove("hidden");
    panel.innerHTML = `
      <div class="fun-games-head">
        <h3>Just for Fun</h3>
        <p>${escapeHtml(names)} — no scores kept, just bragging rights.</p>
      </div>
      <div class="fun-games-grid">
        ${games
          .map(
            (game) => `
              <article class="fun-game-card" data-fun-game="${escapeHtml(game.id)}">
                <span class="no-score-pill">No scores kept</span>
                ${renderShieldArt(game)}
                <h4>${escapeHtml(game.name)}</h4>
                ${game.tagline ? `<p>${escapeHtml(game.tagline)}</p>` : ""}
              </article>
            `
          )
          .join("")}
      </div>
    `;
  }

  function renderMenu() {
    const grid = document.getElementById("menu-grid");
    const summary = document.getElementById("menu-summary");
    if (!grid) return;

    const items = getSortedMenu();
    const outCount = items.filter((i) => i.status === "out_of_stock").length;
    if (summary) {
      if (state.connectionState !== "live") {
        summary.textContent = state.connectionState === "error" ? "Offline" : "Not connected";
      } else {
        summary.textContent = outCount > 0
          ? `${items.length - outCount} available · ${outCount} out of stock`
          : `${items.length} items ready`;
      }
    }

    if (!items.length) {
      const emptyText = state.connectionState === "live"
        ? "Menu items will show up here shortly."
        : (getBoardNotice() || "Connecting to the live board...");
      grid.innerHTML = `<p class="empty-state">${escapeHtml(emptyText)}</p>`;
      return;
    }

    grid.innerHTML = items
      .map((item) => {
        const status = STATUS_META[item.status] ? item.status : "in_stock";
        const isOut = status === "out_of_stock";
        const title = isOut
          ? `${escapeHtml(item.name)} — Out of Stock`
          : escapeHtml(item.name);

        return `
          <article class="menu-row${isOut ? " is-out" : ""}" data-menu-card="${escapeHtml(item.id)}">
            <div class="menu-row-main">
              <h3>${title}</h3>
              <span class="menu-dots" aria-hidden="true"></span>
            </div>
            ${item.description ? `<p class="menu-desc">${escapeHtml(item.description)}</p>` : ""}
            <div class="menu-row-right">
              <span class="menu-price">${escapeHtml(formatPrice(item.price))}</span>
              <span class="stock-badge stock-${status}">${isOut ? "Sold Out" : escapeHtml(STATUS_META[status].label)}</span>
            </div>
          </article>
        `;
      })
      .join("");
  }

  function positionSegThumb(group, immediate = false) {
    if (!group) return;
    const active = group.querySelector(".seg-btn.active");
    if (!active) return;

    if (window.HoopBlitzMotion && window.HoopBlitzMotion.slideSegThumb) {
      window.HoopBlitzMotion.slideSegThumb(group, active, immediate);
      return;
    }

    // Lightweight CSS fallback before Motion module finishes loading
    let thumb = group.querySelector(":scope > .seg-thumb");
    if (!thumb) {
      thumb = document.createElement("span");
      thumb.className = "seg-thumb";
      thumb.setAttribute("aria-hidden", "true");
      group.prepend(thumb);
    }
    group.classList.add("has-thumb");
    if (!active.offsetWidth || !active.offsetHeight) return;
    thumb.style.width = `${active.offsetWidth}px`;
    thumb.style.height = `${active.offsetHeight}px`;
    thumb.style.transform = `translate3d(${active.offsetLeft}px, ${active.offsetTop}px, 0)`;
  }

  function renderGameFilters() {
    const group = document.getElementById("game-filter-group");
    if (!group) return;

    // Only high-score games get leaderboard filters. No-score and winner-only games never appear here.
    const games = getHighScoreGames(false);
    if (state.filterGame !== "all" && !games.some((g) => g.id === state.filterGame)) {
      state.filterGame = "all";
    }

    const tabs = [{ id: "all", name: "All games" }, ...games];
    const buttonsKey = tabs.map((t) => `${t.id}:${t.name}`).join("|");

    // Preserve buttons & sliding thumb when only active selection changed
    if (group.dataset.buttonsKey !== buttonsKey) {
      group.dataset.buttonsKey = buttonsKey;
      group.innerHTML = `<span class="seg-thumb" aria-hidden="true"></span>` + tabs
        .map(
          (t) => `
            <button
              type="button"
              class="seg-btn${state.filterGame === t.id ? " active" : ""}"
              role="tab"
              aria-selected="${state.filterGame === t.id}"
              data-filter-game="${escapeHtml(t.id)}"
            >${escapeHtml(t.name)}</button>
          `
        )
        .join("");
      group.classList.add("has-thumb");
      positionSegThumb(group, true);
      return;
    }

    group.querySelectorAll("[data-filter-game]").forEach((btn) => {
      const isActive = btn.dataset.filterGame === state.filterGame;
      btn.classList.toggle("active", isActive);
      btn.setAttribute("aria-selected", String(isActive));
    });
    positionSegThumb(group, false);
  }

  function renderLeaderboard() {
    const tbody = document.getElementById("leaderboard-body");
    const empty = document.getElementById("leaderboard-empty");
    const podium = document.getElementById("podium-stage");
    if (!tbody || !empty) return;

    let rows = getScoresArray();
    if (state.filterGame !== "all") {
      rows = rows.filter((r) => r.game === state.filterGame);
    }

    if (state.sortMode === "newest") {
      rows.sort((a, b) => b.timestamp - a.timestamp);
    } else {
      rows.sort((a, b) => b.score - a.score || b.timestamp - a.timestamp);
    }

    // Stepped 3D Toybox Podium for Top 3 when sorted highest-first
    if (podium) {
      if (state.sortMode === "highest" && rows.length >= 3) {
        const order = [
          { rank: 2, row: rows[1] },
          { rank: 1, row: rows[0] },
          { rank: 3, row: rows[2] }
        ];
        podium.innerHTML = order
          .map(({ rank, row }) => {
            const gameName = (state.games[row.game] && state.games[row.game].name) || row.game;
            const crown = rank === 1 ? `<span class="podium-crown" aria-hidden="true"><i data-lucide="crown"></i></span>` : "";
            return `
              <div class="podium-col podium-${rank}">
                ${crown}
                <span class="podium-name">${escapeHtml(row.player)}</span>
                <span class="podium-game">${escapeHtml(gameName)}</span>
                <div class="podium-block">
                  <span class="podium-score">${row.score}</span>
                  <span class="podium-rank">#${rank}</span>
                </div>
              </div>
            `;
          })
          .join("");
        podium.classList.remove("hidden");
      } else {
        podium.classList.add("hidden");
      }
    }

    if (!rows.length) {
      tbody.innerHTML = "";
      if (state.connectionState !== "live") {
        empty.textContent = getBoardNotice() || "Connecting to the live board...";
      } else if (state.filterGame !== "all") {
        empty.textContent = `No scores yet for ${getGameName(state.filterGame)}.`;
      } else {
        empty.textContent = "No high scores yet.";
      }
      empty.classList.remove("hidden");
      return;
    }

    empty.classList.add("hidden");
    tbody.innerHTML = rows
      .map((row, idx) => {
        const rank = idx + 1;
        const rankClass = state.sortMode === "highest" && rank <= 3 ? ` rank-${rank}` : "";
        const gameName = (state.games[row.game] && state.games[row.game].name) || row.game;
        const playerHtml = row.isAnonymous
          ? `<span class="anon-label">Anonymous</span>`
          : escapeHtml(row.player);

        return `
          <tr>
            <td><span class="rank-pill${rankClass}">${rank}</span></td>
            <td>${playerHtml}</td>
            <td>${escapeHtml(gameName)}<span class="mobile-time">${escapeHtml(formatTime(row.timestamp))}</span></td>
            <td class="num-col score-cell">${row.score}</td>
            <td class="time-col">${escapeHtml(formatTime(row.timestamp))}</td>
          </tr>
        `;
      })
      .join("");
  }

  function renderAdminViews() {
    const loginView = document.getElementById("admin-login-view");
    const dashView = document.getElementById("admin-dashboard-view");
    const statusText = document.getElementById("admin-auth-status");
    const loginForm = document.getElementById("admin-login-form");
    const googleBtn = document.getElementById("google-login-btn");
    const setupNotice = document.getElementById("firebase-setup-notice");
    const verifyBox = document.getElementById("verify-email-box");
    const verifyText = document.getElementById("verify-email-text");
    const emailInput = document.getElementById("login-email");
    const passInput = document.getElementById("login-password");
    const submitBtn = document.getElementById("login-submit-btn");

    if (!loginView || !dashView) return;

    const configured = state.isFirebase;
    const pendingVerify = configured && isPendingVerification();

    if (!isAdminSignedIn()) {
      loginView.classList.remove("hidden");
      dashView.classList.add("hidden");

      if (setupNotice) setupNotice.classList.toggle("hidden", configured);
      if (verifyBox) verifyBox.classList.toggle("hidden", !pendingVerify);
      if (loginForm) loginForm.classList.toggle("hidden", pendingVerify);
      if (googleBtn) googleBtn.classList.toggle("hidden", !configured || !CFG.enableGoogleSignIn || pendingVerify);
      if (emailInput) emailInput.disabled = !configured;
      if (passInput) passInput.disabled = !configured;
      if (submitBtn) submitBtn.disabled = !configured;
      if (googleBtn) googleBtn.disabled = !configured;

      if (statusText) {
        if (!configured) {
          statusText.textContent = "Connect Firebase in config.js to enable Stall Admin.";
        } else if (pendingVerify) {
          statusText.textContent = "Verify your admin email to unlock the dashboard.";
        } else {
          statusText.textContent = "Protected by Firebase Authentication & Security Rules.";
        }
      }
      if (pendingVerify && verifyText && state.user) {
        verifyText.textContent = `We sent a verification link to ${state.user.email}. Open that link, then sign out and sign in again to unlock Stall Admin.`;
      }
      return;
    }

    loginView.classList.add("hidden");
    dashView.classList.remove("hidden");
    const adminTabs = dashView.querySelector(".admin-tabs");
    if (adminTabs) window.requestAnimationFrame(() => positionSegThumb(adminTabs, true));
    if (statusText) statusText.textContent = `Signed in as ${state.user.email || "Admin"}`;

    renderAdminMenu();
    renderAdminScores();
    renderAdminGames();
    updateSyncBadge();
  }

  function renderAdminMenu() {
    const list = document.getElementById("admin-menu-list");
    if (!list) return;

    const items = getSortedMenu();
    if (!items.length) {
      list.innerHTML = `<p class="empty-state">No menu items yet. Add one below.</p>`;
      return;
    }

    list.innerHTML = items
      .map((item) => {
        const current = STATUS_META[item.status] ? item.status : "in_stock";
        return `
          <div class="admin-row" data-menu-id="${escapeHtml(item.id)}">
            <div class="admin-row-head">
              <div>
                <div class="admin-row-title">${escapeHtml(item.name)}</div>
                <div class="admin-row-meta">${escapeHtml(item.description || "No description")}</div>
              </div>
              <div class="price-inline">
                <span>${escapeHtml(CURRENCY)}</span>
                <input type="number" class="clay-input" min="0" max="10000" step="1" value="${escapeHtml(item.price)}" data-price-input="${escapeHtml(item.id)}" aria-label="Price for ${escapeHtml(item.name)}">
                <button type="button" class="toy-btn toy-gold toy-sm" data-save-price="${escapeHtml(item.id)}">Save</button>
              </div>
            </div>
            <div class="admin-row-controls">
              <div class="stock-toggle-group" role="group" aria-label="Stock status for ${escapeHtml(item.name)}">
                ${["in_stock", "low_stock", "out_of_stock"]
                  .map(
                    (key) => `
                      <button
                        type="button"
                        class="stock-tap${current === key ? ` active-${key}` : ""}"
                        data-set-stock="${escapeHtml(item.id)}"
                        data-status="${key}"
                      >${STATUS_META[key].short}</button>
                    `
                  )
                  .join("")}
              </div>
              <button type="button" class="toy-btn toy-surface toy-sm" data-delete-menu="${escapeHtml(item.id)}">Delete</button>
            </div>
          </div>
        `;
      })
      .join("");
  }

  function renderAdminScores() {
    const select = document.getElementById("score-game-input");
    const list = document.getElementById("admin-scores-list");
    const games = getScoringGames(true);

    if (select) {
      const prevVal = select.value;
      select.innerHTML = games.length
        ? games
            .map((g) => `<option value="${escapeHtml(g.id)}">${escapeHtml(g.name)} — ${escapeHtml(getGameModeShort(getGameMode(g)))}</option>`)
            .join("")
        : `<option value="">No score-enabled games</option>`;
      if (prevVal && games.some((g) => g.id === prevVal)) {
        select.value = prevVal;
      } else if (games.length) {
        select.value = games[0].id;
      }
      syncScoreFormFields();
    }

    if (!list) return;

    const scoreRows = getScoresArray().map((row) => ({ kind: "score", row, sortTs: row.timestamp }));
    const winnerRows = getWinnersArray().map((row) => ({ kind: "winner", row, sortTs: row.timestamp || row.scoredAt }));
    const rows = [...scoreRows, ...winnerRows].sort((a, b) => b.sortTs - a.sortTs);

    if (!rows.length) {
      list.innerHTML = `<p class="empty-state">No high scores or winner records yet.</p>`;
      return;
    }

    list.innerHTML = rows
      .map(({ kind, row }) => {
        const gameName = getGameName(row.game);
        const privateNote = state.adminNotes && state.adminNotes[row.id];
        const noteText = privateNote ? ` (Private note: ${privateNote})` : "";

        if (kind === "winner") {
          return `
            <div class="admin-row">
              <div class="admin-row-head">
                <div>
                  <div class="admin-row-title">${escapeHtml(row.player)} · ${row.tries} ${row.tries === 1 ? "try" : "tries"}</div>
                  <div class="admin-row-meta"><span class="entry-tag is-winner">Winner record</span>${escapeHtml(gameName)} · Scored at ${escapeHtml(formatDateTime(row.scoredAt))} · Reward won: ${escapeHtml(row.reward)}${escapeHtml(noteText)}</div>
                </div>
                <div class="row-actions">
                  <button type="button" class="toy-btn toy-surface toy-sm" data-edit-winner="${escapeHtml(row.id)}">Edit</button>
                  <button type="button" class="toy-btn toy-crimson toy-sm" data-delete-winner="${escapeHtml(row.id)}">Delete</button>
                </div>
              </div>
            </div>
          `;
        }

        return `
          <div class="admin-row">
            <div class="admin-row-head">
              <div>
                <div class="admin-row-title">${escapeHtml(row.player)} · ${row.score} pts</div>
                <div class="admin-row-meta"><span class="entry-tag">High score</span>${escapeHtml(gameName)} · ${escapeHtml(formatTime(row.timestamp))}${escapeHtml(noteText)}</div>
              </div>
              <div class="row-actions">
                <button type="button" class="toy-btn toy-surface toy-sm" data-edit-score="${escapeHtml(row.id)}">Edit</button>
                <button type="button" class="toy-btn toy-crimson toy-sm" data-delete-score="${escapeHtml(row.id)}">Delete</button>
              </div>
            </div>
          </div>
        `;
      })
      .join("");
  }

  function renderAdminGames() {
    const list = document.getElementById("admin-games-list");
    if (!list) return;

    const games = getSortedGames(true);
    if (!games.length) {
      list.innerHTML = `<p class="empty-state">No games loaded yet. Import database.seed.json into Realtime Database (see SETUP.md).</p>`;
      return;
    }

    list.innerHTML = games
      .map((g) => {
        const mode = getGameMode(g);
        const modeClass = mode === "winners" ? " is-winner" : mode === "none" ? " is-fun" : "";
        const modeLabel = mode === "high-score"
          ? "High score table"
          : mode === "winners"
            ? "Winner records: tries, scored at, reward won"
            : "No scores or high scores";
        return `
          <div class="admin-row">
            <div class="admin-row-head">
              <div>
                <div class="admin-row-title">${escapeHtml(g.icon || "🎮")} ${escapeHtml(g.name)}</div>
                <div class="admin-row-meta"><span class="entry-tag${modeClass}">${escapeHtml(getGameModeShort(mode))}</span>ID: ${escapeHtml(g.id)} · ${g.source === "esp32" ? "ESP32 Auto" : "Manual"} · ${g.active === false ? "Hidden" : "Visible"}</div>
                <div class="admin-row-meta">${escapeHtml(modeLabel)}</div>
              </div>
              <div class="row-actions">
                <button type="button" class="toy-btn toy-surface toy-sm" data-toggle-game="${escapeHtml(g.id)}">
                  ${g.active === false ? "Show" : "Hide"}
                </button>
                <button type="button" class="toy-btn toy-crimson toy-sm" data-delete-game="${escapeHtml(g.id)}">Remove</button>
              </div>
            </div>
          </div>
        `;
      })
      .join("");
  }

  function renderAll() {
    renderAnnouncement();
    renderHighScores();
    renderWinnersPanel();
    renderFunGamesPanel();
    renderMenu();
    renderGameFilters();
    renderLeaderboard();
    renderAdminViews();
    updateSyncBadge();
    const gamesCount = document.getElementById("stat-games-count");
    const menuCount = document.getElementById("stat-menu-count");
    if (gamesCount) gamesCount.textContent = state.connectionState === "live" ? String(getSortedGames(false).length) : "—";
    if (menuCount) menuCount.textContent = state.connectionState === "live" ? String(getSortedMenu().length) : "—";
    if (window.HoopBlitzMotion && window.HoopBlitzMotion.bindDynamicSprings) {
      window.HoopBlitzMotion.bindDynamicSprings();
    }
  }

  // ---------- Data Layer (Firebase Realtime Database only) ----------

  function applySnapshot(data) {
    state.games = data.games || {};
    state.menu = data.menu || {};
    state.scores = data.scores || {};
    state.winners = data.winners || {};
    state.announcement = data.announcement || null;
    state.lastSyncAt = Date.now();
    if (state.isFirebase) state.connectionState = "live";
    detectAndAlertChanges();
    renderAll();
  }

  function handleFirebaseReadError(err) {
    state.connectionState = "error";
    state.connectionError = err && err.message
      ? `Could not load live data from Firebase: ${err.message}`
      : "Could not load live data from Firebase. Check config.js, database rules, and your connection.";
    renderAll();
  }

  function initUnconfiguredState(reason = "") {
    state.isFirebase = false;
    state.connectionState = reason ? "error" : "unconfigured";
    state.connectionError = reason;
    state.games = {};
    state.menu = {};
    state.scores = {};
    state.winners = {};
    state.adminNotes = {};
    state.announcement = null;
    state.lastSyncAt = null;
    state.initialized = false;
    renderAll();
  }

  function initFirebaseBackend() {
    state.isFirebase = true;
    state.connectionState = "connecting";
    state.connectionError = "";

    try {
      if (!firebase.apps || !firebase.apps.length) {
        firebase.initializeApp(CFG.firebase);
      }
      state.auth = firebase.auth();
      state.db = firebase.database();
    } catch (err) {
      state.isFirebase = false;
      state.connectionState = "error";
      state.connectionError = `Firebase failed to initialize: ${(err && err.message) || "check config.js"}`;
      renderAll();
      return;
    }

    renderAll();

    const latest = { games: {}, menu: {}, scores: {}, winners: {}, announcement: null };
    const loaded = { games: false, menu: false, scores: false, winners: false, announcement: false };

    const pushIfReady = () => {
      if (loaded.games && loaded.menu && loaded.scores && loaded.winners && loaded.announcement) {
        applySnapshot(latest);
      }
    };

    const listen = (path, key) => {
      state.db.ref(path).on(
        "value",
        (snap) => {
          latest[key] = key === "announcement" ? (snap.val() || null) : (snap.val() || {});
          loaded[key] = true;
          pushIfReady();
        },
        handleFirebaseReadError
      );
    };

    listen("games", "games");
    listen("menu", "menu");
    listen("scores", "scores");
    listen("winners", "winners");
    listen("announcement", "announcement");

    let notesRef = null;
    state.auth.onAuthStateChanged(async (user) => {
      const errEl = document.getElementById("login-error");

      // Block non-allowlisted accounts (e.g. an unlisted Google sign-in) from the dashboard.
      if (user && !isAllowedAdminEmail(user.email)) {
        state.user = null;
        if (errEl) {
          errEl.textContent = "This email is not authorized for Stall Admin access.";
          errEl.classList.remove("hidden");
        }
        try {
          await state.auth.signOut();
        } catch {
          // Ignore sign-out errors; dashboard stays locked either way.
        }
        renderAdminViews();
        return;
      }

      if (notesRef) {
        notesRef.off();
        notesRef = null;
      }

      // Allowed but unverified accounts stay on the login sheet with a resend option.
      if (user && user.emailVerified !== true) {
        state.user = user;
        state.adminNotes = {};
        renderAdminViews();
        return;
      }

      state.user = user || null;
      if (user) {
        if (errEl) errEl.classList.add("hidden");
        notesRef = state.db.ref("adminNotes");
        notesRef.on(
          "value",
          (snap) => {
            state.adminNotes = snap.val() || {};
            renderAdminScores();
          },
          () => {
            state.adminNotes = {};
          }
        );
      } else {
        state.adminNotes = {};
      }
      renderAdminViews();
    });
  }

  // ---------- CRUD Mutations (Firebase only) ----------

  async function updateMenuStatus(itemId, status) {
    await state.db.ref(`menu/${itemId}/status`).set(status);
  }

  async function updateMenuPrice(itemId, price) {
    await state.db.ref(`menu/${itemId}/price`).set(price);
  }

  async function addMenuItem(payload) {
    const id = slugify(payload.name) || makeId("item");
    await state.db.ref(`menu/${id}`).set(payload);
  }

  async function deleteMenuItem(itemId) {
    await state.db.ref(`menu/${itemId}`).remove();
  }

  async function saveScoreEntry(editId, scorePayload, privateNote) {
    const id = editId || makeId("s");
    await state.db.ref(`scores/${id}`).set(scorePayload);
    if (scorePayload.isAnonymous && privateNote) {
      await state.db.ref(`adminNotes/${id}`).set(privateNote);
    } else {
      await state.db.ref(`adminNotes/${id}`).remove();
    }
  }

  async function deleteScoreEntry(scoreId) {
    await state.db.ref(`scores/${scoreId}`).remove();
    await state.db.ref(`adminNotes/${scoreId}`).remove();
  }

  async function saveWinnerEntry(editId, winnerPayload, privateNote) {
    const id = editId || makeId("w");
    await state.db.ref(`winners/${id}`).set(winnerPayload);
    if (winnerPayload.isAnonymous && privateNote) {
      await state.db.ref(`adminNotes/${id}`).set(privateNote);
    } else {
      await state.db.ref(`adminNotes/${id}`).remove();
    }
  }

  async function deleteWinnerEntry(winnerId) {
    await state.db.ref(`winners/${winnerId}`).remove();
    await state.db.ref(`adminNotes/${winnerId}`).remove();
  }

  async function addGameEntry(id, payload) {
    await state.db.ref(`games/${id}`).set(payload);
  }

  async function toggleGameActive(gameId) {
    const current = state.games[gameId];
    if (!current) return;
    const nextActive = current.active === false;
    await state.db.ref(`games/${gameId}/active`).set(nextActive);
  }

  async function deleteGameEntry(gameId) {
    await state.db.ref(`games/${gameId}`).remove();
  }

  async function publishAnnouncement(message) {
    if (message) {
      await state.db.ref("announcement").set({ message, timestamp: Date.now() });
    } else {
      await state.db.ref("announcement").remove();
    }
  }

  // ---------- Admin Modal & Auth ----------

  function openAdminModal() {
    const overlay = document.getElementById("admin-overlay");
    if (!overlay) return;
    overlay.classList.remove("hidden");
    renderAdminViews();
    const adminTabs = overlay.querySelector(".admin-tabs");
    if (adminTabs) window.requestAnimationFrame(() => positionSegThumb(adminTabs, true));
    if (window.HoopBlitzMotion) {
      window.HoopBlitzMotion.onModalOpen(overlay.querySelector(".modal-panel"), overlay);
    }
    if (window.location.hash !== "#admin") {
      history.replaceState(null, "", "#admin");
    }
  }

  function closeAdminModal() {
    const overlay = document.getElementById("admin-overlay");
    if (!overlay || overlay.classList.contains("hidden")) return;

    const finalize = () => {
      overlay.classList.add("hidden");
      overlay.style.opacity = "";
      const panel = overlay.querySelector(".modal-panel");
      if (panel) {
        panel.style.transform = "";
        panel.style.opacity = "";
        panel.style.filter = "";
      }
      if (window.location.hash === "#admin") {
        history.replaceState(null, "", window.location.pathname + window.location.search);
      }
    };

    if (window.HoopBlitzMotion && window.HoopBlitzMotion.onModalClose) {
      window.HoopBlitzMotion.onModalClose(overlay.querySelector(".modal-panel"), overlay, finalize);
    } else {
      finalize();
    }
  }

  function switchAdminTab(tabName) {
    const tabGroup = document.querySelector(".admin-tabs");
    const buttons = tabGroup ? Array.from(tabGroup.querySelectorAll("[data-admin-tab]")) : [];
    const prevIdx = buttons.findIndex((b) => b.dataset.adminTab === state.activeAdminTab);
    const nextIdx = buttons.findIndex((b) => b.dataset.adminTab === tabName);
    const direction = nextIdx >= prevIdx ? 1 : -1;

    state.activeAdminTab = tabName;
    buttons.forEach((btn) => {
      const isActive = btn.dataset.adminTab === tabName;
      btn.classList.toggle("active", isActive);
      btn.setAttribute("aria-selected", String(isActive));
    });
    if (tabGroup) positionSegThumb(tabGroup, false);

    document.querySelectorAll(".admin-tab-panel").forEach((panel) => {
      const show = panel.id === `admin-tab-${tabName}`;
      panel.classList.toggle("hidden", !show);
      if (show && window.HoopBlitzMotion) {
        window.HoopBlitzMotion.onAdminTabSwitch(panel, direction);
      }
    });
  }

  function showScoreFormError(message) {
    const el = document.getElementById("score-form-error");
    if (!el) return;
    el.textContent = message;
    el.classList.toggle("hidden", !message);
  }

  function syncScoreFormFields() {
    const select = document.getElementById("score-game-input");
    const editIdEl = document.getElementById("edit-score-id");
    const titleEl = document.getElementById("score-form-title");
    const submitBtn = document.getElementById("score-submit-btn");
    const valueWrap = document.getElementById("score-value-wrap");
    const valueInput = document.getElementById("score-value-input");
    const triesWrap = document.getElementById("winner-tries-wrap");
    const triesInput = document.getElementById("winner-tries-input");
    const scoredAtWrap = document.getElementById("winner-scored-at-wrap");
    const scoredAtInput = document.getElementById("winner-scored-at-input");
    const rewardWrap = document.getElementById("winner-reward-wrap");
    const rewardInput = document.getElementById("winner-reward-input");
    if (!select || !editIdEl) return;

    const editing = Boolean(editIdEl.value);
    const gameId = select.value;
    const hasGame = Boolean(gameId && state.games[gameId]);
    const mode = hasGame ? getGameMode(gameId) : null;
    const winnerMode = mode === "winners";
    const gameName = hasGame ? getGameName(gameId) : "";

    // Lock the game while editing so a record never switches collection mid-edit.
    select.disabled = editing || !hasGame;

    if (valueWrap) valueWrap.classList.toggle("hidden", winnerMode || !hasGame);
    if (triesWrap) triesWrap.classList.toggle("hidden", !winnerMode);
    if (scoredAtWrap) scoredAtWrap.classList.toggle("hidden", !winnerMode);
    if (rewardWrap) rewardWrap.classList.toggle("hidden", !winnerMode);

    if (valueInput) {
      valueInput.disabled = !hasGame || winnerMode;
      valueInput.required = hasGame && !winnerMode;
    }
    if (triesInput) {
      triesInput.disabled = !winnerMode;
      triesInput.required = winnerMode;
    }
    if (scoredAtInput) {
      scoredAtInput.disabled = !winnerMode;
      scoredAtInput.required = winnerMode;
      if (!scoredAtInput.value) scoredAtInput.value = toDateTimeLocalValue(Date.now());
    }
    if (rewardInput) {
      rewardInput.disabled = !winnerMode;
      rewardInput.required = winnerMode;
    }

    if (titleEl) {
      if (!hasGame) titleEl.textContent = "No score-enabled games";
      else if (winnerMode) titleEl.textContent = editing ? `Edit ${gameName} winner` : `Add ${gameName} winner`;
      else titleEl.textContent = editing ? "Edit high score" : "Add high score";
    }
    if (submitBtn) {
      submitBtn.disabled = !hasGame;
      if (!hasGame) submitBtn.textContent = "Save";
      else if (winnerMode) submitBtn.textContent = editing ? "Update winner" : "Save winner";
      else submitBtn.textContent = editing ? "Update high score" : "Save high score";
    }
  }

  function resetScoreForm() {
    document.getElementById("edit-score-id").value = "";
    document.getElementById("score-value-input").value = "";
    document.getElementById("score-player-input").value = "";
    document.getElementById("score-anon-input").checked = false;
    document.getElementById("score-private-note-input").value = "";
    document.getElementById("score-private-note-wrap").classList.add("hidden");
    document.getElementById("winner-tries-input").value = "";
    document.getElementById("winner-scored-at-input").value = toDateTimeLocalValue(Date.now());
    document.getElementById("winner-reward-input").value = "";
    document.getElementById("score-cancel-edit-btn").classList.add("hidden");
    showScoreFormError("");
    syncScoreFormFields();
  }

  // ---------- Snowfall Animation ----------

  function initSnowfall() {
    const canvas = document.getElementById("snow-canvas");
    const toggle = document.getElementById("snow-toggle");
    if (!canvas || !toggle) return;

    const ctx = canvas.getContext("2d");
    const prefersReduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const stored = localStorage.getItem(SNOW_PREF_KEY);
    let enabled = stored !== null ? stored === "true" : !prefersReduced;
    let rafId = 0;
    let flakes = [];

    const resize = () => {
      // Half-res canvas scales cleanly for soft snowflakes at ~4x less fill cost
      canvas.width = Math.max(1, Math.floor(window.innerWidth * 0.5));
      canvas.height = Math.max(1, Math.floor(window.innerHeight * 0.5));
      const maxFlakes = window.innerWidth < 640 ? 18 : 28;
      flakes = Array.from({ length: maxFlakes }, () => ({
        x: Math.random() * canvas.width,
        y: Math.random() * canvas.height,
        r: Math.random() * 1.15 + 0.55,
        vy: Math.random() * 0.5 + 0.25,
        vx: (Math.random() - 0.5) * 0.24,
        alpha: Math.random() * 0.4 + 0.18
      }));
    };

    let lastFrame = 0;
    const draw = (now = 0) => {
      if (!enabled || document.hidden) {
        rafId = 0;
        if (!enabled) ctx.clearRect(0, 0, canvas.width, canvas.height);
        return;
      }
      // Cap snowfall to ~24 fps to eliminate CPU/GPU contention with scrolling & Motion
      if (now - lastFrame >= 40) {
        lastFrame = now;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        for (const f of flakes) {
          f.y += f.vy;
          f.x += f.vx;
          if (f.y > canvas.height + 4) {
            f.y = -4;
            f.x = Math.random() * canvas.width;
          }
          if (f.x < -4) f.x = canvas.width + 4;
          if (f.x > canvas.width + 4) f.x = -4;

          ctx.fillStyle = `rgba(247, 243, 232, ${f.alpha})`;
          ctx.fillRect(f.x, f.y, f.r * 2, f.r * 2);
        }
      }
      rafId = window.requestAnimationFrame(draw);
    };

    const applyState = () => {
      toggle.setAttribute("aria-pressed", String(enabled));
      window.cancelAnimationFrame(rafId);
      rafId = 0;
      if (enabled && !document.hidden) {
        draw();
      } else if (!enabled) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    };

    let resizeRaf = 0;
    resize();
    window.addEventListener(
      "resize",
      () => {
        window.cancelAnimationFrame(resizeRaf);
        resizeRaf = window.requestAnimationFrame(resize);
      },
      { passive: true }
    );
    document.addEventListener("visibilitychange", applyState);
    toggle.addEventListener("click", () => {
      enabled = !enabled;
      localStorage.setItem(SNOW_PREF_KEY, String(enabled));
      applyState();
    });
    applyState();
  }

  // ---------- Event Wiring ----------

  function bindEvents() {
    // Sticky header surface separation on scroll
    const header = document.getElementById("site-header");
    window.addEventListener(
      "scroll",
      () => {
        if (header) header.classList.toggle("scrolled", window.scrollY > 18);
      },
      { passive: true }
    );

    // Event config text
    const dateEl = document.getElementById("event-date");
    if (dateEl && CFG.eventDate) dateEl.textContent = CFG.eventDate;
    const tagEl = document.getElementById("stall-tagline");
    if (tagEl && CFG.stallTagline) tagEl.textContent = CFG.stallTagline;
    document.querySelectorAll(".currency-label").forEach((el) => {
      el.textContent = CURRENCY;
    });

    // Live Alerts CTA
    document.getElementById("enable-alerts-btn").addEventListener("click", handleEnableAlerts);

    // Dismiss banners
    document.getElementById("highscore-banner-close").addEventListener("click", () => {
      document.getElementById("highscore-banner").classList.add("hidden");
    });
    document.getElementById("announcement-banner-close").addEventListener("click", () => {
      if (state.announcement && state.announcement.timestamp) {
        state.dismissedAnnouncementTs = Number(state.announcement.timestamp);
      }
      document.getElementById("announcement-banner").classList.add("hidden");
    });

    // Leaderboard filters & sort
    document.getElementById("game-filter-group").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-filter-game]");
      if (!btn || btn.dataset.filterGame === state.filterGame) return;

      const group = e.currentTarget;
      const buttons = Array.from(group.querySelectorAll("[data-filter-game]"));
      const prevIdx = buttons.findIndex((b) => b.dataset.filterGame === state.filterGame);
      const nextIdx = buttons.indexOf(btn);
      const direction = nextIdx >= prevIdx ? 1 : -1;

      state.filterGame = btn.dataset.filterGame;
      renderGameFilters();
      renderLeaderboard();
      if (window.HoopBlitzMotion) {
        window.HoopBlitzMotion.onLeaderboardFilter(direction);
      }
    });

    // Custom claymorphic Sort dropdown
    const dropdown = document.getElementById("sort-dropdown");
    const dropBtn = document.getElementById("sort-dropdown-trigger");
    const dropMenu = document.getElementById("sort-dropdown-menu");
    const dropLabel = document.getElementById("sort-dropdown-label");

    const closeDropdown = () => {
      if (!dropdown || !dropBtn || !dropMenu) return;
      dropdown.classList.remove("open");
      dropBtn.setAttribute("aria-expanded", "false");
      dropMenu.classList.add("hidden");
    };

    const selectSortOption = (opt) => {
      if (!opt) return;
      state.sortMode = opt.dataset.sortValue;
      dropLabel.textContent = opt.querySelector("span").textContent;
      dropMenu.querySelectorAll('[role="option"]').forEach((li) => {
        li.setAttribute("aria-selected", String(li === opt));
      });
      closeDropdown();
      renderLeaderboard();
      if (window.HoopBlitzMotion) {
        window.HoopBlitzMotion.onLeaderboardFilter(opt.dataset.sortValue === "newest" ? 1 : -1);
      }
    };

    if (dropBtn && dropMenu) {
      dropBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        const isOpen = dropdown.classList.toggle("open");
        dropBtn.setAttribute("aria-expanded", String(isOpen));
        dropMenu.classList.toggle("hidden", !isOpen);
        if (isOpen) {
          if (window.HoopBlitzMotion) {
            window.HoopBlitzMotion.onDropdownOpen(dropMenu);
          }
          const active = dropMenu.querySelector('[aria-selected="true"]') || dropMenu.querySelector('[role="option"]');
          if (active) active.focus();
        }
      });

      dropMenu.addEventListener("click", (e) => {
        selectSortOption(e.target.closest('[role="option"]'));
      });

      dropMenu.addEventListener("keydown", (e) => {
        const opts = Array.from(dropMenu.querySelectorAll('[role="option"]'));
        const idx = opts.indexOf(document.activeElement);
        if (e.key === "ArrowDown") {
          e.preventDefault();
          opts[(idx + 1) % opts.length].focus();
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          opts[(idx - 1 + opts.length) % opts.length].focus();
        } else if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          selectSortOption(document.activeElement.closest('[role="option"]'));
        } else if (e.key === "Escape") {
          closeDropdown();
          dropBtn.focus();
        }
      });

      document.addEventListener("click", (e) => {
        if (!dropdown.contains(e.target)) closeDropdown();
      });
    }

    // Playful tap-to-filter interaction on any of the 6 illustrated poster shields
    const shieldGrid = document.getElementById("highscore-grid");
    if (shieldGrid) {
      const jumpToGame = (card) => {
        const gameId = card && card.dataset.gameCard;
        if (!gameId) return;
        state.filterGame = gameId;
        renderGameFilters();
        renderLeaderboard();
        if (window.HoopBlitzMotion) {
          if (window.HoopBlitzMotion.onShieldBump) window.HoopBlitzMotion.onShieldBump(card, gameId);
          window.HoopBlitzMotion.onLeaderboardFilter(1);
        }
        const lb = document.getElementById("leaderboard");
        if (lb) lb.scrollIntoView({ behavior: "smooth", block: "start" });
      };
      shieldGrid.addEventListener("click", (e) => {
        jumpToGame(e.target.closest("[data-game-card]"));
      });
      shieldGrid.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          const card = e.target.closest("[data-game-card]");
          if (card) {
            e.preventDefault();
            jumpToGame(card);
          }
        }
      });
    }

    // Playful interactive hero record ticker + combo tap Easter egg
    const hoopWidget = document.getElementById("hero-hoop-widget");
    const tapNote = document.getElementById("hero-tap-note");
    if (hoopWidget) {
      let comboCount = 0;
      let comboResetTimer = 0;
      const shootBall = () => {
        comboCount += 1;
        window.clearTimeout(comboResetTimer);
        comboResetTimer = window.setTimeout(() => {
          comboCount = 0;
        }, 2400);
        if (window.HoopBlitzMotion) {
          window.HoopBlitzMotion.onHoopShot(comboCount);
        } else {
          hoopWidget.classList.remove("shooting");
          void hoopWidget.offsetWidth;
          hoopWidget.classList.add("shooting");
          window.setTimeout(() => hoopWidget.classList.remove("shooting"), 820);
        }
        if (tapNote) {
          const lines = ["Swish! Step up to beat it", "Nothing but net!", "Buckets! Try the real hoop"];
          tapNote.textContent = lines[Math.floor(Math.random() * lines.length)];
        }
      };
      hoopWidget.addEventListener("click", shootBall);
      hoopWidget.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          shootBall();
        }
      });
    }

    // Admin modal triggers: ZERO visible Admin buttons!
    // Tap the OVERDRIVE brand text 8 times quickly to open the Stall Admin login sheet.
    const brandTrigger = document.getElementById("brand-logo-trigger");
    if (brandTrigger) {
      let tapCount = 0;
      let tapResetTimer = 0;
      brandTrigger.addEventListener("click", (e) => {
        tapCount += 1;
        window.clearTimeout(tapResetTimer);
        tapResetTimer = window.setTimeout(() => {
          tapCount = 0;
        }, 3500);

        if (window.HoopBlitzMotion && window.HoopBlitzMotion.onBrandTap) {
          window.HoopBlitzMotion.onBrandTap(brandTrigger, tapCount);
        }

        if (tapCount >= 8) {
          e.preventDefault();
          tapCount = 0;
          window.clearTimeout(tapResetTimer);
          // Only buzz on a genuine user gesture (avoids console warnings from scripted clicks).
          if (navigator.vibrate && (!navigator.userActivation || navigator.userActivation.isActive)) {
            navigator.vibrate([25, 40, 25]);
          }
          openAdminModal();
          return;
        }
        // Keep user at top smoothly without resetting tap streak
        if (window.scrollY > 40) {
          e.preventDefault();
          window.scrollTo({ top: 0, behavior: "smooth" });
        } else {
          e.preventDefault();
        }
      });
    }

    document.getElementById("admin-close-btn").addEventListener("click", closeAdminModal);
    document.getElementById("admin-overlay").addEventListener("click", (e) => {
      if (e.target.id === "admin-overlay") closeAdminModal();
    });
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeAdminModal();
    });
    window.addEventListener("hashchange", () => {
      if (window.location.hash === "#admin") openAdminModal();
    });

    // Auth actions (Firebase Authentication only — no client-side password gate)
    document.getElementById("admin-login-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const errEl = document.getElementById("login-error");
      errEl.classList.add("hidden");

      const email = document.getElementById("login-email").value.trim().toLowerCase();
      const passInput = document.getElementById("login-password");
      const pass = passInput.value;

      if (!state.isFirebase || !state.auth) {
        errEl.textContent = "Live backend not connected. Add your Firebase config to config.js (see SETUP.md).";
        errEl.classList.remove("hidden");
        return;
      }

      if (!isAllowedAdminEmail(email)) {
        errEl.textContent = "This email is not authorized for Stall Admin access.";
        errEl.classList.remove("hidden");
        return;
      }

      try {
        const credential = await state.auth.signInWithEmailAndPassword(email, pass);
        passInput.value = "";
        const signedInUser = credential && credential.user;
        if (signedInUser && signedInUser.emailVerified !== true) {
          showToast("Verify your email", "Open the verification link we sent, then sign in again.", "gold");
        } else {
          showToast("Welcome back", "Admin controls unlocked.", "success");
        }
      } catch (err) {
        errEl.textContent = mapAuthError(err);
        errEl.classList.remove("hidden");
      }
    });

    document.getElementById("resend-verify-btn").addEventListener("click", async () => {
      const errEl = document.getElementById("login-error");
      errEl.classList.add("hidden");
      const user = state.auth && state.auth.currentUser;
      if (!user) {
        errEl.textContent = "Sign in again to resend the verification email.";
        errEl.classList.remove("hidden");
        return;
      }
      try {
        await user.sendEmailVerification();
        showToast("Verification email sent", `Check the inbox for ${user.email}.`, "success");
      } catch (err) {
        errEl.textContent = mapAuthError(err);
        errEl.classList.remove("hidden");
      }
    });

    document.getElementById("verify-signout-btn").addEventListener("click", async () => {
      try {
        if (state.auth) await state.auth.signOut();
      } catch {
        // Auth state listener will lock the dashboard either way.
      }
      const errEl = document.getElementById("login-error");
      if (errEl) errEl.classList.add("hidden");
      showToast("Signed out", "Sign in again after verifying your email.", "gold");
    });

    document.getElementById("google-login-btn").addEventListener("click", async () => {
      const errEl = document.getElementById("login-error");
      errEl.classList.add("hidden");
      if (!state.isFirebase || !state.auth) return;
      try {
        const provider = new firebase.auth.GoogleAuthProvider();
        await state.auth.signInWithPopup(provider);
      } catch (err) {
        errEl.textContent = mapAuthError(err);
        errEl.classList.remove("hidden");
      }
    });

    document.getElementById("admin-signout-btn").addEventListener("click", async () => {
      try {
        if (state.auth) await state.auth.signOut();
      } catch (err) {
        showToast("Sign-out issue", mapAuthError(err), "danger");
      }
      const passInput = document.getElementById("login-password");
      if (passInput) passInput.value = "";
      showToast("Signed out", "Admin controls locked.", "gold");
    });

    // Admin tabs
    document.querySelectorAll("[data-admin-tab]").forEach((btn) => {
      btn.addEventListener("click", () => switchAdminTab(btn.dataset.adminTab));
    });

    // Admin Menu actions
    document.getElementById("admin-menu-list").addEventListener("click", async (e) => {
      const stockBtn = e.target.closest("[data-set-stock]");
      if (stockBtn) {
        try {
          await updateMenuStatus(stockBtn.dataset.setStock, stockBtn.dataset.status);
          showToast("Stock updated", `Marked as ${STATUS_META[stockBtn.dataset.status].label}.`, "success");
        } catch (err) {
          showToast("Permission denied", err.message || "Only the admin account can update stock.", "danger");
        }
        return;
      }

      const priceBtn = e.target.closest("[data-save-price]");
      if (priceBtn) {
        const id = priceBtn.dataset.savePrice;
        const input = document.querySelector(`[data-price-input="${CSS.escape(id)}"]`);
        const val = Number(input && input.value);
        if (!Number.isFinite(val) || val < 0) return;
        try {
          await updateMenuPrice(id, val);
          showToast("Price saved", `Updated to ${formatPrice(val)}.`, "success");
        } catch (err) {
          showToast("Update blocked", err.message || "Could not update price.", "danger");
        }
        return;
      }

      const delBtn = e.target.closest("[data-delete-menu]");
      if (delBtn) {
        try {
          await deleteMenuItem(delBtn.dataset.deleteMenu);
          showToast("Item removed", "Menu synced live.", "gold");
        } catch (err) {
          showToast("Delete failed", err.message || "Could not delete item.", "danger");
        }
      }
    });

    document.getElementById("admin-add-menu-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const name = document.getElementById("new-item-name").value.trim();
      const price = Number(document.getElementById("new-item-price").value);
      const description = document.getElementById("new-item-desc").value.trim();
      const status = document.getElementById("new-item-status").value;
      if (!name || !Number.isFinite(price)) return;

      try {
        await addMenuItem({
          name,
          price,
          description,
          status,
          order: Object.keys(state.menu).length + 1
        });
        e.target.reset();
        showToast("Item added", `${name} is now live on the menu board.`, "success");
      } catch (err) {
        showToast("Could not add item", err.message || "Check admin permissions.", "danger");
      }
    });

    // Admin Score & Winner-record form/list
    const anonCheck = document.getElementById("score-anon-input");
    const noteWrap = document.getElementById("score-private-note-wrap");
    const scoreGameSelect = document.getElementById("score-game-input");
    anonCheck.addEventListener("change", () => {
      noteWrap.classList.toggle("hidden", !anonCheck.checked);
    });

    scoreGameSelect.addEventListener("change", () => {
      showScoreFormError("");
      syncScoreFormFields();
    });

    document.getElementById("score-cancel-edit-btn").addEventListener("click", resetScoreForm);

    document.getElementById("admin-score-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      showScoreFormError("");
      const editId = document.getElementById("edit-score-id").value;
      const game = scoreGameSelect.value;
      const mode = game && state.games[game] ? getGameMode(game) : null;
      const rawName = document.getElementById("score-player-input").value.trim();
      const isAnonymous = anonCheck.checked;
      const privateNote = document.getElementById("score-private-note-input").value.trim();

      if (!game || !mode || mode === "none") {
        showScoreFormError("Choose a score-enabled game first.");
        return;
      }

      const player = isAnonymous ? "Anonymous" : (rawName || "Anonymous");
      const anonymousFlag = isAnonymous || !rawName;

      try {
        if (mode === "winners") {
          const triesRaw = document.getElementById("winner-tries-input").value.trim();
          const tries = Number(triesRaw);
          const scoredAtRaw = document.getElementById("winner-scored-at-input").value;
          const scoredAtMs = scoredAtRaw ? new Date(scoredAtRaw).getTime() : NaN;
          const reward = document.getElementById("winner-reward-input").value.trim();

          if (!Number.isInteger(tries) || tries < 1 || tries > 999) {
            showScoreFormError("Enter the number of tries as a whole number between 1 and 999.");
            return;
          }
          if (!Number.isFinite(scoredAtMs) || scoredAtMs <= 0) {
            showScoreFormError("Enter the date and time the player scored.");
            return;
          }
          if (!reward) {
            showScoreFormError("Enter the reward the player won.");
            return;
          }

          const existing = editId ? state.winners[editId] : null;
          const payload = {
            game,
            player,
            isAnonymous: anonymousFlag,
            tries,
            scoredAt: scoredAtMs,
            reward,
            timestamp: existing && existing.timestamp ? Number(existing.timestamp) : Date.now()
          };
          await saveWinnerEntry(editId || null, payload, privateNote || (isAnonymous ? rawName : ""));
          resetScoreForm();
          showToast(
            editId ? "Winner record updated" : "Winner record added",
            `${payload.player}: ${payload.tries} ${payload.tries === 1 ? "try" : "tries"} · Reward won: ${payload.reward}`,
            "success"
          );
          return;
        }

        // Standard high-score game
        const scoreRaw = document.getElementById("score-value-input").value.trim();
        const score = Number(scoreRaw);
        if (scoreRaw === "" || !Number.isFinite(score) || score < 0 || score > 9999) {
          showScoreFormError("Enter a high score between 0 and 9999.");
          return;
        }
        const existing = editId ? state.scores[editId] : null;
        const payload = {
          game,
          score,
          player,
          isAnonymous: anonymousFlag,
          source: existing && existing.source ? existing.source : "admin",
          timestamp: existing && existing.timestamp ? Number(existing.timestamp) : Date.now()
        };
        await saveScoreEntry(editId || null, payload, privateNote || (isAnonymous ? rawName : ""));
        resetScoreForm();
        showToast(editId ? "High score updated" : "High score added", `${payload.player}: ${payload.score} pts`, "success");
      } catch (err) {
        const message = (err && err.message) || "Check admin permissions and database rules.";
        showScoreFormError(message);
        showToast("Could not save entry", message, "danger");
      }
    });

    document.getElementById("admin-scores-list").addEventListener("click", async (e) => {
      const editScoreBtn = e.target.closest("[data-edit-score]");
      if (editScoreBtn) {
        const id = editScoreBtn.dataset.editScore;
        const entry = state.scores[id];
        if (!entry) return;
        showScoreFormError("");
        document.getElementById("edit-score-id").value = id;
        document.getElementById("score-cancel-edit-btn").classList.remove("hidden");
        scoreGameSelect.value = entry.game;
        document.getElementById("score-value-input").value = entry.score;
        const isAnon = Boolean(entry.isAnonymous || entry.player === "Anonymous");
        anonCheck.checked = isAnon;
        document.getElementById("score-player-input").value = isAnon ? "" : entry.player;
        document.getElementById("score-private-note-input").value = state.adminNotes[id] || "";
        noteWrap.classList.toggle("hidden", !isAnon);
        syncScoreFormFields();
        document.getElementById("admin-score-form").scrollIntoView({ behavior: "smooth", block: "nearest" });
        return;
      }

      const editWinnerBtn = e.target.closest("[data-edit-winner]");
      if (editWinnerBtn) {
        const id = editWinnerBtn.dataset.editWinner;
        const entry = state.winners[id];
        if (!entry) return;
        showScoreFormError("");
        document.getElementById("edit-score-id").value = id;
        document.getElementById("score-cancel-edit-btn").classList.remove("hidden");
        scoreGameSelect.value = entry.game;
        document.getElementById("winner-tries-input").value = entry.tries ?? "";
        document.getElementById("winner-scored-at-input").value = toDateTimeLocalValue(
          Number(entry.scoredAt) || Number(entry.timestamp) || Date.now()
        );
        document.getElementById("winner-reward-input").value = entry.reward || "";
        const isAnon = Boolean(entry.isAnonymous || entry.player === "Anonymous");
        anonCheck.checked = isAnon;
        document.getElementById("score-player-input").value = isAnon ? "" : (entry.player || "");
        document.getElementById("score-private-note-input").value = state.adminNotes[id] || "";
        noteWrap.classList.toggle("hidden", !isAnon);
        syncScoreFormFields();
        document.getElementById("admin-score-form").scrollIntoView({ behavior: "smooth", block: "nearest" });
        return;
      }

      const delScoreBtn = e.target.closest("[data-delete-score]");
      if (delScoreBtn) {
        try {
          await deleteScoreEntry(delScoreBtn.dataset.deleteScore);
          if (document.getElementById("edit-score-id").value === delScoreBtn.dataset.deleteScore) resetScoreForm();
          showToast("High score deleted", "Leaderboard refreshed.", "gold");
        } catch (err) {
          showToast("Delete failed", err.message || "Could not delete high score.", "danger");
        }
        return;
      }

      const delWinnerBtn = e.target.closest("[data-delete-winner]");
      if (delWinnerBtn) {
        try {
          await deleteWinnerEntry(delWinnerBtn.dataset.deleteWinner);
          if (document.getElementById("edit-score-id").value === delWinnerBtn.dataset.deleteWinner) resetScoreForm();
          showToast("Winner record deleted", "Winners board refreshed.", "gold");
        } catch (err) {
          showToast("Delete failed", err.message || "Could not delete winner record.", "danger");
        }
      }
    });

    // Admin Games actions
    document.getElementById("admin-games-list").addEventListener("click", async (e) => {
      const toggleBtn = e.target.closest("[data-toggle-game]");
      if (toggleBtn) {
        try {
          await toggleGameActive(toggleBtn.dataset.toggleGame);
        } catch (err) {
          showToast("Update failed", err.message || "Could not toggle game.", "danger");
        }
        return;
      }

      const delBtn = e.target.closest("[data-delete-game]");
      if (delBtn) {
        try {
          await deleteGameEntry(delBtn.dataset.deleteGame);
          showToast("Game removed", "Game list updated live.", "gold");
        } catch (err) {
          showToast("Delete failed", err.message || "Could not remove game.", "danger");
        }
      }
    });

    document.getElementById("admin-add-game-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const name = document.getElementById("new-game-name").value.trim();
      const id = slugify(document.getElementById("new-game-id").value || name);
      const source = document.getElementById("new-game-source").value;
      const scoreModeRaw = document.getElementById("new-game-score-mode").value;
      const scoreMode = GAME_MODES[scoreModeRaw] ? scoreModeRaw : "none";
      const icon = document.getElementById("new-game-icon").value.trim() || "🎮";
      const tagline = document.getElementById("new-game-tagline").value.trim();
      if (!name || !id) return;

      try {
        await addGameEntry(id, {
          name,
          source,
          mode: scoreMode,
          icon,
          tagline,
          active: true,
          order: Object.keys(state.games).length + 1
        });
        e.target.reset();
        showToast("Game added", `${name} is now live (${getGameModeShort(scoreMode)}).`, "success");
      } catch (err) {
        showToast("Could not add game", err.message || "Check admin permissions.", "danger");
      }
    });

    // Admin Announcement actions
    document.getElementById("admin-announcement-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const msg = document.getElementById("announcement-input").value.trim();
      if (!msg) return;
      try {
        await publishAnnouncement(msg);
        document.getElementById("announcement-input").value = "";
        showToast("Announcement sent", "Broadcasted to all live visitors.", "success");
      } catch (err) {
        showToast("Broadcast failed", err.message || "Check admin permissions.", "danger");
      }
    });

    document.getElementById("announcement-clear-btn").addEventListener("click", async () => {
      try {
        await publishAnnouncement("");
        showToast("Banner cleared", "Announcement hidden for everyone.", "gold");
      } catch (err) {
        showToast("Clear failed", err.message || "Check admin permissions.", "danger");
      }
    });
  }

  // ---------- Boot ----------

  function initServiceWorker() {
    if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
      navigator.serviceWorker
        .register("./sw.js")
        .then((reg) => {
          state.swReg = reg;
        })
        .catch(() => {
          // Graceful fallback to window Notification + in-app toast
        });
    }
  }

  function boot() {
    initServiceWorker();
    initSnowfall();
    bindEvents();
    refreshAlertsButton();
    resetScoreForm();

    if (hasValidFirebaseConfig()) {
      initFirebaseBackend();
    } else if (hasFirebaseConfigValues()) {
      initUnconfiguredState("Firebase SDK could not load. Check your internet connection and reload the page.");
    } else {
      initUnconfiguredState();
    }

    if (window.location.hash === "#admin") {
      openAdminModal();
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
