// Weight math: input parsing, averages, rates, calorie advice. No Telegram here.
// Dates are ISO strings ("2026-10-25"): they sort and compare as text.
export type Entry = [day: string, kg: number, waist?: number]; // waist in cm

const KCAL_PER_KG = 7700; // ~energy in 1 kg of body tissue
export const GOALS: Record<string, [string, number, number]> = {
  // key: [title, target kg/week, tolerance kg/week]
  gain: ["Набор", 0.25, 0.1],
  cut: ["Сушка", -0.6, 0.15],
  maintain: ["Поддержка", 0, 0.2],
};
const MIN_W = 25, MAX_W = 350;
const MIN_WAIST = 40, MAX_WAIST = 200;
const MAX_STEP = 300; // max calorie change recommended at once, kcal/day
const CUT_TOO_FAST = -1.0; // kg/week; faster than this on a cut is a problem
export const ADVICE_DAYS = 21; // advice is based on the trend over this many days

const LINE = new RegExp(
  String.raw`^\s*(?:(?<date>\d{1,4}[./-]\d{1,2}(?:[./-]\d{2,4})?)(?:\s*[-–—:,;]\s*|\s+))?` +
    String.raw`(?<w>\d{2,3}(?:[.,]\d{1,2})?)(?:\s*(?:кг|kg))?` +
    String.raw`(?:(?:\s*[,;/]\s*|\s+)(?<waist>\d{2,3}(?:[.,]\d{1,2})?)\s*(?:см|cm))?\s*$`,
  "i",
);

const DAY = 864e5;
const ms = (iso: string) => Date.parse(iso + "T00:00:00Z");
export const addDays = (iso: string, n: number) => new Date(ms(iso) + n * DAY).toISOString().slice(0, 10);
export const diffDays = (a: string, b: string) => Math.round((ms(a) - ms(b)) / DAY);

/** ISO date from parts; throws on impossible dates like 31.02. */
function mk(y: number, m: number, d: number) {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) throw new Error("bad date");
  return dt.toISOString().slice(0, 10);
}

export function parseDate(s: string, today: string) {
  if (!/^\d{1,4}[./-]\d{1,2}(?:[./-]\d{2,4})?$/.test(s)) throw new Error("bad date");
  const p = s.split(/[./-]/).map(Number);
  if (p.length === 3 && p[0] > 31) return mk(p[0], p[1], p[2]); // 2026-10-25
  if (p.length === 3) return mk(p[2] + (p[2] < 100 ? 2000 : 0), p[1], p[0]); // 25.10.2026 / 25.10.26
  // 25.10: this year, or last year if it would be in the future
  let y = +today.slice(0, 4);
  if (mk(y, p[1], p[0]) > addDays(today, 31)) y--; // December entries typed in January
  return mk(y, p[1], p[0]);
}

/** Lines like "82.5", "25.10 82,5", "28.11 75.0 72.5см" -> [good entries, bad lines]. */
export function parseEntries(text: string, today: string): [Entry[], string[]] {
  const good: Entry[] = [], bad: string[] = [];
  for (const line of text.trim().split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const m = LINE.exec(line);
      if (!m) throw new Error("no match");
      const d = m.groups!.date ? parseDate(m.groups!.date, today) : today;
      const num = (s: string) => parseFloat(s.replace(",", "."));
      const w = num(m.groups!.w);
      if (w < MIN_W || w > MAX_W || d > today) throw new Error("out of range");
      if (!m.groups!.waist) {
        good.push([d, w]);
        continue;
      }
      // "28.11 72.5см" is a date + waist without weight, not a weight of 28.11 kg
      if (!m.groups!.date && /^(2[5-9]|3[01])\.(0?[1-9]|1[0-2])$/.test(m.groups!.w)) throw new Error("no weight");
      const waist = num(m.groups!.waist);
      if (waist < MIN_WAIST || waist > MAX_WAIST) throw new Error("waist out of range");
      good.push([d, w, waist]);
    } catch {
      bad.push(line.trim());
    }
  }
  return [good, bad];
}

/** Only the entries with a waist measurement, as [day, cm]. */
export const waists = (entries: Entry[]): Entry[] =>
  entries.flatMap(([d, , waist]): Entry[] => (waist === undefined ? [] : [[d, waist]]));

/** Mean weight for dates in (start, end]. */
export function avg(entries: Entry[], start: string, end: string) {
  const ws = entries.filter(([d]) => d > start && d <= end).map(([, w]) => w);
  return ws.length ? ws.reduce((a, b) => a + b) / ws.length : null;
}

/** Least-squares trend, kg/week (null if not enough spread). */
export function slopePerWeek(entries: Entry[]) {
  if (entries.length < 2) return null;
  const xs = entries.map(([d]) => diffDays(d, entries[0][0]));
  const ys = entries.map(([, w]) => w);
  const mx = xs.reduce((a, b) => a + b) / xs.length, my = ys.reduce((a, b) => a + b) / ys.length;
  const sxx = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  if (sxx === 0) return null;
  return (xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / sxx) * 7;
}

