# Smart Parking — Challenge I : From Fetch Polling to MQTT

> 🇫🇷 [Version française](spec-fr.md)
>
> **Technical specification** — FSTE 2026/2027, IoT & Interfaçage (Pr. I. Nadim)
> Team of 2 · 3 sprints of 1 week · Tracking: [`task.md`](task.md) + board ([`board/index.html`](board/index.html))
> Version 1.0 — 2026-12-10

---

## 1. Context

| Lab | What we built | What we reuse |
|---|---|---|
| **TP0** — React Native | Expo app, 5-zone screen (header, search, stats cards, list, action buttons) on static `PARKING_DATA` | The **whole UI**, kept as is (challenge requirement) |
| **TP1** — PlatformIO + Wokwi | Toolchain, Blink on ESP32 | `platformio.ini` / `wokwi.toml` / `diagram.json` workflow |
| **TP2** — Connected space | HC-SR04 + 2 LEDs, Edge decision (≤ 50 cm ⇒ occupied), JSON API, `parking.html` **polling every 3 s**, ngrok | `lireDistanceCm()`, `appliquerEtat()`, `connecterWiFi()`, `millis()` loop, JSON payload shape |

**Problem with the TP2 design:** every client polls every device every 3 s. Changes appear 0–3 s late, traffic grows with *clients × devices*, and there is no way to send a command back to a device.

**Challenge I goal:** replace polling with an **event-driven, bidirectional** architecture:
**MQTT** between devices and the Fog server, and **WebSocket** between the Fog server and the phone. Sensors and actuators are split across **two simulated ESP32s on two PCs**.

---

## 2. Scope

### In scope (graded)
1. **PC 1 — Spaces node:** 2 spaces (detection + 4 LEDs), publishes state changes over MQTT.
2. **PC 2 — Access node:** subscribes to space states, drives the LCD1602 and global LEDs, actuates the servo barrier on command, and publishes the barrier state.
3. **Fog server:** Mosquitto broker + Node.js MQTT ⇄ WebSocket bridge, holding the consolidated state.
4. **Mobile app:** TP0 UI kept, live data, new barrier/global status area, and an **"Ouvrir la barrière"** button replacing **"Simuler changement statut P01"**.

### Out of scope (Challenge I)
- Real hardware (everything runs in Wokwi).
- Badge reader / access control (listed in the general description, not part of Challenge I).
- Authentication / TLS (local network only — see §10 risks).

---

## 3. Architecture

```
┌──────────────────────────┐                     ┌───────────────────────────────┐
│ PC 1 — Spaces node        │                     │ PC 2 — Access node             │
│ ESP32 (Wokwi)             │                     │ ESP32 (Wokwi)                  │
│ • HC-SR04 ×2 (P01, P02)   │                     │ • Servo SG90 (barrier)         │
│ • LED green/red ×2        │                     │ • LCD1602 I2C                  │
│                           │                     │ • Global LED green/red         │
└────────────┬─────────────┘                     └──────────────┬────────────────┘
             │ PUB parking/spaces/+/state                       │ SUB parking/spaces/+/state
             │ LWT parking/devices/pc1/status                   │ SUB parking/barrier/cmd
             │                                                  │ PUB parking/barrier/state
             ▼            MQTT (TCP 1883)                        ▼
      ┌──────────────────────────────────────────────────────────────────┐
      │ Fog server (Node.js)                                               │
      │  Mosquitto broker  ◄──►  Bridge: MQTT client + state store         │
      │                            + WebSocket server (/ws)                │
      │                            + REST API (/api/…) + SQLite log        │
      └──────────────────────────────────┬───────────────────────────────┘
                                         │ WebSocket (ws://<fog-ip>:3000/ws)
                                         │  ↓ state snapshots   ↑ commands
                                         ▼
                              ┌────────────────────────┐
                              │ Smartphone — Expo Go    │
                              │ React Native (TP0 UI)   │
                              └────────────────────────┘
```

