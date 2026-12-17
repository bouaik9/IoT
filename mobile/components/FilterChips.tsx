import { Pressable, ScrollView, StyleSheet, Text } from "react-native";

type Props = {
  options: string[];
  value: string;              // "" = TOUS
  onChange: (value: string) => void;
};

// Rangée de filtres (TOUS · CONNEXION · COUPURE · …) pour la console d'audit.
export default function FilterChips({ options, value, onChange }: Props) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
      {["", ...options].map((o) => (
        <Pressable key={o || "all"} style={[styles.chip, value === o && styles.active]} onPress={() => onChange(o)}>
          <Text style={[styles.text, value === o && styles.activeText]}>{o || "TOUS"}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { gap: 6 },
  chip: { borderWidth: 1, borderColor: "#CBD5E1", borderRadius: 999, paddingVertical: 4, paddingHorizontal: 10 },
  active: { backgroundColor: "#0066FF", borderColor: "#0066FF" },
  text: { fontSize: 12, color: "#334155" },
  activeText: { color: "#FFFFFF", fontWeight: "600" },
});
