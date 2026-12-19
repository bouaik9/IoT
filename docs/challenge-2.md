# Challenge II — Code guide

> 🇫🇷 [Version française](challenge-2-fr.md)

What Challenge II changed in the code, file by file, and how the main pieces work.
Design and rules: [spec.md Part II (§13–20)](../spec.md) · how to run: [fog/README.md](../fog/README.md), [mobile/README.md](../mobile/README.md), [pc1-places](../firmware/pc1-places/README.md), [pc2-access](../firmware/pc2-access/README.md).

**Where the code is:** branch `pc2` (everything). Branch `pc1` only has the PC 1 part.
**See every change:** [`patches/challenge-2.patch`](../patches/challenge-2.patch) = the end of Challenge I (`fe4c879`) → `pc2`, 53 files.
```bash
git switch -c review/challenge-2 fe4c879 && git apply --binary patches/challenge-2.patch   # then open Source Control in VS Code
```

---

## 1. The idea in one picture

Challenge I made the system **work**. Challenge II makes it **trustworthy**: every part checks who is talking, refuses what does not make sense, and writes it down.

```
 PC 1 / PC 2 (ESP32)          Mosquitto broker              Fog server (Node.js)              App (Expo)
 ───────────────────          ────────────────              ────────────────────              ──────────
 login pc1 / pc2       ──►    passwd: no anonymous   ──►    login fog + Last Will      ◄──►   token client / admin
 secrets.h (git-ignored)      acl: who writes what          rules.js: data + commands         secrets out of the code
 bounds / Edge guard          log file ──────────────►      brokerLog.js                      readable messages
 local log → parking/logs/*                                 audit.js → SQLite + admin  ──►    admin audit console
                                                                                              local journal
```

**Defence in depth for the barrier** — 3 independent locks:
1. **Broker ACL:** only the `fog` account may publish `parking/barrier/cmd`.
2. **Fog:** role, anti-burst, capacity lock, PC 2 online, PC 2 confirmation.
3. **PC 2 (Edge guard):** refuses an *entry* when its own count says "full", even if the Fog is fooled.

---

## 2. Broker — accounts and ACL

| File | What |
|---|---|
| `fog/mosquitto/mosquitto.conf` | `allow_anonymous false`, `password_file`, `acl_file`, log also written to `mosquitto/log/mosquitto.log` (read by the Fog) |
| `fog/mosquitto/acl` | the permissions, one block per account |
| `fog/tools/make-users.js` | `npm run users`: turns the passwords of `fog/.env` into `mosquitto/passwd` |
| `fog/.env.example` | template of the secrets (passwords, tokens, capacity) — the real `.env` is git-ignored |
| `fog/docker-compose.yml` | mounts the whole `mosquitto/` folder, runs as your user so the Fog can read the log |

### `acl` — who may read / write what
```
user pc1                                  user pc2
topic write parking/spaces/+/state        topic read  parking/spaces/+/state
topic write parking/devices/pc1/status    topic read  parking/barrier/cmd
topic write parking/logs/pc1              topic write parking/barrier/state  (+ its status and log)

user fog                                  user observer
topic read  parking/#                     topic read  parking/#
topic write parking/barrier/cmd           (read only, for mosquitto_sub)
topic write parking/devices/fog/status
```
Anything not listed is refused. A refused publish is **silently dropped** by the broker and written in its log as `Denied PUBLISH from …` — this is how the Fog learns about it (§4.7).

### `make-users.js` — why a script
Mosquitto never stores a password, only a hash. The script computes the same format as the official `mosquitto_passwd` tool, so nothing has to be installed:
```js
const salt = crypto.randomBytes(12);
const hash = crypto.pbkdf2Sync(password, salt, 101, 64, "sha512");
lines.push(`${user}:$7$101$${salt.toString("base64")}$${hash.toString("base64")}`);   // $7$ = PBKDF2-SHA512
```
It refuses to run while a password is still `change-me…`. After changing a password: `npm run users`, then restart the broker.

---

## 3. Edge — the ESP32s

Both firmwares follow the same pattern; PC 2 adds checks on what it receives and the Edge guard.

| File | What |
|---|---|
| `include/secrets.example.h` | template: `MQTT_HOST`, `MQTT_USER`, `MQTT_PASSWORD` (committed) |
| `include/secrets.h` | the real values (git-ignored, one per laptop) |
| `include/journal.h` | the local log (same file in both projects) |
| `src/main.cpp` | login, checks, outage detection, calls to `journaliser()` |

