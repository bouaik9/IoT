// WebSocket side of the Fog server (spec §7.3 + Challenge II §16.1, §17.2).
//   ws://<fog-ip>:3000/ws?token=<CLIENT_TOKEN or ADMIN_TOKEN>
//
//   connect      → token checked: wrong / missing = closed with code 4001
//                  then {"type":"hello","role":...} and the full state
//                  admin only: the last 200 audit entries
//   state change → full state to every app
//   new audit    → pushed to the admin apps only
//   command      → barrier.js (roles, anti-burst, capacity, PC 2...) → ack

import { WebSocketServer } from "ws";
import { getState, onChange } from "./state.js";
import { audit, onAudit } from "./audit.js";
import { readAudit } from "./db.js";
import { handleBarrierCommand } from "./barrier.js";
import { config } from "./config.js";

export function roleOfToken(token) {
  if (token && token === config.adminToken) return "admin";
  if (token && token === config.clientToken) return "client";
  return null;
}

export function startWebSocket(server) {
  const wss = new WebSocketServer({ server, path: "/ws" });   // same port as the REST API

  wss.on("connection", (ws, req) => {
    const ip = req.socket.remoteAddress.replace("::ffff:", "");
    const token = new URL(req.url, "http://x").searchParams.get("token");
    const role = roleOfToken(token);

    if (!role) {
      audit({ categorie: "ERREUR", resultat: "DENIED", source: "MOBILE", objet: `app ${ip}`, typeObjet: "client mobile",
              message: token ? "connexion WebSocket refusée : jeton invalide" : "connexion WebSocket refusée : jeton absent" });
      ws.close(4001, "token invalide");
      return;
    }

    // Everything we know about this connection
    const who = { role, ip, source: "MOBILE", objet: `app ${ip} (${role})`, lastAt: 0 };
    ws.role = role;
    audit({ categorie: "CONNEXION", source: "MOBILE", objet: who.objet, typeObjet: "client mobile", message: "application connectée" });

    ws.send(JSON.stringify({ type: "hello", role }));
    ws.send(JSON.stringify({ type: "state", data: getState() }));
    if (role === "admin") ws.send(JSON.stringify({ type: "audit", entries: readAudit({ limit: 200 }) }));

    ws.on("message", data => handleMessage(ws, who, data.toString()));

    // 1000 / 1001 / 1005 = the app closed the connection itself; 1006 (no close frame) = brutal cut
    ws.on("close", code => {
      const normal = [1000, 1001, 1005].includes(code);
      audit({ categorie: "COUPURE", source: "MOBILE", objet: who.objet, typeObjet: "client mobile",
              message: normal ? "application déconnectée" : `chute brutale de la connexion (code ${code})` });
    });
  });

  onChange(state => broadcast(wss, () => true, { type: "state", data: state }));
  onAudit(entry => broadcast(wss, ws => ws.role === "admin", { type: "audit-entry", entry }));
}

function broadcast(wss, filter, message) {
  const text = JSON.stringify(message);
  wss.clients.forEach(ws => {
    if (ws.readyState === ws.OPEN && filter(ws)) ws.send(text);
  });
}

async function handleMessage(ws, who, text) {
  let msg;
  try { msg = JSON.parse(text); } catch { msg = null; }
  const reply = obj => ws.readyState === ws.OPEN && ws.send(JSON.stringify(obj));

  if (!msg || typeof msg.type !== "string") {
    audit({ categorie: "TENTATIVE", resultat: "ANOMALIE", source: "MOBILE", objet: who.objet, typeObjet: "client mobile",
            message: `message WebSocket illisible : ${text.slice(0, 80)}` });
    return;
  }

  // {"type":"command","target":"barrier","action":"OUVRIR","motif":"ENTREE","reqId":"a1b2"}
  if (msg.type === "command" && msg.target === "barrier") {
    const ack = await handleBarrierCommand(msg, who);
    reply({ type: "ack", reqId: msg.reqId, ...ack });
    return;
  }

  // {"type":"audit-query","categorie":"TENTATIVE","source":"PC1"} — admin only, rejected on the Fog side
  if (msg.type === "audit-query") {
    if (who.role !== "admin") {
      audit({ categorie: "TENTATIVE", resultat: "DENIED", source: "MOBILE", objet: who.objet, typeObjet: "client mobile",
              message: "accès au journal d'audit refusé (rôle client)" });
      reply({ type: "error", code: "DENIED", error: "journal d'audit réservé à l'administrateur" });
      return;
    }
    reply({ type: "audit", entries: readAudit(msg) });
  }
}
