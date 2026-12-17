// SQLite log of every state change received over MQTT (spec §7.5, SP-27).
// File: fog/data/parking.db (created automatically, not committed).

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
  )
`);

const insert = db.prepare("INSERT INTO events (ts, topic, subject, value) VALUES (?, ?, ?, ?)");

export function logEvent(topic, subject, value) {
  insert.run(new Date().toISOString(), topic, subject, value);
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
