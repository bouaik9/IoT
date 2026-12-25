// Settings of the Cloud layer, read from cloud/.env (git-ignored). Template: cloud/.env.example.

import fs from "node:fs";

const envPath = new URL("../.env", import.meta.url).pathname;
if (!fs.existsSync(envPath)) {
  console.error("cloud/.env is missing.  Run:  cp cloud/.env.example cloud/.env   (MQTT_PASS_CLOUD = the one in fog/.env)");
  process.exit(1);
}
process.loadEnvFile(envPath);
const env = process.env;

export const config = {
  mongoUrl: env.MONGO_URL || "mongodb://localhost:27017/smartparking",
  mqttUrl: env.MQTT_URL || "mqtt://localhost:1883",
  mqttPassword: env.MQTT_PASS_CLOUD,
  port: Number(env.PORT) || 4100,
};
