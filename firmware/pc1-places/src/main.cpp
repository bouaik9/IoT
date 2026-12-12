// ============================================================================
//  Smart Parking — PC 1 : spaces node (spec §4)
//
//  Every 200 ms: measure the 2 spaces with their HC-SR04 (Edge decision: ≤ 50 cm = OCCUPEE).
//  When a space changes (2 identical readings in a row): update its LEDs and
//  publish its state over MQTT — only on change, never periodically.
//
//  Topics:
//    parking/spaces/P01/state   {"place":"P01","etat":"OCCUPEE","distance":23.4,"seuil":50}  QoS 1, retained
//    parking/spaces/P02/state   same shape
//    parking/devices/pc1/status online  (and "offline" published by the broker = Last Will)
// ============================================================================
#include <Arduino.h>
#include <WiFi.h>
#include <MQTT.h>

// ---------- Settings ----------
const char* WIFI_SSID = "Wokwi-GUEST";
const char* WIFI_PASSWORD = "";

// Broker address: keep the option that worked in the SP-11 spike.
const char* MQTT_HOST = "host.wokwi.internal";     // (A) broker on this computer
// const char* MQTT_HOST = "192.168.x.x";          // (B) broker on Ayoub's laptop (its IP)
// const char* MQTT_HOST = "test.mosquitto.org";   // (C) public broker (fallback)
const int MQTT_PORT = 1883;

const float SEUIL_CM = 50.0;          // same threshold as TP2
const int MEASURE_EVERY_MS = 200;     // sampling period
const int STABLE_READINGS = 2;        // debounce: a change is accepted after 2 identical readings

const char* TOPIC_STATUS = "parking/devices/pc1/status";

// ---------- The 2 spaces (spec §4.3) ----------
struct Place {
  const char* id;
  uint8_t trig, echo, ledFree, ledOcc;
  bool occupee;          // accepted state
  uint8_t stableCount;   // how many readings in a row disagree with the accepted state
  float distance;        // last measured distance (cm)
};

Place places[2] = {
  // id     trig echo ledFree ledOcc
  { "P01",   5,  18,  26,     27 },
  { "P02",  19,  23,  25,     33 },
};

WiFiClient net;
MQTTClient mqtt(256);

// ---------- Sensor and LEDs (from TP2, generalised to any space) ----------
float lireDistanceCm(uint8_t trig, uint8_t echo) {
  digitalWrite(trig, LOW);
  delayMicroseconds(2);
  digitalWrite(trig, HIGH);
  delayMicroseconds(10);
  digitalWrite(trig, LOW);
  long duree = pulseIn(echo, HIGH, 30000);   // 30 ms max
  if (duree == 0) return 999.0;              // no echo ⇒ nothing in front ⇒ LIBRE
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
  Serial.printf("MQTT: connecting to %s:%d ... ", MQTT_HOST, MQTT_PORT);

  // Last Will: if PC 1 disappears, the broker publishes "offline" for us.
  mqtt.setWill(TOPIC_STATUS, "offline", true, 1);

  if (!mqtt.connect("sp-pc1")) {
    Serial.println("failed, retrying in 3 s");
    return;
  }
  Serial.println("connected");

  // On every (re)connection: say we are online, then republish both states (spec §4.2 step 5).
  mqtt.publish(TOPIC_STATUS, "online", true, 1);
  for (Place& p : places) publierEtat(p);
}

// ---------- Measurement + debounce ----------
void mesurer(Place& p) {
  p.distance = lireDistanceCm(p.trig, p.echo);
  bool lecture = (p.distance <= SEUIL_CM);   // Edge decision

  if (lecture == p.occupee) {                // same as the accepted state: nothing to do
    p.stableCount = 0;
    return;
  }

  p.stableCount++;                           // different: wait for a 2nd identical reading
  if (p.stableCount >= STABLE_READINGS) {
    p.occupee = lecture;
    p.stableCount = 0;
    Serial.printf("%s -> %s (%.1f cm)\n", p.id, p.occupee ? "OCCUPEE" : "LIBRE", p.distance);
    appliquerEtat(p);                        // LEDs immediately
    publierEtat(p);                          // then MQTT
  }
}

void setup() {
  Serial.begin(115200);
  Serial.println("\nSmart Parking - PC 1 (spaces P01, P02)");

  // Pins + first measurement, so the LEDs and the first publication are right from the start.
  for (Place& p : places) {
    pinMode(p.trig, OUTPUT);
    pinMode(p.echo, INPUT);
    pinMode(p.ledFree, OUTPUT);
    pinMode(p.ledOcc, OUTPUT);
    p.distance = lireDistanceCm(p.trig, p.echo);
    p.occupee = (p.distance <= SEUIL_CM);
    p.stableCount = 0;
    appliquerEtat(p);
  }

  connecterWiFi();
  mqtt.begin(MQTT_HOST, MQTT_PORT, net);
  connecterMqtt();
}

void loop() {
  mqtt.loop();   // keeps the MQTT connection alive (keep-alive)
  delay(10);

  // Reconnect every 3 s if the broker is lost. The LEDs keep working meanwhile (Edge).
  static unsigned long lastRetry = 0;
  if (!mqtt.connected() && millis() - lastRetry >= 3000) {
    lastRetry = millis();
    connecterMqtt();
  }

  // Measure both spaces every 200 ms (millis() instead of delay(): never blocks).
  static unsigned long lastMeasure = 0;
  if (millis() - lastMeasure >= MEASURE_EVERY_MS) {
    lastMeasure = millis();
    for (Place& p : places) mesurer(p);
  }
}
