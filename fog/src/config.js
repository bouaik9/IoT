// Settings and secrets, read from fog/.env (git-ignored). Template: fog/.env.example.

import fs from "node:fs";

const envPath = new URL("../.env", import.meta.url).pathname;
if (!fs.existsSync(envPath)) {
  console.error("fog/.env is missing.  Run:  cp .env.example .env   (then change the values and run: npm run users)");
  process.exit(1);
}
process.loadEnvFile(envPath);
const env = process.env;

export const config = {
  mqttUrl: env.MQTT_URL || "mqtt://localhost:1883",
  port: Number(env.PORT) || 3000,
  mqttPasswords: {
    pc1: env.MQTT_PASS_PC1,
    pc2: env.MQTT_PASS_PC2,
    fog: env.MQTT_PASS_FOG,
    observer: env.MQTT_PASS_OBSERVER,
    cloud: env.MQTT_PASS_CLOUD,          // Challenge III: the Cloud layer (cloud/server)
  },
  clientToken: env.CLIENT_TOKEN,
  adminToken: env.ADMIN_TOKEN,
  capacite: Number(env.CAPACITE_TOTALE) || 2,
  mosquittoLog: new URL("../" + (env.MOSQUITTO_LOG || "mosquitto/log/mosquitto.log"), import.meta.url).pathname,
};
