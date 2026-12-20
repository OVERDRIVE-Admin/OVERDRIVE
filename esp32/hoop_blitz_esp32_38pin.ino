/*
  OVERDRIVE / Hoop-Blitz — 38-Pin ESP32 (COM4) Cloud Score Uploader
  -----------------------------------------------------------------
  STRICT HARDWARE SPLIT:
  - 38-pin ESP32 (COM4): Wi-Fi + ESP-NOW receiver + HTTPS score upload (THIS SKETCH).
  - 30-pin ESP32 (COM3): TF-Luna LiDAR + 7-segment display + ESP-NOW sender ONLY.
                         DO NOT add Wi-Fi or HTTPClient code to the 30-pin board.

  HOW IT STAYS NON-BLOCKING:
  - Core 1 (Arduino loop()) uses millis() only — zero delay(), never waits on TLS.
  - Scores are queued via a FreeRTOS queue to a background worker task on Core 0.
  - Authenticates using a restricted Firebase Auth account (YOUR_ESP32_UID) whose
    Security Rules ONLY allow appending new "basketball" scores as "Anonymous".
    It CANNOT read adminNotes, edit/delete scores, or change prices/stock.

  REQUIRED LIBRARIES (Arduino Library Manager):
  - Built-in: WiFi.h, HTTPClient.h, WiFiClientSecure.h
  - Install:  ArduinoJson (v6 or v7)
*/

#include <WiFi.h>
#include <HTTPClient.h>
#include <WiFiClientSecure.h>
#include <ArduinoJson.h>

// ---------------- CONFIG (EDIT THESE) ----------------
const char* WIFI_SSID     = "YOUR_WIFI_NAME";
const char* WIFI_PASSWORD = "YOUR_WIFI_PASSWORD";

// From Firebase Console -> Project Settings -> Web API Key
const char* FIREBASE_API_KEY = "YOUR_FIREBASE_API_KEY";

// From Firebase Console -> Realtime Database (no trailing slash!)
const char* FIREBASE_DB_URL  = "https://YOUR_PROJECT_ID-default-rtdb.firebaseio.com";

// Dedicated restricted ESP32 user created in Firebase Auth (Email/Password)
const char* ESP32_AUTH_EMAIL = "esp32-hoop@your-stall.local";
const char* ESP32_AUTH_PASS  = "CHANGE_TO_A_STRONG_PASSWORD";

// Retry & token refresh intervals (milliseconds)
const unsigned long WIFI_RETRY_MS    = 8000;
const unsigned long TOKEN_REFRESH_MS = 45UL * 60UL * 1000UL; // 45 min (tokens expire at 60 min)
const unsigned long UPLOAD_COOLDOWN  = 600;
// -----------------------------------------------------

struct ScoreJob {
  int score;
  unsigned long queuedAtMs;
};

QueueHandle_t scoreQueue = nullptr;
String firebaseIdToken = "";
unsigned long lastTokenMs = 0;
unsigned long lastWifiAttemptMs = 0;
unsigned long lastPostMs = 0;

// Call this from your ESP-NOW receive callback or round-end handler!
// Safe to call from loop() or Core 1 without blocking.
bool queueHoopBlitzScore(int finalScore) {
  if (finalScore < 0 || finalScore > 9999 || scoreQueue == nullptr) {
    return false;
  }
  ScoreJob job{ finalScore, millis() };
  return xQueueSend(scoreQueue, &job, 0) == pdTRUE;
}

// Authenticates the restricted ESP32 Firebase user and caches its ID token.
bool refreshFirebaseToken() {
  if (WiFi.status() != WL_CONNECTED) return false;

  WiFiClientSecure client;
  client.setInsecure(); // Keeps setup cardless/simple; pin Firebase root CA for strict TLS.

  HTTPClient http;
  String authUrl = String("https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=") + FIREBASE_API_KEY;
  if (!http.begin(client, authUrl)) return false;

  http.setTimeout(6000);
  http.addHeader("Content-Type", "application/json");

  JsonDocument reqDoc;
  reqDoc["email"] = ESP32_AUTH_EMAIL;
  reqDoc["password"] = ESP32_AUTH_PASS;
  reqDoc["returnSecureToken"] = true;

  String reqBody;
  serializeJson(reqDoc, reqBody);

  int code = http.POST(reqBody);
  bool ok = false;

  if (code == 200) {
    JsonDocument resDoc;
    if (deserializeJson(resDoc, http.getString()) == DeserializationError::Ok) {
      const char* token = resDoc["idToken"];
      if (token && strlen(token) > 20) {
        firebaseIdToken = String(token);
        lastTokenMs = millis();
        ok = true;
        Serial.println("[CLOUD] Firebase ESP32 token refreshed.");
      }
    }
  } else {
    Serial.printf("[CLOUD] Auth failed HTTP %d: %s\n", code, http.getString().c_str());
  }

  http.end();
  return ok;
}

