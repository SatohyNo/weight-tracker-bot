import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { api, userId } from "./app.ts";

const TOKEN = "123:test", now = 1_800_000_000;

function sign(fields: Record<string, string>) {
  const check = Object.entries(fields).map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const secret = createHmac("sha256", "WebAppData").update(TOKEN).digest();
  return new URLSearchParams({ ...fields, hash: createHmac("sha256", secret).update(check).digest("hex") }).toString();
}

test("userId accepts only fresh data signed with the bot token", async () => {
  const good = sign({ auth_date: String(now - 60), user: '{"id":7}', query_id: "q" });
  assert.equal(await userId(good, TOKEN, now), 7);
  assert.equal(await userId(good.replace("%3A7", "%3A8"), TOKEN, now), null); // tampered user
  assert.equal(await userId(good, "999:other", now), null);
  assert.equal(await userId(sign({ auth_date: String(now - 90000), user: '{"id":7}' }), TOKEN, now), null);
  assert.equal(await userId("", TOKEN, now), null);
});

test("api rejects unsigned requests and invalid actions without touching data", async () => {
  const env = { BOT_TOKEN: TOKEN, BOT_TZ: "UTC", DB: null as never }; // any DB access would throw
  const call = (init: string, body: object) => api(
    new Request("https://x/api/action", { method: "POST", headers: { "x-init-data": init }, body: JSON.stringify(body) }),
    env, async () => false);
  assert.equal((await call("", { type: "clear" })).status, 401);
  const ok = sign({ auth_date: String(Math.floor(Date.now() / 1000)), user: '{"id":7}' });
  for (const bad of [{ type: "nope" }, { type: "goal", goal: "toString" }, { type: "kcal", kcal: "2500" },
    { type: "delete", day: "1" }, { type: "save", text: 5 }, { type: "export" }]) {
    assert.equal((await call(ok, bad)).status, 400, JSON.stringify(bad));
  }
});

test("page script is valid JavaScript", () => {
  const html = readFileSync(new URL("../public/app.html", import.meta.url), "utf8");
  new Function(html.split("<script>")[1].split("</script>")[0]);
});
