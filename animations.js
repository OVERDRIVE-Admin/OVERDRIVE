/* OVERDRIVE — Mobile-First Framer Motion Engine (Motion v12 Vanilla JS)
 *
 * Crisp, visibly lush element blur (blur 8-12px -> 0px) + spring physics,
 * engineered for 60 FPS on phones:
 * - Every blur animation runs briefly (0.28s–0.46s) and CLEARS `style.filter = ""`
 *   immediately on `.finished` so resting cards consume zero GPU blur memory.
 * - Zero JS scroll hijacking (native phone touch momentum is always fastest).
 * - Lucide icons + canvas-confetti fire cleanly alongside Motion springs.
 */
import { animate, stagger, inView, scroll } from "https://cdn.jsdelivr.net/npm/motion@12/+esm";

const prefersReduced = () =>
  Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
const canAnimate = () => !prefersReduced();

const TOY_SPRING = { type: "spring", stiffness: 360, damping: 22, mass: 0.78 };
const PILL_SPRING = { type: "spring", stiffness: 420, damping: 26, mass: 0.72 };
const SNAPPY_EASE = [0.22, 1, 0.36, 1];

const revealed = {
  hero: false,
  scores: false,
  menu: false,
  leaderboard: false
};

const activeAnims = new WeakMap();

function stopPrev(el, key = "main") {
  if (!el) return null;
  let map = activeAnims.get(el);
  if (!map) {
    map = {};
    activeAnims.set(el, map);
  }
  if (map[key] && typeof map[key].stop === "function") map[key].stop();
  return map;
}

function runBlurAnim(el, keyframes, options, key = "main") {
  if (!el) return null;
  const ctrl = animate(el, keyframes, options);
  const map = stopPrev(el, key);
  if (map) map[key] = ctrl;
  // Release GPU blur layer immediately once settled!
  ctrl.finished.then(() => {
    el.style.filter = "";
  }).catch(() => {});
  return ctrl;
}

function initLucide() {
  if (window.lucide && typeof window.lucide.createIcons === "function") {
    window.lucide.createIcons();
  }
}

function fireConfetti(originEl, particleCount = 38) {
  if (prefersReduced() || typeof window.confetti !== "function") return;
  let origin = { x: 0.5, y: 0.45 };
  if (originEl && typeof originEl.getBoundingClientRect === "function") {
    const r = originEl.getBoundingClientRect();
    origin = {
      x: Math.min(0.92, Math.max(0.08, (r.left + r.width / 2) / window.innerWidth)),
      y: Math.min(0.88, Math.max(0.08, (r.top + Math.min(r.height * 0.4, 90)) / window.innerHeight))
    };
  }
  window.confetti({
    particleCount,
    spread: 68,
    startVelocity: 30,
    gravity: 0.98,
    scalar: 0.88,
    origin,
    colors: ["#f7c84d", "#2ab8a8", "#c9362c", "#e0512d", "#fbf3e0"],
    disableForReducedMotion: true
  });
}

function spawnScorePop(anchorEl, text = "SWISH!") {
  if (!canAnimate() || !anchorEl) return;
  const rect = anchorEl.getBoundingClientRect();
  const pop = document.createElement("span");
  pop.className = "shot-score-pop";
  pop.textContent = text;
  pop.style.left = `${rect.left + rect.width / 2}px`;
  pop.style.top = `${Math.max(46, rect.top + 8)}px`;
  document.body.appendChild(pop);

  animate(
    pop,
    {
      y: [0, -54],
      scale: [0.65, 1.12, 1],
      opacity: [1, 1, 0],
      filter: ["blur(6px)", "blur(0px)", "blur(3px)"]
    },
    { duration: 0.95, ease: SNAPPY_EASE }
  ).finished.then(() => pop.remove());
}

