// Telegram weight tracker on Cloudflare Workers: Telegram calls this Worker (webhook), data lives in D1.
import * as app from "./app.ts";
import * as chart from "./chart.ts";
import * as db from "./db.ts";
import * as stats from "./stats.ts";

type Bindings = { DB: D1Database; BOT_TOKEN: string; WEBHOOK_SECRET: string; BOT_TZ: string };
type Ctx = { env: Bindings; uid: number; chat: number; name: string; today: string; args: string[]; appUrl: string };
type Markup = object;

const HISTORY_ROWS = 20;
const B_ADD = "➕ Внести вес", B_STATS = "📊 Статистика", B_CHART = "📈 График", B_HISTORY = "📋 История",
  B_ADVICE = "💡 Совет", B_GOAL = "🎯 Цель", B_HELP = "❓ Помощь";
const MENU = {
  keyboard: [[B_ADD, B_STATS], [B_CHART, B_HISTORY], [B_ADVICE, B_GOAL, B_HELP]].map((r) => r.map((text) => ({ text }))),
  resize_keyboard: true,
};

const HELP = `<b>Как вносить вес</b>
Просто отправь сообщение:
• <code>82.5</code> — вес за сегодня
• <code>25.10 82,4</code> — за конкретную дату
• списком, каждая запись с новой строки:
<code>20.10 83.1
21.10 82.9
22.10 82.7</code>
• вес и талия: <code>28.11 75.0 72.5см</code> (талия необязательна, «см» обязательно)
Дата может быть <code>25.10</code>, <code>25.10.2026</code> или <code>2026-10-25</code>. Повторная дата перезаписывается.

<b>Цели</b> (идеальный темп)
• Набор: +0.25 кг/нед
• Сушка: −0.6 кг/нед
• Поддержка: 0 кг/нед

<b>Команды</b>
/kcal 2500 — сколько ккал ты сейчас ешь (для точных советов)
/del 25.10 — удалить запись за дату
/export — выгрузить всё в CSV
/clear — удалить все записи

Совет: взвешивайся утром натощак, после туалета — так цифры честнее.`;

// --- Telegram helpers ---

async function tg(env: Bindings, method: string, body: object | FormData) {
  const init: RequestInit = body instanceof FormData
    ? { method: "POST", body }
    : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
  const r = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, init);
  if (!r.ok) console.error(method, r.status, await r.text());
}

const send = (c: Ctx, text: string, reply_markup?: Markup) =>
  tg(c.env, "sendMessage", { chat_id: c.chat, text, parse_mode: "HTML", reply_markup });

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const fmt = (iso: string) => iso.split("-").reverse().join(".");
const btn = (text: string, data: string) => ({ text, callback_data: data });
const inline = (...row: object[]) => ({ inline_keyboard: [row] });
const signed = (x: number) => stats.sgn(x, 1);

const goalKeyboard = (cur: string) =>
  inline(...Object.entries(stats.GOALS).map(([k, [title, rate]]) =>
    btn(`${k === cur ? "• " : ""}${title} (${stats.sgn(rate, 2)})`, `goal:${k}`)));

// --- handlers ---

async function start(c: Ctx) {
  const [goal] = await db.user(c.env.DB, c.uid);
  await send(c, `Привет, ${esc(c.name)}! 👋\nЯ веду дневник веса: считаю средние и темп, рисую график и подсказываю, ` +
    "когда менять калорийность.\n\nОтправь свой вес, например <code>82.5</code>, или сразу список с датами — /help.", MENU);
  await send(c, "Выбери цель:", goalKeyboard(goal));
}

const help = (c: Ctx) => send(c, HELP, MENU);

async function goal(c: Ctx) {
  const [g] = await db.user(c.env.DB, c.uid);
  await send(c, `Текущая цель: <b>${stats.GOALS[g][0]}</b>. Сменить:`, goalKeyboard(g));
}

async function kcal(c: Ctx) {
  const n = Number(c.args[0]);
  if (!/^\d+$/.test(c.args[0] ?? "") || n < 800 || n > 8000) {
    const [, cur] = await db.user(c.env.DB, c.uid);
    await send(c, `${cur ? `Сейчас указано: ${cur} ккал.\n` : ""}Напиши так: /kcal 2500 (от 800 до 8000).`);
    return;
  }
  await db.setKcal(c.env.DB, c.uid, n);
  await send(c, `Запомнил: ${n} ккал/день. Теперь совет будет с точной цифрой.`);
}

