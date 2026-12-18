#pragma once
// ============================================================================
//  Copy this file to include/secrets.h and fill it in.  secrets.h is git-ignored:
//  passwords never go into the source code (Challenge II, spec §15.2).
//  The password is MQTT_PASS_PC1 in Ayoub's fog/.env — ask him, never commit it.
// ============================================================================

// Broker address: keep the option that worked in the SP-11 spike.
#define MQTT_HOST "192.168.x.x"              // (B) broker on Ayoub's laptop (its IP: hostname -I)
// #define MQTT_HOST "host.wokwi.internal"   // (A) broker on this computer

#define MQTT_USER "pc1"
#define MQTT_PASSWORD "change-me"
