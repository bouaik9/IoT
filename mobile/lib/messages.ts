// Readable messages for the user (spec §18.3): the Fog answers with a code,
// the app shows a sentence.

export type Ack = { ok: boolean; code?: string; error?: string };

export function ackMessage(ack: Ack, label: string) {
  if (ack.ok) return `${label} : effectué ✓`;
  switch (ack.code) {
    case "FULL":
      return "Parking complet : entrée refusée. La sortie reste possible.";
    case "RATE_LIMITED":
      return "Trop de demandes : patientez 3 s.";
    case "DENIED":
      return "Action réservée à l'administrateur.";
    case "OFFLINE":
      return "La barrière (PC 2) est hors ligne.";
    case "TIMEOUT":
      return "La barrière n'a pas répondu.";
    case "INVALID":
      return "Commande invalide.";
    case "DISCONNECTED":
      return "Commande annulée : connexion perdue.";
    default:
      return `Refusé : ${ack.error ?? "erreur inconnue"}`;
  }
}

export type ConnectionStatus = "connecting" | "live" | "lost" | "denied" | "no-token";

export function connectionMessage(status: ConnectionStatus) {
  switch (status) {
    case "connecting":
      return "Connexion au serveur Fog…";
    case "live":
      return "En direct";
    case "lost":
      return "Serveur Fog injoignable — nouvelle tentative dans 2 s";
    case "denied":
      return "Accès refusé : jeton invalide (vérifiez mobile/.env)";
    case "no-token":
      return "Jeton manquant : copiez .env.example en .env (EXPO_PUBLIC_FOG_TOKEN)";
  }
}
