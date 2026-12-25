// MQTT side of the Fog server: listens to the devices, checks their data, updates
// the state and the audit log. Also sends the barrier commands (SP-26, SP-44).
//
// Challenge II: the Fog logs in with its own account (spec §15.1) and has its own
// Last Will, so a Fog crash is visible on the broker (spec §16.4).

import mqtt from "mqtt";
import { updatePlace, updateBarrier, updateDevice, getState } from "./state.js";
import { logEvent } from "./db.js";
import { audit } from "./audit.js";
import { checkPlaceMessage, checkBarrierMessage, checkDeviceLog, BOUNCE_MS } from "./rules.js";

const FOG_STATUS = "parking/devices/fog/status";
const DEVICE = {
  pc1: { source: "PC1", objet: "ESP32 PC1", typeObjet: "capteur" },
  pc2: { source: "PC2", objet: "ESP32 PC2", typeObjet: "actionneur" },
};

let client;
let brokerDown = false;
const lastChange = {};               // space id → time of its last state change (bounce check)
let waitingForBarrier = [];          // commands waiting for PC 2's confirmation

export function startMqtt(url, password) {
  client = mqtt.connect(url, {
    clientId: "sp-fog",
    username: "fog",
    password,
    will: { topic: FOG_STATUS, payload: "offline", qos: 1, retain: true },
  });                                // reconnects automatically if the broker restarts

  client.on("connect", () => {
    console.log(`[mqtt] connected to ${url} as fog`);
    client.publish(FOG_STATUS, "online", { qos: 1, retain: true });
    client.subscribe(
      ["parking/spaces/+/state", "parking/barrier/state", "parking/devices/+/status", "parking/logs/+"],
      { qos: 1 }
    );
    if (brokerDown) {
      brokerDown = false;
      audit({ categorie: "CONNEXION", source: "FOG", objet: "mosquitto", typeObjet: "broker", message: "broker de nouveau joignable" });
    }
  });

  // Broker lost (stopped, network cut...) — traced once, not at every retry.
  client.on("offline", () => {
    if (brokerDown) return;
    brokerDown = true;
    audit({ categorie: "ERREUR", source: "FOG", objet: "mosquitto", typeObjet: "broker", message: "broker MQTT indisponible" });
  });

  client.on("error", err => {
    console.log(`[mqtt] ${err.message}`);
    if (/not authori[sz]ed|bad user/i.test(err.message))
      audit({ categorie: "ERREUR", resultat: "DENIED", source: "FOG", objet: "mosquitto", typeObjet: "broker",
              message: "le Fog est refusé par le broker : vérifiez MQTT_PASS_FOG et npm run users" });
  });

  client.on("message", (topic, payload, packet) => {
    const text = payload.toString();
    const parts = topic.split("/");  // "parking/spaces/P01/state" → ["parking", "spaces", "P01", "state"]
    let msg = null;
    if (parts[1] !== "devices") {
      try { msg = JSON.parse(text); } catch { /* checked below */ }
    }

    if (parts[1] === "spaces") onPlace(parts[2], msg, text, topic);
    else if (parts[1] === "barrier") onBarrier(msg, text, topic, packet.retain);
    else if (parts[1] === "devices") onDevice(parts[2], text, packet.retain, topic);
    else if (parts[1] === "logs") onDeviceLog(parts[2], msg, text);
  });

  return client;
}

// ---------- Spaces: bounds, coherence, bounce (spec §16.3) ----------
function onPlace(id, msg, text, topic) {
  const objet = `HC-SR04 ${id}`;
  const problem = checkPlaceMessage(id, msg);
  if (problem) {
    audit({ categorie: "TENTATIVE", resultat: "ANOMALIE", source: "PC1", objet, typeObjet: "capteur",
            message: `donnée rejetée — ${problem} (${text})` });
    return;                          // the state is NOT changed
  }

  const before = getState().places.find(p => p.id === id);
  if (!updatePlace(id, msg)) return;
  logEvent(topic, id, msg.etat);

  // Bounce: two real changes (LIBRE ⇄ OCCUPEE) of the same space within 1 s.
  if (!before || !before.etat) return;     // first value received: not a change
  const now = Date.now();
  if (lastChange[id] && now - lastChange[id] < BOUNCE_MS)
    audit({ categorie: "TENTATIVE", resultat: "ANOMALIE", source: "PC1", objet, typeObjet: "capteur",
            message: `rebond : ${id} a changé 2 fois en ${now - lastChange[id]} ms` });
  lastChange[id] = now;
}

