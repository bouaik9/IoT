import { StyleSheet, Text, View } from "react-native";

type Props = {
  label: string;
  value: number;
  backgroundColor: string;
};

// Zone 3 : une carte de statistique (Total / Libres / Occupées)
export default function StatCard({ label, value, backgroundColor }: Props) {
  return (
    <View style={[styles.card, { backgroundColor }]}>
      <Text style={styles.text}>
        {label}: {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    borderRadius: 12,
    paddingVertical: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  text: { fontSize: 13, fontWeight: "bold", color: "#0C2B58" },
});
