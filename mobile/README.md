# mobile/ — Smart Parking app (React Native / Expo)

> 🇫🇷 [Version française](README-fr.md)

Runs from **laptop B (Ayoub)**, branch `pc2`. A copy of the TP0 app ([`tps/tp0-react-native/`](../tps/tp0-react-native/) stays unchanged as the "before" version): same 5 zones and same styles, with **live data pushed by the Fog server** over WebSocket (Challenge I), plus roles, an admin audit console and a local trace (Challenge II).

| File | Task | Role |
|---|---|---|
| `.env.example` → `.env` | SP-48 | `EXPO_PUBLIC_FOG_TOKEN` = the **client** token (git-ignored); optional `EXPO_PUBLIC_FOG_URL` |
| `config.ts` | SP-18, SP-48 | Fog address (default: the laptop running `npx expo start`, port 3000) and client token, both read from `.env` |
| `hooks/useParkingSocket.ts` | SP-18, SP-26, SP-48 | WebSocket with `?token=`: state, role, connection status, audit (admin), `sendCommand(action, motif)`; retries every 2 s, stops on a refused token (4001), cancels a pending command when the connection drops |
| `src/app/index.tsx` | SP-19, SP-29, SP-49 | **client view**: the TP0 screen + status zone + **Ouvrir la barrière** (entry) / **Sortie** (exit) |
| `src/app/admin.tsx` | SP-49, SP-50 | **admin view**: admin token form (kept in **SecureStore**), **Ouverture d'urgence** / **Fermer**, live **audit console** with filters by type and source |
| `src/app/journal.tsx` | SP-51 | **local trace**: last 50 events of the phone (my actions, connections, outages, errors) |
| `components/StatusPanel.tsx` | SP-28 | `● En direct · Barrière : FERMÉE · Parking : NON COMPLET`, readable message when the connection is lost or refused |
| `components/BarrierControls.tsx` | SP-29, SP-49 | barrier buttons, disabled while disconnected / waiting; shows the Fog's answer in plain French |
| `components/AuditRow.tsx`, `FilterChips.tsx` | SP-50 | one audit line; a row of filter chips |
| `lib/messages.ts` | SP-51 | ack codes → readable sentences (`FULL` → "Parking complet : entrée refusée…") |
| `lib/localLog.ts` | SP-51 | local trace stored in AsyncStorage |
| `components/ParkingSpotRow.tsx`, `StatCard.tsx` | SP-19 | from TP0 (row shows `Hors ligne` in grey) |

```
Fog server ──WebSocket ?token=…──► useParkingSocket(token) ──► index.tsx (client)  /  admin.tsx (admin)
  hello {role} · state {places, global, barrier} · ack {ok, code} · audit / audit-entry (admin only)
```
No `setInterval`, no `fetch`: the app never asks, it listens.

## Run

On the laptop that runs the broker and the Fog server ([fog/README.md](../fog/README.md)):
```bash
cd mobile
npm install                          # once (or after pulling new dependencies)
cp .env.example .env                 # once: put CLIENT_TOKEN from fog/.env in EXPO_PUBLIC_FOG_TOKEN
npx expo start                       # scan the QR code with Expo Go
```
- Phone and laptop on the **same Wi-Fi**. The app finds the Fog server by itself (IP of the laptop running Expo). Fog elsewhere: set `EXPO_PUBLIC_FOG_URL=ws://192.168.x.x:3000/ws` in `.env`.
- After editing `.env`, restart `npx expo start` (the values are read at start).
- **Admin:** tap **Admin** (top right), type the `ADMIN_TOKEN` of `fog/.env` once. It is stored in the phone's secure storage; **Oublier le jeton** removes it.
- No ESP32 running? `cd fog && npm run simulate`.
- Firewall on? `sudo ufw allow 3000/tcp`.

## Secrets (spec §18.1)
- Nothing secret in the source code: the client token is in `.env` (git-ignored).
- `EXPO_PUBLIC_*` values are **bundled inside the app**. That's acceptable for the client token (it only gives client rights), which is why the admin token is **never** put in `.env`: it is typed and kept in SecureStore.
- Even a modified app cannot read the audit with the client token: the Fog checks the role and refuses (`DENIED`, traced).

## What you should see

| Situation | App |
|---|---|
| connected | `● En direct`, `Total: 2 · Libres: 1 · Occupées: 1`, barrier and parking state |
| a car parks on P01 | P01 → `Occupée (25.0 cm)` in under a second |
| **Ouvrir la barrière** | `Barrière : OUVERTE`, then `FERMÉE` 5 s later; "Ouvrir la barrière : effectué ✓" |
| both spaces occupied + **Ouvrir la barrière** | red: "Parking complet : entrée refusée. La sortie reste possible." |
| **Sortie** when full | opens |
| two taps within 3 s | "Trop de demandes : patientez 3 s." |
| PC 2 stopped | "La barrière (PC 2) est hors ligne." |
| Fog stopped / restarted | "Serveur Fog injoignable — nouvelle tentative dans 2 s", then back by itself |
| wrong token in `.env` | "Accès refusé : jeton invalide (vérifiez mobile/.env)", no retry loop |
| Admin screen | audit list updating live; chips `TENTATIVE` + `PC1` keep only those lines |
| Journal screen | my commands and their result, connections, outages, errors (kept after closing the app) |

Screenshots (web build, phone size): [client, parking full](../docs/screenshots/c2-app-client-complet.png) · [admin audit filtered TENTATIVE + PC1](../docs/screenshots/c2-app-admin-audit.png) · [Challenge I live data](../docs/screenshots/sp19-app-live.png).

**Verified on 2026-12-17** in headless Chrome (web build, same code as on the phone) against the Fog + simulator: every row of the table above except "PC 2 stopped" and "wrong token" (checked on the Fog side with `npm run scenarios`). `npx tsc --noEmit` ✓ · `npx expo lint` ✓. **To do:** the same on a phone with Expo Go (SecureStore is only real on a phone).