const NO_DATA = "Записей пока нет — отправь свой вес, например 82.5.";

function statsText(goalKey: string, es: stats.Entry[]) {
  const s = stats.summary(es);
  const [title, target] = stats.GOALS[goalKey];
  const [d0, w0] = s.first, [d1, w1] = s.last;
  const lines = [`📊 <b>Статистика</b> · цель: ${title} (${stats.sgn(target, 2)} кг/нед)`, "",
    `Последний вес: <b>${w1.toFixed(1)} кг</b> (${fmt(d1)})`];
  if (s.weekAvg !== null) lines.push(`Среднее за 7 дней: <b>${s.weekAvg.toFixed(2)} кг</b>`);
  if (s.prevAvg !== null) lines.push(`Среднее за пред. неделю: ${s.prevAvg.toFixed(2)} кг`);
  if (s.rateRecent !== null) lines.push(`Темп за последнюю неделю: <b>${stats.sgn(s.rateRecent, 2)} кг/нед</b>`);
  lines.push("", `С ${fmt(d0)}: ${w0.toFixed(1)} → ${w1.toFixed(1)} кг (<b>${stats.sgn(s.totalChange, 1)} кг</b> за ${s.span} дн.)`);
  if (s.rateTotal !== null && s.span >= 7) lines.push(`Общий темп: <b>${stats.sgn(s.rateTotal, 2)} кг/нед</b>`);
  lines.push(`Мин: ${s.min[1].toFixed(1)} (${fmt(s.min[0])}) · Макс: ${s.max[1].toFixed(1)} (${fmt(s.max[0])})`);
  const ws = stats.waists(es);
  if (ws.length) {
    const [wd, cm] = ws[ws.length - 1];
    lines.push("", `📏 Талия: <b>${cm.toFixed(1)} см</b> (${fmt(wd)})` +
      (ws.length > 1 ? `, с ${fmt(ws[0][0])}: <b>${signed(cm - ws[0][1])} см</b>` : ""), "");
  }
  lines.push(`Записей: ${s.count}`);
  return lines.join("\n");
}

async function showStats(c: Ctx) {
  const [g] = await db.user(c.env.DB, c.uid);
  const es = await db.entries(c.env.DB, c.uid);
  await send(c, es.length ? statsText(g, es) : NO_DATA);
}

async function showAdvice(c: Ctx) {
  const [g, k] = await db.user(c.env.DB, c.uid);
  const es = await db.entries(c.env.DB, c.uid);
  if (!es.length) return send(c, NO_DATA);
  const [icon, text] = stats.advice(g, stats.summary(es), k);
  await send(c, `${icon} <b>Совет по калориям</b> · ${stats.GOALS[g][0]}\n\n${text}`);
}

async function sendChart(c: Ctx, period = "all", waist = false) {
  const [g] = await db.user(c.env.DB, c.uid);
  const all = await db.entries(c.env.DB, c.uid);
  let es = waist ? stats.waists(all) : all;
  if (period !== "all" && es.length) {
    const from = stats.addDays(es[es.length - 1][0], -Number(period));
    es = es.filter(([d]) => d > from);
  }
  const kind = waist ? "waist" : "chart";
  const rows: object[][] = [
    [btn("30 дней", `${kind}:30`), btn("90 дней", `${kind}:90`), btn("Всё время", `${kind}:all`)],
    [waist ? btn("⚖️ Вес", "chart:all") : btn("📏 Талия", "waist:all")],
  ];
  // Telegram allows web_app buttons in private chats only
  if (c.chat === c.uid) rows[1].push({ text: "🔍 Интерактивный", web_app: { url: c.appUrl } });
  const keyboard = { inline_keyboard: rows };
  if (es.length < 2) {
    return send(c, waist ? "Для графика талии нужно хотя бы 2 замера, например <code>28.11 75.0 72.5см</code>."
      : "Для графика нужно хотя бы 2 записи.", keyboard);
  }
  const label = period === "all" ? "всё время" : `${period} дней`;
  const title = `${waist ? "Талия" : "Вес"} · ${label} · ${fmt(es[0][0])} — ${fmt(es[es.length - 1][0])}`;
  const png = await chart.render(es, title, waist ? undefined : g);
  const form = new FormData();
  form.set("chat_id", String(c.chat));
  form.set("photo", new Blob([png], { type: "image/png" }), "chart.png");
  form.set("caption", statsText(g, all));
  form.set("parse_mode", "HTML");
  form.set("reply_markup", JSON.stringify(keyboard));
  await tg(c.env, "sendPhoto", form);
}

