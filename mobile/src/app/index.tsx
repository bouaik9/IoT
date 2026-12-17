import { Link } from "expo-router";
import { useState } from "react";
import { Alert, FlatList, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import BarrierControls from "../../components/BarrierControls";
import ParkingSpotRow from "../../components/ParkingSpotRow";
import StatCard from "../../components/StatCard";
import StatusPanel from "../../components/StatusPanel";
import { CLIENT_TOKEN } from "../../config";
import { useParkingSocket } from "../../hooks/useParkingSocket";

// Vue CLIENT (Challenge II §18.2) : état temps réel + barrière (entrée / sortie).
// Aucun accès au journal d'audit : il est réservé à l'écran admin, et le Fog le refuse au rôle client.
export default function Index() {
  // Données en direct poussées par le serveur Fog (SP-18) — plus de PARKING_DATA.
  // Le jeton client vient de mobile/.env (jamais écrit dans le code).
  const { state, status, connected, sendCommand } = useParkingSocket(CLIENT_TOKEN);
  const [query, setQuery] = useState("");

  // Statistiques calculées par le serveur Fog (Zone 3)
  const places = state?.places ?? [];
  const total = state?.global.total ?? 0;
  const libres = state?.global.libres ?? 0;
  const occupees = state?.global.occupees ?? 0;

  // Filtre par identifiant (Zone 2 → Zone 4)
  const q = query.trim().toUpperCase();
  const visibles = q ? places.filter((p) => p.id.toUpperCase().includes(q)) : places;

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.mainContainer}>
        {/* Zone 1 : En-tête */}
        <View style={styles.headerZone}>
          <View style={styles.headerRow}>
            <Text style={styles.headerText}>Smart Parking</Text>
            <View style={styles.links}>
              <Link href="/journal" style={styles.link}>Journal</Link>
              <Link href="/admin" style={styles.link}>Admin</Link>
            </View>
          </View>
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

        {/* Nouvelle zone d'état (SP-28) : barrière, parking complet ou non, connexion */}
        <StatusPanel state={state} status={status} />

        {/* Zone 4 : Liste des places (flex: 1 → occupe l'espace restant et défile) */}
        <View style={styles.listZone}>
          <Text style={styles.listTitle}>Places proches de vous</Text>
          <FlatList
            data={visibles}
            keyExtractor={(item) => item.id}
            renderItem={({ item }) => <ParkingSpotRow place={item} />}
            ListEmptyComponent={
              <Text style={styles.empty}>{state ? "Aucune place trouvée" : "Connexion au serveur Fog…"}</Text>
            }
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
          <BarrierControls
            connected={connected}
            send={sendCommand}
            actions={[
              { label: "Ouvrir la barrière", action: "OUVRIR", motif: "ENTREE" },
              { label: "Sortie", action: "OUVRIR", motif: "SORTIE" },
            ]}
          />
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
  headerRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  links: { flexDirection: "row", gap: 14 },
  link: { fontSize: 13, color: "#0066FF", fontWeight: "600" },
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
  pressed: { opacity: 0.7 },
});
