# mobile/ — Application Smart Parking (React Native / Expo)

> 🇬🇧 [English version](README.md)

Lancée depuis l'**ordinateur B (Ayoub)**, branche `pc2`. Copie de l'application du TP0 ([`tps/tp0-react-native/`](../tps/tp0-react-native/) reste inchangé comme version « avant ») : mêmes 5 zones et mêmes styles, avec des **données en direct envoyées par le serveur Fog** en WebSocket (Challenge I), plus des rôles, une console d'audit admin et une trace locale (Challenge II).

| Fichier | Tâche | Rôle |
|---|---|---|
| `.env.example` → `.env` | SP-48 | `EXPO_PUBLIC_FOG_TOKEN` = le jeton **client** (ignoré par git) ; `EXPO_PUBLIC_FOG_URL` facultatif |
| `config.ts` | SP-18, SP-48 | adresse du Fog (par défaut : l'ordinateur qui lance `npx expo start`, port 3000) et jeton client, lus depuis `.env` |
| `hooks/useParkingSocket.ts` | SP-18, SP-26, SP-48 | WebSocket avec `?token=` : état, rôle, état de connexion, audit (admin), `sendCommand(action, motif)` ; nouvelle tentative toutes les 2 s, arrêt si le jeton est refusé (4001), annulation d'une commande en attente quand la connexion tombe |
| `src/app/index.tsx` | SP-19, SP-29, SP-49 | **vue client** : l'écran du TP0 + zone d'état + **Ouvrir la barrière** (entrée) / **Sortie** |
| `src/app/admin.tsx` | SP-49, SP-50 | **vue admin** : saisie du jeton admin (gardé dans **SecureStore**), **Ouverture d'urgence** / **Fermer**, **console d'audit** en direct avec filtres par type et par source |
| `src/app/journal.tsx` | SP-51 | **trace locale** : les 50 derniers événements du téléphone (mes actions, connexions, coupures, erreurs) |
| `components/StatusPanel.tsx` | SP-28 | `● En direct · Barrière : FERMÉE · Parking : NON COMPLET`, message lisible quand la connexion est perdue ou refusée |
| `components/BarrierControls.tsx` | SP-29, SP-49 | boutons de la barrière, désactivés hors connexion / pendant l'attente ; affiche la réponse du Fog en français clair |
| `components/AuditRow.tsx`, `FilterChips.tsx` | SP-50 | une ligne d'audit ; une rangée de filtres |
| `lib/messages.ts` | SP-51 | codes d'accusé → phrases lisibles (`FULL` → « Parking complet : entrée refusée… ») |
| `lib/localLog.ts` | SP-51 | trace locale stockée dans AsyncStorage |
| `components/ParkingSpotRow.tsx`, `StatCard.tsx` | SP-19 | du TP0 (la ligne affiche `Hors ligne` en gris) |

```
Serveur Fog ──WebSocket ?token=…──► useParkingSocket(jeton) ──► index.tsx (client)  /  admin.tsx (admin)
  hello {role} · state {places, global, barrier} · ack {ok, code} · audit / audit-entry (admin seulement)
```
Pas de `setInterval`, pas de `fetch` : l'application ne demande jamais, elle écoute.

## Lancer

Sur l'ordinateur qui fait tourner le broker et le serveur Fog ([fog/README-fr.md](../fog/README-fr.md)) :
```bash
cd mobile
npm install                          # une fois (ou après de nouvelles dépendances)
cp .env.example .env                 # une fois : mettre CLIENT_TOKEN de fog/.env dans EXPO_PUBLIC_FOG_TOKEN
npx expo start                       # scanner le QR code avec Expo Go
```
- Téléphone et ordinateur sur le **même Wi-Fi**. L'application trouve le serveur Fog seule (IP de l'ordinateur qui lance Expo). Fog ailleurs : `EXPO_PUBLIC_FOG_URL=ws://192.168.x.x:3000/ws` dans `.env`.
- Après une modification de `.env`, relancez `npx expo start` (les valeurs sont lues au démarrage).
- **Admin :** touchez **Admin** (en haut à droite), saisissez une fois l'`ADMIN_TOKEN` de `fog/.env`. Il est gardé dans le stockage sécurisé du téléphone ; **Oublier le jeton** le supprime.
- Pas d'ESP32 ? `cd fog && npm run simulate`.
- Pare-feu actif ? `sudo ufw allow 3000/tcp`.

## Secrets (spec §18.1)
- Rien de secret dans le code source : le jeton client est dans `.env` (ignoré par git).
- Les valeurs `EXPO_PUBLIC_*` sont **embarquées dans l'application**. C'est acceptable pour le jeton client (il ne donne que des droits client) ; c'est pourquoi le jeton admin n'est **jamais** mis dans `.env` : il est saisi et gardé dans SecureStore.
- Même une application modifiée ne peut pas lire l'audit avec le jeton client : le Fog vérifie le rôle et refuse (`DENIED`, journalisé).

## Ce que vous devez voir

| Situation | Application |
|---|---|
| connecté | `● En direct`, `Total: 2 · Libres: 1 · Occupées: 1`, état de la barrière et du parking |
| une voiture se gare sur P01 | P01 → `Occupée (25.0 cm)` en moins d'une seconde |
| **Ouvrir la barrière** | `Barrière : OUVERTE`, puis `FERMÉE` 5 s plus tard ; « Ouvrir la barrière : effectué ✓ » |
| deux places occupées + **Ouvrir la barrière** | en rouge : « Parking complet : entrée refusée. La sortie reste possible. » |
| **Sortie** quand c'est complet | s'ouvre |
| deux appuis en moins de 3 s | « Trop de demandes : patientez 3 s. » |
| PC 2 arrêté | « La barrière (PC 2) est hors ligne. » |
| Fog arrêté / relancé | « Serveur Fog injoignable — nouvelle tentative dans 2 s », puis reprise seule |
| mauvais jeton dans `.env` | « Accès refusé : jeton invalide (vérifiez mobile/.env) », sans boucle de tentatives |
| écran Admin | liste d'audit mise à jour en direct ; les filtres `TENTATIVE` + `PC1` ne gardent que ces lignes |
| écran Journal | mes commandes et leur résultat, connexions, coupures, erreurs (conservés après fermeture de l'application) |

Captures (version web, taille téléphone) : [client, parking complet](../docs/screenshots/c2-app-client-complet.png) · [audit admin filtré TENTATIVE + PC1](../docs/screenshots/c2-app-admin-audit.png) · [données en direct du Challenge I](../docs/screenshots/sp19-app-live.png).

**Vérifié le 2026-12-17** dans Chrome sans interface (version web, même code que sur le téléphone) contre le Fog + simulateur : toutes les lignes du tableau ci-dessus sauf « PC 2 arrêté » et « mauvais jeton » (vérifiés côté Fog avec `npm run scenarios`). `npx tsc --noEmit` ✓ · `npx expo lint` ✓. **À faire :** la même chose sur un téléphone avec Expo Go (SecureStore n'est réel que sur un téléphone).
