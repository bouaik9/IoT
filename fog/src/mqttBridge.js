// MQTT side of the Fog server: listens to the devices and updates the state.

import mqtt from "mqtt";
import { updatePlace, updateBarrier, updateDevice } from "./state.js";

export function startMqtt(url) {
  const client = mqtt.connect(url);       // reconnects automatically if the broker restarts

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
      if (parts[1] === "spaces") updatePlace(parts[2], JSON.parse(text));
      else if (parts[1] === "barrier") updateBarrier(JSON.parse(text));
      else if (parts[1] === "devices") updateDevice(parts[2], text);
    } catch {
      console.log(`[mqtt] ignored invalid message on ${topic}: ${text}`);
    }
  });

  client.on("error", err => console.log(`[mqtt] ${err.message}`));

  return client;
}
