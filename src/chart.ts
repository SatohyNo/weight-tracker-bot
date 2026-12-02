// Weight or waist chart as PNG bytes, drawn by the free quickchart.io service (Chart.js v4).
// shortcut: weight data goes to a third party, replace with own rendering if that matters.
import * as stats from "./stats.ts";
import type { Entry } from "./stats.ts";

/** Entries are [day, value]; a goal adds the ideal weight pace line (omit it for waist). */
export async function render(entries: Entry[], title: string, goal?: string) {
  const pt = ([x, y]: Entry | [string, number]) => ({ x, y });
  const trend = stats.rolling(entries);
  const [d0, w0] = trend[0];
  const last = entries[entries.length - 1][0];
  const span = stats.diffDays(last, d0);

  const datasets: object[] = [
    { type: "scatter", label: goal ? "Взвешивания" : "Замеры талии", data: entries.map(pt), backgroundColor: "#93c5fd", pointRadius: 3 },
    { label: "Среднее за 7 дней", data: trend.map(pt), borderColor: "#2563eb", borderWidth: 3, pointRadius: 0, fill: false },
  ];
  // where the weight would be at the ideal pace for the chosen goal
  if (goal && span > 0) {
    const [name, rate] = stats.GOALS[goal];
    datasets.push({
      label: `План: ${name.toLowerCase()} ${stats.sgn(rate, 2)} кг/нед`,
      data: [pt([d0, w0]), pt([last, w0 + (rate * span) / 7])],
      borderColor: "#f59e0b", borderDash: [6, 4], pointRadius: 0, fill: false,
    });
  }

  const r = await fetch("https://quickchart.io/chart", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      version: "4", width: 900, height: 470, format: "png", backgroundColor: "white",
      chart: {
        type: "line",
        data: { datasets },
        options: {
          plugins: { title: { display: true, text: title, align: "start" } },
          scales: { x: { type: "time" }, y: { title: { display: true, text: goal ? "кг" : "см" } } },
        },
      },
    }),
  });
  if (!r.ok) throw new Error(`quickchart ${r.status}`);
  return r.arrayBuffer();
}
