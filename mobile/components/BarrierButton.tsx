import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import type { Ack } from "../hooks/useParkingSocket";

type Props = {
  connected: boolean;
  onOpen: () => Promise<Ack>;
};

// SP-29 — « Ouvrir la barrière » remplace « Simuler changement statut P01 ».
// Désactivé quand on n'est pas connecté ou pendant l'attente de l'accusé de réception.
export default function BarrierButton({ connected, onOpen }: Props) {
  const [waiting, setWaiting] = useState(false);
  const [result, setResult] = useState("");

  async function press() {
    setWaiting(true);
    setResult("");
    const ack = await onOpen();
    setWaiting(false);
    setResult(ack.ok ? "Commande envoyée ✓" : `Refusé : ${ack.error}`);
  }

  const disabled = !connected || waiting;
  return (
    <View style={styles.wrapper}>
      <Pressable
        style={({ pressed }) => [styles.secondaryButton, disabled && styles.disabled, pressed && styles.pressed]}
        onPress={press}
        disabled={disabled}
      >
        <Text style={styles.secondaryButtonText}>{waiting ? "Envoi…" : "Ouvrir la barrière"}</Text>
      </Pressable>
      {result !== "" && <Text style={styles.result}>{result}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { gap: 6 },
  secondaryButton: { borderWidth: 1, borderColor: "#0066FF", borderRadius: 12, padding: 14, alignItems: "center" },
  secondaryButtonText: { color: "#0066FF", fontWeight: "600", fontSize: 14 },
  disabled: { opacity: 0.4 },
  pressed: { opacity: 0.7 },
  result: { fontSize: 12, color: "#64748B", textAlign: "center" },
});
