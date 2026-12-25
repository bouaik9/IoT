# Smart Parking — Couche Cloud (Challenge III, MERN local)

> 🇬🇧 [English version](README.md)

Le Cloud garde l'**historique long terme** que le Fog ne garde pas : chaque changement d'état IoT et chaque entrée
d'audit est enregistré dans **MongoDB**, affiché dans un **tableau de bord React**, et expliqué par un **chatbot** qui
n'utilise que les données enregistrées. Tout tourne sur le PC du Fog, sans Internet (« Cloud local »).

```
ESP32 (Edge) ──MQTT──► Mosquitto ──► Fog (Node.js, SQLite : état en direct, dernières heures)
                                       │ publie chaque événement d'historique et chaque entrée d'audit
                                       ▼ parking/history · parking/audit   (QoS 1, non retenus)
                                     Mosquitto ──► Serveur Cloud (compte « cloud », lecture seule)
                                                     │ enregistre, PUIS acquitte (PUBACK)
                                                     ▼
                                                   MongoDB  ◄── API Express (port 4100) ◄── Tableau de bord React + chatbot
```

| Partie | Fichier | Rôle |
|---|---|---|
| MongoDB | `docker-compose.yml` | base `smartparking`, collections `events` et `audit`, données gardées dans le volume `sp-mongo-data` |
| Ingestion | `server/ingest.js` | abonné MQTT, session persistante, acquitte seulement après l'enregistrement |
| Modèles | `server/db.js` | schémas, index temporels, enregistrement idempotent |
| API | `server/api.js` | résumé, séries temporelles, tableaux filtrés, chatbot |
| Chatbot | `server/chat.js` | règles en français, répond depuis MongoDB, cite ses sources |
| Données de démo | `server/seed.js` | 7 jours d'historique varié |
| Tableau de bord | `client/` | React (Vite) + recharts |

## 1. Lancer

Prérequis : Docker, Node.js ≥ 22, le broker et le Fog du Challenge II (`fog/README-fr.md`).

```bash
# 0. une fois : le compte MQTT du Cloud (fog/.env doit contenir MQTT_PASS_CLOUD)
cd fog && npm run users && docker compose restart && cd ..   # passwd avec le compte « cloud », broker rechargé
cp cloud/.env.example cloud/.env                              # mettre le même MQTT_PASS_CLOUD que dans fog/.env

# 1. MongoDB
docker compose -f cloud/docker-compose.yml up -d

# 2. Serveur Cloud (ingestion + API sur http://localhost:4100)
cd cloud/server && npm install && npm start

# 3. (optionnel) 7 jours de données de démo
npm run seed                    # relancer = remplace les données de démo ; les vraies données sont gardées
npm run seed -- --clear         # supprime seulement les données de démo

# 4. Tableau de bord (autre terminal) → http://localhost:5173
cd cloud/client && npm install && npm run dev
```

Le Fog doit tourner avec la version Challenge III (il publie `parking/history` et `parking/audit`).
`npm run build` dans `cloud/client` crée `client/dist/` ; le serveur Cloud sert alors aussi le tableau de bord sur
http://localhost:4100 (plus besoin de `npm run dev`).

## 2. A. Ingestion fiable

Le Fog publie chaque événement **une fois qu'il est dans SQLite** (`db.js` → `onEvent` / `onAudit` → `publishToCloud`) :

```json
parking/history  {"id":"ev-42","ts":"…","kind":"place","subject":"P01","value":"OCCUPEE","source":"PC1","distance":21,
                  "global":{"total":2,"libres":1,"occupees":1,"horsLigne":0,"complet":false}}
parking/audit    {"id":"au-17","ts":"…","categorie":"TENTATIVE","resultat":"DENIED","source":"MOBILE","objet":"…","message":"…"}
```

Trois règles garantissent que rien n'est perdu et que rien n'est compté deux fois :

| Règle | Comment | Contre quoi |
|---|---|---|
| **Session persistante** | client id `sp-cloud`, `clean: false`, QoS 1 | serveur Cloud arrêté : le broker garde les messages et les envoie à son retour |
| **Acquitter après l'enregistrement** | `client.handleMessage` n'envoie le PUBACK qu'après l'enregistrement dans MongoDB ; réessaie toutes les 2 s | MongoDB arrêté : le message reste « non acquitté » et n'est pas perdu |
| **Enregistrement idempotent** | `_id` = l'id du Fog, `updateOne(..., {$setOnInsert}, {upsert:true})` | le broker renvoie un message (QoS 1 = « au moins une fois ») : enregistré une seule fois |

