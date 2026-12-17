import { StyleSheet, Text, View } from "react-native";

import type { ParkingState } from "../hooks/useParkingSocket";
import { connectionMessage, type ConnectionStatus } from "../lib/messages";

const DOT: Record<ConnectionStatus, string> = {
  live: "#16A34A",
  connecting: "#F59E0B",
  lost: "#F59E0B",
  denied: "#DC2626",
  "no-token": "#DC2626",
};

// SP-28 — Zone d'état (entre les statistiques et la liste) :
//   ● En direct            Barrière : FERMÉE      Parking : NON COMPLET
// Challenge II : le voyant affiche un message lisible quand la connexion est perdue ou refusée.
export default function StatusPanel({ state, status }: { state: ParkingState | null; status: ConnectionStatus }) {
  const barriere = !state?.barrier ? "—" : state.barrier.etat === "OUVERTE" ? "OUVERTE" : "FERMÉE";
  const parking = !state ? "—" : state.global.complet ? "COMPLET" : "NON COMPLET";

  return (
    <View style={styles.panel}>
      <View style={styles.connection}>
        <View style={[styles.dot, { backgroundColor: DOT[status] }]} />
        <Text style={[styles.connectionText, status !== "live" && styles.problem]}>{connectionMessage(status)}</Text>
      </View>
      <Text style={styles.text}>
        Barrière : <Text style={barriere === "OUVERTE" ? styles.open : styles.value}>{barriere}</Text>
      </Text>
      <Text style={styles.text}>
        Parking : <Text style={state?.global.complet ? styles.full : styles.value}>{parking}</Text>
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    paddingVertical: 10,
    paddingHorizontal: 14,
    gap: 4,
  },
  connection: { flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  connectionText: { fontSize: 12, color: "#64748B", flexShrink: 1 },
  problem: { color: "#B45309" },
  text: { fontSize: 14, color: "#334155" },
  value: { fontWeight: "bold", color: "#0C2B58" },
  open: { fontWeight: "bold", color: "#16A34A" },
  full: { fontWeight: "bold", color: "#DC2626" },
});
