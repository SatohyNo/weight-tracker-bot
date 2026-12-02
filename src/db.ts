// D1 storage: one profile and a weight log per Telegram user.
import type { Entry } from "./stats.ts";

/** [goal, kcal]; creates the profile on first contact. */
export async function user(db: D1Database, uid: number): Promise<[string, number | null]> {
  const r = await db
    .prepare("INSERT INTO users (user_id) VALUES (?1) ON CONFLICT (user_id) DO UPDATE SET user_id = user_id RETURNING goal, kcal")
    .bind(uid).first<{ goal: string; kcal: number | null }>();
  return [r!.goal, r!.kcal];
}

export async function setGoal(db: D1Database, uid: number, goal: string) {
  await user(db, uid);
  await db.prepare("UPDATE users SET goal = ?1 WHERE user_id = ?2").bind(goal, uid).run();
}

export async function setKcal(db: D1Database, uid: number, kcal: number) {
  await user(db, uid);
  await db.prepare("UPDATE users SET kcal = ?1 WHERE user_id = ?2").bind(kcal, uid).run();
}

/** Insert or overwrite weights in one statement (free plan caps queries per request). */
export async function add(db: D1Database, uid: number, entries: Entry[]) {
  const rows = JSON.stringify(entries.map(([d, kg]) => ({ d, kg })));
  await db
    .prepare("INSERT OR REPLACE INTO weights SELECT ?1, json_extract(value, '$.d'), json_extract(value, '$.kg') FROM json_each(?2)")
    .bind(uid, rows).run();
}

export async function entries(db: D1Database, uid: number): Promise<Entry[]> {
  const { results } = await db.prepare("SELECT day, kg FROM weights WHERE user_id = ?1 ORDER BY day")
    .bind(uid).all<{ day: string; kg: number }>();
  return results.map((r) => [r.day, r.kg]);
}

export async function del(db: D1Database, uid: number, day: string) {
  const r = await db.prepare("DELETE FROM weights WHERE user_id = ?1 AND day = ?2").bind(uid, day).run();
  return r.meta.changes;
}

export async function clear(db: D1Database, uid: number) {
  await db.prepare("DELETE FROM weights WHERE user_id = ?1").bind(uid).run();
}
