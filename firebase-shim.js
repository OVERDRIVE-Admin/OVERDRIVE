/**
 * OVERDRIVE firebase-shim.js
 *
 * A drop-in replacement for the Firebase v10 *compat* SDK that talks to the
 * local backend (local-server.js) instead of Google. It implements exactly
 * the surface app.js uses:
 *
 *   firebase.apps / firebase.initializeApp(config)
 *   firebase.auth()            -> onAuthStateChanged, signInWithEmailAndPassword,
 *                                 signInWithPopup, signOut, currentUser
 *   firebase.auth.GoogleAuthProvider  (unused: Google sign-in is off locally)
 *   firebase.database()        -> ref(path).on("value", cb, errCb) / off()
 *                                 ref(path).set(value) / ref(path).remove()
 *
 * Activation: only when window.HOOP_BLITZ_CONFIG.localBackend is true.
 * With localBackend false, the real gstatic SDK keeps working untouched, so
 * switching to a real Firebase project later is just: paste the config into
 * config.js and set localBackend to false.
 *
 * Protocol (same origin, relative URLs):
 *   POST /__/auth/signin                 { email, password } -> { token, user }
 *   POST /__/auth/send-verification      { token } -> { verifyPath }
 *   GET  /__/data/stream?token=          SSE  -> JSON snapshots
 *   GET  /__/data?token=                 JSON snapshot (polling fallback)
 *   PUT  /__/data/<path>                 { value, token } -> { ok } | error
 */
