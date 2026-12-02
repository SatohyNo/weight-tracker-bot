import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { PAGE, userId } from "./app.ts";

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

test("inline page script is valid JavaScript", () => {
  new Function(PAGE.split("<script>")[1].split("</script>")[0]);
});
