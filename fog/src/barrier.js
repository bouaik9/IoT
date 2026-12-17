// Barrier command pipeline, shared by the WebSocket (phone) and the REST API (spec §16.2).
//   checks 1-4 (rules.js) → PC 2 online? → publish → wait for PC 2 (3 s) → ack
// Every outcome is written in the audit log.

import { getState } from "./state.js";
import { audit } from "./audit.js";
import { checkCommand } from "./rules.js";
import { sendBarrierCommand } from "./mqttBridge.js";
import { config } from "./config.js";

// who = { role: "client"|"admin", objet: "app 192.168.1.30 (client)", source: "MOBILE", lastAt }
// Returns the ack: { ok: true } or { ok: false, code, error }
export async function handleBarrierCommand(msg, who) {
  const motif = msg.motif || "ENTREE";
  const what = `${msg.action} ${motif}`;
  const base = { source: who.source, objet: who.objet, typeObjet: "client mobile" };
  const state = getState();

  const refused = checkCommand(msg, { role: who.role, lastAt: who.lastAt, occupees: state.global.occupees, capacite: config.capacite });
  if (!refused || refused.code !== "INVALID") who.lastAt = Date.now();   // every real attempt counts for the anti-burst
  if (refused) {
    audit({ ...base, categorie: "TENTATIVE", resultat: refused.resultat, message: `${what} refusé — ${refused.message}` });
    return { ok: false, code: refused.code, error: refused.message };
  }

  // 5. PC 2 must be online
  if (state.devices.pc2 !== "online") {
    audit({ ...base, categorie: "ERREUR", source: "FOG", objet: "servo barriere", typeObjet: "actionneur",
            message: `${what} demandé par ${who.objet} : PC 2 hors ligne` });
    return { ok: false, code: "OFFLINE", error: "PC 2 hors ligne" };
  }

  // 6. publish and wait for PC 2's confirmation
  const source = who.role === "admin" ? "admin" : who.source === "API" ? "api" : "mobile";
  const answer = await sendBarrierCommand({ action: msg.action, motif, source, reqId: msg.reqId });

  if (!answer) {
    audit({ ...base, categorie: "ERREUR", source: "FOG", objet: "servo barriere", typeObjet: "actionneur",
            message: `${what} : PC 2 n'a pas répondu en 3 s (timeout)` });
    return { ok: false, code: "TIMEOUT", error: "pas de réponse de la barrière" };
  }
  if (msg.action === "OUVRIR" && answer.etat !== "OUVERTE") {
    audit({ ...base, categorie: "TENTATIVE", resultat: "DENIED", message: `${what} refusé par PC 2 (garde Edge : parking complet)` });
    return { ok: false, code: "FULL", error: "refusé par la barrière : parking complet" };
  }

  audit({ ...base, categorie: "TENTATIVE", resultat: "OK", message: `${what} exécuté — barrière ${answer.etat}` });
  return { ok: true };
}
