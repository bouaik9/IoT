# Smart Parking — Challenges I, II & III · Task board

> 🇫🇷 [Version française](task-fr.md) — kept in sync automatically by the board server.
>
> **Source of truth** for project tracking. Live board: run `node board/server.js`, then open http://localhost:4000
> Change a task's **Status** cell below and save: every open board updates instantly. Dragging a card on the board rewrites this file.
>
> Status values: `TODO` · `IN PROGRESS` · `REVIEW` · `DONE` · `BLOCKED`
> Points: relative effort (1 = a few hours, 2 = half a day, 3 = a day, 5 = several days)
> Spec: [`spec.md`](spec.md)

## Team

| Member | Focus |
|---|---|
| Badr | Embedded: PC 1 & PC 2 firmware, Wokwi circuits |
| Ayoub | Fog server (Mosquitto, Node.js) & mobile app |

**How we split the work:** we split by **layer**, not by feature. Both members agreed on the **MQTT and WebSocket contracts** (spec §6–7) on day 1. After that, Badr (devices) and Ayoub (server + app) can work in parallel and test against the broker with `mosquitto_pub` / `mosquitto_sub`, without waiting for each other. Integration tasks (`INT`) are done together.

## Epics

| Key | Epic |
|---|---|
| PREP | Prerequisite labs (TP0–TP2) |
| PM | Project management & documentation |
| PC1 | PC 1 — Spaces node (ESP32) |
| PC2 | PC 2 — Access node (ESP32) |
| FOG | Fog server (Mosquitto + Node.js) |
| APP | Mobile app (React Native) |
| INT | Integration & testing |
| SEC | Security: MQTT accounts/ACL, tokens & roles, barrier rules (Challenge II) |
| AUD | Global audit & traceability (Challenge II) |
| CLD | Local MERN Cloud: MongoDB history, dashboard, chatbot (Challenge III) |

---

## Sprint 0 — Foundations & planning

**Dates:** … → 2026-12-10
**Goal:** Master the tools (TP0–TP2), analyse the subject, agree on the architecture and contracts, plan the 3 sprints.
**Review:** 2026-12-10 — project management presentation

| ID | Task | Epic | Owner | Pts | Status |
|---|---|---|---|---|---|
| SP-01 | TP0: React Native screen (5 zones, Flexbox, FlatList, Pressable) | PREP | Badr+Ayoub | 3 | DONE |
| SP-02 | TP1: PlatformIO + Wokwi toolchain, Blink on ESP32 | PREP | Badr+Ayoub | 1 | DONE |
| SP-03 | TP2: HC-SR04 space, Edge decision, JSON API, polling client, ngrok + CORS | PREP | Badr+Ayoub | 5 | DONE |
| SP-04 | Analyse Challenge I subject and grading criteria | PM | Badr+Ayoub | 1 | DONE |
| SP-05 | Define architecture, deployment and team split | PM | Badr+Ayoub | 2 | DONE |
| SP-06 | Write spec.md (pin maps, MQTT topics/QoS/retain, WS contract, acceptance tests) | PM | Badr+Ayoub | 3 | DONE |
| SP-07 | Write task.md backlog and 3-sprint plan | PM | Badr+Ayoub | 1 | DONE |
| SP-08 | Set up live tracking board (Node.js server, board, spec & plan viewer) | PM | Badr+Ayoub | 1 | DONE |
| SP-09 | Prepare Sprint 0 review (planning presentation) | PM | Badr+Ayoub | 1 | IN PROGRESS |

## Sprint 1 — Real-time pipeline: sensors → phone

**Dates:** 2026-12-11 → 2026-12-17
**Goal:** Moving a HC-SR04 slider on PC 1 updates the phone in < 1 s, with zero polling.
**Review:** 2026-12-17

| ID | Task | Epic | Owner | Pts | Status |
|---|---|---|---|---|---|
| SP-10 | Init Git repo and folder structure (firmware/, fog/, mobile/, docs/) | PM | Badr | 1 | DONE |
| SP-11 | Spike: connect a Wokwi ESP32 to Mosquitto (host.wokwi.internal, LAN IP, fallback) | INT | Badr+Ayoub | 3 | DONE |
| SP-12 | Install and configure Mosquitto (listener 0.0.0.0, anonymous, test with mosquitto_sub) | FOG | Ayoub | 1 | DONE |
| SP-13 | PC 1: diagram.json with 2× HC-SR04 + 4 LEDs (spec §4.1) | PC1 | Badr | 2 | REVIEW |
| SP-14 | PC 1: refactor TP2 code for 2 spaces (Place struct, millis loop, debounce) | PC1 | Badr | 2 | REVIEW |
| SP-15 | PC 1: MQTT client, publish on change (QoS 1, retained), LWT status | PC1 | Badr | 3 | REVIEW |
| SP-16 | Fog: Node.js project, MQTT subscriber, consolidated state store | FOG | Ayoub | 3 | DONE |
| SP-17 | Fog: WebSocket server (snapshot on connect, broadcast on change) | FOG | Ayoub | 2 | DONE |
| SP-18 | App: useParkingSocket hook with auto-reconnect | APP | Ayoub | 2 | REVIEW |
| SP-19 | App: replace PARKING_DATA with live data; stats from live state | APP | Ayoub | 2 | REVIEW |
| SP-20 | End-to-end test PC 1 → phone and latency measurement (A1–A3, C1) | INT | Badr+Ayoub | 1 | TODO |
| SP-21 | Prepare Sprint 1 review (demo + progress) | PM | Badr+Ayoub | 1 | TODO |

