# fog/ — couche Fog : broker Mosquitto + passerelle Node.js

> 🇬🇧 [English version](README.md)

| Chemin | Sprint | Contenu |
|---|---|---|
| `mosquitto/mosquitto.conf` | 1 (SP-12) | configuration du broker : port 1883 sur toutes les interfaces, anonyme, journaux dans le terminal |
| `docker-compose.yml` | 1 (SP-12) | lance le même broker dans Docker |
| `package.json` | 1 (SP-16 ✓) | projet Node.js, une seule dépendance : `mqtt` |
| `src/state.js` | 1 (SP-16 ✓) | l'état consolidé (spec §7.2) et ses compteurs |
| `src/mqttBridge.js` | 1 (SP-16 ✓) | écoute les objets en MQTT et met à jour l'état |
| `src/wsServer.js` | 1 (SP-17 ✓) | serveur WebSocket `ws://<ip-ordinateur>:3000/ws` : envoie l'état quand une application se connecte, puis à chaque changement |
| `src/index.js` | 1 (SP-16 ✓) | démarre tout, affiche l'état à chaque changement |
| `tools/simulate.js` | 1 (SP-16 ✓) | faux PC 1 + PC 2, pour essayer sans les ESP32 |
| *(à venir)* | 2 (SP-26, SP-27) | commande de la barrière, journal SQLite + API REST |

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

## Lancer le serveur Fog (SP-16)

Le broker doit être démarré avant (voir plus haut).
```bash
cd fog
npm install          # une fois
npm start            # ou : npm run dev  (redémarre à chaque enregistrement)
```
Il affiche une ligne à chaque changement d'état :
```
[state] P01 OCCUPEE · P02 LIBRE | libres 1/2 | barrière FERMEE | pc1 online · pc2 online
```
Broker sur une autre machine : `MQTT_URL=mqtt://192.168.x.x:1883 npm start`.

### Essayer sans les ESP32
Dans un second terminal :
```bash
cd fog
npm run simulate     # touches : 1 / 2 bascule P01 / P02 · b ouvre/ferme la barrière · Ctrl+C arrêter
```
Le simulateur publie exactement ce que PC 1 et PC 2 publieront. Quand on l'arrête avec Ctrl+C, le broker publie leur Last Will : le Fog affiche `pc1 offline` et les deux places HORS LIGNE.

### Fonctionnement
```
message MQTT ──► mqttBridge.js ──► state.js ──► onChange ──► journal + wsServer.js ──► téléphones
"parking/spaces/P01/state"   split("/")    updatePlace("P01", {...})   getState()
```
