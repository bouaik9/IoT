# Smart Parking — Challenges I, II & III · Tableau des tâches

> 🇬🇧 [English version](task.md) — **la version anglaise `task.md` est la source de vérité.**
> Les colonnes **Statut** et **Resp.** de ce fichier sont **synchronisées automatiquement** depuis `task.md` par le serveur du tableau de bord (`node board/server.js`). Pour changer un statut, modifiez `task.md` ou déplacez la carte sur le tableau.
>
> Valeurs de statut (codes conservés en anglais) : `TODO` (à faire) · `IN PROGRESS` (en cours) · `REVIEW` (en revue) · `DONE` (terminé) · `BLOCKED` (bloqué)
> Points : effort relatif (1 = quelques heures, 2 = une demi-journée, 3 = une journée, 5 = plusieurs jours)
> Spécification : [`spec-fr.md`](spec-fr.md)

## Équipe

| Membre | Rôle |
|---|---|
| Badr | Embarqué : firmware PC 1 & PC 2, circuits Wokwi |
| Ayoub | Serveur Fog (Mosquitto, Node.js) & application mobile |

**Répartition du travail :** nous découpons par **couche**, et non par fonctionnalité. Les deux membres se sont mis d'accord dès le premier jour sur les **contrats MQTT et WebSocket** (spec §6–7). Ensuite, Badr (objets) et Ayoub (serveur + application) travaillent en parallèle et testent contre le broker avec `mosquitto_pub` / `mosquitto_sub`, sans s'attendre. Les tâches d'intégration (`INT`) sont faites ensemble.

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
| SEC | Sécurité : comptes/ACL MQTT, jetons & rôles, règles de la barrière (Challenge II) |
| AUD | Audit global & traçabilité (Challenge II) |
| CLD | Cloud MERN local : historique MongoDB, tableau de bord, chatbot (Challenge III) |

---

## Sprint 0 — Fondations & planification

**Dates :** … → 2026-12-10
**Objectif :** Maîtriser les outils (TP0–TP2), analyser le sujet, valider l'architecture et les contrats, planifier les 3 sprints.
**Revue :** 2026-12-10 — présentation de la gestion de projet

| ID | Tâche | Épopée | Resp. | Pts | Statut |
|---|---|---|---|---|---|
| SP-01 | TP0 : écran React Native (5 zones, Flexbox, FlatList, Pressable) | PREP | Badr+Ayoub | 3 | DONE |
| SP-02 | TP1 : chaîne PlatformIO + Wokwi, Blink sur ESP32 | PREP | Badr+Ayoub | 1 | DONE |
| SP-03 | TP2 : place HC-SR04, décision Edge, API JSON, client en polling, ngrok + CORS | PREP | Badr+Ayoub | 5 | DONE |
| SP-04 | Analyser le sujet du Challenge I et la grille d'évaluation | PM | Badr+Ayoub | 1 | DONE |
| SP-05 | Définir l'architecture, le déploiement et la répartition de l'équipe | PM | Badr+Ayoub | 2 | DONE |
| SP-06 | Rédiger spec.md (brochages, topics MQTT/QoS/retain, contrat WS, tests de recette) | PM | Badr+Ayoub | 3 | DONE |
| SP-07 | Rédiger le backlog task.md et le plan en 3 sprints | PM | Badr+Ayoub | 1 | DONE |
| SP-08 | Mettre en place le tableau de suivi en direct (serveur Node.js, tableau, lecteur spec & plan) | PM | Badr+Ayoub | 1 | DONE |
| SP-09 | Préparer la revue du Sprint 0 (présentation de la planification) | PM | Badr+Ayoub | 1 | IN PROGRESS |

## Sprint 1 — Chaîne temps réel : capteurs → téléphone

**Dates :** 2026-12-11 → 2026-12-17
**Objectif :** Déplacer le curseur d'un HC-SR04 sur PC 1 met à jour le téléphone en < 1 s, sans aucun polling.
**Revue :** 2026-12-17

