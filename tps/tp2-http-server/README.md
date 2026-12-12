# TP2 — Smart Parking: one connected space, then the whole car park

> 🇫🇷 [Version française](README-fr.md)

**What it does:** the ESP32 measures the distance with a **HC-SR04**, decides locally (**Edge**) whether space **P01** is free (`> 50 cm`) or occupied (`≤ 50 cm`), drives a green/red LED, and publishes its state as a **JSON API**. A separate web page, `client/parking.html`, **polls** that API every 3 s (`fetch`) and shows one card per space plus a summary.

```
HC-SR04 ──TRIG/ECHO──► ESP32 (Edge: d ≤ 50 cm ?) ──► LEDs green/red
                              │
                              └─ HTTP GET /api/parking/P01 ◄── fetch every 3 s ── parking.html
```

**Files**

| File | Role |
|---|---|
| `diagram.json` | circuit: ESP32 + HC-SR04 (TRIG 5, ECHO 18) + LED green 26 / red 27 via 1 kΩ |
| `wokwi.toml` | firmware paths + **port forwarding** `localhost:8180 → ESP32:80` |
| `platformio.ini` | ESP32 / Arduino build config |
| `src/esp32-http-server.cpp` | measurement, Edge decision, LEDs, Wi-Fi, HTTP API, CORS + `OPTIONS` pre-flight (state after step 9, Annexe A) |
| `client/parking.html` | web client: cards, summary (ex. 11.5), "out of range" (ex. 6.5 c), extensions 11.6 (a) "Libres seulement" and (d) free spaces first |

**API**
```
GET /api/parking/P01  →  {"place":"P01","distance":23.4,"seuil":50,"etat":"OCCUPEE"}
```

**Run**
1. Open **this folder** in VS Code → `pio run` → `[SUCCESS]`.
2. `F1` → **Wokwi: Start Simulator**. Serial monitor: `connecte`, then `Serveur HTTP demarre : http://localhost:8180/api/parking/P01`.
3. Test the API:
   ```bash
   curl -i localhost:8180/api/parking/P01               # 200 + JSON
   curl -i -X OPTIONS localhost:8180/api/parking/P01    # 204 + Access-Control-* headers
   ```
4. Web client: `cd client && python3 -m http.server 5500` → http://localhost:5500/parking.html
5. Move the HC-SR04 slider: 120 cm → **LIBRE** (green), 25 cm → **OCCUPÉE** (red). Stop Wokwi → card turns **HORS LIGNE**.
6. *(Part 2)* Share with other groups: `ngrok http 8180`, then add their URLs to `PLACES` in `parking.html`. Never commit your ngrok authtoken.

**Limits (why Challenge I exists):** the page asks every 3 s even when nothing changes (0–3 s delay, wasted requests that grow with *clients × spaces*), and there is no way to send a command back to the ESP32.

**Reused in Challenge I:** `lireDistanceCm()`, `appliquerEtat()`, `connecterWiFi()`, the `millis()` loop, the 50 cm threshold, the JSON payload shape (`place`, `etat`, `distance`, `seuil`) and the card/summary UI ideas.
