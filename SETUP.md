# OVERDRIVE — Setup & Deployment Guide

This site runs **only on Firebase Authentication + Firebase Realtime Database**. There is no Demo Mode, no local-storage backend, and no client-side password check. Two ways to run it: the bundled **local backend** (section 0 — works immediately, no Google account) or a **real Firebase project** (sections 1–5, for GitHub Pages / event day). Until one of the two is connected, the public board shows a short "not connected" notice and Stall Admin stays locked.

> **Secrets:** This repository is public. Never commit the shared stall admin password, Wi-Fi credentials, or the ESP32 device password. Share the admin password with the three admins privately (and change it in the Firebase Console whenever needed).

---

## 0. Fastest path — local backend (no Google account needed)

If you just want Stall Admin sign-in and live updates working **right now** (preview, practice, event-day dry runs), run the bundled Firebase-compatible backend instead of a Google Firebase project:

```bash
node local-server.js
```

```
──────────────────────────────────────────────────────────
  OVERDRIVE local backend (Firebase-compatible)
──────────────────────────────────────────────────────────
  Site:      http://localhost:4173/
  Mailbox:   http://localhost:4173/mailbox
  Admins:    vaibhavthegoat123@gmail.com, nimit3956@gmail.com, administrator.overdrive@gmail.com
  Password:  Overdrive-xxxxxxxx        (also saved to local-server-data/admin-password.txt)
──────────────────────────────────────────────────────────
```

What you get (config.js is already set to `localBackend: true`):

- **Email/Password sign-in** for the three allowlisted admins (Google sign-in stays off locally).
- **The real email-verification gate**: sign in → the panel asks to verify → tap **Resend verification email** (the local mailbox opens at `/mailbox`) → click the link → sign out → sign in again → dashboard unlocks.
- **The same protection as `database.rules.json`**: only allowlisted, email-verified admins can write; `adminNotes` is admin-only; scores/winners are rejected when the game's mode does not match; forged or expired tokens get `Permission denied`.
- **Live updates** across tabs (Server-Sent Events with an automatic polling fallback).
- **Persistence** in `local-server-data/` (gitignored). Delete that folder to reset to `database.seed.json` with fresh admin accounts.

Run the integration tests with:

```bash
npm install --no-save jsdom
node local-server.js --port 4199 &
OVERDRIVE_TEST_BASE=http://127.0.0.1:4199 node firebase-shim.test.js
```

**Switching to real Firebase later:** paste your Web App config into `firebase` in `config.js`, set `localBackend: false`, and set `enableGoogleSignIn: true` if you enable the Google provider — then follow sections 1–5 below. `firebase-shim.js` becomes a no-op automatically.

---

## 1. Create the Firebase project (Spark plan — no card)

