import { StyleSheet, Text, View } from "react-native";

import type { ParkingState } from "../hooks/useParkingSocket";

// SP-28 — Nouvelle zone d'état (entre les statistiques et la liste) :
//   ● En direct            Barrière : FERMÉE      Parking : NON COMPLET
export default function StatusPanel({ state, connected }: { state: ParkingState | null; connected: boolean }) {
  const barriere = !state?.barrier ? "—" : state.barrier.etat === "OUVERTE" ? "OUVERTE" : "FERMÉE";
  const parking = !state ? "—" : state.global.complet ? "COMPLET" : "NON COMPLET";

  return (
    <View style={styles.panel}>
      <View style={styles.connection}>
        <View style={[styles.dot, { backgroundColor: connected ? "#16A34A" : "#F59E0B" }]} />
        <Text style={styles.connectionText}>{connected ? "En direct" : "Reconnexion…"}</Text>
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
  connectionText: { fontSize: 12, color: "#64748B" },
  text: { fontSize: 14, color: "#334155" },
  value: { fontWeight: "bold", color: "#0C2B58" },
  open: { fontWeight: "bold", color: "#16A34A" },
  full: { fontWeight: "bold", color: "#DC2626" },
});