Index temporels (`db.js`) : `events {ts:-1}`, `events {subject:1, ts:-1}`, `audit {ts:-1}`, `audit {categorie:1, ts:-1}`.
Chaque requête du tableau de bord est une plage de temps, donc elle utilise un index.

Testé (2026-12-25) : Cloud arrêté pendant que PC 1 envoie 3 états → 8 messages reçus après le redémarrage, dans l'ordre ;
MongoDB arrêté → « MongoDB unavailable — retrying every 2 s », puis le message est enregistré au retour de MongoDB.

Limite : le broker tourne avec `persistence false`, donc la file d'un Cloud hors ligne est perdue si **le broker**
redémarre. Mettre `persistence true` dans `mosquitto.conf` pour la garder sur disque.

## 3. B. Tableau de bord

Ligne de filtres en haut (dernière heure, 24 h, 7 jours, dates personnalisées) : elle s'applique à tout, chatbot compris.

- **Tuiles KPI :** changements de place, ouvertures de barrière, DENIED, RATE_LIMITED, coupures, anomalies.
- **Occupation :** places occupées / libres / hors ligne après chaque changement (courbe en escalier, car un état dure jusqu'au changement suivant).
- **Audit dans le temps :** entrées par tranche (10 min, 1 h ou 6 h selon la période), empilées par catégorie.
- **Tableau d'audit :** filtres par catégorie, résultat, source et texte du message.
- **Tableau de l'historique IoT :** filtres par type (places, barrière, objets) et par objet.

Chaque graphique a un bouton **Graphique / Tableau**. Les thèmes clair et sombre suivent le réglage du système.
L'en-tête indique si MongoDB est connecté et si l'ingestion MQTT reçoit bien le Fog.

## 4. C. Chatbot d'explication

Pas de modèle d'IA : **mots-clés → requête MongoDB → phrase en français avec citations**. Chaque réponse liste les
entrées enregistrées qu'elle utilise (heure, source, objet) : on peut la vérifier dans les tableaux.

| Question (exemples) | Ce qu'il fait |
|---|---|
| « Résume l'activité des dernières 24 h » | nombres par catégorie / résultat, taux d'occupation, % du temps complet, ouvertures, points notables |
| « Pourquoi les refus d'hier ? » | regroupe les DENIED par cause : verrou de capacité, ACL du broker, rôle, jeton, mot de passe MQTT ; explique chacune |
| « Coupures répétées de PC1 ? » | coupures (Last Will) par source, durée jusqu'à la reconnexion, « répétées » si ≥ 3, groupe le plus serré |
| « Est-ce que P02 oscille ? » | oscillation = ≥ 4 changements d'une place en moins de 2 min, plus les anomalies « rebond » du Fog |
| « Quelles anomalies ? » / « Des rafales ? » | données rejetées par le Fog (hors bornes, incohérentes…) / RATE_LIMITED |
| « Ouvertures de barrière aujourd'hui » / « Taux d'occupation » | ouvertures par motif / occupation, heure la plus chargée |

Période dans la question : « dernière heure », « 3 h », « aujourd'hui », « hier », « 3 jours », « semaine ».
Sinon, la période du tableau de bord est utilisée. « aide » affiche les exemples.

## 5. D. Données de démo

`npm run seed` écrit 7 jours jusqu'à maintenant (environ 620 événements d'historique et 270 entrées d'audit) :

- P01 / P02 occupées et libérées (plus chargé de 7 h à 20 h), barrière ouverte aux entrées et sorties, entrées refusées quand c'est complet ;
- coupures répétées de PC 1 (4 en 45 min, il y a 3 jours vers 10 h), une coupure de PC 2 avec une urgence refusée pendant ce temps, un redémarrage du Fog ;
- une oscillation de P02 (il y a 5 jours, 15 h 12), des rafales de commandes, de fausses données capteur ;
- une attaque de nuit (mauvais jetons, puis mauvais mots de passe MQTT), PC 1 qui tente la barrière (ACL), des actions client réservées à l'admin.

Les documents de démo ont un `_id` qui commence par `seed-` : ils ne se mélangent jamais aux vraies données du Fog.

## 6. Sécurité

- Le compte MQTT `cloud` peut seulement **lire** `parking/history` et `parking/audit` (`fog/mosquitto/acl`) ; `npm run test:acl` le vérifie.
- MongoDB et l'API n'écoutent que sur `127.0.0.1` : l'audit est une donnée admin et reste sur le PC du Fog.
- `cloud/.env` (mot de passe) est ignoré par git.
