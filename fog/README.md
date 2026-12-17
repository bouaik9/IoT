# fog/ — Fog layer: Mosquitto broker + Node.js bridge

> 🇫🇷 [Version française](README-fr.md)

| Path | Sprint | Content |
|---|---|---|
| `mosquitto/mosquitto.conf` | 1 (SP-12) | broker config: port 1883 on all interfaces, anonymous, logs to the terminal |
| `docker-compose.yml` | 1 (SP-12) | runs the same broker in Docker |
| `package.json` | 1 (SP-16 ✓) | Node.js project, one dependency: `mqtt` |
| `src/state.js` | 1 (SP-16 ✓) | the consolidated state (spec §7.2) and its counts |
| `src/mqttBridge.js` | 1 (SP-16 ✓) | listens to the devices over MQTT and updates the state |
| `src/wsServer.js` | 1 (SP-17 ✓) | WebSocket server `ws://<laptop-ip>:3000/ws`: sends the state when an app connects, then on every change |
| `src/index.js` | 1 (SP-16 ✓) | starts everything, prints the state on each change |
| `tools/simulate.js` | 1 (SP-16 ✓) | fake PC 1 + PC 2, to try without the ESP32s |
| *(next)* | 2 (SP-26, SP-27) | barrier command, SQLite log + REST API |

## Start the broker — pick ONE option

### Option A — Docker (no sudo; tested)
```bash
docker compose -f fog/docker-compose.yml up -d     # start in the background
docker logs -f sp-mosquitto                        # watch connections (Ctrl+C to stop watching)
docker compose -f fog/docker-compose.yml down      # stop
```
MQTT clients are inside the container:
```bash
docker exec sp-mosquitto mosquitto_sub -v -t 'parking/#'
docker exec sp-mosquitto mosquitto_pub -t parking/test -m hello
```

### Option B — native install (Linux)
```bash
sudo apt install mosquitto mosquitto-clients
sudo systemctl stop mosquitto        # the system service listens on localhost only
mosquitto -c fog/mosquitto/mosquitto.conf -v
```
Windows: install from https://mosquitto.org/download, then `mosquitto -c fog\mosquitto\mosquitto.conf -v` and allow TCP 1883 in the firewall.

## Check that it works
```bash
mosquitto_sub -v -t 'parking/#'                    # terminal 1 (or the docker exec version)
mosquitto_pub -t parking/test -m hello             # terminal 2 → "parking/test hello" in terminal 1
```
From the **other laptop** (replace with this laptop's IP, `hostname -I`):
```bash
mosquitto_sub -h 192.168.x.x -v -t 'parking/#'
```

**Verified on 2026-12-11 (Docker):** publish/subscribe ✓ · retained QoS 1 state received by a late subscriber ✓ · broker reachable through the LAN IP ✓.

## Run the Fog server (SP-16)

The broker must be running first (above).
```bash
cd fog
npm install          # once
npm start            # or: npm run dev  (restarts when you save a file)
```
It prints one line every time the state changes:
```
[state] P01 OCCUPEE · P02 LIBRE | libres 1/2 | barrière FERMEE | pc1 online · pc2 online
```
Broker on another machine: `MQTT_URL=mqtt://192.168.x.x:1883 npm start`.

### Try it without the ESP32s
In a second terminal:
```bash
cd fog
npm run simulate     # keys: 1 / 2 toggle P01 / P02 · b open/close the barrier · Ctrl+C stop
```
The simulator publishes exactly what PC 1 and PC 2 will publish. When you stop it with Ctrl+C, the broker publishes their Last Will: the Fog shows `pc1 offline` and both spaces HORS LIGNE.

### How it works
```
MQTT message ──► mqttBridge.js ──► state.js ──► onChange ──► log + wsServer.js ──► phones
"parking/spaces/P01/state"   split("/")    updatePlace("P01", {...})   getState()
```
