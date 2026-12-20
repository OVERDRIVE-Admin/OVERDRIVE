/**
 * Integration test for firebase-shim.js against local-server.js.
 *
 * Simulates the browser environment (jsdom) exactly as index.html sets it up:
 * config.js -> firebase-shim.js, then drives the same calls app.js makes:
 * initializeApp, onAuthStateChanged, signInWithEmailAndPassword,
 * sendEmailVerification, ref().on("value"), ref().set / .remove.
 *
 * Run (needs the server running first):
 *   node local-server.js --port 4199 &
 *   npm install --no-save jsdom
 *   OVERDRIVE_TEST_BASE=http://127.0.0.1:4199 node firebase-shim.test.js
 */
"use strict";

const fs = require("fs");
const path = require("path");
const assert = require("assert");
const { JSDOM } = require("jsdom");

const BASE = process.env.OVERDRIVE_TEST_BASE || "http://127.0.0.1:4199";
const ADMIN_EMAIL = "vaibhavthegoat123@gmail.com";
const ADMIN_PASSWORD = process.env.OVERDRIVE_TEST_PASSWORD ||
  fs.readFileSync(path.join(__dirname, "local-server-data", "admin-password.txt"), "utf8").trim();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(pathname, options) {
  const res = await fetch(BASE + pathname, options);
  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = text; // HTML pages (mailbox / verify-email)
  }
  return { status: res.status, body, text };
}

