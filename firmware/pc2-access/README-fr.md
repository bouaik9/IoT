# PC 2 — Nœud d'accès (SP-22 → SP-25, SP-42)

> 🇬🇧 [English version](README.md)

Tourne sur l'**ordinateur B (Ayoub)**, branche `pc2`, à côté du serveur Fog.

**Ce qu'il fait :** écoute les états des places publiés par PC 1, calcule **lui-même** le nombre de places libres (Edge), l'affiche sur le LCD et les LED globales, et actionne la barrière (servo) quand le Fog envoie une commande. La barrière se referme seule après 5 s. Le LCD et les LED continuent de fonctionner même si le serveur Fog est arrêté.

```
parking/spaces/+/state ──► comptage des places libres ──► LCD « Places 1/2 libre » + LED verte / rouge
parking/barrier/cmd    ──► servo 90° (OUVRIR) / 0° (FERMER, ou auto après 5 s) ──► parking/barrier/state
```

| Composant | id Wokwi | Broche ESP32 |
|---|---|---|
| LCD1602 I2C (adresse 0x27) | `lcd` | SDA 21, SCL 22 |
| Servo SG90 | `servo` | PWM 13 |
| LED globale verte (non complet) | `ledg` | 26 via 1 kΩ |
| LED globale rouge (complet) | `ledr` | 27 via 1 kΩ |

| Fichier | Rôle |
|---|---|
| `diagram.json` | circuit (SP-22) |
| `src/main.cpp` | firmware : abonnements + comptage (SP-23), LCD + LED (SP-24), servo + fermeture auto + état de la barrière (SP-25), Challenge II connexion authentifiée / contrôles / garde Edge / journal local (SP-42) |
| `include/journal.h` | journal local : 20 derniers événements en RAM, affichés, envoyés au Fog sur `parking/logs/pc2` (spec §15.3) |
| `include/secrets.example.h` → `include/secrets.h` | adresse du broker + compte MQTT `pc2` et son mot de passe — `secrets.h` est ignoré par git |
| `platformio.ini` | bibliothèques : `256dpi/MQTT`, `ArduinoJson`, `LiquidCrystal_I2C`, `ESP32Servo` |

**LCD (16 caractères par ligne, rafraîchi seulement en cas de changement)**
```
Places 1/2 libre        PARKING COMPLET        Attente capteurs     ← rien reçu de PC 1 pour l'instant
Barriere FERMEE         Barriere OUVERTE
```

## Le Challenge II sur PC 2
- **Connexion :** `mqtt.connect("sp-pc2", "pc2", motDePasse)`. L'ACL du broker n'autorise `pc2` qu'à lire les places et les commandes, et à écrire l'état de la barrière, son statut et son journal. Une connexion refusée est journalisée une fois (`ERREUR DENIED`) et retentée toutes les 3 s.
- **Contrôle de ce qu'il reçoit :** un message de place avec un état inconnu, une distance hors de 2–400 cm (999 = pas d'écho est accepté) ou un état incohérent avec la distance est **ignoré**. Une action inconnue est journalisée `TENTATIVE ANOMALIE`.
- **Garde Edge :** `OUVRIR` avec `motif = ENTREE` est refusé quand son propre comptage indique que le parking est complet (`TENTATIVE DENIED`, état de la barrière republié `FERMEE` avec `source: "refus"`). `SORTIE` et `URGENCE` ouvrent toujours. C'est un second verrou derrière celui du Fog.
- **Journal local :** démarrage, Wi-Fi / MQTT perdu et retrouvé (avec la durée de la coupure), connexion refusée, ouvertures et fermetures, refus. Affiché sur le moniteur série, envoyé au Fog une fois connecté, y compris les événements survenus pendant une coupure.

## Lancer

1. Broker + Fog lancés sur cet ordinateur ([fog/README-fr.md](../../fog/README-fr.md)).
2. Une fois : `cp include/secrets.example.h include/secrets.h`, puis mettre `MQTT_PASS_PC2` de `fog/.env` dans `MQTT_PASSWORD`. Garder `MQTT_HOST "host.wokwi.internal"` (broker sur cet ordinateur).
3. VS Code → **Open Folder** → `firmware/pc2-access` → `pio run` → `F1` → **Wokwi: Start Simulator**.

`secrets.h` manquant ? La compilation s'arrête avec : *Copy include/secrets.example.h to include/secrets.h…*

**Moniteur série attendu**
```
Smart Parking - PC 2 (access: barrier, LCD, global LEDs)
[    0.0 s] CONNEXION  ESP32 PC2        demarrage
Wi-Fi: connecting to Wokwi-GUEST... connected, IP 10.13.37.2
MQTT: connecting to host.wokwi.internal:1883 as pc2 ... connected
[    4.1 s] CONNEXION  ESP32 PC2 mqtt   connecte au broker
PUB parking/barrier/state {"etat":"FERMEE","source":"boot"}
<<  parking/spaces/P01/state {"place":"P01","etat":"LIBRE","distance":120.0,"seuil":50}
LCD: libres 2/2 | barriere FERMEE
<<  parking/barrier/cmd {"action":"OUVRIR","motif":"ENTREE","source":"mobile","reqId":"k3j9x1"}
PUB parking/barrier/state {"etat":"OUVERTE","source":"mobile"}
[   21.3 s] TENTATIVE  servo barriere   OK ouverture ENTREE par mobile
```

## Tests (spec §9 et §19)
| # | Action | Attendu |
|---|---|---|
| B1 | P01 + P02 occupées (curseurs de PC 1 < 50 cm, ou touches 1 et 2 de `npm run simulate`) | LCD `PARKING COMPLET`, LED rouge |
| B2 | libérer une place | LCD `Places 1/2 libre`, LED verte |
| B3 | application → **Ouvrir la barrière** (ou `curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" "localhost:3000/api/barrier/open?motif=URGENCE"`) | servo à 90°, `OUVERTE` publié, `FERMEE` 5 s plus tard |
| S5 | complet + application **Ouvrir la barrière** | refusé par le Fog, le servo ne bouge pas |
| S13 | arrêter la simulation, admin **Ouverture d'urgence** | application : « La barrière (PC 2) est hors ligne » ; audit `COUPURE` (LWT) puis `ERREUR` |
| S3 | mauvais mot de passe dans `secrets.h` | moniteur série `ERREUR DENIED … identifiants invalides` ; audit `ERREUR DENIED PC2` |

Avant le Challenge II, n'importe qui pouvait envoyer une commande de barrière avec `mosquitto_pub` ; maintenant seul le compte `fog` peut publier sur `parking/barrier/cmd`.

**Vérifié :** `pio run` ✓ (RAM 16 %, flash 77 %). **À faire :** lancer dans Wokwi (B1–B3, S3, S5, S13), puis passer SP-22 → SP-25 et SP-42 à DONE.
