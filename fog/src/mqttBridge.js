// MQTT side of the Fog server: listens to the devices and updates the state.
// Also sends the barrier commands coming from the phone (SP-26).

import mqtt from "mqtt";
import { updatePlace, updateBarrier, updateDevice } from "./state.js";
import { logEvent } from "./db.js";

let client;

export function startMqtt(url) {
  client = mqtt.connect(url);             // reconnects automatically if the broker restarts

  client.on("connect", () => {
    console.log(`[mqtt] connected to ${url}`);
    client.subscribe(
      ["parking/spaces/+/state", "parking/barrier/state", "parking/devices/+/status"],
      { qos: 1 }
    );
  });

  client.on("message", (topic, payload) => {
    const text = payload.toString();
    const parts = topic.split("/");       // "parking/spaces/P01/state" → ["parking", "spaces", "P01", "state"]

    try {
      if (parts[1] === "spaces") {
        const msg = JSON.parse(text);
        if (updatePlace(parts[2], msg)) logEvent(topic, parts[2], msg.etat);
      } else if (parts[1] === "barrier") {
        const msg = JSON.parse(text);
        if (updateBarrier(msg)) logEvent(topic, "barrier", msg.etat);
      } else if (parts[1] === "devices") {
        if (updateDevice(parts[2], text)) logEvent(topic, parts[2], text);
      }
    } catch {
      console.log(`[mqtt] ignored invalid message on ${topic}: ${text}`);
    }
  });

  client.on("error", err => console.log(`[mqtt] ${err.message}`));

  return client;
}

// parking/barrier/cmd — QoS 1, NEVER retained (a retained OUVRIR would reopen the barrier
// every time PC 2 reconnects, spec §6).
export function sendBarrierCommand(action, source, reqId, done) {
  const msg = JSON.stringify({ action, source, reqId });
  client.publish("parking/barrier/cmd", msg, { qos: 1, retain: false }, err => done && done(err));
  console.log(`[mqtt] command ${msg}`);
}
