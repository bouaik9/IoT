# fog/ — couche Fog : broker Mosquitto + passerelle Node.js

> 🇬🇧 [English version](README.md)

| Chemin | Sprint | Contenu |
|---|---|---|
| `mosquitto/mosquitto.conf` | 1 (SP-12) | configuration du broker : port 1883 sur toutes les interfaces, anonyme, journaux dans le terminal |
| `docker-compose.yml` | 1 (SP-12) | lance le même broker dans Docker |
| `src/`, `package.json` | 1–2 (SP-16, SP-17, SP-26, SP-27) | passerelle Node.js MQTT ⇄ WebSocket, API REST, journal SQLite |

## Démarrer le broker — choisir UNE option

### Option A — Docker (sans sudo ; testée)
```bash
docker compose -f fog/docker-compose.yml up -d     # démarrer en arrière-plan
docker logs -f sp-mosquitto                        # suivre les connexions (Ctrl+C pour arrêter le suivi)
docker compose -f fog/docker-compose.yml down      # arrêter
```
Les clients MQTT sont dans le conteneur :
```bash
docker exec sp-mosquitto mosquitto_sub -v -t 'parking/#'
docker exec sp-mosquitto mosquitto_pub -t parking/test -m hello
```

### Option B — installation native (Linux)
```bash
sudo apt install mosquitto mosquitto-clients
sudo systemctl stop mosquitto        # le service système n'écoute que sur localhost
mosquitto -c fog/mosquitto/mosquitto.conf -v
```
Windows : installer depuis https://mosquitto.org/download, puis `mosquitto -c fog\mosquitto\mosquitto.conf -v` et autoriser le port TCP 1883 dans le pare-feu.

## Vérifier que ça fonctionne
```bash
mosquitto_sub -v -t 'parking/#'                    # terminal 1 (ou la version docker exec)
mosquitto_pub -t parking/test -m hello             # terminal 2 → « parking/test hello » dans le terminal 1
```
Depuis l'**autre ordinateur** (remplacer par l'IP de cet ordinateur, `hostname -I`) :
```bash
mosquitto_sub -h 192.168.x.x -v -t 'parking/#'
```

**Vérifié le 2026-12-11 (Docker) :** publication/abonnement ✓ · état QoS 1 retenu reçu par un abonné arrivé après coup ✓ · broker joignable via l'IP du réseau local ✓.