| ID | Tâche | Épopée | Resp. | Pts | Statut |
|---|---|---|---|---|---|
| SP-10 | Initialiser le dépôt Git et l'arborescence (firmware/, fog/, mobile/, docs/) | PM | Badr | 1 | DONE |
| SP-11 | Spike : connecter un ESP32 Wokwi à Mosquitto (host.wokwi.internal, IP LAN, solution de repli) | INT | Badr+Ayoub | 3 | DONE |
| SP-12 | Installer et configurer Mosquitto (listener 0.0.0.0, anonyme, test avec mosquitto_sub) | FOG | Ayoub | 1 | DONE |
| SP-13 | PC 1 : diagram.json avec 2× HC-SR04 + 4 LED (spec §4.1) | PC1 | Badr | 2 | REVIEW |
| SP-14 | PC 1 : adapter le code du TP2 à 2 places (struct Place, boucle millis, anti-rebond) | PC1 | Badr | 2 | REVIEW |
| SP-15 | PC 1 : client MQTT, publication sur changement (QoS 1, retained), statut LWT | PC1 | Badr | 3 | REVIEW |
| SP-16 | Fog : projet Node.js, abonné MQTT, stockage de l'état consolidé | FOG | Ayoub | 3 | DONE |
| SP-17 | Fog : serveur WebSocket (instantané à la connexion, diffusion à chaque changement) | FOG | Ayoub | 2 | DONE |
| SP-18 | App : hook useParkingSocket avec reconnexion automatique | APP | Ayoub | 2 | REVIEW |
| SP-19 | App : remplacer PARKING_DATA par les données en direct ; statistiques depuis l'état en direct | APP | Ayoub | 2 | REVIEW |
| SP-20 | Test de bout en bout PC 1 → téléphone et mesure de latence (A1–A3, C1) | INT | Badr+Ayoub | 1 | TODO |
| SP-21 | Préparer la revue du Sprint 1 (démo + avancement) | PM | Badr+Ayoub | 1 | TODO |

## Sprint 2 — Zone d'accès & commande à distance

**Dates :** 2026-12-18 → 2026-12-24
**Objectif :** Le téléphone ouvre la barrière (téléphone → WS → MQTT → servo), et PC 2 affiche le nombre de places libres sur le LCD et les LED globales.
**Revue :** 2026-12-24

| ID | Tâche | Épopée | Resp. | Pts | Statut |
|---|---|---|---|---|---|
| SP-22 | PC 2 : diagram.json avec servo, LCD1602 I2C, 2 LED globales (spec §5.1) | PC2 | Badr | 2 | REVIEW |
| SP-23 | PC 2 : s'abonner aux topics des places et calculer le nombre de places libres | PC2 | Badr | 2 | REVIEW |
| SP-24 | PC 2 : affichage LCD et LED globales (complet / non complet) | PC2 | Badr | 2 | REVIEW |
| SP-25 | PC 2 : servo sur OUVRIR/FERMER, fermeture auto après 5 s, publication de l'état de la barrière | PC2 | Badr | 3 | REVIEW |
| SP-26 | Fog : relayer la commande WS vers parking/barrier/cmd avec accusé de réception | FOG | Ayoub | 2 | DONE |
| SP-27 | Fog : journal d'événements SQLite + API REST (/api/state, /api/events, /api/stats) | FOG | Ayoub | 3 | DONE |
| SP-28 | App : zone d'état (barrière, état global, voyant de connexion) | APP | Ayoub | 2 | REVIEW |
| SP-29 | App : bouton « Ouvrir la barrière » à la place de « Simuler changement statut P01 » | APP | Ayoub | 2 | REVIEW |
| SP-30 | Gestion hors ligne : LWT → « Hors ligne » dans l'application (C3) | INT | Badr+Ayoub | 2 | TODO |
| SP-31 | Préparer la revue du Sprint 2 (démo + avancement) | PM | Badr+Ayoub | 1 | TODO |

## Sprint 3 — Intégration multi-PC, fiabilisation & démo finale

