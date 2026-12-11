#include <Arduino.h>
#include <WiFi.h>
#include <WebServer.h>

#define TRIG_PIN 5
#define ECHO_PIN 18
#define LED_FREE 26
#define LED_OCCUPIED 27

const char* PLACE_ID = "P01";          // a modifier selon le groupe : P01, P02, ...
const float SEUIL_CM = 50.0;
const char* WIFI_SSID = "Wokwi-GUEST";
const char* WIFI_PASSWORD = "";

WebServer server(80);
String routeApi;
float distanceCm = 999.0;
bool occupee = false;

float lireDistanceCm() {
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);
  long duree = pulseIn(ECHO_PIN, HIGH, 30000);
  if (duree == 0) return 999.0;
  return duree / 58.0;
}

void appliquerEtat(bool occ) {
  digitalWrite(LED_FREE, occ ? LOW : HIGH);
  digitalWrite(LED_OCCUPIED, occ ? HIGH : LOW);
}

void connecterWiFi() {
  Serial.print("Connexion a Wokwi-GUEST");
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD, 6);
  while (WiFi.status() != WL_CONNECTED) {
    delay(200);
    Serial.print(".");
  }
  Serial.println(" connecte");
  Serial.print("IP ESP32: ");
  Serial.println(WiFi.localIP());
}

void ajouterEntetesCors() {
  server.sendHeader("Access-Control-Allow-Origin", "*");
  server.sendHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  server.sendHeader("Access-Control-Allow-Headers", "Content-Type, ngrok-skip-browser-warning");
}

void handleApi() {
  char json[160];
  snprintf(json, sizeof(json),
           "{\"place\":\"%s\",\"distance\":%.1f,\"seuil\":%.0f,\"etat\":\"%s\"}",
           PLACE_ID, distanceCm, SEUIL_CM, occupee ? "OCCUPEE" : "LIBRE");
  ajouterEntetesCors();
  server.sendHeader("Cache-Control", "no-store");
  server.send(200, "application/json", json);
}

void handleOptions() {                  // pre-controle CORS envoye par le navigateur
  ajouterEntetesCors();
  server.send(204);
}

void handleRoot() {
  String texte = String("Service Smart Parking ") + PLACE_ID + " - voir " + routeApi;
  server.send(200, "text/plain", texte);
}

void handleNotFound() {
  ajouterEntetesCors();
  server.send(404, "application/json", "{\"erreur\":\"route inconnue\"}");
}

void setup() {
  Serial.begin(115200);
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
  pinMode(LED_FREE, OUTPUT);
  pinMode(LED_OCCUPIED, OUTPUT);

  connecterWiFi();

  routeApi = String("/api/parking/") + PLACE_ID;
  server.on("/", HTTP_GET, handleRoot);
  server.on(routeApi.c_str(), HTTP_GET, handleApi);
  server.on(routeApi.c_str(), HTTP_OPTIONS, handleOptions);
  server.onNotFound(handleNotFound);
  server.begin();
  Serial.println("Serveur HTTP demarre : http://localhost:8180" + routeApi);
}

void loop() {
  server.handleClient();

  static unsigned long derniereMesure = 0;
  if (millis() - derniereMesure >= 500) {
    derniereMesure = millis();
    distanceCm = lireDistanceCm();
    occupee = (distanceCm <= SEUIL_CM);
    appliquerEtat(occupee);
    Serial.printf("%s | distance=%.1f cm | etat=%s\n", PLACE_ID, distanceCm, occupee ? "OCCUPEE" : "LIBRE");
  }
}
