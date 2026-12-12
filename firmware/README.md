# firmware/ — ESP32 programs (PlatformIO + Wokwi)

> 🇫🇷 [Version française](README-fr.md)

| Folder | Sprint | Task(s) | Content |
|---|---|---|---|
| `spike-mqtt/` | 1 | SP-11 | connectivity test: can a Wokwi ESP32 reach our Mosquitto broker? |
| [`pc1-places/`](pc1-places/) ✓ | 1 | SP-13 → SP-15 | PC 1: 2 × HC-SR04 + 4 LEDs, publishes space states over MQTT |
| `pc2-access/` | 2 | SP-22 → SP-25 | PC 2: servo barrier + LCD1602 + global LEDs, subscribes to space states |

Each folder is a standalone PlatformIO project: open **that folder** in VS Code, run `pio run`, then `F1` → **Wokwi: Start Simulator**.
Pin maps and MQTT topics: [spec.md §4–6](../spec.md).

---

## Key concepts

### 1. The big picture: Edge → Fog → Cloud
IoT systems are organised in layers, from the sensor up to the server:

```
 EDGE (on the device)            FOG (local server, near devices)          CLOUD (remote / central)
 ┌───────────────────────┐       ┌───────────────────────────────┐        ┌──────────────────────┐
 │ ESP32 PC 1: measure,  │ MQTT  │ Mosquitto broker              │        │ REST API + database  │
 │ decide FREE/OCCUPIED  │──────►│ Node.js bridge (state, rules) │◄──────►│ history, statistics  │
 │ ESP32 PC 2: LCD,      │◄──────│                               │        │ (also hosted locally │
 │ LEDs, barrier servo   │       └──────────────┬────────────────┘        │  in this project)    │
 └───────────────────────┘                      │ WebSocket               └──────────────────────┘
                                                ▼
                                       Smartphone (React Native)
```

| Layer | What it is | In this project | Why |
|---|---|---|---|
| **Edge** | processing **on the device itself** | the ESP32 decides `≤ 50 cm ⇒ OCCUPEE` and drives its LEDs; PC 2 computes the free count for its LCD | instant reaction, keeps working if the network fails, sends a *decision* (small) instead of raw measurements |
| **Fog** | a **local** server close to the devices (same building / network) | laptop B (Ayoub): Mosquitto + Node.js bridge | low latency, works without internet, gathers all devices into one consolidated state, relays commands |
| **Cloud** | **remote** servers (data centre) for storage and global access | REST API + SQLite history — run locally on the Fog PC here, as the subject allows | long-term storage, statistics, access from anywhere |

### 2. Polling vs push
| | **Polling** (TP2) | **Push / event-driven** (Challenge I) |
|---|---|---|
| How | the client asks "any news?" every 3 s (`fetch` + `setInterval`) | the device **announces** a change the moment it happens |
| Delay | 0 to 3 s | < 1 s |
| Traffic | constant, even when nothing changes; grows with clients × devices | only when something changes |
| Commands to the device | not possible | yes, the same connection works both ways |

### 3. MQTT
**MQTT** is a lightweight messaging protocol made for IoT (small messages, unreliable networks, small devices). It uses **publish / subscribe**: senders and receivers never talk to each other directly, they all go through a **broker**.

```
PC 1 ──publish──►  parking/spaces/P01/state  ──►  BROKER  ──►  PC 2        (subscribed)
                                                          └──►  Fog bridge  (subscribed)
```

| Term | Meaning | Example in the project |
|---|---|---|
| **Broker** | the server that receives every message and forwards it to the subscribers of its topic | Mosquitto on laptop B (Ayoub), port 1883 |
| **Client** | anything connected to the broker (publishes and/or subscribes) | PC 1, PC 2, the Fog bridge, `mosquitto_sub` |
| **Topic** | the "address" of a message, levels separated by `/` | `parking/spaces/P01/state` |
| **Wildcards** | `+` = exactly one level, `#` = everything below | `parking/spaces/+/state` (both spaces) · `parking/#` (all) |
| **Publish / Subscribe** | send to a topic / ask to receive a topic | PC 1 publishes space states; PC 2 subscribes to them |
| **QoS** (Quality of Service) | delivery guarantee: **0** at most once (may be lost) · **1** at least once (may be duplicated) · **2** exactly once (slowest) | QoS 1 everywhere |
| **Retained** | the broker keeps the **last** message of a topic and gives it to every new subscriber immediately | space and barrier **states** are retained; **commands are not** (a retained "open" would reopen the barrier at every reconnection) |
| **LWT** (Last Will and Testament) | a message the client registers at connection; the **broker** publishes it if the client disappears without saying goodbye | `parking/devices/pc1/status = offline` → the app shows "Hors ligne" |
| **Keep-alive** | periodic ping between client and broker, used to detect a dead connection | default 60 s; triggers the LWT |

