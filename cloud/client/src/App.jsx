// Cloud dashboard (Challenge III §B): history and audit stored in MongoDB, over a chosen period.
//   period filter → KPI tiles → occupancy chart → audit chart → tables, and the chatbot on the right.
import { useEffect, useState, useCallback } from "react";
import { api } from "./api.js";
import Filters from "./components/Filters.jsx";
import Kpis from "./components/Kpis.jsx";
import OccupancyChart from "./components/OccupancyChart.jsx";
import AuditChart from "./components/AuditChart.jsx";
import AuditTable from "./components/AuditTable.jsx";
import EventsTable from "./components/EventsTable.jsx";
import Chatbot from "./components/Chatbot.jsx";

const HOUR = 3600 * 1000;
export const PRESETS = { "1h": HOUR, "24h": 24 * HOUR, "7j": 7 * 24 * HOUR };

// "1h" / "24h" / "7j" = ending now (refreshed every 15 s); "custom" = the two dates chosen
function computePeriod(sel) {
  if (sel.preset === "custom") return { from: new Date(sel.from).toISOString(), to: new Date(sel.to).toISOString() };
  const to = new Date();
  return { from: new Date(to - PRESETS[sel.preset]).toISOString(), to: to.toISOString() };
}

export default function App() {
  const [sel, setSel] = useState({ preset: "24h", from: "", to: "" });
  const [period, setPeriod] = useState(() => computePeriod(sel));
  const [health, setHealth] = useState(null);

  const refresh = useCallback(() => setPeriod(computePeriod(sel)), [sel]);
  useEffect(() => {
    refresh();
    if (sel.preset === "custom") return;
    const timer = setInterval(refresh, 15000);
    return () => clearInterval(timer);
  }, [refresh]);

  useEffect(() => {
    const load = () => api.health().then(setHealth).catch(() => setHealth(null));
    load();
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, []);

  return (
    <div className="page">
      <header className="top">
        <div>
          <h1>Smart Parking — Cloud</h1>
          <p className="muted">Historique et audit enregistrés dans MongoDB (Challenge III)</p>
        </div>
        <Health health={health} />
      </header>

      <Filters sel={sel} setSel={setSel} onRefresh={refresh} />

      <div className="layout">
        <main>
          <Kpis period={period} />
          <OccupancyChart period={period} />
          <AuditChart period={period} />
          <AuditTable period={period} />
          <EventsTable period={period} />
        </main>
        <aside>
          <Chatbot period={period} />
        </aside>
      </div>
    </div>
  );
}

// Is data flowing? MongoDB connected + MQTT ingestion from the Fog
function Health({ health }) {
  if (!health) return <div className="health"><span className="dot bad" /> Serveur Cloud injoignable</div>;
  const mqtt = health.ingest.mqtt === "connected";
  return (
    <div className="health">
      <span><span className={`dot ${health.mongo === "connected" ? "ok" : "bad"}`} /> MongoDB</span>
      <span><span className={`dot ${mqtt ? "ok" : "bad"}`} /> MQTT ({mqtt ? "reçoit le Fog" : health.ingest.mqtt})</span>
      <span className="muted">{health.counts.events ?? "–"} événements · {health.counts.audit ?? "–"} audit
        {health.ingest.received ? ` · ${health.ingest.received} reçus en direct` : ""}</span>
    </div>
  );
}
