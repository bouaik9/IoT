// Fake PC 1 + PC 2, to try the Fog server without the ESP32s.
// They publish exactly what the real firmware will publish (spec §6).
//
//   npm run simulate
//   keys:  1 = toggle P01   2 = toggle P02   b = open/close barrier
//          Ctrl+C = stop without saying goodbye → the broker publishes the Last Will "offline"

import mqtt from "mqtt";

const URL = process.env.MQTT_URL || "mqtt://localhost:1883";
const RETAINED = { qos: 1, retain: true };

// One MQTT client per device, each with its own Last Will.
const pc1 = mqtt.connect(URL, { will: { topic: "parking/devices/pc1/status", payload: "offline", ...RETAINED } });
const pc2 = mqtt.connect(URL, { will: { topic: "parking/devices/pc2/status", payload: "offline", ...RETAINED } });

const occupied = { P01: false, P02: false };
let barrierOpen = false;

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
  console.log(`[pc2] barrier ${msg.etat}`);
}

pc1.on("connect", () => {
  pc1.publish("parking/devices/pc1/status", "online", RETAINED);
  publishPlace("P01");
  publishPlace("P02");
});

pc2.on("connect", () => {
  pc2.publish("parking/devices/pc2/status", "online", RETAINED);
  publishBarrier("boot");
  pc2.subscribe("parking/barrier/cmd", { qos: 1 });     // commands from the Fog (SP-26)
});

// PC 2 obeys {"action":"OUVRIR"} / {"action":"FERMER"} and closes by itself after 5 s.
pc2.on("message", (topic, payload) => {
  const cmd = JSON.parse(payload.toString());
  barrierOpen = cmd.action === "OUVRIR";
  publishBarrier(cmd.source || "mobile");
  if (barrierOpen) setTimeout(() => { barrierOpen = false; publishBarrier("auto"); }, 5000);
});

// Keyboard
process.stdin.setRawMode(true);
process.stdin.setEncoding("utf8");
process.stdin.on("data", key => {
  if (key === "1") { occupied.P01 = !occupied.P01; publishPlace("P01"); }
  if (key === "2") { occupied.P02 = !occupied.P02; publishPlace("P02"); }
  if (key === "b") { barrierOpen = !barrierOpen; publishBarrier("sim"); }
  if (key === "\u0003") process.exit();                  // Ctrl+C
});
console.log("keys: 1 / 2 toggle a space · b barrier · Ctrl+C stop");
