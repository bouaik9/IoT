import { useEffect, useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";

import { clearLocalEvents, watchLocalEvents, type LocalEvent } from "../../lib/localLog";

// Trace locale du téléphone (Challenge II §18.3) : connexions, coupures, commandes
// (« mes actions ») et erreurs, gardées sur le téléphone même sans serveur Fog.
export default function Journal() {
  const [events, setEvents] = useState<LocalEvent[]>([]);

  useEffect(() => watchLocalEvents(setEvents), []);

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.mainContainer}>
          <BackLink />
        <View style={styles.headerRow}>
          <Text style={styles.headerText}>Journal local</Text>
          <Pressable onPress={clearLocalEvents}>
            <Text style={styles.link}>Effacer</Text>
          </Pressable>
        </View>
        <Text style={styles.subtitle}>Les 50 derniers événements de ce téléphone (mes actions, connexions, erreurs).</Text>
        <View style={styles.listZone}>
          <FlatList
            data={events}
            keyExtractor={(e, i) => e.ts + i}
            renderItem={({ item }) => (
              <View style={styles.row}>
                <Text style={styles.meta}>
                  {new Date(item.ts).toLocaleTimeString("fr-FR")} · {item.categorie}
                </Text>
                <Text style={styles.message}>{item.message}</Text>
              </View>
            )}
            ListEmptyComponent={<Text style={styles.empty}>Aucun événement</Text>}
          />
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: "#F8FBFF" },
  mainContainer: { flex: 1, padding: 16, gap: 12 },
  headerRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  headerText: { fontSize: 22, fontWeight: "bold", color: "#032B59" },
  subtitle: { fontSize: 13, color: "#64748B" },
  link: { fontSize: 13, color: "#0066FF", fontWeight: "600" },
  listZone: {
    flex: 1,
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    padding: 12,
  },
  row: { paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: "#F1F5F9" },
  meta: { fontSize: 11, color: "#94A3B8" },
  message: { fontSize: 13, color: "#334155" },
  empty: { color: "#94A3B8", paddingVertical: 8 },
});

// No native header (see _layout.tsx): a small link back to the client screen.
function BackLink() {
  return (
    <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))}>
      <Text style={styles.link}>← Retour</Text>
    </Pressable>
  );
}
