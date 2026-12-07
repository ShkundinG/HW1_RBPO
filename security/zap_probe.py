#!/usr/bin/env python3
"""Run fixed HTTP requests through a local ZAP proxy; save only safe evidence."""
import argparse
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

os.environ.pop('NO_PROXY', None)
os.environ.pop('no_proxy', None)
API = 'http://127.0.0.1:8090'
TARGET = 'http://notes-app:4300'
DIRECT = urllib.request.build_opener(urllib.request.ProxyHandler({}))
# Explicit proxy: avoid relying on inherited proxy environment or NO_PROXY.
PROXY = urllib.request.build_opener(urllib.request.ProxyHandler({'http': API}))


def api(path, **params):
    url = API + '/JSON/' + path + '/?' + urllib.parse.urlencode(params)
    with DIRECT.open(url, timeout=10) as response:
        return json.load(response)


def wait_ready():
    for _ in range(90):
        try:
            return api('core/view/version')['version']
        except (OSError, ValueError, KeyError):
            time.sleep(2)
    raise RuntimeError('ZAP API not ready')


def request(method, path, expected, token=None, body=None):
    headers = {'Accept': 'application/json'}
    data = None
    if token:
        headers['Authorization'] = 'Bearer ' + token
    if body is not None:
        data = json.dumps(body).encode()
        headers['Content-Type'] = 'application/json'
    req = urllib.request.Request(TARGET + path, data=data, headers=headers, method=method)
    try:
        response = PROXY.open(req, timeout=20)
    except urllib.error.HTTPError as error:
        response = error
    with response:
        status = response.code
        raw = response.read()
        result = {'method': method, 'path': path, 'status': status,
                  'expected': expected, 'authenticated': token is not None,
                  'nosniff': response.headers.get('X-Content-Type-Options'),
                  'cache_control': response.headers.get('Cache-Control')}
    if status != expected:
        raise AssertionError(f'{method} {path}: expected {expected}, got {status}')
    return result, json.loads(raw) if raw else None


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('mode', choices=['anon', 'auth'])
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    token = os.environ['NOTES_TEST_TOKEN']
    if not token:
        raise RuntimeError('Synthetic token required')
    version = wait_ready()
    observations = []

    def check(method, path, expected, credential=None, body=None):
        result, data = request(method, path, expected, credential, body)
        observations.append(result)
        return data

    check('GET', '/health', 200)
    if args.mode == 'anon':
        # Valid-format but nonexistent synthetic ID; no real records touched.
        fixture = '/notes/00000000-0000-4000-8000-000000000000'
        check('GET', '/notes', 401)
        check('POST', '/notes', 401, body={'title': 'ZAP synthetic'})
        check('GET', fixture, 401)
        check('PATCH', fixture, 401, body={'archived': True})
        check('DELETE', fixture, 401)
    else:
        before = check('GET', '/notes', 200, token)
        note = check('POST', '/notes', 201, token, {'title': 'ZAP synthetic'})['note']
        fixture = '/notes/' + note['id']
        check('GET', fixture, 200, token)
        check('PATCH', fixture, 200, token, {'archived': True})
        check('POST', '/notes', 400, token, {'title': ''})
        check('DELETE', fixture, 204, token)
        check('GET', fixture, 404, token)
        after = check('GET', '/notes', 200, token)
        if before != after:
            raise AssertionError('Fixture cleanup failed')
    # Wait until ZAP's passive queue drains. No active scan or spider.
    for _ in range(120):
        if int(api('pscan/view/recordsToScan')['recordsToScan']) == 0:
            time.sleep(1)
            if int(api('pscan/view/recordsToScan')['recordsToScan']) == 0:
                break
        time.sleep(1)
    else:
        raise RuntimeError('Passive scan queue did not drain')
    urls = api('core/view/urls', baseurl=TARGET).get('urls', [])
    if not any('/notes' in url for url in urls):
        raise RuntimeError('ZAP did not observe protected routes; proxy coverage unconfirmed')
    alerts = []
    start = 0
    while True:
        batch = api('core/view/alerts', baseurl=TARGET, start=start, count=100).get('alerts', [])
        alerts.extend(batch)
        if len(batch) < 100:
            break
        start += len(batch)
    # Preserve genuine API alert records; remove the disposable token if echoed.
    report = {'mode': args.mode, 'zap_version': version, 'target': TARGET,
              'passive_queue_remaining': 0, 'observed_urls': urls,
              'observations': observations, 'alerts': alerts}
    args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2).replace(token, '[REDACTED]') + '\n')
    print(f'{args.mode}: {len(observations)} HTTP assertions; {len(alerts)} ZAP alerts; queue drained')


if __name__ == '__main__':
    main()
