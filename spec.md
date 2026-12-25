# Smart Parking — Challenge I : From Fetch Polling to MQTT · Challenge II : Security & audit · Challenge III : Local MERN Cloud

> 🇫🇷 [Version française](spec-fr.md)
>
> **Technical specification** — FSTE 2026/2027, IoT & Interfaçage (Pr. I. Nadim)
> Team of 2 · 3 sprints for Challenge I + 2 sprints for Challenge II · Tracking: [`task.md`](task.md) + board ([`board/index.html`](board/index.html))
> Version 2.0 — 2026-12-17 (Part I = Challenge I, v1.0 2026-12-10 · [Part II](#part-ii--challenge-ii--securing-edge-fog-and-mobile) = Challenge II · [Part III](#part-iii--challenge-iii--local-mern-cloud) = Challenge III, v3.0 2026-12-25)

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
- Authentication / TLS (local network only — see §10 risks). *Authentication, roles and audit are added in Challenge II (Part II); TLS stays out of scope.*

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

> **Git branches:** each laptop pulls its own branch. `pc1` = laptop A (Badr): PC 1 firmware (`firmware/pc1-places`). `pc2` = laptop B (Ayoub): PC 2 firmware (`firmware/pc2-access`), Fog server (`fog/`) and app (`mobile/`). Both branches share the documentation and never change the same files, so they merge without conflicts.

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
├── hooks/       useParkingSocket.ts   ← WebSocket + auto-reconnect (retry every 2 s)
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
| No authentication on the broker | Anyone on the LAN can open the barrier | Accepted for Challenge I; **done in Challenge II**: Mosquitto `password_file` + ACL (§15) |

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

---
---

# Part II — Challenge II : Securing Edge, Fog and Mobile

> Subject: [`docs/subjects/Mini-Projet Smart Parking — Challenge II.pdf`](docs/subjects/) · Prerequisite: the Challenge I nominal loop works (Part I, §9).
> Version 2.0 — 2026-12-17 · Sprints 4–5 in [`task.md`](task.md)

## 13. Goals

Challenge II keeps the whole Challenge I system and adds **security**, a **capacity lock on the barrier**, **roles** and a **global audit log**.

| Layer | Risk (subject) | What we implement | Section |
|---|---|---|---|
| **Edge** (ESP32 / Wokwi) | spoofing, unauthorised writes | one MQTT **account per device** + **ACL per topic** on Mosquitto; credentials in a git-ignored `secrets.h`; **local log** on each ESP32, forwarded to the Fog | §15 |
| **Fog** (Mosquitto, Node.js, WS, DB) | silent outage, barrier access, bursts, saturation, false data | **LWT** for every device and for the Fog itself; **tokens + roles** (client / admin); **anti-burst** (rate limit); **barrier lock** when `occupees ≥ capacite_totale` (except exit and emergency); **bounds + bounce** checks on sensor data; **central audit log** in SQLite | §16–17 |
| **Mobile** (React Native / Expo Go) | exposed secrets, views, errors and outages | no secret in the source code (`.env`, admin token in **SecureStore**); **client view vs admin view**; filterable **audit console** for the admin only (rejected by the Fog otherwise); readable error messages; clean resume; **local trace** on the phone | §18 |

**Unchanged from Part I:** pin maps (§4.1, §5.1), topic names and payloads (§6), consolidated state (§7.2), the 5-zone TP0 UI (§8.1).

## 14. Security architecture

```
            secrets.h (git-ignored)                       fog/.env (git-ignored)
            user pc1 / pc2 + password                     MQTT passwords · CLIENT_TOKEN · ADMIN_TOKEN
                     │                                              │
┌──────────┐  MQTT + login  ┌───────────────────────────────┐  ws://…/ws?token=…  ┌────────────────────┐
│ PC 1     │───────────────►│ Mosquitto                     │◄───────────────────►│ App — client view  │
│ PC 2     │◄──────────────►│  password_file + acl_file     │  (CLIENT_TOKEN)     │ (token from .env)  │
└──────────┘  ACL per topic │  log file ──┐                 │                     ├────────────────────┤
  local log ring buffer     │             ▼                 │  (ADMIN_TOKEN)      │ App — admin view   │
  → parking/logs/pcX        │ Fog (Node.js)                 │◄───────────────────►│ token in SecureStore│
                            │  role check · rate limit      │                     │ + audit console    │
                            │  capacity lock · data checks  │                     └────────────────────┘
                            │  audit log (SQLite) ──► admin │       both views: local trace (AsyncStorage)
                            └───────────────────────────────┘
```

**Defence in depth for the barrier.** Only the `fog` account may publish `parking/barrier/cmd` (ACL). The Fog only does it for an authenticated app whose role allows the action, after rate-limit and capacity checks. PC 2 also refuses an *entry* opening when its own count says the parking is full.

**Not in scope:** TLS (passwords travel in clear on the LAN; acceptable for the prototype, see §20), user accounts with login/password in the app (2 static tokens are enough to show the role separation).

## 15. Edge — MQTT accounts, ACL and local logs

### 15.1 Accounts and ACL (`fog/mosquitto/acl`)

`allow_anonymous false`: every client must log in. Passwords come from `fog/.env`, `npm run users` turns them into `fog/mosquitto/passwd` (PBKDF2-SHA512 hashes, the Mosquitto `$7$` format). Neither file is committed.

| Account | Used by | Read | Write |
|---|---|---|---|
| `pc1` | PC 1 | — | `parking/spaces/+/state` · `parking/devices/pc1/status` · `parking/logs/pc1` |
| `pc2` | PC 2 | `parking/spaces/+/state` · `parking/barrier/cmd` | `parking/barrier/state` · `parking/devices/pc2/status` · `parking/logs/pc2` |
| `fog` | Fog server | `parking/#` | `parking/barrier/cmd` · `parking/devices/fog/status` |
| `observer` | humans debugging (`mosquitto_sub`) | `parking/#` | — |

Consequences: PC 1 cannot open the barrier, PC 2 cannot fake a space, nobody but the Fog can send a command, and an anonymous client is refused at connection. A refused publish is **dropped by the broker** and written to its log (`Denied PUBLISH from …`); the Fog reads that log and turns it into an audit entry (§17.3).

### 15.2 Credentials on the ESP32

`firmware/<pc>/include/secrets.h` (git-ignored) holds `MQTT_HOST`, `MQTT_USER`, `MQTT_PASSWORD`. A committed `secrets.example.h` shows the format. `mqtt.connect(clientId, user, password)`. On a refused connection (wrong password), the device logs `ERREUR auth` locally and retries every 3 s.

### 15.3 Local log (both ESP32s)

Each node keeps the **last 20 events** in RAM (ring buffer) and prints each one on the serial monitor:
```
[  12.4 s] COUPURE    mqtt        connexion perdue
[  15.5 s] CONNEXION  mqtt        reconnecte apres 3.1 s
[  15.6 s] TENTATIVE  HC-SR04 P01 ANOMALIE distance hors bornes : 512.0 cm
```
Events that could not be sent (broker down) are **sent when the connection is back**, on `parking/logs/<pc>` (QoS 1, not retained):
```json
{"categorie":"COUPURE","resultat":"","objet":"mqtt","typeObjet":"capteur","message":"connexion perdue","age":3100}
```
`age` = milliseconds between the event and the sending: the Fog dates the event `now - age`, so an outage is placed at the right time even if it is reported late.

| Node | Logged events |
|---|---|
| PC 1 | boot · Wi-Fi lost / back · MQTT lost / back (with duration) · MQTT login refused · reading out of bounds (`> 400 cm` and not "no echo") |
| PC 2 | boot · Wi-Fi / MQTT lost / back · login refused · invalid command · entry refused because full (Edge guard) · barrier opened / closed · invalid space message |

## 16. Fog — roles, barrier rules, data checks

### 16.1 Tokens and roles (`fog/.env`)

| Role | How | Can |
|---|---|---|
| `client` | WS `ws://<fog>:3000/ws?token=<CLIENT_TOKEN>` | see the live state; open the barrier for **ENTREE** or **SORTIE**; receive the answers to *its own* commands |
| `admin` | same with `<ADMIN_TOKEN>` (REST: `Authorization: Bearer <ADMIN_TOKEN>`) | everything a client can + **URGENCE** opening, **FERMER**, the **audit log** (live + filter) |
| none / wrong token | — | connection refused (WS close code `4001`), logged `ERREUR` / `DENIED` |

The server answers every accepted connection with `{"type":"hello","role":"client"|"admin"}`.

### 16.2 Barrier command

App → Fog: `{"type":"command","target":"barrier","action":"OUVRIR","motif":"ENTREE","reqId":"a1b2"}` · `action ∈ {OUVRIR, FERMER}` · `motif ∈ {ENTREE, SORTIE, URGENCE}`

The Fog checks, **in this order**, and stops at the first failure:

| # | Check | Refused with (`ack.code`) | Audit |
|---|---|---|---|
| 1 | message well formed, known action / motif | `INVALID` | TENTATIVE · ANOMALIE |
| 2 | role allows it (`URGENCE` and `FERMER` = admin only) | `DENIED` | TENTATIVE · DENIED |
| 3 | **anti-burst**: at most 1 command every **3 s** per connection | `RATE_LIMITED` | TENTATIVE · RATE_LIMITED |
| 4 | **capacity lock**: `OUVRIR` + `ENTREE` refused if `occupees ≥ capacite_totale` | `FULL` | TENTATIVE · DENIED ("parking complet") |
| 5 | PC 2 online | `OFFLINE` | ERREUR |
| 6 | publish `parking/barrier/cmd`, then wait for PC 2's `parking/barrier/state` (max **3 s**) | `TIMEOUT` | ERREUR |
| ✓ | PC 2 confirmed | `ok: true` | TENTATIVE · OK |

`capacite_totale` = `CAPACITE_TOTALE` in `.env` (default 2). `SORTIE` and `URGENCE` are never blocked by the capacity lock: a car must always be able to leave, and an operator must be able to open in an emergency.

Command published to PC 2: `{"action":"OUVRIR","motif":"ENTREE","source":"mobile","reqId":"a1b2"}` (`source` = `mobile`, `admin` or `api`).

### 16.3 Checks on device data ("false data")

A message on `parking/spaces/<id>/state` is **rejected** (state unchanged, audit `TENTATIVE · ANOMALIE`) if:
- `<id>` is not a known space (P01, P02);
- `etat` is not `LIBRE` / `OCCUPEE`, or `distance` is not a number;
- `distance` is out of the HC-SR04 bounds **2 – 400 cm** (999 = "no echo" is allowed);
- `etat` does not match `distance` and `seuil` (e.g. `OCCUPEE` with 300 cm).

**Bounce:** if a space changes state again less than **1 s** after its previous change, the change is applied (it may be real) but logged `TENTATIVE · ANOMALIE` "rebond". PC 1's debounce (≈ 400 ms) makes this rare; a burst of them points at a faulty sensor or a spoofer.

The same goes for `parking/barrier/state` (`etat ∈ {OUVERTE, FERMEE}`).

### 16.4 Outages

| What | How it is detected | Audit |
|---|---|---|
| PC 1 / PC 2 disappears | broker publishes their **LWT** `offline` | COUPURE "chute brutale (LWT)" |
| PC 1 / PC 2 comes back | `online` after `offline` | CONNEXION "reconnexion" |
| Fog disappears | Fog's own LWT `parking/devices/fog/status = offline` (seen by `observer` / PC 2 logs) + "arrêt" entry on clean stop | COUPURE |
| Fog loses the broker | MQTT.js `offline` / `reconnect` events | ERREUR "broker indisponible", then CONNEXION |
| App connects / leaves | WS `connection` / `close` (code 1000/1001 = normal, other = brutal) | CONNEXION / COUPURE |

## 17. Global audit log

### 17.1 Entry

| Field | Values |
|---|---|
| `ts` | ISO time of the event |
| `categorie` | `CONNEXION` · `COUPURE` · `TENTATIVE` · `ERREUR` |
| `resultat` | `OK` · `DENIED` · `RATE_LIMITED` · `ANOMALIE` · empty (connections, outages, errors) |
| `source` | `PC1` · `PC2` · `FOG` · `MOBILE` · `INCONNU` (unauthorised object) |
| `objet` | the object itself, not only its container: `HC-SR04 P01`, `servo barriere`, `mosquitto`, `fog`, `app 192.168.1.30 (client)`… |
| `typeObjet` | `capteur` · `actionneur` · `broker` · `serveur Fog` · `client mobile` |
| `message` | human-readable description, in French (shown as is in the app) |

### 17.2 Storage and access

- SQLite `fog/data/parking.db`, table `audit` (one column per field) next to the Part I table `events`. Every entry is also printed on the Fog console (local trace).
- **Admin over WS:** on connection, the last 200 entries `{"type":"audit","entries":[…]}`, then each new one `{"type":"audit-entry","entry":{…}}`.
- **Admin over REST:** `GET /api/audit?categorie=TENTATIVE&source=PC1&limit=100` with `Authorization: Bearer <ADMIN_TOKEN>`.
- **Client:** no access. A client WS message `{"type":"audit-query"}` or a REST call without the admin token is **rejected by the Fog** (`{"type":"error","code":"DENIED"}` / HTTP 403) and itself logged `TENTATIVE · DENIED`.

### 17.3 Event catalogue

| Event | categorie | resultat | source | objet |
|---|---|---|---|---|
| device `online` (first time / after offline) | CONNEXION | | PC1 / PC2 | `ESP32 PC1` |
| device LWT `offline` | COUPURE | | PC1 / PC2 | `ESP32 PC1` |
| broker: client logged in | CONNEXION | | by account | client id |
| broker: login refused (`not authorised`) | ERREUR | DENIED | INCONNU | client id |
| broker: `Denied PUBLISH` | TENTATIVE | DENIED | by account (`INCONNU` if not a device) | topic |
| device local log (`parking/logs/pcX`) | as sent | as sent | PC1 / PC2 | as sent |
| invalid / out-of-bounds space message | TENTATIVE | ANOMALIE | PC1 | `HC-SR04 Pxx` |
| bounce | TENTATIVE | ANOMALIE | PC1 | `HC-SR04 Pxx` |
| barrier command OK / refused / limited | TENTATIVE | OK / DENIED / RATE_LIMITED | MOBILE | `app <ip> (<role>)` |
| PC 2 offline / timeout | ERREUR | | FOG | `servo barriere` |
| app connected / disconnected / bad token | CONNEXION / COUPURE / ERREUR | / / DENIED | MOBILE | `app <ip>` |
| client asks for the audit | TENTATIVE | DENIED | MOBILE | `app <ip> (client)` |
| Fog start / stop | CONNEXION / COUPURE | | FOG | `fog` |
| Fog ↔ broker lost / back | ERREUR / CONNEXION | | FOG | `mosquitto` |

The broker log is read from `fog/mosquitto/log/mosquitto.log` (path `MOSQUITTO_LOG` in `.env`). The Fog keeps a `client id → account` table from the `New client connected … u'pc1'` lines.

## 18. Mobile — secrets, views, messages, local trace

### 18.1 Secrets
- `mobile/.env` (git-ignored, copy of `.env.example`): `EXPO_PUBLIC_FOG_TOKEN=<CLIENT_TOKEN>` and optionally `EXPO_PUBLIC_FOG_URL`. Nothing secret is in the source code.
- `EXPO_PUBLIC_*` values end up inside the JavaScript bundle. That is why **only the low-privilege client token** goes there. The **admin token** is typed once on the admin screen and stored with **`expo-secure-store`** (Keychain / Keystore). It is never written in a file.

### 18.2 Views

| Screen | Route | Who | Content |
|---|---|---|---|
| Client | `/` | everyone | TP0 5-zone UI + status zone (Part I) · barrier buttons **Entrée** and **Sortie** · "Mes actions" (own commands and their result) |
| Admin | `/admin` | admin token | token form (once) · admin barrier buttons **Urgence** / **Fermer** · **audit console**: live list, filters by type (`CONNEXION`, `COUPURE`, `TENTATIVE`, `ERREUR`) and by source (`PC1`, `PC2`, `FOG`, `MOBILE`, `INCONNU`) |
| Local trace | `/journal` | everyone | last 50 local events of the phone (connections, outages, commands, errors), kept in AsyncStorage |

The client screen has no link to the audit data, and even a modified app gets nothing: the Fog checks the role (§17.2).

### 18.3 Readable messages and clean resume

| Situation | Message shown |
|---|---|
| WS connecting / lost | "Connexion au serveur Fog…" / "Connexion perdue — nouvelle tentative dans 2 s" |
| close code 4001 | "Accès refusé : jeton invalide (vérifiez mobile/.env)" — no automatic retry |
| ack `FULL` | "Parking complet : entrée refusée. La sortie reste possible." |
| ack `RATE_LIMITED` | "Trop de demandes : patientez 3 s." |
| ack `DENIED` | "Action réservée à l'administrateur." |
| ack `OFFLINE` / `TIMEOUT` | "La barrière (PC 2) est hors ligne." / "La barrière n'a pas répondu." |

Clean resume: on reconnection the app gets a fresh snapshot (Part I). A command waiting for its ack when the connection drops is cancelled locally ("commande annulée : connexion perdue") instead of staying stuck. The button is disabled while disconnected.

## 19. Acceptance criteria — Challenge II

| # | Test | Expected |
|---|---|---|
| S1 | `mosquitto_pub -t parking/x -m a` (no login) | refused `not authorised`; audit `ERREUR · DENIED · INCONNU` |
| S2 | login `pc1`, publish `parking/barrier/cmd` | dropped by the broker; barrier does not move; audit `TENTATIVE · DENIED · PC1` |
| S3 | PC 1 with a wrong password | PC 1 serial `ERREUR auth`; audit `ERREUR` |
| S4 | stop PC 1, restart it | audit `COUPURE` (LWT), then `CONNEXION reconnexion`; PC 1 local log sent after reconnection |
| S5 | P01 + P02 occupied, client taps **Entrée** | "Parking complet"; barrier stays closed; audit `TENTATIVE · DENIED` |
| S6 | same, client taps **Sortie** / admin taps **Urgence** | barrier opens; audit `TENTATIVE · OK` |
| S7 | client taps 3 times in a row | 2nd and 3rd: "Trop de demandes"; audit `RATE_LIMITED` |
| S8 | publish (as `pc1`) P01 `OCCUPEE` with distance 300, or distance 900 | state unchanged; audit `TENTATIVE · ANOMALIE` |
| S9 | client view | no audit anywhere; `audit-query` → `DENIED` |
| S10 | admin view | audit live; filter `TENTATIVE` + `PC1` shows only those |
| S11 | `git grep` for the passwords / admin token | nothing found (only `*.example` placeholders) |
| S12 | stop the Fog, restart | app: readable message, then resumes alone; audit `COUPURE fog` / `CONNEXION fog`; phone local trace shows the outage |
| S13 | PC 2 stopped, admin taps **Urgence** | "La barrière (PC 2) est hors ligne"; audit `ERREUR` |

`fog/tools/scenarios.js` plays S1, S2, S7, S8, S9 and the bad-token case automatically, for the demo.

## 20. Limits (documented)

| Limit | Why accepted | Next step |
|---|---|---|
| No TLS: MQTT passwords and tokens in clear on the LAN | local prototype on a private hotspot | Mosquitto `listener 8883` + certificates, `wss://` |
| The client token is visible in the app bundle | it only gives client rights; the admin token is never bundled | per-user login, short-lived tokens (JWT) |
| Static tokens, no expiry | 2 roles are enough for the challenge | token rotation |
| Rate limit per connection (reconnecting resets it) | simple to explain and to show | per-token / per-IP window |
| Local logs in RAM on the ESP32 (lost on reboot) | the Fog keeps the central copy | flash storage (LittleFS) |

---

# Part III — Challenge III : Local MERN Cloud

> Version 3.0 — 2026-12-25 · Code: [`cloud/`](cloud/README.md) · Tracking: Sprint 6 in [`task.md`](task.md)

## 21. Goals

| # | Goal | Done by |
|---|---|---|
| A | Keep the IoT history and the audit in **MongoDB**, reliably (no loss, no duplicates), with time indexes | Fog → MQTT → Cloud server → MongoDB |
| B | **React dashboard**: time series and filters | `cloud/client` |
| C | **Explanation chatbot** grounded in MongoDB, citing source and time | `cloud/server/chat.js` |
| D | **Seed script**: 7 days of varied demo data | `cloud/server/seed.js` |

Everything runs on the Fog laptop ("local Cloud"): MongoDB in Docker, Express + React with Node.js.
The SQLite of the Fog stays the live store; MongoDB is the long-term store for analysis.

## 22. Ingestion (A)

**New topics** (published by the Fog right after each SQLite write, QoS 1, **not retained**: they are events, not states):

| Topic | Payload | Unique id |
|---|---|---|
| `parking/history` | `{id, ts, kind: place\|barrier\|device, subject, value, source, distance, global}` | `ev-<SQLite id>` |
| `parking/audit` | `{id, ts, categorie, resultat, source, objet, typeObjet, message}` | `au-<SQLite id>` |

**Accounts and ACL:** `fog` may write both topics; the new account `cloud` may only **read** them (password
`MQTT_PASS_CLOUD` in `fog/.env`, hashed by `npm run users`). `npm run test:acl` covers the new cells.

**Reliability:**

1. persistent session (`clientId sp-cloud`, `clean: false`): the broker queues QoS 1 messages while the Cloud is offline;
2. the PUBACK is sent **after** MongoDB has saved the document (`client.handleMessage`), retry every 2 s if MongoDB is down;
3. idempotent save: `_id` = message id, `updateOne` + `$setOnInsert` + `upsert`: a resent message is saved once.

**MongoDB** (`smartparking`): collections `events` and `audit`; indexes `{ts:-1}` on both, `{subject:1, ts:-1}` on
`events`, `{categorie:1, ts:-1}` on `audit`.

## 23. API and dashboard (B)

Express on `127.0.0.1:4100`; every route takes `?from=&to=` (ISO dates, default: last 24 h).

| Route | Returns |
|---|---|
| `GET /api/health` | MongoDB / MQTT state, counts |
| `GET /api/summary` | counts by category and result, openings, space changes |
| `GET /api/series/occupancy` | `[{t, occupees, libres, horsLigne}]` one point per change (step chart) |
| `GET /api/series/audit` | entries per slot (10 min / 1 h / 6 h) and category (`$dateTrunc`) |
| `GET /api/events` | history, filters `kind`, `subject` |
| `GET /api/audit` | audit, filters `categorie`, `resultat`, `source`, `q` (text) |
| `POST /api/chat` | `{question, from, to}` → `{intent, period, answer, citations[]}` |

Dashboard: one filter row (period presets or custom dates) → KPI tiles → occupancy chart → audit chart → audit
table → history table; chatbot on the side. Each chart can be shown as a table; light and dark themes.

## 24. Chatbot (C)

Rule-based, in French, no AI model: keywords give the **intent** and the **period**, a MongoDB query gives the facts,
the answer cites the stored documents used (time · source · object · message).

| Intent | Rule |
|---|---|
| summary (default) | counts, occupancy rate per space, % of time full, openings, notable points |
| refusals | DENIED grouped by cause, read from the audit message: capacity lock, broker ACL, role, token, MQTT password |
| outages | `COUPURE` from the Last Will (or the Fog stopping) by source; duration until the next `CONNEXION`; **repeated** = ≥ 3 in the period |
| flapping | ≥ 4 changes of the same space within 2 min + Fog `rebond` anomalies |
| anomalies / bursts / barrier / occupancy / help | direct queries on `ANOMALIE`, `RATE_LIMITED`, openings, occupancy |

Period words: « dernière heure », « N h », « aujourd'hui », « hier », « N jours », « semaine »; otherwise the dashboard period.

## 25. Demo data (D)

`npm run seed`: 7 days ending now, fixed random seed (same story each run), `_id` prefixed `seed-` so that real data
is never deleted. Contents: space cycles (busier by day), barrier openings, entries refused when full, repeated
PC 1 outages, PC 2 outage + emergency refused, Fog restart, P02 flapping, bursts, false data, night-time token and
password attack, ACL denial, role denials, app connections.

## 26. Acceptance criteria and limits — Challenge III

| # | Test | Expected |
|---|---|---|
| C1 | PC 1 changes P01 | a new document in `events` within 1 s; visible in the dashboard |
| C2 | stop the Cloud server, change 3 states, restart it | the missed messages arrive ("session resumed"), no gap |
| C3 | stop MongoDB, change a state, start MongoDB | "MongoDB unavailable — retrying", then the document is saved |
| C4 | the broker resends a message | still one document (same `_id`) |
| C5 | `test:acl` | `cloud` reads history/audit, cannot write anything; others cannot read history/audit |
| C6 | chatbot « Pourquoi les refus ? » on the seed | causes with counts and cited entries |
| C7 | chatbot « Coupures répétées de PC1 ? » / « P02 oscille ? » | the seeded cluster / episode found, with times |

| Limit | Why accepted | Next step |
|---|---|---|
| Broker `persistence false`: the Cloud's queue is lost if the broker restarts | prototype; the Fog's SQLite still has everything | `persistence true`, or a resync from SQLite on start |
| No login on the dashboard (listens on 127.0.0.1 only) | single admin laptop | admin token as in the Fog |
| Rule-based chatbot (fixed keywords) | answers are exact and checkable | an LLM restricted to the same queries and citations |