**Dates :** 2026-12-25 → 2026-12-31
**Objectif :** Système complet sur 2 ordinateurs + téléphone, tous les tests de recette (spec §9) validés, rapport final et démo.
**Revue :** 2026-12-31 — démo finale

| ID | Tâche | Épopée | Resp. | Pts | Statut |
|---|---|---|---|---|---|
| SP-32 | Déployer sur les machines : PC 1 sur l'ordinateur de Badr, PC 2 + Fog sur l'ordinateur d'Ayoub, téléphone | INT | Badr+Ayoub | 2 | TODO |
| SP-33 | Dérouler la check-list de recette A1–D3 et consigner les résultats | INT | Badr+Ayoub | 2 | TODO |
| SP-34 | Robustesse : reconnexion Wi-Fi/MQTT de l'ESP32, redémarrage du broker, reconnexion WS | INT | Badr | 3 | TODO |
| SP-35 | Comparaison polling vs MQTT (latence, nombre de requêtes) | INT | Ayoub | 2 | TODO |
| SP-36 | README : comment lancer chaque composant | PM | Ayoub | 1 | TODO |
| SP-37 | Rapport final et diapositives | PM | Badr+Ayoub | 3 | TODO |
| SP-38 | Répétition de la démo + vidéo de secours | PM | Badr+Ayoub | 1 | TODO |

## Sprint 4 — Challenge II · Sécuriser l'Edge et le Fog

**Dates :** 2027-01-01 → 2027-01-07
**Objectif :** Seuls les objets authentifiés peuvent publier, et uniquement sur leurs propres topics ; le Fog contrôle les rôles, les rafales, la capacité et les données fausses, et écrit chaque connexion, coupure, tentative et erreur dans un journal d'audit unique.
**Revue :** 2027-01-07

| ID | Tâche | Épopée | Resp. | Pts | Statut |
|---|---|---|---|---|---|
| SP-39 | Analyser le sujet du Challenge II, rédiger la Partie II de la spec (§13–20) et les Sprints 4–5 | PM | Badr+Ayoub | 2 | DONE |
| SP-40 | Mosquitto : un compte par objet, passwd généré depuis .env, ACL par topic (spec §15.1) | SEC | Ayoub | 2 | DONE |
| SP-41 | PC 1 : connexion MQTT avec secrets.h ignoré par git + journal local transmis sur parking/logs/pc1 (spec §15.2–15.3) | PC1 | Badr | 3 | REVIEW |
| SP-42 | PC 2 : connexion MQTT authentifiée, journal local, garde Edge (entrée refusée si complet) (spec §15) | PC2 | Badr | 3 | REVIEW |
| SP-43 | Fog : jetons et rôles client/admin en WebSocket et REST (spec §16.1) | SEC | Ayoub | 2 | DONE |
| SP-44 | Fog : règles de la barrière — anti-rafale, blocage capacité hors sortie/urgence, PC 2 hors ligne, délai de confirmation (spec §16.2) | SEC | Ayoub | 3 | DONE |
| SP-45 | Fog : contrôle des bornes et des rebonds sur les données des objets (spec §16.3) | SEC | Ayoub | 2 | DONE |
| SP-46 | Fog : journal d'audit central en SQLite — journaux des objets, LWT, WS, lecture du journal du broker, LWT du Fog (spec §16.4, §17) | AUD | Ayoub | 3 | DONE |
| SP-47 | Préparer la revue du Sprint 4 (démo + avancement) | PM | Badr+Ayoub | 1 | TODO |

## Sprint 5 — Challenge II · Rôles mobiles, console d'audit & démo

**Dates :** 2027-01-08 → 2027-01-14
**Objectif :** L'application ne garde aucun secret dans son code, sépare les vues client et admin, affiche l'audit filtrable à l'admin seulement, explique chaque erreur en termes simples et garde une trace locale.
**Revue :** 2027-01-14 — démo du Challenge II

