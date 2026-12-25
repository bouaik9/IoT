# Smart Parking — Challenge I : du Fetch Polling à MQTT · Challenge II : sécurité & audit · Challenge III : Cloud MERN local

> 🇬🇧 [English version](spec.md) — la version anglaise `spec.md` fait référence en cas de différence.
>
> **Spécification technique** — FSTE 2026/2027, IoT & Interfaçage (Pr. I. Nadim)
> Équipe de 2 · 3 sprints pour le Challenge I + 2 sprints pour le Challenge II · Suivi : [`task-fr.md`](task-fr.md) + tableau de bord ([`board/index.html`](board/index.html))
> Version 2.0 — 2026-12-17 (Partie I = Challenge I, v1.0 2026-12-10 · [Partie II](#partie-ii--challenge-ii--sécuriser-ledge-le-fog-et-le-mobile) = Challenge II · [Partie III](#partie-iii--challenge-iii--cloud-mern-local) = Challenge III, v3.0 2026-12-25)

---

## 1. Contexte

| TP | Ce que nous avons réalisé | Ce que nous réutilisons |
|---|---|---|
| **TP0** — React Native | Application Expo, écran en 5 zones (en-tête, recherche, cartes de statistiques, liste, boutons d'action) sur des données statiques `PARKING_DATA` | **Toute l'interface**, conservée telle quelle (exigence du sujet) |
| **TP1** — PlatformIO + Wokwi | Chaîne de compilation, Blink sur ESP32 | Le flux de travail `platformio.ini` / `wokwi.toml` / `diagram.json` |
| **TP2** — Place connectée | HC-SR04 + 2 LED, décision Edge (≤ 50 cm ⇒ occupée), API JSON, `parking.html` en **polling toutes les 3 s**, ngrok | `lireDistanceCm()`, `appliquerEtat()`, `connecterWiFi()`, boucle `millis()`, format du JSON |

**Limite de l'architecture du TP2 :** chaque client interroge chaque objet toutes les 3 s. Les changements apparaissent avec 0 à 3 s de retard, le trafic croît avec *clients × objets*, et il est impossible d'envoyer une commande à un objet.

**Objectif du Challenge I :** remplacer le polling par une architecture **événementielle et bidirectionnelle** :
**MQTT** entre les objets et le serveur Fog, et **WebSocket** entre le serveur Fog et le téléphone. Les capteurs et les actionneurs sont répartis sur **deux ESP32 simulés sur deux PC**.

---

## 2. Périmètre

### Dans le périmètre (évalué)
1. **PC 1 — Nœud des places :** 2 places (détection + 4 LED), publie les changements d'état via MQTT.
2. **PC 2 — Nœud d'accès :** s'abonne aux états des places, pilote le LCD1602 et les LED globales, actionne la barrière (servo) sur commande et publie l'état de la barrière.
3. **Serveur Fog :** broker Mosquitto + passerelle Node.js MQTT ⇄ WebSocket, qui maintient l'état consolidé.
4. **Application mobile :** interface du TP0 conservée, données en direct, nouvelle zone d'état barrière/global, et un bouton **« Ouvrir la barrière »** à la place de **« Simuler changement statut P01 »**.

### Hors périmètre (Challenge I)
- Matériel réel (tout tourne dans Wokwi).
- Lecteur de badge / contrôle d'accès (cité dans la description générale, mais pas dans le Challenge I).
- Authentification / TLS (réseau local uniquement — voir §10 risques). *L'authentification, les rôles et l'audit sont ajoutés au Challenge II (Partie II) ; TLS reste hors périmètre.*

---

## 3. Architecture

```
┌──────────────────────────┐                     ┌───────────────────────────────┐
│ PC 1 — Nœud des places    │                     │ PC 2 — Nœud d'accès            │
│ ESP32 (Wokwi)             │                     │ ESP32 (Wokwi)                  │
│ • HC-SR04 ×2 (P01, P02)   │                     │ • Servo SG90 (barrière)        │
│ • LED verte/rouge ×2      │                     │ • LCD1602 I2C                  │
│                           │                     │ • LED globales verte/rouge     │
└────────────┬─────────────┘                     └──────────────┬────────────────┘
             │ PUB parking/spaces/+/state                       │ SUB parking/spaces/+/state
             │ LWT parking/devices/pc1/status                   │ SUB parking/barrier/cmd
             │                                                  │ PUB parking/barrier/state
             ▼            MQTT (TCP 1883)                        ▼
      ┌──────────────────────────────────────────────────────────────────┐
      │ Serveur Fog (Node.js)                                              │
      │  Broker Mosquitto  ◄──►  Passerelle : client MQTT + état consolidé │
      │                            + serveur WebSocket (/ws)               │
      │                            + API REST (/api/…) + journal SQLite    │
      └──────────────────────────────────┬───────────────────────────────┘
                                         │ WebSocket (ws://<ip-fog>:3000/ws)
                                         │  ↓ instantanés d'état   ↑ commandes
                                         ▼
                              ┌────────────────────────┐
                              │ Smartphone — Expo Go    │
                              │ React Native (UI TP0)   │
                              └────────────────────────┘
```

### Principes de conception
- **L'Edge décide.** La décision LIBRE/OCCUPÉE reste sur PC 1, comme dans le TP2. PC 2 calcule **lui-même** le nombre de places libres à partir des topics des places : le LCD continue de fonctionner même si le serveur Fog est arrêté.
- **Source unique de vérité = les topics des places.** L'état global (« complet / non complet ») est *dérivé* sur PC 2 (pour le LCD et les LED) et sur le serveur Fog (pour l'application). Il n'est jamais publié comme un fait indépendant, donc les deux vues ne peuvent pas diverger.
- **Pousser, jamais interroger.** Les objets publient **uniquement sur changement**. Le serveur Fog pousse vers le téléphone **uniquement sur changement**. La seule activité périodique est l'échantillonnage des capteurs dans PC 1.
- **Les retardataires reçoivent l'état courant.** Les topics d'état sont **retained**, et le serveur Fog envoie un instantané complet dès qu'un client WebSocket se connecte.

### Déploiement (équipe de 2 = 2 ordinateurs + téléphones)

| Machine | Fait tourner |
|---|---|
| Ordinateur A — Badr | Simulation PC 1 (Wokwi dans VS Code) |
| Ordinateur B — Ayoub | Simulation PC 2 (Wokwi dans VS Code) **+ serveur Fog** (Mosquitto + Node.js) |
| Téléphone | Application Expo Go, sur le **même Wi-Fi** que l'ordinateur B |

> Le sujet prévoit un « PC (Fog & Cloud) » séparé. Avec 2 membres, nous l'hébergeons sur l'ordinateur B. L'architecture ne change pas : le serveur Fog est joint par son adresse IP, il peut donc être déplacé sur une troisième machine sans modifier le code.

> **Branches Git :** chaque ordinateur récupère sa branche. `pc1` = ordinateur A (Badr) : firmware PC 1 (`firmware/pc1-places`). `pc2` = ordinateur B (Ayoub) : firmware PC 2 (`firmware/pc2-access`), serveur Fog (`fog/`) et application (`mobile/`). Les deux branches partagent la documentation et ne modifient pas les mêmes fichiers, donc elles se fusionnent sans conflit.

---

## 4. PC 1 — Nœud des places (ESP32 / Wokwi)

### 4.1 Brochage

| Composant | `type` Wokwi | id | Broche(s) ESP32 |
|---|---|---|---|
| ESP32 DevKit C v4 | `board-esp32-devkit-c-v4` | `esp` | — |
| HC-SR04 — place P01 | `wokwi-hc-sr04` | `us1` | TRIG **5**, ECHO **18** (comme au TP2) |
| HC-SR04 — place P02 | `wokwi-hc-sr04` | `us2` | TRIG **19**, ECHO **23** |
| LED verte P01 (libre) | `wokwi-led` | `led1g` | **26** via 1 kΩ (comme au TP2) |
| LED rouge P01 (occupée) | `wokwi-led` | `led1r` | **27** via 1 kΩ (comme au TP2) |
| LED verte P02 (libre) | `wokwi-led` | `led2g` | **25** via 1 kΩ |
| LED rouge P02 (occupée) | `wokwi-led` | `led2r` | **33** via 1 kΩ |

### 4.2 Comportement
1. Toutes les **200 ms**, mesurer la distance de chaque place (`lireDistanceCm(trig, echo)`, généralisée depuis le TP2).
2. Décision brute : `distance ≤ 50 cm ⇒ OCCUPEE`, sinon `LIBRE` (même seuil qu'au TP2). Pas d'écho (999) ⇒ `LIBRE`.
3. **Anti-rebond :** un nouvel état n'est accepté qu'après **2 lectures identiques consécutives** (≈ 400 ms), pour éviter les oscillations autour du seuil.
4. Lors d'un changement accepté :
   - mettre à jour immédiatement les LED de la place (rouge allumée / verte éteinte si occupée, l'inverse si libre) ;
   - **publier** sur `parking/spaces/<id>/state` (QoS 1, **retained**).
5. À la (re)connexion au broker : publier `online` sur le topic de statut, puis **republier les deux états courants** pour que les valeurs retenues soient à jour.

### 4.3 Structure du code
```cpp
struct Place { const char* id; uint8_t trig, echo, ledFree, ledOcc;
               bool occupee; uint8_t stableCount; float distance; };
Place places[2] = { {"P01", 5, 18, 26, 27}, {"P02", 19, 23, 25, 33} };
```
Pas de `delay()` dans `loop()` : utiliser des minuteries `millis()` (TP2 étape 5) et appeler `mqtt.loop()` à chaque itération.

---

## 5. PC 2 — Nœud d'accès (ESP32 / Wokwi)

### 5.1 Brochage

| Composant | `type` Wokwi | id | Broche(s) ESP32 |
|---|---|---|---|
| ESP32 DevKit C v4 | `board-esp32-devkit-c-v4` | `esp` | — |
| LCD1602 I2C | `wokwi-lcd1602` (`"pins": "i2c"`) | `lcd` | SDA **21**, SCL **22**, adresse **0x27** |
| Servo SG90 | `wokwi-servo` | `servo` | PWM **13** |
| LED globale verte (non complet) | `wokwi-led` | `ledg` | **26** via 1 kΩ |
| LED globale rouge (complet) | `wokwi-led` | `ledr` | **27** via 1 kΩ |

### 5.2 Comportement
1. S'abonner à `parking/spaces/+/state` et `parking/barrier/cmd` (QoS 1).
2. Tenir une table locale `{P01: LIBRE|OCCUPEE|INCONNU, P02: …}`. `libres = nombre de LIBRE`.
3. **LED globales :** `libres == 0` ⇒ rouge allumée, verte éteinte (« COMPLET ») ; sinon verte allumée, rouge éteinte.
4. **LCD** (rafraîchi uniquement sur changement) :
   ```
   Places: 1/2 libre     ← ou "PARKING COMPLET"
   Barriere: FERMEE      ← ou "OUVERTE"
   ```
5. **Barrière :**
   - `OUVRIR` → servo à **90°**, publier `OUVERTE` ;
   - `FERMER` → servo à **0°**, publier `FERMEE` ;
   - **fermeture automatique après 5 s** (paramètre `AUTO_CLOSE_MS`) → publier `FERMEE` ;
   - un `OUVRIR` reçu alors que la barrière est déjà ouverte relance la minuterie de 5 s ;
   - au démarrage : servo à 0°, publier `FERMEE`.
6. À la (re)connexion : publier `online` sur son topic de statut, republier l'état de la barrière et se réabonner.

---

## 6. Contrat MQTT

Broker : **Mosquitto 2.x** sur la machine Fog, port **1883**, anonyme (réseau local uniquement).
Bibliothèque cliente sur ESP32 : **`256dpi/MQTT`** (arduino-mqtt), choisie car elle gère la **publication en QoS 1 + retain + LWT**. PubSubClient ne sait *publier* qu'en QoS 0.

| Topic | Éditeur | Abonnés | QoS | Retained | Contenu |
|---|---|---|---|---|---|
| `parking/spaces/P01/state` | PC 1 | PC 2, Fog | 1 | **oui** | `{"place":"P01","etat":"OCCUPEE","distance":23.4,"seuil":50}` |
| `parking/spaces/P02/state` | PC 1 | PC 2, Fog | 1 | **oui** | même format |
| `parking/barrier/state` | PC 2 | Fog | 1 | **oui** | `{"etat":"OUVERTE","source":"mobile"}` · `etat ∈ {OUVERTE, FERMEE}` · `source ∈ {mobile, auto, boot}` |
| `parking/barrier/cmd` | Fog | PC 2 | 1 | **non** ⚠ | `{"action":"OUVRIR","source":"mobile","reqId":"a1b2"}` · `action ∈ {OUVRIR, FERMER}` |
| `parking/devices/pc1/status` | PC 1 (+ LWT) | Fog | 1 | **oui** | `online` / `offline` |
| `parking/devices/pc2/status` | PC 2 (+ LWT) | Fog | 1 | **oui** | `online` / `offline` |

**Justification des choix**
- **États des places et de la barrière : QoS 1 + retained.** Un état ne doit pas être perdu, et un abonné qui se connecte plus tard (redémarrage de PC 2, du serveur Fog) doit recevoir immédiatement la valeur *courante*, sans attendre le prochain changement.
- **Commandes : QoS 1, NON retained.** Un `OUVRIR` retenu serait rejoué à PC 2 à chaque reconnexion et ouvrirait la barrière tout seul.
- **LWT (Last Will, « dernière volonté ») :** si un ESP32 disparaît, le broker publie `offline` à sa place. L'application affiche alors ses places **HORS LIGNE**, le même état gris qu'au TP2.
- Le contenu des places garde le **format JSON du TP2** (`place`, `etat`, `distance`, `seuil`). Les données sont les mêmes ; seul le transport passe de *pull* à *push*.

---

## 7. Serveur Fog (Node.js)

### 7.1 Technologies
Node.js ≥ 20 · `mqtt` (MQTT.js) · `ws` · `express` · `better-sqlite3`. Un seul serveur HTTP sur le port **3000** sert à la fois le REST (`/api/*`) et le WebSocket (`/ws`).

### 7.2 État consolidé (en mémoire)
```json
{
  "places": [
    {"id":"P01","etat":"OCCUPEE","distance":23.4,"online":true,"updatedAt":"2026-12-12T10:15:02.120Z"},
    {"id":"P02","etat":"LIBRE","distance":120.0,"online":true,"updatedAt":"…"}
  ],
  "global":  {"total":2,"libres":1,"occupees":1,"horsLigne":0,"complet":false},
  "barrier": {"etat":"FERMEE","source":"auto","updatedAt":"…"},
  "devices": {"pc1":"online","pc2":"online"},
  "serverTime": "…"
}
```
Règles : `complet = (libres == 0 && horsLigne == 0)`. Une place est comptée en `horsLigne` (ni libre ni occupée) quand son objet est `offline` ou quand aucun état n'a encore été reçu pour elle. Un objet dont le statut n'a jamais été reçu vaut `"unknown"`.

### 7.3 Contrat WebSocket (`ws://<ip-fog>:3000/ws`)

| Sens | Message | Quand |
|---|---|---|
| serveur → app | `{"type":"state","data":<état consolidé>}` | à la connexion, puis à **chaque** changement |
| app → serveur | `{"type":"command","target":"barrier","action":"OUVRIR","reqId":"a1b2"}` | l'utilisateur appuie sur « Ouvrir la barrière » |
| serveur → app | `{"type":"ack","reqId":"a1b2","ok":true}` | commande publiée sur MQTT |
| serveur → app | `{"type":"ack","reqId":"a1b2","ok":false,"error":"PC2 offline"}` | PC 2 hors ligne / commande invalide |

Envoyer **l'instantané complet** à chaque fois (plutôt que des différences) est un choix délibéré : l'état ne fait que quelques centaines d'octets, et l'application reste sans état propre, donc impossible à désynchroniser.

### 7.4 API REST (débogage, persistance, statistiques)
| Méthode | Route | Rôle |
|---|---|---|
| GET | `/api/state` | état consolidé courant (identique à l'instantané WS) |
| GET | `/api/events?limit=50` | derniers événements MQTT (journal) |
| GET | `/api/stats` | taux d'occupation par place aujourd'hui, nombre d'ouvertures de la barrière |
| POST | `/api/barrier/open` | tester la chaîne de commande sans le téléphone |

### 7.5 Persistance (SQLite `fog/data/parking.db`)
```sql
CREATE TABLE events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,            -- heure ISO de réception
  topic TEXT NOT NULL,
  subject TEXT,                -- P01 / P02 / barrier / pc1 / pc2
  value TEXT NOT NULL          -- OCCUPEE / LIBRE / OUVERTE / FERMEE / online / offline
);
```

---

## 8. Application mobile (React Native / Expo)

### 8.1 Ce qui reste (interface du TP0, inchangée)
En-tête · `TextInput` de recherche · 3 cartes de statistiques (Total / Libres / Occupées) · `FlatList` des places · bouton principal « Voir sur la carte ». Mêmes styles, couleurs et mise en page Flexbox (§ TP0 Tâche 1).

### 8.2 Ce qui change

| TP0 | Challenge I |
|---|---|
| constante `PARKING_DATA` (P01…P05) | `state.places` en direct via le WebSocket (P01, P02) |
| statistiques calculées sur des données fictives | calculées à partir de `state.global` |
| ligne : `• P01 - Libre (120m)` | ligne : `• P01 - Libre (120.0 cm)`, `Hors ligne` en gris quand l'objet est déconnecté |
| — | **Nouvelle zone d'état** (entre les statistiques et la liste) : `Barrière : FERMÉE` · `Parking : NON COMPLET`, plus un petit voyant de connexion (en direct / reconnexion) |
| « Simuler changement statut P01 » | **« Ouvrir la barrière »** → envoie la commande WS. Désactivé en attendant l'accusé de réception ou quand la connexion est perdue ; affiche le résultat |

### 8.3 Organisation du code
```
mobile/
├── src/app/_layout.tsx, index.tsx
├── components/  StatCard.tsx, ParkingSpotRow.tsx, StatusPanel.tsx, BarrierButton.tsx
├── hooks/       useParkingSocket.ts   ← WebSocket + reconnexion auto (nouvel essai toutes les 2 s)
└── config.ts    FOG_WS_URL = process.env.EXPO_PUBLIC_FOG_WS ?? "ws://192.168.x.x:3000/ws"
```
Aucun `setInterval` + `fetch` nulle part : les supprimer est tout l'objet du challenge.

---

## 9. Critères de recette (alignés sur la grille d'évaluation)

| # | Livrable | Test | Résultat attendu |
|---|---|---|---|
| A1 | PC 1 | curseur P01 de 120 → 25 cm | P01 rouge allumée / verte éteinte ; message MQTT sur `parking/spaces/P01/state` |
| A2 | PC 1 | curseur P02 de 25 → 120 cm | P02 verte allumée / rouge éteinte ; message publié une seule fois (pas d'oscillation) |
| A3 | PC 1 | `mosquitto_sub -v -t 'parking/#'` lancé *après* les changements | états retenus reçus immédiatement |
| B1 | PC 2 | P01 + P02 occupées | LCD `PARKING COMPLET`, LED globale rouge allumée |
| B2 | PC 2 | libérer une place | LCD `Places: 1/2 libre`, LED globale verte allumée |
| B3 | PC 2 | `mosquitto_pub -t parking/barrier/cmd -m '{"action":"OUVRIR"}'` | servo → 90°, `OUVERTE` publié, fermeture auto après 5 s, `FERMEE` publié |
| C1 | MQTT + WS | changement de capteur → téléphone | le téléphone se met à jour en **< 1 s**, sans aucune requête HTTP dans le journal Fog |
| C2 | MQTT + WS | bouton du téléphone → barrière | le servo bouge en **< 1 s**, l'application affiche `OUVERTE` puis `FERMÉE` |
| C3 | MQTT + WS | arrêter la simulation PC 1 | l'application affiche P01/P02 **Hors ligne** (LWT) |
| D1 | App | comparaison visuelle avec la figure 1 du TP0 | même disposition en 5 zones, mêmes couleurs et styles |
| D2 | App | zone d'état | barrière + état global en direct |
| D3 | App | arrêter puis relancer le serveur Fog | l'application se reconnecte seule et reçoit l'instantané |

---

## 10. Risques & parades

| Risque | Impact | Parade |
|---|---|---|
| **L'ESP32 Wokwi ne peut pas joindre le broker** (le TP2 ne redirigeait que le trafic *entrant*). Doc Wokwi : joindre votre PC (`host.wokwi.internal`) ou le réseau local nécessite la *passerelle privée*, indiquée comme réservée aux utilisateurs payants ; la *passerelle publique* gratuite n'accède qu'à Internet | Bloque tout | **Spike en premier au Sprint 1** ([SP-11](docs/spikes/SP-11-wokwi-mqtt.md), firmware `firmware/spike-mqtt`). Essayer `host.wokwi.internal:1883` (même PC), puis l'IP LAN de l'ordinateur B. Repli : Mosquitto local sur l'ordinateur A **relié en pont (bridge)** au broker Fog, ou broker public (`test.mosquitto.org`) avec un préfixe de topic unique |
| Mosquitto 2.x n'écoute que sur localhost par défaut | Clients distants refusés | `listener 1883 0.0.0.0` + `allow_anonymous true` dans `mosquitto.conf` |
| Le téléphone ne joint pas le serveur Fog | Application vide | Même Wi-Fi (ou point d'accès de l'ordinateur) ; règle de pare-feu pour TCP 3000 / 1883 ; IP renseignée dans `EXPO_PUBLIC_FOG_WS` |
| Le Wi-Fi de l'université isole les clients | Démo impossible | Utiliser le partage de connexion d'un téléphone auquel tous les appareils se connectent ; testé avant la démo |
| Commande retenue rejouée | La barrière s'ouvre toute seule | Les commandes ne sont **jamais** retenues (§6) |
| Pas d'authentification sur le broker | N'importe qui sur le réseau peut ouvrir la barrière | Accepté pour le Challenge I ; **réalisé au Challenge II** : `password_file` + ACL Mosquitto (§15) |

---

## 11. Organisation du dépôt

```
IoT/
├── spec.md / spec-fr.md     ← ce document (EN / FR)
├── task.md / task-fr.md     ← backlog & sprints (task.md = source de vérité du tableau)
├── board/index.html         ← tableau de suivi (lit task.md)
├── firmware/
│   ├── pc1-places/          platformio.ini · wokwi.toml · diagram.json · src/main.cpp
│   └── pc2-access/          platformio.ini · wokwi.toml · diagram.json · src/main.cpp
├── fog/
│   ├── mosquitto/mosquitto.conf
│   ├── src/  index.js · mqttBridge.js · wsServer.js · state.js · db.js · api.js
│   └── package.json
├── mobile/                  application Expo (issue du TP0)
└── docs/                    sujets PDF, captures d'écran, diapositives hebdomadaires
```

---

## 12. Questions ouvertes pour l'enseignant

1. Quand le parking est **complet**, le bouton manuel « Ouvrir la barrière » doit-il quand même l'ouvrir (forçage opérateur) ? *Choix actuel : oui.*
2. La **fermeture automatique après 5 s** est-elle acceptable, ou l'application doit-elle aussi avoir un bouton « Fermer » ? *Choix actuel : fermeture automatique, avec `FERMER` prévu dans le protocole.*
3. Héberger le serveur Fog sur l'ordinateur du PC 2 est-il acceptable pour une équipe de 2 ?
4. L'API REST et la base de données sont-elles attendues dès le Challenge I, ou réservées à un challenge suivant ? *Choix actuel : version minimale au Sprint 2.*

---
---

# Partie II — Challenge II : sécuriser l'Edge, le Fog et le mobile

> Sujet : [`docs/subjects/Mini-Projet Smart Parking — Challenge II.pdf`](docs/subjects/) · Prérequis : la boucle nominale du Challenge I fonctionne (Partie I, §9).
> Version 2.0 — 2026-12-17 · Sprints 4–5 dans [`task-fr.md`](task-fr.md)

## 13. Objectifs

Le Challenge II conserve tout le système du Challenge I et ajoute la **sécurité**, un **verrouillage de la barrière à saturation**, des **rôles** et un **journal d'audit global**.

| Couche | Risque (sujet) | Ce que nous implémentons | Section |
|---|---|---|---|
| **Edge** (ESP32 / Wokwi) | usurpation, écriture non autorisée | un **compte MQTT par objet** + **ACL par topic** sur Mosquitto ; identifiants dans un `secrets.h` ignoré par git ; **journal local** sur chaque ESP32, transmis au Fog | §15 |
| **Fog** (Mosquitto, Node.js, WS, BD) | coupure silencieuse, accès barrière, rafale, saturation, donnée fausse | **LWT** pour chaque objet et pour le Fog lui-même ; **jetons + rôles** (client / admin) ; **anti-rafale** ; **blocage de la barrière** si `occupees ≥ capacite_totale` (hors sortie et urgence) ; contrôle **bornes + rebond** des données capteur ; **journal d'audit central** en SQLite | §16–17 |
| **Mobile** (React Native / Expo Go) | secrets exposés, vues, erreurs et coupures | aucun secret dans le code source (`.env`, jeton admin dans **SecureStore**) ; **vue client / vue admin** ; **console d'audit** filtrable pour l'admin uniquement (rejet côté Fog sinon) ; messages d'erreur lisibles ; reprise propre ; **trace locale** sur le téléphone | §18 |

**Inchangé par rapport à la Partie I :** brochages (§4.1, §5.1), noms et contenus des topics (§6), état consolidé (§7.2), interface TP0 en 5 zones (§8.1).

## 14. Architecture de sécurité

```
            secrets.h (ignoré par git)                    fog/.env (ignoré par git)
            compte pc1 / pc2 + mot de passe               mots de passe MQTT · CLIENT_TOKEN · ADMIN_TOKEN
                     │                                              │
┌──────────┐ MQTT + login   ┌───────────────────────────────┐  ws://…/ws?token=…  ┌────────────────────┐
│ PC 1     │───────────────►│ Mosquitto                     │◄───────────────────►│ App — vue client   │
│ PC 2     │◄──────────────►│  password_file + acl_file     │  (CLIENT_TOKEN)     │ (jeton du .env)    │
└──────────┘ ACL par topic  │  fichier log ─┐               │                     ├────────────────────┤
  journal local (tampon     │               ▼               │  (ADMIN_TOKEN)      │ App — vue admin    │
  circulaire) → parking/    │ Fog (Node.js)                 │◄───────────────────►│ jeton dans SecureStore│
  logs/pcX                  │  rôles · anti-rafale          │                     │ + console d'audit  │
                            │  blocage capacité · contrôles │                     └────────────────────┘
                            │  audit (SQLite) ──► admin     │       les deux vues : trace locale (AsyncStorage)
                            └───────────────────────────────┘
```

**Défense en profondeur pour la barrière.** Seul le compte `fog` peut publier sur `parking/barrier/cmd` (ACL). Le Fog ne le fait que pour une application authentifiée dont le rôle autorise l'action, après les contrôles anti-rafale et de capacité. PC 2 refuse aussi une ouverture pour *entrée* quand son propre comptage indique que le parking est complet.

**Hors périmètre :** TLS (les mots de passe circulent en clair sur le réseau local ; acceptable pour le prototype, voir §20), comptes utilisateurs avec identifiant/mot de passe dans l'application (2 jetons statiques suffisent à montrer la séparation des rôles).

## 15. Edge — comptes MQTT, ACL et journaux locaux

### 15.1 Comptes et ACL (`fog/mosquitto/acl`)

`allow_anonymous false` : chaque client doit s'authentifier. Les mots de passe viennent de `fog/.env` ; `npm run users` les transforme en `fog/mosquitto/passwd` (empreintes PBKDF2-SHA512, format `$7$` de Mosquitto). Aucun de ces deux fichiers n'est versionné.

| Compte | Utilisé par | Lecture | Écriture |
|---|---|---|---|
| `pc1` | PC 1 | — | `parking/spaces/+/state` · `parking/devices/pc1/status` · `parking/logs/pc1` |
| `pc2` | PC 2 | `parking/spaces/+/state` · `parking/barrier/cmd` | `parking/barrier/state` · `parking/devices/pc2/status` · `parking/logs/pc2` |
| `fog` | serveur Fog | `parking/#` | `parking/barrier/cmd` · `parking/devices/fog/status` |
| `observer` | débogage humain (`mosquitto_sub`) | `parking/#` | — |

Conséquences : PC 1 ne peut pas ouvrir la barrière, PC 2 ne peut pas inventer une place, personne d'autre que le Fog ne peut envoyer de commande, et un client anonyme est refusé dès la connexion. Une publication refusée est **supprimée par le broker** et écrite dans son journal (`Denied PUBLISH from …`) ; le Fog lit ce journal et en fait une entrée d'audit (§17.3).

### 15.2 Identifiants sur l'ESP32

`firmware/<pc>/include/secrets.h` (ignoré par git) contient `MQTT_HOST`, `MQTT_USER`, `MQTT_PASSWORD`. Un `secrets.example.h` versionné montre le format. `mqtt.connect(clientId, user, password)`. En cas de connexion refusée (mauvais mot de passe), l'objet journalise `ERREUR auth` localement et réessaie toutes les 3 s.

### 15.3 Journal local (les deux ESP32)

Chaque nœud garde les **20 derniers événements** en RAM (tampon circulaire) et affiche chacun sur le moniteur série :
```
[  12.4 s] COUPURE    mqtt        connexion perdue
[  15.5 s] CONNEXION  mqtt        reconnecte apres 3.1 s
[  15.6 s] TENTATIVE  HC-SR04 P01 ANOMALIE distance hors bornes : 512.0 cm
```
Les événements qui n'ont pas pu être envoyés (broker indisponible) sont **envoyés au retour de la connexion**, sur `parking/logs/<pc>` (QoS 1, non retenu) :
```json
{"categorie":"COUPURE","resultat":"","objet":"mqtt","typeObjet":"capteur","message":"connexion perdue","age":3100}
```
`age` = millisecondes entre l'événement et son envoi : le Fog date l'événement à `maintenant - age`, donc une coupure est placée au bon moment même si elle est signalée en retard.

| Nœud | Événements journalisés |
|---|---|
| PC 1 | démarrage · Wi-Fi perdu / retrouvé · MQTT perdu / retrouvé (avec la durée) · connexion MQTT refusée · mesure hors bornes (`> 400 cm` et pas « pas d'écho ») |
| PC 2 | démarrage · Wi-Fi / MQTT perdu / retrouvé · connexion refusée · commande invalide · entrée refusée car complet (garde Edge) · barrière ouverte / fermée · message de place invalide |

## 16. Fog — rôles, règles de la barrière, contrôle des données

### 16.1 Jetons et rôles (`fog/.env`)

| Rôle | Comment | Peut |
|---|---|---|
| `client` | WS `ws://<fog>:3000/ws?token=<CLIENT_TOKEN>` | voir l'état temps réel ; ouvrir la barrière pour une **ENTREE** ou une **SORTIE** ; recevoir les réponses à *ses propres* commandes |
| `admin` | idem avec `<ADMIN_TOKEN>` (REST : `Authorization: Bearer <ADMIN_TOKEN>`) | tout ce que peut un client + ouverture d'**URGENCE**, **FERMER**, le **journal d'audit** (temps réel + filtres) |
| aucun / mauvais jeton | — | connexion refusée (code de fermeture WS `4001`), journalisée `ERREUR` / `DENIED` |

Le serveur répond à chaque connexion acceptée par `{"type":"hello","role":"client"|"admin"}`.

### 16.2 Commande de la barrière

App → Fog : `{"type":"command","target":"barrier","action":"OUVRIR","motif":"ENTREE","reqId":"a1b2"}` · `action ∈ {OUVRIR, FERMER}` · `motif ∈ {ENTREE, SORTIE, URGENCE}`

Le Fog vérifie, **dans cet ordre**, et s'arrête au premier échec :

| # | Contrôle | Refus (`ack.code`) | Audit |
|---|---|---|---|
| 1 | message bien formé, action / motif connus | `INVALID` | TENTATIVE · ANOMALIE |
| 2 | le rôle l'autorise (`URGENCE` et `FERMER` = admin uniquement) | `DENIED` | TENTATIVE · DENIED |
| 3 | **anti-rafale** : au plus 1 commande toutes les **3 s** par connexion | `RATE_LIMITED` | TENTATIVE · RATE_LIMITED |
| 4 | **blocage capacité** : `OUVRIR` + `ENTREE` refusé si `occupees ≥ capacite_totale` | `FULL` | TENTATIVE · DENIED (« parking complet ») |
| 5 | PC 2 en ligne | `OFFLINE` | ERREUR |
| 6 | publication sur `parking/barrier/cmd`, puis attente du `parking/barrier/state` de PC 2 (**3 s** max) | `TIMEOUT` | ERREUR |
| ✓ | PC 2 a confirmé | `ok: true` | TENTATIVE · OK |

`capacite_totale` = `CAPACITE_TOTALE` dans `.env` (2 par défaut). `SORTIE` et `URGENCE` ne sont jamais bloquées par la capacité : une voiture doit toujours pouvoir sortir, et un opérateur doit pouvoir ouvrir en cas d'urgence.

Commande publiée vers PC 2 : `{"action":"OUVRIR","motif":"ENTREE","source":"mobile","reqId":"a1b2"}` (`source` = `mobile`, `admin` ou `api`).

### 16.3 Contrôle des données des objets (« données fausses »)

Un message sur `parking/spaces/<id>/state` est **rejeté** (état inchangé, audit `TENTATIVE · ANOMALIE`) si :
- `<id>` n'est pas une place connue (P01, P02) ;
- `etat` n'est pas `LIBRE` / `OCCUPEE`, ou `distance` n'est pas un nombre ;
- `distance` est hors des bornes du HC-SR04, **2 – 400 cm** (999 = « pas d'écho » est accepté) ;
- `etat` ne correspond pas à `distance` et `seuil` (ex. `OCCUPEE` avec 300 cm).

**Rebond :** si une place change de nouveau d'état moins de **1 s** après son changement précédent, le changement est appliqué (il peut être réel) mais journalisé `TENTATIVE · ANOMALIE` « rebond ». L'anti-rebond de PC 1 (≈ 400 ms) rend ce cas rare ; une série de rebonds signale un capteur défectueux ou une usurpation.

Même principe pour `parking/barrier/state` (`etat ∈ {OUVERTE, FERMEE}`).

### 16.4 Coupures

| Quoi | Comment c'est détecté | Audit |
|---|---|---|
| PC 1 / PC 2 disparaît | le broker publie leur **LWT** `offline` | COUPURE « chute brutale (LWT) » |
| PC 1 / PC 2 revient | `online` après `offline` | CONNEXION « reconnexion » |
| le Fog disparaît | LWT du Fog `parking/devices/fog/status = offline` (vu par `observer` / journaux de PC 2) + entrée « arrêt » lors d'un arrêt propre | COUPURE |
| le Fog perd le broker | événements `offline` / `reconnect` de MQTT.js | ERREUR « broker indisponible », puis CONNEXION |
| une application se connecte / part | `connection` / `close` WS (code 1000/1001 = normal, autre = brutal) | CONNEXION / COUPURE |

## 17. Journal d'audit global

### 17.1 Entrée

| Champ | Valeurs |
|---|---|
| `ts` | heure ISO de l'événement |
| `categorie` | `CONNEXION` · `COUPURE` · `TENTATIVE` · `ERREUR` |
| `resultat` | `OK` · `DENIED` · `RATE_LIMITED` · `ANOMALIE` · vide (connexions, coupures, erreurs) |
| `source` | `PC1` · `PC2` · `FOG` · `MOBILE` · `INCONNU` (objet non autorisé) |
| `objet` | l'objet lui-même, pas seulement son conteneur : `HC-SR04 P01`, `servo barriere`, `mosquitto`, `fog`, `app 192.168.1.30 (client)`… |
| `typeObjet` | `capteur` · `actionneur` · `broker` · `serveur Fog` · `client mobile` |
| `message` | description lisible, en français (affichée telle quelle dans l'application) |

### 17.2 Stockage et accès

- SQLite `fog/data/parking.db`, table `audit` (une colonne par champ), à côté de la table `events` de la Partie I. Chaque entrée est aussi affichée dans la console du Fog (trace locale).
- **Admin en WS :** à la connexion, les 200 dernières entrées `{"type":"audit","entries":[…]}`, puis chaque nouvelle `{"type":"audit-entry","entry":{…}}`.
- **Admin en REST :** `GET /api/audit?categorie=TENTATIVE&source=PC1&limit=100` avec `Authorization: Bearer <ADMIN_TOKEN>`.
- **Client :** aucun accès. Un message WS client `{"type":"audit-query"}` ou un appel REST sans le jeton admin est **rejeté par le Fog** (`{"type":"error","code":"DENIED"}` / HTTP 403) et lui-même journalisé `TENTATIVE · DENIED`.

### 17.3 Catalogue des événements

| Événement | categorie | resultat | source | objet |
|---|---|---|---|---|
| objet `online` (première fois / après offline) | CONNEXION | | PC1 / PC2 | `ESP32 PC1` |
| LWT `offline` d'un objet | COUPURE | | PC1 / PC2 | `ESP32 PC1` |
| broker : client authentifié | CONNEXION | | selon le compte | identifiant client |
| broker : connexion refusée (`not authorised`) | ERREUR | DENIED | INCONNU | identifiant client |
| broker : `Denied PUBLISH` | TENTATIVE | DENIED | selon le compte (`INCONNU` si ce n'est pas un objet) | topic |
| journal local d'un objet (`parking/logs/pcX`) | tel qu'envoyé | tel qu'envoyé | PC1 / PC2 | tel qu'envoyé |
| message de place invalide / hors bornes | TENTATIVE | ANOMALIE | PC1 | `HC-SR04 Pxx` |
| rebond | TENTATIVE | ANOMALIE | PC1 | `HC-SR04 Pxx` |
| commande barrière OK / refusée / limitée | TENTATIVE | OK / DENIED / RATE_LIMITED | MOBILE | `app <ip> (<rôle>)` |
| PC 2 hors ligne / délai dépassé | ERREUR | | FOG | `servo barriere` |
| application connectée / déconnectée / mauvais jeton | CONNEXION / COUPURE / ERREUR | / / DENIED | MOBILE | `app <ip>` |
| un client demande l'audit | TENTATIVE | DENIED | MOBILE | `app <ip> (client)` |
| démarrage / arrêt du Fog | CONNEXION / COUPURE | | FOG | `fog` |
| Fog ↔ broker perdu / retrouvé | ERREUR / CONNEXION | | FOG | `mosquitto` |

Le journal du broker est lu dans `fog/mosquitto/log/mosquitto.log` (chemin `MOSQUITTO_LOG` dans `.env`). Le Fog tient une table `identifiant client → compte` à partir des lignes `New client connected … u'pc1'`.

## 18. Mobile — secrets, vues, messages, trace locale

### 18.1 Secrets
- `mobile/.env` (ignoré par git, copie de `.env.example`) : `EXPO_PUBLIC_FOG_TOKEN=<CLIENT_TOKEN>` et éventuellement `EXPO_PUBLIC_FOG_URL`. Rien de secret dans le code source.
- Les valeurs `EXPO_PUBLIC_*` se retrouvent dans le bundle JavaScript. C'est pourquoi **seul le jeton client, à faibles privilèges,** y est placé. Le **jeton admin** est saisi une fois sur l'écran admin et stocké avec **`expo-secure-store`** (Keychain / Keystore). Il n'est jamais écrit dans un fichier.

### 18.2 Vues

| Écran | Route | Qui | Contenu |
|---|---|---|---|
| Client | `/` | tout le monde | interface TP0 en 5 zones + zone d'état (Partie I) · boutons barrière **Entrée** et **Sortie** · « Mes actions » (ses commandes et leur résultat) |
| Admin | `/admin` | jeton admin | formulaire du jeton (une fois) · boutons admin **Urgence** / **Fermer** · **console d'audit** : liste temps réel, filtres par type (`CONNEXION`, `COUPURE`, `TENTATIVE`, `ERREUR`) et par source (`PC1`, `PC2`, `FOG`, `MOBILE`, `INCONNU`) |
| Trace locale | `/journal` | tout le monde | les 50 derniers événements locaux du téléphone (connexions, coupures, commandes, erreurs), conservés dans AsyncStorage |

L'écran client n'a aucun lien vers les données d'audit, et même une application modifiée n'obtient rien : le Fog vérifie le rôle (§17.2).

### 18.3 Messages lisibles et reprise propre

| Situation | Message affiché |
|---|---|
| WS en connexion / perdue | « Connexion au serveur Fog… » / « Connexion perdue — nouvelle tentative dans 2 s » |
| code de fermeture 4001 | « Accès refusé : jeton invalide (vérifiez mobile/.env) » — pas de nouvelle tentative automatique |
| ack `FULL` | « Parking complet : entrée refusée. La sortie reste possible. » |
| ack `RATE_LIMITED` | « Trop de demandes : patientez 3 s. » |
| ack `DENIED` | « Action réservée à l'administrateur. » |
| ack `OFFLINE` / `TIMEOUT` | « La barrière (PC 2) est hors ligne. » / « La barrière n'a pas répondu. » |

Reprise propre : à la reconnexion, l'application reçoit un nouvel état complet (Partie I). Une commande en attente d'accusé quand la connexion tombe est annulée localement (« commande annulée : connexion perdue ») au lieu de rester bloquée. Le bouton est désactivé tant que la connexion est perdue.

## 19. Critères de recette — Challenge II

| # | Test | Attendu |
|---|---|---|
| S1 | `mosquitto_pub -t parking/x -m a` (sans identifiant) | refusé `not authorised` ; audit `ERREUR · DENIED · INCONNU` |
| S2 | compte `pc1`, publication sur `parking/barrier/cmd` | supprimée par le broker ; la barrière ne bouge pas ; audit `TENTATIVE · DENIED · PC1` |
| S3 | PC 1 avec un mauvais mot de passe | moniteur série de PC 1 `ERREUR auth` ; audit `ERREUR` |
| S4 | arrêter PC 1, le relancer | audit `COUPURE` (LWT), puis `CONNEXION reconnexion` ; journal local de PC 1 envoyé après la reconnexion |
| S5 | P01 + P02 occupées, le client appuie sur **Entrée** | « Parking complet » ; la barrière reste fermée ; audit `TENTATIVE · DENIED` |
| S6 | idem, le client appuie sur **Sortie** / l'admin sur **Urgence** | la barrière s'ouvre ; audit `TENTATIVE · OK` |
| S7 | le client appuie 3 fois de suite | 2e et 3e : « Trop de demandes » ; audit `RATE_LIMITED` |
| S8 | publier (compte `pc1`) P01 `OCCUPEE` avec 300 cm, ou une distance de 900 | état inchangé ; audit `TENTATIVE · ANOMALIE` |
| S9 | vue client | aucun audit nulle part ; `audit-query` → `DENIED` |
| S10 | vue admin | audit en temps réel ; le filtre `TENTATIVE` + `PC1` n'affiche que celles-ci |
| S11 | `git grep` des mots de passe / du jeton admin | rien trouvé (seulement les valeurs factices des `*.example`) |
| S12 | arrêter le Fog, le relancer | app : message lisible, puis reprise seule ; audit `COUPURE fog` / `CONNEXION fog` ; la trace locale du téléphone montre la coupure |
| S13 | PC 2 arrêté, l'admin appuie sur **Urgence** | « La barrière (PC 2) est hors ligne » ; audit `ERREUR` |

`fog/tools/scenarios.js` joue automatiquement S1, S2, S7, S8, S9 et le cas du mauvais jeton, pour la démo.

## 20. Limites (documentées)

| Limite | Pourquoi c'est accepté | Étape suivante |
|---|---|---|
| Pas de TLS : mots de passe MQTT et jetons en clair sur le réseau local | prototype local sur un point d'accès privé | Mosquitto `listener 8883` + certificats, `wss://` |
| Le jeton client est visible dans le bundle de l'application | il ne donne que des droits client ; le jeton admin n'est jamais embarqué | connexion par utilisateur, jetons à durée limitée (JWT) |
| Jetons statiques, sans expiration | 2 rôles suffisent pour le challenge | rotation des jetons |
| Anti-rafale par connexion (se reconnecter le remet à zéro) | simple à expliquer et à montrer | fenêtre par jeton / par IP |
| Journaux locaux en RAM sur l'ESP32 (perdus au redémarrage) | le Fog garde la copie centrale | stockage en flash (LittleFS) |

---

# Partie III — Challenge III : Cloud MERN local

> Version 3.0 — 2026-12-25 · Code : [`cloud/`](cloud/README-fr.md) · Suivi : Sprint 6 dans [`task-fr.md`](task-fr.md)

## 21. Objectifs

| # | Objectif | Réalisé par |
|---|---|---|
| A | Garder l'historique IoT et l'audit dans **MongoDB**, de façon fiable (ni perte, ni doublon), avec des index temporels | Fog → MQTT → serveur Cloud → MongoDB |
| B | **Tableau de bord React** : séries temporelles et filtres | `cloud/client` |
| C | **Chatbot d'explication** basé sur MongoDB, qui cite la source et l'heure | `cloud/server/chat.js` |
| D | **Script de seed** : 7 jours de données de démo variées | `cloud/server/seed.js` |

Tout tourne sur le PC du Fog (« Cloud local ») : MongoDB dans Docker, Express + React avec Node.js.
Le SQLite du Fog reste le stockage en direct ; MongoDB est le stockage long terme pour l'analyse.

## 22. Ingestion (A)

**Nouveaux topics** (publiés par le Fog juste après chaque écriture SQLite, QoS 1, **non retenus** : ce sont des événements, pas des états) :

| Topic | Contenu | Id unique |
|---|---|---|
| `parking/history` | `{id, ts, kind: place\|barrier\|device, subject, value, source, distance, global}` | `ev-<id SQLite>` |
| `parking/audit` | `{id, ts, categorie, resultat, source, objet, typeObjet, message}` | `au-<id SQLite>` |

**Comptes et ACL :** `fog` peut écrire les deux topics ; le nouveau compte `cloud` peut seulement les **lire** (mot de
passe `MQTT_PASS_CLOUD` dans `fog/.env`, haché par `npm run users`). `npm run test:acl` couvre les nouvelles cases.

**Fiabilité :**

1. session persistante (`clientId sp-cloud`, `clean: false`) : le broker garde les messages QoS 1 pendant que le Cloud est hors ligne ;
2. le PUBACK est envoyé **après** l'enregistrement dans MongoDB (`client.handleMessage`), nouvel essai toutes les 2 s si MongoDB est arrêté ;
3. enregistrement idempotent : `_id` = id du message, `updateOne` + `$setOnInsert` + `upsert` : un message renvoyé n'est enregistré qu'une fois.

**MongoDB** (`smartparking`) : collections `events` et `audit` ; index `{ts:-1}` sur les deux, `{subject:1, ts:-1}` sur
`events`, `{categorie:1, ts:-1}` sur `audit`.

## 23. API et tableau de bord (B)

Express sur `127.0.0.1:4100` ; chaque route prend `?from=&to=` (dates ISO, par défaut : les dernières 24 h).

| Route | Renvoie |
|---|---|
| `GET /api/health` | état MongoDB / MQTT, nombres |
| `GET /api/summary` | nombres par catégorie et résultat, ouvertures, changements de place |
| `GET /api/series/occupancy` | `[{t, occupees, libres, horsLigne}]` un point par changement (courbe en escalier) |
| `GET /api/series/audit` | entrées par tranche (10 min / 1 h / 6 h) et par catégorie (`$dateTrunc`) |
| `GET /api/events` | historique, filtres `kind`, `subject` |
| `GET /api/audit` | audit, filtres `categorie`, `resultat`, `source`, `q` (texte) |
| `POST /api/chat` | `{question, from, to}` → `{intent, period, answer, citations[]}` |

Tableau de bord : une ligne de filtres (périodes prédéfinies ou dates personnalisées) → tuiles KPI → graphique
d'occupation → graphique d'audit → tableau d'audit → tableau d'historique ; le chatbot sur le côté. Chaque graphique
peut s'afficher en tableau ; thèmes clair et sombre.

## 24. Chatbot (C)

À base de règles, en français, sans modèle d'IA : des mots-clés donnent l'**intention** et la **période**, une requête
MongoDB donne les faits, la réponse cite les documents utilisés (heure · source · objet · message).

| Intention | Règle |
|---|---|
| résumé (par défaut) | nombres, taux d'occupation par place, % du temps complet, ouvertures, points notables |
| refus | DENIED regroupés par cause, lue dans le message d'audit : verrou de capacité, ACL du broker, rôle, jeton, mot de passe MQTT |
| coupures | `COUPURE` venant du Last Will (ou de l'arrêt du Fog) par source ; durée jusqu'à la `CONNEXION` suivante ; **répétées** = ≥ 3 sur la période |
| oscillations | ≥ 4 changements d'une même place en 2 min + anomalies `rebond` du Fog |
| anomalies / rafales / barrière / occupation / aide | requêtes directes sur `ANOMALIE`, `RATE_LIMITED`, ouvertures, occupation |

Mots de période : « dernière heure », « N h », « aujourd'hui », « hier », « N jours », « semaine » ; sinon la période du tableau de bord.

## 25. Données de démo (D)

`npm run seed` : 7 jours jusqu'à maintenant, graine aléatoire fixe (même histoire à chaque fois), `_id` préfixé par
`seed-` pour ne jamais supprimer de vraies données. Contenu : cycles des places (plus chargé le jour), ouvertures de
barrière, entrées refusées quand c'est complet, coupures répétées de PC 1, coupure de PC 2 + urgence refusée,
redémarrage du Fog, oscillation de P02, rafales, fausses données, attaque de nuit par jetons et mots de passe, refus
ACL, refus de rôle, connexions de l'application.

## 26. Critères d'acceptation et limites — Challenge III

| # | Test | Attendu |
|---|---|---|
| C1 | PC 1 change P01 | un nouveau document dans `events` en moins d'1 s ; visible dans le tableau de bord |
| C2 | arrêter le serveur Cloud, changer 3 états, le relancer | les messages manqués arrivent (« session resumed »), aucun trou |
| C3 | arrêter MongoDB, changer un état, relancer MongoDB | « MongoDB unavailable — retrying », puis le document est enregistré |
| C4 | le broker renvoie un message | toujours un seul document (même `_id`) |
| C5 | `test:acl` | `cloud` lit history/audit, ne peut rien écrire ; les autres ne peuvent pas lire history/audit |
| C6 | chatbot « Pourquoi les refus ? » sur le seed | causes avec nombres et entrées citées |
| C7 | chatbot « Coupures répétées de PC1 ? » / « P02 oscille ? » | le groupe / l'épisode du seed retrouvé, avec les heures |

| Limite | Pourquoi acceptée | Étape suivante |
|---|---|---|
| Broker `persistence false` : la file du Cloud est perdue si le broker redémarre | prototype ; le SQLite du Fog a encore tout | `persistence true`, ou resynchronisation depuis SQLite au démarrage |
| Pas de connexion sur le tableau de bord (écoute seulement sur 127.0.0.1) | un seul PC admin | jeton admin comme dans le Fog |
| Chatbot à règles (mots-clés fixes) | réponses exactes et vérifiables | un LLM limité aux mêmes requêtes et citations |
