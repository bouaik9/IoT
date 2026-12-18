// ============================================================================
//  Smart Parking — PC 1 : spaces node (spec §4 + Challenge II §15)
//
//  Every 200 ms: measure the 2 spaces with their HC-SR04 (Edge decision: ≤ 50 cm = OCCUPEE).
//  When a space changes (2 identical readings in a row): update its LEDs and
//  publish its state over MQTT — only on change, never periodically.
//
//  Challenge II:
//    - logs in to the broker with its own account (user pc1, password in secrets.h);
//      the ACL only lets it write its spaces, its status and its log
//    - bounds check at the Edge: a reading out of the HC-SR04 range is ignored and logged
//    - local log (journal.h): outages, reconnections, refused login, anomalies,
//      printed on the serial monitor and sent to the Fog on parking/logs/pc1
//
//  Topics:
//    parking/spaces/P01/state   {"place":"P01","etat":"OCCUPEE","distance":23.4,"seuil":50}  QoS 1, retained
//    parking/spaces/P02/state   same shape
//    parking/devices/pc1/status online  (and "offline" published by the broker = Last Will)
//    parking/logs/pc1           local log events (QoS 1, not retained)
// ============================================================================
#include <Arduino.h>
#include <WiFi.h>
#include <MQTT.h>
#include "journal.h"

#if __has_include("secrets.h")
#include "secrets.h"
#else
#error "Copy include/secrets.example.h to include/secrets.h and put the pc1 MQTT password in it (ask Ayoub)"
#endif

// ---------- Settings ----------
const char* WIFI_SSID = "Wokwi-GUEST";
const char* WIFI_PASSWORD = "";
const int MQTT_PORT = 1883;            // broker address and account: include/secrets.h

const float SEUIL_CM = 50.0;          // same threshold as TP2
const float PAS_ECHO = 999.0;         // value used when there is no echo (nothing in front)
const float DISTANCE_MAX_CM = 400.0;  // HC-SR04 range: 2 to 400 cm
const int MEASURE_EVERY_MS = 200;     // sampling period
const int STABLE_READINGS = 2;        // debounce: a change is accepted after 2 identical readings

const char* TOPIC_STATUS = "parking/devices/pc1/status";
const char* TOPIC_LOG = "parking/logs/pc1";

// ---------- The 2 spaces (spec §4.3) ----------
struct Place {
  const char* id;
  uint8_t trig, echo, ledFree, ledOcc;
  bool occupee;          // accepted state
  uint8_t stableCount;   // how many readings in a row disagree with the accepted state
  float distance;        // distance of the reading that set the accepted state (what we publish)
  bool horsBornes;       // last reading was out of range (logged once, not every 200 ms)
};

Place places[2] = {
  // id     trig echo ledFree ledOcc
  { "P01",   5,  18,  26,     27 },
  { "P02",  19,  23,  25,     33 },
};

WiFiClient net;
MQTTClient mqtt(512);

bool mqttDejaConnecte = false;         // for the local log: first connection or reconnection?
unsigned long mqttPerduDepuis = 0;     // 0 = connected
bool wifiPerdu = false;
bool refusJournalise = false;        // login refused: logged once until the next success

// ---------- Sensor and LEDs (from TP2, generalised to any space) ----------
float lireDistanceCm(uint8_t trig, uint8_t echo) {
  digitalWrite(trig, LOW);
  delayMicroseconds(2);
  digitalWrite(trig, HIGH);
  delayMicroseconds(10);
  digitalWrite(trig, LOW);
  long duree = pulseIn(echo, HIGH, 30000);   // 30 ms max
  if (duree == 0) return PAS_ECHO;           // no echo ⇒ nothing in front ⇒ LIBRE
  return duree / 58.0;
}

void appliquerEtat(Place& p) {
  digitalWrite(p.ledFree, p.occupee ? LOW : HIGH);
  digitalWrite(p.ledOcc,  p.occupee ? HIGH : LOW);
}

// ---------- MQTT ----------
void publierEtat(Place& p) {
  char topic[40];
  char json[100];
  snprintf(topic, sizeof(topic), "parking/spaces/%s/state", p.id);
  snprintf(json, sizeof(json), "{\"place\":\"%s\",\"etat\":\"%s\",\"distance\":%.1f,\"seuil\":%.0f}",
           p.id, p.occupee ? "OCCUPEE" : "LIBRE", p.distance, SEUIL_CM);

  bool ok = mqtt.publish(topic, json, true, 1);   // retained = true, QoS 1
  Serial.printf("PUB %s %s %s\n", topic, json, ok ? "" : "(not sent: MQTT disconnected)");
}

void connecterWiFi() {
  Serial.print("Wi-Fi: connecting to Wokwi-GUEST");
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD, 6);
  while (WiFi.status() != WL_CONNECTED) {
    delay(200);
    Serial.print(".");
  }
  Serial.print(" connected, IP ");
  Serial.println(WiFi.localIP());
}

