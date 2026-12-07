import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { startNotesServer } from "../src/http.js";
import { ApiError } from "../src/types.js";
import { NotesStore, validateTags, validateTitle } from "../src/store.js";

const token = "test-token";
const server = await startNotesServer({
  port: 0,
  token,
  store: new NotesStore()
});

try {
  const address = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${address.port}`;
  assert.equal(address.address, "127.0.0.1");

  const startup = spawnSync(process.execPath, [fileURLToPath(new URL("../src/main.js", import.meta.url))], {
    encoding: "utf8",
    timeout: 5000,
    env: { ...process.env, NOTES_API_TOKEN: "" }
  });
  assert.equal(startup.status, 1);
  assert.match(startup.stderr, /NOTES_API_TOKEN environment variable is required/);
  console.log("PASS D-01/D-05/D-06: no startup with empty token; default listener on IPv4 loopback");

  assert.equal(validateTitle("  Plan "), "Plan");
  assert.deepEqual(validateTags(["Work", "work", "EK1"]), ["work", "ek1"]);
  assert.throws(() => validateTitle("   "), ApiError);

  const isolatedStore = new NotesStore();
  const ownerNote = isolatedStore.create("owner-a", {
    title: "Private",
    content: "Only owner-a can read this"
  });
  const absentError = { status: 404, code: "not_found", message: "Note was not found" };
  assert.equal(isolatedStore.get("owner-a", ownerNote.id).title, "Private");
  assert.deepEqual(isolatedStore.list("owner-a"), [ownerNote]);
  assert.deepEqual(isolatedStore.list("owner-b"), []);
  assert.throws(() => isolatedStore.get("owner-b", ownerNote.id), absentError);
  assert.throws(() => isolatedStore.get("owner-b", "absent"), absentError);
  assert.throws(
    () => isolatedStore.update("owner-b", ownerNote.id, { title: "Changed" }),
    absentError
  );
  assert.throws(() => isolatedStore.delete("owner-b", ownerNote.id), absentError);
  assert.deepEqual(isolatedStore.get("owner-a", ownerNote.id), ownerNote);
  console.log("PASS D-01-V4: foreign owner cannot list, read, update or delete; absent and foreign 404 match");

  const unauthorized = await fetch(`${baseUrl}/notes`);
  assert.equal(unauthorized.status, 401);
  assert.equal(unauthorized.headers.get("x-content-type-options"), "nosniff");

  const wrongToken = await fetch(`${baseUrl}/notes`, {
    headers: {
      Authorization: "Bearer wrong-token"
    }
  });
  assert.equal(wrongToken.status, 401);

  const created = await request(baseUrl, "POST", "/notes", {
    title: "Security concept",
    content: "Draft SR/T/D chains",
    tags: ["EK1", "Security"]
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.note.title, "Security concept");
  assert.deepEqual(created.body.note.tags, ["ek1", "security"]);

  const listed = await request(baseUrl, "GET", "/notes");
  assert.equal(listed.status, 200);
  assert.equal(listed.body.notes.length, 1);
  assert.equal(listed.headers.get("x-content-type-options"), "nosniff");
  assert.equal(listed.headers.get("cache-control"), "no-store");

  const invalidTitle = await request(baseUrl, "POST", "/notes", {
    title: " "
  });
  assert.equal(invalidTitle.status, 400);
  assert.equal(invalidTitle.body.error.code, "validation_error");
  assert.doesNotMatch(JSON.stringify(invalidTitle.body), /at\s+\w+/);

  for (const invalidFields of [{ content: null }, { tags: null }]) {
    const invalid = await request(baseUrl, "POST", "/notes", { title: "Synthetic", ...invalidFields });
    assert.equal(invalid.status, 400);
    assert.equal(invalid.body.error.code, "validation_error");
  }
  for (const body of [null, [], 42]) {
    const invalid = await request(baseUrl, "PATCH", `/notes/${created.body.note.id}`, body);
    assert.equal(invalid.status, 400);
    assert.equal(invalid.body.error.code, "validation_error");
  }
  const afterInvalid = await request(baseUrl, "GET", "/notes");
  assert.deepEqual(afterInvalid.body.notes, listed.body.notes);
  console.log("PASS D-02: invalid field types and non-object updates return 400 with unchanged state");

  const invalidJson = await fetch(`${baseUrl}/notes`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: "{bad-json"
  });
  assert.equal(invalidJson.status, 400);
  const invalidJsonBody = await invalidJson.json();
  assert.equal(invalidJsonBody.error.code, "bad_json");
  assert.doesNotMatch(JSON.stringify(invalidJsonBody), /at\s+\w+/);

  const oversized = await fetch(`${baseUrl}/notes`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      title: "Too large",
      content: "x".repeat(33 * 1024)
    })
  });
  assert.equal(oversized.status, 400);
  assert.equal((await oversized.json()).error.code, "bad_json");
  console.log("PASS D-02-V2/V3: malformed JSON and oversized ASCII fixture return 400 bad_json");

  const updated = await request(baseUrl, "PATCH", `/notes/${created.body.note.id}`, {
    archived: true
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.note.archived, true);

  const removed = await request(baseUrl, "DELETE", `/notes/${created.body.note.id}`);
  assert.equal(removed.status, 204);

  const missing = await request(baseUrl, "GET", `/notes/${created.body.note.id}`);
  assert.equal(missing.status, 404);
  console.log("PASS D-01/D-03/D-04: 401 absent and invalid token, CRUD, no-store, nosniff, deleted 404");

  class FailingStore extends NotesStore {
    override list(): ReturnType<NotesStore["list"]> {
      throw new Error("internal-diagnostic-fixture");
    }
  }
  const failingServer = await startNotesServer({ port: 0, token, store: new FailingStore() });
  try {
    const failingAddress = failingServer.address() as AddressInfo;
    const unexpected = await request(`http://127.0.0.1:${failingAddress.port}`, "GET", "/notes");
    assert.equal(unexpected.status, 500);
    assert.deepEqual(unexpected.body, {
      error: { code: "internal_error", message: "Unexpected server error" }
    });
    assert.equal(unexpected.headers.get("cache-control"), "no-store");
  } finally {
    failingServer.close();
  }
  console.log("PASS D-03-V3: injected dependency failure returns generic 500 response");
} finally {
  server.close();
}

async function request(
  baseUrl: string,
  method: string,
  path: string,
  body?: unknown
): Promise<{ status: number; headers: Headers; body: any }> {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });

  return {
    status: response.status,
    headers: response.headers,
    body: response.status === 204 ? undefined : await response.json()
  };
}
