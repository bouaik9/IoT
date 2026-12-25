// A dashboard block with a "Graphique / Tableau" switch: every chart can also be read as a table.
import { useState } from "react";

export default function Card({ title, subtitle, chart, table, empty }) {
  const [view, setView] = useState("chart");
  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2>{title}</h2>
          {subtitle && <p className="muted">{subtitle}</p>}
        </div>
        {table && (
          <div className="switch">
            <button className={view === "chart" ? "chip on" : "chip"} onClick={() => setView("chart")}>Graphique</button>
            <button className={view === "table" ? "chip on" : "chip"} onClick={() => setView("table")}>Tableau</button>
          </div>
        )}
      </div>
      {empty ? <p className="muted empty">{empty}</p> : view === "chart" || !table ? chart : <div className="scroll">{table}</div>}
    </section>
  );
}
