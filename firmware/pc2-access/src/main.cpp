// ============================================================================
//  Smart Parking — PC 2 : access node (spec §5)
//
//  Listens to the space states published by PC 1 and computes the free count
//  ITSELF (Edge): the LCD and the global LEDs keep working even if the Fog is down.
//  Moves the barrier (servo) when the Fog sends a command, closes it after 5 s.
//
//  Topics:
//    SUB parking/spaces/+/state     {"place":"P01","etat":"OCCUPEE",...}   (from PC 1)
//    SUB parking/barrier/cmd        {"action":"OUVRIR","source":"mobile"}   (from the Fog, never retained)
//    PUB parking/barrier/state      {"etat":"OUVERTE","source":"mobile"}    QoS 1, retained
//    PUB parking/devices/pc2/status online  (and "offline" published by the broker = Last Will)
// ============================================================================
#include <Arduino.h>
#include <WiFi.h>
#include <MQTT.h>
#include <ArduinoJson.h>
#include <LiquidCrystal_I2C.h>
#include <ESP32Servo.h>

// ---------- Settings ----------
const char* WIFI_SSID = "Wokwi-GUEST";
const char* WIFI_PASSWORD = "";

// Broker address: keep the option that worked in the SP-11 spike.
const char* MQTT_HOST = "host.wokwi.internal";     // (A) broker on this computer (Fog laptop)
// const char* MQTT_HOST = "192.168.x.x";          // (B) broker on another laptop (its IP)
const int MQTT_PORT = 1883;

const int PIN_SERVO = 13;
const int PIN_LED_GREEN = 26;          // global LED: at least one free space
const int PIN_LED_RED = 27;            // global LED: parking full
const int ANGLE_CLOSED = 0;
const int ANGLE_OPEN = 90;
const unsigned long AUTO_CLOSE_MS = 5000;   // the barrier closes by itself after 5 s

const char* TOPIC_STATUS = "parking/devices/pc2/status";
const char* TOPIC_BARRIER_STATE = "parking/barrier/state";
const char* TOPIC_BARRIER_CMD = "parking/barrier/cmd";

// ---------- State ----------
// Local copy of the 2 spaces. 'I' = INCONNU (nothing received yet), 'L' = LIBRE, 'O' = OCCUPEE.
const char* PLACE_IDS[2] = { "P01", "P02" };
char placeEtat[2] = { 'I', 'I' };

bool barriereOuverte = false;
unsigned long barriereOuverteDepuis = 0;

// A command received in the MQTT callback is only noted here; loop() executes it.
// (The MQTT library does not allow publishing from inside the callback.)
String commandeEnAttente = "";
String sourceEnAttente = "";

bool ecranAJour = false;   // false = the LCD must be redrawn

WiFiClient net;
MQTTClient mqtt(256);
LiquidCrystal_I2C lcd(0x27, 16, 2);
Servo servo;

// ---------- Free count, LCD and global LEDs ----------
int nbLibres() {
  int n = 0;
  for (char e : placeEtat) if (e == 'L') n++;
  return n;
}

bool tousConnus() {
  for (char e : placeEtat) if (e == 'I') return false;
  return true;
}

void afficher() {
  int libres = nbLibres();
  bool complet = tousConnus() && libres == 0;

  // Global LEDs: red = full, green = not full (spec §5.2 step 3)
  digitalWrite(PIN_LED_RED, complet ? HIGH : LOW);
  digitalWrite(PIN_LED_GREEN, complet ? LOW : HIGH);

  // LCD, 16 characters per line
  lcd.clear();
  lcd.setCursor(0, 0);
  if (!tousConnus())  lcd.print("Attente capteurs");
  else if (complet)   lcd.print("PARKING COMPLET");
  else                lcd.printf("Places %d/2 libre", libres);
  lcd.setCursor(0, 1);
  lcd.print(barriereOuverte ? "Barriere OUVERTE" : "Barriere FERMEE");

  Serial.printf("LCD: libres %d/2%s | barriere %s\n", libres, complet ? " COMPLET" : "",
                barriereOuverte ? "OUVERTE" : "FERMEE");
  ecranAJour = true;
}

