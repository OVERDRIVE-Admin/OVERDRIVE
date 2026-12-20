#!/usr/bin/env node
/**
 * OVERDRIVE local backend — a Firebase-compatible Auth + Realtime Database
 * server for running the stall board without a Google Firebase project.
 *
 * It implements just the surface that app.js / firebase-shim.js use:
 *
 *   Static site      GET  /                     (index.html and friends)
 *   Auth             POST /__/auth/signin             email + password -> token
 *                    POST /__/auth/send-verification  issues a local "email" link
 *                    GET  /verify-email?oobCode=      verifies the admin email
 *                    GET  /mailbox                    local inbox of those links
 *   Database         GET  /__/data/stream?token=      Server-Sent Events snapshots
 *                    GET  /__/data?token=             snapshot (polling fallback)
 *                    PUT  /__/data/<path>             { value, token } write
 *
 * Security mirrors database.rules.json: every write needs an allowlisted,
 * email-verified admin token; adminNotes is only included for those tokens;
 * scores/winners writes are rejected unless the game's mode matches.
 *
 * Data lives in ./local-server-data/ (gitignored). First boot seeds the three
 * allowlisted admin accounts from config.js with a generated password, printed
 * below and stored in local-server-data/admin-password.txt.
 *
 * Usage:  node local-server.js [--port 4173]
 */
"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, "local-server-data");

// ---------------------------------------------------------------------------
// CLI / env
// ---------------------------------------------------------------------------

function argValue(flag, fallback) {
  const i = process.argv.indexOf(flag);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const PORT = Number(process.env.PORT || argValue("--port", 4173));
const HOST = "0.0.0.0";

// ---------------------------------------------------------------------------
// Load admin allowlist from config.js (browser script -> fake window)
// ---------------------------------------------------------------------------

global.window = {};
require(path.join(ROOT, "config.js"));
const CONFIG = global.window.HOOP_BLITZ_CONFIG || {};
const ADMIN_EMAILS = (Array.isArray(CONFIG.adminEmails) ? CONFIG.adminEmails : [])
  .map((e) => String(e).trim().toLowerCase())
  .filter(Boolean);

// ---------------------------------------------------------------------------
// Tiny JSON file store
// ---------------------------------------------------------------------------

function ensureDataDir() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), "utf8"));
  } catch {
    return fallback;
  }
}

function writeJson(file, data) {
  fs.writeFileSync(path.join(DATA_DIR, file), JSON.stringify(data, null, 2));
}

