# firmware/ — ESP32 programs (PlatformIO + Wokwi)

| Folder | Sprint | Task(s) | Content |
|---|---|---|---|
| `spike-mqtt/` | 1 | SP-11 | connectivity test: can a Wokwi ESP32 reach our Mosquitto broker? |
| `pc1-places/` | 1 | SP-13 → SP-15 | PC 1: 2 × HC-SR04 + 4 LEDs, publishes space states over MQTT |
| `pc2-access/` | 2 | SP-22 → SP-25 | PC 2: servo barrier + LCD1602 + global LEDs, subscribes to space states |

Each folder is a standalone PlatformIO project: open **that folder** in VS Code, run `pio run`, then `F1` → **Wokwi: Start Simulator**.
Pin maps and MQTT topics: [spec.md §4–6](../spec.md).
