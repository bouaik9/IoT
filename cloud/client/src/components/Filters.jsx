// One row of filters above everything: the period applies to all charts, tables and the chatbot.
import { PRESETS } from "../App.jsx";

const LABELS = { "1h": "Dernière heure", "24h": "24 h", "7j": "7 jours" };
const toInput = d => new Date(d - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);

export default function Filters({ sel, setSel, onRefresh }) {
  const custom = () => {
    const to = new Date();
    setSel({ preset: "custom", from: sel.from || toInput(new Date(to - 24 * 3600 * 1000)), to: sel.to || toInput(to) });
  };
  return (
    <div className="filters">
      <span className="muted">Période :</span>
      {Object.keys(PRESETS).map(p => (
        <button key={p} className={sel.preset === p ? "chip on" : "chip"} onClick={() => setSel({ ...sel, preset: p })}>{LABELS[p]}</button>
      ))}
      <button className={sel.preset === "custom" ? "chip on" : "chip"} onClick={custom}>Personnalisée</button>
      {sel.preset === "custom" && (
        <>
          <input type="datetime-local" value={sel.from} onChange={e => setSel({ ...sel, from: e.target.value })} />
          <span className="muted">→</span>
          <input type="datetime-local" value={sel.to} onChange={e => setSel({ ...sel, to: e.target.value })} />
        </>
      )}
      <button className="chip" onClick={onRefresh} title="Recharger">↻</button>
    </div>
  );
}
