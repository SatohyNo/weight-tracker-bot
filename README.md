# Weight tracker Telegram bot

A standalone Telegram bot for a body-weight diary: log weights, see weekly averages and pace,
get a chart and calorie advice for bulking, cutting or maintenance.
No AI services involved — a TypeScript Worker, a D1 database and a bot token from @BotFather.

> The bot's interface (buttons and replies) is in Russian.

## Features

- **Logging**: send `82.5` (today) or a list, one entry per line:
  ```
  20.10 83.1
  21.10 82,9
  2026-10-22 - 82.7 кг
  ```
  Waist is optional: `28.11 75.0 72.5см` (date, weight in kg, waist; the `см`/`cm` suffix is required).
  Re-entering a date without a waist keeps the stored one.
  Dates can be `25.10`, `25.10.2026` or `2026-10-22`. A repeated date overwrites the old entry;
  lines the bot can't parse are reported back.
- **Stats**: latest weight, 7-day average and the previous week's average, last week's pace,
  overall pace (linear trend over all data), total change, min and max.
- **Goal**: bulk (+0.25 kg/week), cut (−0.6 kg/week) or maintain (0).
- **Chart**: every weigh-in, the 7-day average line and a dashed line for the ideal pace of the goal.
  Buttons switch between 30 days, 90 days and all time.
- **Waist**: its own chart (the "📏 Талия" button under `/chart`), shown in stats, history and CSV.
- **Mini App**: the whole diary inside Telegram (the "Дневник" menu button or `/start`): add weight and waist,
  stats and calorie advice, interactive charts, history with edit/delete, goal, calories, CSV to the chat.
  The page is `public/app.html` (Chart.js from jsDelivr); data is read and changed only with a valid Telegram
  signature. Sending weights as chat messages and the commands still work.
- **Calorie advice**, based on the 3-week trend so a single "water" week doesn't throw it off:
  - cut, weight stalls or drops too slowly → eat less;
  - cut, losing faster than 1 kg/week → eat more;
  - bulk, weight stalls → eat more; gaining too fast → eat less;
  - maintenance, weight drifts → correct it.

  The step assumes 1 kg ≈ 7700 kcal, is rounded to 50 kcal and capped at 300 kcal at a time.
  Set your current intake with `/kcal 2500` and the bot names the new target number.
  Advice appears after 5 weigh-ins over 10+ days.
- **History**: last 20 entries with the change from the previous one, delete the last entry, CSV export.
- **Per-user memory**: every Telegram user has their own data in D1.

Commands: `/start`, `/help`, `/stats`, `/chart`, `/history`, `/advice`, `/goal`,
`/kcal 2500`, `/del 25.10`, `/export`, `/clear`.

## Running on Cloudflare Workers (free plan)

The bot is a Worker: Telegram sends every message to it (webhook), data lives in Cloudflare D1.
Needs Node 22.18+ (tests run `.ts` directly) and a free Cloudflare account.

1. Create a bot with [@BotFather](https://t.me/BotFather) (`/newbot`) and copy the token.
2. `npm install`, then `npx wrangler login`.
3. Create the database and put the printed `database_id` into `wrangler.toml`:
   ```sh
   npx wrangler d1 create weights
   npx wrangler d1 execute weights --remote --file=schema.sql
   ```
4. Set secrets (never commit them) and deploy:
   ```sh
   npx wrangler secret put BOT_TOKEN        # the BotFather token
   npx wrangler secret put WEBHOOK_SECRET   # any random string, e.g. `openssl rand -hex 24`
   npm run deploy                           # prints https://weight-tracker-bot.<you>.workers.dev
   ```
5. Point Telegram at the Worker and register the command menu (once):
   ```sh
   BOT_TOKEN=... WEBHOOK_SECRET=... WEBHOOK_URL=https://weight-tracker-bot.<you>.workers.dev npm run setup
   ```

Upgrading a database created before waist support (once, before deploying):
`npx wrangler d1 execute weights --remote --file=migrations/001_waist.sql`.

Local development: `printf 'BOT_TOKEN=...\nWEBHOOK_SECRET=...\n' > .dev.vars`,
`npx wrangler d1 execute weights --local --file=schema.sql`, `npm run dev`.

The chart is drawn by the free [quickchart.io](https://quickchart.io) service, so weight data of the
`/chart` command is sent to it.

## Settings

| What | Where |
|---|---|
| Time zone for "today" | `BOT_TZ` in `wrangler.toml`, default `Europe/Moscow` |
| Goal paces and tolerances | `GOALS` in `src/stats.ts` |
| Max calorie step, trend window, "too fast" threshold on a cut | `MAX_STEP`, `ADVICE_DAYS`, `CUT_TOO_FAST` in `src/stats.ts` |

## Files

- `src/index.ts` — Telegram side: webhook, menu, buttons, commands
- `src/stats.ts` — input parsing, averages, pace, advice
- `src/chart.ts` — the PNG charts (quickchart.io)
- `public/app.html` — the Mini App page
- `src/app.ts` — the Mini App API (signature check, actions)
- `src/db.ts` — D1 storage
- `schema.sql`, `wrangler.toml` — database schema and Worker config
- `old/` — the previous Python version (long polling + SQLite), kept for reference, not used by the Worker
