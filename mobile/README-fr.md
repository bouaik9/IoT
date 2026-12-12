# mobile/ — application du Challenge I (React Native / Expo)

> 🇬🇧 [English version](README.md)

Créée au Sprint 1 (SP-18, SP-19) en copiant l'application du TP0 depuis [`tps/tp0-react-native/`](../tps/tp0-react-native/), qui reste inchangée comme référence.

Modifications prévues (voir [spec-fr.md §8](../spec-fr.md)) :
- `PARKING_DATA` → état en direct reçu du serveur Fog en WebSocket (`hooks/useParkingSocket.ts`)
- nouvelle zone d'état : barrière ouverte/fermée, parking complet/non complet, indicateur de connexion
- « Simuler changement statut P01 » → **« Ouvrir la barrière »**
