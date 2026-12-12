# mobile/ — Challenge I app (React Native / Expo)

> 🇫🇷 [Version française](README-fr.md)

Created in Sprint 1 (SP-18, SP-19) by copying the TP0 app from [`tps/tp0-react-native/`](../tps/tp0-react-native/), which stays unchanged as the baseline.

Planned changes (see [spec.md §8](../spec.md)):
- `PARKING_DATA` → live state from the Fog server over WebSocket (`hooks/useParkingSocket.ts`)
- new status area: barrier open/closed, parking full/not full, connection indicator
- "Simuler changement statut P01" → **"Ouvrir la barrière"**
