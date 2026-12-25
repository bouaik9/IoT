// Loads data from the API again each time the period (or a filter) changes.
import { useEffect, useState } from "react";

export function useData(load, deps) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    let alive = true;
    load().then(d => { if (alive) { setData(d); setError(null); } })
          .catch(e => { if (alive) setError(e.message); });
    return () => { alive = false; };
  }, deps);
  return { data, error };
}
