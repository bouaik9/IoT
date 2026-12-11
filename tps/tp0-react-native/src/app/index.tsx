import { useState } from "react";
import { Alert, FlatList, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import ParkingSpotRow from "../../components/ParkingSpotRow";
import StatCard from "../../components/StatCard";
import { PARKING_DATA, type ParkingSpot } from "../../data/parking";

export default function Index() {
  const [spots, setSpots] = useState<ParkingSpot[]>(PARKING_DATA);
  const [query, setQuery] = useState("");

  // Statistiques calculées à partir des données (Zone 3)
  const total = spots.length;
  const libres = spots.filter((s) => s.state === "Libre").length;
  const occupees = total - libres;

  // Filtre par identifiant (Zone 2 → Zone 4)
  const q = query.trim().toUpperCase();
  const visibles = q ? spots.filter((s) => s.id.toUpperCase().includes(q)) : spots;

  const simulerChangementP01 = () => {
    setSpots((prev) =>
      prev.map((s) => (s.id === "P01" ? { ...s, state: s.state === "Libre" ? "Occupée" : "Libre" } : s)),
    );
    Alert.alert("Smart Parking", "Statut P01 modifié");
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.mainContainer}>
        {/* Zone 1 : En-tête */}
        <View style={styles.headerZone}>
          <Text style={styles.headerText}>Smart Parking</Text>
          <Text style={styles.subtitle}>Campus FSTE · Places à proximité</Text>
        </View>

        {/* Zone 2 : Recherche */}
        <TextInput
          style={styles.searchInput}
          placeholder="Rechercher une place (ex. P01)..."
          placeholderTextColor="#94A3B8"
          value={query}
          onChangeText={setQuery}
          autoCapitalize="characters"
          autoCorrect={false}
        />

        {/* Zone 3 : Statistiques */}
        <View style={styles.statsZone}>
          <StatCard label="Total" value={total} backgroundColor="#EBF3FF" />
          <StatCard label="Libres" value={libres} backgroundColor="#E6F8F0" />
          <StatCard label="Occupées" value={occupees} backgroundColor="#FEE2E2" />
        </View>

        {/* Zone 4 : Liste des places (flex: 1 → occupe l'espace restant et défile) */}
        <View style={styles.listZone}>
          <Text style={styles.listTitle}>Places proches de vous</Text>
          <FlatList
            data={visibles}
            keyExtractor={(item) => item.id}
            renderItem={({ item }) => <ParkingSpotRow spot={item} />}
            ListEmptyComponent={<Text style={styles.empty}>Aucune place trouvée</Text>}
          />
        </View>

        {/* Zone 5 : Actions (ancrée en bas) */}
        <View style={styles.actionsZone}>
          <Pressable
            style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
            onPress={() => Alert.alert("Smart Parking", "Ouverture de la carte...")}
          >
            <Text style={styles.primaryButtonText}>Voir sur la carte</Text>
          </Pressable>
          <Pressable
            style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
            onPress={simulerChangementP01}
          >
            <Text style={styles.secondaryButtonText}>Simuler changement statut P01</Text>
          </Pressable>
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: "#F8FBFF" },
  mainContainer: { flex: 1, padding: 16, gap: 14 },

  // Zone 1
  headerZone: { gap: 2 },
  headerText: { fontSize: 24, fontWeight: "bold", color: "#032B59" },
  subtitle: { fontSize: 13, color: "#64748B" },

  // Zone 2
  searchInput: {
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    padding: 12,
    fontSize: 14,
    color: "#0F172A",
  },

  // Zone 3
  statsZone: { flexDirection: "row", justifyContent: "space-between", gap: 8 },

  // Zone 4
  listZone: {
    flex: 1,
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    padding: 16,
  },
  listTitle: { fontSize: 15, fontWeight: "bold", color: "#0C2B58", marginBottom: 6 },
  empty: { color: "#94A3B8", paddingVertical: 8 },

  // Zone 5
  actionsZone: { gap: 10 },
  primaryButton: { backgroundColor: "#0066FF", borderRadius: 12, padding: 14, alignItems: "center" },
  primaryButtonText: { color: "#FFFFFF", fontWeight: "bold", fontSize: 15 },
  secondaryButton: { borderWidth: 1, borderColor: "#0066FF", borderRadius: 12, padding: 14, alignItems: "center" },
  secondaryButtonText: { color: "#0066FF", fontWeight: "600", fontSize: 14 },
  pressed: { opacity: 0.7 },
});
