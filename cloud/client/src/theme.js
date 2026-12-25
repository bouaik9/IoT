// Chart colours (fixed order, light and dark versions). A category always keeps the same colour,
// whatever the filters. Text never uses these colours: it stays in the text colours of styles.css.
import { useEffect, useState } from "react";

const LIGHT = ["#257de0", "#f47230", "#00b894", "#f2a600"];
const DARK  = ["#338ced", "#e76624", "#00a888", "#d28e05"];

export function useColors() {
  const query = window.matchMedia("(prefers-color-scheme: dark)");
  const [dark, setDark] = useState(query.matches);
  useEffect(() => {
    const onChange = e => setDark(e.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  return {
    series: dark ? DARK : LIGHT,
    grid: dark ? "#2e3440" : "#e6e8ec",
    axis: dark ? "#9aa3b2" : "#5f6b7a",
    surface: dark ? "#161a21" : "#ffffff",
  };
}
