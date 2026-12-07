#!/usr/bin/env bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
ROOT="$PWD"
OUT="${1:-$ROOT/.ek3-run/zap}"
mkdir -p "$OUT"
OUT="$(cd "$OUT" && pwd)"
if [[ -n "$(ls -A "$OUT")" ]]; then echo 'Use a new empty output directory' >&2; exit 1; fi
RUN_ID="$(date -u +%Y%m%d%H%M%S)-$$"
NET="ek3-zap-$RUN_ID"
APP="ek3-app-$RUN_ID"
ZAP="ek3-zap-$RUN_ID"
IMAGE="notes-ek3:zap-$RUN_ID"
ZAP_IMAGE="${ZAP_IMAGE:-ghcr.io/zaproxy/zaproxy:stable}"
TOKEN="$(openssl rand -hex 32)"
cleanup() { docker rm -f "$ZAP" "$APP" >/dev/null 2>&1 || true; docker network rm "$NET" >/dev/null 2>&1 || true; }
trap cleanup EXIT
# Pull/build before creating the offline test network.
docker pull --platform linux/amd64 "$ZAP_IMAGE"
ZAP_ID="$(docker image inspect "$ZAP_IMAGE" --format '{{.Id}}')"
docker build --platform linux/amd64 --provenance=false --build-arg VCS_REF="$(git rev-parse HEAD)" --tag "$IMAGE" .
APP_ID="$(docker image inspect "$IMAGE" --format '{{.Id}}')"
{
  printf 'started_utc=%s\ncommit=%s\napp_image=%s\nzap_image=%s\n' "$(date -u +%FT%TZ)" "$(git rev-parse HEAD)" "$APP_ID" "$ZAP_ID"
  printf 'git_status_begin\n'; git status --short; printf 'git_status_end\n'
  docker image inspect "$ZAP_ID" --format 'zap_repo_digests={{json .RepoDigests}}'
  docker image inspect "$APP_ID" --format 'app_platform={{.Os}}/{{.Architecture}}'
} > "$OUT/run-info.txt"
docker network create --internal "$NET" >/dev/null
docker run -d --name "$APP" --network "$NET" --network-alias notes-app --read-only --cap-drop ALL --security-opt no-new-privileges -e NOTES_API_TOKEN="$TOKEN" "$APP_ID" >/dev/null
for attempt in $(seq 1 30); do
  if docker exec "$APP" node -e 'fetch("http://127.0.0.1:4300/health").then(r=>{if(!r.ok)process.exitCode=1}).catch(()=>process.exitCode=1)'; then break; fi
  sleep 1
done
docker exec "$APP" node -e 'fetch("http://127.0.0.1:4300/health").then(r=>{if(!r.ok)process.exitCode=1}).catch(()=>process.exitCode=1)'
# Independent sessions prevent anonymous and authenticated results from mixing.
# ZAP API listens only inside its container; neither service publishes ports.
for MODE in anon auth; do
  docker run -d --name "$ZAP" --network "$NET" --platform linux/amd64 "$ZAP_ID" zap.sh -daemon -host 127.0.0.1 -port 8090 -config api.disablekey=true >/dev/null
  docker cp security/zap_probe.py "$ZAP:/tmp/ek3-zap-probe.py"
  docker exec -e NOTES_TEST_TOKEN="$TOKEN" "$ZAP" python3 /tmp/ek3-zap-probe.py "$MODE" "/tmp/$MODE.json" | tee "$OUT/$MODE.log"
  docker cp "$ZAP:/tmp/$MODE.json" "$OUT/$MODE.json"
  docker rm -f "$ZAP" >/dev/null
done
python3 - "$OUT" <<'PY'
import hashlib, pathlib, sys
root = pathlib.Path(sys.argv[1])
with (root/'run-info.txt').open('a') as f:
    for name in ('anon.json','auth.json','anon.log','auth.log'):
        f.write(f'sha256 {hashlib.sha256((root/name).read_bytes()).hexdigest()} {name}\n')
    f.write('status=completed; alerts still require human triage\n')
PY
printf 'Reports: %s\n' "$OUT"
