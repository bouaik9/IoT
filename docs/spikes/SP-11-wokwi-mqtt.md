# SP-11 — Spike: can a Wokwi ESP32 reach our Mosquitto broker?

**Why:** this is the biggest risk of the project (spec §10). TP2 only proved traffic **into** the simulated ESP32 (`[[net.forward]]`). Challenge I needs the opposite: the ESP32 must open a connection **out** to Mosquitto, on the same PC or on the other laptop.

**Firmware:** [`firmware/spike-mqtt/`](../../firmware/spike-mqtt/) — checks Wi-Fi → DNS → TCP → MQTT one layer at a time and prints which layer fails. Green LED = MQTT connected.

## What the Wokwi documentation says (read 2026-12-11)

Source: https://docs.wokwi.com/guides/esp32-wifi · https://docs.wokwi.com/vscode/project-config

| Gateway | Reaches | Availability (per docs) |
|---|---|---|
| **Public gateway** | internet only (outgoing) — **not** the local network | all users |
| **Private gateway** | internet **+ your computer** (`host.wokwi.internal`) **+ your LAN**, faster, incoming connections | documented as "paying users"; the VS Code extension includes a bundled private gateway |

- `host.wokwi.internal` = the computer running the simulation (its `localhost`).
- `[[net.forward]]` (used in TP2) goes the other way: computer → ESP32.
- Wokwi-GUEST is on Wi-Fi channel 6; ping (ICMP) is not supported, only TCP/UDP.

**Our evidence so far:** TP2's `[[net.forward]]` worked in VS Code with the free Community licence, which suggests the bundled private gateway is usable. The test below settles it.

## Procedure

**Prerequisite — broker running** (see [fog/README.md](../../fog/README.md)):
```bash
docker compose -f fog/docker-compose.yml up -d
docker exec sp-mosquitto mosquitto_sub -v -t 'parking/#'      # leave open: you'll see the ESP32 messages
```

For each option, edit **one line** in `firmware/spike-mqtt/include/config.h`, then:
1. VS Code → **Open Folder** → `firmware/spike-mqtt` → `pio run`
2. `F1` → **Wokwi: Start Simulator** → read the serial monitor
3. If connected: `docker exec sp-mosquitto mosquitto_pub -t parking/spike/cmd -m ping` → `parking/spike/echo ping` must appear
4. Stop the simulation → the broker must publish `parking/devices/spike/status offline` (LWT, may take up to ~1 min keep-alive)

| # | `MQTT_HOST` | Broker location |
|---|---|---|
| A | `host.wokwi.internal` | this laptop (Docker) |
| B | IP of the other laptop (`hostname -I` there) | laptop B (Ayoub), broker started there |
| C | `test.mosquitto.org` + unique `TOPIC_PREFIX` | public internet broker (fallback) |

**Reading the serial monitor**

| Last line printed | Meaning | Next step |
|---|---|---|
| `[2/4] DNS: FAILED` | hostname unknown in this gateway mode | try B (IP address) or C |
| `[3/4] TCP: FAILED` | broker not reachable from Wokwi | broker running? firewall? gateway can't reach LAN → C |
| `[4/4] MQTT: connect FAILED` | TCP OK but MQTT refused | check `allow_anonymous true` in mosquitto.conf |
| `SPIKE RESULT: SUCCESS` | ✓ | test the echo and LWT, record the result |

## Results (fill in)

| # | Date | Tester | DNS | TCP | MQTT | Echo | LWT | Connect time | Notes |
|---|---|---|---|---|---|---|---|---|---|
| A | | | | | | | | | |
| B | | | | | | | | | |
| C | | | | | | | | | |

## Decision (fill in)

- **Chosen setup:** …
- **Impact on the architecture:** …

**If A and B both fail:** use C for development, or bridge: run Mosquitto on each laptop and configure the Fog broker as an MQTT *bridge*. Each ESP32 then only needs to reach its own computer.
