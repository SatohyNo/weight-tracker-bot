// Telegram Mini App: an interactive chart page served by the same Worker, plus its data endpoint.
import * as db from "./db.ts";
import * as stats from "./stats.ts";

const MAX_AGE = 86400; // seconds an opened Mini App stays authorized

const bytes = (s: string) => new TextEncoder().encode(s);
const hmacKey = (raw: BufferSource) =>
  crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);

/** Telegram user id if initData is signed with our bot token and fresh, else null. */
export async function userId(initData: string, botToken: string, now: number): Promise<number | null> {
  const p = new URLSearchParams(initData);
  const hash = p.get("hash") ?? "";
  if (!/^[0-9a-f]{64}$/.test(hash)) return null;
  p.delete("hash");
  const check = [...p].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const secret = await crypto.subtle.sign("HMAC", await hmacKey(bytes("WebAppData")), bytes(botToken));
  const sig = Uint8Array.from(hash.match(/../g)!, (h) => parseInt(h, 16));
  if (!(await crypto.subtle.verify("HMAC", await hmacKey(secret), sig, bytes(check)))) return null;
  if (!(now - Number(p.get("auth_date")) < MAX_AGE)) return null;
  try {
    const id = JSON.parse(p.get("user")!).id;
    return Number.isInteger(id) ? id : null;
  } catch {
    return null;
  }
}

/** GET /api/data: the caller's own entries only. */
export async function data(req: Request, env: { DB: D1Database; BOT_TOKEN: string }) {
  const uid = await userId(req.headers.get("x-init-data") ?? "", env.BOT_TOKEN, Date.now() / 1000);
  if (uid === null) return new Response("unauthorized", { status: 401 });
  const [goal] = await db.user(env.DB, uid);
  const es = await db.entries(env.DB, uid);
  const [name, rate] = stats.GOALS[goal];
  return Response.json(
    { name, rate, weight: es.map(([d, w]) => [d, w]), trend: es.length ? stats.rolling(es) : [], waist: stats.waists(es) },
    { headers: { "cache-control": "no-store" } },
  );
}

export const PAGE = `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Графики веса и талии</title>
<script src="https://telegram.org/js/telegram-web-app.js"></script>
<script src="https://cdn.jsdelivr.net/npm/chart.js@4.6.2/dist/chart.umd.min.js"
  integrity="sha384-wFIO1nJgUOP2XDesMi2Xqyej8+jLnzOfBrJbdvz7Pp+UI88xOiL08fKFupi2KqR0" crossorigin="anonymous"></script>
<style>
body{margin:0;padding:12px;font:15px system-ui,sans-serif;background:var(--tg-theme-bg-color,#fff);color:var(--tg-theme-text-color,#111)}
nav{display:flex;gap:8px}
button{flex:1;padding:10px;border:0;border-radius:8px;font:inherit;background:var(--tg-theme-secondary-bg-color,#eee);color:inherit}
button[aria-pressed=true]{background:var(--tg-theme-button-color,#2563eb);color:var(--tg-theme-button-text-color,#fff)}
h2{font-size:16px;margin:18px 0 6px}
.box{position:relative;height:38vh;min-height:230px}
</style>
</head>
<body>
<nav aria-label="Период">
<button data-days="30" aria-pressed="false">30 дней</button>
<button data-days="90" aria-pressed="false">90 дней</button>
<button data-days="0" aria-pressed="true">Всё время</button>
</nav>
<p id="msg" role="status">Загрузка…</p>
<h2>Вес, кг</h2><div class="box"><canvas id="weight" role="img" aria-label="График веса"></canvas></div>
<h2>Талия, см</h2><div class="box"><canvas id="waist" role="img" aria-label="График талии"></canvas></div>
<script>
var tg = window.Telegram.WebApp; tg.ready(); tg.expand();
var DAY = 864e5, charts = [], data;
function x(d) { return Date.parse(d) / DAY; }
function date(n) { return new Date(n * DAY).toISOString().slice(0, 10).split("-").reverse().join("."); }
function points(rows, from) { return rows.map(function (r) { return { x: x(r[0]), y: r[1] }; }).filter(function (p) { return p.x > from; }); }
function line(label, pts, color, extra) {
  return Object.assign({ label: label, data: pts, borderColor: color, backgroundColor: color, borderWidth: 2, pointRadius: 0, pointHoverRadius: 6 }, extra);
}
function draw(id, sets) {
  charts.push(new Chart(document.getElementById(id), {
    type: "line",
    data: { datasets: sets },
    options: {
      maintainAspectRatio: false, animation: false,
      interaction: { mode: "nearest", axis: "x", intersect: false },
      scales: { x: { type: "linear", bounds: "data", ticks: { precision: 0, maxTicksLimit: 6, callback: function (v) { return date(v).slice(0, 5); } } } },
      plugins: { tooltip: { callbacks: {
        title: function (items) { return date(items[0].parsed.x); },
        label: function (i) { return i.dataset.label + ": " + i.parsed.y.toFixed(1); }
      } } }
    }
  }));
}
function show(days) {
  charts.forEach(function (c) { c.destroy(); }); charts = [];
  var rows = data.weight, from = days && rows.length ? x(rows[rows.length - 1][0]) - days : 0;
  var trend = points(data.trend, from), plan = [];
  if (trend.length > 1) {
    var a = trend[0], b = trend[trend.length - 1].x;
    plan = [a, { x: b, y: a.y + data.rate * (b - a.x) / 7 }];
  }
  draw("weight", [
    line("Взвешивание", points(rows, from), "#93c5fd", { showLine: false, pointRadius: 3 }),
    line("Среднее за 7 дней", trend, "#2563eb"),
    line("План: " + data.name.toLowerCase(), plan, "#f59e0b", { borderDash: [6, 4] })
  ]);
  var w = data.waist, wfrom = days && w.length ? x(w[w.length - 1][0]) - days : 0;
  draw("waist", [line("Талия", points(w, wfrom), "#10b981", { pointRadius: 3 })]);
  document.getElementById("msg").textContent = !rows.length ? "Записей пока нет — отправь вес боту."
    : !w.length ? "Замеров талии пока нет. Пример: 28.11 75.0 72.5см" : "Нажми на график, чтобы увидеть значения.";
}
document.querySelectorAll("button").forEach(function (btn) {
  btn.onclick = function () {
    if (!data) return;
    document.querySelectorAll("button").forEach(function (o) { o.setAttribute("aria-pressed", o === btn); });
    show(Number(btn.dataset.days));
  };
});
fetch("/api/data", { headers: { "x-init-data": tg.initData } })
  .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
  .then(function (j) { data = j; show(0); })
  .catch(function () { document.getElementById("msg").textContent = "Не удалось загрузить. Открой графики кнопкой из бота ещё раз."; });
</script>
</body>
</html>`;
