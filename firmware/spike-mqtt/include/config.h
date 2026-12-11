#pragma once
// ============================================================================
//  SP-11 spike configuration — change ONE line, recompile (pio run), restart Wokwi.
//  Test the options in this order and write the results in docs/spikes/SP-11-wokwi-mqtt.md
// ============================================================================

// (A) Broker running on THIS computer (Docker or native Mosquitto).
//     Wokwi's gateway maps this hostname to your machine's localhost.
#define MQTT_HOST "host.wokwi.internal"

// (B) Broker on the OTHER laptop (Fog server) — replace with its IP (hostname -I).
// #define MQTT_HOST "192.168.11.113"

// (C) Fallback: public broker over the internet (works with Wokwi's public gateway).
//     Traffic is public: never send real data. Use a unique prefix (TOPIC_PREFIX below).
// #define MQTT_HOST "test.mosquitto.org"

#define MQTT_PORT 1883

// Topic prefix. Keep "parking" for (A) and (B).
// For (C), make it unique so other users of the public broker don't collide, e.g. "fste-sp-7f3a/parking".
#define TOPIC_PREFIX "parking"

#define WIFI_SSID "Wokwi-GUEST"
#define WIFI_PASSWORD ""
#define WIFI_CHANNEL 6        // Wokwi-GUEST is on channel 6: skips the scan (~4 s faster)
