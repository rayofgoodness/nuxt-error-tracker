# Потік: сповіщення в Telegram

Читай, коли змінюєш сповіщення про нові помилки.

Тригер: repeatable job `flush-unsent` у черзі `notifications`, розклад `TELEGRAM_FLUSH_CRON` (дефолт щохвилини), сідиться `TelegramScheduler` на старті. Код: `TelegramProcessor` (`src/telegram/telegram.processor.ts`), `TelegramService`.

Ingest нічого не надсилає сам. Нова група отримує `is_sended = false`, а flush раз на хвилину збирає такі групи з проєктів з увімкненим Telegram і надсилає їх.

```mermaid
flowchart TD
  CRON["flush-unsent (cron)"] --> CFG{"TELEGRAM_BOT_TOKEN задано?"}
  CFG -- "ні" --> N0["{ sent: 0 }"]
  CFG -- "так" --> SEL["SELECT errors JOIN projects<br/>is_sended = false, telegram_enabled, chat_id NOT NULL<br/>ORDER BY id LIMIT 50<br/>+ url останнього випадку"]
  SEL -- "порожньо" --> N0
  SEL --> LOOP["для кожної: formatNewError → sendMessage(chat_id)"]
  LOOP -- "ok" --> S["sentIds"]
  LOOP -- "збій" --> F["failed++ (лишається is_sended = false)"]
  S --> UPD["UPDATE errors SET is_sended = true WHERE id IN sentIds"]
  F --> NEXT["повтор у наступному flush"]
```

## Нотатки

- Сповіщення лише про **нові групи**. Повторні випадки старої групи не сповіщають. Алерту на сплеск немає.
- Невдале надсилання повторюється на кожному flush без ліміту спроб.
- Групи проєкту без Telegram лишаються з `is_sended = false`. Якщо ввімкнути Telegram пізніше, проєкт отримає весь цей беклог, по 50 груп за хвилину на всі проєкти разом.
- `POST /account/projects/:publicKey/telegram/test` перевіряє зв'язку з чатом без жодних груп.

## Пов'язане

- [ingest.md](ingest.md)
- Змінні — [../configuration.md](../configuration.md#змінні-середовища)
