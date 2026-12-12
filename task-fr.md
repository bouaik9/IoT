# Smart Parking — Challenge I · Tableau des tâches

> 🇬🇧 [English version](task.md) — **la version anglaise `task.md` est la source de vérité.**
> Les colonnes **Statut** et **Resp.** de ce fichier sont **synchronisées automatiquement** depuis `task.md` par le serveur du tableau de bord (`node board/server.js`). Pour changer un statut, modifiez `task.md` ou déplacez la carte sur le tableau.
>
> Valeurs de statut (codes conservés en anglais) : `TODO` (à faire) · `IN PROGRESS` (en cours) · `REVIEW` (en revue) · `DONE` (terminé) · `BLOCKED` (bloqué)
> Points : effort relatif (1 = quelques heures, 2 = une demi-journée, 3 = une journée, 5 = plusieurs jours)
> Spécification : [`spec-fr.md`](spec-fr.md)

## Équipe

| Clé | Nom | Rôle |
|---|---|---|
| A | Member A | Embarqué : firmware PC 1 & PC 2, circuits Wokwi |
| B | Member B | Serveur Fog (Mosquitto, Node.js) & application mobile |

**Répartition du travail :** nous découpons par **couche**, et non par fonctionnalité. Les deux membres se sont mis d'accord dès le premier jour sur les **contrats MQTT et WebSocket** (spec §6–7). Ensuite, A (objets) et B (serveur + application) travaillent en parallèle et testent contre le broker avec `mosquitto_pub` / `mosquitto_sub`, sans s'attendre. Les tâches d'intégration (`INT`) sont faites ensemble.

## Épopées

| Clé | Épopée |
|---|---|
| PREP | TP préalables (TP0–TP2) |
| PM | Gestion de projet & documentation |
| PC1 | PC 1 — Nœud des places (ESP32) |
| PC2 | PC 2 — Nœud d'accès (ESP32) |
| FOG | Serveur Fog (Mosquitto + Node.js) |
| APP | Application mobile (React Native) |
| INT | Intégration & tests |

---

## Sprint 0 — Fondations & planification

**Dates :** … → 2026-12-10
**Objectif :** Maîtriser les outils (TP0–TP2), analyser le sujet, valider l'architecture et les contrats, planifier les 3 sprints.
**Revue :** 2026-12-10 — présentation de la gestion de projet

| ID | Tâche | Épopée | Resp. | Pts | Statut |
|---|---|---|---|---|---|
| SP-01 | TP0 : écran React Native (5 zones, Flexbox, FlatList, Pressable) | PREP | A+B | 3 | DONE |
| SP-02 | TP1 : chaîne PlatformIO + Wokwi, Blink sur ESP32 | PREP | A+B | 1 | DONE |
| SP-03 | TP2 : place HC-SR04, décision Edge, API JSON, client en polling, ngrok + CORS | PREP | A+B | 5 | DONE |
| SP-04 | Analyser le sujet du Challenge I et la grille d'évaluation | PM | A+B | 1 | DONE |
| SP-05 | Définir l'architecture, le déploiement et la répartition de l'équipe | PM | A+B | 2 | DONE |
| SP-06 | Rédiger spec.md (brochages, topics MQTT/QoS/retain, contrat WS, tests de recette) | PM | A+B | 3 | DONE |
| SP-07 | Rédiger le backlog task.md et le plan en 3 sprints | PM | A+B | 1 | DONE |
| SP-08 | Mettre en place le tableau de suivi en direct (serveur Node.js, tableau, lecteur spec & plan) | PM | A+B | 1 | DONE |
| SP-09 | Préparer la revue du Sprint 0 (présentation de la planification) | PM | A+B | 1 | IN PROGRESS |

## Sprint 1 — Chaîne temps réel : capteurs → téléphone

**Dates :** 2026-12-11 → 2026-12-17
**Objectif :** Déplacer le curseur d'un HC-SR04 sur PC 1 met à jour le téléphone en < 1 s, sans aucun polling.
**Revue :** 2026-12-17