| ID | Tâche | Épopée | Resp. | Pts | Statut |
|---|---|---|---|---|---|
| SP-48 | App : secrets hors du code source (jeton client dans .env, jeton admin dans SecureStore) (spec §18.1) | SEC | Ayoub | 2 | REVIEW |
| SP-49 | App : vue client (Entrée / Sortie, mes actions) et vue admin /admin (Urgence / Fermer) (spec §18.2) | APP | Ayoub | 3 | REVIEW |
| SP-50 | App : console d'audit admin, temps réel, filtres par type et par source (spec §18.2) | AUD | Ayoub | 3 | REVIEW |
| SP-51 | App : messages lisibles, reprise propre, écran de trace locale /journal (spec §18.3) | APP | Ayoub | 2 | REVIEW |
| SP-52 | Script de scénarios de sécurité fog/tools/scenarios.js (S1, S2, S7, S8, S9, mauvais jeton) | INT | Ayoub | 2 | DONE |
| SP-53 | Dérouler la check-list de recette S1–S13 sur les deux ordinateurs et consigner les résultats | INT | Badr+Ayoub | 2 | TODO |
| SP-54 | Docs EN/FR : README, journal d'implémentation, branches git pc1/pc2 et patchs | PM | Badr+Ayoub | 1 | TODO |
| SP-55 | Rapport, diapositives et répétition de la démo du Challenge II | PM | Badr+Ayoub | 2 | TODO |


## Sprint 6 — Challenge III · Cloud MERN local

**Dates :** 2027-01-15 → 2027-01-21
**Objectif :** Chaque événement IoT et chaque entrée d'audit est gardé dans MongoDB sans perte ni doublon, affiché dans un tableau de bord React filtrable dans le temps, et expliqué par un chatbot qui cite les données enregistrées.
**Revue :** 2027-01-21 — démo du Challenge III

| ID | Tâche | Épopée | Resp. | Pts | Statut |
|---|---|---|---|---|---|
| SP-56 | Analyser le sujet du Challenge III, écrire la Partie III de la spec (§21–26) et le Sprint 6 | PM | Badr+Ayoub | 1 | DONE |
| SP-57 | Fog : publier l'historique et l'audit sur parking/history, parking/audit ; compte MQTT « cloud » + ACL (spec §22) | FOG | Ayoub | 2 | REVIEW |
| SP-58 | Cloud : MongoDB (Docker), schémas + index temporels, ingestion fiable (session persistante, PUBACK après l'enregistrement, idempotente) (spec §22) | CLD | Ayoub | 3 | REVIEW |
| SP-59 | Cloud : API Express — résumé, séries temporelles, tableaux filtrés (spec §23) | CLD | Ayoub | 2 | REVIEW |
| SP-60 | Cloud : tableau de bord React — filtre de période, KPI, graphiques d'occupation et d'audit, tableaux (spec §23) | CLD | Ayoub | 3 | REVIEW |
| SP-61 | Cloud : chatbot à règles — résumé, causes des DENIED, coupures répétées, oscillations, avec citations (spec §24) | CLD | Ayoub | 3 | REVIEW |
| SP-62 | Script de seed : 7 jours de données de démo variées (spec §25) | CLD | Ayoub | 1 | REVIEW |
| SP-63 | test:acl étendu au compte cloud ; tests de panne de l'ingestion (Cloud arrêté, MongoDB arrêté) | INT | Ayoub | 1 | DONE |
| SP-64 | Docs EN/FR (README du cloud), répétition de la démo du Challenge III | PM | Badr+Ayoub | 1 | TODO |

---

## Journal des revues hebdomadaires

### Revue du Sprint 0 — 2026-12-10
- **Réalisé :** TP0, TP1, TP2 terminés. Sujet analysé, architecture et contrats rédigés (spec.md), 38 tâches planifiées sur 3 sprints, tableau de suivi en place.
- **Décisions :** découpage par couche (Badr = objets, Ayoub = serveur + application) ; bibliothèque MQTT `256dpi/MQTT` pour le QoS 1 ; états retenus (retained), commandes jamais retenues ; Fog hébergé sur l'ordinateur d'Ayoub.
- **Risque principal :** connectivité Wokwi → broker, traitée en premier au Sprint 1 (SP-11).
- **Questions pour l'enseignant :** spec §12.
