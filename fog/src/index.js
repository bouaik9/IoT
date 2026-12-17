// Smart Parking — Fog server (spec §7).
//   SP-16 ✓ MQTT subscriber + consolidated state
//   SP-17 ✓ WebSocket server for the phone
//   SP-26   barrier command from the phone
//   SP-27   SQLite log + REST API
//
// Run:  npm start          (other broker:  MQTT_URL=mqtt://192.168.1.20:1883 npm start)

import { startMqtt } from "./mqttBridge.js";
import { startWebSocket } from "./wsServer.js";
import { onChange } from "./state.js";

const MQTT_URL = process.env.MQTT_URL || "mqtt://localhost:1883";
const PORT = Number(process.env.PORT) || 3000;

startMqtt(MQTT_URL);
startWebSocket(PORT);

// Print the new state every time it changes.
onChange(state => {
  const places = state.places.map(p => `${p.id} ${p.online ? p.etat : "HORS LIGNE"}`).join(" · ");
  const g = state.global;
  const barrier = state.barrier ? state.barrier.etat : "?";
  console.log(`[state] ${places} | libres ${g.libres}/${g.total}${g.complet ? " COMPLET" : ""} | barrière ${barrier} | pc1 ${state.devices.pc1} · pc2 ${state.devices.pc2}`);
});
