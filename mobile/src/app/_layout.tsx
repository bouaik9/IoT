import { Stack } from "expo-router";

// Masquer le header natif : l'écran dessine son propre en-tête (Zone 1)
export default function RootLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
