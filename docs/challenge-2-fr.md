# Challenge II — Guide du code

> 🇬🇧 [English version](challenge-2.md)

Ce que le Challenge II a changé dans le code, fichier par fichier, et comment fonctionnent les parties principales.
Conception et règles : [spec-fr.md Partie II (§13–20)](../spec-fr.md) · lancement : [fog/README-fr.md](../fog/README-fr.md), [mobile/README-fr.md](../mobile/README-fr.md), [pc1-places](../firmware/pc1-places/README-fr.md), [pc2-access](../firmware/pc2-access/README-fr.md).

**Où est le code :** branche `pc2` (tout). La branche `pc1` ne contient que la partie PC 1.
**Voir tous les changements :** [`patches/challenge-2.patch`](../patches/challenge-2.patch) = fin du Challenge I (`fe4c879`) → `pc2`, 53 fichiers.
```bash
git switch -c review/challenge-2 fe4c879 && git apply --binary patches/challenge-2.patch   # puis ouvrir Source Control dans VS Code
```

---

## Guide de présentation

La version courte, pour retenir le système et expliquer le Challenge II au professeur. Le guide du code commence au [§1](#1-lidée-en-un-schéma).

### Partie 1 : L'architecture (retenir 3 couches et 2 sens)

#### 3 couches

```
 ┌──────────────── EDGE (le terrain) ────────────────┐
 │  PC 1 = nœud des places      PC 2 = nœud d'accès  │   ESP32 dans Wokwi
 │  2 capteurs + 4 LED          LCD + servo + 2 LED  │   ils DÉCIDENT localement
 └───────────────┬───────────────────────▲───────────┘
                 │ MQTT                  │ MQTT
 ┌───────────────▼──────── FOG (le cerveau) ─────────┐
 │  Broker Mosquitto  ◄──►  Serveur Node.js + SQLite │   sur ton ordinateur
 │  (la poste)             (état, règles, historique)│
 └───────────────┬───────────────────────▲───────────┘
                 │ WebSocket             │ WebSocket
 ┌───────────────▼──────── MOBILE (l'utilisateur) ───┐
 │  App Expo : voir les places, ouvrir la barrière   │   sur le téléphone
 └───────────────────────────────────────────────────┘
```

**Une phrase par élément :**
- **PC 1** mesure les 2 places. Il décide lui-même : 50 cm ou moins = occupée. Il allume ses LED et publie seulement quand une place change.
- **PC 2** compte lui-même les places libres (LCD et LED complet / non complet) et bouge la barrière quand on le lui demande.
- **Le broker** est la poste : les objets publient sur des topics, et ceux qui sont abonnés reçoivent les messages.
- **Le serveur Fog** transforme tous les messages MQTT en un seul état, l'envoie aux téléphones et reçoit les commandes de barrière.
- **L'application** écoute ; elle ne demande jamais (pas de polling).

#### 2 sens

**Montée : du capteur au téléphone (information)**
```
une voiture se gare → PC 1 publie parking/spaces/P01/state → broker → Fog → WebSocket → téléphone (< 1 s)
                                                           └──────→ PC 2 met à jour le LCD
```
**Descente : du téléphone à la barrière (ordre)**
```
appui sur « Ouvrir » → WebSocket → Fog → parking/barrier/cmd → broker → PC 2 → servo
                                           PC 2 répond parking/barrier/state → Fog → le téléphone affiche OUVERTE
```

**Les 3 idées MQTT à retenir :**
- **Les états sont retenus (retained).** Celui qui se connecte en retard reçoit tout de suite la valeur actuelle.
- **Les commandes ne sont pas retenues.** Sinon la barrière se rouvrirait à chaque reconnexion.
- **Last Will :** si un objet tombe, le broker annonce `offline` à sa place, et le téléphone affiche « Hors ligne ».

**Le Challenge I en une phrase :** *« On a remplacé le polling (le téléphone qui demande toutes les 3 s) par du push (MQTT + WebSocket) : l'information arrive seulement quand quelque chose change, en moins d'une seconde. »*

### Partie 2 : Le Challenge II, l'histoire à raconter au professeur

#### Commencer par le problème, pas par le code

À la fin du Challenge I, **tout fonctionnait, mais on faisait confiance à tout le monde** :
- N'importe qui sur le Wi-Fi pouvait se connecter au broker et publier `OUVRIR` : **la barrière s'ouvre.**
- Un faux capteur pouvait publier « P01 libre à 300 cm » : **des données fausses sur tous les téléphones.**
- L'application pouvait ouvrir la barrière même quand le parking était complet, ou 50 fois d'affilée.
- Quand un objet tombait, **rien n'était écrit**, donc impossible de savoir ce qui s'était passé.

**Phrase d'ouverture :** *« Le Challenge I a rendu le système fonctionnel. Le Challenge II le rend digne de confiance : chaque couche vérifie qui parle, refuse ce qui n'a pas de sens, et écrit tout dans un journal. »*

#### La méthode : 4 questions à chaque couche

C'est le cœur de la présentation. Chaque fonctionnalité du Challenge II répond à l'une de ces 4 questions :

| # | Question | Edge (ESP32) | Fog (broker + serveur) | Mobile |
|---|---|---|---|---|
| 1 | **Qui es-tu ?** (identifier) | compte `pc1` / `pc2`, mot de passe dans `secrets.h` | pas de client anonyme, un compte par objet | jeton client dans `.env`, jeton admin dans le stockage sécurisé |
| 2 | **Qu'as-tu le droit de faire ?** (autoriser) | — | **ACL** par topic ; **rôles** client / admin | vue client vs vue admin |
| 3 | **Est-ce logique ?** (valider) | PC 1 : distance 2–400 cm ; PC 2 : refuse l'entrée quand c'est complet | bornes et cohérence des données, anti-rafale, verrou de capacité, PC 2 en ligne, délai de 3 s | messages d'erreur lisibles |
| 4 | **Que s'est-il passé ?** (tracer) | journal local, envoyé après une coupure | **journal d'audit central** (SQLite) + Last Will | console d'audit admin + journal local |

**Pour s'en souvenir : Qui es-tu ? Qu'as-tu le droit de faire ? Est-ce logique ? On trace tout.**

#### L'exemple le plus fort : la barrière, 3 verrous

*« Pour ouvrir la barrière, une demande doit passer 3 verrous indépendants. En casser un seul ne suffit pas. »*

1. **Broker (ACL) :** seul le compte `fog` peut publier une commande de barrière. Un mot de passe `pc1` volé est refusé.
2. **Fog (règles), dans l'ordre :**
   1. le message est valide ;
   2. le rôle est autorisé (Urgence et Fermer = admin uniquement) ;
   3. au plus 1 commande toutes les 3 s ;
   4. parking complet = pas d'entrée, mais la sortie et l'urgence sont toujours autorisées ;
   5. PC 2 est en ligne ;
   6. PC 2 confirme en moins de 3 s.
3. **PC 2 (garde Edge) :** même si le Fog est trompé, PC 2 refuse une entrée quand son propre comptage dit complet.

**Et chaque tentative, acceptée ou refusée, finit dans le journal d'audit.**

#### Ordre de la présentation (environ 10 minutes)

1. **Rappel de l'architecture** (le schéma en 3 couches, 1 min).
2. **Le problème :** « au Challenge I, n'importe qui pouvait ouvrir la barrière » (le montrer).
3. **La méthode :** les 4 questions (le tableau ci-dessus).
4. **Edge :** comptes, `secrets.h`, journal local. *Montrer le moniteur série de PC 1.*
5. **Broker :** le fichier `acl`, lu à voix haute en 30 s : « pc1 écrit ses places, pc2 bouge la barrière, seul fog commande ».
6. **Fog :** les 3 verrous de la barrière, les contrôles des données, le journal d'audit.
7. **Mobile :** client vs admin, aucun secret dans le code, messages lisibles.
8. **Démo en direct** (ci-dessous).
9. **Limites :** pas de TLS, jetons fixes. Le dire soi-même : ça montre qu'on a compris.

#### La démo (prouver chaque point)

| Montrer | Ce que voit le professeur | Prouve |
|---|---|---|
| `npm run test:acl` | 46 ✓ : qui peut se connecter, et le tableau complet lecture/écriture compte × topic ; puis ajouter une mauvaise règle dans l'`acl` → la case correspondante devient rouge ✗ ([§7.1](#71-tests-de-sécurité-du-broker--npm-run-testacl)) | identifier + autoriser |
| `npm run scenarios` | 9 ✓ : anonyme refusé, mauvais mot de passe, PC 1 qui essaie la barrière, fausses données, mauvais jeton, client qui demande l'audit, rafale | identifier + autoriser + valider |
| occuper les 2 places, le client touche **Ouvrir** | « Parking complet : entrée refusée » | verrou de capacité |
| le client touche **Sortie** | la barrière s'ouvre | sortie toujours autorisée |
| écran admin, filtre `TENTATIVE` + `PC1` | toutes les attaques listées avec heure et source | traçabilité |
| arrêter PC 1 dans Wokwi | téléphone « Hors ligne », audit `COUPURE` (Last Will) | détection des coupures |
| le redémarrer | audit `CONNEXION reconnexion`, plus le journal de coupure de PC 1 qui arrive en retard avec la bonne heure | journal local envoyé après une coupure |

#### Si le professeur demande « pourquoi… ? »

- **Pourquoi ne pas retenir les commandes ?** Un `OUVRIR` retenu rouvrirait la barrière à chaque reconnexion de PC 2, en dehors des contrôles du Fog.
- **Pourquoi vérifier les données sur le Fog si PC 1 vérifie déjà ?** Quelqu'un qui a le mot de passe `pc1` peut contourner PC 1. Le Fog ne fait pas confiance à l'expéditeur.
- **Pourquoi le jeton client est dans l'application mais pas le jeton admin ?** Tout ce qui est dans l'application peut être extrait. Le jeton client ne donne que les droits client, c'est donc acceptable. Le jeton admin est saisi une fois et gardé dans le stockage sécurisé du téléphone.
- **Pourquoi lire le log du broker ?** Une publication refusée par l'ACL est jetée sans prévenir. Le log est le seul endroit où elle est enregistrée.

---

## 1. L'idée en un schéma

Le Challenge I a rendu le système **fonctionnel**. Le Challenge II le rend **digne de confiance** : chaque partie vérifie qui parle, refuse ce qui n'a pas de sens, et l'écrit dans un journal.

```
 PC 1 / PC 2 (ESP32)          Broker Mosquitto              Serveur Fog (Node.js)             Application (Expo)
 ───────────────────          ────────────────              ─────────────────────             ──────────────────
 compte pc1 / pc2      ──►    passwd : pas d'anonyme ──►    compte fog + Last Will     ◄──►   jeton client / admin
 secrets.h (ignoré git)       acl : qui écrit quoi          rules.js : données + commandes    aucun secret dans le code
 bornes / garde Edge          fichier de log ────────►      brokerLog.js                      messages lisibles
 journal local → parking/logs/*                             audit.js → SQLite + admin  ──►    console d'audit admin
                                                                                              journal local
```

**Défense en profondeur pour la barrière** — 3 verrous indépendants :
1. **ACL du broker :** seul le compte `fog` peut publier `parking/barrier/cmd`.
2. **Fog :** rôle, anti-rafale, verrou de capacité, PC 2 en ligne, confirmation de PC 2.
3. **PC 2 (garde Edge) :** refuse une *entrée* quand son propre comptage dit « complet », même si le Fog est trompé.

---

## 2. Broker — comptes et ACL

| Fichier | Contenu |
|---|---|
| `fog/mosquitto/mosquitto.conf` | `allow_anonymous false`, `password_file`, `acl_file`, log écrit aussi dans `mosquitto/log/mosquitto.log` (lu par le Fog) |
| `fog/mosquitto/acl` | les droits, un bloc par compte |
| `fog/tools/make-users.js` | `npm run users` : transforme les mots de passe de `fog/.env` en `mosquitto/passwd` |
| `fog/.env.example` | modèle des secrets (mots de passe, jetons, capacité) — le vrai `.env` est ignoré par git |
| `fog/docker-compose.yml` | monte tout le dossier `mosquitto/`, tourne avec votre utilisateur pour que le Fog puisse lire le log |

### `acl` — qui peut lire / écrire quoi
```
user pc1                                  user pc2
topic write parking/spaces/+/state        topic read  parking/spaces/+/state
topic write parking/devices/pc1/status    topic read  parking/barrier/cmd
topic write parking/logs/pc1              topic write parking/barrier/state  (+ son statut et son journal)

user fog                                  user observer
topic read  parking/#                     topic read  parking/#
topic write parking/barrier/cmd           (lecture seule, pour mosquitto_sub)
topic write parking/devices/fog/status
```
Tout ce qui n'est pas listé est refusé. Une publication refusée est **jetée sans prévenir** par le broker et écrite dans son log sous la forme `Denied PUBLISH from …` — c'est ainsi que le Fog l'apprend (§4.7).

### `make-users.js` — pourquoi un script
Mosquitto ne stocke jamais un mot de passe, seulement une empreinte (hash). Le script calcule le même format que l'outil officiel `mosquitto_passwd`, donc rien à installer :
```js
const salt = crypto.randomBytes(12);
const hash = crypto.pbkdf2Sync(password, salt, 101, 64, "sha512");
lines.push(`${user}:$7$101$${salt.toString("base64")}$${hash.toString("base64")}`);   // $7$ = PBKDF2-SHA512
```
Il refuse de tourner tant qu'un mot de passe vaut encore `change-me…`. Après un changement de mot de passe : `npm run users`, puis redémarrer le broker.

---

## 3. Edge — les ESP32

Les deux firmwares suivent le même schéma ; PC 2 ajoute la vérification de ce qu'il reçoit et la garde Edge.

| Fichier | Contenu |
|---|---|
| `include/secrets.example.h` | modèle : `MQTT_HOST`, `MQTT_USER`, `MQTT_PASSWORD` (commité) |
| `include/secrets.h` | les vraies valeurs (ignoré par git, un par ordinateur) |
| `include/journal.h` | le journal local (même fichier dans les deux projets) |
| `src/main.cpp` | connexion, contrôles, détection des coupures, appels à `journaliser()` |

### 3.1 Identifiants hors du code
```cpp
#if __has_include("secrets.h")
#include "secrets.h"
#else
#error "Copy include/secrets.example.h to include/secrets.h and put the pc1 MQTT password in it"
#endif
...
mqtt.connect("sp-pc1", MQTT_USER, MQTT_PASSWORD)
```
Sans `secrets.h`, la compilation s'arrête avec un message clair au lieu d'une erreur obscure.
Quand la connexion échoue, le code retour MQTT dit **pourquoi** : `LWMQTT_BAD_USERNAME_OR_PASSWORD` / `LWMQTT_NOT_AUTHORIZED` = connexion refusée, autre chose = broker injoignable. Chaque cas est journalisé **une seule fois**, pas toutes les 3 s.

### 3.2 `journal.h` — le journal local
- `journaliser(categorie, resultat, objet, typeObjet, message)` range l'événement dans un **tampon circulaire de 20** (le plus ancien est écrasé) et l'affiche sur le moniteur série :
  ```
  [   12.4 s] COUPURE    ESP32 PC1 mqtt   connexion au broker perdue
  [   15.5 s] CONNEXION  ESP32 PC1 mqtt   reconnecte apres 3.1 s
  ```
- `envoyerJournal(mqtt, topic)` est appelée à la fin de chaque `loop()`. Elle envoie les événements pas encore envoyés, du plus ancien au plus récent, sur `parking/logs/pc1` (ou `pc2`), et s'arrête au premier échec — les événements survenus **pendant une coupure sont donc envoyés au retour de la connexion**.
- Chaque message porte `age` = millisecondes depuis l'événement. Le Fog le date à `maintenant − age`, donc un signalement tardif est placé au bon moment :
  ```json
  {"categorie":"COUPURE","resultat":"","objet":"ESP32 PC1 mqtt","typeObjet":"capteur","message":"connexion au broker perdue","age":3100}
  ```

### 3.3 Détection des coupures dans `loop()`
Trois petits indicateurs transforment « est-ce connecté maintenant ? » en **événements** :
| Indicateur | Événement journalisé |
|---|---|
| `wifiPerdu` | `COUPURE Wi-Fi perdu` / `CONNEXION Wi-Fi retrouve` |
| `mqttPerduDepuis` (heure de la perte, 0 = connecté) | `COUPURE connexion au broker perdue`, puis `CONNEXION reconnecte apres X s` avec la vraie durée |
| `mqttDejaConnecte` | distingue une première connexion d'une reconnexion |

Les LED et l'écran LCD continuent de fonctionner pendant une coupure : les décisions sont prises sur l'ESP32 (Edge).

### 3.4 PC 1 — contrôle des bornes
```cpp
bool horsBornes = (d != PAS_ECHO) && (d < 2.0 || d > DISTANCE_MAX_CM);   // HC-SR04 : 2 à 400 cm, 999 = pas d'écho
if (horsBornes) { /* journalisé une fois */ return; }                    // l'état NE change PAS
```
Aussi : la `distance` publiée est maintenant celle de la mesure qui a fixé l'état, donc `etat` et `distance` sont toujours cohérents (le Fog le vérifie, §4.2).

### 3.5 PC 2 — contrôles et garde Edge
- **Messages des places** vérifiés comme sur le Fog (état connu, 2–400 cm, `OCCUPEE` ⇔ ≤ 50 cm) ; un message faux est ignoré, donc un message usurpé ne peut pas changer l'écran LCD.
- **Les commandes** portent maintenant un `motif` (`ENTREE`, `SORTIE`, `URGENCE`). `executerCommande()` :
  ```cpp
  if (motif == "ENTREE" && parkingComplet()) {          // garde Edge
    journaliser("TENTATIVE", "DENIED", "servo barriere", "actionneur", "entree refusee : parking complet (garde Edge)");
    publierBarriere("refus");                           // répond au Fog : toujours FERMEE
    return;
  }
  ```
  La sortie et l'urgence ouvrent toujours. Chaque ouverture / fermeture (y compris la fermeture automatique après 5 s) est journalisée.

---

## 4. Serveur Fog

```
fog/src/
├── index.js        démarre tout, « démarrage » / « arrêt » dans l'audit
├── config.js       lit fog/.env
├── mqttBridge.js   MQTT entrée/sortie : vérifie chaque message des objets, envoie les commandes
├── rules.js        TOUTES les règles de sécurité (fonctions pures)
├── barrier.js      la chaîne de traitement d'une commande (contrôles → PC 2 → accusé)
├── wsServer.js     WebSocket : jeton → rôle, envoi de l'état, commandes, audit pour l'admin
├── api.js          REST avec jeton Bearer
├── audit.js        audit({...}) = SQLite + console + temps réel vers les admins
├── db.js           tables SQLite events + audit
├── brokerLog.js    lit le log Mosquitto (connexions / publications refusées)
└── state.js        état consolidé (Challenge I ; les mises à jour renvoient maintenant true/false)
```

### 4.1 `config.js`
Charge `fog/.env` avec `process.loadEnvFile`, intégré à Node (pas de bibliothèque en plus), et s'arrête avec un message clair si le fichier manque. Tout ce qui est secret ou réglable vient d'ici : mots de passe MQTT, `CLIENT_TOKEN`, `ADMIN_TOKEN`, `CAPACITE_TOTALE`, `MOSQUITTO_LOG`.

### 4.2 `rules.js` — les règles de sécurité au même endroit
De petites fonctions qui renvoient `null` (OK) ou la raison du refus. Aucune entrée/sortie, donc faciles à lire et à expliquer.

**`checkPlaceMessage(id, msg)`** — « fausses données » (spec §16.3) :
```js
if (!KNOWN_PLACES.includes(id))                     return `place inconnue : ${id}`;
if (!["LIBRE", "OCCUPEE"].includes(msg.etat))       return `état invalide`;
if (typeof msg.distance !== "number")               return "distance absente ou non numérique";
if (!noEcho && (msg.distance < 2 || msg.distance > 400)) return "distance hors bornes";
// notre seuil, pas celui du message (un usurpateur pourrait envoyer "seuil": 500)
if ((msg.etat === "OCCUPEE") !== (!noEcho && msg.distance <= SEUIL_CM)) return "état incohérent";
```

**`checkCommand(msg, { role, lastAt, occupees, capacite })`** — contrôles 1 à 4 de la barrière, dans cet ordre :
| # | Contrôle | Code |
|---|---|---|
| 1 | `action` (`OUVRIR`/`FERMER`) et `motif` connus | `INVALID` |
| 2 | `URGENCE` et `FERMER` = admin uniquement | `DENIED` |
| 3 | anti-rafale : 1 commande / 3 s par connexion | `RATE_LIMITED` |
| 4 | `OUVRIR` + `ENTREE` refusé si `occupees ≥ CAPACITE_TOTALE` | `FULL` |

Aussi : `checkBarrierMessage` (l'état de la barrière vaut `OUVERTE`/`FERMEE`), `checkDeviceLog` (catégorie et message valides), et les constantes `RATE_LIMIT_MS = 3000`, `BOUNCE_MS = 1000`.

### 4.3 `mqttBridge.js` — le côté objets
- Se connecte avec le compte **`fog`** et son propre **Last Will** `parking/devices/fog/status = offline`, publie `online` à la connexion. S'abonne aussi à `parking/logs/+`.
- Un traitement par type de topic :

| Fonction | Rôle |
|---|---|
| `onPlace` | `checkPlaceMessage` → rejeté = audit `TENTATIVE · ANOMALIE`, état inchangé. Accepté = mise à jour de l'état ; deux vrais changements de la même place en moins d'1 s = audit « rebond » |
| `onBarrier` | vérifie l'état ; un message **non retenu** = la réponse de PC 2 → réveille les commandes qui l'attendent |
| `onDevice` | `online` / `offline` → audit `CONNEXION` (« en ligne » / « reconnexion ») ou `COUPURE` (« chute brutale : Last Will ») |
| `onDeviceLog` | les journaux locaux des ESP32 → entrée d'audit datée `maintenant − age`, avec « (signalé X s plus tard) » si tardive |

- Broker perdu / revenu : événements `offline` et `connect` de MQTT.js → audit `ERREUR broker indisponible` puis `CONNEXION`, une fois chacun.
- **`sendBarrierCommand(command)`** publie sur `parking/barrier/cmd` (QoS 1, **jamais retenu**) et renvoie une Promise résolue par le prochain état de barrière de PC 2, ou `null` après 3 s :
  ```js
  const waiter = { done: state => { clearTimeout(waiter.timer); resolve(state); },
                   timer: setTimeout(() => { /* retiré de la liste */ resolve(null); }, 3000) };
  waitingForBarrier.push(waiter);
  client.publish("parking/barrier/cmd", JSON.stringify(command), { qos: 1, retain: false });
  ```

### 4.4 `barrier.js` — la chaîne de traitement d'une commande
`handleBarrierCommand(msg, who)` est partagée par le WebSocket et l'API REST, donc les règles sont les mêmes partout :
```
checkCommand (1–4) ──refusé──► audit TENTATIVE + accusé {ok:false, code}
      │ ok
PC 2 en ligne ? ───non───────► audit ERREUR + OFFLINE
      │ oui
sendBarrierCommand → attente 3 s ─null─► audit ERREUR + TIMEOUT
      │ réponse
OUVRIR mais toujours FERMEE ? ─oui─► garde Edge de PC 2 → FULL
      │
audit TENTATIVE · OK + accusé {ok:true}
```
`who.lastAt` (heure de la tentative précédente) est mis à jour à chaque vraie tentative : c'est ce qui fait fonctionner l'anti-rafale.

### 4.5 `wsServer.js` — jetons et rôles sur le WebSocket
```js
const token = new URL(req.url, "http://x").searchParams.get("token");   // ws://<ip>:3000/ws?token=…
const role = roleOfToken(token);                                       // "admin" | "client" | null
if (!role) { audit(ERREUR DENIED …); ws.close(4001, "token invalide"); return; }
ws.send({ type: "hello", role });  ws.send({ type: "state", … });
if (role === "admin") ws.send({ type: "audit", entries: readAudit({ limit: 200 }) });
```
- Nouvel état → envoyé à **toutes** les applications ; nouvelle entrée d'audit → envoyée aux applications **admin** seulement (`ws.role === "admin"`).
- `command` → `barrier.js` → `{"type":"ack", reqId, ok, code}`.
- `audit-query` venant d'un client → `{"type":"error","code":"DENIED"}` et audit `TENTATIVE · DENIED` : même une application modifiée n'obtient rien.
- À la fermeture : codes 1000 / 1001 / 1005 = l'application est partie normalement, autre chose (1006) = coupure brutale → messages d'audit différents.

### 4.6 `api.js` — jetons sur le REST
Un middleware sur `/api` lit `Authorization: Bearer <jeton>` : inconnu → **401** + audit. `adminOnly` protège `/api/audit` et `/api/barrier/open` : client → **403** + audit `TENTATIVE · DENIED`. `/api/barrier/open?motif=URGENCE` passe par le même `handleBarrierCommand`.

### 4.7 `audit.js`, `db.js`, `brokerLog.js` — le journal d'audit global
**`audit({categorie, resultat, source, objet, typeObjet, message, ts})`** est le seul moyen d'écrire une entrée. Elle fait 3 choses :
1. `saveAudit()` → table SQLite `audit` (une colonne par champ de la spec §17.1),
2. affiche `[audit] …` sur la console (trace locale du Fog),
3. appelle les abonnés `onAudit` → `wsServer` l'envoie aux admins.

**`readAudit({ categorie, source, limit })`** — les plus récentes d'abord, les deux filtres sont facultatifs (`@categorie IS NULL OR categorie = @categorie`), limite plafonnée à 1000.

**`brokerLog.js`** lit `mosquitto.log` comme `tail -f` (vérifie la taille toutes les 500 ms, ne lit que les nouveaux octets) et reconnaît 3 sortes de lignes :
| Ligne du log | Audit |
|---|---|
| `New client connected … as sp-pc1 (… u'pc1')` | retient identifiant client → compte ; un compte qui n'est pas un objet (observer, outils) = `CONNEXION` |
| `Client … disconnected: not authorised` | `ERREUR · DENIED` (source devinée d'après l'identifiant client, sinon `INCONNU`) |
| `Denied PUBLISH from sp-pc1 (… 'parking/barrier/cmd' …)` | `TENTATIVE · DENIED`, source = le compte |

### 4.8 `index.js` — démarrage et arrêt
Écrit `CONNEXION fog — démarrage` au lancement. Sur Ctrl+C : `COUPURE fog — arrêt`, publie lui-même `offline` (le Last Will ne sert qu'en cas de plantage), puis s'arrête.

---

## 5. Application mobile

| Fichier | Contenu |
|---|---|
| `config.ts` | `FOG_WS_URL` et `CLIENT_TOKEN`, tous deux lus dans `mobile/.env` |
| `hooks/useParkingSocket.ts` | le WebSocket : jeton, rôle, statut, audit, `sendCommand()` |
| `lib/messages.ts` | codes d'accusé et statut de connexion → phrases en français |
| `lib/localLog.ts` | trace locale (50 événements, AsyncStorage) |
| `components/BarrierControls.tsx` | boutons de la barrière (remplace `BarrierButton.tsx`) |
| `components/StatusPanel.tsx` | voyant coloré + message de connexion lisible |
| `components/AuditRow.tsx`, `FilterChips.tsx` | une ligne d'audit, une rangée de filtres |
| `src/app/index.tsx` | vue client : Entrée / Sortie, liens Journal et Admin |
| `src/app/admin.tsx` | vue admin : formulaire du jeton, Urgence / Fermer, console d'audit |
| `src/app/journal.tsx` | écran de la trace locale |

### 5.1 Secrets
- `EXPO_PUBLIC_FOG_TOKEN` (jeton client) dans `mobile/.env`, ignoré par git. Les valeurs `EXPO_PUBLIC_*` se retrouvent **dans l'application**, donc seul le jeton à faibles droits y va.
- Le **jeton admin** est saisi sur l'écran admin et gardé avec `expo-secure-store` (Keychain / Keystore). Dans un navigateur, SecureStore n'existe pas : `admin.tsx` le garde alors seulement en mémoire.
- `config.ts` : l'adresse du Fog est l'ordinateur qui lance Expo (`hostUri`) dans Expo Go, et l'adresse de la page elle-même dans un navigateur.

### 5.2 `useParkingSocket(token)`
Renvoie `{ state, status, connected, role, audit, sendCommand }`.
- Se connecte à `FOG_WS_URL?token=…`. `hello` → `status = "live"`, `role`. `audit` / `audit-entry` → la liste de l'admin (plus récentes d'abord, 500 max).
- **Code de fermeture 4001** (jeton refusé) → `status = "denied"` et **pas de nouvelle tentative** (réessayer ne servirait à rien). Toute autre fermeture → `status = "lost"`, nouvelle tentative toutes les 2 s.
- **Reprise propre :** à la fermeture, chaque commande qui attend encore son accusé est résolue avec `DISCONNECTED` au lieu de rester bloquée.
- `sendCommand(action, motif)` donne à chaque commande un `reqId` aléatoire et garde `reqId → resolve` dans une `Map` ; l'`ack` correspondant résout la Promise.
- Les connexions, pertes et refus sont ajoutés à la trace locale — une fois par coupure, pas à chaque tentative.

### 5.3 Messages lisibles — `lib/messages.ts`
| Code | Affiché |
|---|---|
| `FULL` | Parking complet : entrée refusée. La sortie reste possible. |
| `RATE_LIMITED` | Trop de demandes : patientez 3 s. |
| `DENIED` | Action réservée à l'administrateur. |
| `OFFLINE` / `TIMEOUT` | La barrière (PC 2) est hors ligne. / La barrière n'a pas répondu. |
| `DISCONNECTED` | Commande annulée : connexion perdue. |
| statut `lost` / `denied` | Serveur Fog injoignable — nouvelle tentative dans 2 s / Accès refusé : jeton invalide (vérifiez mobile/.env) |

`BarrierControls` désactive ses boutons hors connexion ou pendant l'attente (« Envoi… »), affiche la phrase en vert ou en rouge, et écrit le résultat dans la trace locale (« mes actions »).

### 5.4 Deux vues
- **Client (`/`)** — l'écran du TP0 inchangé + zone d'état + `Ouvrir la barrière` (`OUVRIR ENTREE`) et `Sortie` (`OUVRIR SORTIE`). Aucun audit nulle part.
- **Admin (`/admin`)** — formulaire du jeton la première fois, puis `StatusPanel`, `Ouverture d'urgence` (`OUVRIR URGENCE`) et `Fermer`, et la console d'audit : liste en temps réel, filtrée sur le téléphone avec deux rangées de puces (type : `CONNEXION`… / source : `PC1`…). Un jeton client saisi ici se connecte mais ne reçoit aucun audit (c'est le Fog qui décide, pas l'application).

### 5.5 Trace locale — `lib/localLog.ts` + `/journal`
`addLocalEvent(categorie, message)` garde les 50 derniers événements (plus récents d'abord) en mémoire et dans AsyncStorage : ils survivent à un redémarrage de l'application et restent visibles même quand le Fog est arrêté. `watchLocalEvents(fn)` permet à l'écran de se mettre à jour en direct.

---

## 6. Deux exemples, de bout en bout

**A. Parking complet, un client touche « Ouvrir la barrière »**
1. Application → `{"type":"command","target":"barrier","action":"OUVRIR","motif":"ENTREE","reqId":"k3j9x1"}`
2. `wsServer` → `handleBarrierCommand` → `checkCommand` : rôle OK, pas de rafale, `occupees 2 ≥ capacité 2` → `FULL`
3. `audit({TENTATIVE, DENIED, MOBILE, "app 192.168.11.138 (client)", "OUVRIR ENTREE refusé — parking complet (2/2)"})` → SQLite + console + écrans admin
4. Application ← `{"type":"ack","reqId":"k3j9x1","ok":false,"code":"FULL"}` → « Parking complet : entrée refusée. La sortie reste possible. » + trace locale
5. Rien n'est publié : la barrière ne reçoit jamais de commande.

**B. Quelqu'un utilise le mot de passe de `pc1` pour ouvrir la barrière**
1. `mosquitto_pub -u pc1 -P … -t parking/barrier/cmd -m '{"action":"OUVRIR"}'`
2. L'ACL n'a pas de `write parking/barrier/cmd` pour `pc1` → le broker jette le message et écrit `Denied PUBLISH from … 'parking/barrier/cmd'`
3. `brokerLog.js` lit la ligne → `audit({TENTATIVE, DENIED, PC1, "parking/barrier/cmd", "publication interdite par l'ACL (compte pc1…)"})`
4. PC 2 ne voit jamais le message.

---

## 7. Comment c'est vérifié

`npm run scenarios` (`fog/tools/scenarios.js`) joue les attaques contre le broker et le Fog en marche et affiche ✓ / ✗ :

| Scénario | Bloqué par |
|---|---|
| S1 client anonyme, S1b mauvais mot de passe | `mosquitto.conf` + `passwd` |
| S2 `pc1` publie une commande de barrière | `acl` (+ `brokerLog.js` pour l'audit) |
| S8 fausses données (incohérente, hors bornes, place inconnue) | `rules.js` `checkPlaceMessage` |
| WS sans jeton / avec un mauvais jeton | `wsServer.js` → fermeture 4001 |
| S9 un client demande l'audit (WS et REST) | `wsServer.js` / `api.js` `adminOnly` |
| S7 3 commandes d'affilée | `rules.js` anti-rafale |

Vérifié le 2026-12-18 avec un broker de test : 9/9, plus S5 / S6 (verrou de capacité, sortie et urgence autorisées), `FERMER` par un client → DENIED, S13 (PC 2 hors ligne → `OFFLINE`). Les deux firmwares compilent ; l'application passe `tsc` et le lint. Reste à faire sur le vrai montage : Wokwi et un téléphone (tâche SP-53).

## 7.1 Tests de sécurité du broker — `npm run test:acl`

`fog/tools/test-acl.js` teste automatiquement l'**authentification** et l'**ACL**, et affiche le résultat sous forme de tableau :

```
1. AUTHENTIFICATION — qui peut se connecter au broker ?
  ✓ client anonyme (sans compte)               refusé
  ✓ pc1 avec un mauvais mot de passe           refusé
  ✓ pc1 avec son mot de passe (fog/.env)       accepté
  ...
2. ACL — qui peut lire (R) / écrire (W) sur quel topic ?
  topic                         pc1           pc2           fog           observer
  parking/spaces/P01/state      W ✓           R ✓           R ✓           R ✓
  parking/barrier/cmd           - ✓           R ✓           RW ✓          R ✓
  ...
RÉSULTAT : 46/46 tests réussis ✓
```

- **10 tests de connexion :** client anonyme, utilisateur inconnu, chaque compte avec un mauvais mot de passe (refusé), chaque compte avec son mot de passe de `fog/.env` (accepté).
- **36 cases d'ACL :** 4 comptes × 9 topics, chacune comparée au tableau `EXPECTED` en haut du fichier (= spec §15.1).
- **Écriture** = le compte publie en QoS 1 ; le broker répond « Not authorized » quand l'ACL refuse. **Lecture** = le compte s'abonne et un expéditeur réservé au test publie : le message arrive-t-il ? (Mosquitto accepte tous les abonnements et retient sans prévenir ce que le compte n'a pas le droit de lire, donc la livraison est la seule vraie preuve.)
- Il lance **son propre broker jetable** (Docker, port 18830) avec les vrais `mosquitto.conf`, `acl` et `passwd`, puis le supprime : le système en marche n'est jamais touché, et chaque lancement utilise l'`acl` **tel qu'il est maintenant**.

**Démo pour le professeur : changer une règle, voir le résultat.**
1. `npm run test:acl` → `46/46 ✓`.
2. Ouvrir une faille dans `fog/mosquitto/acl` : ajouter `topic write parking/barrier/cmd` sous `user pc1`.
3. Relancer `npm run test:acl` → `parking/barrier/cmd   W ✗ (≠-)` dans la colonne pc1, `1/46 tests en échec ✗` : le test voit que PC 1 pourrait maintenant ouvrir la barrière.
4. Retirer la ligne → de nouveau `46/46 ✓`.

Autres changements à essayer : retirer `topic read parking/barrier/cmd` de `pc2` (PC 2 ne recevrait plus les commandes → `- ✗ (≠R)`), ou changer un mot de passe dans `fog/.env` sans `npm run users` (→ « accepté » attendu, « refusé » obtenu, avec le conseil de lancer `npm run users`).

## 8. Limites (spec §20)
- Pas de TLS : les mots de passe MQTT et les jetons circulent en clair sur le réseau local.
- Jetons statiques sans expiration ; le jeton client est visible dans l'application (il ne donne que les droits client).
- Anti-rafale par connexion (se reconnecter le remet à zéro).
- Les journaux locaux des ESP32 sont en RAM (perdus au redémarrage) ; le Fog garde la copie centrale.
- PC 2 ne journalise une connexion refusée qu'au premier échec d'une coupure (PC 1 a été corrigé pour la journaliser à chaque coupure).