### Design principles
- **Edge decides.** The FREE/OCCUPIED decision stays on PC 1, as in TP2. PC 2 computes the free count **itself** from the space topics, so the LCD keeps working if the Fog server is down.
- **Single source of truth = the space topics.** The global state ("full / not full") is *derived* on PC 2 (for the LCD and LEDs) and on the Fog server (for the app). It is never published as an independent fact, so the two views cannot disagree.
- **Push, never poll.** Devices publish **only on change**. The Fog server pushes to the phone **only on change**. The only periodic activity is the sensor sampling inside PC 1.
- **Late joiners get the current state.** State topics are **retained**, and the Fog server sends a full snapshot as soon as a WebSocket client connects.

### Deployment (team of 2 = 2 laptops + phones)

| Machine | Runs |
|---|---|
| Laptop A — Badr | PC 1 simulation (Wokwi in VS Code) |
| Laptop B — Ayoub | PC 2 simulation (Wokwi in VS Code) **+ Fog server** (Mosquitto + Node.js) |
| Phone | Expo Go app, on the **same Wi-Fi** as laptop B |

> The subject lists "PC (Fog & Cloud)" as a separate machine. With 2 members, we co-host it on laptop B. The architecture does not change: the Fog server is reached by IP, so it can move to a third machine without code changes.

---

## 4. PC 1 — Spaces node (ESP32 / Wokwi)

### 4.1 Hardware map

| Part | Wokwi `type` | id | ESP32 pin(s) |
|---|---|---|---|
| ESP32 DevKit C v4 | `board-esp32-devkit-c-v4` | `esp` | — |
| HC-SR04 — space P01 | `wokwi-hc-sr04` | `us1` | TRIG **5**, ECHO **18** (as in TP2) |
| HC-SR04 — space P02 | `wokwi-hc-sr04` | `us2` | TRIG **19**, ECHO **23** |
| LED green P01 (free) | `wokwi-led` | `led1g` | **26** via 1 kΩ (as in TP2) |
| LED red P01 (occupied) | `wokwi-led` | `led1r` | **27** via 1 kΩ (as in TP2) |
| LED green P02 (free) | `wokwi-led` | `led2g` | **25** via 1 kΩ |
| LED red P02 (occupied) | `wokwi-led` | `led2r` | **33** via 1 kΩ |

### 4.2 Behaviour
1. Every **200 ms**, measure the distance of each space (`lireDistanceCm(trig, echo)`, generalised from TP2).
2. Raw decision: `distance ≤ 50 cm ⇒ OCCUPEE`, otherwise `LIBRE` (same threshold as TP2). No echo (999) ⇒ `LIBRE`.
3. **Debounce:** a new state is accepted only after **2 consecutive** identical readings (≈ 400 ms), to avoid flapping at the threshold.
4. On an accepted change:
   - update the space's LEDs immediately (red ON/green OFF if occupied, the reverse if free);
   - **publish** to `parking/spaces/<id>/state` (QoS 1, **retained**).
5. On (re)connection to the broker: publish `online` on the status topic, then **republish both current states** so the retained values are fresh.

### 4.3 Code structure
```cpp
struct Place { const char* id; uint8_t trig, echo, ledFree, ledOcc;
               bool occupee; uint8_t stableCount; float distance; };
Place places[2] = { {"P01", 5, 18, 26, 27}, {"P02", 19, 23, 25, 33} };
```
No `delay()` in `loop()`: use `millis()` timers (TP2 step 5) and call `mqtt.loop()` on every iteration.

---

## 5. PC 2 — Access node (ESP32 / Wokwi)

### 5.1 Hardware map

| Part | Wokwi `type` | id | ESP32 pin(s) |
|---|---|---|---|
| ESP32 DevKit C v4 | `board-esp32-devkit-c-v4` | `esp` | — |
| LCD1602 I2C | `wokwi-lcd1602` (`"pins": "i2c"`) | `lcd` | SDA **21**, SCL **22**, addr **0x27** |
| Servo SG90 | `wokwi-servo` | `servo` | PWM **13** |
| Global LED green (not full) | `wokwi-led` | `ledg` | **26** via 1 kΩ |
| Global LED red (full) | `wokwi-led` | `ledr` | **27** via 1 kΩ |

