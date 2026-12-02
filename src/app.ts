// API of the Telegram Mini App (the page itself is the static asset public/app.html).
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

export type Env = { DB: D1Database; BOT_TOKEN: string; BOT_TZ: string };

async function state(env: Env, uid: number) {
  const [goal, kcal] = await db.user(env.DB, uid);
  const es = await db.entries(env.DB, uid);
  const summary = es.length ? stats.summary(es) : null;
  return {
    today: stats.todayIn(env.BOT_TZ),
    goal, kcal,
    goals: Object.entries(stats.GOALS).map(([key, [title, rate]]) => [key, title, rate]),
    rate: stats.GOALS[goal][1],
    entries: es,
    trend: es.length ? stats.rolling(es) : [],
    waist: stats.waists(es),
    summary,
    advice: summary && stats.advice(goal, summary, kcal, "Укажи калории во вкладке «Цель» — буду считать точные цифры."),
  };
}

/** Applies one action of user `uid`; returns extra response fields, or null for an invalid request. */
async function act(env: Env, uid: number, a: any, exportCsv: (uid: number) => Promise<boolean>): Promise<object | null> {
  switch (a?.type) {
    case "save": {
      if (typeof a.text !== "string" || a.text.length > 4000) return null;
      const [saved, bad] = stats.parseEntries(a.text, stats.todayIn(env.BOT_TZ)); // same rules as in the chat
      if (saved.length) await db.add(env.DB, uid, saved);
      return { saved, bad };
    }
    case "delete":
      if (typeof a.day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(a.day)) return null;
      await db.del(env.DB, uid, a.day);
      return {};
    case "goal":
      if (typeof a.goal !== "string" || !Object.hasOwn(stats.GOALS, a.goal)) return null;
      await db.setGoal(env.DB, uid, a.goal);
      return {};
    case "kcal":
      if (!Number.isInteger(a.kcal) || a.kcal < 800 || a.kcal > 8000) return null;
      await db.setKcal(env.DB, uid, a.kcal);
      return {};
    case "clear":
      await db.clear(env.DB, uid);
      return {};
    case "export":
      return (await exportCsv(uid)) ? {} : null;
    default:
      return null;
  }
}

/** GET /api/data and POST /api/action; both only ever touch the signed caller's own rows. */
export async function api(req: Request, env: Env, exportCsv: (uid: number) => Promise<boolean>) {
  const uid = await userId(req.headers.get("x-init-data") ?? "", env.BOT_TOKEN, Date.now() / 1000);
  if (uid === null) return new Response("unauthorized", { status: 401 });
  const path = new URL(req.url).pathname;
  let extra: object | null = {};
  if (req.method === "POST" && path === "/api/action") extra = await act(env, uid, await req.json().catch(() => null), exportCsv);
  else if (req.method !== "GET" || path !== "/api/data") return new Response("not found", { status: 404 });
  if (!extra) return new Response("bad request", { status: 400 });
  return Response.json({ ...(await state(env, uid)), ...extra }, { headers: { "cache-control": "no-store" } });
}
