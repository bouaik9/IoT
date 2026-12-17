# PC 2 — Access node (SP-22 → SP-25, SP-42)

> 🇫🇷 [Version française](README-fr.md)

Runs on **laptop B (Ayoub)**, branch `pc2`, next to the Fog server.

**What it does:** listens to the space states published by PC 1, computes the free count **itself** (Edge), shows it on the LCD and the global LEDs, and moves the barrier (servo) when the Fog sends a command. The barrier closes by itself after 5 s. The LCD and LEDs keep working even if the Fog server is down.

```
parking/spaces/+/state ──► count free spaces ──► LCD "Places 1/2 libre" + LED green / red
parking/barrier/cmd    ──► servo 90° (OUVRIR) / 0° (FERMER, or auto after 5 s) ──► parking/barrier/state
```

| Part | Wokwi id | ESP32 pin |
|---|---|---|
| LCD1602 I2C (addr 0x27) | `lcd` | SDA 21, SCL 22 |
| Servo SG90 | `servo` | PWM 13 |
| Global LED green (not full) | `ledg` | 26 via 1 kΩ |
| Global LED red (full) | `ledr` | 27 via 1 kΩ |

| File | Role |
|---|---|
| `diagram.json` | circuit (SP-22) |
| `src/main.cpp` | firmware: subscriptions + free count (SP-23), LCD + LEDs (SP-24), servo + auto-close + barrier state (SP-25), Challenge II login / checks / Edge guard / local log (SP-42) |
| `include/journal.h` | local log: last 20 events in RAM, printed, sent to the Fog on `parking/logs/pc2` (spec §15.3) |
| `include/secrets.example.h` → `include/secrets.h` | broker address + MQTT account `pc2` and its password — `secrets.h` is git-ignored |
| `platformio.ini` | libraries: `256dpi/MQTT`, `ArduinoJson`, `LiquidCrystal_I2C`, `ESP32Servo` |

**LCD (16 characters per line, refreshed only on change)**
```
Places 1/2 libre        PARKING COMPLET        Attente capteurs     ← nothing received from PC 1 yet
Barriere FERMEE         Barriere OUVERTE
```

## Challenge II on PC 2
- **Login:** `mqtt.connect("sp-pc2", "pc2", password)`. The broker ACL only allows `pc2` to read the spaces and the commands, and to write the barrier state, its status and its log. A refused login is logged once (`ERREUR DENIED`) and retried every 3 s.
- **Checks on what it receives:** a space message with an unknown state, a distance out of 2–400 cm (999 = no echo is allowed) or a state that does not match the distance is **ignored**. An unknown action is logged `TENTATIVE ANOMALIE`.
- **Edge guard:** `OUVRIR` with `motif = ENTREE` is refused when its own count says the parking is full (`TENTATIVE DENIED`, barrier state republished `FERMEE` with `source: "refus"`). `SORTIE` and `URGENCE` always open. This is a second lock behind the Fog's.
- **Local log:** boot, Wi-Fi / MQTT lost and back (with the outage duration), refused login, openings and closings, refusals. Printed on the serial monitor, sent to the Fog when connected, including events from an outage.

## Run

1. Broker + Fog running on this laptop ([fog/README.md](../../fog/README.md)).
2. Once: `cp include/secrets.example.h include/secrets.h`, then put `MQTT_PASS_PC2` from `fog/.env` in `MQTT_PASSWORD`. Keep `MQTT_HOST "host.wokwi.internal"` (broker on this laptop).
3. VS Code → **Open Folder** → `firmware/pc2-access` → `pio run` → `F1` → **Wokwi: Start Simulator**.

Missing `secrets.h`? The build stops with: *Copy include/secrets.example.h to include/secrets.h…*

**Expected serial monitor**
```
Smart Parking - PC 2 (access: barrier, LCD, global LEDs)
[    0.0 s] CONNEXION  ESP32 PC2        demarrage
Wi-Fi: connecting to Wokwi-GUEST... connected, IP 10.13.37.2
MQTT: connecting to host.wokwi.internal:1883 as pc2 ... connected
[    4.1 s] CONNEXION  ESP32 PC2 mqtt   connecte au broker
PUB parking/barrier/state {"etat":"FERMEE","source":"boot"}
<<  parking/spaces/P01/state {"place":"P01","etat":"LIBRE","distance":120.0,"seuil":50}
LCD: libres 2/2 | barriere FERMEE
<<  parking/barrier/cmd {"action":"OUVRIR","motif":"ENTREE","source":"mobile","reqId":"k3j9x1"}
PUB parking/barrier/state {"etat":"OUVERTE","source":"mobile"}
[   21.3 s] TENTATIVE  servo barriere   OK ouverture ENTREE par mobile
```

## Tests (spec §9 and §19)
| # | Action | Expected |
|---|---|---|
| B1 | P01 + P02 occupied (PC 1 sliders < 50 cm, or `npm run simulate` keys 1 and 2) | LCD `PARKING COMPLET`, red LED |
| B2 | free one space | LCD `Places 1/2 libre`, green LED |
| B3 | app → **Ouvrir la barrière** (or `curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" "localhost:3000/api/barrier/open?motif=URGENCE"`) | servo 90°, `OUVERTE` published, `FERMEE` 5 s later |
| S5 | full + app **Ouvrir la barrière** | refused by the Fog, servo does not move |
| S13 | stop the simulation, admin **Ouverture d'urgence** | app: "La barrière (PC 2) est hors ligne"; audit `COUPURE` (LWT) then `ERREUR` |
| S3 | wrong password in `secrets.h` | serial `ERREUR DENIED … identifiants invalides`; audit `ERREUR DENIED PC2` |

Before Challenge II, the barrier command could be sent by anyone with `mosquitto_pub`; now only the `fog` account may publish `parking/barrier/cmd`.

**Verified:** `pio run` ✓ (RAM 16 %, flash 77 %). **To do:** run in Wokwi (B1–B3, S3, S5, S13), then set SP-22 → SP-25 and SP-42 to DONE.
