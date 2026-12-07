# Сдача EK3 — команда «Чемпионы»

Представляем Notes Service. Версию для оценивания фиксирует тег [`ek3`](https://github.com/ShkundinG/HW1_RBPO/tree/ek3) в [репозитории команды](https://github.com/ShkundinG/HW1_RBPO). Комплект открывается с [README.md](README.md), а происхождение сборки и проверок описано в [индексе свидетельств](docs/ek3/evidence-index.md).

```bash
git status --short
git log -1 --format=%H ek3
git show-ref --verify refs/tags/ek3
```

Для сдачи передайте ссылку на репозиторий и тег `ek3` либо полный хеш из `git log`. Канал и срок определяет преподаватель. Регламент требует предварительную сдачу за 48 часов до защиты.

На очной защите выбранную преподавателем проверку можно повторить по [инструкции](docs/ek3/reproduce.md). Для двухминутного фрагмента подходят `pnpm test:http` с объяснением пары 32768/32769 байт либо `pnpm test` с объяснением границы между HTTP и хранилищем. Каждому участнику нужны свои проверяемые основания вклада.

## Сдача EK1 (история)

Этот файл фиксирует порядок сдачи EK1. Он относится к процессу проверки проекта, а не к модели угроз Notes Service.

## Репозиторий

URL:

```text
https://github.com/SST070/HW1_RBPO
```

## Оцениваемая версия

Перед финальной сдачей нужно передать преподавателю:

- URL репозитория;
- commit hash оцениваемой версии или tag `ek1`.

Финальная версия должна быть зафиксирована так:

```bash
git status --short
git rev-parse HEAD
git tag ek1
git push origin main
git push origin ek1
```

Tag `ek1` создаётся только после финальной проверки проекта.
После передачи версии преподавателю tag не передвигается без согласования.

## Проверки перед отправкой

```bash
pnpm test
pnpm typecheck
pnpm build
git status --short
```

Ожидаемый результат:

- тесты проходят;
- TypeScript typecheck проходит;
- сборка проходит;
- рабочее дерево чистое;
- `ek1` указывает на финальный commit, если в качестве версии передается tag.

## Что передать преподавателю

```text
Repository: https://github.com/SST070/HW1_RBPO
Version: tag ek1
Commit: resolve by `git rev-parse ek1` after creating the final tag
```
