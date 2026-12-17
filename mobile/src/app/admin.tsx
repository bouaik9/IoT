import * as SecureStore from "expo-secure-store";
import { useEffect, useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";

import AuditRow from "../../components/AuditRow";
import BarrierControls from "../../components/BarrierControls";
import FilterChips from "../../components/FilterChips";
import StatusPanel from "../../components/StatusPanel";
import { useParkingSocket } from "../../hooks/useParkingSocket";
import { addLocalEvent } from "../../lib/localLog";

// Vue ADMIN (Challenge II §18.2) :
//   - le jeton admin est saisi une fois puis gardé dans SecureStore (Keychain / Keystore),
//     jamais dans le code ni dans .env
//   - boutons réservés à l'admin : ouverture d'urgence, fermeture
//   - console d'audit global : temps réel, filtres par type et par source

const KEY = "smart-parking-admin-token";
const CATEGORIES = ["CONNEXION", "COUPURE", "TENTATIVE", "ERREUR"];
const SOURCES = ["PC1", "PC2", "FOG", "MOBILE", "INCONNU"];

// SecureStore does not exist in a web browser: keep the token in memory there.
let webToken: string | null = null;
async function readToken() {
  try { return await SecureStore.getItemAsync(KEY); } catch { return webToken; }
}
async function saveToken(token: string | null) {
  try {
    if (token) await SecureStore.setItemAsync(KEY, token);
    else await SecureStore.deleteItemAsync(KEY);
  } catch {
    webToken = token;
  }
}

export default function Admin() {
  const [token, setToken] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [categorie, setCategorie] = useState("");
  const [source, setSource] = useState("");

  useEffect(() => {
    readToken().then(setToken);
  }, []);

  const { state, status, connected, role, audit, sendCommand } = useParkingSocket(token);

  async function login() {
    const t = typed.trim();
    if (!t) return;
    await saveToken(t);
    setTyped("");
    setToken(t);
  }

  async function logout() {
    await saveToken(null);
    setToken(null);
    addLocalEvent("COUPURE", "jeton admin oublié sur ce téléphone");
  }

  // ---------- 1. No token yet: ask for it ----------
  if (!token) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.mainContainer}>
          <BackLink />
          <Text style={styles.headerText}>Administration</Text>
          <Text style={styles.subtitle}>Saisissez le jeton admin (ADMIN_TOKEN du serveur Fog). Il sera gardé dans le stockage sécurisé du téléphone.</Text>
          <TextInput
            style={styles.input}
            placeholder="Jeton admin"
            placeholderTextColor="#94A3B8"
            value={typed}
            onChangeText={setTyped}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
          />
          <Pressable style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]} onPress={login}>
            <Text style={styles.primaryButtonText}>Se connecter</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  // ---------- 2. Connected: barrier controls + audit console ----------
  const visibles = audit.filter((e) => (!categorie || e.categorie === categorie) && (!source || e.source === source));

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.mainContainer}>
          <BackLink />
        <View style={styles.headerRow}>
          <Text style={styles.headerText}>Administration</Text>
          <Pressable onPress={logout}>
            <Text style={styles.link}>Oublier le jeton</Text>
          </Pressable>
        </View>

        <StatusPanel state={state} status={status} />
        {status === "denied" && <Text style={styles.error}>Ce jeton n&apos;est pas accepté. Touchez « Oublier le jeton » et réessayez.</Text>}
        {connected && role !== "admin" && <Text style={styles.error}>Ce jeton est un jeton client : la console d&apos;audit est réservée à l&apos;admin.</Text>}

        <BarrierControls
          connected={connected}
          send={sendCommand}
          actions={[
            { label: "Ouverture d'urgence", action: "OUVRIR", motif: "URGENCE" },
            { label: "Fermer", action: "FERMER", motif: "URGENCE" },
          ]}
        />

        <View style={styles.listZone}>
          <Text style={styles.listTitle}>Journal d&apos;audit global ({visibles.length})</Text>
          <View style={styles.filters}>
            <FilterChips options={CATEGORIES} value={categorie} onChange={setCategorie} />
            <FilterChips options={SOURCES} value={source} onChange={setSource} />
          </View>
          <FlatList
            data={visibles}
            keyExtractor={(e) => String(e.id)}
            renderItem={({ item }) => <AuditRow entry={item} />}
            ListEmptyComponent={<Text style={styles.empty}>{connected ? "Aucune entrée" : "Connexion…"}</Text>}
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
  input: {
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    padding: 12,
    fontSize: 14,
    color: "#0F172A",
  },
  primaryButton: { backgroundColor: "#0066FF", borderRadius: 12, padding: 14, alignItems: "center" },
  primaryButtonText: { color: "#FFFFFF", fontWeight: "bold", fontSize: 15 },
  pressed: { opacity: 0.7 },
  error: { fontSize: 13, color: "#DC2626" },
  listZone: {
    flex: 1,
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    padding: 12,
    gap: 8,
  },
  listTitle: { fontSize: 15, fontWeight: "bold", color: "#0C2B58" },
  filters: { gap: 6 },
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
