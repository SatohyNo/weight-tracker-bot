# Weight tracker bot — agent notes

Telegram bot on Cloudflare Workers (TypeScript, D1). Old Python version lives in `old/`.

## Команды
- Установка: `npm install`
- Локальный запуск: `npm run dev` (нужен `.dev.vars` с `BOT_TOKEN` и `WEBHOOK_SECRET`, локальная БД: `npx wrangler d1 execute weights --local --file=schema.sql`)
- Тесты: `npm test`
- Линтер / типы: `npm run lint`
- Деплой: `npm run deploy`
- Миграция старой БД под талию (один раз, перед деплоем): `npx wrangler d1 execute weights --remote --file=migrations/001_waist.sql`
- Регистрация вебхука и меню команд (один раз): `npm run setup` (env: `BOT_TOKEN`, `WEBHOOK_SECRET`, `WEBHOOK_URL`)
