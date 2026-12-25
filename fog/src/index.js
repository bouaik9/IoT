// Smart Parking — Fog server (spec §7 + Challenge II §16–17).
//   Challenge I : MQTT → consolidated state → WebSocket, barrier command, SQLite log, REST API
//   Challenge II: own MQTT account + Last Will, tokens and roles, barrier rules,
//                 data checks, global audit log (SQLite + console + live to the admin)
//
// One HTTP server on port 3000 serves both:  REST  http://<ip>:3000/api/...   WebSocket  ws://<ip>:3000/ws
// Settings and secrets: fog/.env (copy of .env.example).   Run:  npm start

import http from "node:http";
import { config } from "./config.js";
import { startMqtt, stopMqtt, publishToCloud } from "./mqttBridge.js";
import { startWebSocket } from "./wsServer.js";
import { createApi } from "./api.js";
import { onChange, getState } from "./state.js";
import { audit, onAudit } from "./audit.js";
import { onEvent } from "./db.js";
import { watchBrokerLog } from "./brokerLog.js";

startMqtt(config.mqttUrl, config.mqttPasswords.fog);

// Challenge III: every audit entry and every history event also goes to the Cloud layer
// (cloud/server stores them in MongoDB). The SQLite id makes each message unique, so a
// message received twice (QoS 1) is stored once.
onAudit(entry => publishToCloud("parking/audit", { ...entry, id: `au-${entry.id}` }));
onEvent(e => {
  const s = getState();
  const kind = { spaces: "place", barrier: "barrier", devices: "device" }[e.topic.split("/")[1]];
  const place = s.places.find(p => p.id === e.subject);
  publishToCloud("parking/history", {
    id: `ev-${e.id}`, ts: e.ts, kind, subject: e.subject, value: e.value,
    source: kind === "place" ? "PC1" : kind === "barrier" ? (s.barrier?.source || "") : e.subject.toUpperCase(),
    distance: place ? place.distance : undefined,
    global: s.global,                         // occupancy of the whole car park at that moment
  });
});

audit({ categorie: "CONNEXION", source: "FOG", objet: "fog", typeObjet: "serveur Fog", message: "démarrage du serveur Fog" });
watchBrokerLog(config.mosquittoLog);

const server = http.createServer(createApi());
startWebSocket(server);
server.listen(config.port, () =>
  console.log(`[http] REST http://<this-laptop-ip>:${config.port}/api/state · WebSocket ws://<this-laptop-ip>:${config.port}/ws?token=…`));

// Print the new state every time it changes.
onChange(state => {
  const places = state.places.map(p => `${p.id} ${p.online ? p.etat : "HORS LIGNE"}`).join(" · ");
  const g = state.global;
  const barrier = state.barrier ? state.barrier.etat : "?";
  console.log(`[state] ${places} | libres ${g.libres}/${g.total}${g.complet ? " COMPLET" : ""} | barrière ${barrier} | pc1 ${state.devices.pc1} · pc2 ${state.devices.pc2}`);
});

// Ctrl+C: trace the stop, tell the broker we leave, then exit.
function stop() {
  audit({ categorie: "COUPURE", source: "FOG", objet: "fog", typeObjet: "serveur Fog", message: "arrêt du serveur Fog" });
  stopMqtt(() => process.exit(0));
  setTimeout(() => process.exit(0), 1000);   // don't hang if the broker is already gone
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