/** For each entry: mean of the entries within the previous `days` days. */
export function rolling(entries: Entry[], days = 7): [string, number][] {
  let lo = 0, sum = 0; // sliding window over sorted entries: O(n), the free plan has 10 ms CPU
  return entries.map(([d, w], i) => {
    sum += w;
    while (entries[lo][0] <= addDays(d, -days)) sum -= entries[lo++][1];
    return [d, sum / (i - lo + 1)];
  });
}

/** Everything the stats screen and the advice need. Entries are sorted by date. */
export function summary(entries: Entry[]) {
  const last = entries[entries.length - 1][0];
  const week = avg(entries, addDays(last, -7), last);
  const prev = avg(entries, addDays(last, -14), addDays(last, -7));
  const recent = entries.filter(([d]) => d > addDays(last, -14));
  const trend = entries.filter(([d]) => d > addDays(last, -ADVICE_DAYS));
  const byKg = [...entries].sort((a, b) => a[1] - b[1]);
  return {
    count: entries.length,
    first: entries[0],
    last: entries[entries.length - 1],
    span: diffDays(last, entries[0][0]),
    weekAvg: week,
    prevAvg: prev,
    // week-over-week change of averages; fall back to the 14-day trend
    rateRecent: prev !== null ? week! - prev : slopePerWeek(recent),
    rateTotal: slopePerWeek(entries),
    // smoother pace for advice: one noisy week shouldn't change the calories
    rateTrend: slopePerWeek(trend),
    totalChange: entries[entries.length - 1][1] - entries[0][1],
    min: byKg[0],
    max: byKg[byKg.length - 1],
  };
}
export type Summary = ReturnType<typeof summary>;

/** Today's ISO date in the given time zone. */
export function todayIn(timeZone: string, now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(now).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

/** "+0.25" / "-0.60" like Python's {x:+.2f}. */
export const sgn = (x: number, n: number) => (x < 0 ? "-" : "+") + Math.abs(x).toFixed(n);

const round50 = (x: number) => Math.round(x / 50) * 50;

/** [status emoji, text]: whether to change calories and by how much. */
export function advice(goal: string, s: Summary, kcal: number | null,
  askKcal = "Укажи текущие калории командой /kcal 2500 — буду считать точные цифры."): [string, string] {
  const [title, target, tol] = GOALS[goal];
  const rate = s.rateTrend;
  if (s.span < 10 || s.count < 5 || rate === null) {
    return ["⏳", "Пока мало данных для совета. Нужно хотя бы 5 взвешиваний за 10+ дней — " +
      "лучше взвешиваться каждый день утром натощак."];
  }

  const diff = rate - target;
  // how much the daily intake differs from what the target pace needs
  const gap = (-diff * KCAL_PER_KG) / 7;
  let step = Math.max(-MAX_STEP, Math.min(MAX_STEP, round50(gap)));
  if (Math.abs(step) < 100) step = gap > 0 ? 100 : -100;

  const pace = `Темп за ${ADVICE_DAYS / 7} нед. (по тренду): ${sgn(rate, 2)} кг/нед, ` +
    `цель (${title.toLowerCase()}): ${sgn(target, 2)} кг/нед.`;
  const next = kcal ? `\nНовая цель: ~${kcal + step} ккал/день (сейчас ${kcal}).` : "";
  const hint = kcal ? "" : `\n\n${askKcal}`;

  if (Math.abs(diff) <= tol) return ["✅", `${pace}\nВсё идёт по плану — калории не меняй.${hint}`];

  let text: string;
  if (goal === "cut") {
    if (rate > target) { // losing too slowly / weight stands
      const why = Math.abs(rate) < 0.15 ? "Вес стоит." : "Вес уходит медленнее цели.";
      text = `${why} Снизь калорийность на ~${-step} ккал/день ` +
        "(или добавь активность: ~8–10 тыс. шагов в день).";
    } else if (rate >= CUT_TOO_FAST) {
      return ["✅", `${pace}\nЧуть быстрее цели, но в пределах нормы — калории можно не менять. ` +
        `Если тяжело или падают силовые — добавь ~100–150 ккал/день.${hint}`];
    } else {
      text = "Слишком быстрое снижение — риск потери мышц и срыва. " +
        `Подними калорийность на ~${step} ккал/день, держи белок 1.8–2.2 г/кг.`;
    }
  } else if (goal === "gain") {
    if (rate < target) {
      const why = Math.abs(rate) < 0.1 ? "Вес стоит." : rate < 0 ? "Вес снижается." : "Набор медленнее цели.";
      text = `${why} Повысь калорийность на ~${step} ккал/день (проще всего — углеводы).`;
    } else {
      text = `Набор быстрее цели — лишнее пойдёт в жир. Снизь калорийность на ~${-step} ккал/день.`;
    }
  } else {
    text = `Вес ${rate > 0 ? "растёт" : "снижается"}. ${step < 0 ? "Снизь" : "Подними"} ` +
      `калорийность на ~${Math.abs(step)} ккал/день, чтобы удержать вес.`;
  }

  const note = "\nПосле изменения подожди 1–2 недели и оцени снова: " +
    "вес колеблется от воды, соли и углеводов.";
  return ["⚠️", `${pace}\n${text}${next}${note}${hint}`];
}
