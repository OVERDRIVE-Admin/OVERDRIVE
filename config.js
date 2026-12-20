// OVERDRIVE runtime configuration
//
// This site runs on Firebase Authentication + Firebase Realtime Database.
// There is no Demo Mode, no localStorage backend, and no client-side password gate.
//
// TWO WAYS TO RUN (see SETUP.md):
//
// A) LOCAL BACKEND (default, works right now — no Google account needed):
//    Start `node local-server.js` and open the site. firebase-shim.js serves a
//    Firebase-compatible Auth + Realtime Database from your own machine:
//    admin sign-in, email verification (via /mailbox), rules-style write
//    protection, and live updates all work. The three admin accounts below are
//    auto-created on first boot — the password is printed by the server and
//    stored in local-server-data/admin-password.txt.
//
// B) REAL FIREBASE (for GitHub Pages / event day):
//    1. Create a free Firebase project (Spark plan, no card required).
//    2. Enable Authentication -> Email/Password and create the 3 admin accounts.
//    3. Create a Realtime Database and import database.seed.json.
//    4. Publish database.rules.json (after replacing YOUR_ESP32_UID).
//    5. Paste your Firebase Web App config into `firebase` below and set
//       localBackend: false. Re-enable enableGoogleSignIn if you also enable
//       the Google provider in the Firebase Console.
//
// Until a real config is pasted (or the local server is running), the public
// board shows a "Setup needed" notice and Stall Admin sign-in stays locked.

window.HOOP_BLITZ_CONFIG = {
  eventName: "OVERDRIVE",
  eventDate: "Dec 25, 2026",
  stallTagline: "Food, games, and a whole lot of fun. Live scores and instant alerts.",
  currency: "₹",

  // Google sign-in needs a real Firebase project + Google provider.
  // The local backend only supports Email/Password.
  enableGoogleSignIn: false,

  // Admin allowlist. Checked in app.js before unlocking the dashboard and
  // enforced again by database.rules.json (real Firebase) or local-server.js
  // (local backend) for every write.
  adminEmails: [
    "vaibhavthegoat123@gmail.com",
    "nimit3956@gmail.com",
    "administrator.overdrive@gmail.com"
  ],

  // true  -> use the Firebase-compatible local backend (local-server.js + firebase-shim.js)
  // false -> use the real Firebase SDK below (paste your Web App config first)
  localBackend: true,

  // Paste your Firebase Web App config here when switching to real Firebase
  // (Firebase Console -> Project settings -> General -> Your apps -> Web app),
  // then set localBackend to false. The values below are local placeholders
  // that satisfy the config check while localBackend is true.
  firebase: {
    apiKey: "local-overdrive-key",
    authDomain: "localhost",
    databaseURL: "https://overdrive-local.firebaseio.com",
    projectId: "overdrive-local",
    storageBucket: "overdrive-local.appspot.com",
    messagingSenderId: "000000000000",
    appId: "1:000000000000:web:local"
  }
};
