# PC 1 — Spaces node (SP-13, SP-14, SP-15 · Challenge II: SP-41)

> 🇫🇷 [Version française](README-fr.md)

**What it does:** two HC-SR04 sensors watch spaces **P01** and **P02**. Every 200 ms the ESP32 measures both. It decides itself (**Edge**) `≤ 50 cm ⇒ OCCUPEE` and drives a green/red LED per space. When a space changes, it **publishes** the new state over MQTT. It publishes only on change: no polling.

```
HC-SR04 P01 ─┐                          ┌─► LEDs P01 (green 26 / red 27)
             ├─► ESP32 (≤ 50 cm ?) ──────┼─► LEDs P02 (green 25 / red 33)
HC-SR04 P02 ─┘   2 identical readings    └─► MQTT  parking/spaces/P0x/state  (QoS 1, retained)
```

| File | Role |
|---|---|
| `diagram.json` | circuit (SP-13): ESP32 + 2 × HC-SR04 (P01: TRIG 5 / ECHO 18 · P02: TRIG 19 / ECHO 23) + 4 LEDs via 1 kΩ (P01: 26 / 27 · P02: 25 / 33) |
| `src/main.cpp` | firmware (SP-14 + SP-15): `Place` struct, `millis()` loop, debounce, MQTT with Last Will |
| `include/secrets.h` | **git-ignored**: `MQTT_HOST`, `MQTT_USER` (`pc1`), `MQTT_PASSWORD` (Challenge II). Template: `include/secrets.example.h` |
| `include/journal.h` | local log (Challenge II): last 20 events in RAM, printed on the serial monitor, sent to the Fog on `parking/logs/pc1` |
| `platformio.ini` | build config + `256dpi/MQTT` library (QoS 1 publish + retain + Last Will) |
| `wokwi.toml` | where Wokwi finds the compiled firmware |

**What comes from TP2:** `lireDistanceCm()` (now takes the pins as parameters), `appliquerEtat()`, `connecterWiFi()`, the 50 cm threshold, the JSON shape (`place`, `etat`, `distance`, `seuil`) and the `millis()` loop. The HTTP server is replaced by MQTT.

**How `main.cpp` works**
1. `setup()`: pins, a first measurement (so the LEDs are right immediately), Wi-Fi, MQTT.
2. `connecterMqtt()`: registers the Last Will (`pc1/status = offline`), connects, publishes `online`, then **republishes both states** so the retained values are fresh.
3. `loop()`: `mqtt.loop()` on every pass; reconnects every 3 s if needed; every 200 ms `mesurer()` each space.
4. `mesurer()` (debounce): a reading different from the current state must happen **2 times in a row** (≈ 400 ms) before the state changes. This avoids flapping when a car is right at the 50 cm threshold. Then the LEDs change and `publierEtat()` publishes.

**Challenge II (SP-41, spec §15)**
- **Own account:** PC 1 logs in as `pc1`. The broker ACL only lets it write `parking/spaces/+/state`, `parking/devices/pc1/status` and `parking/logs/pc1`: it cannot open the barrier. The password is in `include/secrets.h`, never in `main.cpp`.
- **Edge bounds check:** a reading outside the HC-SR04 range (2–400 cm, except 999 = no echo) is ignored (the state does not change) and logged once.
- **Local log** (`journaliser()`): boot, Wi-Fi lost / back, MQTT lost / back (with the outage duration), login refused (`auth refusee`), reading out of bounds. Events that happen while the broker is unreachable are kept and sent when it comes back. The `age` field lets the Fog date them at the real time.
```
[    0.0 s] CONNEXION  ESP32 PC1        demarrage
[   12.4 s] COUPURE    ESP32 PC1 mqtt   connexion au broker perdue
[   15.5 s] CONNEXION  ESP32 PC1 mqtt   reconnecte apres 3.1 s
```

## Run

1. Start the broker: `docker compose -f fog/docker-compose.yml up -d` (from the repo root).
2. `cp include/secrets.example.h include/secrets.h`, then set `MQTT_HOST` (the broker laptop's IP, or `host.wokwi.internal` if the broker runs on this computer) and `MQTT_PASSWORD` (= `MQTT_PASS_PC1` in Ayoub's `fog/.env`). Without this file the build stops with a clear message.
3. VS Code → **Open Folder** → `firmware/pc1-places` → `pio run` → `F1` → **Wokwi: Start Simulator**.

**Expected serial monitor**
```
Smart Parking - PC 1 (spaces P01, P02)
Wi-Fi: connecting to Wokwi-GUEST... connected, IP 10.13.37.2
MQTT: connecting to 192.168.1.20:1883 as pc1 ... connected
PUB parking/spaces/P01/state {"place":"P01","etat":"LIBRE","distance":120.0,"seuil":50}
PUB parking/spaces/P02/state {"place":"P02","etat":"LIBRE","distance":120.0,"seuil":50}
P01 -> OCCUPEE (25.0 cm)                       ← after moving the P01 slider to 25 cm
PUB parking/spaces/P01/state {"place":"P01","etat":"OCCUPEE","distance":25.0,"seuil":50}
```

## Check it with the Fog server
```bash
cd fog && npm start          # terminal 1 → [state] P01 OCCUPEE · P02 LIBRE | libres 1/2 | …
docker exec sp-mosquitto mosquitto_sub -v -t 'parking/#'    # terminal 2 (optional): raw messages
```
| Action in Wokwi | Expected |
|---|---|
| P01 slider to 25 cm | P01 red LED; Fog: `P01 OCCUPEE`, `libres 1/2` in under a second |
| both sliders under 50 cm | Fog: `libres 0/2 COMPLET` |
| slider back to 120 cm | green LED; Fog: `LIBRE` |
| stop the simulation | after the keep-alive (up to ~1 min), Fog: `pc1 offline`, both spaces `HORS LIGNE` |

Don't run `npm run simulate` at the same time: the simulator also pretends to be PC 1.