1. Open the [Firebase Console](https://console.firebase.google.com/) and create a project (for example `overdrive-2026`). Keep the **Spark (Free)** plan.
2. Go to **Build → Realtime Database → Create Database**:
   - Pick the closest region (for example `asia-southeast1` for India).
   - Start in **Locked mode** (you will publish the rules below).
3. Go to **Build → Authentication → Get Started**:
   - Enable **Email/Password**.
   - (Optional) Enable **Google** if admins should be able to use "Continue with Google". Google accounts arrive with a verified email, so the allowlist still applies.

## 2. Create the admin accounts

Under **Authentication → Users → Add user**, create these three accounts:

| Admin email | Password |
| --- | --- |
| `vaibhavthegoat123@gmail.com` | shared stall admin password (same for all three admins) |
| `nimit3956@gmail.com` | shared stall admin password |
| `administrator.overdrive@gmail.com` | shared stall admin password |

Firebase does not let you tick "email verified" in the Console for Email/Password users, and `database.rules.json` requires `email_verified === true`. The app handles this for you:

1. Open the site, tap the `OVERDRIVE` header logo **8 times** (or add `#admin` to the URL), and sign in with an admin email and the shared password.
2. The panel shows **"Verify your email to unlock Stall Admin."** Tap **Resend verification email**.
3. Open the verification link in that admin's inbox (check Spam/Promotions too), then tap **Sign out** in the panel and sign in again.
4. The dashboard now opens. Repeat for each of the three admins.

> Sign in again after verifying so Firebase issues a fresh token with `email_verified: true`; the database rules check that token on every write.

### ESP32 device account

Create one extra Email/Password user for the hardware (for example `esp32-hoop@your-stall.local`) with its own strong password. Open **Authentication → Users**, copy that user's **UID**, and replace `YOUR_ESP32_UID` in `database.rules.json` with it. Delete the user instead of reusing an admin account.

## 3. Realtime Database: seed data + rules

### Seed data (new projects)

1. In the Console open **Realtime Database → Data** and use the **⋮ → Import JSON** menu.
2. Import `database.seed.json` from this repository. It creates the default `games` and `menu` nodes.

The seed defines three game modes:

| Mode | Games | Behaviour |
| --- | --- | --- |
| `high-score` | Hoop Blitz (`basketball`), Balloon Darts (`balloon-darts`) | Ranked numeric high scores: high-score shields, leaderboard, podium, high-score alerts. |
| `winners` | 10 Sec Stop (`10-sec-stop`) | Public list of successful players with **Number of tries**, **Scored at** (date & time), and **Reward won**. No numeric score, not on the leaderboard. |
| `none` | Foosball, Wire Game (ring toss), Bottle Knocker | No scores or high scores anywhere. Shown as "No scores kept" cards, excluded from the admin Scores tab. |

**Already have a live database?** Do not wipe it. Add `"mode": "high-score"`, `"mode": "winners"`, or `"mode": "none"` to each game under `games` in the Console (values above). Games without a `mode` fall back to the defaults hard-coded in `app.js`, but adding the field explicitly is recommended so the rules can enforce it.

### Security rules

1. Replace `YOUR_ESP32_UID` in `database.rules.json` with the ESP32 user's UID.
2. In the Console open **Realtime Database → Rules**, paste the whole `database.rules.json`, and click **Publish**.

What the rules enforce:

- Public read access to `games`, `menu`, `scores`, `winners`, and `announcement`. `adminNotes` is admin-only.
- All admin writes require an allowlisted, email-verified admin (`vaibhavthegoat123@gmail.com`, `nimit3956@gmail.com`, `administrator.overdrive@gmail.com`).
- `games` accepts only `mode` values `high-score`, `winners`, or `none`.
- `scores` entries can only be written for games whose mode is `high-score`. The ESP32 UID may only append new `basketball` entries with player `Anonymous`.
- `winners` entries can only be written by admins and only for games whose mode is `winners`. Required fields: `game`, `player`, `tries` (1–999), `scoredAt` (epoch ms), `reward`, `timestamp`.

## 4. Connect the website

1. In the Console open **Project settings → General → Your apps**, create (or select) the **Web app** (`</>`), and copy its `firebaseConfig` values.
2. Paste them into `config.js`:

```js
firebase: {
  apiKey: "AIza...",
  authDomain: "your-project-id.firebaseapp.com",
  databaseURL: "https://your-project-id-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "your-project-id",
  storageBucket: "your-project-id.appspot.com",
  messagingSenderId: "1234567890",
  appId: "1:1234567890:web:abcdef123456"
}
```

Use the exact `databaseURL` shown in the Console (the region appears in it for databases outside `us-central1`). The admin allowlist in `config.js` must stay in sync with the emails in `database.rules.json`.

3. **Authorized domain for Google sign-in / auth redirects:** go to **Authentication → Settings → Authorized domains → Add domain** and add your GitHub Pages host, `<your-github-username>.github.io`. (`localhost` is already listed for local testing.)

## 5. Publish on GitHub Pages

1. Create a **public** repository named `OVERDRIVE` on GitHub.
2. Push this folder to the `main` branch. Files that must be included: `index.html`, `styles.css`, `app.js`, `animations.js`, `config.js`, `database.rules.json`, `database.seed.json`, `favicon.svg`, `sw.js`, `assets/`, `esp32/`, `SETUP.md`, `README.md`.
3. In the repository open **Settings → Pages → Build and deployment**:
   - **Source:** Deploy from a branch
   - **Branch:** `main` / `/ (root)` → **Save**
4. Wait a minute for the deploy, then open `https://<your-github-username>.github.io/OVERDRIVE/`.

## 6. Flash the ESP32 score uploader

Open `esp32/hoop_blitz_esp32_38pin.ino` in the Arduino IDE and fill in the placeholders at the top of the file:

- `WIFI_SSID` / `WIFI_PASSWORD` — stall Wi-Fi (keep these out of the repository; fill them only in your local copy of the sketch).
- `FIREBASE_API_KEY` — the `apiKey` from your Web App config (or any Web API key from **Project settings → General → Web API Key**).
- `FIREBASE_DB_URL` — your Realtime Database URL, e.g. `https://your-project-id-default-rtdb.asia-southeast1.firebasedatabase.app` (no trailing slash).
- `ESP32_AUTH_EMAIL` / `ESP32_AUTH_PASS` — the dedicated ESP32 user created in step 2 (its password goes only in the sketch, never in this repo).

Flash `hoop_blitz_esp32_38pin.ino` **only on the 38-pin ESP32 (`COM4`)**. Keep the **30-pin ESP32 (`COM3`)** strictly on TF-Luna LiDAR, 7-segment display, and ESP-NOW. The sketch signs in, then POSTs new entries to `/scores.json`: `{ game: "basketball", score, player: "Anonymous", isAnonymous: true, source: "esp32" }`. The rules only accept it while `games/basketball/mode` is `high-score`.

## 7. Opening the hidden admin panel

There are **no visible Admin buttons** on the public site.

- Tap the `OVERDRIVE` logo text in the top-left header **8 times quickly** (each tap within about 3.5 seconds of the previous one), or open the URL with `#admin` at the end.

## 8. Test checklist

1. **Unconfigured state (before pasting config):** the sync pill reads **Setup needed**, the boards show the "not connected" notice, and opening Stall Admin shows **Live backend not connected** with the sign-in fields locked. There is no Demo Mode or local login anywhere.
2. **Hidden login + wrong password:** with Firebase configured, tap the logo 8 times, enter an allowlisted email with a wrong password → "Incorrect email or password. Please try again." An email that is not on the allowlist is rejected before any request is sent.
3. **Email verification flow:** sign in with a freshly created admin → "Verify your email to unlock Stall Admin." appears → tap **Resend verification email** → open the link from the inbox → **Sign out** → sign in again → dashboard opens.
4. **Stock toggle + live alert:** in **Menu & Stock**, switch `Maggi` to **Out of Stock** and confirm the public board immediately shows the sold-out state and a toast/banner.
5. **10 Sec Stop winner record:** in **Scores**, pick `10 Sec Stop`. The form now asks for **Number of tries**, **Scored at**, and **Reward won** instead of a numeric score. Save one entry → the public **Successful Players** panel lists the name, "N tries", the scored-at time, and the reward, newest first. It must not appear in the leaderboard or change Hoop Blitz's hero score.
6. **No-score games:** Foosball, Wire Game, and Bottle Knocker appear under **Just for Fun** with a "No scores kept" badge. They have no filter buttons, no leaderboard rows, and do not appear in the admin Scores game picker.
7. **High score + podium:** add a Balloon Darts high score in **Scores** → it appears on the Balloon Darts shield and leaderboard. Hoop Blitz hero score comes from `basketball` only.
8. **Add a game:** in **Games**, add a game with each score-tracking option. `No scores` games show under Just for Fun; `High score table` and `Successful players` games appear in the Scores picker with the right fields.
9. **ESP32 upload:** send a test score (for example `55`) over Serial Monitor (`115200` baud) on COM4 → Hoop Blitz updates live.
10. **Rules lock:** from a non-admin session (or with the ESP32 token for a non-basketball path), a write to `/menu.json` or `/winners.json` is rejected with `401 Permission denied`.

## Data model reference

```
games/{gameId}:   { name, source: "esp32"|"manual", mode: "high-score"|"winners"|"none", icon, tagline, active, order }
menu/{itemId}:    { name, description, price, status: "in_stock"|"low_stock"|"out_of_stock", order }
scores/{id}:      { game, score, player, isAnonymous, source: "esp32"|"admin", timestamp }        // high-score games only
winners/{id}:     { game, player, isAnonymous, tries, scoredAt, reward, timestamp }                 // winners games only (e.g. 10-sec-stop)
announcement:     { message, timestamp }
adminNotes/{id}:  "private note"                                                                    // admin-only read/write
```
