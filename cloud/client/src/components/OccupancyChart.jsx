// Occupancy over time: how many spaces were occupied / free / offline after each change.
// Step chart: the value holds until the next change (that is how a parking space behaves).
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from "recharts";
import { api, fmtTime, fmtFull } from "../api.js";
import { useColors } from "../theme.js";
import { useData } from "./useData.js";
import Card from "./Card.jsx";

const SERIES = [["occupees", "Occupées"], ["libres", "Libres"], ["horsLigne", "Hors ligne"]];

export default function OccupancyChart({ period }) {
  const colors = useColors();
  const { data, error } = useData(() => api.occupancy(period), [period.from, period.to]);
  const points = data || [];

  const chart = (
    <ResponsiveContainer width="100%" height={240}>
      <AreaChart data={points} margin={{ top: 8, right: 12, bottom: 0, left: -20 }}>
        <CartesianGrid stroke={colors.grid} vertical={false} />
        <XAxis dataKey="t" type="number" scale="time" domain={["dataMin", "dataMax"]} tickFormatter={fmtTime}
               stroke={colors.axis} tick={{ fontSize: 12 }} minTickGap={60} />
        <YAxis allowDecimals={false} domain={[0, 2]} stroke={colors.axis} tick={{ fontSize: 12 }} />
        <Tooltip labelFormatter={fmtFull} contentStyle={{ background: colors.surface, borderColor: colors.grid }} />
        <Legend iconType="square" itemSorter={null} wrapperStyle={{ fontSize: 13 }}
                formatter={v => <span style={{ color: colors.axis }}>{v}</span>} />
        {SERIES.map(([key, name], i) => (
          <Area key={key} dataKey={key} name={name} type="stepAfter" stackId="1" isAnimationActive={false}
                stroke={colors.series[i]} strokeWidth={2} fill={colors.series[i]} fillOpacity={0.35} />
        ))}
      </AreaChart>
    </ResponsiveContainer>
  );

  const table = (
    <table>
      <thead><tr><th>Heure</th>{SERIES.map(([k, n]) => <th key={k}>{n}</th>)}</tr></thead>
      <tbody>{points.slice(0, -1).reverse().map((p, i) => (
        <tr key={i}><td>{fmtFull(p.t)}</td>{SERIES.map(([k]) => <td key={k}>{p[k]}</td>)}</tr>
      ))}</tbody>
    </table>
  );

  return <Card title="Occupation du parking" subtitle="Places occupées, libres et hors ligne (sur 2) après chaque changement"
               chart={chart} table={table} empty={error || (data && !points.length && "Aucune donnée sur cette période")} />;
}
