# Smart Parking — Challenge I : du Fetch Polling à MQTT

> 🇬🇧 [English version](spec.md) — la version anglaise `spec.md` fait référence en cas de différence.
>
> **Spécification technique** — FSTE 2026/2027, IoT & Interfaçage (Pr. I. Nadim)
> Équipe de 2 · 3 sprints d'une semaine · Suivi : [`task-fr.md`](task-fr.md) + tableau de bord ([`board/index.html`](board/index.html))
> Version 1.0 — 2026-12-10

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
- Authentification / TLS (réseau local uniquement — voir §10 risques).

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
| Pas d'authentification sur le broker | N'importe qui sur le réseau peut ouvrir la barrière | Accepté pour le prototype ; documenté. Étape suivante : `password_file` + ACL Mosquitto |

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