### 3.1 Credentials out of the code
```cpp
#if __has_include("secrets.h")
#include "secrets.h"
#else
#error "Copy include/secrets.example.h to include/secrets.h and put the pc1 MQTT password in it"
#endif
...
mqtt.connect("sp-pc1", MQTT_USER, MQTT_PASSWORD)
```
Without `secrets.h` the build stops with a clear message instead of a cryptic error.
When the connection fails, the MQTT return code tells **why**: `LWMQTT_BAD_USERNAME_OR_PASSWORD` / `LWMQTT_NOT_AUTHORIZED` = login refused, anything else = broker unreachable. Each case is logged **once**, not every 3 s.

### 3.2 `journal.h` — the local log
- `journaliser(categorie, resultat, objet, typeObjet, message)` stores the event in a **ring buffer of 20** (the oldest is overwritten) and prints it on the serial monitor:
  ```
  [   12.4 s] COUPURE    ESP32 PC1 mqtt   connexion au broker perdue
  [   15.5 s] CONNEXION  ESP32 PC1 mqtt   reconnecte apres 3.1 s
  ```
- `envoyerJournal(mqtt, topic)` is called at the end of every `loop()`. It sends the events not sent yet, oldest first, on `parking/logs/pc1` (or `pc2`), and stops at the first failure — so events that happened **during an outage are sent when the connection comes back**.
- Each message carries `age` = milliseconds since the event. The Fog dates it `now − age`, so a late report still lands at the right time:
  ```json
  {"categorie":"COUPURE","resultat":"","objet":"ESP32 PC1 mqtt","typeObjet":"capteur","message":"connexion au broker perdue","age":3100}
  ```

### 3.3 Outage detection in `loop()`
Three small flags turn "is it connected right now?" into **events**:
| Flag | Event logged |
|---|---|
| `wifiPerdu` | `COUPURE Wi-Fi perdu` / `CONNEXION Wi-Fi retrouve` |
| `mqttPerduDepuis` (time of the loss, 0 = connected) | `COUPURE connexion au broker perdue`, then `CONNEXION reconnecte apres X s` with the real duration |
| `mqttDejaConnecte` | tells a first connection from a reconnection |

The LEDs and the LCD keep working during an outage: the decisions are made on the ESP32 (Edge).

### 3.4 PC 1 — bounds check
```cpp
bool horsBornes = (d != PAS_ECHO) && (d < 2.0 || d > DISTANCE_MAX_CM);   // HC-SR04: 2 to 400 cm, 999 = no echo
if (horsBornes) { /* log once */ return; }                                // the state does NOT change
```
Also: the published `distance` is now the one of the reading that set the state, so `etat` and `distance` always agree (the Fog checks that, §4.2).

### 3.5 PC 2 — checks and Edge guard
- **Space messages** are checked like on the Fog (known state, 2–400 cm, `OCCUPEE` ⇔ ≤ 50 cm); a bad one is ignored, so a spoofed message cannot change the LCD.
- **Commands** now carry a `motif` (`ENTREE`, `SORTIE`, `URGENCE`). `executerCommande()`:
  ```cpp
  if (motif == "ENTREE" && parkingComplet()) {          // Edge guard
    journaliser("TENTATIVE", "DENIED", "servo barriere", "actionneur", "entree refusee : parking complet (garde Edge)");
    publierBarriere("refus");                           // answers the Fog: still FERMEE
    return;
  }
  ```
  Exit and emergency always open. Every opening / closing (including the automatic close after 5 s) is logged.

---

## 4. Fog server

```
fog/src/
├── index.js        starts everything, "démarrage" / "arrêt" in the audit
├── config.js       reads fog/.env
├── mqttBridge.js   MQTT in/out: checks every device message, sends commands
├── rules.js        ALL the security rules (pure functions)
├── barrier.js      the command pipeline (checks → PC 2 → ack)
├── wsServer.js     WebSocket: token → role, state push, commands, audit for the admin
├── api.js          REST with Bearer token
├── audit.js        audit({...}) = SQLite + console + live to the admins
├── db.js           SQLite tables events + audit
├── brokerLog.js    reads the Mosquitto log (refused logins / publishes)
└── state.js        consolidated state (Challenge I; updates now return true/false)
```

### 4.1 `config.js`
Loads `fog/.env` with Node's built-in `process.loadEnvFile` (no extra library) and stops with a clear message if the file is missing. Everything secret or tunable comes from here: MQTT passwords, `CLIENT_TOKEN`, `ADMIN_TOKEN`, `CAPACITE_TOTALE`, `MOSQUITTO_LOG`.

