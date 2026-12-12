// ============================================================================
//  SP-11 spike — can a Wokwi ESP32 reach our Mosquitto broker?
//
//  Checks each layer in order and prints a clear verdict on the serial monitor:
//    1. Wi-Fi (Wokwi-GUEST)   2. DNS (MQTT_HOST)   3. TCP (port 1883)
//    4. MQTT connect + LWT    5. publish every 2 s  6. command → echo round trip
//  Green LED (GPIO 26) ON = MQTT connected.
//
//  Topics (prefix from config.h):
//    <prefix>/devices/spike/status  online/offline (retained, QoS 1, LWT)
//    <prefix>/spike/hello           {"n":12,"ms":24015}  every 2 s (QoS 1)
//    <prefix>/spike/cmd             anything you publish here...
//    <prefix>/spike/echo            ...comes back here (round-trip test)
// ============================================================================
#include <Arduino.h>
#include <WiFi.h>
#include <MQTT.h>
#include "config.h"

#define LED_MQTT 26

WiFiClient net;
MQTTClient mqtt(512);

String tStatus, tHello, tCmd, tEcho;
String clientId;
String pendingEcho;              // filled by the callback, published from loop()
bool hasPendingEcho = false;
unsigned long helloCount = 0;

void connectWiFi() {
  Serial.printf("[1/4] Wi-Fi: connecting to %s", WIFI_SSID);
  unsigned long t0 = millis();
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD, WIFI_CHANNEL);
  while (WiFi.status() != WL_CONNECTED) {
    delay(200);
    Serial.print(".");
  }
  Serial.printf(" OK in %lu ms, IP %s\n", millis() - t0, WiFi.localIP().toString().c_str());
}

bool checkDnsAndTcp() {
  IPAddress ip;
  if (!WiFi.hostByName(MQTT_HOST, ip)) {
    Serial.printf("[2/4] DNS: FAILED to resolve %s\n", MQTT_HOST);
    return false;
  }
  Serial.printf("[2/4] DNS: %s -> %s\n", MQTT_HOST, ip.toString().c_str());

  WiFiClient probe;
  unsigned long t0 = millis();
  if (!probe.connect(ip, MQTT_PORT, 3000)) {
    Serial.printf("[3/4] TCP: FAILED to open %s:%d (broker down, firewall, or network not reachable from Wokwi)\n",
                  ip.toString().c_str(), MQTT_PORT);
    return false;
  }
  Serial.printf("[3/4] TCP: port %d open in %lu ms\n", MQTT_PORT, millis() - t0);
  probe.stop();
  return true;
}

void onMessage(String &topic, String &payload) {
  // Do not publish from inside the callback: queue it for loop().
  Serial.printf("<<  %s  %s\n", topic.c_str(), payload.c_str());
  if (topic == tCmd) {
    pendingEcho = payload;
    hasPendingEcho = true;
  }
}

bool connectMqtt() {
  if (!checkDnsAndTcp()) return false;

  mqtt.setWill(tStatus.c_str(), "offline", true, 1);   // broker publishes this if we vanish
  unsigned long t0 = millis();
  if (!mqtt.connect(clientId.c_str())) {
    Serial.printf("[4/4] MQTT: connect FAILED (lastError=%d, returnCode=%d)\n",
                  (int)mqtt.lastError(), (int)mqtt.returnCode());
    return false;
  }
  Serial.printf("[4/4] MQTT: connected to %s:%d as %s in %lu ms\n", MQTT_HOST, MQTT_PORT, clientId.c_str(), millis() - t0);

  mqtt.publish(tStatus, "online", true, 1);
  mqtt.subscribe(tCmd, 1);
  Serial.println("==========================================================");
  Serial.println(" SPIKE RESULT: SUCCESS - this Wokwi ESP32 reaches the broker");
  Serial.printf(" Watch it:  mosquitto_sub -h <broker> -v -t '%s/#'\n", TOPIC_PREFIX);
  Serial.printf(" Echo test: mosquitto_pub -h <broker> -t '%s' -m ping\n", tCmd.c_str());
  Serial.println("==========================================================");
  digitalWrite(LED_MQTT, HIGH);
  return true;
}

void setup() {
  Serial.begin(115200);
  pinMode(LED_MQTT, OUTPUT);
  digitalWrite(LED_MQTT, LOW);
  Serial.println("\nSmart Parking - SP-11 spike: Wokwi ESP32 -> MQTT broker");
  Serial.printf("Broker: %s:%d   prefix: %s\n", MQTT_HOST, MQTT_PORT, TOPIC_PREFIX);

  tStatus = String(TOPIC_PREFIX) + "/devices/spike/status";
  tHello  = String(TOPIC_PREFIX) + "/spike/hello";
  tCmd    = String(TOPIC_PREFIX) + "/spike/cmd";
  tEcho   = String(TOPIC_PREFIX) + "/spike/echo";

  connectWiFi();
  String mac = WiFi.macAddress();
  mac.replace(":", "");
  clienclientIdtId = "sp-spike-" + mac.substring(6);

  mqtt.begin(MQTT_HOST, MQTT_PORT, net);
  mqtt.onMessage(onMessage);
  connectMqtt();
}

void loop() {
  mqtt.loop();
  delay(10);   // lets the Wi-Fi stack breathe (recommended by the MQTT library)

  static unsigned long lastRetry = 0;
  if (!mqtt.connected()) {
    digitalWrite(LED_MQTT, LOW);
    if (millis() - lastRetry >= 3000) {
      lastRetry = millis();
      Serial.println("... not connected, retrying");
      connectMqtt();
    }
    return;
  }

  if (hasPendingEcho) {
    hasPendingEcho = false;
    mqtt.publish(tEcho, pendingEcho, false, 1);
    Serial.printf(">>  %s  %s\n", tEcho.c_str(), pendingEcho.c_str());
  }

  static unsigned long lastHello = 0;
  if (millis() - lastHello >= 2000) {
    lastHello = millis();
    char payload[64];
    snprintf(payload, sizeof(payload), "{\"n\":%lu,\"ms\":%lu}", ++helloCount, millis());
    mqtt.publish(tHello, payload, false, 1);
    Serial.printf(">>  %s  %s\n", tHello.c_str(), payload);
  }
}
