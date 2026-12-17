// Smart Parking — Fog server (spec §7).
//   SP-16 ✓ MQTT subscriber + consolidated state
//   SP-17 ✓ WebSocket server for the phone
//   SP-26 ✓ barrier command from the phone (WS → MQTT, with ack)
//   SP-27 ✓ SQLite log + REST API
//
// One HTTP server on port 3000 serves both:  REST  http://<ip>:3000/api/...   WebSocket  ws://<ip>:3000/ws
// Run:  npm start          (other broker:  MQTT_URL=mqtt://192.168.1.20:1883 npm start)

import http from "node:http";
import { startMqtt } from "./mqttBridge.js";
import { startWebSocket } from "./wsServer.js";
import { createApi } from "./api.js";
import { onChange } from "./state.js";

const MQTT_URL = process.env.MQTT_URL || "mqtt://localhost:1883";
const PORT = Number(process.env.PORT) || 3000;

startMqtt(MQTT_URL);

const server = http.createServer(createApi());
startWebSocket(server);
server.listen(PORT, () => console.log(`[http] REST http://<this-laptop-ip>:${PORT}/api/state · WebSocket ws://<this-laptop-ip>:${PORT}/ws`));

// Print the new state every time it changes.
onChange(state => {
  const places = state.places.map(p => `${p.id} ${p.online ? p.etat : "HORS LIGNE"}`).join(" · ");
  const g = state.global;
  const barrier = state.barrier ? state.barrier.etat : "?";
  console.log(`[state] ${places} | libres ${g.libres}/${g.total}${g.complet ? " COMPLET" : ""} | barrière ${barrier} | pc1 ${state.devices.pc1} · pc2 ${state.devices.pc2}`);
});
