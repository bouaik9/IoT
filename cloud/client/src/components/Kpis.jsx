// Headline numbers for the period: one tile per question the teacher may ask.
import { api } from "../api.js";
import { useData } from "./useData.js";

export default function Kpis({ period }) {
  const { data, error } = useData(() => api.summary(period), [period.from, period.to]);
  if (error) return <p className="error">{error}</p>;
  const c = data?.categories || {}, r = data?.resultats || {};
  const tiles = [
    ["Changements de place", data?.placeChanges],
    ["Ouvertures barrière", data?.openings],
    ["Refus (DENIED)", r.DENIED || 0],
    ["Rafales (RATE_LIMITED)", r.RATE_LIMITED || 0],
    ["Coupures", c.COUPURE || 0],
    ["Anomalies", r.ANOMALIE || 0],
  ];
  return (
    <section className="kpis">
      {tiles.map(([label, value]) => (
        <div key={label} className="tile">
          <div className="value">{data ? value : "…"}</div>
          <div className="muted">{label}</div>
        </div>
      ))}
    </section>
  );
}
