# mobile/ — application du Challenge I (React Native / Expo)

> 🇬🇧 [English version](README.md)

Une copie de l'application du TP0 ([`tps/tp0-react-native/`](../tps/tp0-react-native/) reste inchangée comme version « avant »). Mêmes 5 zones et mêmes styles ; les données fictives `PARKING_DATA` sont remplacées par les **données en direct poussées par le serveur Fog** en WebSocket.

| Fichier | Tâche | Rôle |
|---|---|---|
| `hooks/useParkingSocket.ts` | SP-18 ✓ | ouvre le WebSocket, garde le dernier état, se reconnecte toutes les 2 s si la connexion tombe |
| `config.ts` | SP-18 ✓ | adresse du serveur Fog (par défaut : l'ordinateur qui lance `npx expo start`, port 3000) |
| `src/app/index.tsx` | SP-19 ✓ | l'écran du TP0 : statistiques depuis `state.global`, liste depuis `state.places` |
| `components/ParkingSpotRow.tsx` | SP-19 ✓ | `• P01 - Libre (120.0 cm)`, ou `• P01 - Hors ligne` en gris |
| `components/StatCard.tsx` | — | inchangé depuis le TP0 |

```
Serveur Fog ──WebSocket──► useParkingSocket() ──state──► index.tsx (statistiques + liste)
  {"type":"state","data":{places, global, barrier}}     à la connexion, puis à chaque changement
```
Pas de `setInterval`, pas de `fetch` : l'application ne demande jamais, elle écoute.

## Lancer
Sur l'ordinateur qui fait tourner le broker et le serveur Fog :
```bash
cd fog && npm start                 # terminal 1 : Fog (MQTT + WebSocket sur le port 3000)
cd mobile && npx expo start         # terminal 2 : scanner le QR code avec Expo Go
```
- `npm install` n'est nécessaire que si `node_modules/` est absent.
- Téléphone et ordinateur sur le **même Wi-Fi**. L'application trouve le serveur Fog toute seule : elle utilise l'IP de l'ordinateur qui lance Expo.
- Serveur Fog sur une autre machine : modifier la dernière ligne de `config.ts` → `export const FOG_WS_URL = "ws://192.168.x.x:3000/ws";`
- Pas d'ESP32 lancé ? `cd fog && npm run simulate` fournit des objets simulés.
- Pare-feu actif ? Autoriser le port 3000 : `sudo ufw allow 3000/tcp`.

## Ce que vous devez voir
| Situation | Application |
|---|---|
| Fog injoignable | statistiques à 0, « Connexion au serveur Fog… » |
| connectée | `Total: 2 · Libres: 1 · Occupées: 1`, une ligne par place |
| une voiture se gare sur P01 (curseur < 50 cm dans Wokwi, ou touche `1` du simulateur) | P01 → `Occupée (25.0 cm)` en moins d'une seconde, sans rafraîchir |
| PC 1 arrêté (Last Will) | les deux places `Hors ligne` en gris |
| Fog arrêté puis relancé | « Connexion… », puis les données reviennent toutes seules (nouvel essai toutes les 2 s) |

Capture d'écran : [docs/screenshots/sp19-app-live.png](../docs/screenshots/sp19-app-live.png).

## Suite
- SP-28 : zone d'état (barrière, parking complet / non complet, voyant de connexion).
- SP-29 : « Simuler changement statut P01 » devient **« Ouvrir la barrière »** (affiche pour l'instant un message provisoire).
