#pragma once
// ============================================================================
//  Local log of the ESP32 (Challenge II, spec §15.3)
//
//  journaliser(...) keeps the event in RAM (the last 20), prints it on the serial
//  monitor, and envoyerJournal() sends the events not sent yet to the Fog on
//  parking/logs/<pc> as soon as MQTT is connected. So an outage is traced locally
//  first, and reported to the Fog when the connection comes back.
//
//  categorie: CONNEXION | COUPURE | TENTATIVE | ERREUR
//  resultat:  OK | DENIED | RATE_LIMITED | ANOMALIE | ""  (empty for connections / outages)
// ============================================================================
#include <Arduino.h>
#include <MQTT.h>

struct Evenement {
  unsigned long t;          // millis() when it happened
  const char* categorie;
  const char* resultat;
  String objet;             // "HC-SR04 P01", "servo barriere", "ESP32 PC1 mqtt"...
  const char* typeObjet;    // "capteur" | "actionneur"
  String message;           // no double quotes (it is put in a JSON string as is)
  bool envoye;              // already sent to the Fog?
};

const int JOURNAL_TAILLE = 20;
Evenement journal[JOURNAL_TAILLE];
int journalSuivant = 0;     // where the next event goes (ring buffer)
int journalNombre = 0;      // how many events are stored (max 20)

void journaliser(const char* categorie, const char* resultat, const String& objet,
                 const char* typeObjet, const String& message) {
  journal[journalSuivant] = { millis(), categorie, resultat, objet, typeObjet, message, false };
  journalSuivant = (journalSuivant + 1) % JOURNAL_TAILLE;     // the oldest is overwritten when full
  if (journalNombre < JOURNAL_TAILLE) journalNombre++;

  Serial.printf("[%7.1f s] %-10s %-16s %s%s%s\n", millis() / 1000.0, categorie, objet.c_str(),
                resultat, resultat[0] ? " " : "", message.c_str());
}

// Sends the events not sent yet, oldest first. Stops at the first failure (retried later).
void envoyerJournal(MQTTClient& mqtt, const char* topic) {
  if (!mqtt.connected()) return;
  for (int i = 0; i < journalNombre; i++) {
    Evenement& e = journal[(journalSuivant - journalNombre + i + JOURNAL_TAILLE) % JOURNAL_TAILLE];
    if (e.envoye) continue;

    char json[300];
    snprintf(json, sizeof(json),
             "{\"categorie\":\"%s\",\"resultat\":\"%s\",\"objet\":\"%s\",\"typeObjet\":\"%s\",\"message\":\"%s\",\"age\":%lu}",
             e.categorie, e.resultat, e.objet.c_str(), e.typeObjet, e.message.c_str(), millis() - e.t);
    if (!mqtt.publish(topic, json, false, 1)) return;     // not retained, QoS 1
    e.envoye = true;
  }
}
