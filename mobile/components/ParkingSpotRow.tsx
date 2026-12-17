import { StyleSheet, Text, View } from "react-native";

import type { Place } from "../hooks/useParkingSocket";

// Zone 4 : une ligne de la FlatList, ex. « • P01 - Libre (120.0 cm) » ou « • P01 - Hors ligne »
export default function ParkingSpotRow({ place }: { place: Place }) {
  if (!place.online) {
    return (
      <View style={styles.spotRow}>
        <Text style={[styles.spotText, styles.offline]}>• {place.id} - Hors ligne</Text>
      </View>
    );
  }

  const etat = place.etat === "OCCUPEE" ? "Occupée" : "Libre";
  return (
    <View style={styles.spotRow}>
      <Text style={styles.spotText}>
        • {place.id} - {etat} ({place.distance?.toFixed(1)} cm)
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  spotRow: { paddingVertical: 8 },
  spotText: { fontSize: 14, color: "#334155" },
  offline: { color: "#94A3B8" },
});