function playHeroEntrance() {
  if (!canAnimate() || revealed.hero) return;
  revealed.hero = true;

  const plaque = document.querySelector(".hero-plaque-img");
  if (plaque) {
    runBlurAnim(
      plaque,
      { opacity: [0, 1], y: [-24, 0], scale: [0.86, 1], rotate: [-5, 0], filter: ["blur(12px)", "blur(0px)"] },
      { duration: 0.56, ease: SNAPPY_EASE }
    );
  }

  document.querySelectorAll(".hero-tagline, .hero-copy, .hero-cta-row > *").forEach((el, i) => {
    runBlurAnim(
      el,
      { opacity: [0, 1], y: [18, 0], filter: ["blur(8px)", "blur(0px)"] },
      { delay: 0.09 + i * 0.06, duration: 0.44, ease: SNAPPY_EASE }
    );
  });

  const recTile = document.querySelector(".bento-record");
  if (recTile) {
    runBlurAnim(
      recTile,
      { opacity: [0, 1], y: [22, 0], scale: [0.95, 1], filter: ["blur(10px)", "blur(0px)"] },
      { delay: 0.16, duration: 0.48, ease: SNAPPY_EASE }
    );
  }

  document.querySelectorAll(".stat-tile").forEach((tile, i) => {
    runBlurAnim(
      tile,
      { opacity: [0, 1], y: [16, 0], scale: [0.92, 1], filter: ["blur(6px)", "blur(0px)"] },
      { delay: 0.24 + i * 0.05, duration: 0.38, ease: SNAPPY_EASE }
    );
  });

  // Roll up live basketball score on arrival
  window.setTimeout(() => {
    const scoreEl = document.getElementById("hero-live-score");
    const target = Number(scoreEl && scoreEl.textContent);
    if (scoreEl && Number.isFinite(target) && target > 0) {
      window.HoopBlitzMotion.animateNumber(scoreEl, 0, target, 0.72);
    }
  }, 240);
}

function initScrollBar() {
  if (!canAnimate()) return;
  const bar = document.getElementById("scroll-progress");
  if (bar) {
    bar.style.transformOrigin = "0% 50%";
    scroll(animate(bar, { scaleX: [0, 1] }, { ease: "linear" }));
  }
}

function initInViewReveals() {
  if (!canAnimate()) return;

  const revealGroup = (selector, key, fromVars, delayStep = 0.055) => {
    const section = document.querySelector(key === "scores" ? "#scores" : key === "menu" ? "#menu" : "#leaderboard");
    if (!section) return;

    const trigger = () => {
      if (revealed[key]) return;
      const items = document.querySelectorAll(selector);
      if (!items.length) return;
      revealed[key] = true;
      items.forEach((el, i) => {
        runBlurAnim(
          el,
          { opacity: [0, 1], ...fromVars, filter: ["blur(9px)", "blur(0px)"] },
          { delay: i * delayStep, duration: 0.42, ease: SNAPPY_EASE }
        );
      });
    };

    if (section.getBoundingClientRect().top < window.innerHeight * 0.94) {
      trigger();
      return;
    }
    inView(section, trigger, { amount: 0.06 });
  };

  revealGroup(
    "#highscore-grid .shield-card, #winners-panel .winners-board, #fun-games-panel .fun-game-card",
    "scores",
    { y: [24, 0], scale: [0.93, 1] },
    0.055
  );
  revealGroup("#menu-grid .menu-row", "menu", { x: [-18, 0] }, 0.055);

  inView(
    "#leaderboard",
    () => {
      if (revealed.leaderboard) return;
      const rows = document.querySelectorAll("#leaderboard-body tr");
      if (!rows.length) return;
      revealed.leaderboard = true;

      document.querySelectorAll("#podium-stage .podium-block").forEach((block, i) => {
        animate(
          block,
          { scaleY: [0, 1], opacity: [0.3, 1] },
          { delay: i === 1 ? 0.14 : i * 0.06, duration: 0.5, ease: SNAPPY_EASE }
        );
      });

      rows.forEach((row, i) => {
        runBlurAnim(
          row,
          { opacity: [0, 1], x: [-16, 0], filter: ["blur(7px)", "blur(0px)"] },
          { delay: i * 0.04, duration: 0.34, ease: SNAPPY_EASE }
        );
      });
      syncAllSegThumbs(true);
    },
    { amount: 0.06 }
  );
}

function initBellWiggle() {
  if (!canAnimate()) return;
  const btn = document.getElementById("enable-alerts-btn");
  if (!btn) return;
  const wiggle = () => {
    const icon = btn.querySelector("svg");
    if (icon) animate(icon, { rotate: [0, -18, 16, -10, 0] }, { duration: 0.42 });
  };
  btn.addEventListener("click", wiggle);
}

function syncAllSegThumbs(immediate = true) {
  document.querySelectorAll(".segmented-control").forEach((group) => {
    const active = group.querySelector(".seg-btn.active");
    if (active) window.HoopBlitzMotion.slideSegThumb(group, active, immediate);
  });
}

