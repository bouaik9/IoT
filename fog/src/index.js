// Smart Parking — Fog server (spec §7 + Challenge II §16–17).
//   Challenge I : MQTT → consolidated state → WebSocket, barrier command, SQLite log, REST API
//   Challenge II: own MQTT account + Last Will, tokens and roles, barrier rules,
//                 data checks, global audit log (SQLite + console + live to the admin)
//
// One HTTP server on port 3000 serves both:  REST  http://<ip>:3000/api/...   WebSocket  ws://<ip>:3000/ws
// Settings and secrets: fog/.env (copy of .env.example).   Run:  npm start

import http from "node:http";
import { config } from "./config.js";
import { startMqtt, stopMqtt } from "./mqttBridge.js";
import { startWebSocket } from "./wsServer.js";
import { createApi } from "./api.js";
import { onChange } from "./state.js";
import { audit } from "./audit.js";
import { watchBrokerLog } from "./brokerLog.js";

audit({ categorie: "CONNEXION", source: "FOG", objet: "fog", typeObjet: "serveur Fog", message: "démarrage du serveur Fog" });

startMqtt(config.mqttUrl, config.mqttPasswords.fog);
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
