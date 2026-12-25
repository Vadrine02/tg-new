# 🎄 Новорічний лічильник чарок

## Налаштування
1. Створіть бота в @BotFather і скопіюйте токен.
2. `cp backend/.env.example backend/.env`, впишіть `BOT_TOKEN` і `WEBAPP_URL` (URL фронтенду, обов'язково HTTPS).

## Локально в браузері
Поставте в `.env` `DEV_MODE=1`, а `BOT_TOKEN` залиште порожнім.

    # термінал 1
    cd backend
    python -m venv .venv && source .venv/bin/activate
    pip install -r requirements.txt
    uvicorn main:app --reload

    # термінал 2
    cd frontend
    npm install && npm run dev

Відкрийте http://localhost:5173

## Локально в Telegram
1. `npm run build` у `frontend/`.
2. Запустіть `uvicorn main:app` (бекенд віддає і зібраний фронтенд).
3. В іншому терміналі: `cloudflared tunnel --url http://localhost:8000`.
4. HTTPS-адресу впишіть у `WEBAPP_URL`, поставте `DEV_MODE=0`, додайте `BOT_TOKEN` і перезапустіть.

## Деплой на Render (один Web Service)
- Build: `pip install -r backend/requirements.txt && npm --prefix frontend install && npm --prefix frontend run build`
- Start: `uvicorn main:app --app-dir backend --host 0.0.0.0 --port $PORT`
- Змінні: `BOT_TOKEN`, `WEBAPP_URL`, `DATABASE_URL`, `DEV_MODE=0`

Важливо:
- Диск безкоштовного Render тимчасовий: SQLite зникне після перезапуску. Вкажіть у `DATABASE_URL` адресу PostgreSQL.
- Безкоштовний сервіс засинає без запитів, і бот тоді не відповідає. На свято візьміть платний тариф.
- Запускайте лише один процес, інакше кілька копій бота конфліктуватимуть.

## Столи та ролі
Створіть стіл і надішліть запрошення (діє 24 години, до 20 людей). Керує запрошеннями та ролями лише власник. Коли власник забирає права, старі посилання відкликаються.

Локальний тест двох людей (`DEV_MODE=1`, тільки на своєму комп’ютері): `http://localhost:5173/?user=1` і `?user=2`.

Оновлення з першої версії: старі лічильники не переносяться, бо тепер вони в новій таблиці `counters`.
