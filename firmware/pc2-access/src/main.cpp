// ============================================================================
//  Smart Parking — PC 2 : access node (spec §5 + Challenge II §15)
//
//  Listens to the space states published by PC 1 and computes the free count
//  ITSELF (Edge): the LCD and the global LEDs keep working even if the Fog is down.
//  Moves the barrier (servo) when the Fog sends a command, closes it after 5 s.
//
//  Challenge II:
//    - logs in to the broker with its own account (user pc2, password in secrets.h);
//      the ACL only lets it read the spaces + commands and write the barrier state
//    - checks the messages it receives (bounds, coherence, known action)
//    - Edge guard: refuses an ENTRY opening when its own count says "full"
//    - local log (journal.h), sent to the Fog on parking/logs/pc2
//
//  Topics:
//    SUB parking/spaces/+/state     {"place":"P01","etat":"OCCUPEE","distance":23.4,"seuil":50}  (from PC 1)
//    SUB parking/barrier/cmd        {"action":"OUVRIR","motif":"ENTREE","source":"mobile"}         (from the Fog only)
//    PUB parking/barrier/state      {"etat":"OUVERTE","source":"mobile"}    QoS 1, retained
//    PUB parking/devices/pc2/status online  (and "offline" published by the broker = Last Will)
//    PUB parking/logs/pc2           local log events (QoS 1, not retained)
// ============================================================================
#include <Arduino.h>
#include <WiFi.h>
#include <MQTT.h>
#include <ArduinoJson.h>
#include <LiquidCrystal_I2C.h>
#include <ESP32Servo.h>
#include "journal.h"

#if __has_include("secrets.h")
#include "secrets.h"
#else
#error "Copy include/secrets.example.h to include/secrets.h and put the pc2 MQTT password in it"
#endif

// ---------- Settings ----------
const char* WIFI_SSID = "Wokwi-GUEST";
const char* WIFI_PASSWORD = "";
const int MQTT_PORT = 1883;

const int PIN_SERVO = 13;
const int PIN_LED_GREEN = 26;          // global LED: at least one free space
const int PIN_LED_RED = 27;            // global LED: parking full
const int ANGLE_CLOSED = 0;
const int ANGLE_OPEN = 90;
const unsigned long AUTO_CLOSE_MS = 5000;   // the barrier closes by itself after 5 s
const float SEUIL_CM = 50.0;           // same threshold as PC 1, used to check its messages

const char* TOPIC_STATUS = "parking/devices/pc2/status";
const char* TOPIC_BARRIER_STATE = "parking/barrier/state";
const char* TOPIC_BARRIER_CMD = "parking/barrier/cmd";
const char* TOPIC_LOG = "parking/logs/pc2";

// ---------- State ----------
// Local copy of the 2 spaces. 'I' = INCONNU (nothing received yet), 'L' = LIBRE, 'O' = OCCUPEE.
const char* PLACE_IDS[2] = { "P01", "P02" };
char placeEtat[2] = { 'I', 'I' };

bool barriereOuverte = false;
unsigned long barriereOuverteDepuis = 0;

// A command received in the MQTT callback is only noted here; loop() executes it.
// (The MQTT library does not allow publishing from inside the callback.)
String commandeEnAttente = "";
String motifEnAttente = "";
String sourceEnAttente = "";

bool ecranAJour = false;               // false = the LCD must be redrawn
bool mqttDejaConnecte = false;         // for the local log: first connection or reconnection?
unsigned long mqttPerduDepuis = 0;     // 0 = connected
bool wifiPerdu = false;

WiFiClient net;
MQTTClient mqtt(512);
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

bool parkingComplet() {
  return tousConnus() && nbLibres() == 0;
}

