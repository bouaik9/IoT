// Fake PC 1 + PC 2, to try the Fog server without the ESP32s.
// They publish exactly what the real firmware publishes (spec §6), and log in with
// the pc1 / pc2 accounts of fog/.env (Challenge II, spec §15.1).
//
//   npm run simulate
//   keys:  1 = toggle P01   2 = toggle P02   b = open/close barrier
//          Ctrl+C = stop without saying goodbye → the broker publishes the Last Will "offline"
// Don't run it together with the real ESP32s: it uses the same client ids (sp-pc1, sp-pc2).

import mqtt from "mqtt";
import { config } from "../src/config.js";

const RETAINED = { qos: 1, retain: true };

// One MQTT client per device, each with its own account and Last Will.
const pc1 = mqtt.connect(config.mqttUrl, {
  clientId: "sp-pc1", username: "pc1", password: config.mqttPasswords.pc1,
  will: { topic: "parking/devices/pc1/status", payload: "offline", ...RETAINED },
});
const pc2 = mqtt.connect(config.mqttUrl, {
  clientId: "sp-pc2", username: "pc2", password: config.mqttPasswords.pc2,
  will: { topic: "parking/devices/pc2/status", payload: "offline", ...RETAINED },
});
pc1.on("error", err => console.log(`[pc1] ${err.message}`));
pc2.on("error", err => console.log(`[pc2] ${err.message}`));

const occupied = { P01: false, P02: false };
let barrierOpen = false;
let closeTimer;

function publishPlace(id) {
  const msg = {
    place: id,
    etat: occupied[id] ? "OCCUPEE" : "LIBRE",
    distance: occupied[id] ? 25 : 120,
    seuil: 50,
  };
  pc1.publish(`parking/spaces/${id}/state`, JSON.stringify(msg), RETAINED);
  console.log(`[pc1] ${id} ${msg.etat}`);
}

function publishBarrier(source) {
  const msg = { etat: barrierOpen ? "OUVERTE" : "FERMEE", source };
  pc2.publish("parking/barrier/state", JSON.stringify(msg), RETAINED);
  console.log(`[pc2] barrier ${msg.etat} (${source})`);
}

pc1.on("connect", () => {
  pc1.publish("parking/devices/pc1/status", "online", RETAINED);
  publishPlace("P01");
  publishPlace("P02");
});

pc2.on("connect", () => {
  pc2.publish("parking/devices/pc2/status", "online", RETAINED);
  publishBarrier("boot");
  pc2.subscribe("parking/barrier/cmd", { qos: 1 });     // commands from the Fog
});

// PC 2 obeys {"action":"OUVRIR","motif":"ENTREE"} / {"action":"FERMER"} and closes by itself after 5 s.
// Edge guard (like the real PC 2): no entry when both spaces are occupied.
pc2.on("message", (topic, payload) => {
  const cmd = JSON.parse(payload.toString());
  const full = occupied.P01 && occupied.P02;
  if (cmd.action === "OUVRIR" && (cmd.motif || "ENTREE") === "ENTREE" && full) {
    barrierOpen = false;
    publishBarrier("refus");
    return;
  }
  barrierOpen = cmd.action === "OUVRIR";
  publishBarrier(cmd.source || "mobile");
  clearTimeout(closeTimer);
  if (barrierOpen) closeTimer = setTimeout(() => { barrierOpen = false; publishBarrier("auto"); }, 5000);
});

// Keyboard
if (process.stdin.isTTY) process.stdin.setRawMode(true);
process.stdin.setEncoding("utf8");
process.stdin.on("data", key => {
  if (key === "1") { occupied.P01 = !occupied.P01; publishPlace("P01"); }
  if (key === "2") { occupied.P02 = !occupied.P02; publishPlace("P02"); }
  if (key === "b") { barrierOpen = !barrierOpen; publishBarrier("sim"); }
  if (key === "\u0003") process.exit();                  // Ctrl+C
});
console.log("keys: 1 / 2 toggle a space · b barrier · Ctrl+C stop");