async function history(c: Ctx) {
  const es = await db.entries(c.env.DB, c.uid);
  if (!es.length) return send(c, "Записей пока нет.");
  const rows: string[] = [];
  for (let i = Math.max(0, es.length - HISTORY_ROWS); i < es.length; i++) {
    const [d, w, waist] = es[i];
    const delta = i ? signed(w - es[i - 1][1]) : "";
    rows.push(`${d.slice(8)}.${d.slice(5, 7)}.${d.slice(2, 4)}  ${w.toFixed(1).padStart(6)}  ${delta.padEnd(5)} ${waist?.toFixed(1) ?? ""}`.trimEnd());
  }
  await send(c, `📋 <b>Последние ${rows.length} из ${es.length}</b>\n<pre>${"Дата".padEnd(8)}  ${"Вес".padStart(6)}  ${"Δ".padEnd(5)} Талия\n${rows.join("\n")}</pre>`,
    inline(btn("🗑 Удалить последнюю", "del:last"), btn("📄 CSV", "export")));
}

async function delCmd(c: Ctx) {
  let day: string;
  try { day = stats.parseDate(c.args[0], c.today); } catch { return send(c, "Напиши так: /del 25.10"); }
  const n = await db.del(c.env.DB, c.uid, day);
  await send(c, n ? `Удалил запись за ${fmt(day)}.` : `За ${fmt(day)} записи нет.`);
}

const clearCmd = (c: Ctx) =>
  send(c, "Удалить <b>все</b> записи веса? Это нельзя отменить.",
    inline(btn("Да, удалить всё", "clear:yes"), btn("Отмена", "clear:no")));

async function sendCsv(c: Ctx) {
  const es = await db.entries(c.env.DB, c.uid);
  if (!es.length) return send(c, "Записей пока нет.");
  const csv = "date,weight_kg,waist_cm\n" + es.map(([d, kg, waist]) => `${d},${kg},${waist ?? ""}`).join("\n") + "\n";
  const form = new FormData();
  form.set("chat_id", String(c.chat));
  form.set("document", new Blob([csv], { type: "text/csv" }), `weight_${c.today}.csv`);
  await tg(c.env, "sendDocument", form);
}

async function onText(c: Ctx, text: string) {
  if (text === B_ADD) {
    return send(c, "Отправь вес числом (<code>82.5</code>) или списком с датами:\n<code>25.10 82.7\n26.10 82.4</code>");
  }
  const [entries, bad] = stats.parseEntries(text, c.today);
  if (!entries.length) {
    return send(c, "Не понял 🤔 Отправь вес, например <code>82.5</code> или <code>25.10 82.5</code>. Подробнее — /help.");
  }

  const before = new Map((await db.entries(c.env.DB, c.uid)).map(([d, w]) => [d, w]));
  await db.add(c.env.DB, c.uid, entries);
  const replaced = new Set(entries.map(([d]) => d).filter((d) => before.has(d))).size;
  const es = await db.entries(c.env.DB, c.uid);

  let msg: string;
  if (entries.length === 1) {
    const [d, w, waist] = entries[0];
    const prev = es.filter((e) => e[0] < d).pop();
    msg = `✅ Записал <b>${w.toFixed(1)} кг</b> за ${fmt(d)}`;
    if (before.has(d)) msg += ` (было ${before.get(d)!.toFixed(1)})`;
    if (waist !== undefined) {
      msg += `\n📏 Талия: <b>${waist.toFixed(1)} см</b>`;
      const last = stats.waists(es).filter((e) => e[0] < d).pop();
      if (last) msg += ` (${signed(waist - last[1])} см к ${fmt(last[0]).slice(0, 5)})`;
    }
    if (prev) msg += `\nК прошлому взвешиванию (${fmt(prev[0]).slice(0, 5)}): ${stats.sgn(w - prev[1], 1)} кг`;
  } else {
    const days = entries.map(([d]) => d).sort();
    msg = `✅ Записал ${entries.length} шт. (${fmt(days[0])} — ${fmt(days[days.length - 1])})`;
    if (replaced) msg += `, из них обновлено: ${replaced}`;
  }
  const s = stats.summary(es);
  if (s.weekAvg !== null && es.length > 1) msg += `\nСреднее за 7 дней: ${s.weekAvg.toFixed(2)} кг`;
  if (bad.length) msg += "\n\n⚠️ Не распознал строки:\n" + bad.slice(0, 10).map((b) => `• ${esc(b)}`).join("\n");
  await send(c, msg);
}

