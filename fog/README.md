# fog/ — Fog layer: Mosquitto broker + Node.js server

> 🇫🇷 [Version française](README-fr.md)

Runs on **laptop B (Ayoub)**, branch `pc2`. Challenge I: MQTT ⇄ WebSocket bridge, consolidated state, barrier command, SQLite log, REST API. Challenge II: MQTT accounts + ACL, tokens and roles, barrier rules, data checks, global audit log. Challenge III: every history event and audit entry is also published to the Cloud layer (`parking/history`, `parking/audit` → [cloud/](../cloud/README.md)).

| Path | Task | Content |
|---|---|---|
| `mosquitto/mosquitto.conf` | SP-12, SP-40 | port 1883 on all interfaces, **no anonymous**, `password_file` + `acl_file`, log to terminal **and** to `mosquitto/log/mosquitto.log` |
| `mosquitto/acl` | SP-40 | who may read / write which topic (spec §15.1) — committed |
| `mosquitto/passwd` | SP-40 | password hashes, **generated** by `npm run users` — git-ignored |
| `docker-compose.yml` | SP-12 | runs the broker in Docker with this folder mounted |
| `.env.example` → `.env` | SP-40, SP-43 | MQTT passwords, app tokens, capacity — `.env` is git-ignored |
| `src/config.js` | SP-43 | reads `.env` |
| `src/state.js` | SP-16 | the consolidated state (spec §7.2) and its counts |
| `src/mqttBridge.js` | SP-16, SP-26, SP-45, SP-46 | logs in as `fog` (with its own Last Will), checks every device message, updates the state and the audit, sends barrier commands and waits for PC 2's answer |
| `src/rules.js` | SP-44, SP-45 | **all the security rules in one file**: data bounds / coherence, bounce, command checks (role, anti-burst, capacity lock) |
| `src/barrier.js` | SP-26, SP-44 | the command pipeline shared by WebSocket and REST: checks → PC 2 online → publish → 3 s timeout → ack |
| `src/wsServer.js` | SP-17, SP-43 | WebSocket `ws://<ip>:3000/ws?token=…`: token → role, state push, commands, audit for the admin only |
| `src/api.js` | SP-27, SP-43 | REST API with `Authorization: Bearer <token>` |
| `src/db.js` | SP-27, SP-46 | SQLite `data/parking.db`: tables `events` (Part I) and `audit` (Part II) |
| `src/audit.js` | SP-46 | `audit({...})` = save in SQLite + print + push to admin apps |
| `src/brokerLog.js` | SP-46 | reads the Mosquitto log like `tail -f`: refused logins and refused publications become audit entries |
| `src/index.js` | SP-57 | starts everything; forwards each new history event / audit entry to the Cloud (`publishToCloud`); Ctrl+C writes "arrêt du serveur Fog" in the audit |
| `tools/make-users.js` | SP-40 | `npm run users`: `.env` → `mosquitto/passwd` (same hash format as `mosquitto_passwd`) |
| `tools/simulate.js` | SP-16 | fake PC 1 + PC 2 (logs in as `pc1` / `pc2`) |
| `tools/scenarios.js` | SP-52 | `npm run scenarios`: plays the Challenge II attacks and checks they are blocked |

## 1. First setup (once)

```bash
cd fog
npm install
cp .env.example .env        # then edit .env: put a real value everywhere "change-me" appears
npm run users               # writes mosquitto/passwd from the passwords in .env
```
- Give **Badr** the `MQTT_PASS_PC1` value privately (not by git): it goes into `firmware/pc1-places/include/secrets.h` on his laptop.
- `MQTT_PASS_PC2` goes into `firmware/pc2-access/include/secrets.h` (this laptop).
- `CLIENT_TOKEN` goes into `mobile/.env`. `ADMIN_TOKEN` is typed in the app's admin screen.
- Changed a password? Run `npm run users` again and restart the broker.

## 2. Start the broker

### Option A — Docker (tested)
```bash
docker compose -f fog/docker-compose.yml up -d --force-recreate    # from the repo root
docker logs -f sp-mosquitto                                        # watch it (Ctrl+C to stop watching)
docker compose -f fog/docker-compose.yml down                      # stop
```
The container runs as your user (uid 1000 by default; other uid: `UID=$(id -u) GID=$(id -g) docker compose …`), so the Fog can read `mosquitto/log/mosquitto.log`.

> **Coming from Challenge I?** The old container was anonymous. Recreate it with `--force-recreate` (above), otherwise it keeps the old config.

### Option B — native install (Linux)
```bash
sudo apt install mosquitto mosquitto-clients
sudo systemctl stop mosquitto        # the system service listens on localhost only
```
Edit the three paths in `mosquitto/mosquitto.conf` (`/mosquitto/config/…`, `/mosquitto/log/…`) to the real paths of `fog/mosquitto/`, then `mosquitto -c fog/mosquitto/mosquitto.conf -v`. Windows: allow TCP 1883 in the firewall.

