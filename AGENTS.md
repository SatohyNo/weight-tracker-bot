# Weight tracker bot — agent notes

Telegram bot on Cloudflare Workers (TypeScript, D1). Old Python version is still in the root (`*.py`).

## Команды
- Установка: `npm install`
- Локальный запуск: `npm run dev` (нужен `.dev.vars` с `BOT_TOKEN` и `WEBHOOK_SECRET`, локальная БД: `npx wrangler d1 execute weights --local --file=schema.sql`)
- Тесты: `npm test`
- Линтер / типы: `npm run lint`
- Деплой: `npm run deploy`
- Регистрация вебхука и меню команд (один раз): `npm run setup` (env: `BOT_TOKEN`, `WEBHOOK_SECRET`, `WEBHOOK_URL`)