void afficher() {
  int libres = nbLibres();
  bool complet = parkingComplet();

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

void executerCommande(const String& action, const String& motif, const String& source) {
  if (action == "OUVRIR") {
    // Edge guard (defence in depth): even if the Fog is fooled, no ENTRY when full.
    // Exit and emergency are always allowed.
    if (motif == "ENTREE" && parkingComplet()) {
      journaliser("TENTATIVE", "DENIED", "servo barriere", "actionneur", "entree refusee : parking complet (garde Edge)");
      publierBarriere("refus");          // answer the Fog: still FERMEE
      return;
    }
    ouvrirBarriere(source.c_str());
    journaliser("TENTATIVE", "OK", "servo barriere", "actionneur", "ouverture " + motif + " par " + source);
  } else if (action == "FERMER") {
    fermerBarriere(source.c_str());
    journaliser("TENTATIVE", "OK", "servo barriere", "actionneur", "fermeture par " + source);
  } else {
    journaliser("TENTATIVE", "ANOMALIE", "servo barriere", "actionneur", "commande inconnue : " + action);
  }
}

// ---------- MQTT messages ----------
void onMessage(String& topic, String& payload) {
  Serial.printf("<<  %s %s\n", topic.c_str(), payload.c_str());

  JsonDocument doc;
  if (deserializeJson(doc, payload)) {
    Serial.println("    ignored: not JSON");   // logged from loop() would need a queue; the Fog traces it anyway
    return;
  }

  // parking/spaces/P01/state → check it, then update the local table
  if (topic.startsWith("parking/spaces/")) {
    String id = topic.substring(15, topic.indexOf('/', 15));   // "P01"
    String etat = doc["etat"] | "";
    float distance = doc["distance"] | -1.0;

    // Bounds + coherence, like the Fog (spec §16.3): ignore false data.
    bool pasEcho = (distance == 999.0);
    bool horsBornes = !pasEcho && (distance < 2 || distance > 400);
    bool incoherent = (etat == "OCCUPEE") != (!pasEcho && distance <= SEUIL_CM);
    if ((etat != "LIBRE" && etat != "OCCUPEE") || horsBornes || incoherent) {
      Serial.println("    ignored: invalid space message (bounds / coherence)");
      return;
    }

    for (int i = 0; i < 2; i++) {
      if (id == PLACE_IDS[i]) {
        char nouveau = (etat == "OCCUPEE") ? 'O' : 'L';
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
    commandeEnAttente = doc["action"] | "?";
    motifEnAttente = doc["motif"] | "ENTREE";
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
  Serial.printf("MQTT: connecting to %s:%d as %s ... ", MQTT_HOST, MQTT_PORT, MQTT_USER);
  mqtt.setWill(TOPIC_STATUS, "offline", true, 1);   // Last Will

  if (!mqtt.connect("sp-pc2", MQTT_USER, MQTT_PASSWORD)) {
    // Return code 4 / 5 = bad user or password / not authorised (log it once, not every 3 s)
    bool refuse = mqtt.returnCode() == LWMQTT_BAD_USERNAME_OR_PASSWORD || mqtt.returnCode() == LWMQTT_NOT_AUTHORIZED;
    Serial.printf("failed (%s), retrying in 3 s\n", refuse ? "login refused" : "broker unreachable");
    if (mqttPerduDepuis == 0) {
      mqttPerduDepuis = millis();
      if (refuse) journaliser("ERREUR", "DENIED", "ESP32 PC2 mqtt", "actionneur", "connexion MQTT refusee : identifiants invalides");
      else        journaliser("COUPURE", "", "ESP32 PC2 mqtt", "actionneur", "broker injoignable");
    }
    return;
  }
  Serial.println("connected");

  if (!mqttDejaConnecte) journaliser("CONNEXION", "", "ESP32 PC2 mqtt", "actionneur", "connecte au broker");
  else journaliser("CONNEXION", "", "ESP32 PC2 mqtt", "actionneur",
                   "reconnecte apres " + String((millis() - mqttPerduDepuis) / 1000.0, 1) + " s");
  mqttDejaConnecte = true;
  mqttPerduDepuis = 0;

  // On every (re)connection: online, current barrier state, subscriptions (spec §5.2 step 6).
  mqtt.publish(TOPIC_STATUS, "online", true, 1);
  publierBarriere(barriereOuverte ? "mobile" : "boot");
  mqtt.subscribe("parking/spaces/+/state", 1);
  mqtt.subscribe(TOPIC_BARRIER_CMD, 1);
}

void setup() {
  Serial.begin(115200);
  Serial.println("\nSmart Parking - PC 2 (access: barrier, LCD, global LEDs)");
  journaliser("CONNEXION", "", "ESP32 PC2", "actionneur", "demarrage");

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

  // Wi-Fi lost / back (the ESP32 reconnects by itself)
  if (WiFi.status() != WL_CONNECTED && !wifiPerdu) {
    wifiPerdu = true;
    journaliser("COUPURE", "", "ESP32 PC2 wifi", "actionneur", "Wi-Fi perdu");
  } else if (WiFi.status() == WL_CONNECTED && wifiPerdu) {
    wifiPerdu = false;
    journaliser("CONNEXION", "", "ESP32 PC2 wifi", "actionneur", "Wi-Fi retrouve");
  }

  // MQTT lost → note it once, then retry every 3 s. LCD and LEDs keep working (Edge).
  static unsigned long lastRetry = 0;
  if (!mqtt.connected()) {
    if (mqttPerduDepuis == 0 && mqttDejaConnecte) {
      mqttPerduDepuis = millis();
      journaliser("COUPURE", "", "ESP32 PC2 mqtt", "actionneur", "connexion au broker perdue");
    }
    if (millis() - lastRetry >= 3000) {
      lastRetry = millis();
      connecterMqtt();
    }
  }

  // Execute the command received by onMessage()
  if (commandeEnAttente != "") {
    executerCommande(commandeEnAttente, motifEnAttente, sourceEnAttente);
    commandeEnAttente = "";
  }

  // Auto-close after 5 s
  if (barriereOuverte && millis() - barriereOuverteDepuis >= AUTO_CLOSE_MS) {
    fermerBarriere("auto");
    journaliser("TENTATIVE", "OK", "servo barriere", "actionneur", "fermeture automatique apres 5 s");
  }

  if (!ecranAJour) afficher();
  envoyerJournal(mqtt, TOPIC_LOG);       // events not sent yet (e.g. during an outage)
}
