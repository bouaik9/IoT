// REST API (spec §7.4, SP-27): debugging, history and statistics.
// The phone does NOT use it for live data: live data comes over the WebSocket.

import express from "express";
import { getState } from "./state.js";
import { lastEvents, stats } from "./db.js";
import { sendBarrierCommand } from "./mqttBridge.js";

export function createApi() {
  const app = express();

  app.get("/api/state", (req, res) => res.json(getState()));

  app.get("/api/events", (req, res) => {
    const limit = Math.min(Number(req.query.limit) || 50, 500);
    res.json(lastEvents(limit));
  });

  app.get("/api/stats", (req, res) => res.json(stats()));

  // Test the command path without the phone:  curl -X POST localhost:3000/api/barrier/open
  app.post("/api/barrier/open", (req, res) => {
    if (getState().devices.pc2 !== "online") return res.status(503).json({ ok: false, error: "PC2 offline" });
    sendBarrierCommand("OUVRIR", "api", "api-" + Date.now());
    res.json({ ok: true });
  });

  return app;
}