// ---------- Barrier ----------
void publierBarriere(const char* source) {
  char json[80];
  snprintf(json, sizeof(json), "{\"etat\":\"%s\",\"source\":\"%s\"}",
           barriereOuverte ? "OUVERTE" : "FERMEE", source);
  bool ok = mqtt.publish(TOPIC_BARRIER_STATE, json, true, 1);   // retained, QoS 1
  Serial.printf("PUB %s %s %s\n", TOPIC_BARRIER_STATE, json, ok ? "" : "(not sent: MQTT disconnected)");
}

void ouvrirBarriere(const char* source) {
  barriereOuverte = true;
  barriereOuverteDepuis = millis();      // an OUVRIR while already open restarts the 5 s timer
  servo.write(ANGLE_OPEN);
  publierBarriere(source);
  ecranAJour = false;
}

void fermerBarriere(const char* source) {
  barriereOuverte = false;
  servo.write(ANGLE_CLOSED);
  publierBarriere(source);
  ecranAJour = false;
}

// ---------- MQTT messages ----------
void onMessage(String& topic, String& payload) {
  Serial.printf("<<  %s %s\n", topic.c_str(), payload.c_str());

  JsonDocument doc;
  if (deserializeJson(doc, payload)) {
    Serial.println("    ignored: not JSON");
    return;
  }

  // parking/spaces/P01/state → update the local table
  if (topic.startsWith("parking/spaces/")) {
    String id = topic.substring(15, topic.indexOf('/', 15));   // "P01"
    String etat = doc["etat"] | "";
    for (int i = 0; i < 2; i++) {
      if (id == PLACE_IDS[i]) {
        char nouveau = (etat == "OCCUPEE") ? 'O' : (etat == "LIBRE") ? 'L' : 'I';
        if (nouveau != placeEtat[i]) {
          placeEtat[i] = nouveau;
          ecranAJour = false;            // redraw only on change
        }
      }
    }
    return;
  }

  // parking/barrier/cmd → note it, loop() executes it
  if (topic == TOPIC_BARRIER_CMD) {
    commandeEnAttente = doc["action"] | "";
    sourceEnAttente = doc["source"] | "mobile";
  }
}

// ---------- Connection ----------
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
  mqtt.setWill(TOPIC_STATUS, "offline", true, 1);   // Last Will

  if (!mqtt.connect("sp-pc2")) {
    Serial.println("failed, retrying in 3 s");
    return;
  }
  Serial.println("connected");

  // On every (re)connection: online, current barrier state, subscriptions (spec §5.2 step 6).
  mqtt.publish(TOPIC_STATUS, "online", true, 1);
  publierBarriere(barriereOuverte ? "mobile" : "boot");
  mqtt.subscribe("parking/spaces/+/state", 1);
  mqtt.subscribe(TOPIC_BARRIER_CMD, 1);
}

void setup() {
  Serial.begin(115200);
  Serial.println("\nSmart Parking - PC 2 (access: barrier, LCD, global LEDs)");

  pinMode(PIN_LED_GREEN, OUTPUT);
  pinMode(PIN_LED_RED, OUTPUT);

  servo.attach(PIN_SERVO, 500, 2400);
  servo.write(ANGLE_CLOSED);             // at boot: barrier closed

  lcd.init();
  lcd.backlight();
  lcd.print("Smart Parking");
  lcd.setCursor(0, 1);
  lcd.print("Connexion...");

  connecterWiFi();
  mqtt.begin(MQTT_HOST, MQTT_PORT, net);
  mqtt.onMessage(onMessage);
  connecterMqtt();                       // publishes FERMEE with source "boot"
}

void loop() {
  mqtt.loop();
  delay(10);

  static unsigned long lastRetry = 0;
  if (!mqtt.connected() && millis() - lastRetry >= 3000) {
    lastRetry = millis();
    connecterMqtt();
  }

  // Execute the command received by onMessage()
  if (commandeEnAttente != "") {
    if (commandeEnAttente == "OUVRIR")      ouvrirBarriere(sourceEnAttente.c_str());
    else if (commandeEnAttente == "FERMER") fermerBarriere(sourceEnAttente.c_str());
    else Serial.printf("    unknown action: %s\n", commandeEnAttente.c_str());
    commandeEnAttente = "";
  }

  // Auto-close after 5 s
  if (barriereOuverte && millis() - barriereOuverteDepuis >= AUTO_CLOSE_MS) {
    fermerBarriere("auto");
  }

  if (!ecranAJour) afficher();
}
