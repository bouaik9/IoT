# fog/ — Couche Fog : broker Mosquitto + serveur Node.js

> 🇬🇧 [English version](README.md)

Tourne sur l'**ordinateur B (Ayoub)**, branche `pc2`. Challenge I : pont MQTT ⇄ WebSocket, état consolidé, commande de la barrière, journal SQLite, API REST. Challenge II : comptes MQTT + ACL, jetons et rôles, règles de la barrière, contrôle des données, journal d'audit global. Challenge III : chaque événement d'historique et chaque entrée d'audit est aussi publié vers la couche Cloud (`parking/history`, `parking/audit` → [cloud/](../cloud/README-fr.md)).

| Chemin | Tâche | Contenu |
|---|---|---|
| `mosquitto/mosquitto.conf` | SP-12, SP-40 | port 1883 sur toutes les interfaces, **pas d'anonyme**, `password_file` + `acl_file`, journal dans le terminal **et** dans `mosquitto/log/mosquitto.log` |
| `mosquitto/acl` | SP-40 | qui peut lire / écrire quel topic (spec §15.1) — versionné |
| `mosquitto/passwd` | SP-40 | empreintes des mots de passe, **générées** par `npm run users` — ignoré par git |
| `docker-compose.yml` | SP-12 | lance le broker dans Docker avec ce dossier monté |
| `.env.example` → `.env` | SP-40, SP-43 | mots de passe MQTT, jetons de l'application, capacité — `.env` est ignoré par git |
| `src/config.js` | SP-43 | lit `.env` |
| `src/state.js` | SP-16 | l'état consolidé (spec §7.2) et ses compteurs |
| `src/mqttBridge.js` | SP-16, SP-26, SP-45, SP-46 | se connecte avec le compte `fog` (avec son propre Last Will), contrôle chaque message des objets, met à jour l'état et l'audit, envoie les commandes de la barrière et attend la réponse de PC 2 |
| `src/rules.js` | SP-44, SP-45 | **toutes les règles de sécurité dans un seul fichier** : bornes / cohérence des données, rebond, contrôles des commandes (rôle, anti-rafale, blocage capacité) |
| `src/barrier.js` | SP-26, SP-44 | la chaîne de traitement d'une commande, commune au WebSocket et au REST : contrôles → PC 2 en ligne → publication → délai de 3 s → accusé |
| `src/wsServer.js` | SP-17, SP-43 | WebSocket `ws://<ip>:3000/ws?token=…` : jeton → rôle, envoi de l'état, commandes, audit pour l'admin uniquement |
| `src/api.js` | SP-27, SP-43 | API REST avec `Authorization: Bearer <jeton>` |
| `src/db.js` | SP-27, SP-46 | SQLite `data/parking.db` : tables `events` (Partie I) et `audit` (Partie II) |
| `src/audit.js` | SP-46 | `audit({...})` = enregistrement SQLite + affichage + envoi aux applications admin |
| `src/brokerLog.js` | SP-46 | lit le journal de Mosquitto comme `tail -f` : connexions refusées et publications refusées deviennent des entrées d'audit |
| `src/index.js` | SP-57 | démarre tout ; transmet chaque nouvel événement d'historique / entrée d'audit au Cloud (`publishToCloud`) ; Ctrl+C écrit « arrêt du serveur Fog » dans l'audit |
| `tools/make-users.js` | SP-40 | `npm run users` : `.env` → `mosquitto/passwd` (même format d'empreinte que `mosquitto_passwd`) |
| `tools/simulate.js` | SP-16 | faux PC 1 + PC 2 (comptes `pc1` / `pc2`) |
| `tools/scenarios.js` | SP-52 | `npm run scenarios` : joue les attaques du Challenge II et vérifie qu'elles sont bloquées |

## 1. Première installation (une fois)

```bash
cd fog
npm install
cp .env.example .env        # puis modifiez .env : une vraie valeur partout où il y a "change-me"
npm run users               # écrit mosquitto/passwd à partir des mots de passe de .env
```
- Donnez à **Badr** la valeur de `MQTT_PASS_PC1` en privé (pas par git) : elle va dans `firmware/pc1-places/include/secrets.h` sur son ordinateur.
- `MQTT_PASS_PC2` va dans `firmware/pc2-access/include/secrets.h` (cet ordinateur).
- `CLIENT_TOKEN` va dans `mobile/.env`. `ADMIN_TOKEN` est saisi dans l'écran admin de l'application.
- Mot de passe changé ? Relancez `npm run users` et redémarrez le broker.

## 2. Démarrer le broker

### Option A — Docker (testée)
```bash
docker compose -f fog/docker-compose.yml up -d --force-recreate    # depuis la racine du dépôt
docker logs -f sp-mosquitto                                        # suivre (Ctrl+C pour arrêter de suivre)
docker compose -f fog/docker-compose.yml down                      # arrêter
```
Le conteneur tourne avec votre utilisateur (uid 1000 par défaut ; autre uid : `UID=$(id -u) GID=$(id -g) docker compose …`), donc le Fog peut lire `mosquitto/log/mosquitto.log`.

> **Vous venez du Challenge I ?** L'ancien conteneur était anonyme. Recréez-le avec `--force-recreate` (ci-dessus), sinon il garde l'ancienne configuration.

### Option B — installation native (Linux)
```bash
sudo apt install mosquitto mosquitto-clients
sudo systemctl stop mosquitto        # le service système n'écoute que localhost
```
Remplacez les trois chemins de `mosquitto/mosquitto.conf` (`/mosquitto/config/…`, `/mosquitto/log/…`) par les vrais chemins de `fog/mosquitto/`, puis `mosquitto -c fog/mosquitto/mosquitto.conf -v`. Windows : autorisez TCP 1883 dans le pare-feu.

### Vérifier
Chaque client doit maintenant s'authentifier. Utilisez le compte en lecture seule `observer` (mot de passe `MQTT_PASS_OBSERVER`) :
```bash
docker exec sp-mosquitto mosquitto_sub -u observer -P '<mot de passe observer>' -v -t 'parking/#'
docker exec sp-mosquitto mosquitto_pub -t parking/test -m hello      # → "not authorised" (anonyme refusé)
```
Depuis l'autre ordinateur : `mosquitto_sub -h <ip-de-cet-ordinateur> -u observer -P '…' -v -t 'parking/#'`.

## 3. Lancer le serveur Fog

```bash
cd fog
npm start            # ou : npm run dev  (redémarre à chaque enregistrement)
```
```
[audit] CONNEXION              FOG     fog — démarrage du serveur Fog
[broker-log] reading …/fog/mosquitto/log/mosquitto.log
[mqtt] connected to mqtt://localhost:1883 as fog
[audit] CONNEXION              PC1     ESP32 PC1 — en ligne
[state] P01 OCCUPEE · P02 LIBRE | libres 1/2 | barrière FERMEE | pc1 online · pc2 online
```
- Sans ESP32 : `npm run simulate` dans un second terminal (touches `1` / `2` : basculer une place, `b` : la barrière, Ctrl+C = panne → Last Will). Ne le lancez pas en même temps que les vrais ESP32 (mêmes identifiants client).
- Broker sur une autre machine : modifiez `MQTT_URL` dans `.env`.

## 4. API REST

Chaque route exige `Authorization: Bearer <jeton>`.
```bash
source .env     # charge CLIENT_TOKEN et ADMIN_TOKEN dans ce terminal
curl -H "Authorization: Bearer $CLIENT_TOKEN" localhost:3000/api/state
curl -H "Authorization: Bearer $CLIENT_TOKEN" "localhost:3000/api/events?limit=10"
curl -H "Authorization: Bearer $CLIENT_TOKEN" localhost:3000/api/stats
curl -H "Authorization: Bearer $ADMIN_TOKEN"  "localhost:3000/api/audit?categorie=TENTATIVE&source=PC1"
curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" "localhost:3000/api/barrier/open?motif=URGENCE"
curl localhost:3000/api/state                        # → 401, et une ligne ERREUR dans l'audit
curl -H "Authorization: Bearer $CLIENT_TOKEN" localhost:3000/api/audit   # → 403 (client), TENTATIVE DENIED
```

## 5. Tests de sécurité du broker

```bash
npm run test:acl     # nécessite Docker ; ne touche pas au broker en marche
```
Teste qui peut se connecter (anonyme, mauvais / bons mots de passe) et le tableau complet lecture/écriture compte × topic par rapport aux règles attendues de la spec §15.1, sur un broker jetable qui utilise les vrais `mosquitto/acl` et `passwd`. Se termine par `RÉSULTAT : 46/46 tests réussis ✓`. Changez une règle dans `acl`, relancez : la case qui a changé devient rouge ✗. Détails : [docs/challenge-2-fr.md §7.1](../docs/challenge-2-fr.md).

## 5b. Scénarios de sécurité (démo du Challenge II)

Broker + Fog lancés (simulateur facultatif) :
```bash
npm run scenarios
```
```
✓ S1  MQTT anonyme — Connection refused: Not authorized
✓ S1b mauvais mot de passe — Connection refused: Not authorized
✓ S2  pc1 publie parking/barrier/cmd — broker: Publish error: Not authorized
✓ S8  données fausses publiées — 3 messages envoyés → voir l'audit : 3 × TENTATIVE ANOMALIE
✓ WS  sans jeton — fermé avec le code 4001
✓ WS  jeton invalide — fermé avec le code 4001
✓ S9  client demande l'audit (WS) — rôle client, réponse DENIED, audit reçu : false
✓ S9  client demande l'audit (REST) — HTTP 403
✓ S7  3 commandes d'affilée — réponses : OK, RATE_LIMITED, RATE_LIMITED
```
Ouvrez ensuite l'écran admin de l'application : chaque tentative est dans le journal d'audit. (S7 affiche `OFFLINE` au lieu de `OK` pour la première commande quand PC 2 ne tourne pas ; la 2e et la 3e restent `RATE_LIMITED`.)

## 6. Fonctionnement

```
             ┌────────── rules.js (bornes, cohérence, rebond) ──────────┐
message MQTT ─► mqttBridge.js ──ok──► state.js ──► onChange ──► wsServer.js ──► téléphones
                     │ rejeté                                       ▲  │ commande
                     ▼                                              │  ▼
journal Mosquitto ─► brokerLog.js ──► audit.js ──► SQLite + console + applications admin
                                           ▲
                        barrier.js ────────┘  rôle · anti-rafale · capacité · PC 2 en ligne · délai 3 s
```

**Contrôles d'une commande de la barrière (dans cet ordre, spec §16.2) :** bien formée → rôle (`URGENCE` et `FERMER` = admin) → 1 commande / 3 s par connexion → entrée refusée si `occupees ≥ CAPACITE_TOTALE` (sortie et urgence toujours autorisées) → PC 2 en ligne → PC 2 répond en moins de 3 s.

**Challenge III — transmission au Cloud (spec §22) :** `db.js` appelle les écouteurs `onEvent` après chaque insertion d'historique et `audit.js` appelle les écouteurs `onAudit` ; `index.js` les publie sur `parking/history` (`id: "ev-<id SQLite>"`) et `parking/audit` (`id: "au-<id SQLite>"`), QoS 1, non retenus. Seul le compte `fog` peut les écrire et seul `cloud` (mot de passe `MQTT_PASS_CLOUD`) peut les lire : après avoir ajouté `MQTT_PASS_CLOUD` dans `.env`, lancer `npm run users` et redémarrer le broker.

**Vérifié le 2026-12-17** (broker de test dans Docker avec ce même dossier `mosquitto/`, simulateur, Chrome sans interface exécutant la version web de l'application) : les 9 scénarios ✓ ; blocage capacité (entrée client refusée si complet, sortie OK, urgence admin OK) ✓ ; `FERMER` par un client → DENIED ✓ ; panne de PC 2 → `COUPURE` (LWT) et commande → `OFFLINE` ✓ ; PC 2 en ligne mais muet → `TIMEOUT` ✓ ; Ctrl+C sur le Fog → « arrêt » ✓ ; REST 401 / 403 ✓ ; audit envoyé en direct à l'application admin et filtré par type + source ✓.
