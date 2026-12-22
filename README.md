# PromoAI

AI-маркетинг для малого бизнеса: помощник, объявления, контент, план публикаций, аналитика, клиенты, профиль бизнеса и подписка.

- План и архитектура: [docs/TECHNICAL_PLAN.md](docs/TECHNICAL_PLAN.md)
- Что реализовано и отличия от плана: [docs/DECISIONS.md](docs/DECISIONS.md)

## Структура

```
packages/shared   общие типы, схемы проверки, тарифы, расчёт метрик
apps/api          сервер Fastify + Drizzle + Postgres (PGlite для разработки)
apps/mobile       приложение Expo (iOS, Android, веб)
docs              план, решения, скриншоты
```

## Быстрый старт

Нужны Node.js 22+ и npm.

```bash
npm install
cp apps/api/.env.example apps/api/.env
```

Для локального просмотра без ключей AI:

```bash
cd apps/api
JWT_SECRET=dev-secret-change-me-please-123 AI_PROVIDER=mock BILLING_MODE=dev npm run dev
```

Сервер запустится на `http://localhost:3001`. База создастся сама в `apps/api/.data/pglite`.

Мобильное приложение:

```bash
cd apps/mobile
cp .env.example .env        # EXPO_PUBLIC_API_URL: адрес API; для устройства укажите LAN-IP или публичный URL
npm run web                 # веб-версия
npm run ios                 # iOS-симулятор
npm run android             # Android-эмулятор
```

Собрать веб-версию и отдавать её с API по одному адресу:

```bash
cd apps/mobile && EXPO_PUBLIC_API_URL= npx expo export -p web
cd ../api && WEB_DIR=../mobile/dist npm run dev
```

## Проверки

```bash
npm run typecheck      # типы всех пакетов
npm run test:api       # тесты API: авторизация, изоляция, лимиты, подписка, ошибки AI
npm run verify:ai -w @promoai/api   # живая проверка на запущенном сервере с реальными ключами: текст, картинка, помощник и рост счётчиков в биллинге
```

## AI-провайдеры

Задайте в Secrets проекта (Freebuff кладёт их в `.env.local`, сервер читает его при старте) или в окружении сервера:

- `BASETEN_API_KEY` — тексты, чат, планы, разборы; `BASETEN_MODEL_ID` необязателен (по умолчанию берётся первая модель из `GET /v1/models`);
- `WAVESPEED_API_KEY` — картинки для объявлений; `WAVESPEED_MODEL` по умолчанию `bytedance/seedream-v5.0-flash` (хорошо рисует надписи на вывесках), `WAVESPEED_EDIT_MODEL` по умолчанию `bytedance/seedream-v5.0-flash/edit` (переделывает реальные фото);
- `GOOGLE_MAPS_API_KEY` — ключ Google Maps Places API (New). Если он задан, сервер ищет бизнес по названию и городу из профиля, берёт его реальные фото из Google Maps и строит картинку объявления по ним. Без ключа картинка рисуется с нуля.

При старте сервер проверяет ключи без расхода токенов и картинок: Baseten — `GET /v1/models`, WaveSpeedAI — `GET /api/v3/balance`. Итог пишется в лог и отдаётся в `GET /health`:

```json
{
  "ok": true,
  "ai": "baseten",
  "aiReady": true,
  "providers": {
    "baseten": { "configured": true, "keyAccepted": true, "model": "..." },
    "wavespeed": { "configured": true, "keyAccepted": true, "model": "bytedance/seedream-v5.0-flash" }
  },
  "checkedAt": "..."
}
```

`configured` — ключ есть в окружении; `keyAccepted`: `true` — провайдер принял ключ, `false` — отклонил, `null` — проверить не удалось. Значения ключей в ответ не попадают. Без ключей модули возвращают ошибку `AI_NOT_CONFIGURED` с понятным текстом и не тратят лимит.

## Продакшен

- `NODE_ENV=production`, `JWT_SECRET` (длинная случайная строка), `DATABASE_URL` на PostgreSQL, `BILLING_MODE=store`.
- `AI_PROVIDER=auto` или `baseten`; `AI_PROVIDER=mock` в продакшене запрещён.
- Вебхук RevenueCat: `POST /billing/webhook`, заголовок `Authorization: Bearer <REVENUECAT_WEBHOOK_SECRET>`.
- Для включения RLS подключитесь ролью без прав владельца таблиц (см. `docs/DECISIONS.md`).
