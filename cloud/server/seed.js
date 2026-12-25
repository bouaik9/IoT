// npm run seed — demo history for the dashboard and the chatbot (Challenge III §D).
//
// 7 days ending now, built like the real system would have recorded them:
//   - P01 / P02 fill and empty (busier from 7 h to 20 h), barrier opened at each entry / exit
//   - entries refused because the car park was full (capacity lock)
//   - scripted incidents: repeated PC 1 outages (Last Will), a PC 2 outage with an emergency
//     command refused, a Fog restart, a flapping episode on P02, a burst of commands,
//     false sensor data, a night-time token / password attack, PC 1 trying the barrier (ACL),
//     client actions reserved to the admin
//
// Documents get an _id starting with "seed-": running it again replaces ONLY the demo data,
// real data received from the Fog is kept. Fixed random seed → same story at every run.
//   npm run seed            replace the demo data
//   npm run seed -- --clear remove the demo data only

import mongoose from "mongoose";
import { config } from "./config.js";
import { connectMongo, Event, Audit } from "./db.js";

// ---------- small deterministic random generator ----------
let s = 20261225;
const rand = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
const between = (a, b) => a + rand() * (b - a);
const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;

const now = Date.now();
const start = now - 7 * DAY;
const dayAt = (daysAgo, h, m = 0) => {               // local time "daysAgo days ago at h:m"
  const d = new Date(now - daysAgo * DAY);
  d.setHours(h, m, 0, 0);
  return +d;
};

const events = [];   // history: { ts, kind, subject, value, source, distance }
const audit = [];    // audit:   { ts, categorie, resultat, source, objet, typeObjet, message }
const ev = (ts, kind, subject, value, source, distance) => events.push({ ts, kind, subject, value, source, distance });
const au = (ts, categorie, resultat, source, objet, typeObjet, message) =>
  audit.push({ ts, categorie, resultat, source, objet, typeObjet, message });

const CLIENT = "app 192.168.11.138 (client)", ADMIN = "app 192.168.11.140 (admin)";

function openBarrier(ts, motif, who = CLIENT, source = "mobile") {
  au(ts, "TENTATIVE", "OK", "MOBILE", who, "client mobile", `OUVRIR ${motif} exécuté — barrière OUVERTE`);
  ev(ts + 300, "barrier", "barrier", "OUVERTE", source);
  ev(ts + 5300, "barrier", "barrier", "FERMEE", "auto");
}

// ---------- 1. outages (decided first: no space data while PC 1 is down) ----------
const pc1Down = [];
function deviceOutage(device, ts, durationMs, label = "ESP32 " + device.toUpperCase()) {
  const src = device.toUpperCase();
  au(ts, "COUPURE", "", src, label, device === "pc1" ? "capteur" : "actionneur", "chute brutale : Last Will publié par le broker");
  ev(ts, "device", device, "offline", src);
  au(ts + durationMs, "CONNEXION", "", src, label, device === "pc1" ? "capteur" : "actionneur", "reconnexion");
  ev(ts + durationMs, "device", device, "online", src);
  // the device's own local log, sent after the reconnection (dated at the real time)
  au(ts + 800, "COUPURE", "", src, "mqtt", device === "pc1" ? "capteur" : "actionneur",
     `connexion au broker perdue (signalé ${Math.round(durationMs / 1000)} s plus tard)`);
  if (device === "pc1") pc1Down.push([ts, ts + durationMs]);
}
// repeated PC 1 outages, 3 days ago around 10 h
[[10, 2, 3.5], [10, 14, 1.5], [10, 31, 6], [10, 47, 2]].forEach(([h, m, d]) => deviceOutage("pc1", dayAt(3, h, m), d * MIN));
deviceOutage("pc1", dayAt(5, 21, 40), 4 * MIN);          // an isolated one
deviceOutage("pc2", dayAt(2, 14, 0), 8 * MIN);           // PC 2 down 8 min…
au(dayAt(2, 14, 3), "ERREUR", "", "FOG", "servo barriere", "actionneur",
   `OUVRIR URGENCE demandé par ${ADMIN} : PC 2 hors ligne`);   // …emergency command refused meanwhile
