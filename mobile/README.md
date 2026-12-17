# mobile/ — Challenge I app (React Native / Expo)

> 🇫🇷 [Version française](README-fr.md)

A copy of the TP0 app ([`tps/tp0-react-native/`](../tps/tp0-react-native/) stays unchanged as the "before" version). Same 5 zones and same styles; the fake `PARKING_DATA` is replaced by **live data pushed by the Fog server** over WebSocket.

| File | Task | Role |
|---|---|---|
| `hooks/useParkingSocket.ts` | SP-18 ✓ | opens the WebSocket, keeps the latest state, reconnects every 2 s if the connection drops |
| `config.ts` | SP-18 ✓ | Fog server address (by default: the laptop running `npx expo start`, port 3000) |
| `src/app/index.tsx` | SP-19 ✓ | the TP0 screen: stats from `state.global`, list from `state.places` |
| `components/ParkingSpotRow.tsx` | SP-19 ✓ | `• P01 - Libre (120.0 cm)`, or `• P01 - Hors ligne` in grey |
| `components/StatCard.tsx` | — | unchanged from TP0 |

```
Fog server ──WebSocket──► useParkingSocket() ──state──► index.tsx (stats + list)
  {"type":"state","data":{places, global, barrier}}     on connect, then on every change
```
No `setInterval`, no `fetch`: the app never asks, it listens.

## Run
On the laptop that runs the broker and the Fog server:
```bash
cd fog && npm start                 # terminal 1: Fog (MQTT + WebSocket on port 3000)
cd mobile && npx expo start         # terminal 2: scan the QR code with Expo Go
```
- `npm install` is only needed if `node_modules/` is missing.
- Phone and laptop on the **same Wi-Fi**. The app finds the Fog server by itself: it uses the IP of the laptop running Expo.
- Fog server on another machine: edit the last line of `config.ts` → `export const FOG_WS_URL = "ws://192.168.x.x:3000/ws";`
- No ESP32 running? `cd fog && npm run simulate` provides fake devices.
- Firewall on? Allow port 3000: `sudo ufw allow 3000/tcp`.

## What you should see
| Situation | App |
|---|---|
| Fog not reachable | stats at 0, "Connexion au serveur Fog…" |
| connected | `Total: 2 · Libres: 1 · Occupées: 1`, one line per space |
| a car parks on P01 (slider < 50 cm in Wokwi, or key `1` in the simulator) | P01 → `Occupée (25.0 cm)` in under a second, without refreshing |
| PC 1 stopped (Last Will) | both spaces `Hors ligne` in grey |
| Fog stopped then restarted | "Connexion…", then the data comes back by itself (retry every 2 s) |

Screenshot: [docs/screenshots/sp19-app-live.png](../docs/screenshots/sp19-app-live.png).

## Next
- SP-28: status zone (barrier, parking full / not full, connection dot).
- SP-29: "Simuler changement statut P01" becomes **"Ouvrir la barrière"** (it currently shows a placeholder message).
