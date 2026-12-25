// REST API read by the React dashboard (Challenge III §B, §C). Every route takes a period:
//   ?from=2026-12-24T00:00:00Z&to=2026-12-25T00:00:00Z   (default: the last 24 h)

import express from "express";
import fs from "node:fs";
import mongoose from "mongoose";
import { Event, Audit } from "./db.js";
import { ingestStatus } from "./ingest.js";
import { answer } from "./chat.js";

function period(req) {
  const to = req.query.to ? new Date(req.query.to) : new Date();
  const from = req.query.from ? new Date(req.query.from) : new Date(to - 24 * 3600 * 1000);
  return { from, to, range: { ts: { $gte: from, $lt: to } } };
}

export function createApi() {
  const app = express();
  app.use(express.json());

  // Is the Cloud layer receiving data? (shown in the dashboard header)
  app.get("/api/health", async (req, res) => {
    const mongo = mongoose.connection.readyState === 1 ? "connected" : "disconnected";
    const [events, audit] = mongo === "connected" ? await Promise.all([Event.estimatedDocumentCount(), Audit.estimatedDocumentCount()]) : [null, null];
    res.json({ mongo, ingest: ingestStatus, counts: { events, audit } });
  });

  // Numbers for the KPI tiles
  app.get("/api/summary", async (req, res) => {
    const { range } = period(req);
    const [byCat, byRes, openings, placeChanges] = await Promise.all([
      Audit.aggregate([{ $match: range }, { $group: { _id: "$categorie", n: { $sum: 1 } } }]),
      Audit.aggregate([{ $match: { ...range, resultat: { $ne: "" } } }, { $group: { _id: "$resultat", n: { $sum: 1 } } }]),
      Event.countDocuments({ ...range, kind: "barrier", value: "OUVERTE" }),
      Event.countDocuments({ ...range, kind: "place" }),
    ]);
    res.json({
      categories: Object.fromEntries(byCat.map(x => [x._id, x.n])),
      resultats: Object.fromEntries(byRes.map(x => [x._id, x.n])),
      openings, placeChanges,
    });
  });

  // Occupancy over time: one point per change (step chart). Starts with the state at "from".
  app.get("/api/series/occupancy", async (req, res) => {
    const { from, to, range } = period(req);
    const has = { "global.total": { $exists: true } };
    const before = await Event.findOne({ ts: { $lt: from }, ...has }).sort({ ts: -1 }).lean();
    const rows = await Event.find({ ...range, ...has }).sort({ ts: 1 }).limit(5000).lean();
    const point = (t, g) => ({ t: +new Date(t), occupees: g.occupees, libres: g.libres, horsLigne: g.horsLigne });
    const points = [];
    if (before) points.push(point(from, before.global));
    for (const e of rows) points.push(point(e.ts, e.global));
    if (points.length) points.push({ ...points[points.length - 1], t: +to });
    res.json(points);
  });

  // Audit entries per time slot and category (stacked bars). Slot size depends on the period.
  app.get("/api/series/audit", async (req, res) => {
    const { from, to, range } = period(req);
    const hours = (to - from) / 3600000;
    const [unit, binSize] = hours <= 3 ? ["minute", 10] : hours <= 48 ? ["hour", 1] : ["hour", 6];
    const rows = await Audit.aggregate([
      { $match: range },
      { $group: { _id: { t: { $dateTrunc: { date: "$ts", unit, binSize } }, c: "$categorie" }, n: { $sum: 1 } } },
    ]);
    const slots = new Map();
    for (const r of rows) {
      const t = +r._id.t;
      if (!slots.has(t)) slots.set(t, { t, CONNEXION: 0, COUPURE: 0, TENTATIVE: 0, ERREUR: 0 });
      slots.get(t)[r._id.c] = r.n;
    }
    res.json({ slot: `${binSize} ${unit}`, points: [...slots.values()].sort((a, b) => a.t - b.t) });
  });

  // History table (filters: kind, subject)
  app.get("/api/events", async (req, res) => {
    const { range } = period(req);
    const filter = { ...range };
    if (req.query.kind) filter.kind = req.query.kind;
    if (req.query.subject) filter.subject = req.query.subject;
    res.json(await Event.find(filter).sort({ ts: -1 }).limit(Math.min(Number(req.query.limit) || 200, 1000)).lean());
  });

  // Audit table (filters: categorie, resultat, source, free text q)
  app.get("/api/audit", async (req, res) => {
    const { range } = period(req);
    const filter = { ...range };
    for (const f of ["categorie", "resultat", "source"]) if (req.query[f]) filter[f] = req.query[f];
    if (req.query.q) filter.message = { $regex: req.query.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" };
    res.json(await Audit.find(filter).sort({ ts: -1 }).limit(Math.min(Number(req.query.limit) || 200, 1000)).lean());
  });

  // Chatbot: {"question":"Pourquoi les refus d'hier ?","from":"…","to":"…"}
  app.post("/api/chat", async (req, res) => {
    const question = String(req.body?.question || "").slice(0, 500);
    if (!question.trim()) return res.status(400).json({ error: "question vide" });
    res.json(await answer(question, { from: req.body.from, to: req.body.to }));
  });

  // Built dashboard (npm run build in cloud/client) served on the same port
  const dist = new URL("../client/dist/", import.meta.url).pathname;
  if (fs.existsSync(dist)) {
    app.use(express.static(dist));
    app.get(/^\/(?!api).*/, (req, res) => res.sendFile(dist + "index.html"));
  }

  app.use((err, req, res, next) => {
    console.log(`[api] ${err.message}`);
    res.status(500).json({ error: err.message });
  });
  return app;
}