// Fog restart
au(dayAt(3, 9, 0), "COUPURE", "", "FOG", "fog", "serveur Fog", "arrêt du serveur Fog");
au(dayAt(3, 9, 0) + 40000, "CONNEXION", "", "FOG", "fog", "serveur Fog", "démarrage du serveur Fog");

const isPc1Down = t => pc1Down.some(([a, b]) => t >= a && t <= b);

// ---------- 2. the two spaces ----------
for (const id of ["P01", "P02"]) {
  let t = start + between(0, HOUR), occupied = false;
  while (t < now - 2 * MIN) {
    const h = new Date(t).getHours();
    const day = h >= 7 && h < 20;
    const stay = occupied ? (day ? between(20, 150) : between(30, 90)) : (day ? between(8, 70) : between(120, 420));
    occupied = !occupied;
    if (!isPc1Down(t)) {
      ev(t, "place", id, occupied ? "OCCUPEE" : "LIBRE", "PC1", occupied ? Math.round(between(15, 45)) : Math.round(between(110, 260)));
      if (occupied && rand() < 0.85) openBarrier(t - between(30, 60) * 1000, "ENTREE");
      if (!occupied && rand() < 0.8) openBarrier(t + between(40, 90) * 1000, "SORTIE");
    }
    t += stay * MIN;
  }
}

// flapping on P02, 5 days ago at 15:12: a car stopped right at the 50 cm limit
{
  let t = dayAt(5, 15, 12), occ = true;
  for (let i = 0; i < 10; i++) {
    ev(t, "place", "P02", occ ? "OCCUPEE" : "LIBRE", "PC1", occ ? Math.round(between(46, 50)) : Math.round(between(51, 54)));
    if (i === 3 || i === 7) au(t + 300, "TENTATIVE", "ANOMALIE", "PC1", "HC-SR04 P02", "capteur", `rebond : P02 a changé 2 fois en ${Math.round(between(500, 950))} ms`);
    occ = !occ;
    t += between(7, 14) * 1000;
  }
  ev(t + 4 * MIN, "place", "P02", "LIBRE", "PC1", 180);
}

// ---------- 3. scripted security events ----------
// night-time attack 2 days ago: tokens tried on the Fog, then MQTT passwords on the broker
for (let i = 0; i < 6; i++)
  au(dayAt(2, 2, 13) + i * 9000, "ERREUR", "DENIED", "MOBILE", "app 192.168.11.77", "client mobile", "connexion WebSocket refusée : jeton invalide");
for (let i = 0; i < 3; i++)
  au(dayAt(2, 2, 20) + i * 4000, "ERREUR", "DENIED", "INCONNU", `client MQTT intrus (192.168.11.77:${51200 + i})`, "broker",
     "connexion MQTT refusée : identifiant ou mot de passe invalide");
// PC 1's account used to open the barrier: dropped by the ACL
for (let i = 0; i < 2; i++)
  au(dayAt(1, 16, 40) + i * 15000, "TENTATIVE", "DENIED", "PC1", "parking/barrier/cmd", "broker",
     "publication interdite par l'ACL (compte pc1, client sp-test-pc1)");