### 5.2 Behaviour
1. Subscribe to `parking/spaces/+/state` and `parking/barrier/cmd` (QoS 1).
2. Keep a local table `{P01: LIBRE|OCCUPEE|INCONNU, P02: …}`. `libres = count(LIBRE)`.
3. **Global LEDs:** `libres == 0` ⇒ red ON, green OFF ("COMPLET"); otherwise green ON, red OFF.
4. **LCD** (refreshed only on change):
   ```
   Places: 1/2 libre     ← or "PARKING COMPLET"
   Barriere: FERMEE      ← or "OUVERTE"
   ```
5. **Barrier:**
   - `OUVRIR` → servo to **90°**, publish `OUVERTE`;
   - `FERMER` → servo to **0°**, publish `FERMEE`;
   - **auto-close after 5 s** (configurable `AUTO_CLOSE_MS`) → publish `FERMEE`;
   - an `OUVRIR` received while already open restarts the 5 s timer;
   - at boot: servo at 0°, publish `FERMEE`.
6. On (re)connection: publish `online` on its status topic, republish the barrier state, and re-subscribe.

---

## 6. MQTT contract

Broker: **Mosquitto 2.x** on the Fog machine, port **1883**, anonymous (LAN only).
Client library on ESP32: **`256dpi/MQTT`** (arduino-mqtt), chosen because it supports **QoS 1 publish + retain + LWT**. PubSubClient can only *publish* at QoS 0.

| Topic | Publisher | Subscribers | QoS | Retained | Payload |
|---|---|---|---|---|---|
| `parking/spaces/P01/state` | PC 1 | PC 2, Fog | 1 | **yes** | `{"place":"P01","etat":"OCCUPEE","distance":23.4,"seuil":50}` |
| `parking/spaces/P02/state` | PC 1 | PC 2, Fog | 1 | **yes** | same shape |
| `parking/barrier/state` | PC 2 | Fog | 1 | **yes** | `{"etat":"OUVERTE","source":"mobile"}` · `etat ∈ {OUVERTE, FERMEE}` · `source ∈ {mobile, auto, boot}` |
| `parking/barrier/cmd` | Fog | PC 2 | 1 | **no** ⚠ | `{"action":"OUVRIR","source":"mobile","reqId":"a1b2"}` · `action ∈ {OUVRIR, FERMER}` |
| `parking/devices/pc1/status` | PC 1 (+ LWT) | Fog | 1 | **yes** | `online` / `offline` |
| `parking/devices/pc2/status` | PC 2 (+ LWT) | Fog | 1 | **yes** | `online` / `offline` |

**Why these choices**
- **Space/barrier states: QoS 1 + retained.** A state must not be lost, and a subscriber that connects later (PC 2 rebooting, the Fog server restarting) must immediately get the *current* value without waiting for the next change.
- **Commands: QoS 1, NOT retained.** A retained `OUVRIR` would be replayed to PC 2 at every reconnection and open the barrier by itself.
- **LWT (Last Will):** if an ESP32 disappears, the broker publishes `offline` for it. The app then shows its spaces as **HORS LIGNE**, the same grey state as TP2.
- The space payload keeps the **TP2 JSON shape** (`place`, `etat`, `distance`, `seuil`). The data is unchanged; only the transport changed from *pull* to *push*.

---

## 7. Fog server (Node.js)

### 7.1 Stack
Node.js ≥ 20 · `mqtt` (MQTT.js) · `ws` · `express` · `better-sqlite3`. One HTTP server on port **3000** serves both REST (`/api/*`) and WebSocket (`/ws`).