### 4.2 `rules.js` — the security rules in one place
Small functions that return `null` (OK) or the reason of the refusal. No I/O, so they are easy to read and explain.

**`checkPlaceMessage(id, msg)`** — "false data" (spec §16.3):
```js
if (!KNOWN_PLACES.includes(id))                     return `place inconnue : ${id}`;
if (!["LIBRE", "OCCUPEE"].includes(msg.etat))       return `état invalide`;
if (typeof msg.distance !== "number")               return "distance absente ou non numérique";
if (!noEcho && (msg.distance < 2 || msg.distance > 400)) return "distance hors bornes";
// our threshold, not the one in the message (a spoofer could send "seuil": 500)
if ((msg.etat === "OCCUPEE") !== (!noEcho && msg.distance <= SEUIL_CM)) return "état incohérent";
```

**`checkCommand(msg, { role, lastAt, occupees, capacite })`** — checks 1 to 4 of the barrier, in this order:
| # | Check | Code |
|---|---|---|
| 1 | known `action` (`OUVRIR`/`FERMER`) and `motif` | `INVALID` |
| 2 | `URGENCE` and `FERMER` = admin only | `DENIED` |
| 3 | anti-burst: 1 command / 3 s per connection | `RATE_LIMITED` |
| 4 | `OUVRIR` + `ENTREE` refused if `occupees ≥ CAPACITE_TOTALE` | `FULL` |

Also: `checkBarrierMessage` (barrier state is `OUVERTE`/`FERMEE`), `checkDeviceLog` (valid category + message), and the constants `RATE_LIMIT_MS = 3000`, `BOUNCE_MS = 1000`.

### 4.3 `mqttBridge.js` — the device side
- Logs in as **`fog`** with its own **Last Will** `parking/devices/fog/status = offline`, publishes `online` on connect. Also subscribes to `parking/logs/+`.
- One handler per kind of topic:

| Handler | Does |
|---|---|
| `onPlace` | `checkPlaceMessage` → rejected = audit `TENTATIVE · ANOMALIE`, state unchanged. Accepted = update state; two real changes of the same space within 1 s = audit "rebond" |
| `onBarrier` | checks the state; a **non-retained** message = PC 2's answer → wakes up the commands waiting for it |
| `onDevice` | `online` / `offline` → audit `CONNEXION` ("en ligne" / "reconnexion") or `COUPURE` ("chute brutale : Last Will") |
| `onDeviceLog` | the ESP32 local logs → audit entry dated `now − age`, with "(signalé X s plus tard)" when late |

- Broker lost / back: MQTT.js `offline` and `connect` events → audit `ERREUR broker indisponible` then `CONNEXION`, once each.
- **`sendBarrierCommand(command)`** publishes on `parking/barrier/cmd` (QoS 1, **never retained**) and returns a Promise resolved by PC 2's next barrier state, or `null` after 3 s:
  ```js
  const waiter = { done: state => { clearTimeout(waiter.timer); resolve(state); },
                   timer: setTimeout(() => { /* remove from the list */ resolve(null); }, 3000) };
  waitingForBarrier.push(waiter);
  client.publish("parking/barrier/cmd", JSON.stringify(command), { qos: 1, retain: false });
  ```

### 4.4 `barrier.js` — the command pipeline
`handleBarrierCommand(msg, who)` is shared by the WebSocket and the REST API, so the rules are the same everywhere:
```
checkCommand (1–4) ──refused──► audit TENTATIVE + ack {ok:false, code}
      │ ok
PC 2 online? ────no──────────► audit ERREUR + OFFLINE
      │ yes
sendBarrierCommand → wait 3 s ─null─► audit ERREUR + TIMEOUT
      │ answer
OUVRIR but still FERMEE? ─yes─► Edge guard of PC 2 → FULL
      │
audit TENTATIVE · OK + ack {ok:true}
```
`who.lastAt` (time of the previous attempt) is updated on every real attempt, which is what makes the anti-burst work.

### 4.5 `wsServer.js` — tokens and roles on the WebSocket
```js
const token = new URL(req.url, "http://x").searchParams.get("token");   // ws://<ip>:3000/ws?token=…
const role = roleOfToken(token);                                       // "admin" | "client" | null
if (!role) { audit(ERREUR DENIED …); ws.close(4001, "token invalide"); return; }
ws.send({ type: "hello", role });  ws.send({ type: "state", … });
if (role === "admin") ws.send({ type: "audit", entries: readAudit({ limit: 200 }) });
```
- New state → sent to **every** app; new audit entry → sent to **admin** apps only (`ws.role === "admin"`).
- `command` → `barrier.js` → `{"type":"ack", reqId, ok, code}`.
- `audit-query` from a client → `{"type":"error","code":"DENIED"}` and audit `TENTATIVE · DENIED`: even a modified app gets nothing.
- On close: codes 1000 / 1001 / 1005 = the app left normally, anything else (1006) = brutal cut → different audit messages.

