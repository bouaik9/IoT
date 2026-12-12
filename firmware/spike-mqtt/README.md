# SP-11 spike — Wokwi ESP32 → Mosquitto

> 🇫🇷 [Version française](README-fr.md)

Connectivity test before writing the real firmware. It connects to Wokwi-GUEST, then checks DNS → TCP → MQTT one layer at a time, publishes `parking/spike/hello` every 2 s, and echoes anything sent to `parking/spike/cmd` back on `parking/spike/echo`. It registers a Last Will (`parking/devices/spike/status offline`). The green LED is on while MQTT is connected.

- Broker address: [`include/config.h`](include/config.h) (options A / B / C)
- Procedure and results: [docs/spikes/SP-11-wokwi-mqtt.md](../../docs/spikes/SP-11-wokwi-mqtt.md)

```bash
pio run          # then F1 → Wokwi: Start Simulator
```
