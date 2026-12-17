// WebSocket side of the Fog server: pushes the state to the phones (SP-17)
// and receives the barrier commands (SP-26).
//   - when an app connects   → send the full state once
//   - when the state changes → send the full state to every connected app
//   - command from the app   → publish it on MQTT, answer with an ack
// Message formats: spec §7.3.

import { WebSocketServer } from "ws";
import { getState, onChange } from "./state.js";
import { sendBarrierCommand } from "./mqttBridge.js";

export function startWebSocket(server) {
  const wss = new WebSocketServer({ server, path: "/ws" });   // same port as the REST API

  wss.on("connection", (ws, req) => {
    console.log(`[ws] app connected from ${req.socket.remoteAddress} (${wss.clients.size} connected)`);
    ws.send(JSON.stringify({ type: "state", data: getState() }));

    ws.on("message", data => handleMessage(ws, data.toString()));
    ws.on("close", () => console.log(`[ws] app disconnected (${wss.clients.size} connected)`));
  });

  onChange(state => {
    const message = JSON.stringify({ type: "state", data: state });
    wss.clients.forEach(client => {
      if (client.readyState === client.OPEN) client.send(message);
    });
  });
}

// {"type":"command","target":"barrier","action":"OUVRIR","reqId":"a1b2"}
function handleMessage(ws, text) {
  let msg;
  try { msg = JSON.parse(text); } catch { return; }
  if (msg.type !== "command" || msg.target !== "barrier") return;

  const ack = (ok, error) => ws.send(JSON.stringify({ type: "ack", reqId: msg.reqId, ok, error }));

  if (!["OUVRIR", "FERMER"].includes(msg.action)) return ack(false, "invalid action");
  if (getState().devices.pc2 !== "online") return ack(false, "PC2 offline");

  sendBarrierCommand(msg.action, "mobile", msg.reqId, err => ack(!err, err && err.message));
}
