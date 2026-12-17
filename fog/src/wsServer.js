// WebSocket side of the Fog server (SP-17): pushes the state to the phones.
//   - when an app connects   → send the full state once
//   - when the state changes → send the full state to every connected app
// Message format (spec §7.3):  {"type":"state","data":<getState()>}

import { WebSocketServer } from "ws";
import { getState, onChange } from "./state.js";

export function startWebSocket(port) {
  const wss = new WebSocketServer({ port, path: "/ws" });   // listens on every interface (LAN)

  wss.on("connection", (ws, req) => {
    console.log(`[ws] app connected from ${req.socket.remoteAddress} (${wss.clients.size} connected)`);
    ws.send(JSON.stringify({ type: "state", data: getState() }));
    ws.on("close", () => console.log(`[ws] app disconnected (${wss.clients.size} connected)`));
  });

  onChange(state => {
    const message = JSON.stringify({ type: "state", data: state });
    wss.clients.forEach(client => {
      if (client.readyState === client.OPEN) client.send(message);
    });
  });

  console.log(`[ws] WebSocket server on ws://<this-laptop-ip>:${port}/ws`);
}
