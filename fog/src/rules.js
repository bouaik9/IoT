// Challenge II security rules, all in one place (spec §16.2, §16.3).
// Each check returns null when everything is fine, or the reason of the refusal.

export const SEUIL_CM = 50;              // same threshold as PC 1 (Edge decision)
export const KNOWN_PLACES = ["P01", "P02"];
export const RATE_LIMIT_MS = 3000;       // anti-burst: 1 barrier command every 3 s per connection
export const BOUNCE_MS = 1000;           // a space that changes again within 1 s is suspicious

// ---------- Device data ("false data", spec §16.3) ----------

// parking/spaces/<id>/state  {"place":"P01","etat":"OCCUPEE","distance":23.4,"seuil":50}
export function checkPlaceMessage(id, msg) {
  if (!KNOWN_PLACES.includes(id)) return `place inconnue : ${id}`;
  if (!msg || !["LIBRE", "OCCUPEE"].includes(msg.etat)) return `état invalide : ${msg && msg.etat}`;
  if (typeof msg.distance !== "number") return "distance absente ou non numérique";

  const noEcho = msg.distance === 999;                    // PC 1 sends 999 when there is no echo
  if (!noEcho && (msg.distance < 2 || msg.distance > 400))
    return `distance hors bornes : ${msg.distance} cm (HC-SR04 : 2 à 400 cm)`;

  // We use OUR threshold, not the one in the message (a spoofer could send "seuil": 500).
  const shouldBeOccupied = !noEcho && msg.distance <= SEUIL_CM;
  if ((msg.etat === "OCCUPEE") !== shouldBeOccupied)
    return `état incohérent : ${msg.etat} avec ${msg.distance} cm (seuil ${SEUIL_CM} cm)`;

  return null;
}

// parking/barrier/state  {"etat":"OUVERTE","source":"mobile"}
export function checkBarrierMessage(msg) {
  if (!msg || !["OUVERTE", "FERMEE"].includes(msg.etat)) return `état de barrière invalide : ${msg && msg.etat}`;
  return null;
}

// parking/logs/pc1  {"categorie":"COUPURE","resultat":"","objet":"mqtt","typeObjet":"capteur","message":"...","age":3100}
export function checkDeviceLog(msg) {
  if (!msg || !["CONNEXION", "COUPURE", "TENTATIVE", "ERREUR"].includes(msg.categorie)) return "catégorie invalide";
  if (typeof msg.message !== "string") return "message absent";
  return null;
}

// ---------- Barrier command (spec §16.2, checks 1 to 4) ----------
// {"type":"command","target":"barrier","action":"OUVRIR","motif":"ENTREE","reqId":"a1b2"}
//   role       "client" | "admin"
//   lastAt     time of the previous command on this connection (anti-burst)
//   occupees   number of occupied spaces right now
//   capacite   CAPACITE_TOTALE
// Returns null, or { code, resultat, message } for the ack and the audit.
export function checkCommand(msg, { role, lastAt, occupees, capacite }) {
  // 1. well formed
  if (!["OUVRIR", "FERMER"].includes(msg.action) || !["ENTREE", "SORTIE", "URGENCE"].includes(msg.motif || "ENTREE"))
    return { code: "INVALID", resultat: "ANOMALIE", message: `commande invalide : ${msg.action} / ${msg.motif}` };

  const motif = msg.motif || "ENTREE";

  // 2. role: emergency opening and closing are reserved to the admin
  if (role !== "admin" && (motif === "URGENCE" || msg.action === "FERMER"))
    return { code: "DENIED", resultat: "DENIED",
             message: msg.action === "FERMER" ? "fermeture réservée à l'admin" : "ouverture d'urgence réservée à l'admin" };

  // 3. anti-burst
  if (lastAt && Date.now() - lastAt < RATE_LIMIT_MS)
    return { code: "RATE_LIMITED", resultat: "RATE_LIMITED", message: `rafale : 2 commandes en moins de ${RATE_LIMIT_MS / 1000} s` };

  // 4. capacity lock: no ENTRY when the parking is full (exit and emergency always allowed)
  if (msg.action === "OUVRIR" && motif === "ENTREE" && occupees >= capacite)
    return { code: "FULL", resultat: "DENIED", message: `parking complet (${occupees}/${capacite}) : entrée refusée` };

  return null;
}
