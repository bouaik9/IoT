# Smart Parking — Challenge I : du Fetch Polling à MQTT

> 🇬🇧 [English version](README.md)

Mini-projet IoT — FSTE 2026/2027, IoT & Interfaçage (Pr. I. Nadim) · équipe de 2 · 3 sprints hebdomadaires.

Un parking connecté de 2 places simulé sur ESP32 (Wokwi) : capteurs de places et LED sur **PC 1**, barrière (servo) + LCD + LED globales sur **PC 2**, un **serveur Fog** (Mosquitto + Node.js) et une application **React Native**. Le challenge remplace le polling HTTP du TP2 par du **MQTT + WebSocket** en temps réel.

| Document | Contenu |
|---|---|
| [spec-fr.md](spec-fr.md) · [spec.md](spec.md) | architecture, brochages, topics MQTT, messages WebSocket, tests de recette |
| [task-fr.md](task-fr.md) · [task.md](task.md) | backlog et plan des sprints (`task.md` = source de vérité du tableau) |
| [docs/implementation.md](docs/implementation.md) | ce qui a été réalisé, comment ça marche, comment c'est vérifié (en anglais) |
| [docs/spikes/](docs/spikes/) | spikes techniques (SP-11 : connectivité Wokwi → MQTT) |
| [docs/subjects/](docs/subjects/) | sujets PDF : TP0, TP1, TP2, Challenge I |

---

