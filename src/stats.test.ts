import assert from "node:assert/strict";
import { test } from "node:test";
import * as s from "./stats.ts";

const today = "2026-11-02";

test("parseEntries: formats, bad lines, future dates", () => {
  const [good, bad] = s.parseEntries("82,5\n25.10 82.4 кг\n2026-10-22 - 82.7\n31.02 80\n10 kg\nabc\n03.11 80", today);
  assert.deepEqual(good, [["2026-11-02", 82.5], ["2026-10-25", 82.4], ["2026-10-22", 82.7]]);
  assert.deepEqual(bad, ["31.02 80", "10 kg", "abc", "03.11 80"]);
});

test("parseDate: December entry typed in January belongs to last year", () => {
  assert.equal(s.parseDate("25.12", "2027-01-05"), "2026-12-25");
  assert.equal(s.parseDate("25.10.26", today), "2026-10-25");
});

test("summary: pace and averages", () => {
  const es: s.Entry[] = Array.from({ length: 22 }, (_, i) => [s.addDays("2026-10-01", i), 80 - i * 0.1]);
  const sm = s.summary(es);
  assert.equal(sm.span, 21);
  assert.ok(Math.abs(sm.rateTotal! + 0.7) < 1e-9);
  assert.equal(s.sgn(sm.rateTotal!, 2), "-0.70");
});

test("advice: on a cut, losing too slowly says eat less; too little data waits", () => {
  const es: s.Entry[] = Array.from({ length: 22 }, (_, i) => [s.addDays("2026-10-01", i), 80 - i * 0.02]);
  const [icon, text] = s.advice("cut", s.summary(es), 2500);
  assert.equal(icon, "⚠️");
  assert.match(text, /Снизь калорийность/);
  assert.match(text, /Новая цель: ~2\d{3}/);
  assert.equal(s.advice("cut", s.summary(es.slice(0, 3)), null)[0], "⏳");
});

test("rolling matches the plain window average", () => {
  const es: s.Entry[] = [["2026-10-01", 80], ["2026-10-02", 81], ["2026-10-09", 79], ["2026-10-20", 78]];
  assert.deepEqual(s.rolling(es), es.map(([d]) => [d, s.avg(es, s.addDays(d, -7), d)]));
});

test("parseDate rejects junk", () => {
  for (const bad of ["25.10.", "25.10.2026.7", "1e1.10", "31.02"]) assert.throws(() => s.parseDate(bad, today));
});

test("parseEntries: optional waist", () => {
  const [good, bad] = s.parseEntries("28.10 75.0 72.5см\n75,2 кг, 73 см\n28.10 72.5см\n28.11 72.5см\n75 20см\n75 72", today);
  assert.deepEqual(good, [["2026-10-28", 75, 72.5], ["2026-11-02", 75.2, 73]]);
  assert.deepEqual(bad, ["28.10 72.5см", "28.11 72.5см", "75 20см", "75 72"]);
  const lines = ["25.1 72.5см", "28.9 72.5см", "28.10.2026 72.5см", "28.10.2026"];
  assert.deepEqual(s.parseEntries(lines.join("\n"), today), [[], lines]);
});
