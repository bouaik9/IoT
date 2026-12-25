# Smart Parking — Challenge I : From Fetch Polling to MQTT

> 🇫🇷 [Version française](README-fr.md)

IoT mini-project — FSTE 2026/2027, IoT & Interfaçage (Pr. I. Nadim) · team of 2 · 3 weekly sprints.

A 2-space connected car park simulated on ESP32 (Wokwi): space sensors and LEDs on **PC 1**, barrier servo + LCD + global LEDs on **PC 2**, a **Fog server** (Mosquitto + Node.js) and a **React Native** app. The challenge replaces the HTTP polling of TP2 with real-time **MQTT + WebSocket**.

| Document | Content |
|---|---|
| [spec.md](spec.md) · [spec-fr.md](spec-fr.md) | architecture, pin maps, MQTT topics, WebSocket messages, acceptance tests |
| [task.md](task.md) · [task-fr.md](task-fr.md) | backlog and sprint plan (`task.md` = source of truth for the board) |
| [docs/implementation.md](docs/implementation.md) | what has been implemented so far, how it works, how it was verified |
| [docs/spikes/](docs/spikes/) | technical spikes (SP-11: Wokwi → MQTT connectivity) |
| [docs/subjects/](docs/subjects/) | subject PDFs: TP0, TP1, TP2, Challenge I |

---

