# OVERDRIVE — Christmas Carnival Stall Board

Live stall board for **OVERDRIVE** (December 25, 2026): high scores, 10 Sec Stop winner records, menu and stock status, and instant stall alerts. Built as a zero-build static site (HTML + CSS + vanilla JS) on **Firebase Authentication** and **Firebase Realtime Database** — with a bundled **Firebase-compatible local backend** (`local-server.js`) so admin sign-in and live updates work even without a Google Firebase project.

## What is on the board

- **Beat the High Score** — only genuinely scored games get shields: **Hoop Blitz** (auto-synced from ESP32) and **Balloon Darts** (entered by an admin). New games added with the "High score table" option appear here too.
- **Leaderboard** — ranked high scores for high-score games only, with filters, sorting, and a top-three podium.
- **10 Sec Stop — Successful Players** — every winner is recorded with their name, **Number of tries** ("3 tries"), **Scored at** (date and time), and **Reward won**. No numeric score is kept and winners never enter the leaderboard.
- **Just for Fun** — Foosball, Wire Game (ring toss), and Bottle Knocker are listed with a "No scores kept" badge. They have no score or high-score options anywhere in the app, including the admin panel.
- **Menu & Stock** — live snack menu with prices and In Stock / Low Stock / Out of Stock status.
- **Alerts** — new high scores, sold-out items, and admin announcements reach open phones as banners and browser notifications.

## Hidden admin panel

There are no visible admin buttons. Tap the `OVERDRIVE` logo in the header **8 times quickly**, or open the site with `#admin` at the end of the URL. Admin access is restricted to three allowlisted, email-verified accounts:

- `vaibhavthegoat123@gmail.com`
- `nimit3956@gmail.com`
- `administrator.overdrive@gmail.com`

Sign-in is handled by Firebase Authentication (Email/Password and optional Google). Admins can manage menu items and stock, add high scores, record 10 Sec Stop winners (tries, scored-at time, reward won), add or hide games with a chosen score mode, and broadcast announcements. Anonymous winners and scores can carry a private admin note that visitors cannot read.

## Project files

| File | Purpose |
| --- | --- |
| `index.html`, `styles.css`, `app.js`, `animations.js` | The site (mobile-first, Motion-powered reveals) |
| `config.js` | Event text, admin allowlist, local/real Firebase switch, and your Firebase Web App config |
| `local-server.js`, `firebase-shim.js` | Local Firebase-compatible backend (Auth + Realtime Database + verification mailbox) — `node local-server.js` |
| `firebase-shim.test.js` | Integration test for the local backend + shim (needs `npm install --no-save jsdom`) |
| `database.rules.json` | Realtime Database security rules (allowlist + email verification + game-mode enforcement) |
| `database.seed.json` | Default games (with score modes) and menu, for import in the Firebase Console |
| `esp32/hoop_blitz_esp32_38pin.ino` | 38-pin ESP32 score uploader for Hoop Blitz |
| `SETUP.md` | Step-by-step Firebase, GitHub Pages, and ESP32 setup + test checklist |

## Quick start

**Local backend (works immediately, no Google account):**

```bash
node local-server.js
```

Open `http://localhost:4173/`, tap the `OVERDRIVE` logo 8 times (or add `#admin`), and sign in with an allowlisted admin email — the password is printed on first run (also stored in `local-server-data/admin-password.txt`). Verification emails land in the local mailbox at `/mailbox`.

**Real Firebase / GitHub Pages:** full instructions live in [`SETUP.md`](./SETUP.md). In short:

1. Create a free Firebase project, enable **Email/Password** auth, and create the three admin users.
2. Create a **Realtime Database**, import `database.seed.json`, and publish `database.rules.json` (with your ESP32 user's UID).
3. Paste your Web App config into `config.js` and add `<your-username>.github.io` to **Authentication → Settings → Authorized domains**.
4. Push to the `main` branch of this repository and enable **Settings → Pages → `main` / `/ (root)`**.
5. Flash the ESP32 sketch with your Wi-Fi and ESP32 device credentials.

> The shared stall admin password and all Wi-Fi/ESP32 passwords are kept out of this repository on purpose. Share them privately with the admins.

## Preview locally

```powershell
python -m http.server 4173 --bind 127.0.0.1
```

Then open `http://127.0.0.1:4173/`.
