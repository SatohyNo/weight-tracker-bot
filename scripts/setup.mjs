// One-time setup after deploy: node scripts/setup.mjs  (env: BOT_TOKEN, WEBHOOK_URL, WEBHOOK_SECRET)
const { BOT_TOKEN, WEBHOOK_URL, WEBHOOK_SECRET } = process.env;
if (!BOT_TOKEN || !WEBHOOK_URL || !WEBHOOK_SECRET) throw new Error("Set BOT_TOKEN, WEBHOOK_URL, WEBHOOK_SECRET");

const commands = [
  ["stats", "Статистика"], ["chart", "График веса"], ["advice", "Совет по калориям"],
  ["history", "История записей"], ["goal", "Цель: набор / сушка / поддержка"],
  ["kcal", "Указать текущие калории: /kcal 2500"], ["export", "Выгрузить в CSV"], ["help", "Как вносить вес"],
].map(([command, description]) => ({ command, description }));

async function call(method, body) {
  const r = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  const j = await r.json();
  console.log(method, j.ok ? "ok" : `FAILED: ${j.description}`);
  if (!j.ok) process.exitCode = 1;
}

await call("setWebhook", { url: WEBHOOK_URL, secret_token: WEBHOOK_SECRET, allowed_updates: ["message", "callback_query"] });
await call("setMyCommands", { commands });
// the button next to the message field opens the Mini App
await call("setChatMenuButton", { menu_button: { type: "web_app", text: "Дневник", web_app: { url: new URL("/app", WEBHOOK_URL).href } } });
