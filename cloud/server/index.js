// Smart Parking — Cloud layer (Challenge III): MERN "local Cloud".
//   MQTT (parking/history, parking/audit, sent by the Fog) → MongoDB → REST API → React dashboard + chatbot
//
// Run:  docker compose -f cloud/docker-compose.yml up -d   (MongoDB)
//       cd cloud/server && npm start                        (this server, http://localhost:4100)

import { config } from "./config.js";
import { connectMongo } from "./db.js";
import { startIngest } from "./ingest.js";
import { createApi } from "./api.js";

// MongoDB first: messages are acknowledged only once saved, so the ingestion waits for it.
for (;;) {
  try { await connectMongo(config.mongoUrl); break; }
  catch (err) {
    console.log(`[mongo] ${err.message} — is MongoDB running? (docker compose -f cloud/docker-compose.yml up -d) — retrying in 3 s`);
    await new Promise(r => setTimeout(r, 3000));
  }
}

startIngest(config.mqttUrl, config.mqttPassword);

// API on this laptop only (127.0.0.1): the dashboard shows the audit, which is admin data.
createApi().listen(config.port, "127.0.0.1", () =>
  console.log(`[api] dashboard API on http://localhost:${config.port}/api  (dashboard: cd cloud/client && npm run dev)`));
