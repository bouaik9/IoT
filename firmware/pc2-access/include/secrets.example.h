#pragma once
// ============================================================================
//  Copy this file to include/secrets.h and fill it in.  secrets.h is git-ignored:
//  passwords never go into the source code (Challenge II, spec §15.2).
//  The password is MQTT_PASS_PC2 in Ayoub's fog/.env.
// ============================================================================

// Broker address: keep the option that worked in the SP-11 spike.
#define MQTT_HOST "host.wokwi.internal"     // (A) broker on this computer (Fog laptop)
// #define MQTT_HOST "192.168.x.x"          // (B) broker on another laptop (its IP)

#define MQTT_USER "pc2"
#define MQTT_PASSWORD "change-me"
