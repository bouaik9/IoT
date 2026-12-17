import Constants from "expo-constants";

// Address of the Fog server's WebSocket (spec §7.3) and the client token (spec §18.1).
// Both come from mobile/.env (git-ignored, copy of .env.example): no secret in the source code.
//
// EXPO_PUBLIC_FOG_URL is optional. By default the Fog server is on the laptop running
// `npx expo start` (Ayoub's laptop), so we reuse that laptop's IP: "192.168.1.20:8081" → "192.168.1.20".
const laptopIp = Constants.expoConfig?.hostUri?.split(":")[0] ?? "localhost";

export const FOG_WS_URL = process.env.EXPO_PUBLIC_FOG_URL || `ws://${laptopIp}:3000/ws`;

// Low-privilege token (role "client"). It ends up inside the app bundle, which is why
// the ADMIN token is never put here: it is typed on the admin screen and kept in SecureStore.
export const CLIENT_TOKEN = process.env.EXPO_PUBLIC_FOG_TOKEN ?? "";
