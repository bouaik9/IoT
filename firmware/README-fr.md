# firmware/ — programmes ESP32 (PlatformIO + Wokwi)

> 🇬🇧 [English version](README.md)

| Dossier | Sprint | Tâche(s) | Contenu |
|---|---|---|---|
| `spike-mqtt/` | 1 | SP-11 | test de connectivité : un ESP32 simulé dans Wokwi peut-il joindre notre broker Mosquitto ? |
| [`pc1-places/`](pc1-places/) ✓ | 1 | SP-13 → SP-15 | PC 1 : 2 × HC-SR04 + 4 LED, publie l'état des places en MQTT |
| `pc2-access/` | 2 | SP-22 → SP-25 | PC 2 : barrière (servo) + LCD1602 + LED globales, s'abonne à l'état des places |

Chaque dossier est un projet PlatformIO autonome : ouvrez **ce dossier** dans VS Code, lancez `pio run`, puis `F1` → **Wokwi: Start Simulator**.
Brochages et topics MQTT : [spec-fr.md §4–6](../spec-fr.md).

---

## Concepts clés

### 1. Vue d'ensemble : Edge → Fog → Cloud
Les systèmes IoT sont organisés en couches, du capteur jusqu'au serveur :

```
 EDGE (sur l'objet)              FOG (serveur local, près des objets)      CLOUD (distant / central)
 ┌───────────────────────┐       ┌───────────────────────────────┐        ┌──────────────────────┐
 │ ESP32 PC 1 : mesure,  │ MQTT  │ Broker Mosquitto              │        │ API REST + base de   │
 │ décide LIBRE/OCCUPEE  │──────►│ Passerelle Node.js (état,     │◄──────►│ données : historique,│
 │ ESP32 PC 2 : LCD,     │◄──────│ règles)                       │        │ statistiques (aussi  │
 │ LED, servo barrière   │       └──────────────┬────────────────┘        │ hébergé en local ici)│
 └───────────────────────┘                      │ WebSocket               └──────────────────────┘
                                                ▼
                                      Smartphone (React Native)
```

| Couche | Ce que c'est | Dans ce projet | Pourquoi |
|---|---|---|---|
| **Edge** | traitement **sur l'objet lui-même** | l'ESP32 décide `≤ 50 cm ⇒ OCCUPEE` et pilote ses LED ; PC 2 calcule le nombre de places libres pour son LCD | réaction immédiate, continue de fonctionner si le réseau tombe, envoie une *décision* (légère) au lieu de mesures brutes |
| **Fog** | un serveur **local** proche des objets (même bâtiment / réseau) | ordinateur B (Ayoub) : Mosquitto + passerelle Node.js | faible latence, fonctionne sans internet, regroupe tous les objets dans un état consolidé, relaie les commandes |
| **Cloud** | serveurs **distants** (centre de données) pour le stockage et l'accès global | API REST + historique SQLite — exécutés ici sur le PC Fog, comme le sujet l'autorise | stockage long terme, statistiques, accès depuis n'importe où |

### 2. Polling ou push
| | **Polling** (TP2) | **Push / événementiel** (Challenge I) |
|---|---|---|
| Fonctionnement | le client demande « du nouveau ? » toutes les 3 s (`fetch` + `setInterval`) | l'objet **annonce** un changement dès qu'il se produit |
| Délai | 0 à 3 s | < 1 s |
| Trafic | permanent, même quand rien ne change ; augmente avec clients × objets | uniquement lors d'un changement |
| Commandes vers l'objet | impossible | oui, la même connexion fonctionne dans les deux sens |

### 3. MQTT
**MQTT** est un protocole de messagerie léger conçu pour l'IoT (petits messages, réseaux peu fiables, petits appareils). Il repose sur la **publication / abonnement** : émetteurs et récepteurs ne se parlent jamais directement, ils passent tous par un **broker**.

```
PC 1 ──publie──►  parking/spaces/P01/state  ──►  BROKER  ──►  PC 2           (abonné)
                                                         └──►  passerelle Fog (abonnée)
```

