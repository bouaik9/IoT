// npm run users — writes mosquitto/passwd from the passwords in fog/.env (spec §15.1).
//
// Mosquitto never stores a password, only a hash: "$7$" = PBKDF2-SHA512, then the
// number of iterations, a random salt and the hash, all in base64. This is the same
// format as the "mosquitto_passwd" tool, so no Mosquitto install is needed here.
// Restart the broker afterwards: docker compose restart

import crypto from "node:crypto";
import fs from "node:fs";
import { config } from "../src/config.js";

const lines = [];
for (const [user, password] of Object.entries(config.mqttPasswords)) {
  if (!password || password.startsWith("change-me")) {
    console.error(`Set a real password for ${user} in fog/.env first.`);
    process.exit(1);
  }
  const iterations = 101;
  const salt = crypto.randomBytes(12);
  const hash = crypto.pbkdf2Sync(password, salt, iterations, 64, "sha512");
  lines.push(`${user}:$7$${iterations}$${salt.toString("base64")}$${hash.toString("base64")}`);
}

const dir = new URL("../mosquitto/", import.meta.url);
fs.writeFileSync(new URL("passwd", dir), lines.join("\n") + "\n", { mode: 0o600 });
fs.mkdirSync(new URL("log/", dir), { recursive: true });
console.log(`mosquitto/passwd written for: ${Object.keys(config.mqttPasswords).join(", ")}`);
console.log("Now (re)start the broker:  docker compose up -d --force-recreate");
