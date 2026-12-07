# Воспроизведение EK3

Проверяемая область — один экземпляр Notes Service, один тестовый владелец, только синтетические записи и одноразовый токен. HTTP-клиент проверяет фиксированные маршруты на `127.0.0.1`. Для сборки Linux-образа и обновления баз сканеров необходим доступ к реестрам. Изолированному работающему сервису сеть не нужна.

## ZAP: пассивный DAST

```bash
bash security/run-zap.sh
```

Требуются Docker, Bash, Python 3 и OpenSSL; при сборке — доступ к реестрам. Скрипт собирает Linux/amd64, создаёт внутреннюю сеть без опубликованных портов и выполняет два независимых прохода через ZAP. В `.ek3-run/zap/` сохраняются `anon.json`, `auth.json`, логи, версии/ID образов, commit и SHA-256 результатов. Для повторного запуска используйте новый каталог: `bash security/run-zap.sh .ek3-run/zap-retest`.

Анонимный проход ожидает `401` для пяти закрытых операций; авторизованный — успешный CRUD, отказ при пустом заголовке заметки и `404` после удаления. Очередь пассивного анализа должна опустеть. Alerts необходимо разобрать в реестре. Активное сканирование и внешние адреса не используются. Аналогичный запуск предусмотрен в GitHub Actions.

## Версия и локальные тесты

Для исходной версии используйте тег `ek3`, для уточнённой — согласованный commit ветки `ek3-improved`. Сценарий ZAP доступен только в уточнённой версии. В чистом checkout выбранного кандидата выполните:

```bash
git log -1 --format=%H
node --version
pnpm --version
pnpm install --frozen-lockfile
pnpm typecheck
pnpm build
pnpm test
```

Используйте Node.js 22 и pnpm `10.0.0`, указанный в `package.json`. Ожидается код выхода `0` каждого шага. Тесты печатают результаты проверок авторизации, разграничения уровня хранилища, валидации, выдачи общего `500` при внутренней ошибке и безопасных заголовков. Первичный лог приведён в [E-01](evidence-index.md#первичные-результаты).

## Стенд HTTP

Токен в примере создаётся для нового пустого процесса. Запуск и проверка в Bash:

```bash
export NOTES_API_TOKEN="$(node -p 'crypto.randomUUID()')"
export NOTES_TEST_TOKEN="$NOTES_API_TOKEN" PORT=4317 NOTES_TEST_PORT=4317
export HOST=127.0.0.1 NOTES_TEST_STAND=local-process
node dist/src/main.js & server_pid=$!
trap 'kill "$server_pid" 2>/dev/null || true' EXIT
curl --silent --show-error --fail --retry 5 --retry-connrefused http://127.0.0.1:4317/health
pnpm test:http
```

Запуск в PowerShell:

```powershell
$env:NOTES_API_TOKEN = [guid]::NewGuid().ToString('N')
$env:NOTES_TEST_TOKEN = $env:NOTES_API_TOKEN
$env:PORT = $env:NOTES_TEST_PORT = '4317'
$env:HOST = '127.0.0.1'
$env:NOTES_TEST_STAND = 'local-process'
$server = Start-Process node -ArgumentList 'dist/src/main.js' -WindowStyle Hidden -PassThru
try {
    curl.exe --silent --show-error --fail --retry 5 --retry-connrefused http://127.0.0.1:4317/health
    pnpm.cmd test:http
} finally {
    if (!$server.HasExited) { Stop-Process -Id $server.Id }
    Remove-Item Env:NOTES_API_TOKEN, Env:NOTES_TEST_TOKEN
}
```

`GET /health` возвращает `200`. Без токена и с неверным токеном пять защищённых операций возвращают `401` и сохраняют состояние. CRUD с токеном, JSON-тип, `nosniff` и `no-store` проходят проверку. Пара синтетических тел 32768 и 32769 байт даёт `201` и `400` соответственно, повторное чтение списка подтверждает его неизменность после отказа. Скрипт удаляет созданные им записи. Первичные результаты — [E-02](evidence-index.md#первичные-результаты).

## Контейнер и анализ поставки

Проверенный профиль и команды контейнера заданы в [Dockerfile](../../Dockerfile) и [image workflow](../../.github/workflows/ek3-image.yml). Зафиксируйте хеш, ID образа и конфигурацию при каждом новом запуске. ID пересобранного образа может отличаться из-за метаданных слоёв. Исходный commit, базовые слои, архитектура и выходные отчёты должны относиться к одному прогону.

```bash
mkdir -p evidence
docker build --platform linux/amd64 --provenance=false \
  --build-arg VCS_REF="$(git rev-parse HEAD)" \
  --metadata-file evidence/image.build-metadata.json --tag notes-ek3:verify .
docker image inspect notes-ek3:verify --format '{{.Id}}' > evidence/image.id.txt
docker image inspect "$(cat evidence/image.id.txt)"
```

Для полной HTTP-проверки из Linux-контейнера выполните:

```bash
export NOTES_API_TOKEN="$(node -p 'crypto.randomUUID()')"
container_id=$(docker run -d --network none --read-only --cap-drop ALL \
  --security-opt no-new-privileges -e NOTES_API_TOKEN "$(cat evidence/image.id.txt)")
trap 'docker rm -f "$container_id" >/dev/null' EXIT
for attempt in $(seq 1 30); do
  if docker exec "$container_id" node -e 'fetch("http://127.0.0.1:4300/health").then(r => {if (!r.ok) process.exitCode = 1}).catch(() => {process.exitCode = 1})'; then break; fi
  sleep 0.2
done
docker exec -i -e NOTES_TEST_TOKEN="$NOTES_API_TOKEN" -e NOTES_TEST_STAND=container \
  "$container_id" node --input-type=module < test/http-contract.mjs
```

Ожидаются успешные утверждения HTTP-контракта. `docker image inspect` должен показать Linux/amd64, запуск с UID/GID `1000:1000`, ссылку на соответствующий commit в `org.opencontainers.image.revision` и отсутствие токена в конфигурации образа. Параметр `--network none` оставляет только loopback контейнера.

В [основном workflow](../../.github/workflows/ek3.yml) указаны версии и команды SAST, поиска секретов и SCA. В [image workflow](../../.github/workflows/ek3-image.yml) указаны команды Trivy для проверки образа и Syft для генерации CycloneDX с бинарником Node.js. При запуске GitHub Actions сохраняет первичные файлы с хешем запуска в названии артефакта. Сохранённые в этой версии результаты получены локально. Новая версия базы уязвимостей может изменить результаты. Для решения проверьте отчёты и версию базы, затем примените [условия допуска](release-decision.md#условия-допуска).