## Sprint 2 — Access zone & remote control

**Dates:** 2026-12-18 → 2026-12-24
**Goal:** The phone opens the barrier (phone → WS → MQTT → servo), and PC 2 shows the free count on the LCD and global LEDs.
**Review:** 2026-12-24

| ID | Task | Epic | Owner | Pts | Status |
|---|---|---|---|---|---|
| SP-22 | PC 2: diagram.json with servo, LCD1602 I2C, 2 global LEDs (spec §5.1) | PC2 | Badr | 2 | REVIEW |
| SP-23 | PC 2: subscribe to space topics and compute free count | PC2 | Badr | 2 | REVIEW |
| SP-24 | PC 2: LCD display and global LEDs (full / not full) | PC2 | Badr | 2 | REVIEW |
| SP-25 | PC 2: servo on OUVRIR/FERMER, auto-close 5 s, publish barrier state | PC2 | Badr | 3 | REVIEW |
| SP-26 | Fog: relay WS command to parking/barrier/cmd with ack | FOG | Ayoub | 2 | DONE |
| SP-27 | Fog: SQLite event log + REST API (/api/state, /api/events, /api/stats) | FOG | Ayoub | 3 | DONE |
| SP-28 | App: status zone (barrier state, global state, connection dot) | APP | Ayoub | 2 | REVIEW |
| SP-29 | App: "Ouvrir la barrière" button replaces "Simuler changement statut P01" | APP | Ayoub | 2 | REVIEW |
| SP-30 | Offline handling: LWT → "Hors ligne" in app (C3) | INT | Badr+Ayoub | 2 | TODO |
| SP-31 | Prepare Sprint 2 review (demo + progress) | PM | Badr+Ayoub | 1 | TODO |

## Sprint 3 — Multi-PC integration, hardening & final demo

**Dates:** 2026-12-25 → 2026-12-31
**Goal:** Full system across 2 laptops + phone, all acceptance tests (spec §9) green, final report and demo.
**Review:** 2026-12-31 — final demo

| ID | Task | Epic | Owner | Pts | Status |
|---|---|---|---|---|---|
| SP-32 | Deploy across machines: PC 1 on Badr's laptop, PC 2 + Fog on Ayoub's laptop, phone | INT | Badr+Ayoub | 2 | TODO |
| SP-33 | Run acceptance checklist A1–D3 and record results | INT | Badr+Ayoub | 2 | TODO |
| SP-34 | Robustness: ESP32 Wi-Fi/MQTT reconnect, broker restart, WS reconnect | INT | Badr | 3 | TODO |
| SP-35 | Polling vs MQTT comparison (latency, number of requests) | INT | Ayoub | 2 | TODO |
| SP-36 | README: how to run each component | PM | Ayoub | 1 | TODO |
| SP-37 | Final report and slides | PM | Badr+Ayoub | 3 | TODO |
| SP-38 | Demo rehearsal + backup video | PM | Badr+Ayoub | 1 | TODO |

## Sprint 4 — Challenge II · Securing Edge & Fog

**Dates:** 2027-01-01 → 2027-01-07
**Goal:** Only authenticated devices can publish, and only on their own topics; the Fog checks roles, bursts, capacity and false data, and writes every connection, outage, attempt and error in one audit log.
**Review:** 2027-01-07

| ID | Task | Epic | Owner | Pts | Status |
|---|---|---|---|---|---|
| SP-39 | Analyse Challenge II subject, write spec Part II (§13–20) and Sprints 4–5 | PM | Badr+Ayoub | 2 | DONE |
| SP-40 | Mosquitto: one account per device, passwd generated from .env, ACL per topic (spec §15.1) | SEC | Ayoub | 2 | DONE |
| SP-41 | PC 1: MQTT login from git-ignored secrets.h + local log forwarded on parking/logs/pc1 (spec §15.2–15.3) | PC1 | Badr | 3 | REVIEW |
| SP-42 | PC 2: MQTT login, local log, Edge guard (entry refused when full) (spec §15) | PC2 | Badr | 3 | REVIEW |
| SP-43 | Fog: client/admin tokens and roles on WebSocket and REST (spec §16.1) | SEC | Ayoub | 2 | DONE |
| SP-44 | Fog: barrier rules — anti-burst, capacity lock except exit/emergency, PC 2 offline, confirmation timeout (spec §16.2) | SEC | Ayoub | 3 | DONE |
| SP-45 | Fog: bounds and bounce checks on device data (spec §16.3) | SEC | Ayoub | 2 | DONE |
| SP-46 | Fog: central audit log in SQLite — device logs, LWT, WS, broker log reader, Fog LWT (spec §16.4, §17) | AUD | Ayoub | 3 | DONE |
| SP-47 | Prepare Sprint 4 review (demo + progress) | PM | Badr+Ayoub | 1 | TODO |

