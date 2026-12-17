import { StyleSheet, Text, View } from "react-native";

import type { AuditEntry } from "../hooks/useParkingSocket";

const COLORS: Record<string, string> = {
  CONNEXION: "#16A34A",
  COUPURE: "#F59E0B",
  TENTATIVE: "#0066FF",
  ERREUR: "#DC2626",
};

// Une ligne du journal d'audit global (écran admin) :
//   17:42:05  TENTATIVE  DENIED  PC1 · parking/barrier/cmd
//   publication interdite par l'ACL (compte pc1)
export default function AuditRow({ entry }: { entry: AuditEntry }) {
  const time = new Date(entry.ts).toLocaleTimeString("fr-FR");
  return (
    <View style={styles.row}>
      <View style={styles.line}>
        <Text style={styles.time}>{time}</Text>
        <Text style={[styles.badge, { color: COLORS[entry.categorie] ?? "#334155" }]}>{entry.categorie}</Text>
        {entry.resultat !== "" && <Text style={styles.resultat}>{entry.resultat}</Text>}
        <Text style={styles.source} numberOfLines={1}>
          {entry.source} · {entry.objet}
        </Text>
      </View>
      <Text style={styles.message}>{entry.message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: "#F1F5F9", gap: 2 },
  line: { flexDirection: "row", alignItems: "center", gap: 6 },
  time: { fontSize: 11, color: "#94A3B8", fontVariant: ["tabular-nums"] },
  badge: { fontSize: 11, fontWeight: "bold" },
  resultat: { fontSize: 11, fontWeight: "600", color: "#0C2B58" },
  source: { fontSize: 11, color: "#64748B", flexShrink: 1 },
  message: { fontSize: 13, color: "#334155" },
});