// client trying admin actions
au(dayAt(1, 17, 5), "TENTATIVE", "DENIED", "MOBILE", CLIENT, "client mobile", "FERMER URGENCE refusé — fermeture réservée à l'admin");
au(dayAt(1, 17, 6), "TENTATIVE", "DENIED", "MOBILE", CLIENT, "client mobile", "OUVRIR URGENCE refusé — ouverture d'urgence réservée à l'admin");
au(dayAt(1, 17, 7), "TENTATIVE", "DENIED", "MOBILE", CLIENT, "client mobile", "accès au journal d'audit refusé (rôle client)");
// bursts: 3 taps in 2 s
for (const [d, h] of [[4, 12], [1, 9]]) {
  openBarrier(dayAt(d, h, 30), "ENTREE");
  au(dayAt(d, h, 30) + 900, "TENTATIVE", "RATE_LIMITED", "MOBILE", CLIENT, "client mobile", "OUVRIR ENTREE refusé — rafale : 2 commandes en moins de 3 s");
  au(dayAt(d, h, 30) + 1800, "TENTATIVE", "RATE_LIMITED", "MOBILE", CLIENT, "client mobile", "OUVRIR ENTREE refusé — rafale : 2 commandes en moins de 3 s");
}
// false sensor data, rejected by the Fog
au(dayAt(4, 11, 22), "TENTATIVE", "ANOMALIE", "PC1", "HC-SR04 P01", "capteur", 'donnée rejetée — distance hors bornes : 900 cm (HC-SR04 : 2 à 400 cm) ({"place":"P01","etat":"LIBRE","distance":900,"seuil":50})');
au(dayAt(1, 16, 42), "TENTATIVE", "ANOMALIE", "PC1", "HC-SR04 P01", "capteur", 'donnée rejetée — état incohérent : OCCUPEE avec 300 cm (seuil 50 cm) ({"place":"P01","etat":"OCCUPEE","distance":300,"seuil":50})');
au(dayAt(1, 16, 43), "TENTATIVE", "ANOMALIE", "PC1", "HC-SR04 P07", "capteur", 'donnée rejetée — place inconnue : P07 ({"place":"P07","etat":"LIBRE","distance":120,"seuil":50})');
// the phone app connects in the morning and leaves in the evening
for (let d = 6; d >= 0; d--) {
  if (dayAt(d, 8, 5) < now) au(dayAt(d, 8, 5), "CONNEXION", "", "MOBILE", CLIENT, "client mobile", "application connectée");
  if (dayAt(d, 19, 30) < now) au(dayAt(d, 19, 30), "COUPURE", "", "MOBILE", CLIENT, "client mobile", "application déconnectée");
}

// ---------- 4. replay in time order: global occupancy after each change + "full" refusals ----------
events.sort((a, b) => a.ts - b.ts);
const place = { P01: null, P02: null };
let pc1Online = true, lastFullRefusal = 0;
for (const e of events) {
  if (e.kind === "place") place[e.subject] = e.value;
  if (e.kind === "device" && e.subject === "pc1") pc1Online = e.value === "online";
  const known = Object.values(place).filter(v => v && pc1Online);
  const libres = known.filter(v => v === "LIBRE").length, occupees = known.filter(v => v === "OCCUPEE").length;
  e.global = { total: 2, libres, occupees, horsLigne: 2 - libres - occupees, complet: libres === 0 && known.length === 2 };
  // someone tries to enter while it is full (capacity lock), at most once per 40 min
  if (e.global.complet && e.kind === "place" && e.ts - lastFullRefusal > 40 * MIN && rand() < 0.6) {
    lastFullRefusal = e.ts;
    au(e.ts + between(2, 10) * MIN, "TENTATIVE", "DENIED", "MOBILE", CLIENT, "client mobile", "OUVRIR ENTREE refusé — parking complet (2/2) : entrée refusée");
  }
}
// the admin opens in an emergency while it is full (exit and emergency are never locked)
openBarrier(dayAt(1, 18, 0), "URGENCE", ADMIN, "admin");
events.sort((a, b) => a.ts - b.ts);

// ---------- 5. write to MongoDB ----------
await connectMongo(config.mongoUrl);
const removed = await Promise.all([Event.deleteMany({ _id: /^seed-/ }), Audit.deleteMany({ _id: /^seed-/ })]);
console.log(`[seed] removed ${removed[0].deletedCount} events + ${removed[1].deletedCount} audit entries of the previous demo data`);

if (!process.argv.includes("--clear")) {
  const keep = x => x.ts <= now;
  const evDocs = events.filter(keep).map((e, i) => ({ _id: `seed-ev-${i}`, ...e, ts: new Date(e.ts) }));
  const auDocs = audit.filter(keep).sort((a, b) => a.ts - b.ts).map((a, i) => ({ _id: `seed-au-${i}`, ...a, ts: new Date(a.ts) }));
  await Event.insertMany(evDocs, { ordered: false });
  await Audit.insertMany(auDocs, { ordered: false });
  console.log(`[seed] inserted ${evDocs.length} history events + ${auDocs.length} audit entries (${new Date(start).toLocaleString("fr-FR")} → now)`);
}
await mongoose.disconnect();
