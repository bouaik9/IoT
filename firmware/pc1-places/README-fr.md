# PC 1 — Nœud des places (SP-13, SP-14, SP-15 · Challenge II : SP-41)

> 🇬🇧 [English version](README.md)

**Ce que fait le programme :** deux capteurs HC-SR04 surveillent les places **P01** et **P02**. Toutes les 200 ms, l'ESP32 mesure les deux. Il décide lui-même (**Edge**) `≤ 50 cm ⇒ OCCUPEE` et pilote une LED verte/rouge par place. Quand une place change, il **publie** le nouvel état en MQTT. Il publie uniquement en cas de changement : pas de polling.

```
HC-SR04 P01 ─┐                           ┌─► LED P01 (verte 26 / rouge 27)
             ├─► ESP32 (≤ 50 cm ?) ───────┼─► LED P02 (verte 25 / rouge 33)
HC-SR04 P02 ─┘   2 lectures identiques    └─► MQTT  parking/spaces/P0x/state  (QoS 1, retenu)
```

| Fichier | Rôle |
|---|---|
| `diagram.json` | circuit (SP-13) : ESP32 + 2 × HC-SR04 (P01 : TRIG 5 / ECHO 18 · P02 : TRIG 19 / ECHO 23) + 4 LED via 1 kΩ (P01 : 26 / 27 · P02 : 25 / 33) |
| `src/main.cpp` | firmware (SP-14 + SP-15) : structure `Place`, boucle `millis()`, anti-rebond, MQTT avec Last Will |
| `include/secrets.h` | **ignoré par git** : `MQTT_HOST`, `MQTT_USER` (`pc1`), `MQTT_PASSWORD` (Challenge II). Modèle : `include/secrets.example.h` |
| `include/journal.h` | journal local (Challenge II) : 20 derniers événements en RAM, affichés sur le moniteur série, envoyés au Fog sur `parking/logs/pc1` |
| `platformio.ini` | configuration de compilation + bibliothèque `256dpi/MQTT` (publication QoS 1 + retain + Last Will) |
| `wokwi.toml` | où Wokwi trouve le firmware compilé |

**Ce qui vient du TP2 :** `lireDistanceCm()` (reçoit maintenant les broches en paramètres), `appliquerEtat()`, `connecterWiFi()`, le seuil de 50 cm, la forme du JSON (`place`, `etat`, `distance`, `seuil`) et la boucle `millis()`. Le serveur HTTP est remplacé par MQTT.

**Fonctionnement de `main.cpp`**
1. `setup()` : broches, une première mesure (pour que les LED soient justes tout de suite), Wi-Fi, MQTT.
2. `connecterMqtt()` : enregistre le Last Will (`pc1/status = offline`), se connecte, publie `online`, puis **republie les deux états** pour que les valeurs retenues soient à jour.
3. `loop()` : `mqtt.loop()` à chaque tour ; reconnexion toutes les 3 s si besoin ; toutes les 200 ms, `mesurer()` chaque place.
4. `mesurer()` (anti-rebond) : une lecture différente de l'état actuel doit se produire **2 fois de suite** (≈ 400 ms) avant que l'état change. Cela évite le clignotement quand une voiture est pile au seuil de 50 cm. Ensuite les LED changent et `publierEtat()` publie.

**Challenge II (SP-41, spec §15)**
- **Compte dédié :** PC 1 se connecte en tant que `pc1`. L'ACL du broker ne l'autorise à écrire que `parking/spaces/+/state`, `parking/devices/pc1/status` et `parking/logs/pc1` : il ne peut pas ouvrir la barrière. Le mot de passe est dans `include/secrets.h`, jamais dans `main.cpp`.
- **Contrôle de bornes à l'Edge :** une mesure hors de la plage du HC-SR04 (2–400 cm, sauf 999 = pas d'écho) est ignorée (l'état ne change pas) et journalisée une fois.
- **Journal local** (`journaliser()`) : démarrage, Wi-Fi perdu / retrouvé, MQTT perdu / retrouvé (avec la durée de la coupure), connexion refusée (`auth refusee`), mesure hors bornes. Les événements survenus pendant que le broker est injoignable sont gardés et envoyés à son retour. Le champ `age` permet au Fog de les dater à l'heure réelle.
```
[    0.0 s] CONNEXION  ESP32 PC1        demarrage
[   12.4 s] COUPURE    ESP32 PC1 mqtt   connexion au broker perdue
[   15.5 s] CONNEXION  ESP32 PC1 mqtt   reconnecte apres 3.1 s
```

## Lancer

1. Démarrer le broker : `docker compose -f fog/docker-compose.yml up -d` (depuis la racine du dépôt).
2. `cp include/secrets.example.h include/secrets.h`, puis renseigner `MQTT_HOST` (l'IP de l'ordinateur du broker, ou `host.wokwi.internal` si le broker tourne sur cet ordinateur) et `MQTT_PASSWORD` (= `MQTT_PASS_PC1` dans le `fog/.env` d'Ayoub). Sans ce fichier, la compilation s'arrête avec un message clair.
3. VS Code → **Open Folder** → `firmware/pc1-places` → `pio run` → `F1` → **Wokwi: Start Simulator**.

**Moniteur série attendu**
```
Smart Parking - PC 1 (spaces P01, P02)
Wi-Fi: connecting to Wokwi-GUEST... connected, IP 10.13.37.2
MQTT: connecting to 192.168.1.20:1883 as pc1 ... connected
PUB parking/spaces/P01/state {"place":"P01","etat":"LIBRE","distance":120.0,"seuil":50}
PUB parking/spaces/P02/state {"place":"P02","etat":"LIBRE","distance":120.0,"seuil":50}
P01 -> OCCUPEE (25.0 cm)                       ← après avoir mis le curseur de P01 à 25 cm
PUB parking/spaces/P01/state {"place":"P01","etat":"OCCUPEE","distance":25.0,"seuil":50}
```

## Vérifier avec le serveur Fog
```bash
cd fog && npm start          # terminal 1 → [state] P01 OCCUPEE · P02 LIBRE | libres 1/2 | …
docker exec sp-mosquitto mosquitto_sub -v -t 'parking/#'    # terminal 2 (optionnel) : messages bruts
```
| Action dans Wokwi | Résultat attendu |
|---|---|
| curseur P01 à 25 cm | LED rouge P01 ; Fog : `P01 OCCUPEE`, `libres 1/2` en moins d'une seconde |
| les deux curseurs sous 50 cm | Fog : `libres 0/2 COMPLET` |
| curseur remis à 120 cm | LED verte ; Fog : `LIBRE` |
| arrêter la simulation | après le keep-alive (jusqu'à ~1 min), Fog : `pc1 offline`, les deux places `HORS LIGNE` |

Ne lancez pas `npm run simulate` en même temps : le simulateur se fait lui aussi passer pour PC 1.
