// SQLite database (file fog/data/parking.db, created automatically, not committed).
//   events = every state change received over MQTT (spec §7.5, SP-27)
//   audit  = the global audit log of Challenge II (spec §17, SP-46)

import Database from "better-sqlite3";
import fs from "node:fs";

const dir = new URL("../data/", import.meta.url);
fs.mkdirSync(dir, { recursive: true });

const db = new Database(new URL("parking.db", dir).pathname);
db.exec(`
  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT NOT NULL,          -- ISO time of reception
    topic TEXT NOT NULL,
    subject TEXT,              -- P01 / P02 / barrier / pc1 / pc2
    value TEXT NOT NULL        -- OCCUPEE / LIBRE / OUVERTE / FERMEE / online / offline
  );
  CREATE TABLE IF NOT EXISTS audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT NOT NULL,          -- ISO time of the event
    categorie TEXT NOT NULL,   -- CONNEXION / COUPURE / TENTATIVE / ERREUR
    resultat TEXT,             -- OK / DENIED / RATE_LIMITED / ANOMALIE / '' (spec §17.1)
    source TEXT NOT NULL,      -- PC1 / PC2 / FOG / MOBILE / INCONNU
    objet TEXT NOT NULL,       -- "HC-SR04 P01", "servo barriere", "app 192.168.1.30 (client)"...
    typeObjet TEXT NOT NULL,   -- capteur / actionneur / broker / serveur Fog / client mobile
    message TEXT NOT NULL
  );
`);

const insert = db.prepare("INSERT INTO events (ts, topic, subject, value) VALUES (?, ?, ?, ?)");
const eventListeners = [];

// Challenge III: index.js listens to every saved event to forward it to the Cloud layer.
export function onEvent(fn) {
  eventListeners.push(fn);
}

export function logEvent(topic, subject, value) {
  const ts = new Date().toISOString();
  const id = Number(insert.run(ts, topic, subject, value).lastInsertRowid);
  eventListeners.forEach(fn => fn({ id, ts, topic, subject, value }));
}

export function lastEvents(limit = 50) {
  return db.prepare("SELECT * FROM events ORDER BY id DESC LIMIT ?").all(limit);
}

// Today's statistics: % of time each space was occupied, number of barrier openings.
export function stats() {
  const today = new Date().toISOString().slice(0, 10);          // "2026-12-17"
  const rows = db.prepare("SELECT ts, subject, value FROM events WHERE ts >= ? ORDER BY id").all(today);
  const now = Date.now();

  const occupation = {};
  for (const id of ["P01", "P02"]) {
    const changes = rows.filter(r => r.subject === id);
    if (changes.length === 0) { occupation[id] = null; continue; }

    // Add up the time between each "OCCUPEE" and the next change.
    let occupiedMs = 0;
    changes.forEach((r, i) => {
      const end = i + 1 < changes.length ? Date.parse(changes[i + 1].ts) : now;
      if (r.value === "OCCUPEE") occupiedMs += end - Date.parse(r.ts);
    });
    const totalMs = now - Date.parse(changes[0].ts);
    occupation[id] = totalMs > 0 ? Math.round((occupiedMs / totalMs) * 100) : 0;   // percent
  }

  const ouvertures = rows.filter(r => r.subject === "barrier" && r.value === "OUVERTE").length;
  return { date: today, occupationPercent: occupation, ouverturesBarriere: ouvertures };
}

// ---------- Audit (Challenge II) ----------
const insertAudit = db.prepare(`INSERT INTO audit (ts, categorie, resultat, source, objet, typeObjet, message)
                                VALUES (@ts, @categorie, @resultat, @source, @objet, @typeObjet, @message)`);

export function saveAudit(entry) {
  const id = insertAudit.run(entry).lastInsertRowid;
  return { id: Number(id), ...entry };
}

// Last entries, newest first, optionally filtered:  readAudit({ categorie: "TENTATIVE", source: "PC1" })
export function readAudit({ categorie, source, limit = 200 } = {}) {
  return db.prepare(`SELECT * FROM audit
                     WHERE (@categorie IS NULL OR categorie = @categorie)
                       AND (@source IS NULL OR source = @source)
                     ORDER BY ts DESC, id DESC LIMIT @limit`)
    .all({ categorie: categorie || null, source: source || null, limit: Math.min(Number(limit) || 200, 1000) });
}