(function () {
  "use strict";

  const CFG = window.HOOP_BLITZ_CONFIG || {};
  if (!CFG.localBackend) return; // real Firebase SDK stays in charge

  const STORAGE_KEY = "overdrive.local.authToken";
  const API_BASE = ""; // same origin as the page

  // -------------------------------------------------------------------------
  // Token + session helpers
  // -------------------------------------------------------------------------

  let authToken = null;
  let currentUser = null;

  function decodeToken(token) {
    try {
      const body = token.split(".")[0];
      const json = atob(body.replace(/-/g, "+").replace(/_/g, "/"));
      const bytes = Uint8Array.from(json, (c) => c.charCodeAt(0));
      return JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      return null;
    }
  }

  function toUser(payload) {
    if (!payload) return null;
    return {
      uid: payload.uid,
      email: payload.email,
      emailVerified: payload.verified === true,
      sendEmailVerification: async function () {
        const res = await apiPost("/__/auth/send-verification", { token: authToken });
        // Local backend convenience: open the mailbox so the link is one tap away.
        try {
          const win = window.open("/mailbox", "_blank");
          if (!win) console.info("[OVERDRIVE] Verification link: " + (res && res.verifyPath));
        } catch {
          console.info("[OVERDRIVE] Verification link: " + (res && res.verifyPath));
        }
      }
    };
  }

  function restoreSession() {
    try {
      const token = window.localStorage.getItem(STORAGE_KEY);
      if (!token) return;
      const payload = decodeToken(token);
      if (payload && typeof payload.exp === "number" && payload.exp * 1000 > Date.now()) {
        authToken = token;
        currentUser = toUser(payload);
      } else {
        window.localStorage.removeItem(STORAGE_KEY);
      }
    } catch {
      /* ignore broken storage */
    }
  }

  restoreSession();

  async function apiPost(path, body) {
    const res = await fetch(API_BASE + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body || {})
    });
    let data = null;
    try {
      data = await res.json();
    } catch {
      /* non-JSON error body */
    }
    if (!res.ok) {
      const err = new Error((data && data.message) || "Request failed");
      err.code = (data && data.code) || "auth/network-request-failed";
      throw err;
    }
    return data;
  }

  async function apiPut(pathSegments, value) {
    const path = "/__/data/" + pathSegments.map(encodeURIComponent).join("/");
    const res = await fetch(API_BASE + path, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ value: value === undefined ? null : value, token: authToken })
    });
    let data = null;
    try {
      data = await res.json();
    } catch {
      /* ignore */
    }
    if (!res.ok) {
      const err = new Error((data && data.message) || "Permission denied");
      err.code = (data && data.code) || "permission_denied";
      if (err.code === "auth/id-token-expired") forceSignOut();
      throw err;
    }
    return data;
  }

  // -------------------------------------------------------------------------
  // Auth
  // -------------------------------------------------------------------------

  const authListeners = [];

  function fireAuthStateChanged() {
    const user = currentUser;
    // Firebase notifies listeners asynchronously.
    window.setTimeout(() => {
      for (const cb of authListeners) {
        try {
          cb(user);
        } catch (err) {
          console.error("[OVERDRIVE] auth listener failed:", err);
        }
      }
    }, 0);
  }

  function forceSignOut() {
    authToken = null;
    currentUser = null;
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
    reconnectStream();
    fireAuthStateChanged();
  }

  const authInstance = {
    get currentUser() {
      return currentUser;
    },
    onAuthStateChanged: function (cb) {
      if (typeof cb !== "function") return;
      authListeners.push(cb);
      window.setTimeout(() => {
        try {
          cb(currentUser);
        } catch (err) {
          console.error("[OVERDRIVE] auth listener failed:", err);
        }
      }, 0);
    },
    signInWithEmailAndPassword: async function (email, password) {
      const data = await apiPost("/__/auth/signin", { email, password });
      authToken = data.token;
      currentUser = toUser(decodeToken(data.token));
      try {
        window.localStorage.setItem(STORAGE_KEY, authToken);
      } catch {
        /* ignore */
      }
      reconnectStream();
      fireAuthStateChanged();
      return { user: currentUser };
    },
    signInWithPopup: async function () {
      const err = new Error("Google sign-in is not available on the local backend.");
      err.code = "auth/operation-not-allowed";
      throw err;
    },
    signOut: async function () {
      forceSignOut();
    }
  };

  function GoogleAuthProvider() {
    this.providerId = "google.com";
  }

  // -------------------------------------------------------------------------
  // Realtime Database
  // -------------------------------------------------------------------------

  let snapshotCache = null;
  let cacheReady = false;
  let eventSource = null;
  let streamToken = null; // undefined = not connected yet, null = anonymous
  let openedOnce = false;
  let consecutiveErrors = 0;
  let pollTimer = null;

  const allListeners = []; // { ref, cb }

  function getPathValue(snapshot, path) {
    if (!path) return snapshot;
    let cur = snapshot;
    for (const seg of String(path).split("/").filter(Boolean)) {
      if (cur == null || typeof cur !== "object") return undefined;
      cur = cur[seg];
    }
    return cur;
  }

  function makeSnap(value, path) {
    const parts = String(path || "").split("/").filter(Boolean);
    return {
      key: parts.length ? parts[parts.length - 1] : null,
      val: function () {
        return value === undefined ? null : value;
      },
      exists: function () {
        return value !== null && value !== undefined;
      }
    };
  }

  function notifyListeners() {
    if (!cacheReady) return;
    for (const entry of allListeners) {
      const value = getPathValue(snapshotCache, entry.ref.path);
      try {
        entry.cb(makeSnap(value, entry.ref.path));
      } catch (err) {
        console.error("[OVERDRIVE] value listener failed:", err);
      }
    }
  }

  function handleSnapshot(snapshot) {
    snapshotCache = snapshot && typeof snapshot === "object" ? snapshot : {};
    cacheReady = true;
    notifyListeners();
  }

  function openStream() {
    if (typeof window.EventSource === "undefined") {
      startPolling();
      return;
    }
    if (eventSource) {
      try {
        eventSource.close();
      } catch {
        /* ignore */
      }
      eventSource = null;
    }
    stopPolling();
    const query = streamToken ? "?token=" + encodeURIComponent(streamToken) : "";
    try {
      eventSource = new EventSource(API_BASE + "/__/data/stream" + query);
    } catch {
      startPolling();
      return;
    }
    eventSource.onmessage = function (ev) {
      consecutiveErrors = 0;
      stopPolling();
      try {
        handleSnapshot(JSON.parse(ev.data));
      } catch (err) {
        console.error("[OVERDRIVE] bad snapshot:", err);
      }
    };
    eventSource.onopen = function () {
      consecutiveErrors = 0;
    };
    eventSource.onerror = function () {
      consecutiveErrors += 1;
      // EventSource retries on its own; fall back to polling if it keeps failing.
      if (consecutiveErrors >= 3) startPolling();
    };
  }

  function startPolling() {
    if (pollTimer) return;
    const tick = async () => {
      try {
        const query = streamToken ? "?token=" + encodeURIComponent(streamToken) : "";
        const res = await fetch(API_BASE + "/__/data" + query, { cache: "no-store" });
        if (res.ok) handleSnapshot(await res.json());
      } catch {
        /* keep trying */
      }
    };
    tick();
    pollTimer = window.setInterval(tick, 2000);
  }

  function stopPolling() {
    if (pollTimer) {
      window.clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  function reconnectStream() {
    streamToken = authToken || null;
    if (openedOnce) openStream();
  }

  function ensureStream() {
    openedOnce = true;
    if (streamToken === null && authToken) streamToken = authToken;
    if (!eventSource && !pollTimer) openStream();
  }

  function Ref(path) {
    this.path = String(path || "")
      .replace(/^\/+|\/+$/g, "");
    this._listeners = [];
  }

  Ref.prototype.on = function (event, callback, errorCb) {
    if (event !== "value" || typeof callback !== "function") return this;
    const entry = { ref: this, cb: callback, errCb: errorCb };
    this._listeners.push(entry);
    allListeners.push(entry);
    ensureStream();
    // Firebase fires the current value as soon as it is known.
    if (cacheReady) {
      window.setTimeout(() => {
        if (this._listeners.indexOf(entry) === -1) return;
        const value = getPathValue(snapshotCache, this.path);
        try {
          callback(makeSnap(value, this.path));
        } catch (err) {
          console.error("[OVERDRIVE] value listener failed:", err);
        }
      }, 0);
    }
    return this;
  };

  Ref.prototype.off = function () {
    for (const entry of this._listeners) {
      const i = allListeners.indexOf(entry);
      if (i !== -1) allListeners.splice(i, 1);
    }
    this._listeners = [];
    return this;
  };

  Ref.prototype.set = async function (value) {
    const segments = this.path ? this.path.split("/").filter(Boolean) : [];
    if (!segments.length) throw new Error("Cannot write to the database root.");
    await apiPut(segments, value === undefined ? null : value);
  };

  Ref.prototype.remove = async function () {
    return this.set(null);
  };

  Ref.prototype.once = function (event) {
    // Minimal support: first cached/server value.
    const self = this;
    return new Promise(function (resolve, reject) {
      const unsub = function (snap, err) {
        /* placeholder */
      };
      if (event !== "value") {
        reject(new Error("Unsupported event: " + event));
        return;
      }
      const entry = {
        ref: self,
        cb: function (snap) {
          const i = allListeners.indexOf(entry);
          if (i !== -1) allListeners.splice(i, 1);
          const j = self._listeners.indexOf(entry);
          if (j !== -1) self._listeners.splice(j, 1);
          resolve(snap);
        },
        errCb: reject
      };
      self._listeners.push(entry);
      allListeners.push(entry);
      ensureStream();
      if (cacheReady) {
        window.setTimeout(function () {
          const i = allListeners.indexOf(entry);
          if (i === -1) return;
          const value = getPathValue(snapshotCache, self.path);
          try {
            entry.cb(makeSnap(value, self.path));
          } catch (err) {
            reject(err);
          }
        }, 0);
      }
    });
  };

  const databaseInstance = {
    ref: function (path) {
      return new Ref(path);
    }
  };

  // -------------------------------------------------------------------------
  // firebase namespace
  // -------------------------------------------------------------------------

  let appInstance = null;

  const firebaseApi = {
    __localBackend: true,
    initializeApp: function (options) {
      if (!appInstance) {
        appInstance = { name: "[DEFAULT]", options: options || {}, delete: function () {} };
      }
      return appInstance;
    },
    get apps() {
      return appInstance ? [appInstance] : [];
    },
    auth: function () {
      return authInstance;
    },
    database: function () {
      return databaseInstance;
    }
  };
  firebaseApi.auth.GoogleAuthProvider = GoogleAuthProvider;

  // Replace whatever the gstatic SDK (or nothing) put here.
  try {
    Object.defineProperty(window, "firebase", {
      value: firebaseApi,
      writable: true,
      configurable: true
    });
  } catch {
    window.firebase = firebaseApi;
  }

  console.info(
    "[OVERDRIVE] Local Firebase backend active (auth + realtime database via local-server.js)."
  );
})();
