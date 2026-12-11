import { StyleSheet, Text, View } from "react-native";

import type { ParkingSpot } from "../data/parking";

// Zone 4 : une ligne de la FlatList
export default function ParkingSpotRow({ spot }: { spot: ParkingSpot }) {
  return (
    <View style={styles.spotRow}>
      <Text style={styles.spotText}>
        • {spot.id} - {spot.state} ({spot.distance})
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  spotRow: { paddingVertical: 8 },
  spotText: { fontSize: 14, color: "#334155" },
});
