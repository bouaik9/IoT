import Constants from "expo-constants";

// Address of the Fog server's WebSocket (spec §7.3).
//
// The Fog server runs on the same laptop as `npx expo start` (Ayoub's laptop), so we reuse
// that laptop's IP, which Expo already knows: "192.168.1.20:8081" → "192.168.1.20".
// Fog on another machine? Replace the last line with:
//   export const FOG_WS_URL = "ws://192.168.x.x:3000/ws";
const laptopIp = Constants.expoConfig?.hostUri?.split(":")[0] ?? "localhost";

export const FOG_WS_URL = `ws://${laptopIp}:3000/ws`;