window.HoopBlitzMotion = {
  refreshIcons: initLucide,
  burstConfetti: fireConfetti,
  bindDynamicSprings() {
    initLucide();
  },

  onBrandTap(brandEl, tapCount) {
    if (!canAnimate() || !brandEl) return;
    // Subtle tactile feedback per tap; gold pulse on 8th unlock tap!
    if (tapCount >= 8) {
      animate(brandEl, { scale: [1, 1.18, 1], filter: ["blur(0px)", "blur(3px)", "blur(0px)"] }, { duration: 0.35 })
        .finished.then(() => { brandEl.style.filter = ""; });
      fireConfetti(brandEl, 24);
    } else {
      animate(brandEl, { scale: [1, 0.93, 1.03, 1] }, { duration: 0.18 });
    }
  },

  animateNumber(el, fromVal, toVal, duration = 0.65) {
    if (!el) return;
    const start = Number.isFinite(fromVal) ? fromVal : 0;
    const end = Number(toVal);
    if (!Number.isFinite(end)) {
      el.textContent = "—";
      return;
    }
    if (!canAnimate() || start === end) {
      el.textContent = String(end);
      return;
    }
    animate(start, end, {
      duration,
      ease: SNAPPY_EASE,
      onUpdate: (latest) => {
        el.textContent = String(Math.round(latest));
      }
    });
  },

  onStockChange(itemId) {
    if (!canAnimate()) return;
    const row = document.querySelector(`[data-menu-card="${CSS.escape(itemId)}"]`);
    if (row) {
      runBlurAnim(
        row,
        { scale: [1.03, 0.98, 1], filter: ["blur(4px)", "blur(0px)"] },
        { duration: 0.36, ease: SNAPPY_EASE }
      );
    }
  },

  onShieldBump(cardEl, gameId) {
    if (!cardEl) return;
    if (canAnimate()) {
      animate(cardEl, { scale: [0.92, 1.05, 1] }, { duration: 0.38, ease: SNAPPY_EASE });
    }
    fireConfetti(cardEl, gameId === "basketball" ? 36 : 24);
  },

  onHoopShot(comboCount = 1) {
    const widget = document.getElementById("hero-hoop-widget");
    if (!widget) return;
    if (canAnimate()) {
      animate(
        widget,
        { scale: [0.95, 1.03, 1], rotate: [comboCount % 2 === 0 ? 1.5 : -1.5, 0] },
        { duration: 0.36, ease: SNAPPY_EASE }
      );
    }
    const label = comboCount >= 5 ? "ON FIRE!" : comboCount >= 2 ? `SWISH ×${comboCount}!` : "SWISH!";
    spawnScorePop(widget, label);
    fireConfetti(widget, Math.min(72, 34 + comboCount * 10));
  },

  onNewHighScore(gameId) {
    if (!canAnimate()) return;
    const card = document.querySelector(`[data-game-card="${CSS.escape(gameId)}"]`);
    if (card) {
      animate(card, { scale: [1, 1.06, 1] }, { duration: 0.45, ease: SNAPPY_EASE });
      fireConfetti(card, 52);
    }
    const heroRec = document.getElementById("hero-hoop-widget");
    if (gameId === "basketball" && heroRec) spawnScorePop(heroRec, "NEW RECORD!");
  },

  onBannerShow(el) {
    if (!canAnimate() || !el) return;
    runBlurAnim(
      el,
      { opacity: [0, 1], y: [-16, 0], filter: ["blur(8px)", "blur(0px)"] },
      { duration: 0.34, ease: SNAPPY_EASE }
    );
  },

  onToastShow(el) {
    if (!canAnimate() || !el) return;
    runBlurAnim(
      el,
      { opacity: [0, 1], y: [22, 0], scale: [0.94, 1], filter: ["blur(8px)", "blur(0px)"] },
      { duration: 0.32, ease: SNAPPY_EASE }
    );
  },

  onToastHide(el) {
    if (!canAnimate() || !el) {
      el && el.remove();
      return;
    }
    animate(el, { opacity: [1, 0], y: [0, 12], filter: ["blur(0px)", "blur(5px)"] }, { duration: 0.2 })
      .finished.then(() => el.remove());
  },

  onModalOpen(panelEl, overlayEl) {
    initLucide();
    if (!canAnimate()) return;
    if (overlayEl) animate(overlayEl, { opacity: [0, 1] }, { duration: 0.2 });
    if (panelEl) {
      runBlurAnim(
        panelEl,
        { opacity: [0.4, 1], y: [110, 0], filter: ["blur(8px)", "blur(0px)"] },
        { ...TOY_SPRING }
      );
    }
  },

  onModalClose(panelEl, overlayEl, onDone) {
    if (!canAnimate() || !panelEl || !overlayEl) {
      onDone && onDone();
      return;
    }
    const pAnim = animate(
      panelEl,
      { opacity: [1, 0], y: [0, 95], filter: ["blur(0px)", "blur(6px)"] },
      { duration: 0.2, ease: "easeIn" }
    );
    animate(overlayEl, { opacity: [1, 0] }, { duration: 0.2 });
    pAnim.finished.then(() => {
      panelEl.style.filter = "";
      onDone && onDone();
    });
  },

  onAdminTabSwitch(panelEl, direction = 1) {
    initLucide();
    if (!canAnimate() || !panelEl) return;
    runBlurAnim(
      panelEl,
      { opacity: [0, 1], x: [direction * 22, 0], filter: ["blur(8px)", "blur(0px)"] },
      { duration: 0.3, ease: SNAPPY_EASE }
    );
  },

  slideSegThumb(groupEl, activeBtn, immediate = false) {
    if (!groupEl || !activeBtn) return;
    let thumb = groupEl.querySelector(":scope > .seg-thumb");
    if (!thumb) {
      thumb = document.createElement("span");
      thumb.className = "seg-thumb";
      thumb.setAttribute("aria-hidden", "true");
      groupEl.prepend(thumb);
    }
    groupEl.classList.add("has-thumb");

    const x = activeBtn.offsetLeft;
    const y = activeBtn.offsetTop;
    const width = activeBtn.offsetWidth;
    const height = activeBtn.offsetHeight;
    if (!width || !height) return;

    if (immediate || !canAnimate()) {
      stopPrev(thumb, "pos");
      stopPrev(thumb, "blur");
      thumb.style.width = `${width}px`;
      thumb.style.height = `${height}px`;
      thumb.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      thumb.style.filter = "";
      return;
    }

    if (groupEl.scrollWidth > groupEl.clientWidth + 4) {
      activeBtn.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
    }

    const posCtrl = animate(thumb, { x, y, width, height }, { ...PILL_SPRING });
    const posMap = stopPrev(thumb, "pos");
    if (posMap) posMap.pos = posCtrl;

    // Lush visible mid-flight blur on the gliding gold thumb
    runBlurAnim(
      thumb,
      { filter: ["blur(0px)", "blur(4px)", "blur(0px)"], scaleX: [1, 1.07, 1] },
      { duration: 0.32, ease: SNAPPY_EASE },
      "blur"
    );
  },

  onDropdownOpen(menuEl) {
    initLucide();
    if (!canAnimate() || !menuEl) return;
    runBlurAnim(
      menuEl,
      { opacity: [0, 1], y: [-10, 0], scale: [0.93, 1], filter: ["blur(8px)", "blur(0px)"] },
      { duration: 0.24, ease: SNAPPY_EASE }
    );
  },

  onLeaderboardFilter(direction = 1) {
    initLucide();
    if (!canAnimate()) return;
    document.querySelectorAll("#podium-stage:not(.hidden) .podium-col").forEach((col, i) => {
      runBlurAnim(
        col,
        { opacity: [0, 1], y: [20, 0], scale: [0.93, 1], filter: ["blur(8px)", "blur(0px)"] },
        { delay: i === 1 ? 0.08 : 0, duration: 0.32, ease: SNAPPY_EASE }
      );
    });
    document.querySelectorAll("#leaderboard-body tr").forEach((row, i) => {
      runBlurAnim(
        row,
        { opacity: [0, 1], x: [direction * 22, 0], filter: ["blur(8px)", "blur(0px)"] },
        { delay: i * 0.035, duration: 0.3, ease: SNAPPY_EASE }
      );
    });
  }
};

function boot() {
  initLucide();
  initScrollBar();
  playHeroEntrance();
  initBellWiggle();
  initInViewReveals();
  window.requestAnimationFrame(() => syncAllSegThumbs(true));
  let resizeRaf = 0;
  window.addEventListener(
    "resize",
    () => {
      window.cancelAnimationFrame(resizeRaf);
      resizeRaf = window.requestAnimationFrame(() => syncAllSegThumbs(true));
    },
    { passive: true }
  );
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", boot);
} else {
  boot();
}