## Contents
1. [Repository layout](#1-repository-layout)
2. [Prerequisites](#2-prerequisites)
3. [Project board](#3-project-board)
4. [TP0 — React Native app](#4-tp0--react-native-app)
5. [TP1 — Blink (PlatformIO + Wokwi)](#5-tp1--blink-platformio--wokwi)
6. [TP2 — Connected space (HTTP API + polling)](#6-tp2--connected-space-http-api--polling)
7. [Challenge I components](#7-challenge-i-components)
8. [Troubleshooting](#8-troubleshooting)

---

## 1. Repository layout

```
IoT/
├── README.md / README-fr.md   ← this file (EN / FR)
├── spec.md / spec-fr.md       ← technical specification
├── task.md / task-fr.md       ← tasks & sprints (task.md is read by the board)
├── board/                  ← live project board (Node.js, no dependencies)
├── docs/
│   ├── subjects/           ← subject PDFs
│   └── screenshots/        ← proof that each part runs
├── tps/                    ← completed labs, kept unchanged as the "before" baseline
│   ├── tp0-react-native/   ← Expo app from TP0 (5-zone screen, mock data)
│   ├── tp1-blink/          ← ESP32 Blink
│   └── tp2-http-server/    ← HC-SR04 space + JSON API + parking.html
├── firmware/               ← spike-mqtt/ (SP-11) · pc1-places/, pc2-access/ (Sprint 1–2)
├── fog/                    ← Mosquitto config + Docker (SP-12) · Node.js bridge (Sprint 1–2)
├── mobile/                 ← (Sprint 1–2) Challenge I app, based on TP0
└── cloud/                  ← Challenge III: MongoDB + Express API + React dashboard + chatbot ([cloud/README.md](cloud/README.md))
```

---

## 2. Prerequisites

| Tool | Needed for | Install / check |
|---|---|---|
| **VS Code** | everything | https://code.visualstudio.com |
| **PlatformIO IDE** (VS Code extension) | compiling ESP32 code (TP1, TP2, firmware) | Extensions → *PlatformIO IDE* · check: `pio --version` |
| **Wokwi Simulator** (VS Code extension) | simulating the ESP32 and its circuit | Extensions → *Wokwi Simulator*, then `F1` → **Wokwi: Request a new License** |
| **Node.js ≥ 20** | board, Fog server, Expo | https://nodejs.org · check: `node --version` |
| **Python 3** | serving `parking.html` (TP2) | check: `python3 --version` |
| **Git** | version control | check: `git --version` |
| **Expo Go** (phone app) | running the mobile app | Play Store / App Store |
| **Mosquitto** *(Sprint 1, Fog laptop only)* | MQTT broker | Linux: `sudo apt install mosquitto mosquitto-clients` · Windows: installer from mosquitto.org |
| **ngrok** *(optional, TP2 part 2)* | sharing your ESP32 API with other groups | `sudo snap install ngrok` |

**`pio` command not found?** PlatformIO is installed but not on your PATH. Run once:
```bash
echo 'export PATH="$PATH:$HOME/.platformio/penv/bin"' >> ~/.bashrc && source ~/.bashrc
```
(Or use the terminal opened from the PlatformIO sidebar, where `pio` always works.)

> **Wokwi rule:** always open **the project folder itself** in VS Code (the one containing `wokwi.toml`), and run `pio run` **before** `Wokwi: Start Simulator`. Recompile after every code change, otherwise Wokwi runs the old firmware.

---

## 3. Project board

Jira-style board that reads `task.md` and `spec.md` and updates live.

```bash
cd ~/Desktop/IoT
node board/server.js
```
Open **http://localhost:4000**. The header shows **● Live** when connected. Stop with `Ctrl+C`.

| Tab | Shows |
|---|---|
| **Board** | Kanban columns — drag a card to change its status, click it to edit status/owner |
| **Overview** | progress by epic and by member, recent activity, what's done / what's left |
| **Spec** | `spec.md` rendered, with table of contents |
| **Plan** | `task.md` rendered, with status badges and sprint progress |

- **Language:** the **EN | FR** switch in the header translates the whole interface; in French, task titles, sprint goals and the Spec and Plan tabs come from `task-fr.md` and `spec-fr.md`. Direct link: `http://localhost:4000/?lang=fr`.
- Choose your name in **"Who am I?"** so your changes are logged under your name.
- Editing `task.md` or `spec.md` in VS Code and saving updates every open board instantly.
- Board changes rewrite the matching row in `task.md`; the server copies statuses and owners into `task-fr.md` automatically. The activity log and daily progress are stored in `board/history.json`.

**Options**
```bash
HOST=0.0.0.0 node board/server.js   # share on the LAN: teammate opens http://<your-ip>:4000  (hostname -I)
PORT=4001 node board/server.js      # if port 4000 is already in use
```
Do not open `board/index.html` by double-click: browsers block it from reading local files. Always use the server.

---

## 4. TP0 — React Native app

Details: [tps/tp0-react-native/README.md](tps/tp0-react-native/README.md)

**What it is:** Expo app with the 5-zone Smart Parking screen: header, search (`TextInput`), 3 stats cards, list of spaces (`FlatList`), action buttons (`Pressable`). It uses static data (`PARKING_DATA`). This is the UI that Challenge I must keep.

**Run**
```bash
cd tps/tp0-react-native
npm install
npx expo start
```
1. Open **Expo Go** on your phone and scan the QR code shown in the terminal.
2. Phone and laptop must be on the **same Wi-Fi**. If the phone can't connect: `npx expo start --tunnel`.
3. The project uses **Expo SDK 58**: update Expo Go if it reports an incompatible SDK.

**Expected:** the 5 zones appear; typing "P03" filters the list; the list scrolls without hiding the stats or the bottom buttons; "Voir sur la carte" shows an alert; "Simuler changement statut P01" toggles P01 and updates the stats. Reference: [docs/screenshots/tp0-app-web.png](docs/screenshots/tp0-app-web.png).

---

## 5. TP1 — Blink (PlatformIO + Wokwi)

Details: [tps/tp1-blink/README.md](tps/tp1-blink/README.md)

**What it is:** green LED on GPIO 23 blinking every second; checks that the toolchain works.

**Run**
1. VS Code → **File → Open Folder** → `tps/tp1-blink`
2. Compile:
   ```bash
   pio run          # must end with [SUCCESS]
   ```
3. `F1` → **Wokwi: Start Simulator**

**Expected:** the LED blinks; the serial monitor shows `Smart Parking P01 - ESP32 pret`, then `LED ON` / `LED OFF`.

---

## 6. TP2 — Connected space (HTTP API + polling)

Details: [tps/tp2-http-server/README.md](tps/tp2-http-server/README.md)

**What it is:** ESP32 + HC-SR04 decides whether space P01 is free (> 50 cm) or occupied (≤ 50 cm), drives a green/red LED and exposes a JSON API. `parking.html` polls that API every 3 s.

**Run**
1. VS Code → **File → Open Folder** → `tps/tp2-http-server`
2. Compile, then start the simulation:
   ```bash
   pio run
   ```
   `F1` → **Wokwi: Start Simulator** → wait for `Serveur HTTP demarre : http://localhost:8180/api/parking/P01` in the serial monitor.
3. Test the API (second terminal):
   ```bash
   curl -i localhost:8180/api/parking/P01               # 200 + {"place":"P01",...,"etat":"LIBRE"}
   curl -i -X OPTIONS localhost:8180/api/parking/P01    # 204 + Access-Control-* headers
   ```
4. Start the web client (third terminal):
   ```bash
   cd tps/tp2-http-server/client
   python3 -m http.server 5500
   ```
   Open **http://localhost:5500/parking.html**.

**Expected**

| Action | LED | Web page |
|---|---|---|
| HC-SR04 slider at 120 cm | green ON | P01 **LIBRE** (green) |
| slider at 25 cm | red ON | P01 **OCCUPÉE** (red) within 3 s |
| stop the simulation | — | P01 **HORS LIGNE** (grey) |

**Part 2 — share with other groups (optional)**
```bash
ngrok config add-authtoken <YOUR_TOKEN>    # once per machine — never commit this token
ngrok http 8180
```
Add the other groups' URLs to the `PLACES` array in `client/parking.html`. Close ngrok (`Ctrl+C`) at the end of the session.

---

## 7. Challenge I components

Built during Sprints 1–3 (see [task.md](task.md)). Run instructions will be added here as each part is delivered.

| Component | Folder | Sprint | Run (planned) |
|---|---|---|---|
| MQTT broker ✓ | `fog/` | 1 | `docker compose -f fog/docker-compose.yml up -d` — or native: `mosquitto -c fog/mosquitto/mosquitto.conf -v` ([fog/README.md](fog/README.md)) |
| SP-11 spike ✓ | `firmware/spike-mqtt/` | 1 | open folder → `pio run` → Wokwi ([procedure](docs/spikes/SP-11-wokwi-mqtt.md)) |
| PC 1 — spaces node ✓ | `firmware/pc1-places/` | 1 | open the folder → `pio run` → Wokwi ([README](firmware/pc1-places/README.md)) |
| Fog server (SP-16 ✓ MQTT → state, SP-17 ✓ WebSocket) | `fog/` | 1–2 | `cd fog && npm install && npm start` — fake devices: `npm run simulate` ([fog/README.md](fog/README.md)) |
| Mobile app (SP-18, SP-19 ✓ live data) | `mobile/` | 1–2 | `cd mobile && npx expo start` ([mobile/README.md](mobile/README.md)) |
| PC 2 — access node | `firmware/pc2-access/` | 2 | open folder → `pio run` → Wokwi |
| Cloud (Challenge III) | `cloud/` | 6 | `docker compose -f cloud/docker-compose.yml up -d` → `cd cloud/server && npm start` → `cd cloud/client && npm run dev` ([cloud/README.md](cloud/README.md)) |

**Quick MQTT check** (once Mosquitto is installed):
```bash
mosquitto_sub -v -t 'parking/#'                       # terminal 1: watch every parking message
mosquitto_pub -t parking/test -m hello                # terminal 2: should appear in terminal 1
# with Docker, prefix each command with: docker exec sp-mosquitto
```

---

## 8. Troubleshooting

| Problem | Fix |
|---|---|
| `pio: command not found` | see the PATH fix in [§2](#2-prerequisites) |
| Wokwi: `wokwi.toml` not found / Start Simulator does nothing | the wrong folder is open in VS Code — open the TP folder itself |
| Wokwi: firmware `.elf` / `.bin` not found | run `pio run` first |
| LED behaviour doesn't change after editing code | recompile with `pio run`, then restart the simulation |
| Wokwi starts the wrong project | open the right folder, or `F1` → **Wokwi: Select Config File** |
| Wokwi asks for a licence | `F1` → **Wokwi: Request a new License** |
| `curl localhost:8180` fails (TP2) | simulation not started, or the serial monitor doesn't show "Serveur HTTP demarre" yet; check `[[net.forward]]` in `wokwi.toml` |
| `parking.html` shows HORS LIGNE while Wokwi runs | open the page via `python3 -m http.server`, not by double-click; check the CORS error in the browser console (F12) |
| Board shows "Live server not running" | start `node board/server.js` and use http://localhost:4000 |
| Board: `EADDRINUSE` | port already used — `PORT=4001 node board/server.js` |
| Expo Go can't reach the laptop | same Wi-Fi for both, or `npx expo start --tunnel` |