### 7.2 Consolidated state (in memory)
```json
{
  "places": [
    {"id":"P01","etat":"OCCUPEE","distance":23.4,"online":true,"updatedAt":"2026-12-12T10:15:02.120Z"},
    {"id":"P02","etat":"LIBRE","distance":120.0,"online":true,"updatedAt":"…"}
  ],
  "global":  {"total":2,"libres":1,"occupees":1,"horsLigne":0,"complet":false},
  "barrier": {"etat":"FERMEE","source":"auto","updatedAt":"…"},
  "devices": {"pc1":"online","pc2":"online"},
  "serverTime": "…"
}
```
Rules: `complet = (libres == 0 && horsLigne == 0)`. A space is counted as `horsLigne` (not as free or occupied) when its device is `offline` or when no state has been received for it yet. A device whose status has never been received is `"unknown"`.

### 7.3 WebSocket contract (`ws://<fog-ip>:3000/ws`)

| Direction | Message | When |
|---|---|---|
| server → app | `{"type":"state","data":<consolidated state>}` | on connect, then on **every** change |
| app → server | `{"type":"command","target":"barrier","action":"OUVRIR","reqId":"a1b2"}` | user taps "Ouvrir la barrière" |
| server → app | `{"type":"ack","reqId":"a1b2","ok":true}` | command published to MQTT |
| server → app | `{"type":"ack","reqId":"a1b2","ok":false,"error":"PC2 offline"}` | PC 2 offline / invalid command |

Sending the **full snapshot** each time (instead of deltas) is deliberate. The state is only a few hundred bytes, and it makes the app stateless and impossible to desynchronise.

### 7.4 REST API (debug, persistence, stats)
| Method | Route | Purpose |
|---|---|---|
| GET | `/api/state` | current consolidated state (same as the WS snapshot) |
| GET | `/api/events?limit=50` | last MQTT events (log) |
| GET | `/api/stats` | per-space occupancy rate today, number of barrier openings |
| POST | `/api/barrier/open` | test the command path without the phone |

### 7.5 Persistence (SQLite `fog/data/parking.db`)
```sql
CREATE TABLE events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,            -- ISO time of reception
  topic TEXT NOT NULL,
  subject TEXT,                -- P01 / P02 / barrier / pc1 / pc2
  value TEXT NOT NULL          -- OCCUPEE / LIBRE / OUVERTE / FERMEE / online / offline
);
```

---

## 8. Mobile app (React Native / Expo)

### 8.1 What stays (TP0 UI, unchanged)
Header · search `TextInput` · 3 stats cards (Total / Libres / Occupées) · `FlatList` of spaces · primary button "Voir sur la carte". Same styles, colours and Flexbox layout (§ TP0 Tâche 1).

### 8.2 What changes

| TP0 | Challenge I |
|---|---|
| `PARKING_DATA` constant (P01…P05) | live `state.places` from the WebSocket (P01, P02) |
| stats computed from mock data | computed from `state.global` |
| row: `• P01 - Libre (120m)` | row: `• P01 - Libre (120.0 cm)`, `Hors ligne` in grey when the device is offline |
| — | **New status zone** (between stats and list): `Barrière : FERMÉE` · `Parking : NON COMPLET`, plus a small connection dot (live / reconnecting) |
| "Simuler changement statut P01" | **"Ouvrir la barrière"** → sends the WS command. Disabled while waiting for an ack or when disconnected; shows the result |

### 8.3 Code organisation
```
mobile/
├── src/app/_layout.tsx, index.tsx
├── components/  StatCard.tsx, ParkingSpotRow.tsx, StatusPanel.tsx, BarrierButton.tsx
├── hooks/       useParkingSocket.ts   ← WebSocket + auto-reconnect (backoff 1→2→5 s)
└── config.ts    FOG_WS_URL = process.env.EXPO_PUBLIC_FOG_WS ?? "ws://192.168.x.x:3000/ws"
```
No `setInterval` + `fetch` anywhere: removing them is the point of the challenge.

---

## 9. Acceptance criteria (mapped to the grading grid)

