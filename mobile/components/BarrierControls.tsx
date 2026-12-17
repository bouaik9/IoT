import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import type { Motif } from "../hooks/useParkingSocket";
import { addLocalEvent } from "../lib/localLog";
import { ackMessage, type Ack } from "../lib/messages";

export type BarrierAction = { label: string; action: "OUVRIR" | "FERMER"; motif: Motif };

type Props = {
  actions: BarrierAction[];
  connected: boolean;
  send: (action: "OUVRIR" | "FERMER", motif: Motif) => Promise<Ack>;
};

// SP-29 + Challenge II — boutons de la barrière.
//   client : « Ouvrir la barrière » (entrée) · « Sortie »
//   admin  : « Ouverture d'urgence » · « Fermer »
// Désactivés hors connexion ou pendant l'attente de l'accusé ; le résultat est
// affiché en clair et ajouté à la trace locale (« mes actions »).
export default function BarrierControls({ actions, connected, send }: Props) {
  const [waiting, setWaiting] = useState(false);
  const [result, setResult] = useState<{ text: string; ok: boolean } | null>(null);

  async function press(a: BarrierAction) {
    setWaiting(true);
    setResult(null);
    const ack = await send(a.action, a.motif);
    setWaiting(false);
    const text = ackMessage(ack, a.label);
    setResult({ text, ok: ack.ok });
    addLocalEvent(ack.ok ? "TENTATIVE" : ack.code === "OFFLINE" || ack.code === "TIMEOUT" ? "ERREUR" : "TENTATIVE",
                  `${a.label} (${a.action} ${a.motif}) → ${text}`);
  }

  const disabled = !connected || waiting;
  return (
    <View style={styles.wrapper}>
      <View style={styles.row}>
        {actions.map((a) => (
          <Pressable
            key={a.label}
            style={({ pressed }) => [styles.secondaryButton, disabled && styles.disabled, pressed && styles.pressed]}
            onPress={() => press(a)}
            disabled={disabled}
          >
            <Text style={styles.secondaryButtonText}>{waiting ? "Envoi…" : a.label}</Text>
          </Pressable>
        ))}
      </View>
      {result && <Text style={[styles.result, !result.ok && styles.refused]}>{result.text}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { gap: 6 },
  row: { flexDirection: "row", gap: 8 },
  secondaryButton: {
    flex: 1,
    borderWidth: 1,
    borderColor: "#0066FF",
    borderRadius: 12,
    padding: 14,
    alignItems: "center",
  },
  secondaryButtonText: { color: "#0066FF", fontWeight: "600", fontSize: 14 },
  disabled: { opacity: 0.4 },
  pressed: { opacity: 0.7 },
  result: { fontSize: 12, color: "#16A34A", textAlign: "center" },
  refused: { color: "#DC2626" },
});
