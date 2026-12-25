// The audit entries themselves, with filters: category, result, source, free text.
import { useState } from "react";
import { api, CATEGORIES, fmtFull } from "../api.js";
import { useData } from "./useData.js";
import Card from "./Card.jsx";

const RESULTS = ["OK", "DENIED", "RATE_LIMITED", "ANOMALIE"];
const SOURCES = ["PC1", "PC2", "FOG", "MOBILE", "CLOUD", "INCONNU"];

export default function AuditTable({ period }) {
  const [f, setF] = useState({ categorie: "", resultat: "", source: "", q: "" });
  const { data, error } = useData(() => api.audit({ ...period, ...f, limit: 300 }), [period.from, period.to, f.categorie, f.resultat, f.source, f.q]);
  const select = (key, label, values) => (
    <select value={f[key]} onChange={e => setF({ ...f, [key]: e.target.value })}>
      <option value="">{label} : toutes</option>
      {values.map(v => <option key={v}>{v}</option>)}
    </select>
  );

  const table = (
    <>
      <div className="filters small">
        {select("categorie", "Catégorie", CATEGORIES)}
        {select("resultat", "Résultat", RESULTS)}
        {select("source", "Source", SOURCES)}
        <input placeholder="Rechercher dans le message…" value={f.q} onChange={e => setF({ ...f, q: e.target.value })} />
        <span className="muted">{data ? `${data.length}${data.length === 300 ? "+" : ""} entrées` : ""}</span>
      </div>
      <div className="scroll">
        <table>
          <thead><tr><th>Heure</th><th>Catégorie</th><th>Résultat</th><th>Source</th><th>Objet</th><th>Message</th></tr></thead>
          <tbody>{(data || []).map(a => (
            <tr key={a._id}>
              <td className="nowrap">{fmtFull(a.ts)}</td><td>{a.categorie}</td>
              <td>{a.resultat && <span className={`badge ${a.resultat}`}>{a.resultat}</span>}</td>
              <td>{a.source}</td><td>{a.objet}</td><td>{a.message}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </>
  );
  return <Card title="Journal d'audit" subtitle="Qui a fait quoi, quand, et avec quel résultat" chart={table} empty={error} />;
}