async function main() {
  // --- boot the page environment ------------------------------------------
  const dom = new JSDOM("<!doctype html><html><body></body></html>", {
    url: BASE + "/",
    pretendToBeVisual: true,
    runScripts: "outside-only" // enables window.eval for config.js + shim
  });
  const { window } = dom;

  // Browser APIs jsdom lacks; wire to Node + the local server.
  window.TextDecoder = TextDecoder;
  window.fetch = (url, opts) => fetch(new URL(url, BASE), opts);
  window.open = () => null; // popup stub (verification link is fetched below)
  // EventSource is intentionally left undefined -> shim uses polling fallback,
  // which the SSE path covers separately (see curl test / live browser).

  const configSrc = fs.readFileSync(path.join(__dirname, "config.js"), "utf8");
  const shimSrc = fs.readFileSync(path.join(__dirname, "firebase-shim.js"), "utf8");
  window.eval(configSrc);
  assert.strictEqual(window.HOOP_BLITZ_CONFIG.localBackend, true, "config.localBackend must be true");
  window.eval(shimSrc);

  const firebase = window.firebase;
  assert.ok(firebase && firebase.__localBackend, "shim must install window.firebase");

  // --- app-style wiring -----------------------------------------------------
  const app = firebase.initializeApp(window.HOOP_BLITZ_CONFIG.firebase);
  assert.ok(app, "initializeApp returns an app");
  assert.strictEqual(firebase.apps.length, 1, "firebase.apps has one app");

  const auth = firebase.auth();
  const db = firebase.database();

  const authStates = [];
  auth.onAuthStateChanged((user) => authStates.push(user));

  const snapshots = { games: null, menu: null, scores: null, winners: null, announcement: null, adminNotes: null };
  const waitFor = {};
  const waiters = {};
  for (const key of Object.keys(snapshots)) {
    waiters[key] = new Promise((resolve) => {
      waitFor[key] = resolve;
    });
    db.ref(key).on("value", (snap) => {
      snapshots[key] = snap.val();
      if (waitFor[key]) {
        waitFor[key]();
        waitFor[key] = null;
      }
    });
  }

  // Initial anonymous snapshot arrives over polling.
  await Promise.race([
    Promise.all(Object.values(waiters).map((p, i) => p || Promise.resolve())),
    sleep(8000).then(() => {
      throw new Error("timed out waiting for initial snapshot");
    })
  ]);
  assert.strictEqual(snapshots.games.basketball.name, "Hoop Blitz", "seed games loaded");
  assert.strictEqual(snapshots.menu.maggi.status, "in_stock", "seed menu loaded");
  assert.strictEqual(snapshots.adminNotes, null, "anonymous snapshot must not include adminNotes");
  console.log("  ✓ initial live snapshot (anonymous)");

  // Wrong password -> Firebase-style error code.
  let threw = null;
  try {
    await auth.signInWithEmailAndPassword(ADMIN_EMAIL, "definitely-wrong");
  } catch (err) {
    threw = err;
  }
  assert.ok(threw, "wrong password must reject");
  assert.strictEqual(threw.code, "auth/invalid-credential");
  console.log("  ✓ wrong password rejected with auth/invalid-credential");

  // Sign in (unverified) -> auth listener fires, dashboard stays locked upstream.
  const cred = await auth.signInWithEmailAndPassword(ADMIN_EMAIL, ADMIN_PASSWORD);
  assert.strictEqual(cred.user.email, ADMIN_EMAIL);
  assert.strictEqual(cred.user.emailVerified, false, "fresh admin starts unverified");
  await sleep(50);
  assert.strictEqual(authStates.length >= 2, true, "onAuthStateChanged fired");
  assert.strictEqual(auth.currentUser.email, ADMIN_EMAIL);
  console.log("  ✓ sign-in as unverified admin");

  // Unverified admin cannot write (database.rules.json requires email_verified).
  let writeErr = null;
  try {
    await db.ref("menu/maggi/status").set("out_of_stock");
  } catch (err) {
    writeErr = err;
  }
  assert.ok(writeErr && writeErr.code === "permission_denied", "unverified write denied");
  console.log("  ✓ unverified admin write denied (permission_denied)");

  // Resend verification -> local mailbox link; open it like a click would.
  await cred.user.sendEmailVerification();
  const inbox = await api("/mailbox");
  assert.ok(inbox.status === 200 && inbox.body.includes(ADMIN_EMAIL), "mailbox lists the admin");
  const match = inbox.body.match(/\/verify-email\?oobCode=([A-Za-z0-9_-]+)/);
  assert.ok(match, "mailbox contains a verification link");
  const verifiedPage = await api(match[0]);
  assert.ok(verifiedPage.body.includes("Email verified"), "verification link works");
  console.log("  ✓ verification email issued and link opens");

  // Sign out + sign in again -> fresh token with emailVerified: true.
  await auth.signOut();
  await sleep(50);
  assert.strictEqual(auth.currentUser, null, "signed out");
  const cred2 = await auth.signInWithEmailAndPassword(ADMIN_EMAIL, ADMIN_PASSWORD);
  assert.strictEqual(cred2.user.emailVerified, true, "verified after re-sign-in");
  console.log("  ✓ re-sign-in reports emailVerified: true");

  // After sign-in the stream reconnects with the admin token -> adminNotes appear.
  await sleep(5000);
  assert.ok(snapshots.adminNotes && typeof snapshots.adminNotes === "object", "admin sees adminNotes");
  console.log("  ✓ adminNotes delivered to verified admin only");

  // Writes now work and round-trip through listeners (public data).
  await db.ref("menu/maggi/status").set("low_stock");
  await sleep(5000);
  assert.strictEqual(snapshots.menu.maggi.status, "low_stock", "write reflected to listener");
  console.log("  ✓ stock update propagates to listeners");

  await db.ref("announcement").set({ message: "Shim integration test", timestamp: Date.now() });
  await sleep(5000);
  assert.strictEqual(snapshots.announcement.message, "Shim integration test");
  await db.ref("announcement").remove();
  await sleep(5000);
  assert.strictEqual(snapshots.announcement, null, "announcement cleared");
  console.log("  ✓ announcement set + remove round-trip");

  // Mode rules still apply through the shim (no-score game rejected).
  let modeErr = null;
  try {
    await db.ref("scores/shim-test").set({ game: "foosball", score: 1, player: "X", timestamp: 1 });
  } catch (err) {
    modeErr = err;
  }
  assert.ok(modeErr && modeErr.code === "permission_denied", "mode rule enforced");
  console.log("  ✓ game-mode rules enforced through the shim");

  // --- leave the database clean --------------------------------------------
  await db.ref("menu/maggi/status").set("in_stock");
  await auth.signOut();
  console.log("\nALL SHIM TESTS PASSED");
  window.close();
  process.exit(0);
}

main().catch((err) => {
  console.error("SHIM TEST FAILED:", err);
  process.exit(1);
});
