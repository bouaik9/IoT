// Calls to the Cloud server REST API (cloud/server/api.js). The period goes in every query.
const qs = params => new URLSearchParams(Object.entries(params).filter(([, v]) => v !== "" && v != null)).toString();

async function get(path, params = {}) {
  const res = await fetch(`/api/${path}?${qs(params)}`);
  if (!res.ok) throw new Error(`${path} : HTTP ${res.status}`);
  return res.json();
}

export const api = {
  health: () => get("health"),
  summary: p => get("summary", p),
  occupancy: p => get("series/occupancy", p),
  auditSeries: p => get("series/audit", p),
  events: p => get("events", p),
  audit: p => get("audit", p),
  chat: async (question, period) => {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question, ...period }),
    });
    if (!res.ok) throw new Error(`chat : HTTP ${res.status}`);
    return res.json();
  },
};

// Same colours as the CSS variables (fixed order: a category always keeps its colour)
export const CATEGORIES = ["CONNEXION", "COUPURE", "TENTATIVE", "ERREUR"];
export const fmtTime = t => new Date(t).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
export const fmtFull = t => new Date(t).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
