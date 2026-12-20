// OVERDRIVE runtime configuration
//
// This site runs ONLY on Firebase Authentication + Firebase Realtime Database.
// There is no Demo Mode, no localStorage backend, and no client-side password gate.
//
// Setup (full steps in SETUP.md):
// 1. Create a free Firebase project (Spark plan, no card required).
// 2. Enable Authentication -> Email/Password and create the 3 admin accounts.
// 3. Create a Realtime Database and import database.seed.json.
// 4. Publish database.rules.json (after replacing YOUR_ESP32_UID).
// 5. Paste your Firebase Web App config into `firebase` below.
//
// Until the placeholder values below are replaced, the public board shows a
// "Setup needed" notice and Stall Admin sign-in stays locked.

window.HOOP_BLITZ_CONFIG = {
  eventName: "OVERDRIVE",
  eventDate: "Dec 25, 2026",
  stallTagline: "Food, games, and a whole lot of fun. Live scores and instant alerts.",
  currency: "₹",
  enableGoogleSignIn: true,

  // Admin allowlist. Checked in app.js before unlocking the dashboard and
  // enforced again by database.rules.json for every write.
  adminEmails: [
    "vaibhavthegoat123@gmail.com",
    "nimit3956@gmail.com",
    "administrator.overdrive@gmail.com"
  ],

  // Paste your Firebase Web App config here
  // (Firebase Console -> Project settings -> General -> Your apps -> Web app).
  firebase: {
    apiKey: "YOUR_FIREBASE_API_KEY",
    authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
    databaseURL: "https://YOUR_PROJECT_ID-default-rtdb.firebaseio.com",
    projectId: "YOUR_PROJECT_ID",
    storageBucket: "YOUR_PROJECT_ID.appspot.com",
    messagingSenderId: "YOUR_MESSAGING_SENDER_ID",
    appId: "YOUR_APP_ID"
  }
};