// ---------- Barrier state: also confirms the waiting commands ----------
function onBarrier(msg, text, topic, retained) {
  const problem = checkBarrierMessage(msg);
  if (problem) {
    audit({ categorie: "TENTATIVE", resultat: "ANOMALIE", source: "PC2", objet: "servo barriere", typeObjet: "actionneur",
            message: `donnée rejetée — ${problem} (${text})` });
    return;
  }
  if (updateBarrier(msg)) logEvent(topic, "barrier", msg.etat);

  if (!retained) {                   // a fresh message from PC 2 = the answer to our command
    waitingForBarrier.forEach(w => w.done(msg));
    waitingForBarrier = [];
  }
}

// ---------- Devices: online / offline (Last Will) ----------
function onDevice(name, status, retained, topic) {
  const previous = getState().devices[name];
  if (!updateDevice(name, status)) return;
  logEvent(topic, name, status);

  const d = DEVICE[name];
  if (!d) return;
  const note = retained ? " (état retenu, reçu au démarrage du Fog)" : "";
  if (status === "online")
    audit({ categorie: "CONNEXION", source: d.source, objet: d.objet, typeObjet: d.typeObjet,
            message: (previous === "offline" ? "reconnexion" : "en ligne") + note });
  else if (status === "offline")
    audit({ categorie: "COUPURE", source: d.source, objet: d.objet, typeObjet: d.typeObjet,
            message: "chute brutale : Last Will publié par le broker" + note });
}

// ---------- Local logs sent by the ESP32s (spec §15.3) ----------
function onDeviceLog(name, msg, text) {
  const d = DEVICE[name];
  if (!d) return;
  const problem = checkDeviceLog(msg);
  if (problem) {
    audit({ categorie: "TENTATIVE", resultat: "ANOMALIE", source: d.source, objet: d.objet, typeObjet: d.typeObjet,
            message: `journal rejeté — ${problem} (${text})` });
    return;
  }
  const age = Number(msg.age) || 0;  // the event happened "age" ms before it was sent
  audit({
    ts: new Date(Date.now() - age).toISOString(),
    categorie: msg.categorie,
    resultat: msg.resultat || "",
    source: d.source,
    objet: msg.objet ? `${msg.objet}` : d.objet,
    typeObjet: msg.typeObjet || d.typeObjet,
    message: msg.message + (age > 2000 ? ` (signalé ${Math.round(age / 1000)} s plus tard)` : ""),
  });
}

// ---------- Barrier command (QoS 1, NEVER retained, spec §6) ----------
// Resolves with PC 2's barrier state, or with null after timeoutMs (no answer).
export function sendBarrierCommand(command, timeoutMs = 3000) {
  return new Promise(resolve => {
    const waiter = {
      done: state => { clearTimeout(waiter.timer); resolve(state); },
      timer: setTimeout(() => {
        waitingForBarrier = waitingForBarrier.filter(w => w !== waiter);
        resolve(null);
      }, timeoutMs),
    };
    waitingForBarrier.push(waiter);

    const text = JSON.stringify(command);
    client.publish("parking/barrier/cmd", text, { qos: 1, retain: false });
    console.log(`[mqtt] command ${text}`);
  });
}

// ---------- Challenge III: history and audit for the Cloud layer ----------
// QoS 1, not retained. While the broker is unreachable MQTT.js keeps them in memory and
// sends them on reconnection; the broker keeps them for the Cloud while it is stopped
// (persistent session on the Cloud side).
export function publishToCloud(topic, data) {
  if (client) client.publish(topic, JSON.stringify(data), { qos: 1, retain: false });
}

// Clean stop: say goodbye ourselves (the Last Will is only for crashes).
export function stopMqtt(done) {
  client.publish(FOG_STATUS, "offline", { qos: 1, retain: true }, () => client.end(false, done));
}
