# TP1 — PlatformIO + Wokwi: Blink on ESP32

> 🇫🇷 [Version française](README-fr.md)

**What it does:** blinks a green LED on GPIO 23 (through a 220 Ω resistor) every second and prints `LED ON` / `LED OFF` on the serial monitor.

**Files**

| File | Role |
|---|---|
| `platformio.ini` | what to compile and for which board (`[env:esp32]`) |
| `src/main.cpp` | the ESP32 program |
| `diagram.json` | the simulated circuit (ESP32 + resistor + LED) |
| `wokwi.toml` | where Wokwi finds the compiled firmware |

**Run**
1. Open **this folder** in VS Code (the one containing `platformio.ini`).
2. `pio run` → must end with `[SUCCESS]`.
3. `F1` → **Wokwi: Start Simulator** → the LED blinks; the serial monitor shows `Smart Parking P01 - ESP32 pret`, then `LED ON` / `LED OFF`.

**Reused in Challenge I:** the compile → simulate workflow and the 4-file project structure, for both `firmware/pc1-places` and `firmware/pc2-access`.
