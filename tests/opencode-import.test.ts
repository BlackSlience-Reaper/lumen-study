/**
 * The OpenCode key import: CLI discovery, credential selection from
 * `opencode auth export` output, the desktop-only gate, and the error codes
 * Settings shows. The CLI and the key store are synthetic; every value here
 * is a throwaway test string.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, test } from "node:test";

// The key store is module-load bound: redirect it before the import.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lh-opencode-import-"));
process.env.LH_AUTH_FILE = path.join(dir, "auth.json");
delete process.env.OPENCODE_API_KEY;
after(() => fs.rmSync(dir, { recursive: true, force: true }));

const { importOpenCodeKey, openCodeImportAvailable, openCodeImportResponse, pickOpenCodeKey, resolveOpenCodeBinary } = await import("../src/server/opencode-import.ts");
const { keyValue } = await import("../src/server/keys.ts");

const credential = (integrationID: string, key: unknown, active = false, type = "key") => ({ id: `cred_${integrationID}`, integrationID, label: integrationID, active, value: { type, key } });
const KEY_A = "test-opencode-key-aaaaaaaaaaaaaaaaaaaaaaaa";
const KEY_B = "test-opencode-key-bbbbbbbbbbbbbbbbbbbbbbbb";

test("the picked key belongs to the asked integration, the active credential first", () => {
	const stdout = JSON.stringify([credential("openai", "other"), credential("opencode", KEY_A), credential("opencode", ` ${KEY_B} `, true)]);
	assert.equal(pickOpenCodeKey(stdout, "opencode"), KEY_B);
	assert.equal(pickOpenCodeKey(JSON.stringify([credential("opencode", KEY_A)]), "opencode"), KEY_A);
	assert.equal(pickOpenCodeKey(stdout, "opencode-go"), undefined);
});

test("non-key credentials and malformed output yield no key", () => {
	assert.equal(pickOpenCodeKey(JSON.stringify([credential("opencode", KEY_A, true, "oauth")]), "opencode"), undefined);
	assert.equal(pickOpenCodeKey(JSON.stringify([credential("opencode", "  "), credential("opencode", 7), null, "x"]), "opencode"), undefined);
	assert.equal(pickOpenCodeKey(JSON.stringify({ integrationID: "opencode" }), "opencode"), undefined);
	assert.equal(pickOpenCodeKey("not json", "opencode"), undefined);
});

test("Windows discovery: PATH first, then the desktop app's bundled CLI", () => {
	const bundled = "C:\\Users\\u\\AppData\\Local\\Programs\\@opencodedesktop\\resources\\opencode-cli.exe";
	const lookup = (existing: string[], env: Record<string, string | undefined> = {}) => resolveOpenCodeBinary({ env, platform: "win32", homeDir: "C:\\Users\\u", isExecutable: (file) => existing.includes(file) });
	assert.equal(lookup([bundled, "C:\\tools\\opencode.exe"], { PATH: "C:\\tools" }), "C:\\tools\\opencode.exe");
	assert.equal(lookup([bundled], { PATH: "C:\\tools", LOCALAPPDATA: "D:\\redirected" }), bundled);
	assert.equal(lookup(["C:\\tools\\opencode.cmd"], { PATH: "C:\\tools" }), null);
});

test("POSIX discovery: PATH, then known install directories", () => {
	const lookup = (existing: string[], env: Record<string, string | undefined> = {}) => resolveOpenCodeBinary({ env, platform: "linux", homeDir: "/home/u", isExecutable: (file) => existing.includes(file) });
	assert.equal(lookup(["/opt/bin/opencode"], { PATH: "/usr/bin:/opt/bin" }), "/opt/bin/opencode");
	assert.equal(lookup(["/home/u/.opencode/bin/opencode"]), "/home/u/.opencode/bin/opencode");
	assert.equal(lookup([]), null);
});

test("the import is offered only in the desktop app with a runnable CLI", () => {
	assert.equal(openCodeImportAvailable(() => true, () => "/bin/opencode"), true);
	assert.equal(openCodeImportAvailable(() => true, () => null), false);
	assert.equal(openCodeImportAvailable(() => false, () => "/bin/opencode"), false);
});

test("a Zen key is saved as OPENCODE_API_KEY and takes effect immediately", async () => {
	const asked: string[] = [];
	const result = await importOpenCodeKey(() => "/bin/opencode", async (binary, id) => { asked.push(`${binary} ${id}`); return JSON.stringify([credential(id, KEY_A, true)]); });
	assert.equal(result.ok, true);
	assert.deepEqual(asked, ["/bin/opencode opencode"]);
	assert.equal(keyValue("OPENCODE_API_KEY"), KEY_A);
	assert.equal(JSON.parse(fs.readFileSync(process.env.LH_AUTH_FILE!, "utf8")).OPENCODE_API_KEY, KEY_A);
	assert.ok(result.ok && result.status.present && !result.status.masked?.includes(KEY_A));
});

test("Go is used when Zen has no key, including when the CLI exits non-zero for Zen", async () => {
	const result = await importOpenCodeKey(() => "/bin/opencode", async (_binary, id) => id === "opencode" ? undefined : JSON.stringify([credential(id, KEY_B)]));
	assert.equal(result.ok, true);
	assert.equal(keyValue("OPENCODE_API_KEY"), KEY_B);
});

test("missing CLI, missing credential and CLI failure are distinct refusals that save nothing", async () => {
	const save = () => assert.fail("must not save");
	const missing = await importOpenCodeKey(() => null, async () => assert.fail("must not run"), save);
	assert.ok(!missing.ok && missing.code === "not-found");
	const none = await importOpenCodeKey(() => "/bin/opencode", async () => JSON.stringify([credential("openai", KEY_A, true)]), save);
	assert.ok(!none.ok && none.code === "no-credential");
	const failed = await importOpenCodeKey(() => "/bin/opencode", async () => { throw new Error("timeout"); }, save);
	assert.ok(!failed.ok && failed.code === "failed");
});

test("a key the store's shape check refuses is reported, not saved", async () => {
	const result = await importOpenCodeKey(() => "/bin/opencode", async (_binary, id) => JSON.stringify([credential(id, KEY_A)]), () => ({ ok: false, error: "bad shape" }));
	assert.ok(!result.ok && result.code === "failed" && result.error === "bad shape");
});

const post = () => new Request("http://localhost:3000/api/keys/opencode-import", { method: "POST" });

test("web/dev mode refuses the import without running the CLI", async () => {
	const response = await openCodeImportResponse(post(), () => false, async () => assert.fail("must not run"));
	assert.equal(response.status, 403);
	assert.equal((await response.json()).code, "desktop-only");
});

test("the response carries the masked status or a coded error, never the key", async () => {
	const status = { id: "OPENCODE_API_KEY", info: null, present: true, masked: "…aaaa (41 chars)", source: "file" as const, shadowedByEnv: false };
	const ok = await openCodeImportResponse(post(), () => true, async () => ({ ok: true, status }));
	assert.equal(ok.status, 200);
	assert.equal(ok.headers.get("cache-control"), "no-store");
	assert.deepEqual(await ok.json(), { status });
	const none = await openCodeImportResponse(post(), () => true, async () => ({ ok: false, code: "no-credential", error: "none" }));
	assert.equal(none.status, 404);
	assert.deepEqual(await none.json(), { error: "none", code: "no-credential" });
	const get = await openCodeImportResponse(new Request("http://localhost:3000/api/keys/opencode-import"), () => true, async () => assert.fail("must not run"));
	assert.equal(get.status, 405);
});
