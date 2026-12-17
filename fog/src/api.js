// REST API (spec §7.4 + §16.1, §17.2): debugging, history, statistics, audit.
// The phone does NOT use it for live data: live data comes over the WebSocket.
//
// Every route needs a token:  Authorization: Bearer <CLIENT_TOKEN or ADMIN_TOKEN>
//   any valid token  → /api/state, /api/events, /api/stats
//   ADMIN_TOKEN only → /api/audit, /api/barrier/open

import express from "express";
import { getState } from "./state.js";
import { lastEvents, stats, readAudit } from "./db.js";
import { audit } from "./audit.js";
import { handleBarrierCommand } from "./barrier.js";
import { roleOfToken } from "./wsServer.js";

export function createApi() {
  const app = express();
  app.use(express.json());

  // Who is calling? Refuse unknown tokens, and remember the role for the routes below.
  app.use("/api", (req, res, next) => {
    const token = (req.headers.authorization || "").replace(/^Bearer /, "");
    req.ip4 = req.socket.remoteAddress.replace("::ffff:", "");
    req.role = roleOfToken(token);
    if (!req.role) {
      audit({ categorie: "ERREUR", resultat: "DENIED", source: "INCONNU", objet: `http ${req.ip4}`, typeObjet: "client mobile",
              message: `API ${req.method} ${req.originalUrl} refusée : jeton ${token ? "invalide" : "absent"}` });
      return res.status(401).json({ ok: false, error: "jeton absent ou invalide" });
    }
    next();
  });

  const adminOnly = (req, res, next) => {
    if (req.role === "admin") return next();
    audit({ categorie: "TENTATIVE", resultat: "DENIED", source: "MOBILE", objet: `http ${req.ip4} (client)`, typeObjet: "client mobile",
            message: `API ${req.method} ${req.originalUrl} refusée : réservée à l'administrateur` });
    res.status(403).json({ ok: false, error: "réservé à l'administrateur" });
  };

  app.get("/api/state", (req, res) => res.json(getState()));

  app.get("/api/events", (req, res) => {
    const limit = Math.min(Number(req.query.limit) || 50, 500);
    res.json(lastEvents(limit));
  });

  app.get("/api/stats", (req, res) => res.json(stats()));

  // /api/audit?categorie=TENTATIVE&source=PC1&limit=100
  app.get("/api/audit", adminOnly, (req, res) => res.json(readAudit(req.query)));

  // Test the command path without the phone (same checks as the app):
  //   curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" "localhost:3000/api/barrier/open?motif=URGENCE"
  app.post("/api/barrier/open", adminOnly, async (req, res) => {
    const msg = { action: "OUVRIR", motif: req.query.motif || "ENTREE", reqId: "api-" + Date.now() };
    const ack = await handleBarrierCommand(msg, { role: "admin", source: "API", objet: `http ${req.ip4} (admin)`, lastAt: 0 });
    res.status(ack.ok ? 200 : 409).json(ack);
  });

  return app;
}