function hashPassword(password, salt) {
  return crypto.scryptSync(String(password), salt, 64).toString("hex");
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

// ---------------------------------------------------------------------------
// Database store (the "Realtime Database")
// ---------------------------------------------------------------------------

function loadDb() {
  ensureDataDir();
  const existing = readJson("db.json", null);
  if (existing && typeof existing === "object") return existing;
  const seedPath = path.join(ROOT, "database.seed.json");
  const seed = JSON.parse(fs.readFileSync(seedPath, "utf8"));
  writeJson("db.json", seed);
  return seed;
}

let db = loadDb();

function persistDb() {
  writeJson("db.json", db);
}

// ---------------------------------------------------------------------------
// Token signing (stateless, HMAC-SHA256)
// ---------------------------------------------------------------------------

function loadSecret() {
  const file = path.join(DATA_DIR, "secret");
  try {
    const s = fs.readFileSync(file, "utf8").trim();
    if (s.length >= 32) return s;
  } catch {
    // fall through to generate
  }
  const s = crypto.randomBytes(32).toString("hex");
  fs.writeFileSync(file, s, { mode: 0o600 });
  return s;
}

const SECRET = loadSecret();
const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

function signToken(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", SECRET).update(body).digest("base64url");
  return `${body}.${sig}`;
}

function verifyToken(token) {
  if (typeof token !== "string" || !token.includes(".")) return null;
  const [body, sig] = token.split(".");
  const expected = crypto.createHmac("sha256", SECRET).update(body).digest("base64url");
  if (!safeEqual(sig, expected)) return null;
  let payload;
  try {
    payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (!payload || typeof payload.exp !== "number" || payload.exp < Date.now()) return null;
  return payload;
}

function isAdminPayload(payload) {
  return Boolean(
    payload &&
      payload.email &&
      ADMIN_EMAILS.includes(String(payload.email).toLowerCase()) &&
      payload.verified === true
  );
}

// ---------------------------------------------------------------------------
// Users + local verification "emails"
// ---------------------------------------------------------------------------

function loadUsers() {
  return readJson("users.json", {});
}

function saveUsers(users) {
  writeJson("users.json", users);
}

function loadOob() {
  return readJson("oob.json", {});
}

function saveOob(oob) {
  writeJson("oob.json", oob);
}

function loadOutbox() {
  return readJson("outbox.json", []);
}

function saveOutbox(outbox) {
  writeJson("outbox.json", outbox);
}

function createVerificationCode(uid, email) {
  const oob = loadOob();
  const code = crypto.randomBytes(16).toString("base64url");
  oob[code] = { uid, email, exp: Date.now() + 7 * 24 * 60 * 60 * 1000 };
  saveOob(oob);

  const outbox = loadOutbox();
  outbox.unshift({ to: email, code, at: Date.now() });
  saveOutbox(outbox.slice(0, 50));
  return code;
}

function seedAdminUsers() {
  ensureDataDir();
  const users = loadUsers();

  // Password priority: ADMIN_PASSWORD env > stored file > freshly generated.
  const pwFile = path.join(DATA_DIR, "admin-password.txt");
  let password = process.env.ADMIN_PASSWORD || "";
  let generated = false;
  if (!password && fs.existsSync(pwFile)) {
    password = fs.readFileSync(pwFile, "utf8").trim();
  }
  if (!password) {
    password = `Overdrive-${crypto.randomBytes(4).toString("hex")}`;
    fs.writeFileSync(pwFile, password, { mode: 0o600 });
    generated = true;
  } else if (process.env.ADMIN_PASSWORD) {
    fs.writeFileSync(pwFile, password, { mode: 0o600 });
  }

  let seededAny = false;
  for (const email of ADMIN_EMAILS) {
    const exists = Object.values(users).some((u) => u && u.email === email);
    if (exists) {
      // Keep stored hashes in sync when an explicit password is provided.
      if (process.env.ADMIN_PASSWORD) {
        const u = Object.values(users).find((x) => x && x.email === email);
        u.salt = crypto.randomBytes(16).toString("hex");
        u.hash = hashPassword(password, u.salt);
      }
      continue;
    }
    const uid = `local-${crypto.randomBytes(8).toString("hex")}`;
    const salt = crypto.randomBytes(16).toString("hex");
    users[uid] = {
      email,
      salt,
      hash: hashPassword(password, salt),
      emailVerified: false,
      createdAt: Date.now()
    };
    seededAny = true;
    // Pre-populate the local mailbox so admins can verify immediately.
    createVerificationCode(uid, email);
  }
  saveUsers(users);

  if (seededAny || generated) {
    console.log(`[seed] admin accounts ready for: ${ADMIN_EMAILS.join(", ")}`);
  }
  return password;
}

const ADMIN_PASSWORD = seedAdminUsers();

// ---------------------------------------------------------------------------
// Snapshot building (what listeners receive)
// ---------------------------------------------------------------------------

function buildSnapshot(token) {
  const snap = {
    games: db.games || {},
    menu: db.menu || {},
    scores: db.scores || {},
    winners: db.winners || {},
    announcement: db.announcement || null
  };
  if (token) {
    const payload = verifyToken(token);
    if (isAdminPayload(payload)) {
      snap.adminNotes = db.adminNotes || {};
    }
  }
  return snap;
}

// ---------------------------------------------------------------------------
// Write authorization + light rules (mode enforcement like database.rules.json)
// ---------------------------------------------------------------------------

function getAtPath(root, segments) {
  let cur = root;
  for (const seg of segments) {
    if (cur == null || typeof cur !== "object") return undefined;
    cur = cur[seg];
  }
  return cur;
}

function setAtPath(root, segments, value) {
  if (segments.length === 0) return value;
  const [head, ...rest] = segments;
  const next =
    db[head] && typeof db[head] === "object" && !Array.isArray(db[head]) ? { ...db[head] } : {};
  next[head] = setAtPath(next[head] ?? (rest.length ? {} : null), rest, value);
  return next;
}

function validateWrite(segments, value) {
  const root = segments[0];
  if (value == null) return { ok: true }; // deletes are allowed (rules skip newData)

  if (root === "scores") {
    const game = value && typeof value === "object" ? value.game : null;
    const mode = game && db.games && db.games[game] ? db.games[game].mode : null;
    const fallback = game === "basketball" ? "high-score" : null; // legacy games w/o mode
    const effective = mode || fallback;
    if (effective !== "high-score") {
      return { ok: false, code: "permission_denied", message: "Permission denied" };
    }
  }

  if (root === "winners") {
    const game = value && typeof value === "object" ? value.game : null;
    const mode = game && db.games && db.games[game] ? db.games[game].mode : null;
    if (mode !== "winners") {
      return { ok: false, code: "permission_denied", message: "Permission denied" };
    }
  }

  if (root === "games" && value && typeof value === "object" && value.mode != null) {
    const allowed = ["high-score", "winners", "none"];
    if (!allowed.includes(value.mode)) {
      return { ok: false, code: "validation_failed", message: "Data was rejected by database rules." };
    }
  }

  return { ok: true };
}

// ---------------------------------------------------------------------------
// SSE clients
// ---------------------------------------------------------------------------

const sseClients = new Set();

function sendSnapshot(res, token) {
  try {
    res.write(`data: ${JSON.stringify(buildSnapshot(token))}\n\n`);
  } catch {
    sseClients.delete(res);
  }
}

function broadcast() {
  for (const client of sseClients) {
    sendSnapshot(client, client.__token);
  }
}

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------

function sendJson(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(data)
  });
  res.end(data);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 1_000_000) {
        reject(new Error("body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".ino": "text/plain; charset=utf-8",
  ".map": "application/json",
  ".woff": "font/woff",
  ".woff2": "font/woff2"
};

function serveStatic(res, urlPath) {
  let rel = decodeURIComponent(urlPath.split("?")[0]);
  if (rel === "/" || rel === "") rel = "/index.html";
  const abs = path.normalize(path.join(ROOT, rel));
  if (abs !== ROOT && !abs.startsWith(ROOT + path.sep)) {
    sendJson(res, 403, { code: "forbidden", message: "Forbidden" });
    return;
  }
  fs.readFile(abs, (err, buf) => {
    if (err) {
      // Directory -> index.html fallback
      if (!path.extname(abs)) {
        const idx = path.join(abs, "index.html");
        fs.readFile(idx, (err2, buf2) => {
          if (err2) {
            sendJson(res, 404, { code: "not-found", message: "Not found" });
            return;
          }
          res.writeHead(200, { "Content-Type": MIME[".html"] });
          res.end(buf2);
        });
        return;
      }
      sendJson(res, 404, { code: "not-found", message: "Not found" });
      return;
    }
    const type = MIME[path.extname(abs).toLowerCase()] || "application/octet-stream";
    res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-cache" });
    res.end(buf);
  });
}

// ---------------------------------------------------------------------------
// Local "email" pages (mailbox + verification link)
// ---------------------------------------------------------------------------

function page(res, title, bodyHtml) {
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · OVERDRIVE</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;
    background: radial-gradient(1200px 600px at 20% -10%, #16324f 0%, #0b1220 55%, #070b14 100%);
    font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #f5f1e6; padding: 24px; }
  .card { width: min(560px, 100%); background: rgba(13, 20, 34, .92); border: 1px solid rgba(245,241,230,.14);
    border-radius: 18px; padding: 28px; box-shadow: 0 24px 60px rgba(0,0,0,.45); }
  h1 { margin: 0 0 6px; font-size: 22px; letter-spacing: .04em; text-transform: uppercase; }
  p { line-height: 1.55; color: #c9d3e4; margin: 10px 0; }
  .muted { font-size: 13px; color: #8b98ad; }
  .btn { display: inline-block; margin-top: 14px; padding: 12px 18px; border-radius: 12px; text-decoration: none;
    font-weight: 700; background: linear-gradient(180deg, #f7b733, #e09b12); color: #201603; border: 1px solid #ffd77a; }
  .btn.secondary { background: transparent; color: #f5f1e6; border-color: rgba(245,241,230,.3); }
  .ok { color: #57e389; font-weight: 700; }
  .bad { color: #ff7b72; font-weight: 700; }
  ul { list-style: none; padding: 0; margin: 14px 0 0; }
  li { border: 1px solid rgba(245,241,230,.12); border-radius: 12px; padding: 12px 14px; margin-bottom: 10px;
    display: flex; flex-wrap: wrap; gap: 8px 14px; align-items: center; justify-content: space-between; }
  code { background: rgba(255,255,255,.07); padding: 2px 6px; border-radius: 6px; font-size: 13px; }
  a { color: #2cd5cf; }
</style>
</head>
<body><div class="card">${bodyHtml}</div></body>
</html>`;
  res.writeHead(200, { "Content-Type": MIME[".html"], "Cache-Control": "no-store" });
  res.end(html);
}

function handleMailbox(res) {
  const outbox = loadOutbox();
  const rows = outbox.length
    ? outbox
        .map((m) => {
          const when = new Date(m.at).toLocaleString();
          return `<li>
            <div><strong>${escapeHtml(m.to)}</strong><div class="muted">${escapeHtml(when)}</div></div>
            <a class="btn" href="/verify-email?oobCode=${encodeURIComponent(m.code)}">Verify email</a>
          </li>`;
        })
        .join("")
    : `<li><div class="muted">No verification emails yet. Tap “Resend verification email” in the admin panel.</div></li>`;
  page(
    res,
    "Local mailbox",
    `<h1>Local mailbox</h1>
     <p class="muted">OVERDRIVE local backend — no real emails are sent. Open the verification link for the admin you just signed in with, then sign out and sign in again in the app.</p>
     <ul>${rows}</ul>
     <p><a class="btn secondary" href="/">Back to the stall board</a></p>`
  );
}

function handleVerifyEmail(res, code) {
  const oob = loadOob();
  const record = code ? oob[code] : null;
  let status = "bad";
  let heading = "Verification link invalid";
  let detail = "This link is invalid or has expired. Go back to the admin panel and tap “Resend verification email”.";
  let extra = "";

  if (record && record.exp > Date.now()) {
    const users = loadUsers();
    const user = users[record.uid];
    if (user) {
      user.emailVerified = true;
      user.verifiedAt = Date.now();
      saveUsers(users);
      delete oob[code];
      saveOob(oob);
      status = "ok";
      heading = "Email verified";
      detail = `${escapeHtml(user.email)} is now verified. Return to the stall board, sign out if you are still on the verify screen, then sign in again to unlock Stall Admin.`;
      extra = `<a class="btn" href="/">Back to the stall board</a>`;
    } else {
      detail = "This account no longer exists.";
    }
  }

  page(
    res,
    heading,
    `<h1><span class="${status}">${heading}</span></h1>
     <p>${detail}</p>
     ${extra}`
  );
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------

async function handleApi(req, res, pathname, searchParams) {
  // --- health ---
  if (pathname === "/__/health" && req.method === "GET") {
    sendJson(res, 200, { ok: true, backend: "overdrive-local", admins: ADMIN_EMAILS.length });
    return true;
  }

  // --- auth: sign in ---
  if (pathname === "/__/auth/signin" && req.method === "POST") {
    const body = await readBody(req);
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      sendJson(res, 400, { code: "auth/invalid-email", message: "The email address is badly formatted." });
      return true;
    }
    const users = loadUsers();
    const user = Object.entries(users).find(([, u]) => u && u.email === email);
    const valid =
      user &&
      password &&
      safeEqual(hashPassword(password, user[1].salt), user[1].hash);
    if (!valid) {
      sendJson(res, 401, {
        code: "auth/invalid-credential",
        message: "The supplied auth credential is incorrect or has expired."
      });
      return true;
    }
    const [uid, u] = user;
    const now = Date.now();
    const token = signToken({
      uid,
      email: u.email,
      verified: u.emailVerified === true,
      iat: now,
      exp: now + TOKEN_TTL_MS
    });
    sendJson(res, 200, {
      token,
      user: { uid, email: u.email, emailVerified: u.emailVerified === true }
    });
    return true;
  }

  // --- auth: send (local) verification email ---
  if (pathname === "/__/auth/send-verification" && req.method === "POST") {
    const body = await readBody(req);
    const payload = verifyToken(body.token);
    if (!payload) {
      sendJson(res, 401, { code: "auth/id-token-expired", message: "Token expired. Please sign in again." });
      return true;
    }
    const users = loadUsers();
    const u = users[payload.uid];
    if (!u) {
      sendJson(res, 401, { code: "auth/user-not-found", message: "User no longer exists." });
      return true;
    }
    const code = createVerificationCode(payload.uid, u.email);
    sendJson(res, 200, { ok: true, verifyPath: `/verify-email?oobCode=${code}` });
    return true;
  }

  // --- data snapshot (polling fallback) ---
  if (pathname === "/__/data" && req.method === "GET") {
    sendJson(res, 200, buildSnapshot(searchParams.get("token") || undefined));
    return true;
  }

  // --- data stream (SSE) ---
  if (pathname === "/__/data/stream" && req.method === "GET") {
    const token = searchParams.get("token") || undefined;
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no"
    });
    res.write(`retry: 2000\n\n`);
    sendSnapshot(res, token);
    res.__token = token;
    sseClients.add(res);
    const heartbeat = setInterval(() => {
      try {
        res.write(`: ping\n\n`);
      } catch {
        /* cleaned up on close */
      }
    }, 25000);
    req.on("close", () => {
      clearInterval(heartbeat);
      sseClients.delete(res);
    });
    return true;
  }

  // --- data write ---
  if (pathname.startsWith("/__/data/") && req.method === "PUT") {
    const segments = decodeURIComponent(pathname.slice("/__/data/".length))
      .split("/")
      .filter(Boolean)
      .map((s) => s.replace(/\./g, "")); // no dotted keys (RTDB forbids . $ # [ ])
    if (!segments.length) {
      sendJson(res, 400, { code: "invalid-argument", message: "Empty path." });
      return true;
    }
    const body = await readBody(req);
    const payload = verifyToken(body.token);
    if (!payload) {
      sendJson(res, 401, { code: "auth/id-token-expired", message: "Token expired. Please sign in again." });
      return true;
    }
    if (!isAdminPayload(payload)) {
      sendJson(res, 401, { code: "permission_denied", message: "Permission denied" });
      return true;
    }
    const value = Object.prototype.hasOwnProperty.call(body, "value") ? body.value : null;
    const check = validateWrite(segments, value);
    if (!check.ok) {
      sendJson(res, check.code === "permission_denied" ? 401 : 400, {
        code: check.code,
        message: check.message
      });
      return true;
    }

    if (value === null || value === undefined) {
      // delete leaf
      const [head, ...rest] = segments;
      const deleteAt = (node, segs) => {
        if (!segs.length) return null;
        const [k, ...tail] = segs;
        if (node && typeof node === "object" && k in node) {
          const copy = { ...node };
          const child = deleteAt(copy[k], tail);
          if (child === null) delete copy[k];
          else copy[k] = child;
          return copy;
        }
        return node;
      };
      db = { ...db, [head]: deleteAt(db[head], rest) };
      if (db[head] === null) delete db[head];
    } else {
      const [head, ...rest] = segments;
      const rootClone = { ...db };
      rootClone[head] = setAtPath(db[head] ?? {}, rest, value);
      db = rootClone;
    }

    persistDb();
    broadcast();
    sendJson(res, 200, { ok: true });
    return true;
  }

  return false;
}

function handlePageRoutes(res, pathname, searchParams) {
  if (pathname === "/mailbox") {
    handleMailbox(res);
    return true;
  }
  if (pathname === "/verify-email") {
    handleVerifyEmail(res, searchParams.get("oobCode") || "");
    return true;
  }
  return false;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  try {
    if (url.pathname.startsWith("/__/")) {
      const handled = await handleApi(req, res, url.pathname, url.searchParams);
      if (!handled) sendJson(res, 404, { code: "not-found", message: "Unknown API route" });
      return;
    }
    if (handlePageRoutes(res, url.pathname, url.searchParams)) return;
    if (req.method === "GET" || req.method === "HEAD") {
      serveStatic(res, url.pathname);
      return;
    }
    sendJson(res, 405, { code: "method-not-allowed", message: "Method not allowed" });
  } catch (err) {
    console.error("[error]", err && err.message ? err.message : err);
    if (!res.headersSent) {
      sendJson(res, 500, { code: "internal", message: "Internal server error" });
    } else {
      try {
        res.end();
      } catch {
        /* ignore */
      }
    }
  }
});

server.listen(PORT, HOST, () => {
  console.log("──────────────────────────────────────────────────────────");
  console.log("  OVERDRIVE local backend (Firebase-compatible)");
  console.log("──────────────────────────────────────────────────────────");
  console.log(`  Site:      http://localhost:${PORT}/`);
  console.log(`  Mailbox:   http://localhost:${PORT}/mailbox`);
  console.log(`  Admins:    ${ADMIN_EMAILS.join(", ")}`);
  console.log(`  Password:  ${ADMIN_PASSWORD}`);
  console.log("──────────────────────────────────────────────────────────");
  console.log("  Data persists in ./local-server-data/ (gitignored).");
});
