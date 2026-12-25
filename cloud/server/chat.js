// Simple explanation chatbot (Challenge III §C) — rule-based, grounded in MongoDB.
//
// 1. understand the question with keywords: WHAT (summary, refusals, outages, flapping,
//    anomalies, bursts, barrier, occupancy) and WHEN ("dernière heure", "hier", "3 jours"…;
//    otherwise the period chosen in the dashboard)
// 2. run the matching MongoDB query
// 3. answer in French and CITE the events used (time, source, object) — nothing is invented:
//    every number comes from the collections events / audit.

import { Event, Audit } from "./db.js";

const DAY = 24 * 3600 * 1000;
const FLAP_COUNT = 4;          // flapping = at least 4 changes of the same space…
const FLAP_WINDOW_MS = 120000; // …within 2 minutes
const REPEAT_COUNT = 3;        // repeated outages = at least 3 for the same source in the period

// "Refusé à l'entrée" → "refuse a l'entree": no accents, lower case, so keywords are easy to match
const norm = s => (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const has = (q, ...words) => words.some(w => q.includes(w));

export const fmt = d => new Date(d).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
const fmtDuration = ms => ms < 60000 ? `${Math.round(ms / 1000)} s` : ms < 3600000 ? `${Math.round(ms / 60000)} min` : `${(ms / 3600000).toFixed(1)} h`;
const pct = (a, b) => (b > 0 ? Math.round((a / b) * 100) : 0);

// A citation = one stored document the answer relies on
const citeAudit = a => ({ collection: "audit", ts: a.ts, source: a.source, objet: a.objet,
                          text: `${a.categorie}${a.resultat ? " · " + a.resultat : ""} — ${a.message}` });
const citeEvent = e => ({ collection: "events", ts: e.ts, source: e.source, objet: e.subject,
                          text: `${e.subject} → ${e.value}${e.distance != null && e.kind === "place" ? ` (${e.distance} cm)` : ""}` });
const line = a => `[${fmt(a.ts)} · ${a.source} · ${a.objet}] ${a.message}`;

// ---------- WHEN ----------
function parsePeriod(q, fallback) {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let m;
  if (has(q, "derniere heure", "une heure")) return { from: new Date(now - 3600000), to: now, label: "la dernière heure" };
  if ((m = q.match(/(\d+)\s*(h\b|heure)/))) return { from: new Date(now - m[1] * 3600000), to: now, label: `les ${m[1]} dernières heures` };
  if ((m = q.match(/(\d+)\s*(j\b|jour)/))) return { from: new Date(now - m[1] * DAY), to: now, label: `les ${m[1]} derniers jours` };
  if (has(q, "aujourd")) return { from: startOfToday, to: now, label: "aujourd'hui" };
  if (has(q, "hier")) return { from: new Date(startOfToday - DAY), to: startOfToday, label: "hier" };
  if (has(q, "semaine")) return { from: new Date(now - 7 * DAY), to: now, label: "les 7 derniers jours" };
  if (fallback?.from && fallback?.to) return { from: new Date(fallback.from), to: new Date(fallback.to), label: "la période choisie dans le tableau de bord" };
  return { from: new Date(now - 7 * DAY), to: now, label: "les 7 derniers jours" };
}

// ---------- WHO (optional filters) ----------
function parseSource(q) {
  if (/\bpc ?1\b/.test(q)) return "PC1";
  if (/\bpc ?2\b/.test(q)) return "PC2";
  if (has(q, "mobile", "application", "telephone", " app")) return "MOBILE";
  if (/\bfog\b/.test(q)) return "FOG";
  return null;
}
const parsePlace = q => (q.match(/\bp0?([12])\b/) ? `P0${q.match(/\bp0?([12])\b/)[1]}` : null);

// ---------- Shared computations ----------
// % of the period each space was occupied, and % of time the car park was full.
async function occupancy(from, to) {
  const total = to - from;
  const result = {};
  for (const id of ["P01", "P02"]) {
    const before = await Event.findOne({ subject: id, ts: { $lt: from } }).sort({ ts: -1 }).lean();
    const changes = await Event.find({ subject: id, ts: { $gte: from, $lt: to } }).sort({ ts: 1 }).lean();
    let state = before?.value, t = +from, occupied = 0;
    for (const c of changes) { if (state === "OCCUPEE") occupied += c.ts - t; state = c.value; t = +c.ts; }
    if (state === "OCCUPEE") occupied += to - t;
    result[id] = { rate: pct(occupied, total), changes: changes.length };
  }
  // full = global.complet, carried by every history event
  const before = await Event.findOne({ ts: { $lt: from }, "global.complet": { $exists: true } }).sort({ ts: -1 }).lean();
  const all = await Event.find({ ts: { $gte: from, $lt: to }, "global.complet": { $exists: true } }).sort({ ts: 1 }).lean();
  let full = before?.global?.complet || false, t = +from, fullMs = 0;
  for (const e of all) { if (full) fullMs += e.ts - t; full = e.global.complet; t = +e.ts; }
  if (full) fullMs += to - t;
  result.completRate = pct(fullMs, total);
  return result;
}

// Flapping episodes: changes of one space less than 1 min apart are grouped; a group is an episode
// when it contains FLAP_COUNT changes within FLAP_WINDOW_MS (e.g. 4 changes in 2 min).
async function flappingEpisodes(from, to, place) {
  const filter = { kind: "place", ts: { $gte: from, $lt: to } };
  if (place) filter.subject = place;
  const changes = await Event.find(filter).sort({ ts: 1 }).lean();
  const isFlapping = g => g.some((c, i) => i + FLAP_COUNT - 1 < g.length && g[i + FLAP_COUNT - 1].ts - c.ts <= FLAP_WINDOW_MS);
  const episodes = [];
  for (const id of ["P01", "P02"]) {
    let group = [];
    for (const c of changes.filter(x => x.subject === id)) {
      if (group.length && c.ts - group[group.length - 1].ts > 60000) {
        if (isFlapping(group)) episodes.push({ place: id, events: group });
        group = [];
      }
      group.push(c);
    }
    if (isFlapping(group)) episodes.push({ place: id, events: group });
  }
  return episodes;
}

// For each outage, the next reconnection of the same source gives its duration.
async function outagesWithDuration(from, to, source) {
  // one outage = the broker's Last Will for an ESP32, or the Fog stopping.
  // (the ESP32's own local log "connexion perdue", sent after it comes back, is the same outage: not counted twice)
  const filter = { categorie: "COUPURE", ts: { $gte: from, $lt: to },
                   $or: [{ message: /last will/i }, { source: "FOG", objet: "fog" }] };
  if (source) filter.source = source;
  const cuts = await Audit.find(filter).sort({ ts: 1 }).lean();
  for (const c of cuts) {
    const back = await Audit.findOne({ categorie: "CONNEXION", source: c.source, objet: c.objet, ts: { $gt: c.ts } }).sort({ ts: 1 }).lean();
    c.durationMs = back ? back.ts - c.ts : null;
  }
  return cuts;
}

// Why was it refused? One rule per known cause, read from the audit message.
const DENIED_CAUSES = [
  { re: /parking complet|garde edge/, label: "verrou de capacité",
    why: "entrée refusée car le parking était complet (occupées ≥ capacité) ; la sortie et l'urgence restent toujours possibles" },
  { re: /acl|publication interdite/, label: "ACL du broker",
    why: "un compte MQTT a voulu publier sur un topic qui ne lui est pas autorisé (ex. pc1 sur parking/barrier/cmd) ; le broker a jeté le message" },
  { re: /reservee? a l'admin|role client|reserve/, label: "rôle insuffisant",
    why: "action réservée à l'administrateur (Urgence, Fermer, journal d'audit) demandée avec le jeton client" },
  { re: /jeton/, label: "jeton absent ou invalide",
    why: "connexion au serveur Fog (WebSocket ou REST) sans jeton valide : fermée avec le code 4001 / HTTP 401" },
  { re: /mot de passe|identifiant|auth/, label: "authentification MQTT",
    why: "connexion au broker refusée : identifiant ou mot de passe invalide (compte inconnu ou mauvais secrets.h)" },
];
const causeOf = a => DENIED_CAUSES.find(c => c.re.test(norm(a.message))) || { label: "autre", why: "voir le message de l'entrée d'audit" };

// ---------- Answers ----------
async function summary(p) {
  const { from, to } = p;
  const range = { ts: { $gte: from, $lt: to } };
  const [byCat, byRes, openings, occ, episodes, cuts, lastDenied] = await Promise.all([
    Audit.aggregate([{ $match: range }, { $group: { _id: "$categorie", n: { $sum: 1 } } }]),
    Audit.aggregate([{ $match: { ...range, resultat: { $ne: "" } } }, { $group: { _id: "$resultat", n: { $sum: 1 } } }]),
    Event.countDocuments({ ...range, kind: "barrier", value: "OUVERTE" }),
    occupancy(from, to),
    flappingEpisodes(from, to),
    outagesWithDuration(from, to),
    Audit.find({ ...range, resultat: "DENIED" }).sort({ ts: -1 }).limit(2).lean(),
  ]);
  const cat = Object.fromEntries(byCat.map(x => [x._id, x.n]));
  const res = Object.fromEntries(byRes.map(x => [x._id, x.n]));
  const lines = [
    `Résumé pour ${p.label} (du ${fmt(from)} au ${fmt(to)}) :`,
    `• Places : ${occ.P01.changes + occ.P02.changes} changements d'état (P01 : ${occ.P01.changes}, P02 : ${occ.P02.changes}). Taux d'occupation P01 ${occ.P01.rate} %, P02 ${occ.P02.rate} % ; parking complet ${occ.completRate} % du temps.`,
    `• Barrière : ${openings} ouvertures.`,
    `• Audit : ${cat.CONNEXION || 0} CONNEXION, ${cat.COUPURE || 0} COUPURE, ${cat.TENTATIVE || 0} TENTATIVE, ${cat.ERREUR || 0} ERREUR — résultats : ${res.OK || 0} OK, ${res.DENIED || 0} DENIED, ${res.RATE_LIMITED || 0} RATE_LIMITED, ${res.ANOMALIE || 0} ANOMALIE.`,
  ];
  const citations = [];
  const notes = [];
  const devCuts = cuts.filter(c => c.source !== "FOG");
  if (devCuts.length) { notes.push(`${devCuts.length} coupure(s) d'objet (Last Will)`); citations.push(...devCuts.slice(-2).map(citeAudit)); }
  if (episodes.length) { notes.push(`${episodes.length} épisode(s) d'oscillation rapide (${episodes.map(e => e.place).join(", ")})`); citations.push(citeEvent(episodes[0].events[0])); }
  if (lastDenied.length) { notes.push(`dernier refus : ${causeOf(lastDenied[0]).label}`); citations.push(...lastDenied.map(citeAudit)); }
  lines.push(notes.length ? `• À noter : ${notes.join(" ; ")}. Demandez « pourquoi les refus ? », « coupures répétées ? » ou « oscillations ? » pour le détail.` : "• Rien d'anormal à signaler.");
  return { lines, citations };
}

async function denied(p, source) {
  const filter = { resultat: "DENIED", ts: { $gte: p.from, $lt: p.to } };
  if (source) filter.source = source;
  const list = await Audit.find(filter).sort({ ts: -1 }).lean();
  if (!list.length) return { lines: [`Aucun refus (DENIED) pour ${p.label}${source ? ` (source ${source})` : ""}.`], citations: [] };

  const groups = new Map();
  for (const a of list) {
    const c = causeOf(a);
    if (!groups.has(c.label)) groups.set(c.label, { cause: c, items: [] });
    groups.get(c.label).items.push(a);
  }
  const lines = [`${list.length} refus (DENIED) pour ${p.label}${source ? ` (source ${source})` : ""}, par cause :`];
  const citations = [];
  for (const { cause, items } of [...groups.values()].sort((a, b) => b.items.length - a.items.length)) {
    lines.push(`• ${items.length} × ${cause.label} — ${cause.why}.`);
    lines.push(`    dernier : ${line(items[0])}`);
    citations.push(citeAudit(items[0]));
  }
  lines.push(`Le plus récent : ${line(list[0])} → cause : ${causeOf(list[0]).label}.`);
  return { lines, citations };
}

async function outages(p, source) {
  const cuts = await outagesWithDuration(p.from, p.to, source);
  if (!cuts.length) return { lines: [`Aucune coupure pour ${p.label}${source ? ` (source ${source})` : ""}.`], citations: [] };
  const lines = [`${cuts.length} coupure(s) pour ${p.label} :`];
  const citations = [];
  const bySource = Object.groupBy ? Object.groupBy(cuts, c => c.source) : cuts.reduce((g, c) => ((g[c.source] ||= []).push(c), g), {});
  for (const [src, list] of Object.entries(bySource)) {
    const durations = list.map(c => c.durationMs).filter(d => d != null);
    const avg = durations.length ? fmtDuration(durations.reduce((a, b) => a + b, 0) / durations.length) : "inconnue";
    const repeated = list.length >= REPEAT_COUNT;
    lines.push(`• ${src} : ${list.length} coupure(s)${src === "FOG" ? " (arrêt du serveur)" : " (chute brutale détectée par le Last Will du broker)"}, durée moyenne ${avg}${repeated ? " → COUPURES RÉPÉTÉES" : ""}.`);
    // the tightest cluster: REPEAT_COUNT outages in the shortest time
    if (repeated) {
      let best = null;
      for (let i = 0; i + REPEAT_COUNT - 1 < list.length; i++) {
        const span = list[i + REPEAT_COUNT - 1].ts - list[i].ts;
        if (!best || span < best.span) best = { span, i };
      }
      lines.push(`    ${REPEAT_COUNT} coupures en ${fmtDuration(best.span)} entre ${fmt(list[best.i].ts)} et ${fmt(list[best.i + REPEAT_COUNT - 1].ts)} : liaison instable (Wi-Fi, alimentation ou simulation Wokwi en pause).`);
    }
    for (const c of list.slice(-3)) {
      lines.push(`    ${line(c)}${c.durationMs != null ? ` — retour après ${fmtDuration(c.durationMs)}` : " — pas encore revenu"}`);
      citations.push(citeAudit(c));
    }
  }
  return { lines, citations };
}

async function flapping(p, place) {
  const [episodes, bounces] = await Promise.all([
    flappingEpisodes(p.from, p.to, place),
    Audit.find({ resultat: "ANOMALIE", message: /rebond/i, ts: { $gte: p.from, $lt: p.to } }).sort({ ts: -1 }).limit(3).lean(),
  ]);
  if (!episodes.length && !bounces.length)
    return { lines: [`Aucune oscillation rapide pour ${p.label}${place ? ` sur ${place}` : ""} (critère : au moins ${FLAP_COUNT} changements d'une place en ${FLAP_WINDOW_MS / 60000} min).`], citations: [] };
  const lines = [`Oscillations rapides (flapping) pour ${p.label} — critère : ${FLAP_COUNT} changements ou plus d'une même place en moins de ${FLAP_WINDOW_MS / 60000} min :`];
  const citations = [];
  for (const e of episodes) {
    const first = e.events[0], last = e.events[e.events.length - 1];
    const gap = (last.ts - first.ts) / (e.events.length - 1);
    const dist = e.events.map(x => x.distance).filter(d => d != null);
    lines.push(`• ${e.place} : ${e.events.length} changements entre ${fmt(first.ts)} et ${fmt(last.ts)} (un changement toutes les ${fmtDuration(gap)})${dist.length ? `, distances ${Math.min(...dist)}–${Math.max(...dist)} cm` : ""}.`);
    citations.push(citeEvent(first), citeEvent(last));
  }
  if (episodes.length) lines.push("Cause probable : voiture arrêtée juste à la limite des 50 cm, ou capteur instable. L'anti-rebond de PC 1 (2 lectures identiques) ne suffit pas toujours.");
  if (bounces.length) {
    lines.push(`Le Fog a aussi signalé ${bounces.length} « rebond(s) » (2 changements en moins d'1 s) :`);
    for (const b of bounces) { lines.push(`    ${line(b)}`); citations.push(citeAudit(b)); }
  }
  return { lines, citations };
}

async function anomalies(p) {
  const list = await Audit.find({ resultat: "ANOMALIE", ts: { $gte: p.from, $lt: p.to } }).sort({ ts: -1 }).lean();
  if (!list.length) return { lines: [`Aucune anomalie pour ${p.label}.`], citations: [] };
  const kinds = [
    [/hors bornes/, "distance hors bornes (le HC-SR04 mesure de 2 à 400 cm)"],
    [/incoherent/, "état incohérent avec la distance (ex. OCCUPEE à 300 cm)"],
    [/inconnue/, "place inconnue"],
    [/rebond/, "rebond (2 changements en moins d'1 s)"],
    [/commande/, "commande invalide"],
  ];
  const counts = new Map();
  for (const a of list) {
    const k = (kinds.find(([re]) => re.test(norm(a.message))) || [null, "autre"])[1];
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  const lines = [`${list.length} anomalie(s) pour ${p.label} (données rejetées ou suspectes) :`,
                 ...[...counts].map(([k, n]) => `• ${n} × ${k}`),
                 "Les plus récentes :", ...list.slice(0, 3).map(a => `    ${line(a)}`)];
  return { lines, citations: list.slice(0, 3).map(citeAudit) };
}

async function bursts(p) {
  const list = await Audit.find({ resultat: "RATE_LIMITED", ts: { $gte: p.from, $lt: p.to } }).sort({ ts: -1 }).lean();
  if (!list.length) return { lines: [`Aucune rafale (RATE_LIMITED) pour ${p.label}.`], citations: [] };
  return {
    lines: [`${list.length} commande(s) refusée(s) par l'anti-rafale pour ${p.label} (au plus 1 commande toutes les 3 s par connexion) :`,
            ...list.slice(0, 4).map(a => `    ${line(a)}`)],
    citations: list.slice(0, 4).map(citeAudit),
  };
}

async function barrier(p) {
  const range = { ts: { $gte: p.from, $lt: p.to } };
  const [openings, ok, refused] = await Promise.all([
    Event.find({ ...range, kind: "barrier", value: "OUVERTE" }).sort({ ts: -1 }).lean(),
    Audit.find({ ...range, categorie: "TENTATIVE", resultat: "OK", message: /OUVRIR/ }).lean(),
    Audit.countDocuments({ ...range, categorie: "TENTATIVE", resultat: { $in: ["DENIED", "RATE_LIMITED"] }, message: /OUVRIR|FERMER/ }),
  ]);
  const motifs = { ENTREE: 0, SORTIE: 0, URGENCE: 0 };
  for (const a of ok) for (const m of Object.keys(motifs)) if (a.message.includes(m)) motifs[m]++;
  return {
    lines: [`Barrière pour ${p.label} : ${openings.length} ouvertures (entrée ${motifs.ENTREE}, sortie ${motifs.SORTIE}, urgence ${motifs.URGENCE}) et ${refused} demande(s) refusée(s).`,
            ...(openings[0] ? [`Dernière ouverture : ${fmt(openings[0].ts)} (source ${openings[0].source}).`] : []),
            "Demandez « pourquoi les refus ? » pour le détail des refus."],
    citations: openings.slice(0, 3).map(citeEvent),
  };
}

async function occupancyAnswer(p) {
  const occ = await occupancy(p.from, p.to);
  const busiest = await Event.aggregate([
    { $match: { kind: "place", value: "OCCUPEE", ts: { $gte: p.from, $lt: p.to } } },
    { $group: { _id: { $hour: { date: "$ts", timezone: Intl.DateTimeFormat().resolvedOptions().timeZone } }, n: { $sum: 1 } } },
    { $sort: { n: -1 } }, { $limit: 1 },
  ]);
  const last = await Event.findOne({ kind: "place", ts: { $lt: p.to } }).sort({ ts: -1 }).lean();
  return {
    lines: [`Occupation pour ${p.label} :`,
            `• P01 occupée ${occ.P01.rate} % du temps (${occ.P01.changes} changements), P02 ${occ.P02.rate} % (${occ.P02.changes} changements).`,
            `• Parking complet ${occ.completRate} % du temps.`,
            ...(busiest[0] ? [`• Heure la plus chargée : ${busiest[0]._id} h (${busiest[0].n} arrivée(s)).`] : []),
            ...(last ? [`• Dernier état connu : ${last.global ? `${last.global.libres}/${last.global.total} place(s) libre(s)` : `${last.subject} ${last.value}`} à ${fmt(last.ts)}.`] : [])],
    citations: last ? [citeEvent(last)] : [],
  };
}

function help() {
  return {
    lines: ["Je réponds à partir des données enregistrées dans MongoDB. Exemples :",
            "• « Résume l'activité des dernières 24 h »",
            "• « Pourquoi les refus d'hier ? » / « Explique le dernier refus »",
            "• « Y a-t-il des coupures répétées de PC1 ? »",
            "• « Est-ce que P02 oscille ? » (flapping)",
            "• « Quelles anomalies cette semaine ? » / « Des rafales ? »",
            "• « Combien d'ouvertures de barrière aujourd'hui ? » / « Taux d'occupation ? »",
            "Sans période dans la question, j'utilise celle du tableau de bord."],
    citations: [],
  };
}

export async function answer(question, fallbackPeriod) {
  const q = norm(question);
  const p = parsePeriod(q, fallbackPeriod);
  const source = parseSource(q);
  let intent, result;

  if (has(q, "aide", "help", "que peux", "quoi demander", "exemple")) [intent, result] = ["aide", help()];
  else if (has(q, "oscill", "flapping", "flap", "rebond", "instable", "clignot")) [intent, result] = ["oscillations", await flapping(p, parsePlace(q))];
  else if (has(q, "coupure", "lwt", "last will", "deconnex", "chute", "hors ligne", "panne", "tombe")) [intent, result] = ["coupures", await outages(p, source)];
  else if (has(q, "refus", "denied", "pourquoi", "interdit", "bloque", "rejet")) [intent, result] = ["refus", await denied(p, source)];
  else if (has(q, "rafale", "rate", "trop de demande", "spam")) [intent, result] = ["rafales", await bursts(p)];
  else if (has(q, "anomal", "fausse", "faux", "hors borne", "incoheren", "suspect")) [intent, result] = ["anomalies", await anomalies(p)];
  else if (has(q, "barriere", "ouverture", "ouvert", "servo")) [intent, result] = ["barrière", await barrier(p)];
  else if (has(q, "occupation", "taux", "complet", "libre", "occupe")) [intent, result] = ["occupation", await occupancyAnswer(p)];
  else [intent, result] = ["résumé", await summary(p)];

  return { intent, period: { from: p.from, to: p.to, label: p.label }, answer: result.lines.join("\n"), citations: result.citations };
}
