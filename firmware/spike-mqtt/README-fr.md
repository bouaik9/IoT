# Spike SP-11 — ESP32 Wokwi → Mosquitto

> 🇬🇧 [English version](README.md)

Test de connectivité avant d'écrire le vrai firmware. Il se connecte à Wokwi-GUEST, puis vérifie DNS → TCP → MQTT une couche à la fois, publie `parking/spike/hello` toutes les 2 s et renvoie sur `parking/spike/echo` tout ce qui est envoyé sur `parking/spike/cmd`. Il enregistre un Last Will (`parking/devices/spike/status offline`). La LED verte est allumée tant que MQTT est connecté.

- Adresse du broker : [`include/config.h`](include/config.h) (options A / B / C)
- Procédure et résultats : [docs/spikes/SP-11-wokwi-mqtt.md](../../docs/spikes/SP-11-wokwi-mqtt.md) (en anglais)

```bash
pio run          # puis F1 → Wokwi: Start Simulator
```
