// Audit entries over time, stacked by category (CONNEXION / COUPURE / TENTATIVE / ERREUR).
// A tall orange bar = many outages; a tall yellow one = many errors (bad tokens, wrong passwords…).
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from "recharts";
import { api, CATEGORIES, fmtTime, fmtFull } from "../api.js";
import { useColors } from "../theme.js";
import { useData } from "./useData.js";
import Card from "./Card.jsx";

const SLOT = { "10 minute": "10 min", "1 hour": "1 h", "6 hour": "6 h" };

export default function AuditChart({ period }) {
  const colors = useColors();
  const { data, error } = useData(() => api.auditSeries(period), [period.from, period.to]);
  const points = data?.points || [];

  const chart = (
    <ResponsiveContainer width="100%" height={240}>
      <BarChart data={points} margin={{ top: 8, right: 12, bottom: 0, left: -20 }} barCategoryGap={2}>
        <CartesianGrid stroke={colors.grid} vertical={false} />
        <XAxis dataKey="t" tickFormatter={fmtTime} stroke={colors.axis} tick={{ fontSize: 12 }} minTickGap={60} />
        <YAxis allowDecimals={false} stroke={colors.axis} tick={{ fontSize: 12 }} />
        <Tooltip labelFormatter={fmtFull} cursor={{ fill: colors.grid, opacity: 0.5 }}
                 contentStyle={{ background: colors.surface, borderColor: colors.grid }} />
        <Legend iconType="square" itemSorter={null} wrapperStyle={{ fontSize: 13 }}
                formatter={v => <span style={{ color: colors.axis }}>{v}</span>} />
        {CATEGORIES.map((c, i) => (
          <Bar key={c} dataKey={c} stackId="a" fill={colors.series[i]} stroke={colors.surface} strokeWidth={1}
               isAnimationActive={false} radius={i === CATEGORIES.length - 1 ? [4, 4, 0, 0] : 0} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );

  const table = (
    <table>
      <thead><tr><th>Tranche</th>{CATEGORIES.map(c => <th key={c}>{c}</th>)}</tr></thead>
      <tbody>{[...points].reverse().map(p => (
        <tr key={p.t}><td>{fmtFull(p.t)}</td>{CATEGORIES.map(c => <td key={c}>{p[c]}</td>)}</tr>
      ))}</tbody>
    </table>
  );

  return <Card title="Journal d'audit dans le temps" subtitle={`Nombre d'entrées par tranche de ${SLOT[data?.slot] || "…"}, par catégorie`}
               chart={chart} table={table} empty={error || (data && !points.length && "Aucune entrée d'audit sur cette période")} />;
}