### 4. Mosquitto
**Mosquitto** (Eclipse project, open source) is the most widely used **MQTT broker**. It is small enough to run on a Raspberry Pi.
- Config file: [`fog/mosquitto/mosquitto.conf`](../fog/mosquitto/mosquitto.conf). `listener 1883 0.0.0.0` accepts connections from other machines (Mosquitto 2 accepts only localhost by default); `allow_anonymous true` skips login (acceptable on a local prototype only).
- Command-line clients: `mosquitto_sub` (listen to topics) and `mosquitto_pub` (send a message). They are the main debugging tools: you can test any component without the others being ready.
- We run it in **Docker** (a container = an isolated, ready-to-use package of the program), so nobody needs to install it system-wide.

### 5. WebSocket
A **WebSocket** is a permanent, two-way connection between a client and a server, opened over HTTP and then kept open. Either side can send a message at any time, so there is no need to ask repeatedly.

**Why the phone uses WebSocket and not MQTT directly:** the app talks to **one** entry point (the Fog server) that already holds the consolidated state, sends a full snapshot when it connects, and **validates** commands before they reach a device. The phone never touches the device network directly.

### 6. Bridge
The word has two meanings in this project:

1. **Protocol bridge (our Fog server):** a program that connects two protocols and translates between them. The Node.js bridge subscribes to MQTT and pushes to WebSocket clients, and turns a WebSocket command from the phone into an MQTT message:
   ```
   ESP32s ⇄ MQTT ⇄ [ Node.js bridge: consolidated state + rules ] ⇄ WebSocket ⇄ phone
   ```
2. **Broker bridge (Mosquitto feature, fallback plan):** one Mosquitto broker forwards selected topics to another broker. If a simulated ESP32 can only reach *its own* computer, each laptop runs a local Mosquitto bridged to the Fog broker:
   ```
   ESP32 (laptop A, Badr) → Mosquitto A ══bridge parking/#══► Mosquitto B (Fog)
   ```

### 7. Gateway (Wokwi)
A **gateway** connects two networks. The Wokwi **IoT gateway** connects the *simulated* ESP32's Wi-Fi (`Wokwi-GUEST`) to the real network:
- **Public gateway:** reaches the internet only.
- **Private gateway** (bundled with the VS Code extension): also reaches your computer through the hostname `host.wokwi.internal`, and your LAN. The docs list it for paying users; spike [SP-11](../docs/spikes/SP-11-wokwi-mqtt.md) checks what works with our free licence.
- **Port forwarding** (`[[net.forward]]` in `wokwi.toml`, used in TP2) is the opposite direction: computer → ESP32.

### 8. Two flows, end to end
**A car parks on space P01**
1. PC 1 measures 23 cm twice in a row → Edge decision **OCCUPEE**, red LED on.
2. PC 1 publishes `parking/spaces/P01/state` (QoS 1, retained).
3. Mosquitto forwards it to PC 2 and to the Fog bridge.
4. PC 2 recomputes the free spaces → LCD `Places: 1/2 libre`, global green LED.
5. The Fog bridge updates its state and pushes it over WebSocket → the phone updates in under a second.

**The user opens the barrier from the phone**
1. The phone sends `{"type":"command","action":"OUVRIR"}` over WebSocket.
2. The Fog bridge checks it, then publishes `parking/barrier/cmd` (QoS 1, **not** retained) and acknowledges to the phone.
3. PC 2 receives it → servo to 90°, publishes `parking/barrier/state = OUVERTE` (retained).
4. The bridge pushes the new state → the phone shows "Barrière : OUVERTE". After 5 s PC 2 closes the barrier and publishes `FERMEE`.

### 9. Tools
| Tool | One-line definition |
|---|---|
| **ESP32** | microcontroller with built-in Wi-Fi; runs our firmware |
| **PlatformIO** | VS Code extension that **compiles** firmware for microcontrollers (`pio run`) |
| **Wokwi** | **simulator** for the ESP32, its components and Wi-Fi (`diagram.json` = the circuit) |
| **Node.js** | runs JavaScript on a server: the Fog bridge and the project board |
| **React Native / Expo** | mobile apps in JavaScript; **Expo Go** runs them on a phone by scanning a QR code |
| **Docker** | runs programs in isolated containers; used for Mosquitto |
