# Implementation log

What has been built so far, where it lives, how it works and how it was verified.
Plan and statuses: [task.md](../task.md) · design: [spec.md](../spec.md) · how to run: [README.md](../README.md).

_Last updated: 2026-12-11_

## Summary

| Task | What | Status | Verified |
|---|---|---|---|
| SP-01 | TP0 — React Native app (`tps/tp0-react-native/`) | DONE | type check + lint ✓, web render matches TP0 Figure 1 ✓, Expo Go on phone ☐ |
| SP-02 | TP1 — Blink (`tps/tp1-blink/`) | DONE | `pio run` ✓, Wokwi blink + serial output ✓ |
| SP-03 | TP2 — connected space (`tps/tp2-http-server/`) | DONE | `pio run` ✓, `parking.html` loads (HORS LIGNE without simulation) ✓, API in Wokwi ☐ |
| SP-06 | Technical specification (`spec.md`) | DONE | — |
| SP-07 | Backlog and sprint plan (`task.md`) | DONE | parsed by the board: 38 tasks, 76 pts ✓ |
| SP-08 | Live project board (`board/`) | DONE | end-to-end test on a copy of the repo ✓ |
| SP-10 | Repository structure | DONE | — |
| SP-11 | Spike: Wokwi ESP32 → Mosquitto (`firmware/spike-mqtt/`) | IN PROGRESS | `pio run` ✓, run in Wokwi ☐ |
| SP-12 | Mosquitto broker (`fog/`) | DONE | pub/sub ✓, retained QoS 1 ✓, LAN access ✓ (Docker) |
| SP-13–15 | PC 1 spaces node (`firmware/pc1-places/`) | REVIEW | `pio run` ✓, run in Wokwi ☐ |
| SP-16 | Fog: Node.js project, MQTT subscriber, consolidated state (`fog/src/`) | DONE | run with a temporary broker ✓ (changes, COMPLET, offline, invalid message) |
| SP-17 | Fog: WebSocket server (`fog/src/wsServer.js`) | DONE | state on connect ✓, push on change ✓ |
| SP-18, SP-19 | App: `useParkingSocket` hook + live data (`mobile/`) | REVIEW | web build in Chrome ✓ (live update, Hors ligne, auto-reconnect), Expo Go on phone ☐ |

✓ = done · ☐ = still to do by the team (needs the Wokwi window or a phone)

---

## Sprint 0 — Foundations & planning

### SP-01 · TP0 — React Native app
**Folder:** [`tps/tp0-react-native/`](../tps/tp0-react-native/) · Expo SDK 58, Expo Router, TypeScript

The 5-zone screen from the TP0 subject, built with simulated data:

| Zone | Implementation |
|---|---|
| 1. Header | `View` + `Text`: "Smart Parking", "Campus FSTE · Places à proximité" |
| 2. Search | `TextInput`; filters the list by space ID |
| 3. Stats | 3 × `StatCard` in a row (Total / Libres / Occupées), computed from the data |
| 4. List | `FlatList` inside a `flex: 1` box: fills the remaining height and scrolls |
| 5. Actions | 2 × `Pressable`: "Voir sur la carte" (alert), "Simuler changement statut P01" (toggles P01, stats update) |

- Files: `src/app/_layout.tsx` (Stack, `headerShown: false`), `src/app/index.tsx`, `components/StatCard.tsx`, `components/ParkingSpotRow.tsx`, `data/parking.ts`.
- Styles follow the subject's Tâche 1 table exactly (colours `#032B59`, `#0066FF`, pastels `#EBF3FF` / `#E6F8F0` / `#FEE2E2`, radii 12/16).
- Beyond the PDF: the search field actually filters, and the "simulate" button actually toggles P01, which is the button Challenge I replaces.
- Template demo screens and unused images were removed; the app is named "Smart Parking".
- **Verified:** `npx tsc --noEmit` ✓, `npx expo lint` ✓, web export rendered at phone size → [docs/screenshots/tp0-app-web.png](screenshots/tp0-app-web.png).
- **To do:** run in Expo Go and add a phone screenshot.

### SP-02 · TP1 — Blink
**Folder:** [`tps/tp1-blink/`](../tps/tp1-blink/)