## Sprint 5 — Challenge II · Mobile roles, audit console & demo

**Dates:** 2027-01-08 → 2027-01-14
**Goal:** The app keeps no secret in its code, separates the client and admin views, shows the filterable audit to the admin only, explains every error in plain words and keeps a local trace.
**Review:** 2027-01-14 — Challenge II demo

| ID | Task | Epic | Owner | Pts | Status |
|---|---|---|---|---|---|
| SP-48 | App: secrets out of the source (client token in .env, admin token in SecureStore) (spec §18.1) | SEC | Ayoub | 2 | REVIEW |
| SP-49 | App: client view (Entrée / Sortie, my actions) and admin view /admin (Urgence / Fermer) (spec §18.2) | APP | Ayoub | 3 | REVIEW |
| SP-50 | App: admin audit console, live, filters by type and source (spec §18.2) | AUD | Ayoub | 3 | REVIEW |
| SP-51 | App: readable messages, clean resume, local trace screen /journal (spec §18.3) | APP | Ayoub | 2 | REVIEW |
| SP-52 | Security scenarios script fog/tools/scenarios.js (S1, S2, S7, S8, S9, bad token) | INT | Ayoub | 2 | DONE |
| SP-53 | Run acceptance checklist S1–S13 on both laptops and record results | INT | Badr+Ayoub | 2 | TODO |
| SP-54 | Docs EN/FR: READMEs, implementation log, git branches pc1/pc2 and patches | PM | Badr+Ayoub | 1 | TODO |
| SP-55 | Challenge II report, slides and demo rehearsal | PM | Badr+Ayoub | 2 | TODO |


## Sprint 6 — Challenge III · Local MERN Cloud

**Dates:** 2027-01-15 → 2027-01-21
**Goal:** Every IoT event and audit entry is kept in MongoDB without loss or duplicates, shown in a React dashboard with time filters, and explained by a chatbot that cites the stored data.
**Review:** 2027-01-21 — Challenge III demo

| ID | Task | Epic | Owner | Pts | Status |
|---|---|---|---|---|---|
| SP-56 | Analyse Challenge III subject, write spec Part III (§21–26) and Sprint 6 | PM | Badr+Ayoub | 1 | DONE |
| SP-57 | Fog: publish history and audit on parking/history, parking/audit; "cloud" MQTT account + ACL (spec §22) | FOG | Ayoub | 2 | REVIEW |
| SP-58 | Cloud: MongoDB (Docker), schemas + time indexes, reliable ingestion (persistent session, PUBACK after save, idempotent) (spec §22) | CLD | Ayoub | 3 | REVIEW |
| SP-59 | Cloud: Express API — summary, time series, filtered tables (spec §23) | CLD | Ayoub | 2 | REVIEW |
| SP-60 | Cloud: React dashboard — period filter, KPIs, occupancy and audit charts, tables (spec §23) | CLD | Ayoub | 3 | REVIEW |
| SP-61 | Cloud: rule-based chatbot — summary, DENIED causes, repeated outages, flapping, with citations (spec §24) | CLD | Ayoub | 3 | REVIEW |
| SP-62 | Seed script: 7 days of varied demo data (spec §25) | CLD | Ayoub | 1 | REVIEW |
| SP-63 | test:acl extended to the cloud account; outage tests of the ingestion (Cloud down, MongoDB down) | INT | Ayoub | 1 | DONE |
| SP-64 | Docs EN/FR (cloud README), Challenge III demo rehearsal | PM | Badr+Ayoub | 1 | TODO |

---

## Weekly reviews log

### Sprint 0 review — 2026-12-10
- **Done:** TP0, TP1, TP2 completed. Subject analysed, architecture and contracts written (spec.md), 38 tasks planned over 3 sprints, tracking board set up.
- **Decisions:** split by layer (Badr = devices, Ayoub = server + app); MQTT library `256dpi/MQTT` for QoS 1; states retained, commands never retained; Fog co-hosted on Ayoub's laptop.
- **Main risk:** Wokwi → broker connectivity, tackled first in Sprint 1 (SP-11).
- **Questions for the teacher:** spec §12.
