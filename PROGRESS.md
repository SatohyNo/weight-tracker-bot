# Progress

## TODO
- [x] Port stats (parsing, averages, advice) to TypeScript + tests
- [x] D1 storage (schema, db layer)
- [x] Webhook Worker with all commands and buttons
- [x] Chart via quickchart.io
- [x] README / AGENTS.md for Workers
- [x] Deploy: D1 `weights` with remote schema, secrets, `npm run deploy`, `npm run setup`
- [ ] Check replies in Telegram end to end
- [x] Waist measurements: input, stats, history, CSV, PNG chart
- [x] Interactive charts as a Telegram Mini App
- [x] Apply `migrations/001_waist.sql` remotely and deploy
- [ ] Check the Mini App on a phone
- [x] Move the whole UI into the Mini App, drop the reply keyboard
- [x] Move the old Python files to `old/` (no data migration needed)

## Log
- 2026-12-02: rewrote the bot for Cloudflare Workers on branch `cloudflare-workers`.
  Smoke-tested locally through `wrangler dev` with a local D1 (fake token, so Telegram replies were not delivered).
- 2026-12-02: moved the Python version to `old/`; deployed to https://weight-tracker-bot.weight-tracker-bot.workers.dev
  (bot @WeightTodayBot). First deploy registered the workers.dev subdomain; TLS took a few minutes to start working.
- 2026-12-02: added waist (`28.11 75.0 72.5см`) and the Mini App. Summary after 10+ commits on the branch:
  - Problem: `/chart` was quadratic on long histories (found in review) -> sliding-window mean, because the free plan has 10 ms CPU.
  - Problem: a slow reply could make Telegram resend updates -> answer 200 at once, work in `waitUntil`.
  - Problem: the new workers.dev subdomain failed TLS for a few minutes after the first deploy -> waited for the certificate.
  - Problem: `28.11 72.5см` (no weight) would parse as a weight of 28.11 kg -> such lines are rejected.
  - Problem: `INSERT OR REPLACE` would erase a stored waist on re-entry -> upsert with `COALESCE`.
- 2026-12-02: waist migration applied to the live D1 (163 rows before and after) and deployed.
- 2026-12-02: the diary now lives in the Mini App (`public/app.html`, `/api/data`, `/api/action`).
  Checked locally in headless Chrome against `wrangler dev` with a locally signed initData.
- 2026-12-02: deployed the Mini App version (178 rows in D1 before and after), menu button "Дневник" set.
  Summary at the 20th commit of the branch:
  - Done: the whole diary moved into the Mini App, the reply keyboard is gone, chat input and commands remain.
  - Problem: the date field kept an edited old date, so the next save could go there -> reset to today after saving.
  - Problem: the last two date labels overlapped on the chart -> evenly spaced whole-day ticks.
  - Problem: "72.5см" typed into the waist field became "72.5смсм" (review) -> strip the suffix before sending.
  - Problem: a local check was cut off mid-run by a session restart -> checked for leftover processes, ran it again.
  - Known limits: a waist can't be cleared from a record (delete and add again); changing the date while editing
    creates a new record.
