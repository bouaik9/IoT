// Reads the Mosquitto log file while it grows (like "tail -f") and turns the
// security lines into audit entries (spec §17.3):
//   "New client connected from 172.17.0.1:50312 as sp-pc1 (p2, c1, k60, u'pc1')."   → remember sp-pc1 = account pc1
//   "Client sp-pc1 [172.17.0.1:50312] disconnected: not authorised."                  → refused login
//   "Denied PUBLISH from sp-pc1 (d0, q1, r0, m1, 'parking/barrier/cmd', ... (4 bytes))" → refused publication

import fs from "node:fs";
import { audit } from "./audit.js";

const accountOf = {};      // client id → account name, from the "New client connected" lines

// pc1 → PC1, pc2 → PC2, fog → FOG, anything else → INCONNU (unauthorised object)
function sourceOf(account) {
  return { pc1: "PC1", pc2: "PC2", fog: "FOG", cloud: "CLOUD" }[account] || "INCONNU";
}

// Our devices use fixed client ids (sp-pc1, sp-pc2, sp-fog): a refused login can still be named.
function guessAccount(clientId) {
  const m = clientId.match(/^sp-(pc1|pc2|fog)$/);
  return m ? m[1] : null;
}

function handleLine(line) {
  let m = line.match(/New client connected from (\S+) as (\S+) \(.*u'([^']*)'\)/);
  if (m) {
    const [, ip, clientId, account] = m;
    accountOf[clientId] = account;
    // Devices and the Fog already appear through their status topic; trace the others (observer, tools...).
    if (!["pc1", "pc2", "fog"].includes(account))
      audit({ categorie: "CONNEXION", source: sourceOf(account), objet: `client MQTT ${clientId} (${ip})`, typeObjet: "broker",
              message: `connexion au broker avec le compte ${account}` });
    return;
  }

  m = line.match(/Client (\S+) \[(\S+)\] disconnected: not authori[sz]ed/);
  if (m) {
    const [, clientId, ip] = m;
    const account = guessAccount(clientId);
    audit({ categorie: "ERREUR", resultat: "DENIED", source: sourceOf(account), objet: `client MQTT ${clientId} (${ip})`,
            typeObjet: "broker", message: "connexion MQTT refusée : identifiant ou mot de passe invalide" });
    return;
  }

  m = line.match(/Denied PUBLISH from (\S+) \(.*?'([^']*)'/);
  if (m) {
    const [, clientId, topic] = m;
    const account = accountOf[clientId] || "?";
    audit({ categorie: "TENTATIVE", resultat: "DENIED", source: sourceOf(account), objet: topic, typeObjet: "broker",
            message: `publication interdite par l'ACL (compte ${account}, client ${clientId})` });
  }
}

export function watchBrokerLog(file) {
  if (!fs.existsSync(file))
    console.log(`[broker-log] ${file} does not exist yet (broker not started with fog/docker-compose.yml?) — waiting for it`);

  // Start at the end: older lines were already handled by a previous run.
  let position = fs.existsSync(file) ? fs.statSync(file).size : 0;
  let rest = "";

  // Check the file every 500 ms (works with Docker volumes, where fs.watch is unreliable).
  fs.watchFile(file, { interval: 500 }, stat => {
    if (stat.size < position) position = 0;   // file was recreated (broker restarted)
    if (stat.size === position) return;

    // Read only the new bytes
    const buffer = Buffer.alloc(stat.size - position);
    const fd = fs.openSync(file, "r");
    fs.readSync(fd, buffer, 0, buffer.length, position);
    fs.closeSync(fd);
    position = stat.size;

    const lines = (rest + buffer.toString("utf8")).split("\n");
    rest = lines.pop();                       // the last piece may be an unfinished line
    lines.forEach(handleLine);
  });
  console.log(`[broker-log] reading ${file}`);
}
