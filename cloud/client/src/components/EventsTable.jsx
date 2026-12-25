// IoT history: every state change (spaces, barrier, devices online / offline).
import { useState } from "react";
import { api, fmtFull } from "../api.js";
import { useData } from "./useData.js";
import Card from "./Card.jsx";

export default function EventsTable({ period }) {
  const [f, setF] = useState({ kind: "", subject: "" });
  const { data, error } = useData(() => api.events({ ...period, ...f, limit: 300 }), [period.from, period.to, f.kind, f.subject]);

  const table = (
    <>
      <div className="filters small">
        <select value={f.kind} onChange={e => setF({ kind: e.target.value, subject: "" })}>
          <option value="">Type : tous</option><option value="place">Places</option>
          <option value="barrier">Barrière</option><option value="device">Objets (en ligne / hors ligne)</option>
        </select>
        <select value={f.subject} onChange={e => setF({ ...f, subject: e.target.value })}>
          <option value="">Objet : tous</option>
          {["P01", "P02", "barrier", "pc1", "pc2"].map(s => <option key={s}>{s}</option>)}
        </select>
        <span className="muted">{data ? `${data.length}${data.length === 300 ? "+" : ""} événements` : ""}</span>
      </div>
      <div className="scroll">
        <table>
          <thead><tr><th>Heure</th><th>Objet</th><th>Nouvel état</th><th>Source</th><th>Distance</th><th>Places libres</th></tr></thead>
          <tbody>{(data || []).map(e => (
            <tr key={e._id}>
              <td className="nowrap">{fmtFull(e.ts)}</td><td>{e.subject}</td><td>{e.value}</td><td>{e.source}</td>
              <td>{e.kind === "place" && e.distance != null ? `${e.distance} cm` : ""}</td>
              <td>{e.global ? `${e.global.libres}/${e.global.total}${e.global.complet ? " (complet)" : ""}` : ""}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </>
  );
  return <Card title="Historique IoT" subtitle="Chaque changement d'état reçu du Fog" chart={table} empty={error} />;
}