### Check it
Every client must log in now. Use the read-only `observer` account (password `MQTT_PASS_OBSERVER`):
```bash
docker exec sp-mosquitto mosquitto_sub -u observer -P '<observer password>' -v -t 'parking/#'
docker exec sp-mosquitto mosquitto_pub -t parking/test -m hello      # → "not authorised" (anonymous refused)
```
From the other laptop: `mosquitto_sub -h <this-laptop-ip> -u observer -P '…' -v -t 'parking/#'`.

## 3. Run the Fog server

```bash
cd fog
npm start            # or: npm run dev  (restarts when you save a file)
```
```
[audit] CONNEXION              FOG     fog — démarrage du serveur Fog
[broker-log] reading …/fog/mosquitto/log/mosquitto.log
[mqtt] connected to mqtt://localhost:1883 as fog
[audit] CONNEXION              PC1     ESP32 PC1 — en ligne
[state] P01 OCCUPEE · P02 LIBRE | libres 1/2 | barrière FERMEE | pc1 online · pc2 online
```
- Without ESP32s: `npm run simulate` in a second terminal (keys `1` / `2` toggle a space, `b` the barrier, Ctrl+C = crash → Last Will). Don't run it together with the real ESP32s (same client ids).
- Broker on another machine: set `MQTT_URL` in `.env`.

## 4. REST API

Every route needs `Authorization: Bearer <token>`.
```bash
source .env     # loads CLIENT_TOKEN and ADMIN_TOKEN in this terminal
curl -H "Authorization: Bearer $CLIENT_TOKEN" localhost:3000/api/state
curl -H "Authorization: Bearer $CLIENT_TOKEN" "localhost:3000/api/events?limit=10"
curl -H "Authorization: Bearer $CLIENT_TOKEN" localhost:3000/api/stats
curl -H "Authorization: Bearer $ADMIN_TOKEN"  "localhost:3000/api/audit?categorie=TENTATIVE&source=PC1"
curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" "localhost:3000/api/barrier/open?motif=URGENCE"
curl localhost:3000/api/state                        # → 401, and an ERREUR line in the audit
curl -H "Authorization: Bearer $CLIENT_TOKEN" localhost:3000/api/audit   # → 403 (client), TENTATIVE DENIED
```

## 5. Broker security tests

```bash
npm run test:acl     # needs Docker; does not touch the running broker
```
Tests who may log in (anonymous, wrong / right passwords) and the full read/write table account × topic against the expected rules of spec §15.1, on a throwaway broker that uses the real `mosquitto/acl` and `passwd`. Ends with `RÉSULTAT : 46/46 tests réussis ✓`. Change a rule in `acl`, run it again: the cell that changed turns red ✗. Details: [docs/challenge-2.md §7.1](../docs/challenge-2.md).

## 5b. Security scenarios (demo of Challenge II)

Broker + Fog running (simulator optional):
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
Then open the admin screen of the app: every attempt is in the audit log. (S7 shows `OFFLINE` instead of `OK` for the first command when PC 2 is not running; the 2nd and 3rd are still `RATE_LIMITED`.)

## 6. How it works

```
             ┌────────── rules.js (bounds, coherence, bounce) ──────────┐
MQTT message ─► mqttBridge.js ──ok──► state.js ──► onChange ──► wsServer.js ──► phones
                     │ rejected                                     ▲  │ command
                     ▼                                              │  ▼
Mosquitto log ─► brokerLog.js ──► audit.js ──► SQLite + console + admin apps
                                       ▲
                    barrier.js ────────┘  role · anti-burst · capacity · PC 2 online · 3 s timeout
```

**Barrier command checks (in this order, spec §16.2):** well formed → role (`URGENCE` and `FERMER` = admin) → 1 command / 3 s per connection → entry refused if `occupees ≥ CAPACITE_TOTALE` (exit and emergency always allowed) → PC 2 online → PC 2 answers within 3 s.

**Challenge III — forwarding to the Cloud (spec §22):** `db.js` calls `onEvent` listeners after each history insert and `audit.js` calls `onAudit` listeners; `index.js` publishes them on `parking/history` (`id: "ev-<SQLite id>"`) and `parking/audit` (`id: "au-<SQLite id>"`), QoS 1, not retained. Only the `fog` account may write them and only `cloud` (password `MQTT_PASS_CLOUD`) may read them: after adding `MQTT_PASS_CLOUD` to `.env`, run `npm run users` and restart the broker.

**Verified on 2026-12-17** (test broker in Docker with this exact `mosquitto/` folder, simulator, headless Chrome running the web build of the app): all 9 scenarios ✓; capacity lock (client entry refused when full, exit OK, admin emergency OK) ✓; client `FERMER` → DENIED ✓; PC 2 crash → `COUPURE` (LWT) and command → `OFFLINE` ✓; PC 2 online but silent → `TIMEOUT` ✓; Fog Ctrl+C → "arrêt" ✓; REST 401 / 403 ✓; audit pushed live to the admin app and filtered by type + source ✓.