### 4.6 `api.js` — tokens on REST
One middleware on `/api` reads `Authorization: Bearer <token>`: unknown → **401** + audit. `adminOnly` protects `/api/audit` and `/api/barrier/open`: client → **403** + audit `TENTATIVE · DENIED`. `/api/barrier/open?motif=URGENCE` goes through the same `handleBarrierCommand`.

### 4.7 `audit.js`, `db.js`, `brokerLog.js` — the global audit log
**`audit({categorie, resultat, source, objet, typeObjet, message, ts})`** is the only way to write an entry. It does 3 things:
1. `saveAudit()` → SQLite table `audit` (one column per field of spec §17.1),
2. prints `[audit] …` on the console (local trace of the Fog),
3. calls the `onAudit` listeners → `wsServer` pushes it to the admins.

**`readAudit({ categorie, source, limit })`** — newest first, both filters optional (`@categorie IS NULL OR categorie = @categorie`), limit capped at 1000.

**`brokerLog.js`** reads `mosquitto.log` like `tail -f` (checks the size every 500 ms, reads only the new bytes) and recognises 3 kinds of lines:
| Log line | Audit |
|---|---|
| `New client connected … as sp-pc1 (… u'pc1')` | remembers client id → account; a non-device account (observer, tools) = `CONNEXION` |
| `Client … disconnected: not authorised` | `ERREUR · DENIED` (source guessed from the client id, else `INCONNU`) |
| `Denied PUBLISH from sp-pc1 (… 'parking/barrier/cmd' …)` | `TENTATIVE · DENIED`, source = the account |

### 4.8 `index.js` — start and stop
Writes `CONNEXION fog — démarrage` at start. On Ctrl+C: `COUPURE fog — arrêt`, publishes `offline` itself (the Last Will is only for crashes), then exits.

---

## 5. Mobile app

| File | What |
|---|---|
| `config.ts` | `FOG_WS_URL` and `CLIENT_TOKEN`, both from `mobile/.env` |
| `hooks/useParkingSocket.ts` | the WebSocket: token, role, status, audit, `sendCommand()` |
| `lib/messages.ts` | ack codes and connection status → French sentences |
| `lib/localLog.ts` | local trace (50 events, AsyncStorage) |
| `components/BarrierControls.tsx` | barrier buttons (replaces `BarrierButton.tsx`) |
| `components/StatusPanel.tsx` | coloured dot + readable connection message |
| `components/AuditRow.tsx`, `FilterChips.tsx` | one audit line, a row of filters |
| `src/app/index.tsx` | client view: Entrée / Sortie, links Journal and Admin |
| `src/app/admin.tsx` | admin view: token form, Urgence / Fermer, audit console |
| `src/app/journal.tsx` | local trace screen |

### 5.1 Secrets
- `EXPO_PUBLIC_FOG_TOKEN` (client token) in the git-ignored `mobile/.env`. `EXPO_PUBLIC_*` values end up **inside the app**, so only the low-privilege token goes there.
- The **admin token** is typed on the admin screen and kept with `expo-secure-store` (Keychain / Keystore). In a web browser SecureStore does not exist, so `admin.tsx` keeps it in memory only.
- `config.ts`: the Fog address is the laptop running Expo (`hostUri`) in Expo Go, and the page's own address in a browser.

### 5.2 `useParkingSocket(token)`
Returns `{ state, status, connected, role, audit, sendCommand }`.
- Connects to `FOG_WS_URL?token=…`. `hello` → `status = "live"`, `role`. `audit` / `audit-entry` → the admin's list (newest first, max 500).
- **Close code 4001** (token refused) → `status = "denied"` and **no retry** (retrying would not help). Any other close → `status = "lost"`, retry every 2 s.
- **Clean resume:** on close, every command still waiting for its ack is resolved with `DISCONNECTED` instead of staying stuck.
- `sendCommand(action, motif)` gives each command a random `reqId` and keeps `reqId → resolve` in a `Map`; the matching `ack` resolves the Promise.
- Connections, losses and refusals are added to the local trace — once per outage, not at every retry.