void connecterMqtt() {
  Serial.printf("MQTT: connecting to %s:%d as %s ... ", MQTT_HOST, MQTT_PORT, MQTT_USER);

  // Last Will: if PC 1 disappears, the broker publishes "offline" for us.
  mqtt.setWill(TOPIC_STATUS, "offline", true, 1);

  if (!mqtt.connect("sp-pc1", MQTT_USER, MQTT_PASSWORD)) {
    // Return code 4 / 5 = bad user or password / not authorised (log it once, not every 3 s)
    bool refuse = mqtt.returnCode() == LWMQTT_BAD_USERNAME_OR_PASSWORD || mqtt.returnCode() == LWMQTT_NOT_AUTHORIZED;
    Serial.printf("failed (%s), retrying in 3 s\n", refuse ? "login refused" : "broker unreachable");
    if (refuse && !refusJournalise) {
      refusJournalise = true;
      journaliser("ERREUR", "DENIED", "ESP32 PC1 mqtt", "capteur", "auth refusee : identifiants MQTT invalides");
    }
    if (mqttPerduDepuis == 0) {
      mqttPerduDepuis = millis();
      if (!refuse) journaliser("COUPURE", "", "ESP32 PC1 mqtt", "capteur", "broker injoignable");
    }
    return;
  }
  Serial.println("connected");

  if (!mqttDejaConnecte) journaliser("CONNEXION", "", "ESP32 PC1 mqtt", "capteur", "connecte au broker");
  else journaliser("CONNEXION", "", "ESP32 PC1 mqtt", "capteur",
                   "reconnecte apres " + String((millis() - mqttPerduDepuis) / 1000.0, 1) + " s");
  mqttDejaConnecte = true;
  mqttPerduDepuis = 0;
  refusJournalise = false;

  // On every (re)connection: say we are online, then republish both states (spec §4.2 step 5).
  mqtt.publish(TOPIC_STATUS, "online", true, 1);
  for (Place& p : places) publierEtat(p);
}

// ---------- Measurement + bounds + debounce ----------
void mesurer(Place& p) {
  float d = lireDistanceCm(p.trig, p.echo);

  // Edge bounds check (Challenge II): a value the HC-SR04 cannot measure is a faulty
  // reading. Ignore it (it must not change the state) and log it once.
  bool horsBornes = (d != PAS_ECHO) && (d < 2.0 || d > DISTANCE_MAX_CM);
  if (horsBornes) {
    if (!p.horsBornes) journaliser("TENTATIVE", "ANOMALIE", String("HC-SR04 ") + p.id, "capteur",
                                   "mesure hors bornes ignoree : " + String(d, 1) + " cm");
    p.horsBornes = true;
    return;
  }
  p.horsBornes = false;

  bool lecture = (d <= SEUIL_CM);            // Edge decision

  if (lecture == p.occupee) {                // same as the accepted state: nothing to do
    p.stableCount = 0;
    return;
  }

  p.stableCount++;                           // different: wait for a 2nd identical reading
  if (p.stableCount >= STABLE_READINGS) {
    p.occupee = lecture;
    p.distance = d;                          // the distance we publish matches the state
    p.stableCount = 0;
    Serial.printf("%s -> %s (%.1f cm)\n", p.id, p.occupee ? "OCCUPEE" : "LIBRE", p.distance);
    appliquerEtat(p);                        // LEDs immediately
    publierEtat(p);                          // then MQTT
  }
}

void setup() {
  Serial.begin(115200);
  Serial.println("\nSmart Parking - PC 1 (spaces P01, P02)");
  journaliser("CONNEXION", "", "ESP32 PC1", "capteur", "demarrage");

  // Pins + first measurement, so the LEDs and the first publication are right from the start.
  for (Place& p : places) {
    pinMode(p.trig, OUTPUT);
    pinMode(p.echo, INPUT);
    pinMode(p.ledFree, OUTPUT);
    pinMode(p.ledOcc, OUTPUT);
    float d = lireDistanceCm(p.trig, p.echo);
    if (d < 2.0 || d > DISTANCE_MAX_CM) d = PAS_ECHO;   // out of range at boot: treat as "nothing in front"
    p.distance = d;
    p.occupee = (d <= SEUIL_CM);
    p.stableCount = 0;
    p.horsBornes = false;
    appliquerEtat(p);
  }

  connecterWiFi();
  mqtt.begin(MQTT_HOST, MQTT_PORT, net);
  connecterMqtt();
}

void loop() {
  mqtt.loop();   // keeps the MQTT connection alive (keep-alive)
  delay(10);

  // Wi-Fi lost / back (the ESP32 reconnects by itself)
  if (WiFi.status() != WL_CONNECTED && !wifiPerdu) {
    wifiPerdu = true;
    journaliser("COUPURE", "", "ESP32 PC1 wifi", "capteur", "Wi-Fi perdu");
  } else if (WiFi.status() == WL_CONNECTED && wifiPerdu) {
    wifiPerdu = false;
    journaliser("CONNEXION", "", "ESP32 PC1 wifi", "capteur", "Wi-Fi retrouve");
  }

  // MQTT lost → note it once, then retry every 3 s. The LEDs keep working meanwhile (Edge).
  static unsigned long lastRetry = 0;
  if (!mqtt.connected()) {
    if (mqttPerduDepuis == 0 && mqttDejaConnecte) {
      mqttPerduDepuis = millis();
      journaliser("COUPURE", "", "ESP32 PC1 mqtt", "capteur", "connexion au broker perdue");
    }
    if (millis() - lastRetry >= 3000) {
      lastRetry = millis();
      connecterMqtt();
    }
  }

  // Measure both spaces every 200 ms (millis() instead of delay(): never blocks).
  static unsigned long lastMeasure = 0;
  if (millis() - lastMeasure >= MEASURE_EVERY_MS) {
    lastMeasure = millis();
    for (Place& p : places) mesurer(p);
  }

  envoyerJournal(mqtt, TOPIC_LOG);       // events not sent yet (e.g. during an outage)
}
