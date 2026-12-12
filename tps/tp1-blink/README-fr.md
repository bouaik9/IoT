# TP1 — PlatformIO + Wokwi : Blink sur ESP32

> 🇬🇧 [English version](README.md)

**Ce que fait le programme :** fait clignoter chaque seconde une LED verte sur GPIO 23 (via une résistance de 220 Ω) et affiche `LED ON` / `LED OFF` dans le moniteur série.

**Fichiers**

| Fichier | Rôle |
|---|---|
| `platformio.ini` | quoi compiler et pour quelle carte (`[env:esp32]`) |
| `src/main.cpp` | le programme de l'ESP32 |
| `diagram.json` | le circuit simulé (ESP32 + résistance + LED) |
| `wokwi.toml` | où Wokwi trouve le firmware compilé |

**Lancer**
1. Ouvrez **ce dossier** dans VS Code (celui qui contient `platformio.ini`).
2. `pio run` → doit se terminer par `[SUCCESS]`.
3. `F1` → **Wokwi: Start Simulator** → la LED clignote ; le moniteur série affiche `Smart Parking P01 - ESP32 pret`, puis `LED ON` / `LED OFF`.

**Réutilisé dans le Challenge I :** la démarche compiler → simuler et la structure de projet en 4 fichiers, pour `firmware/pc1-places` et `firmware/pc2-access`.