async function onButton(c: Ctx, data: string, messageId: number) {
  const [kind, arg] = data.split(":");
  const edit = (text: string) => tg(c.env, "editMessageText", { chat_id: c.chat, message_id: messageId, text, parse_mode: "HTML" });
  if (kind === "goal" && Object.hasOwn(stats.GOALS, arg)) {
    await db.setGoal(c.env.DB, c.uid, arg);
    const [title, rate] = stats.GOALS[arg];
    await edit(`🎯 Цель: <b>${title}</b>, идеальный темп ${stats.sgn(rate, 2)} кг/нед.`);
  } else if (kind === "chart" || kind === "waist") {
    await sendChart(c, arg === "30" || arg === "90" ? arg : "all", kind === "waist");
  } else if (kind === "export") await sendCsv(c);
  else if (kind === "del") {
    const last = (await db.entries(c.env.DB, c.uid)).pop();
    if (last) {
      await db.del(c.env.DB, c.uid, last[0]);
      await send(c, `Удалил ${last[1].toFixed(1)} кг за ${fmt(last[0])}.`);
    }
  } else if (kind === "clear") {
    if (arg === "yes") await db.clear(c.env.DB, c.uid);
    await edit(arg === "yes" ? "Все записи удалены." : "Ок, ничего не удалял.");
  }
}

const COMMANDS: Record<string, (c: Ctx) => Promise<unknown>> = {
  "/start": start, "/help": help, "/goal": goal, "/kcal": kcal, "/stats": showStats, "/chart": (c) => sendChart(c),
  "/history": history, "/advice": showAdvice, "/del": delCmd, "/clear": clearCmd, "/export": sendCsv,
};
const LABELS: Record<string, (c: Ctx) => Promise<unknown>> = {
  [B_STATS]: showStats, [B_CHART]: (c) => sendChart(c), [B_HISTORY]: history,
  [B_ADVICE]: showAdvice, [B_GOAL]: goal, [B_HELP]: help,
};

// --- entry point ---

async function handle(env: Bindings, u: any, appUrl: string) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: env.BOT_TZ, year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(new Date()).map((x) => [x.type, x.value]));
  const today = `${p.year}-${p.month}-${p.day}`;
  const q = u.callback_query;
  if (q) {
    await tg(env, "answerCallbackQuery", { callback_query_id: q.id });
    if (!q.message || !q.data) return;
    const c = { env, uid: q.from.id, chat: q.message.chat.id, name: q.from.first_name, today, args: [], appUrl };
    return onButton(c, q.data, q.message.message_id);
  }
  const m = u.message;
  if (!m?.text || !m.from) return;
  const [head, ...args] = m.text.trim().split(/\s+/);
  const c = { env, uid: m.from.id, chat: m.chat.id, name: m.from.first_name, today, args, appUrl };
  if (head.startsWith("/")) return COMMANDS[head.split("@")[0].toLowerCase()]?.(c); // unknown commands are ignored
  return (LABELS[m.text] ?? ((c: Ctx) => onText(c, m.text)))(c);
}

export default {
  async fetch(req: Request, env: Bindings, ctx: ExecutionContext) {
    const url = new URL(req.url);
    if (req.method === "GET" && url.pathname === "/app") {
      return new Response(app.PAGE, { headers: { "content-type": "text/html; charset=utf-8" } });
    }
    if (req.method === "GET" && url.pathname === "/api/data") return app.data(req, env);
    // Telegram echoes the secret set in setWebhook; anyone else gets 403
    if (req.method !== "POST" || req.headers.get("x-telegram-bot-api-secret-token") !== env.WEBHOOK_SECRET) {
      return new Response("forbidden", { status: 403 });
    }
    // Reply 200 at once: a slow chart must not make Telegram resend the update
    const update = await req.json().catch(() => null);
    if (update) ctx.waitUntil(handle(env, update, `${url.origin}/app`).catch((e) => console.error(e)));
    return new Response("ok");
  },
};
