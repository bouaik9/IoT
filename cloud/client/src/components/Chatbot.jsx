// Explanation chatbot (Challenge III §C). The server answers from MongoDB only (rules, no AI model)
// and returns the stored entries it used: they are shown under the answer as citations.
import { useEffect, useRef, useState } from "react";
import { api, fmtFull } from "../api.js";

const SUGGESTIONS = [
  "Résume l'activité", "Pourquoi les refus ?", "Coupures répétées ?",
  "Est-ce que P02 oscille ?", "Quelles anomalies ?", "Taux d'occupation",
];

export default function Chatbot({ period }) {
  const [messages, setMessages] = useState([
    { from: "bot", text: "Bonjour ! Posez une question sur le parking. Je réponds avec les données de MongoDB et je cite mes sources. Tapez « aide » pour des exemples." },
  ]);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef(null);
  // braces: an effect may only return a clean-up function (recent browsers make scrollIntoView return a Promise)
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth" }); }, [messages]);

  async function ask(text) {
    if (!text.trim() || busy) return;
    setMessages(m => [...m, { from: "me", text }]);
    setQuestion("");
    setBusy(true);
    try {
      const r = await api.chat(text, period);
      setMessages(m => [...m, { from: "bot", text: r.answer, citations: r.citations, intent: r.intent, period: r.period.label }]);
    } catch (e) {
      setMessages(m => [...m, { from: "bot", text: `Erreur : ${e.message}` }]);
    }
    setBusy(false);
  }

  return (
    <section className="card chat">
      <div className="card-head"><div><h2>Assistant</h2><p className="muted">Explications basées sur les données enregistrées</p></div></div>
      <div className="messages">
        {messages.map((m, i) => (
          <div key={i} className={`msg ${m.from}`}>
            <div className="bubble">{m.text}</div>
            {m.intent && <div className="muted meta">question comprise : {m.intent} · période : {m.period}</div>}
            {m.citations?.length > 0 && (
              <details className="sources">
                <summary>Sources ({m.citations.length})</summary>
                <ul>{m.citations.map((c, j) => (
                  <li key={j}><b>{fmtFull(c.ts)}</b> · {c.source} · {c.objet} — {c.text} <span className="muted">({c.collection})</span></li>
                ))}</ul>
              </details>
            )}
          </div>
        ))}
        {busy && <div className="msg bot"><div className="bubble muted">…</div></div>}
        <div ref={end} />
      </div>
      <div className="suggestions">
        {SUGGESTIONS.map(s => <button key={s} className="chip" onClick={() => ask(s)}>{s}</button>)}
      </div>
      <form onSubmit={e => { e.preventDefault(); ask(question); }} className="ask">
        <input value={question} onChange={e => setQuestion(e.target.value)} placeholder="Ex. : pourquoi les refus d'hier ?" />
        <button type="submit" disabled={busy}>Envoyer</button>
      </form>
    </section>
  );
}
