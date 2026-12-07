# Notes Service — команда «Чемпионы»

HTTP API личных заметок: создание, чтение, изменение и удаление. Кандидат предназначен для одного доверенного оператора, изолированного стенда и синтетических данных. Данные хранятся в памяти.

Исходный снимок — тег `ek3`. В уточнённой версии добавлен пассивный DAST с ZAP и полный HTTP-контракт для образа в CI. Локальный ZAP: 15/15 проверок, 0 alerts. Все три CI-прогона успешны; прежние свидетельства сохранены.

## Материалы EK3

| Материал | Ссылка |
| --- | --- |
| Паспорт и концепция безопасности | [PROJECT.md](PROJECT.md#кандидат-ek3) |
| Сборка, запуск и проверки | [Воспроизведение](docs/ek3/reproduce.md) |
| Свидетельства | [Evidence Index](docs/ek3/evidence-index.md) |
| Триаж | [Реестр находок](docs/ek3/findings-register.md) |
| Допуск и остаточный риск | [Release Decision](docs/ek3/release-decision.md) |
| Личный вклад и ИИ | [CONTRIBUTIONS.md](CONTRIBUTIONS.md), [AI_USAGE.md](AI_USAGE.md) |
| Версия и сдача | [SUBMISSION.md](SUBMISSION.md) |

## Быстрый старт

Node.js 22, pnpm 10.0.0. Для проверки образа и ZAP — Docker.

```bash
pnpm install --frozen-lockfile
pnpm typecheck
pnpm build
pnpm test
```

Запуск локального сервиса (Bash):

```bash
export NOTES_API_TOKEN="$(node -p 'crypto.randomUUID()')"
pnpm start
```

В PowerShell: `$env:NOTES_API_TOKEN = [guid]::NewGuid().ToString('N')`, затем `pnpm start`.

`GET /health` доступен без токена; `/notes` и `/notes/:id` требуют bearer-токен. Полный HTTP-контракт и ZAP — по [инструкции](docs/ek3/reproduce.md).
