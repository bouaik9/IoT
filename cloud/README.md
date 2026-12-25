# Smart Parking — Cloud layer (Challenge III, local MERN)

> 🇫🇷 [Version française](README-fr.md)

The Cloud keeps the **long-term history** that the Fog does not: every IoT state change and every audit entry is
stored in **MongoDB**, shown in a **React dashboard**, and explained by a **chatbot** that only uses the stored data.
Everything runs on the Fog laptop, without the Internet ("local Cloud").

```
ESP32 (Edge) ──MQTT──► Mosquitto ──► Fog (Node.js, SQLite: live state, last hours)
                                       │ publishes every history event and audit entry
                                       ▼ parking/history · parking/audit   (QoS 1, not retained)
                                     Mosquitto ──► Cloud server (account "cloud", read only)
                                                     │ saves, THEN acknowledges (PUBACK)
                                                     ▼
                                                   MongoDB  ◄── Express API (port 4100) ◄── React dashboard + chatbot
```

| Part | File | Role |
|---|---|---|
| MongoDB | `docker-compose.yml` | database `smartparking`, collections `events` and `audit`, data kept in the volume `sp-mongo-data` |
| Ingestion | `server/ingest.js` | MQTT subscriber, persistent session, acknowledges only after saving |
| Models | `server/db.js` | schemas, time indexes, idempotent save |
| API | `server/api.js` | summary, time series, tables with filters, chatbot |
| Chatbot | `server/chat.js` | rules in French, answers from MongoDB, cites its sources |
| Demo data | `server/seed.js` | 7 days of varied history |
| Dashboard | `client/` | React (Vite) + recharts |

## 1. Run it

Prerequisites: Docker, Node.js ≥ 22, the broker and the Fog of Challenge II (`fog/README.md`).

```bash
# 0. once: the Cloud's MQTT account (fog/.env must contain MQTT_PASS_CLOUD)
cd fog && npm run users && docker compose restart && cd ..   # passwd with the "cloud" account, broker reloaded
cp cloud/.env.example cloud/.env                              # put the same MQTT_PASS_CLOUD as in fog/.env

# 1. MongoDB
docker compose -f cloud/docker-compose.yml up -d

# 2. Cloud server (ingestion + API on http://localhost:4100)
cd cloud/server && npm install && npm start

# 3. (optional) 7 days of demo data
npm run seed                    # again = replaces the demo data; real data is kept
npm run seed -- --clear         # removes the demo data only

# 4. Dashboard (another terminal) → http://localhost:5173
cd cloud/client && npm install && npm run dev
```

The Fog must run the Challenge III version (it publishes `parking/history` and `parking/audit`).
`npm run build` in `cloud/client` creates `client/dist/`; the Cloud server then also serves the dashboard on
http://localhost:4100 (no need for `npm run dev`).

## 2. A. Reliable ingestion

The Fog publishes each event **once it is in SQLite** (`db.js` → `onEvent` / `onAudit` → `publishToCloud`):

```json
parking/history  {"id":"ev-42","ts":"…","kind":"place","subject":"P01","value":"OCCUPEE","source":"PC1","distance":21,
                  "global":{"total":2,"libres":1,"occupees":1,"horsLigne":0,"complet":false}}
parking/audit    {"id":"au-17","ts":"…","categorie":"TENTATIVE","resultat":"DENIED","source":"MOBILE","objet":"…","message":"…"}
```

Three rules make sure nothing is lost and nothing is counted twice:

| Rule | How | What it protects against |
|---|---|---|
| **Persistent session** | client id `sp-cloud`, `clean: false`, QoS 1 | Cloud server stopped: the broker keeps the messages and sends them when it comes back |
| **Acknowledge after saving** | `client.handleMessage` sends PUBACK only after MongoDB has saved; retries every 2 s | MongoDB stopped: the message stays "not acknowledged" and is not lost |
| **Idempotent save** | `_id` = the Fog's id, `updateOne(..., {$setOnInsert}, {upsert:true})` | the broker resends a message (QoS 1 = "at least once"): saved only once |

Time indexes (`db.js`): `events {ts:-1}`, `events {subject:1, ts:-1}`, `audit {ts:-1}`, `audit {categorie:1, ts:-1}`.
Every dashboard query is a time range, so it uses an index.

Tested (2026-12-25): Cloud stopped while PC 1 sends 3 states → 8 messages received after the restart, in order;
MongoDB stopped → "MongoDB unavailable — retrying every 2 s", then the message is saved when MongoDB comes back.

Limit: the broker runs with `persistence false`, so the queue of an offline Cloud is lost if **the broker** restarts.
Set `persistence true` in `mosquitto.conf` to keep it on disk.

## 3. B. Dashboard

Filter row at the top (last hour, 24 h, 7 days, custom dates): it applies to everything, chatbot included.

- **KPI tiles:** space changes, barrier openings, DENIED, RATE_LIMITED, outages, anomalies.
- **Occupancy:** occupied / free / offline spaces after each change (step chart, because a state holds until the next change).
- **Audit over time:** entries per time slot (10 min, 1 h or 6 h depending on the period), stacked by category.
- **Audit table:** filters by category, result, source and text in the message.
- **IoT history table:** filters by type (spaces, barrier, devices) and object.

Each chart has a **Graphique / Tableau** switch. Light and dark themes follow the system setting. The header
shows whether MongoDB is connected and whether the MQTT ingestion is receiving from the Fog.

## 4. C. Explanation chatbot

No AI model: **keywords → MongoDB query → French sentence with citations**. Each answer lists the stored entries it
used (time, source, object), so the answer can be checked in the tables.

| Question (examples) | What it does |
|---|---|
| « Résume l'activité des dernières 24 h » | counts by category / result, occupancy rate, % of time full, openings, notable points |
| « Pourquoi les refus d'hier ? » | groups DENIED by cause: capacity lock, broker ACL, role, token, MQTT password; explains each |
| « Coupures répétées de PC1 ? » | outages (Last Will) by source, duration until the reconnection, "repeated" if ≥ 3, tightest cluster |
| « Est-ce que P02 oscille ? » | flapping = ≥ 4 changes of one space in less than 2 min, plus the Fog's "rebond" anomalies |
| « Quelles anomalies ? » / « Des rafales ? » | data rejected by the Fog (out of bounds, incoherent…) / RATE_LIMITED |
| « Ouvertures de barrière aujourd'hui » / « Taux d'occupation » | openings by reason / occupancy, busiest hour |

Period in the question: « dernière heure », « 3 h », « aujourd'hui », « hier », « 3 jours », « semaine ».
Without one, the dashboard's period is used. « aide » lists the examples.

## 5. D. Demo data

`npm run seed` writes 7 days ending now (about 620 history events and 270 audit entries):

- P01 / P02 occupied and freed (busier from 7 h to 20 h), barrier opened at entries and exits, entries refused when full;
- repeated PC 1 outages (4 in 45 min, 3 days ago around 10 h), a PC 2 outage with an emergency refused meanwhile, a Fog restart;
- a flapping episode on P02 (5 days ago, 15:12), bursts of commands, false sensor data;
- a night-time attack (bad tokens, then wrong MQTT passwords), PC 1 trying the barrier (ACL), client actions reserved to the admin.

The demo documents have an `_id` starting with `seed-`: they never mix with real data from the Fog.

## 6. Security

- The `cloud` MQTT account can only **read** `parking/history` and `parking/audit` (`fog/mosquitto/acl`); `npm run test:acl` checks it.
- MongoDB and the API listen on `127.0.0.1` only: the audit is admin data and stays on the Fog laptop.
- `cloud/.env` (password) is git-ignored.
