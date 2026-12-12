# fog/ — Fog layer: Mosquitto broker + Node.js bridge

> 🇫🇷 [Version française](README-fr.md)

| Path | Sprint | Content |
|---|---|---|
| `mosquitto/mosquitto.conf` | 1 (SP-12) | broker config: port 1883 on all interfaces, anonymous, logs to the terminal |
| `docker-compose.yml` | 1 (SP-12) | runs the same broker in Docker |
| `src/`, `package.json` | 1–2 (SP-16, SP-17, SP-26, SP-27) | Node.js MQTT ⇄ WebSocket bridge, REST API, SQLite log |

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
