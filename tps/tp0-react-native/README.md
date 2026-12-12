# TP0 — Smart Parking: getting started with React Native

> 🇫🇷 [Version française](README-fr.md)

**What it does:** Expo app (Expo Router, SDK 58) showing the Smart Parking main screen, split into 5 Flexbox zones, with simulated data (`PARKING_DATA`, no network).

| Zone | Component | Behaviour |
|---|---|---|
| 1. Header | `View` + `Text` | title "Smart Parking" + campus subtitle |
| 2. Search | `TextInput` | filters the list by space ID (e.g. "P0", "P03") |
| 3. Stats | 3 × `StatCard` in a row | Total / Libres / Occupées, computed from the data |
| 4. List | `FlatList` in a `flex: 1` box | fills the remaining height and scrolls |
| 5. Actions | 2 × `Pressable` | "Voir sur la carte" (alert) · "Simuler changement statut P01" (toggles P01 Libre ⇄ Occupée + alert; the stats update) |

**Files**
```
tp0-react-native/
├── src/app/_layout.tsx        Stack with headerShown: false
├── src/app/index.tsx          the 5-zone screen and its styles
├── components/StatCard.tsx    one stats card (Zone 3)
├── components/ParkingSpotRow.tsx  one list row (Zone 4)
└── data/parking.ts            PARKING_DATA (P01…P05)
```

**Run**
```bash
npm install
npx expo start
```
Scan the QR code with **Expo Go** (phone on the same Wi-Fi as the laptop; otherwise `npx expo start --tunnel`). Expo Go must be up to date to support SDK 58.

Checks: `npx tsc --noEmit` (types) · `npx expo lint` (lint).

**Why `flex: 1` on the list container:** without it, the `FlatList` box takes the height of its content. With many spaces it would push the buttons off-screen, and the list could not scroll. With `flex: 1`, the box takes exactly the space left between the stats cards and the buttons, and the `FlatList` scrolls inside it.

**Reused in Challenge I:** the whole UI (it must be kept). `PARKING_DATA` is replaced by live data from the Fog server over WebSocket, a barrier/global status area is added, and "Simuler changement statut P01" is replaced by **"Ouvrir la barrière"**.