## Sommaire
1. [Organisation du dépôt](#1-organisation-du-dépôt)
2. [Prérequis](#2-prérequis)
3. [Tableau de suivi du projet](#3-tableau-de-suivi-du-projet)
4. [TP0 — Application React Native](#4-tp0--application-react-native)
5. [TP1 — Blink (PlatformIO + Wokwi)](#5-tp1--blink-platformio--wokwi)
6. [TP2 — Place connectée (API HTTP + polling)](#6-tp2--place-connectée-api-http--polling)
7. [Composants du Challenge I](#7-composants-du-challenge-i)
8. [Dépannage](#8-dépannage)

---

## 1. Organisation du dépôt

```
IoT/
├── README.md / README-fr.md   ← ce fichier (EN / FR)
├── spec.md / spec-fr.md       ← spécification technique
├── task.md / task-fr.md       ← tâches & sprints (task.md est lu par le tableau)
├── board/                     ← tableau de suivi en direct (Node.js, sans dépendance)
├── docs/
│   ├── subjects/              ← sujets PDF
│   └── screenshots/           ← preuves que chaque partie fonctionne
├── tps/                       ← TP terminés, conservés tels quels comme point de départ (« avant »)
│   ├── tp0-react-native/      ← application Expo du TP0 (écran en 5 zones, données fictives)
│   ├── tp1-blink/             ← Blink sur ESP32
│   └── tp2-http-server/       ← place HC-SR04 + API JSON + parking.html
├── firmware/                  ← spike-mqtt/ (SP-11) · pc1-places/, pc2-access/ (Sprints 1–2)
├── fog/                       ← config Mosquitto + Docker (SP-12) · passerelle Node.js (Sprints 1–2)
├── mobile/                    ← (Sprints 1–2) application du Challenge I, basée sur le TP0
└── cloud/                     ← Challenge III : MongoDB + API Express + tableau de bord React + chatbot ([cloud/README-fr.md](cloud/README-fr.md))
```

---

## 2. Prérequis

| Outil | Sert à | Installer / vérifier |
|---|---|---|
| **VS Code** | tout | https://code.visualstudio.com |
| **PlatformIO IDE** (extension VS Code) | compiler le code ESP32 (TP1, TP2, firmware) | Extensions → *PlatformIO IDE* · vérifier : `pio --version` |
| **Wokwi Simulator** (extension VS Code) | simuler l'ESP32 et son circuit | Extensions → *Wokwi Simulator*, puis `F1` → **Wokwi: Request a new License** |
| **Node.js ≥ 20** | tableau de suivi, serveur Fog, Expo | https://nodejs.org · vérifier : `node --version` |
| **Python 3** | servir `parking.html` (TP2) | vérifier : `python3 --version` |
| **Git** | gestion de versions | vérifier : `git --version` |
| **Expo Go** (application téléphone) | lancer l'application mobile | Play Store / App Store |
| **Mosquitto** *(Sprint 1, ordinateur Fog uniquement)* | broker MQTT | Linux : `sudo apt install mosquitto mosquitto-clients` · Windows : installateur sur mosquitto.org · ou Docker (voir [fog/README-fr.md](fog/README-fr.md)) |
| **ngrok** *(optionnel, TP2 partie 2)* | partager l'API de votre ESP32 avec les autres groupes | `sudo snap install ngrok` |

**Commande `pio` introuvable ?** PlatformIO est installé mais n'est pas dans votre PATH. À exécuter une seule fois :
```bash
echo 'export PATH="$PATH:$HOME/.platformio/penv/bin"' >> ~/.bashrc && source ~/.bashrc
```
(Ou utilisez le terminal ouvert depuis la barre latérale PlatformIO, où `pio` fonctionne toujours.)

> **Règle Wokwi :** ouvrez toujours **le dossier du projet lui-même** dans VS Code (celui qui contient `wokwi.toml`), et lancez `pio run` **avant** `Wokwi: Start Simulator`. Recompilez après chaque modification du code, sinon Wokwi exécute l'ancien firmware.

---

## 3. Tableau de suivi du projet

Tableau façon Jira qui lit `task.md` et `spec.md` et se met à jour en direct.

```bash
cd ~/Desktop/IoT
node board/server.js
```
Ouvrez **http://localhost:4000**. L'en-tête affiche **● Live** (ou **● En direct**) une fois connecté. Arrêt avec `Ctrl+C`.

| Onglet | Affiche |
|---|---|
| **Board / Tableau** | colonnes Kanban — glissez une carte pour changer son statut, cliquez dessus pour modifier statut/responsable |
| **Overview / Vue d'ensemble** | avancement par épopée et par membre, activité récente, ce qui est fait / ce qui reste |
| **Spec / Spécification** | `spec.md` (ou `spec-fr.md`) mis en forme, avec sommaire |
| **Plan** | `task.md` (ou `task-fr.md`) mis en forme, avec badges de statut et avancement des sprints |

- **Langue :** le sélecteur **EN | FR** de l'en-tête bascule toute l'interface ; en français, les titres des tâches, les objectifs des sprints et les onglets Spécification et Plan viennent de `task-fr.md` et `spec-fr.md`. Lien direct : `http://localhost:4000/?lang=fr`.
- Choisissez votre nom dans **« Qui suis-je ? »** pour que vos modifications soient enregistrées à votre nom.
- Modifier `task.md` ou `spec.md` (ou leur version `-fr`) dans VS Code et enregistrer met à jour instantanément tous les tableaux ouverts.
- Les modifications faites sur le tableau réécrivent la ligne correspondante de `task.md` ; le serveur recopie automatiquement statuts et responsables dans `task-fr.md`. Le journal d'activité et l'avancement quotidien sont stockés dans `board/history.json`.

**Options**
```bash
HOST=0.0.0.0 node board/server.js   # partager sur le réseau local : le binôme ouvre http://<votre-ip>:4000  (hostname -I)
PORT=4001 node board/server.js      # si le port 4000 est déjà utilisé
```
N'ouvrez pas `board/index.html` par double-clic : le navigateur l'empêche de lire les fichiers locaux. Passez toujours par le serveur.

---

## 4. TP0 — Application React Native

Détails : [tps/tp0-react-native/README-fr.md](tps/tp0-react-native/README-fr.md)

**De quoi s'agit-il :** application Expo avec l'écran Smart Parking en 5 zones : en-tête, recherche (`TextInput`), 3 cartes de statistiques, liste des places (`FlatList`), boutons d'action (`Pressable`). Elle utilise des données statiques (`PARKING_DATA`). C'est l'interface que le Challenge I doit conserver.

**Lancer**
```bash
cd tps/tp0-react-native
npm install
npx expo start
```
1. Ouvrez **Expo Go** sur votre téléphone et scannez le QR code affiché dans le terminal.
2. Le téléphone et l'ordinateur doivent être sur le **même Wi-Fi**. Si le téléphone ne se connecte pas : `npx expo start --tunnel`.
3. Le projet utilise **Expo SDK 58** : mettez Expo Go à jour s'il signale un SDK incompatible.

**Résultat attendu :** les 5 zones s'affichent ; taper « P03 » filtre la liste ; la liste défile sans masquer les statistiques ni les boutons du bas ; « Voir sur la carte » affiche une alerte ; « Simuler changement statut P01 » bascule P01 et met à jour les statistiques. Référence : [docs/screenshots/tp0-app-web.png](docs/screenshots/tp0-app-web.png).

---

## 5. TP1 — Blink (PlatformIO + Wokwi)

Détails : [tps/tp1-blink/README-fr.md](tps/tp1-blink/README-fr.md)

**De quoi s'agit-il :** LED verte sur GPIO 23 qui clignote chaque seconde ; vérifie que la chaîne d'outils fonctionne.

**Lancer**
1. VS Code → **File → Open Folder** → `tps/tp1-blink`
2. Compiler :
   ```bash
   pio run          # doit se terminer par [SUCCESS]
   ```
3. `F1` → **Wokwi: Start Simulator**

**Résultat attendu :** la LED clignote ; le moniteur série affiche `Smart Parking P01 - ESP32 pret`, puis `LED ON` / `LED OFF`.

---

## 6. TP2 — Place connectée (API HTTP + polling)

Détails : [tps/tp2-http-server/README-fr.md](tps/tp2-http-server/README-fr.md)

**De quoi s'agit-il :** un ESP32 + HC-SR04 décide si la place P01 est libre (> 50 cm) ou occupée (≤ 50 cm), pilote une LED verte/rouge et expose une API JSON. `parking.html` interroge cette API toutes les 3 s.

**Lancer**
1. VS Code → **File → Open Folder** → `tps/tp2-http-server`
2. Compiler, puis démarrer la simulation :
   ```bash
   pio run
   ```
   `F1` → **Wokwi: Start Simulator** → attendre `Serveur HTTP demarre : http://localhost:8180/api/parking/P01` dans le moniteur série.
3. Tester l'API (deuxième terminal) :
   ```bash
   curl -i localhost:8180/api/parking/P01               # 200 + {"place":"P01",...,"etat":"LIBRE"}
   curl -i -X OPTIONS localhost:8180/api/parking/P01    # 204 + en-têtes Access-Control-*
   ```
4. Démarrer le client web (troisième terminal) :
   ```bash
   cd tps/tp2-http-server/client
   python3 -m http.server 5500
   ```
   Ouvrir **http://localhost:5500/parking.html**.

**Résultat attendu**

| Action | LED | Page web |
|---|---|---|
| curseur du HC-SR04 à 120 cm | verte allumée | P01 **LIBRE** (vert) |
| curseur à 25 cm | rouge allumée | P01 **OCCUPÉE** (rouge) en moins de 3 s |
| arrêter la simulation | — | P01 **HORS LIGNE** (gris) |

**Partie 2 — partager avec les autres groupes (optionnel)**
```bash
ngrok config add-authtoken <VOTRE_JETON>    # une fois par machine — ne jamais committer ce jeton
ngrok http 8180
```
Ajoutez les URL des autres groupes dans le tableau `PLACES` de `client/parking.html`. Fermez ngrok (`Ctrl+C`) à la fin de la séance.

---

## 7. Composants du Challenge I

Réalisés pendant les Sprints 1 à 3 (voir [task-fr.md](task-fr.md)). Les instructions de lancement seront ajoutées ici au fur et à mesure de la livraison de chaque partie.

| Composant | Dossier | Sprint | Lancement (prévu) |
|---|---|---|---|
| Broker MQTT ✓ | `fog/` | 1 | `docker compose -f fog/docker-compose.yml up -d` — ou en natif : `mosquitto -c fog/mosquitto/mosquitto.conf -v` ([fog/README-fr.md](fog/README-fr.md)) |
| Spike SP-11 ✓ | `firmware/spike-mqtt/` | 1 | ouvrir le dossier → `pio run` → Wokwi ([procédure](docs/spikes/SP-11-wokwi-mqtt.md)) |
| PC 1 — nœud des places ✓ | `firmware/pc1-places/` | 1 | ouvrir le dossier → `pio run` → Wokwi ([README](firmware/pc1-places/README-fr.md)) |
| Serveur Fog (SP-16 ✓ MQTT → état, SP-17 ✓ WebSocket) | `fog/` | 1–2 | `cd fog && npm install && npm start` — objets simulés : `npm run simulate` ([fog/README-fr.md](fog/README-fr.md)) |
| Application mobile (SP-18, SP-19 ✓ données en direct) | `mobile/` | 1–2 | `cd mobile && npx expo start` ([mobile/README-fr.md](mobile/README-fr.md)) |
| PC 2 — nœud d'accès | `firmware/pc2-access/` | 2 | ouvrir le dossier → `pio run` → Wokwi |
| Cloud (Challenge III) | `cloud/` | 6 | `docker compose -f cloud/docker-compose.yml up -d` → `cd cloud/server && npm start` → `cd cloud/client && npm run dev` ([cloud/README-fr.md](cloud/README-fr.md)) |

**Vérification MQTT rapide** (une fois Mosquitto installé) :
```bash
mosquitto_sub -v -t 'parking/#'                       # terminal 1 : affiche tous les messages du parking
mosquitto_pub -t parking/test -m hello                # terminal 2 : doit apparaître dans le terminal 1
# avec Docker, préfixer chaque commande par : docker exec sp-mosquitto
```

---

## 8. Dépannage

| Problème | Solution |
|---|---|
| `pio: command not found` | voir la correction du PATH au [§2](#2-prérequis) |
| Wokwi : `wokwi.toml` introuvable / Start Simulator ne fait rien | le mauvais dossier est ouvert dans VS Code — ouvrez le dossier du TP lui-même |
| Wokwi : firmware `.elf` / `.bin` introuvable | lancez d'abord `pio run` |
| Le comportement de la LED ne change pas après modification du code | recompilez avec `pio run`, puis relancez la simulation |
| Wokwi démarre le mauvais projet | ouvrez le bon dossier, ou `F1` → **Wokwi: Select Config File** |
| Wokwi demande une licence | `F1` → **Wokwi: Request a new License** |
| `curl localhost:8180` échoue (TP2) | simulation non démarrée, ou le moniteur série n'affiche pas encore « Serveur HTTP demarre » ; vérifiez `[[net.forward]]` dans `wokwi.toml` |
| `parking.html` affiche HORS LIGNE alors que Wokwi tourne | ouvrez la page via `python3 -m http.server`, pas par double-clic ; regardez l'erreur CORS dans la console du navigateur (F12) |
| Le tableau affiche « Le serveur n'est pas lancé » | lancez `node board/server.js` et utilisez http://localhost:4000 |
| Tableau : `EADDRINUSE` | port déjà utilisé — `PORT=4001 node board/server.js` |
| Expo Go ne joint pas l'ordinateur | même Wi-Fi pour les deux, ou `npx expo start --tunnel` |
