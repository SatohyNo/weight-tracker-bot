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

/** Insert or overwrite weights in one statement (free plan caps queries per request).
 *  A repeated date without a waist keeps the stored waist. */
export async function add(db: D1Database, uid: number, entries: Entry[]) {
  const rows = JSON.stringify(entries.map(([d, kg, waist]) => ({ d, kg, waist })));
  await db
    .prepare(
      "INSERT INTO weights (user_id, day, kg, waist) " +
      "SELECT ?1, json_extract(value, '$.d'), json_extract(value, '$.kg'), json_extract(value, '$.waist') " +
      "FROM json_each(?2) WHERE true " + // WHERE is required by SQLite for upsert from SELECT
      "ON CONFLICT (user_id, day) DO UPDATE SET kg = excluded.kg, waist = COALESCE(excluded.waist, waist)",
    )
    .bind(uid, rows).run();
}

export async function entries(db: D1Database, uid: number): Promise<Entry[]> {
  const { results } = await db.prepare("SELECT day, kg, waist FROM weights WHERE user_id = ?1 ORDER BY day")
    .bind(uid).all<{ day: string; kg: number; waist: number | null }>();
  return results.map((r) => (r.waist === null ? [r.day, r.kg] : [r.day, r.kg, r.waist]));
}

export async function del(db: D1Database, uid: number, day: string) {
  const r = await db.prepare("DELETE FROM weights WHERE user_id = ?1 AND day = ?2").bind(uid, day).run();
  return r.meta.changes;
}

export async function clear(db: D1Database, uid: number) {
  await db.prepare("DELETE FROM weights WHERE user_id = ?1").bind(uid).run();
}