`platformio.ini`, `src/main.cpp`, `wokwi.toml`, `diagram.json` as given in the TP1 subject: green LED on GPIO 23 through 220 Ω, toggling every second.
- One addition to `diagram.json`: TX/RX wired to `$serialMonitor`, so `Serial.print` output is visible (TP2 explains that it is needed).
- **Verified:** `pio run` → SUCCESS (RAM 7.1 %, flash 21.9 %); Wokwi run shows `Smart Parking P01 - ESP32 pret` then `LED ON` / `LED OFF`.

### SP-03 · TP2 — Connected parking space
**Folder:** [`tps/tp2-http-server/`](../tps/tp2-http-server/)

- **Firmware** (`src/esp32-http-server.cpp`, state after step 9 / Annexe A): HC-SR04 measurement (`duration / 58`), Edge decision `≤ 50 cm ⇒ OCCUPEE`, green/red LEDs on GPIO 26/27, Wi-Fi Wokwi-GUEST, HTTP server with `GET /api/parking/P01`, CORS headers and `OPTIONS` pre-flight (204), `millis()` loop instead of `delay()`.
- **Circuit** (`diagram.json`): ESP32 + HC-SR04 (TRIG 5, ECHO 18) + 2 LEDs with 1 kΩ; `wokwi.toml` forwards `localhost:8180 → ESP32:80`.
- **Client** (`client/parking.html`, Annexe B): cards polled every 3 s with `fetch`, plus the exercises: summary line (11.5), "hors portée" when there is no echo (6.5 c), "Libres seulement" filter (11.6 a), free spaces first (11.6 d). Other groups' spaces are commented out in `PLACES` (the PDF only gives placeholder ngrok URLs).
- **Verified:** `pio run` → SUCCESS (flash 75 %); `parking.html` loads and shows P01 HORS LIGNE when no simulation runs; no ngrok token in the files.
- **To do:** run in Wokwi, `curl` the API, take screenshots at 120 cm and 25 cm.

### SP-06 / SP-07 · Specification and plan
- [`spec.md`](../spec.md): context (TP0–TP2 → Challenge I), architecture and deployment on 2 laptops, pin maps for PC 1 and PC 2, MQTT contract (topics, QoS 1, retained states, non-retained commands, LWT), Fog server state and WebSocket messages, REST API, app changes, acceptance tests A1–D3, risks, open questions for the teacher.
- [`task.md`](../task.md): team split by layer (A = devices, B = server + app), 7 epics, 4 sprints, 38 tasks / 76 points, weekly review log.

### SP-08 · Live project board
**Folder:** [`board/`](../board/) · Node.js, **no dependencies** · run `node board/server.js` → http://localhost:4000

| File | Role |
|---|---|
| `server.js` | HTTP server; watches `task.md` and `spec.md` and **pushes** changes to every open page with Server-Sent Events; `POST /api/tasks/:id` rewrites one row of `task.md`; activity log + daily progress in `history.json` |
| `parser.js` | parses `task.md` (team, epics, sprints, task rows) and patches a row; shared by server and browser |
| `markdown.js` | small Markdown renderer for the Spec and Plan tabs (escapes all source text) |
| `app.js` / `index.html` | the UI: Board (drag & drop), Overview, Spec, Plan tabs |