### 5.3 Readable messages — `lib/messages.ts`
| Code | Shown |
|---|---|
| `FULL` | Parking complet : entrée refusée. La sortie reste possible. |
| `RATE_LIMITED` | Trop de demandes : patientez 3 s. |
| `DENIED` | Action réservée à l'administrateur. |
| `OFFLINE` / `TIMEOUT` | La barrière (PC 2) est hors ligne. / La barrière n'a pas répondu. |
| `DISCONNECTED` | Commande annulée : connexion perdue. |
| status `lost` / `denied` | Serveur Fog injoignable — nouvelle tentative dans 2 s / Accès refusé : jeton invalide (vérifiez mobile/.env) |

`BarrierControls` disables its buttons while disconnected or waiting ("Envoi…"), shows the sentence in green or red, and writes the result in the local trace ("mes actions").

### 5.4 Two views
- **Client (`/`)** — the TP0 screen unchanged + status zone + `Ouvrir la barrière` (`OUVRIR ENTREE`) and `Sortie` (`OUVRIR SORTIE`). No audit anywhere.
- **Admin (`/admin`)** — token form the first time, then `StatusPanel`, `Ouverture d'urgence` (`OUVRIR URGENCE`) and `Fermer`, and the audit console: live list filtered on the phone with two rows of chips (type: `CONNEXION`… / source: `PC1`…). A client token typed here connects but gets no audit (the Fog decides, not the app).

### 5.5 Local trace — `lib/localLog.ts` + `/journal`
`addLocalEvent(categorie, message)` keeps the last 50 events (newest first) in memory and in AsyncStorage, so they survive an app restart and are visible even when the Fog is down. `watchLocalEvents(fn)` lets the screen update live.

---

## 6. Two examples, end to end

**A. Parking full, a client taps "Ouvrir la barrière"**
1. App → `{"type":"command","target":"barrier","action":"OUVRIR","motif":"ENTREE","reqId":"k3j9x1"}`
2. `wsServer` → `handleBarrierCommand` → `checkCommand`: role OK, no burst, `occupees 2 ≥ capacité 2` → `FULL`
3. `audit({TENTATIVE, DENIED, MOBILE, "app 192.168.11.138 (client)", "OUVRIR ENTREE refusé — parking complet (2/2)"})` → SQLite + console + admin screens
4. App ← `{"type":"ack","reqId":"k3j9x1","ok":false,"code":"FULL"}` → "Parking complet : entrée refusée. La sortie reste possible." + local trace
5. Nothing is published: the barrier never receives a command.

**B. Someone uses the `pc1` password to open the barrier**
1. `mosquitto_pub -u pc1 -P … -t parking/barrier/cmd -m '{"action":"OUVRIR"}'`
2. The ACL has no `write parking/barrier/cmd` for `pc1` → the broker drops it and logs `Denied PUBLISH from … 'parking/barrier/cmd'`
3. `brokerLog.js` reads the line → `audit({TENTATIVE, DENIED, PC1, "parking/barrier/cmd", "publication interdite par l'ACL (compte pc1…)"})`
4. PC 2 never sees the message.

---

## 7. How it is checked

`npm run scenarios` (`fog/tools/scenarios.js`) plays the attacks against the running broker + Fog and prints ✓ / ✗:

| Scenario | Blocked by |
|---|---|
| S1 anonymous client, S1b wrong password | `mosquitto.conf` + `passwd` |
| S2 `pc1` publishes a barrier command | `acl` (+ `brokerLog.js` for the audit) |
| S8 false data (incoherent, out of bounds, unknown space) | `rules.js` `checkPlaceMessage` |
| WS without / with a wrong token | `wsServer.js` → close 4001 |
| S9 client asks for the audit (WS and REST) | `wsServer.js` / `api.js` `adminOnly` |
| S7 3 commands in a row | `rules.js` anti-burst |

Checked on 2026-12-18 against a test broker: 9/9, plus S5 / S6 (capacity lock, exit and emergency allowed), client `FERMER` → DENIED, S13 (PC 2 offline → `OFFLINE`). Both firmwares build; the app passes `tsc` and lint. Still to do on the real setup: Wokwi and a phone (task SP-53).

## 8. Limits (spec §20)
- No TLS: MQTT passwords and tokens travel in clear on the LAN.
- Static tokens without expiry; the client token is visible in the app bundle (it only gives client rights).
- Anti-burst per connection (reconnecting resets it).
- ESP32 local logs live in RAM (lost on reboot); the Fog keeps the central copy.
- PC 2 logs a refused login only on the first failure of an outage (PC 1 was fixed to log it every outage).