| ID | Tâche | Épopée | Resp. | Pts | Statut |
|---|---|---|---|---|---|
| SP-10 | Initialiser le dépôt Git et l'arborescence (firmware/, fog/, mobile/, docs/) | PM | A | 1 | DONE |
| SP-11 | Spike : connecter un ESP32 Wokwi à Mosquitto (host.wokwi.internal, IP LAN, solution de repli) | INT | A+B | 3 | IN PROGRESS |
| SP-12 | Installer et configurer Mosquitto (listener 0.0.0.0, anonyme, test avec mosquitto_sub) | FOG | B | 1 | REVIEW |
| SP-13 | PC 1 : diagram.json avec 2× HC-SR04 + 4 LED (spec §4.1) | PC1 | A | 2 | TODO |
| SP-14 | PC 1 : adapter le code du TP2 à 2 places (struct Place, boucle millis, anti-rebond) | PC1 | A | 2 | TODO |
| SP-15 | PC 1 : client MQTT, publication sur changement (QoS 1, retained), statut LWT | PC1 | A | 3 | TODO |
| SP-16 | Fog : projet Node.js, abonné MQTT, stockage de l'état consolidé | FOG | B | 3 | TODO |
| SP-17 | Fog : serveur WebSocket (instantané à la connexion, diffusion à chaque changement) | FOG | B | 2 | TODO |
| SP-18 | App : hook useParkingSocket avec reconnexion automatique | APP | B | 2 | TODO |
| SP-19 | App : remplacer PARKING_DATA par les données en direct ; statistiques depuis l'état en direct | APP | B | 2 | TODO |
| SP-20 | Test de bout en bout PC 1 → téléphone et mesure de latence (A1–A3, C1) | INT | A+B | 1 | TODO |
| SP-21 | Préparer la revue du Sprint 1 (démo + avancement) | PM | A+B | 1 | TODO |

## Sprint 2 — Zone d'accès & commande à distance

**Dates :** 2026-12-18 → 2026-12-24
**Objectif :** Le téléphone ouvre la barrière (téléphone → WS → MQTT → servo), et PC 2 affiche le nombre de places libres sur le LCD et les LED globales.
**Revue :** 2026-12-24

| ID | Tâche | Épopée | Resp. | Pts | Statut |
|---|---|---|---|---|---|
| SP-22 | PC 2 : diagram.json avec servo, LCD1602 I2C, 2 LED globales (spec §5.1) | PC2 | A | 2 | TODO |
| SP-23 | PC 2 : s'abonner aux topics des places et calculer le nombre de places libres | PC2 | A | 2 | TODO |
| SP-24 | PC 2 : affichage LCD et LED globales (complet / non complet) | PC2 | A | 2 | TODO |
| SP-25 | PC 2 : servo sur OUVRIR/FERMER, fermeture auto après 5 s, publication de l'état de la barrière | PC2 | A | 3 | TODO |
| SP-26 | Fog : relayer la commande WS vers parking/barrier/cmd avec accusé de réception | FOG | B | 2 | TODO |
| SP-27 | Fog : journal d'événements SQLite + API REST (/api/state, /api/events, /api/stats) | FOG | B | 3 | TODO |
| SP-28 | App : zone d'état (barrière, état global, voyant de connexion) | APP | B | 2 | TODO |
| SP-29 | App : bouton « Ouvrir la barrière » à la place de « Simuler changement statut P01 » | APP | B | 2 | TODO |
| SP-30 | Gestion hors ligne : LWT → « Hors ligne » dans l'application (C3) | INT | A+B | 2 | TODO |
| SP-31 | Préparer la revue du Sprint 2 (démo + avancement) | PM | A+B | 1 | TODO |

## Sprint 3 — Intégration multi-PC, fiabilisation & démo finale

**Dates :** 2026-12-25 → 2026-12-31
**Objectif :** Système complet sur 2 ordinateurs + téléphone, tous les tests de recette (spec §9) validés, rapport final et démo.
**Revue :** 2026-12-31 — démo finale

| ID | Tâche | Épopée | Resp. | Pts | Statut |
|---|---|---|---|---|---|
| SP-32 | Déployer sur les machines : PC 1 sur l'ordinateur A, PC 2 + Fog sur l'ordinateur B, téléphone | INT | A+B | 2 | TODO |
| SP-33 | Dérouler la check-list de recette A1–D3 et consigner les résultats | INT | A+B | 2 | TODO |
| SP-34 | Robustesse : reconnexion Wi-Fi/MQTT de l'ESP32, redémarrage du broker, reconnexion WS | INT | A | 3 | TODO |
| SP-35 | Comparaison polling vs MQTT (latence, nombre de requêtes) | INT | B | 2 | TODO |
| SP-36 | README : comment lancer chaque composant | PM | B | 1 | TODO |
| SP-37 | Rapport final et diapositives | PM | A+B | 3 | TODO |
| SP-38 | Répétition de la démo + vidéo de secours | PM | A+B | 1 | TODO |

---

## Journal des revues hebdomadaires

### Revue du Sprint 0 — 2026-12-10
- **Réalisé :** TP0, TP1, TP2 terminés. Sujet analysé, architecture et contrats rédigés (spec.md), 38 tâches planifiées sur 3 sprints, tableau de suivi en place.
- **Décisions :** découpage par couche (A = objets, B = serveur + application) ; bibliothèque MQTT `256dpi/MQTT` pour le QoS 1 ; états retenus (retained), commandes jamais retenues ; Fog hébergé sur l'ordinateur B.
- **Risque principal :** connectivité Wokwi → broker, traitée en premier au Sprint 1 (SP-11).
- **Questions pour l'enseignant :** spec §12.