- `task.md` stays the single source of truth: the board only reads it, and edits rewrite the matching row.
- Data from the files is inserted with `textContent` or escaped first (the same rule as TP2's `parking.html`).
- **Verified** on a copy of the repo: board edits saved and attributed (A / B), external edits detected and logged as `task.md`, invalid status / owner / task rejected, all 4 tabs rendered.

---

## Sprint 1 — Real-time pipeline (in progress)

### SP-10 · Repository structure
```
firmware/   ESP32 projects: spike-mqtt/ now, pc1-places/ and pc2-access/ next
fog/        Mosquitto config + Docker now, Node.js bridge next
mobile/     Challenge I app (copy of TP0) next
docs/       subjects/, screenshots/, spikes/, this log
tps/        TP0–TP2, kept unchanged as the "before" baseline
```
Each new folder has a README stating what goes there and in which sprint. `.gitignore` excludes `.pio/`, `node_modules/`, `.expo/`, logs and `.env`.

### SP-12 · Mosquitto broker
**Folder:** [`fog/`](../fog/) · details in [fog/README.md](../fog/README.md)

| File | Content |
|---|---|
| `mosquitto/mosquitto.conf` | `listener 1883 0.0.0.0` (Mosquitto 2.x only accepts localhost by default), `allow_anonymous true` (LAN prototype, risk documented in spec §10), `persistence false` (devices republish their state on reconnection), connection logs on stdout |
| `docker-compose.yml` | `eclipse-mosquitto:2` container `sp-mosquitto`, port 1883, config mounted read-only |

- Docker was used because a native install needs `sudo`; the same config file works with a native `mosquitto -c fog/mosquitto/mosquitto.conf -v`.
- **Verified 2026-12-11** (Docker 29.1, Mosquitto 2): publish/subscribe ✓; a retained QoS 1 space state is received by a subscriber that connects later ✓; a client connecting through the LAN IP (192.168.11.113) receives it ✓. The test container was removed afterwards.

### SP-11 · Spike: Wokwi ESP32 → Mosquitto
**Folder:** [`firmware/spike-mqtt/`](../firmware/spike-mqtt/) · procedure and results: [docs/spikes/SP-11-wokwi-mqtt.md](spikes/SP-11-wokwi-mqtt.md)

**Why:** TP2 only proved traffic *into* the simulated ESP32. Challenge I needs the ESP32 to connect *out* to the broker. According to the Wokwi docs, reaching your own computer (`host.wokwi.internal`) or the LAN needs the *private gateway*, documented for paying users; the free *public gateway* only reaches the internet. TP2's port forwarding uses the same private gateway and worked on the free licence, so it should work, but it has to be tested.

**What the firmware does** (`src/main.cpp`, broker choice in `include/config.h`):
1. Connects to Wokwi-GUEST on channel 6.
2. Resolves `MQTT_HOST` (DNS), then opens a raw TCP connection to port 1883. Each layer prints OK or FAILED, so a failure points at its exact cause.
3. Connects with the `256dpi/MQTT` library (chosen for QoS 1 publish, retain and Last Will), with a Last Will `parking/devices/spike/status = offline` (retained, QoS 1), then publishes `online`.
4. Publishes `parking/spike/hello` `{"n":…,"ms":…}` every 2 s (QoS 1).
5. Echoes any message on `parking/spike/cmd` back to `parking/spike/echo`: tests the broker → ESP32 direction (the barrier-command direction). The echo is queued and published from `loop()`, not from inside the callback.
6. Green LED on GPIO 26 = MQTT connected; reconnects every 3 s if the connection drops.

Three options to test, by changing one line in `config.h`: **A** `host.wokwi.internal` (broker on the same PC), **B** the other laptop's IP, **C** `test.mosquitto.org` with a unique topic prefix (fallback).

- **Verified:** `pio run` → SUCCESS (library installed automatically).
- **To do:** run options A → C in Wokwi, fill in the results table and the decision in the spike document, then set SP-11 to DONE.
- **First attempt (2026-12-11):** Wokwi started TP1 instead of the spike, because the TP1 project was still selected. Open `firmware/spike-mqtt` itself, or use `F1` → **Wokwi: Select Config File**.

### SP-16 · Fog: MQTT subscriber + consolidated state
**Folder:** [`fog/`](../fog/) · run instructions in [fog/README.md](../fog/README.md)

Kept deliberately simple (educational prototype, no production concerns).

| File | Role |
|---|---|
| `package.json` | Node ≥ 20, one dependency: `mqtt` (MQTT.js). Scripts `start`, `dev` (restarts on save), `simulate` |
| `src/state.js` | the state (spec §7.2) in one object; `updatePlace`, `updateBarrier`, `updateDevice` change it, `getState()` computes the counts and `complet`, `onChange(fn)` is called on every change |
| `src/mqttBridge.js` | connects to Mosquitto, subscribes at QoS 1 to `parking/spaces/+/state`, `parking/barrier/state`, `parking/devices/+/status`, splits the topic on `/` and calls the matching update |
| `src/index.js` | starts MQTT and prints one line per change |
| `tools/simulate.js` | fake PC 1 + PC 2 (keys 1 / 2 / b); Ctrl+C stops them without goodbye, so the broker publishes their Last Will |

- A space is **Hors ligne** when PC 1 is `offline` (Last Will) or when nothing has been received for it yet; it is then counted neither free nor occupied.
- The same message received twice (possible with QoS 1) changes nothing and prints nothing.
- Thanks to **retained** messages, the Fog gets the current state as soon as it connects, whatever the start order.
- **Checked 2026-12-12** with a temporary broker: space changes ✓, duplicate ignored ✓, COMPLET ✓, invalid message ignored ✓, `pc1 offline` → both spaces Hors ligne ✓.

### SP-13 / SP-14 / SP-15 · PC 1 — spaces node
**Folder:** [`firmware/pc1-places/`](../firmware/pc1-places/) · details in its [README](../firmware/pc1-places/README.md)

- **SP-13 circuit** (`diagram.json`): ESP32 + 2 × HC-SR04 (P01 TRIG 5 / ECHO 18, P02 TRIG 19 / ECHO 23) + 4 LEDs via 1 kΩ (P01 green 26 / red 27, P02 green 25 / red 33), as in spec §4.1.
- **SP-14 refactor of TP2** (`src/main.cpp`): one `Place` struct per space (pins, accepted state, debounce counter, distance); `lireDistanceCm(trig, echo)` and `appliquerEtat(place)` reused from TP2; both spaces measured every 200 ms with `millis()`; a change is accepted after **2 identical readings** (≈ 400 ms).
- **SP-15 MQTT** (`256dpi/MQTT`): Last Will `parking/devices/pc1/status = offline` (retained, QoS 1); on every (re)connection publishes `online` and **republishes both states**; publishes `parking/spaces/<id>/state` **only on change** (QoS 1, retained) with the TP2 JSON shape; reconnects every 3 s, and the LEDs keep working without the broker (Edge).
- **Verified:** `pio run` → SUCCESS (RAM 15 %, flash 73 %).
- **To do:** run in Wokwi with the broker and the Fog server (checklist in the README), then set SP-13 → SP-15 to DONE. The broker address (`MQTT_HOST`) follows the SP-11 result.

### SP-17 · Fog: WebSocket server
**File:** [`fog/src/wsServer.js`](../fog/src/wsServer.js) (library `ws`, port 3000, path `/ws`)

- When an app connects: sends `{"type":"state","data":getState()}` once.
- On every state change (`onChange`): sends the same message to every connected app. Full state each time, never a delta (spec §7.3).
- `express` (spec §7.1) is not needed yet; it comes with the REST API (SP-27).

### SP-18 / SP-19 · App: live data
**Folder:** [`mobile/`](../mobile/) (copy of the TP0 app; `tps/tp0-react-native/` stays as the "before" version) · details in its [README](../mobile/README.md)

- **SP-18** `hooks/useParkingSocket.ts`: opens `new WebSocket(FOG_WS_URL)`, stores the last `state` message, returns `null` while disconnected, and retries every 2 s when the connection closes (simpler than the backoff first planned in spec §8.3, now updated). `config.ts` reuses the IP of the laptop running Expo (`Constants.expoConfig.hostUri`), so nothing needs editing when the Fog runs on that laptop.
- **SP-19** `src/app/index.tsx`: `PARKING_DATA` removed; stats from `state.global`, list from `state.places`; rows `• P01 - Libre (120.0 cm)` or `• P01 - Hors ligne` in grey; "Connexion au serveur Fog…" while disconnected. The TP0 layout and styles are unchanged. The "Simuler changement statut P01" button shows a placeholder until SP-29.
- **Verified 2026-12-12** (temporary broker, web build of the app in headless Chrome): loads with `Total 2 · Libres 1 · Occupées 1` ✓; P01 → OCCUPEE pushed and shown 1 s later without reload ✓; `pc1 offline` → both spaces Hors ligne ✓; Fog stopped → "Connexion…" ✓; Fog restarted → data back by itself ✓. Type check + lint ✓. Screenshot: [sp19-app-live.png](screenshots/sp19-app-live.png).
- **To do:** check on a phone with Expo Go, then set SP-18 and SP-19 to DONE.

---

## Decisions so far

| Decision | Reason | Where |
|---|---|---|
| Split the work by layer (Badr devices, Ayoub server + app) | parallel work against agreed contracts, tested with `mosquitto_pub` / `mosquitto_sub` | task.md |
| States retained + QoS 1, commands QoS 1 **not** retained | late subscribers get the current state; a retained command would reopen the barrier at every reconnection | spec §6 |
| `256dpi/MQTT` instead of PubSubClient | PubSubClient can only publish at QoS 0 | spec §6 |
| Fog server co-hosted on laptop B (Ayoub) | team of 2 = 2 laptops; reached by IP, so it can move without code changes | spec §3 |
| Keep `tps/` unchanged | baseline for the polling vs MQTT comparison (SP-35) | README |
| Broker in Docker | no `sudo` needed; same config as a native install | fog/README.md |
| Simple Fog code + device simulator | educational prototype; Fog and app work does not wait for the firmware | fog/ |
