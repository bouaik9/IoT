# TP0 — Smart Parking : prise en main de React Native

> 🇬🇧 [English version](README.md)

**Ce que fait l'application :** application Expo (Expo Router, SDK 58) affichant l'écran principal Smart Parking, découpé en 5 zones Flexbox, avec des données simulées (`PARKING_DATA`, sans réseau).

| Zone | Composant | Comportement |
|---|---|---|
| 1. En-tête | `View` + `Text` | titre « Smart Parking » + sous-titre du campus |
| 2. Recherche | `TextInput` | filtre la liste par identifiant de place (ex. « P0 », « P03 ») |
| 3. Statistiques | 3 × `StatCard` sur une ligne | Total / Libres / Occupées, calculés à partir des données |
| 4. Liste | `FlatList` dans une boîte `flex: 1` | occupe la hauteur restante et défile |
| 5. Actions | 2 × `Pressable` | « Voir sur la carte » (alerte) · « Simuler changement statut P01 » (bascule P01 Libre ⇄ Occupée + alerte ; les statistiques se mettent à jour) |

**Fichiers**
```
tp0-react-native/
├── src/app/_layout.tsx        Stack avec headerShown: false
├── src/app/index.tsx          l'écran en 5 zones et ses styles
├── components/StatCard.tsx    une carte de statistique (Zone 3)
├── components/ParkingSpotRow.tsx  une ligne de la liste (Zone 4)
└── data/parking.ts            PARKING_DATA (P01…P05)
```

**Lancer**
```bash
npm install
npx expo start
```
Scannez le QR code avec **Expo Go** (téléphone sur le même Wi-Fi que l'ordinateur ; sinon `npx expo start --tunnel`). Expo Go doit être à jour pour prendre en charge le SDK 58.

Vérifications : `npx tsc --noEmit` (types) · `npx expo lint` (lint).

**Pourquoi `flex: 1` sur le conteneur de la liste :** sans cela, la boîte de la `FlatList` prend la hauteur de son contenu. Avec beaucoup de places, elle pousserait les boutons hors de l'écran et la liste ne pourrait pas défiler. Avec `flex: 1`, la boîte prend exactement l'espace restant entre les cartes de statistiques et les boutons, et la `FlatList` défile à l'intérieur.

**Réutilisé dans le Challenge I :** toute l'interface (elle doit être conservée). `PARKING_DATA` est remplacé par les données en direct du serveur Fog en WebSocket, une zone d'état barrière/parking est ajoutée, et « Simuler changement statut P01 » est remplacé par **« Ouvrir la barrière »**.
