// Global audit log (spec §17). Every part of the Fog calls audit({...}):
//   1. saved in SQLite (table audit)      → persisted, readable by the admin
//   2. printed on the console              → local trace of the Fog
//   3. pushed live to the admin apps       → onAudit(fn)
//
// categorie: CONNEXION | COUPURE | TENTATIVE | ERREUR
// resultat:  OK | DENIED | RATE_LIMITED | ANOMALIE | ""   (empty for connections, outages, errors)
// source:    PC1 | PC2 | FOG | MOBILE | INCONNU

import { saveAudit } from "./db.js";

const listeners = [];

export function onAudit(fn) {
  listeners.push(fn);
}

export function audit({ categorie, resultat = "", source, objet, typeObjet, message, ts }) {
  const entry = saveAudit({
    ts: ts || new Date().toISOString(),
    categorie, resultat, source, objet, typeObjet, message,
  });
  console.log(`[audit] ${categorie.padEnd(9)} ${(resultat || "").padEnd(12)} ${source.padEnd(7)} ${objet} — ${message}`);
  listeners.forEach(fn => fn(entry));
  return entry;
}