| Terme | Signification | Exemple dans le projet |
|---|---|---|
| **Broker** | le serveur qui reçoit chaque message et le transmet aux abonnés du topic | Mosquitto sur l'ordinateur B (Ayoub), port 1883 |
| **Client** | tout ce qui est connecté au broker (publie et/ou s'abonne) | PC 1, PC 2, la passerelle Fog, `mosquitto_sub` |
| **Topic** | l'« adresse » d'un message, niveaux séparés par `/` | `parking/spaces/P01/state` |
| **Jokers** | `+` = exactement un niveau, `#` = tout ce qui est en dessous | `parking/spaces/+/state` (les deux places) · `parking/#` (tout) |
| **Publish / Subscribe** | envoyer sur un topic / demander à recevoir un topic | PC 1 publie l'état des places ; PC 2 s'y abonne |
| **QoS** (qualité de service) | garantie de livraison : **0** au plus une fois (peut être perdu) · **1** au moins une fois (peut être dupliqué) · **2** exactement une fois (le plus lent) | QoS 1 partout |
| **Retained** (message retenu) | le broker garde le **dernier** message d'un topic et le donne immédiatement à tout nouvel abonné | les **états** des places et de la barrière sont retenus ; **les commandes non** (un « ouvrir » retenu rouvrirait la barrière à chaque reconnexion) |
| **LWT** (Last Will and Testament, dernière volonté) | message que le client enregistre à la connexion ; le **broker** le publie si le client disparaît sans prévenir | `parking/devices/pc1/status = offline` → l'application affiche « Hors ligne » |
| **Keep-alive** | ping périodique entre client et broker, pour détecter une connexion morte | 60 s par défaut ; déclenche le LWT |

### 4. Mosquitto
**Mosquitto** (projet Eclipse, open source) est le **broker MQTT** le plus utilisé. Il est assez léger pour tourner sur un Raspberry Pi.
- Fichier de configuration : [`fog/mosquitto/mosquitto.conf`](../fog/mosquitto/mosquitto.conf). `listener 1883 0.0.0.0` accepte les connexions des autres machines (par défaut, Mosquitto 2 n'accepte que localhost) ; `allow_anonymous true` supprime l'authentification (acceptable uniquement pour un prototype local).
- Clients en ligne de commande : `mosquitto_sub` (écouter des topics) et `mosquitto_pub` (envoyer un message). Ce sont les principaux outils de débogage : on peut tester chaque composant sans que les autres soient prêts.
- Nous le lançons dans **Docker** (un conteneur = un paquet isolé et prêt à l'emploi du programme), donc personne n'a besoin de l'installer sur le système.

### 5. WebSocket
Un **WebSocket** est une connexion permanente et bidirectionnelle entre un client et un serveur, ouverte via HTTP puis maintenue. Chaque côté peut envoyer un message à tout moment, sans avoir à redemander sans cesse.

**Pourquoi le téléphone utilise WebSocket et pas directement MQTT :** l'application parle à **un seul** point d'entrée (le serveur Fog) qui détient déjà l'état consolidé, envoie un instantané complet à la connexion et **valide** les commandes avant qu'elles n'atteignent un objet. Le téléphone ne touche jamais directement le réseau des objets.

### 6. Bridge (pont / passerelle)
Le mot a deux sens dans ce projet :

1. **Passerelle de protocoles (notre serveur Fog) :** un programme qui relie deux protocoles et traduit de l'un à l'autre. La passerelle Node.js s'abonne en MQTT et pousse vers les clients WebSocket, et transforme une commande WebSocket du téléphone en message MQTT :
   ```
   ESP32 ⇄ MQTT ⇄ [ passerelle Node.js : état consolidé + règles ] ⇄ WebSocket ⇄ téléphone
   ```
2. **Pont entre brokers (fonction de Mosquitto, plan de secours) :** un broker Mosquitto transmet certains topics à un autre broker. Si un ESP32 simulé ne peut joindre que *son propre* ordinateur, chaque ordinateur lance un Mosquitto local relié par un pont au broker Fog :
   ```
   ESP32 (ordinateur A, Badr) → Mosquitto A ══pont parking/#══► Mosquitto B (Fog)
   ```

### 7. Gateway (Wokwi)
Une **gateway** (passerelle réseau) relie deux réseaux. La **gateway IoT** de Wokwi relie le Wi-Fi de l'ESP32 *simulé* (`Wokwi-GUEST`) au réseau réel :
- **Gateway publique :** accès à internet uniquement.
- **Gateway privée** (fournie avec l'extension VS Code) : accède aussi à votre ordinateur via le nom d'hôte `host.wokwi.internal`, et à votre réseau local. La documentation la réserve aux utilisateurs payants ; le spike [SP-11](../docs/spikes/SP-11-wokwi-mqtt.md) vérifie ce qui fonctionne avec notre licence gratuite.
- **La redirection de port** (`[[net.forward]]` dans `wokwi.toml`, utilisée au TP2) va dans l'autre sens : ordinateur → ESP32.

### 8. Deux scénarios de bout en bout
**Une voiture se gare sur la place P01**
1. PC 1 mesure 23 cm deux fois de suite → décision Edge **OCCUPEE**, LED rouge allumée.
2. PC 1 publie `parking/spaces/P01/state` (QoS 1, retenu).
3. Mosquitto le transmet à PC 2 et à la passerelle Fog.
4. PC 2 recalcule les places libres → LCD `Places: 1/2 libre`, LED globale verte.
5. La passerelle Fog met à jour son état et le pousse en WebSocket → le téléphone se met à jour en moins d'une seconde.

**L'utilisateur ouvre la barrière depuis le téléphone**
1. Le téléphone envoie `{"type":"command","action":"OUVRIR"}` en WebSocket.
2. La passerelle Fog la vérifie, publie `parking/barrier/cmd` (QoS 1, **non** retenu) et accuse réception auprès du téléphone.
3. PC 2 la reçoit → servo à 90°, publie `parking/barrier/state = OUVERTE` (retenu).
4. La passerelle pousse le nouvel état → le téléphone affiche « Barrière : OUVERTE ». Après 5 s, PC 2 referme la barrière et publie `FERMEE`.

### 9. Outils
| Outil | Définition en une ligne |
|---|---|
| **ESP32** | microcontrôleur avec Wi-Fi intégré ; exécute notre firmware |
| **PlatformIO** | extension VS Code qui **compile** le firmware des microcontrôleurs (`pio run`) |
| **Wokwi** | **simulateur** de l'ESP32, de ses composants et du Wi-Fi (`diagram.json` = le circuit) |
| **Node.js** | exécute du JavaScript côté serveur : la passerelle Fog et le tableau de suivi |
| **React Native / Expo** | applications mobiles en JavaScript ; **Expo Go** les lance sur un téléphone en scannant un QR code |
| **Docker** | exécute des programmes dans des conteneurs isolés ; utilisé pour Mosquitto |
