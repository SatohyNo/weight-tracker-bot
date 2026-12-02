# Progress

## TODO
- [x] Port stats (parsing, averages, advice) to TypeScript + tests
- [x] D1 storage (schema, db layer)
- [x] Webhook Worker with all commands and buttons
- [x] Chart via quickchart.io
- [x] README / AGENTS.md for Workers
- [x] Deploy: D1 `weights` with remote schema, secrets, `npm run deploy`, `npm run setup`
- [ ] Check replies in Telegram end to end
- [x] Move the old Python files to `old/` (no data migration needed)

## Log
- 2026-12-02: rewrote the bot for Cloudflare Workers on branch `cloudflare-workers`.
  Smoke-tested locally through `wrangler dev` with a local D1 (fake token, so Telegram replies were not delivered).
- 2026-12-02: moved the Python version to `old/`; deployed to https://weight-tracker-bot.weight-tracker-bot.workers.dev
  (bot @WeightTodayBot). First deploy registered the workers.dev subdomain; TLS took a few minutes to start working.
