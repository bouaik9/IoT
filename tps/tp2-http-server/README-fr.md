# TP2 — Smart Parking : une place connectée, puis tout le parking

> 🇬🇧 [English version](README.md)

**Ce que fait le projet :** l'ESP32 mesure la distance avec un **HC-SR04**, décide localement (**Edge**) si la place **P01** est libre (`> 50 cm`) ou occupée (`≤ 50 cm`), pilote une LED verte/rouge et publie son état sous forme d'**API JSON**. Une page web séparée, `client/parking.html`, **interroge** (polling) cette API toutes les 3 s (`fetch`) et affiche une carte par place ainsi qu'un résumé.

```
HC-SR04 ──TRIG/ECHO──► ESP32 (Edge : d ≤ 50 cm ?) ──► LED verte/rouge
                              │
                              └─ HTTP GET /api/parking/P01 ◄── fetch toutes les 3 s ── parking.html
```

**Fichiers**

| Fichier | Rôle |
|---|---|
| `diagram.json` | circuit : ESP32 + HC-SR04 (TRIG 5, ECHO 18) + LED verte 26 / rouge 27 via 1 kΩ |
| `wokwi.toml` | chemins du firmware + **redirection de port** `localhost:8180 → ESP32:80` |
| `platformio.ini` | configuration de compilation ESP32 / Arduino |
| `src/esp32-http-server.cpp` | mesure, décision Edge, LED, Wi-Fi, API HTTP, CORS + pré-requête `OPTIONS` (état après l'étape 9, Annexe A) |
| `client/parking.html` | client web : cartes, résumé (ex. 11.5), « hors portée » (ex. 6.5 c), extensions 11.6 (a) « Libres seulement » et (d) places libres en premier |

**API**
```
GET /api/parking/P01  →  {"place":"P01","distance":23.4,"seuil":50,"etat":"OCCUPEE"}
```

**Lancer**
1. Ouvrez **ce dossier** dans VS Code → `pio run` → `[SUCCESS]`.
2. `F1` → **Wokwi: Start Simulator**. Moniteur série : `connecte`, puis `Serveur HTTP demarre : http://localhost:8180/api/parking/P01`.
3. Tester l'API :
   ```bash
   curl -i localhost:8180/api/parking/P01               # 200 + JSON
   curl -i -X OPTIONS localhost:8180/api/parking/P01    # 204 + en-têtes Access-Control-*
   ```
4. Client web : `cd client && python3 -m http.server 5500` → http://localhost:5500/parking.html
5. Déplacez le curseur du HC-SR04 : 120 cm → **LIBRE** (vert), 25 cm → **OCCUPÉE** (rouge). Arrêtez Wokwi → la carte passe à **HORS LIGNE**.
6. *(Partie 2)* Partager avec les autres groupes : `ngrok http 8180`, puis ajoutez leurs URL dans `PLACES` de `parking.html`. Ne committez jamais votre jeton ngrok.

**Limites (raison d'être du Challenge I) :** la page interroge toutes les 3 s même quand rien ne change (délai de 0 à 3 s, requêtes inutiles qui augmentent avec *clients × places*), et il est impossible d'envoyer une commande à l'ESP32.

**Réutilisé dans le Challenge I :** `lireDistanceCm()`, `appliquerEtat()`, `connecterWiFi()`, la boucle `millis()`, le seuil de 50 cm, la forme du JSON (`place`, `etat`, `distance`, `seuil`) et les idées d'interface cartes/résumé.
