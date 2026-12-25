// Reliable ingestion (Challenge III §A): Fog → broker → here → MongoDB.
//
//   parking/history  {"id":"ev-12","ts":"…","kind":"place","subject":"P01","value":"OCCUPEE","source":"PC1","distance":23.4,"global":{…}}
//   parking/audit    {"id":"au-34","ts":"…","categorie":"TENTATIVE","resultat":"DENIED","source":"MOBILE","objet":"…","message":"…"}
//
// Why nothing is lost:
//   1. persistent MQTT session (fixed clientId, clean: false, QoS 1): while this server is
//      stopped, the broker keeps the messages for it and delivers them when it comes back;
//   2. a message is acknowledged to the broker only AFTER MongoDB has saved it (handleMessage
//      below). If MongoDB is down we keep retrying, and an unacknowledged message is
//      delivered again after a reconnection;
//   3. the React dashboard only reads through the API: restarting it never touches this.

import mqtt from "mqtt";
import { Event, Audit, saveOnce } from "./db.js";

const sleep = ms => new Promise(r => setTimeout(r, ms));
export const ingestStatus = { mqtt: "connecting", received: 0, lastAt: null };

function toEvent(m) {
  return { _id: m.id, ts: new Date(m.ts), kind: m.kind, subject: m.subject, value: m.value,
           source: m.source, distance: m.distance, global: m.global };
}

function toAudit(m) {
  return { _id: m.id, ts: new Date(m.ts), categorie: m.categorie, resultat: m.resultat || "",
           source: m.source, objet: m.objet, typeObjet: m.typeObjet, message: m.message };
}

export function startIngest(url, password) {
  const client = mqtt.connect(url, {
    clientId: "sp-cloud",           // fixed id + clean:false = the broker remembers us
    clean: false,
    username: "cloud",
    password,
    reconnectPeriod: 2000,
  });

  // Called by MQTT.js for every message; the PUBACK is sent only when done() is called.
  client.handleMessage = async (packet, done) => {
    let msg;
    try { msg = JSON.parse(packet.payload.toString()); } catch { msg = null; }
    if (!msg || typeof msg.id !== "string" || !msg.ts) {
      console.log(`[ingest] ignored invalid message on ${packet.topic}`);
      return done();                // nothing to retry
    }
    const [Model, doc] = packet.topic === "parking/audit" ? [Audit, toAudit(msg)] : [Event, toEvent(msg)];
    for (let attempt = 1; ; attempt++) {
      try {
        await saveOnce(Model, doc);
        break;
      } catch (err) {
        if (attempt === 1) console.log(`[ingest] MongoDB unavailable (${err.message}) — retrying every 2 s`);
        await sleep(2000);
      }
    }
    ingestStatus.received++;
    ingestStatus.lastAt = new Date().toISOString();
    done();                          // now the broker may forget the message
  };

  client.on("connect", ack => {
    ingestStatus.mqtt = "connected";
    console.log(`[ingest] connected to ${url} as cloud (session ${ack.sessionPresent ? "resumed: queued messages follow" : "new"})`);
    if (!ack.sessionPresent) client.subscribe(["parking/history", "parking/audit"], { qos: 1 });
  });
  client.on("offline", () => { ingestStatus.mqtt = "offline"; });
  client.on("error", err => {
    ingestStatus.mqtt = "error";
    console.log(`[ingest] ${err.message}${/not authori/i.test(err.message) ? " — check MQTT_PASS_CLOUD (cloud/.env = fog/.env) and run npm run users in fog/" : ""}`);
  });
  return client;
}