// Posts a validated basketball score to /scores.json (append-only via POST).
bool postScoreToFirebase(int score) {
  if (WiFi.status() != WL_CONNECTED) return false;

  if (firebaseIdToken.isEmpty() || (millis() - lastTokenMs > TOKEN_REFRESH_MS)) {
    if (!refreshFirebaseToken()) return false;
  }

  WiFiClientSecure client;
  client.setInsecure();

  HTTPClient http;
  String url = String(FIREBASE_DB_URL) + "/scores.json?auth=" + firebaseIdToken;
  if (!http.begin(client, url)) return false;

  http.setTimeout(6000);
  http.addHeader("Content-Type", "application/json");

  // Matches database.rules.json schema strictly
  JsonDocument payload;
  payload["game"] = "basketball";
  payload["score"] = score;
  payload["player"] = "Anonymous"; // Admin can rename from the dashboard later
  payload["isAnonymous"] = true;
  payload["source"] = "esp32";
  payload["timestamp"][".sv"] = "timestamp"; // Server timestamp (no NTP needed!)

  String body;
  serializeJson(payload, body);

  int code = http.POST(body);
  String resp = http.getString();
  http.end();

  if (code >= 200 && code < 300) {
    Serial.printf("[CLOUD] Score %d uploaded! Response: %s\n", score, resp.c_str());
    return true;
  }

  // Token may have expired early; clear so next retry re-authenticates
  if (code == 401 || code == 403) {
    firebaseIdToken = "";
  }
  Serial.printf("[CLOUD] Upload failed HTTP %d: %s\n", code, resp.c_str());
  return false;
}

// Background uploader pinned to Core 0 so Core 1 (ESP-NOW) stays responsive.
void cloudUploadTask(void* /*param*/) {
  ScoreJob pending{};
  bool hasPending = false;
  unsigned long retryAtMs = 0;

  for (;;) {
    unsigned long now = millis();

    // Non-blocking Wi-Fi reconnect
    if (WiFi.status() != WL_CONNECTED) {
      if (now - lastWifiAttemptMs >= WIFI_RETRY_MS) {
        lastWifiAttemptMs = now;
        Serial.println("[WIFI] Reconnecting...");
        WiFi.reconnect();
      }
      vTaskDelay(pdMS_TO_TICKS(150));
      continue;
    }

    // Grab next score job if idle
    if (!hasPending && xQueueReceive(scoreQueue, &pending, 0) == pdTRUE) {
      hasPending = true;
      retryAtMs = now;
    }

    if (hasPending && now >= retryAtMs && (now - lastPostMs >= UPLOAD_COOLDOWN)) {
      lastPostMs = now;
      if (postScoreToFirebase(pending.score)) {
        hasPending = false;
      } else {
        // Retry in 5 seconds without blocking loop()
        retryAtMs = now + 5000;
      }
    }

    vTaskDelay(pdMS_TO_TICKS(50));
  }
}

void setup() {
  Serial.begin(115200);
  Serial.println("\n[OVERDRIVE] 38-pin ESP32 (COM4) Cloud Bridge starting...");

  scoreQueue = xQueueCreate(12, sizeof(ScoreJob));

  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  lastWifiAttemptMs = millis();

  // Start background uploader on Core 0
  xTaskCreatePinnedToCore(
    cloudUploadTask,
    "cloudUploadTask",
    10240,
    nullptr,
    1,
    nullptr,
    0
  );

  // >>> Keep your existing ESP-NOW init here <<<
}

void loop() {
  // Strictly non-blocking loop() using millis()!
  // Example serial test: type a score number + Enter in Serial Monitor (115200 baud)
  if (Serial.available() > 0) {
    String line = Serial.readStringUntil('\n');
    line.trim();
    if (line.length() > 0 && isDigit(line[0])) {
      int testScore = line.toInt();
      if (queueHoopBlitzScore(testScore)) {
        Serial.printf("[TEST] Queued score %d for upload.\n", testScore);
      }
    }
  }

  // >>> When your ESP-NOW packet reports a round end or new high score: <<<
  // queueHoopBlitzScore(finalScoreFromEspNow);
}
