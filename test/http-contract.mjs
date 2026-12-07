import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const portText = process.env.NOTES_TEST_PORT ?? "4300";
const port = Number(portText);
const token = process.env.NOTES_TEST_TOKEN;
assert.ok(/^\d+$/.test(portText) && port > 0 && port <= 65535, "Set a valid NOTES_TEST_PORT");
assert.ok(token, "Set NOTES_TEST_TOKEN to the isolated stand's synthetic token");

const baseUrl = `http://127.0.0.1:${port}`;
const stand = process.env.NOTES_TEST_STAND ?? "local-process";
assert.ok(["local-process", "container"].includes(stand), "Unknown NOTES_TEST_STAND");
console.log(`HTTP contract: Node ${process.version}; stand=${stand}; target=${baseUrl}`);

async function check(method, path, status, { credential = token, body } = {}) {
  const headers = {};
  if (credential) headers.Authorization = `Bearer ${credential}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const url = new URL(path, baseUrl);
  assert.equal(url.origin, baseUrl);
  const response = await fetch(url, {
    method,
    headers,
    body,
    redirect: "error",
    signal: AbortSignal.timeout(6000)
  });
  assert.equal(response.status, status, `${method} ${url.pathname}`);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  if (status === 204) {
    assert.equal(await response.text(), "");
    return;
  }
  assert.equal(response.headers.get("content-type"), "application/json; charset=utf-8");
  return await response.json();
}

const createdPaths = new Set();
const health = await check("GET", "/health", 200, { credential: null });
assert.deepEqual(health, { status: "ok", service: "notes-service" });

try {
  const title = "Synthetic HTTP contract fixture";
  const createBody = JSON.stringify({ title, content: "Synthetic text", tags: [" EK3 ", "ek3"] });
  const { note } = await check("POST", "/notes", 201, { body: createBody });
  assert.match(note.id, /^[\da-f-]{36}$/i);
  assert.equal(note.title, title);
  assert.deepEqual(note.tags, ["ek3"]);
  const notePath = `/notes/${note.id}`;
  createdPaths.add(notePath);

  const { notes } = await check("GET", "/notes", 200);
  assert.deepEqual(notes.find((item) => item.id === note.id), note);

  const unsignedOperations = [
    ["GET", "/notes"],
    ["POST", "/notes", createBody],
    ["GET", notePath],
    ["PATCH", notePath, JSON.stringify({ archived: true })],
    ["DELETE", notePath]
  ];
  for (const credential of [null, randomUUID()]) {
    for (const [method, path, body] of unsignedOperations) {
      assert.deepEqual(await check(method, path, 401, { credential, body }), {
        error: { code: "unauthorized", message: "Valid bearer token is required" }
      });
    }
  }
  assert.deepEqual((await check("GET", "/notes", 200)).notes, notes);
  assert.deepEqual((await check("GET", notePath, 200)).note, note);
  console.log("PASS D-01: GET /health=200; five protected operations: 10 expected 401; stored fixture unchanged");

  const updateBody = JSON.stringify({ archived: true });
  const updated = (await check("PATCH", notePath, 200, { body: updateBody })).note;
  assert.equal(updated.archived, true);
  await check("DELETE", notePath, 204);
  createdPaths.delete(notePath);
  assert.deepEqual(await check("GET", notePath, 404), {
    error: { code: "not_found", message: "Note was not found" }
  });
  console.log("PASS D-03/D-04: authenticated CRUD statuses 201/200/200/204/404; JSON, nosniff, no-store; empty 204");

  const commonContent = "界".repeat(9999);
  const acceptedContent = `${commonContent}a`;
  const rejectedContent = `${commonContent}é`;
  const acceptedJson = JSON.stringify({ title, content: acceptedContent });
  const rejectedJson = JSON.stringify({ title, content: rejectedContent });
  const padding = " ".repeat(32 * 1024 - Buffer.byteLength(acceptedJson));
  const acceptedBody = acceptedJson + padding;
  const rejectedBody = rejectedJson + padding;
  assert.equal(acceptedContent.length, 10000);
  assert.equal(rejectedContent.length, acceptedContent.length);
  assert.equal(rejectedBody.length, acceptedBody.length);
  assert.equal(Buffer.byteLength(acceptedBody), 32768);
  assert.equal(Buffer.byteLength(rejectedBody), 32769);

  const atLimit = (await check("POST", "/notes", 201, { body: acceptedBody })).note;
  assert.match(atLimit.id, /^[\da-f-]{36}$/i);
  createdPaths.add(`/notes/${atLimit.id}`);
  assert.equal(atLimit.content, acceptedContent);
  const before = (await check("GET", "/notes", 200)).notes;
  assert.deepEqual(await check("POST", "/notes", 400, { body: rejectedBody }), {
    error: { code: "bad_json", message: "JSON body is too large" }
  });
  assert.deepEqual((await check("GET", "/notes", 200)).notes, before);
  console.log("PASS D-02-V6: content=10000 UTF-16 units in both cases; UTF-8 body 32768=201, 32769=400 bad_json; list unchanged");
} finally {
  for (const path of createdPaths) await check("DELETE", path, 204);
}