| # | Deliverable | Test | Expected |
|---|---|---|---|
| A1 | PC 1 | slider P01 120 → 25 cm | P01 red ON / green OFF; MQTT message on `parking/spaces/P01/state` |
| A2 | PC 1 | slider P02 25 → 120 cm | P02 green ON / red OFF; message published once (no flapping) |
| A3 | PC 1 | `mosquitto_sub -v -t 'parking/#'` started *after* the changes | retained states received immediately |
| B1 | PC 2 | P01 + P02 occupied | LCD `PARKING COMPLET`, global red ON |
| B2 | PC 2 | free one space | LCD `Places: 1/2 libre`, global green ON |
| B3 | PC 2 | `mosquitto_pub -t parking/barrier/cmd -m '{"action":"OUVRIR"}'` | servo → 90°, `OUVERTE` published, auto-close after 5 s, `FERMEE` published |
| C1 | MQTT + WS | sensor change → phone | phone updates in **< 1 s**, with no HTTP request in the Fog log |
| C2 | MQTT + WS | phone button → barrier | servo moves in **< 1 s**, app shows `OUVERTE` then `FERMÉE` |
| C3 | MQTT + WS | stop PC 1 simulation | app shows P01/P02 **Hors ligne** (LWT) |
| D1 | App | visual check vs TP0 Figure 1 | same 5-zone layout, colours and styles |
| D2 | App | status zone | barrier + global state live |
| D3 | App | kill and restart the Fog server | app reconnects by itself and gets the snapshot |

---

## 10. Risks & mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| **Wokwi ESP32 cannot reach the broker** (TP2 only forwarded *inbound* traffic). Wokwi docs: reaching your PC (`host.wokwi.internal`) or the LAN needs the *private gateway*, documented for paying users; the free *public gateway* only reaches the internet | Blocks everything | **Sprint 1 spike first** ([SP-11](docs/spikes/SP-11-wokwi-mqtt.md), firmware `firmware/spike-mqtt`). Try `host.wokwi.internal:1883` (same PC), then the LAN IP of laptop B. Fallback: local Mosquitto on laptop A **bridged** to the Fog broker, or a public broker (`test.mosquitto.org`) with a unique topic prefix |
| Mosquitto 2.x listens on localhost only by default | Remote clients refused | `listener 1883 0.0.0.0` + `allow_anonymous true` in `mosquitto.conf` |
| Phone cannot reach the Fog server | App blank | Same Wi-Fi (or laptop hotspot); firewall rule for TCP 3000 / 1883; IP set in `EXPO_PUBLIC_FOG_WS` |
| University Wi-Fi isolates clients | Demo fails | Use a phone hotspot that all devices join; tested before the demo |
| Retained command replays | Barrier opens on its own | Commands are **never** retained (§6) |
| No authentication on the broker | Anyone on the LAN can open the barrier | Accepted for the prototype; documented. Next step: Mosquitto `password_file` + ACL |

---

## 11. Repository layout

```
IoT/
├── spec.md                  ← this document
├── task.md                  ← backlog & sprints (source of truth for the board)
├── board/index.html         ← tracking board (reads task.md)
├── firmware/
│   ├── pc1-places/          platformio.ini · wokwi.toml · diagram.json · src/main.cpp
│   └── pc2-access/          platformio.ini · wokwi.toml · diagram.json · src/main.cpp
├── fog/
│   ├── mosquitto/mosquitto.conf
│   ├── src/  index.js · mqttBridge.js · wsServer.js · state.js · db.js · api.js
│   └── package.json
├── mobile/                  Expo app (from TP0)
└── docs/                    subject PDFs, screenshots, weekly slides
```

---

## 12. Open questions for the teacher

1. When the parking is **full**, should the manual "Ouvrir la barrière" still open it (operator override)? *Current choice: yes.*
2. Is **auto-close after 5 s** acceptable, or should the app also have a "Fermer" button? *Current choice: auto-close, with `FERMER` supported in the protocol.*
3. Is co-hosting the Fog server on PC 2's laptop acceptable for a team of 2?
4. Are the REST API and DB expected in Challenge I, or reserved for a later challenge? *Current choice: minimal version in Sprint 2.*
