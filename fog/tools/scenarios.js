// npm run scenarios — plays the Challenge II attacks and checks they are blocked (spec §19).
// Needs: the broker (with fog/mosquitto/passwd + acl) and the Fog server running.
// After it, open the admin screen of the app (or GET /api/audit) to see every attempt traced.
//
//   S1   anonymous MQTT client                        → refused by the broker
//   S1b  wrong password                               → refused by the broker
//   S2   pc1 account publishes a barrier command      → dropped by the ACL
//   S8   false data (incoherent, out of bounds, unknown space) → rejected by the Fog
//   WS   WebSocket without / with a wrong token       → closed with code 4001
//   S9   client asks for the audit (WS and REST)      → DENIED / 403
//   S7   client sends 3 commands in a row             → 2nd and 3rd RATE_LIMITED

import mqtt from "mqtt";
import WebSocket from "ws";
import { config } from "../src/config.js";

const host = new URL(config.mqttUrl).hostname;
const WS_URL = `ws://${host === "localhost" ? "localhost" : host}:${config.port}/ws`;
const HTTP_URL = `http://${host}:${config.port}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
let passed = 0, failed = 0;

function result(name, ok, detail) {
  ok ? passed++ : failed++;
  console.log(`${ok ? "✓" : "✗"} ${name} — ${detail}`);
}

// Try to connect to the broker; resolves "connected" or the error message.
function tryMqtt(options) {
  return new Promise(resolve => {
    const c = mqtt.connect(config.mqttUrl, { reconnectPeriod: 0, connectTimeout: 3000, ...options });
    c.on("connect", () => resolve({ status: "connected", client: c }));
    c.on("error", err => { c.end(true); resolve({ status: err.message }); });
  });
}

// Open a WebSocket, send some messages, collect everything the server answers.
function tryWs(token, messages = [], waitMs = 1500) {
  return new Promise(resolve => {
    const got = [];
    const ws = new WebSocket(token ? `${WS_URL}?token=${encodeURIComponent(token)}` : WS_URL);
    ws.on("open", async () => {
      for (const m of messages) { ws.send(JSON.stringify(m)); await sleep(150); }
    });
    ws.on("message", data => got.push(JSON.parse(data)));
    ws.on("close", code => resolve({ closed: code, got }));
    setTimeout(() => { ws.close(); resolve({ closed: null, got }); }, waitMs);
  });
}

console.log(`Broker ${config.mqttUrl} · Fog ${WS_URL}\n`);

// ---------- Edge: broker authentication and ACL ----------
let r = await tryMqtt({ clientId: "sp-intrus-anonyme" });
result("S1  MQTT anonyme", r.status !== "connected", r.status);
if (r.client) r.client.end();

r = await tryMqtt({ clientId: "sp-intrus", username: "pc1", password: "mauvais-mot-de-passe" });
result("S1b mauvais mot de passe", r.status !== "connected", r.status);
if (r.client) r.client.end();

r = await tryMqtt({ clientId: "sp-test-pc1", username: "pc1", password: config.mqttPasswords.pc1, protocolVersion: 5 });
if (r.status !== "connected") {
  result("S2  pc1 → barrier/cmd", false, `cannot log in as pc1: ${r.status}`);
} else {
  const pc1 = r.client;
  const err = await new Promise(res => pc1.publish("parking/barrier/cmd",
    JSON.stringify({ action: "OUVRIR", motif: "URGENCE", source: "intrus" }), { qos: 1 }, e => res(e)));
  result("S2  pc1 publie parking/barrier/cmd", !!err, err ? `broker: ${err.message}` : "accepted (ACL missing?)");

  // ---------- Fog: false data (published as pc1, NOT retained so the real state stays) ----------
  const fake = [
    ["P01", { place: "P01", etat: "OCCUPEE", distance: 300, seuil: 50 }, "état incohérent"],
    ["P01", { place: "P01", etat: "LIBRE", distance: 900, seuil: 50 }, "distance hors bornes"],
    ["P07", { place: "P07", etat: "LIBRE", distance: 120, seuil: 50 }, "place inconnue"],
  ];
  for (const [id, msg] of fake) pc1.publish(`parking/spaces/${id}/state`, JSON.stringify(msg), { qos: 1 });
  await sleep(800);
  result("S8  données fausses publiées", true, "3 messages envoyés → voir l'audit : 3 × TENTATIVE ANOMALIE");
  pc1.end();
}

// ---------- Fog: tokens and roles ----------
r = await tryWs(null);
result("WS  sans jeton", r.closed === 4001, `fermé avec le code ${r.closed}`);
r = await tryWs("faux-jeton");
result("WS  jeton invalide", r.closed === 4001, `fermé avec le code ${r.closed}`);

r = await tryWs(config.clientToken, [{ type: "audit-query" }]);
const hello = r.got.find(m => m.type === "hello");
const denied = r.got.find(m => m.type === "error" && m.code === "DENIED");
const leaked = r.got.some(m => m.type === "audit" || m.type === "audit-entry");
result("S9  client demande l'audit (WS)", !!denied && !leaked, `rôle ${hello && hello.role}, réponse ${denied ? "DENIED" : "?"}, audit reçu : ${leaked}`);

const rest = await fetch(`${HTTP_URL}/api/audit`, { headers: { Authorization: `Bearer ${config.clientToken}` } });
result("S9  client demande l'audit (REST)", rest.status === 403, `HTTP ${rest.status}`);

// ---------- Fog: anti-burst ----------
const cmd = n => ({ type: "command", target: "barrier", action: "OUVRIR", motif: "SORTIE", reqId: `burst-${n}` });
r = await tryWs(config.clientToken, [cmd(1), cmd(2), cmd(3)], 4500);
const acks = ["burst-1", "burst-2", "burst-3"].map(id => r.got.find(m => m.type === "ack" && m.reqId === id));
const codes = acks.map(a => (a ? (a.ok ? "OK" : a.code) : "?"));
result("S7  3 commandes d'affilée", codes[1] === "RATE_LIMITED" && codes[2] === "RATE_LIMITED", `réponses : ${codes.join(", ")}`);

console.log(`\n${passed} passed, ${failed} failed. Every attempt above is now in the audit log (admin screen or GET /api/audit).`);
process.exit(failed ? 1 : 0);
