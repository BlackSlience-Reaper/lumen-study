/**
 * The Antigravity CLI's supporting reads: discovery, the version gate, the
 * environment every CLI process gets, the model list and its bundled-catalog
 * twins, plan usage, the Settings status endpoint's request gate, and the
 * opt-in's settings shape. Synthetic CLI output only; nothing here runs `agy`.
 */

import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { getSupportedThinkingLevels, type Api, type Model } from "@earendil-works/pi-ai";
import { resolveAgyBinary } from "../src/agent/antigravity/binary.ts";
import { antigravityModels, configureAntigravityModelStorage, parseAgyModels, refreshAntigravityModels, resetAntigravityCatalog, resolveAntigravityCliModelId, toAntigravityModels, type AgyModelRow } from "../src/agent/antigravity/catalog.ts";
import { agyCliEnv, inspectAgyInstallation, runAgy } from "../src/agent/antigravity/installation.ts";
import { parseAgyUsage, readAgyUsage } from "../src/agent/antigravity/usage.ts";
import { ANTIGRAVITY_MINIMUM_VERSION } from "../src/core/contracts/antigravity.ts";
import { isProviderKeyRefusal, providerKeyMissing, sanitizeUserSettings } from "../src/core/settings.ts";
import { subscriptionLabel } from "../src/core/prices.ts";
import { ANTIGRAVITY_STATUS_TTL_MS, antigravityStatusResponse, configureAntigravityStatusStorage, readAntigravityStatus, resetAntigravityStatusCache, type AntigravityStatusBody } from "../src/server/antigravity.ts";
import type { CachedAntigravityStatus } from "../src/store/antigravity-status.ts";
import { parseAntigravitySettingsBody } from "../src/server/settings-body.ts";

afterEach(() => {
	resetAntigravityCatalog();
	resetAntigravityStatusCache();
});

const MODELS_OUTPUT = "Fetching available models...\ngemini-4-neon-high\tGemini 4 Neon (High)\ngemini-4-neon-low\tGemini 4 Neon (Low)\nclaude-opus-5-5-medium\tClaude Opus 5.5 (Medium)\ngemini-pro-orchestrator\tOrchestrator (Carbon)\n";
const TWINS = [
	{ id: "gemini-4-neon", contextWindow: 1_048_576, maxTokens: 65_536 },
	{ id: "gemini-4", contextWindow: 1, maxTokens: 1 },
	{ id: "claude-opus-5-5", contextWindow: 1_000_000, maxTokens: 128_000 },
] as Model<Api>[];

test("Windows discovery: PATH, then the installer's folder under either local-app-data root", () => {
	const installed = "C:\\Users\\u\\AppData\\Local\\agy\\bin\\agy.exe";
	const lookup = (existing: string[], env: Record<string, string | undefined> = {}) => resolveAgyBinary({ env, platform: "win32", homeDir: "C:\\Users\\u", cwd: "C:\\app", isExecutable: (file) => existing.includes(file) });
	assert.equal(lookup([installed, "C:\\tools\\agy.exe"], { PATH: "C:\\tools" }), "C:\\tools\\agy.exe");
	assert.equal(lookup([installed], { PATH: "C:\\tools", LOCALAPPDATA: "D:\\redirected" }), installed);
	assert.equal(lookup(["D:\\redirected\\agy\\bin\\agy.exe"], { LOCALAPPDATA: "D:\\redirected" }), "D:\\redirected\\agy\\bin\\agy.exe");
	assert.equal(lookup(["C:\\tools\\agy.cmd"], { PATH: "C:\\tools" }), null);
});

test("POSIX discovery: PATH, then ~/.local/bin", () => {
	const lookup = (existing: string[], env: Record<string, string | undefined> = {}) => resolveAgyBinary({ env, platform: "linux", homeDir: "/home/u", cwd: "/srv", isExecutable: (file) => existing.includes(file) });
	assert.equal(lookup(["/opt/bin/agy", "/home/u/.local/bin/agy"], { PATH: "/usr/bin:/opt/bin" }), "/opt/bin/agy");
	assert.equal(lookup(["/home/u/.local/bin/agy"]), "/home/u/.local/bin/agy");
	assert.equal(lookup([]), null);
});

test("the version gate reports only a version and its relation to the minimum", async () => {
	const inspect = (output: string | Error) => inspectAgyInstallation(() => "/bin/agy", async () => { if (output instanceof Error) throw output; return output; });
	assert.deepEqual(await inspectAgyInstallation(() => null), { state: "not-found", version: null, minimumVersion: ANTIGRAVITY_MINIMUM_VERSION });
	assert.deepEqual(await inspect(`${ANTIGRAVITY_MINIMUM_VERSION}\n`), { state: "meets-minimum", version: ANTIGRAVITY_MINIMUM_VERSION, minimumVersion: ANTIGRAVITY_MINIMUM_VERSION });
	assert.equal((await inspect("2.0.0\n")).state, "meets-minimum");
	assert.deepEqual(await inspect("1.5.24\n"), { state: "update-required", version: "1.5.24", minimumVersion: ANTIGRAVITY_MINIMUM_VERSION });
	assert.equal((await inspect("agy version C:\\secret\\path")).state, "version-unchecked");
	assert.equal((await inspect(new Error("timeout"))).state, "version-unchecked");
});

// The CLI's background self-update flashed a terminal window on Windows (2026-12-12).
test("only on Windows does the CLI's environment switch off its self-update", () => {
	const base: NodeJS.ProcessEnv = { NODE_ENV: "test", PATH: "/usr/bin" };
	assert.deepEqual(agyCliEnv("win32", base), { NODE_ENV: "test", PATH: "/usr/bin", AGY_CLI_DISABLE_AUTO_UPDATE: "true" });
	assert.deepEqual(base, { NODE_ENV: "test", PATH: "/usr/bin" });
	assert.equal(agyCliEnv("darwin", base), base);
	assert.equal(agyCliEnv("linux", base), base);
});

test("a bounded CLI command runs with that environment", async () => {
	const seen = await runAgy(process.execPath, ["-e", "process.stdout.write(process.env.AGY_CLI_DISABLE_AUTO_UPDATE ?? 'unset')"], 10_000);
	assert.equal(seen, agyCliEnv().AGY_CLI_DISABLE_AUTO_UPDATE ?? "unset");
	if (process.platform === "win32") assert.equal(seen, "true");
});

test("only id/name lines of `agy models` are read", () => {
	assert.deepEqual(parseAgyModels(MODELS_OUTPUT).map((row) => row.id), ["gemini-4-neon-high", "gemini-4-neon-low", "claude-opus-5-5-medium", "gemini-pro-orchestrator"]);
	assert.deepEqual(parseAgyModels("a\tA\na\tAgain\nbad id\tX\nno-name\t \nthree\tparts\there\r\nok.1\tOK\r\n"), [{ id: "a", name: "A" }, { id: "ok.1", name: "OK" }]);
});

test("effort variants collapse into one model per base id with supported levels; one with no twin is not offered", () => {
	const models = toAntigravityModels(parseAgyModels(MODELS_OUTPUT), TWINS);
	assert.deepEqual(models.map((model) => [model.id, model.name, model.contextWindow, model.maxTokens, getSupportedThinkingLevels(model)]), [
		["gemini-4-neon", "Gemini 4 Neon", 1_048_576, 65_536, ["low", "high"]],
		["claude-opus-5-5", "Claude Opus 5.5", 1_000_000, 128_000, ["medium"]],
	]);
	for (const model of models) {
		assert.equal(model.provider, "antigravity");
		assert.deepEqual(model.input, ["text"]);
		assert.equal(model.reasoning, true);
		assert.deepEqual(model.cost, { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
	}
	assert.equal(resolveAntigravityCliModelId(models[0]!, "low"), "gemini-4-neon-low");
	assert.equal(resolveAntigravityCliModelId(models[0]!, "high"), "gemini-4-neon-high");
	assert.equal(resolveAntigravityCliModelId(models[1]!, "medium"), "claude-opus-5-5-medium");
});

test("legacy effort-suffixed Antigravity settings and shortlist entries normalize to base model + effort", () => {
	const sanitized = sanitizeUserSettings({
		version: 1,
		models: {
			strong: { model: { provider: "antigravity", id: "gemini-4-neon-high" }, thinkingLevel: "off" },
			cheap: { model: { provider: "antigravity", id: "claude-opus-5-5-low" } },
		},
		modelShortlist: {
			models: [
				{ provider: "antigravity", id: "gemini-4-neon-high" },
				{ provider: "antigravity", id: "gemini-4-neon-low" },
			],
		},
	});
	assert.deepEqual(sanitized?.models?.strong, { model: { provider: "antigravity", id: "gemini-4-neon" }, thinkingLevel: "high" });
	assert.deepEqual(sanitized?.models?.cheap, { model: { provider: "antigravity", id: "claude-opus-5-5" }, thinkingLevel: "low" });
	assert.deepEqual(sanitized?.modelShortlist?.models, [{ provider: "antigravity", id: "gemini-4-neon" }]);
});

test("the model list is refreshed from the CLI, saved, and read back after a restart", async () => {
	let saved: AgyModelRow[] = [];
	const storage = { load: () => saved, save: (rows: readonly AgyModelRow[]) => { saved = [...rows]; } };
	configureAntigravityModelStorage(storage);
	assert.deepEqual(antigravityModels(), []);
	let runs = 0;
	const run = async (_binary: string, args: string[]) => { runs++; assert.deepEqual(args, ["models"]); return MODELS_OUTPUT; };
	await refreshAntigravityModels(false, () => "/bin/agy", run);
	assert.ok(antigravityModels().some((model) => model.id === "gemini-4-neon"));
	assert.equal(saved.length, 4);
	await refreshAntigravityModels(false, () => "/bin/agy", run);
	assert.equal(runs, 1, "a fresh list is not read again within the interval");
	await refreshAntigravityModels(true, () => "/bin/agy", run);
	assert.equal(runs, 2, "Check again reads it now");

	resetAntigravityCatalog();
	configureAntigravityModelStorage(storage);
	assert.ok(antigravityModels().some((model) => model.id === "claude-opus-5-5"), "the saved list serves until the CLI is asked again");
	await refreshAntigravityModels(true, () => "/bin/agy", async () => { throw new Error("signed out"); });
	assert.ok(antigravityModels().length > 0, "a failed read keeps the last list");
});

test("storage configured after an early empty read is still used", () => {
	assert.deepEqual(antigravityModels(), []);
	configureAntigravityModelStorage({ load: () => [{ id: "gemini-4-neon-high", name: "Gemini 4 Neon (High)" }], save: () => {} });
	assert.equal(antigravityModels().length, 1);
});

const USAGE_OUTPUT = JSON.stringify({ status: "SUCCESS", command: { name: "usage", data: { groups: [
	{ name: "Gemini Models", buckets: [
		{ id: "gemini-weekly", window: "weekly", remaining_fraction: 0.75, reset_time: "2026-12-14T02:05:54Z" },
		{ id: "gemini-5h", window: "5h", remaining_fraction: 1, reset_time: "2026-12-07T19:26:20Z" },
	] },
	{ name: "Claude and GPT models", buckets: [
		{ id: "3p-weekly", window: "weekly", remaining_fraction: 1.2, reset_time: "1970-01-01T00:00:00Z" },
		{ id: "odd", window: "monthly", remaining_fraction: 0.5 },
		{ id: "bad", window: "5h", remaining_fraction: "half" },
	] },
] } } });

test("plan usage becomes one window per weekly or five-hour bucket", async () => {
	assert.deepEqual(parseAgyUsage(USAGE_OUTPUT), [
		{ label: "Gemini Models", kind: "week", utilization: 25, resetsAt: "2026-12-14T02:05:54.000Z" },
		{ label: "Gemini Models", kind: "session", utilization: 0, resetsAt: "2026-12-07T19:26:20.000Z" },
		{ label: "Claude and GPT models", kind: "week", utilization: 0, resetsAt: null },
	]);
	assert.equal(parseAgyUsage("Please sign in"), null);
	assert.equal(parseAgyUsage(JSON.stringify({ command: { data: { groups: [] } } })), null);
	assert.equal(await readAgyUsage(() => null), null);
	assert.equal(await readAgyUsage(() => "/bin/agy", async () => { throw new Error("exit 1"); }), null);
	assert.equal((await readAgyUsage(() => "/bin/agy", async (_binary, args) => { assert.deepEqual(args, ["usage", "--json"]); return USAGE_OUTPUT; }))?.length, 3);
});

const STATUS: AntigravityStatusBody = { state: "meets-minimum", version: "1.5.25", minimumVersion: ANTIGRAVITY_MINIMUM_VERSION, account: { state: "signed-in", usage: [], models: 3 } };
const statusRequest = (headers: Record<string, string> = {}, url = "http://localhost:3000/api/antigravity") => new Request(url, { headers: { "x-lumen-study-antigravity": "1", ...headers } });

for (const headers of [{ origin: "https://attacker.invalid" }, { "sec-fetch-site": "cross-site" }, { origin: "null" }, { "x-lumen-study-antigravity": "" }] as Record<string, string>[]) {
	test(`unsafe status request ${JSON.stringify(headers)} never runs the CLI`, async () => {
		const response = await antigravityStatusResponse(statusRequest(headers), async () => assert.fail("must not run"), () => true);
		assert.equal(response.status, 403);
		assert.equal(response.headers.get("access-control-allow-origin"), null);
	});
}

test("the status endpoint needs the opt-in and passes Check again through", async () => {
	assert.equal((await antigravityStatusResponse(statusRequest(), async () => assert.fail("must not run"), () => false)).status, 403);
	assert.equal((await antigravityStatusResponse(new Request("http://localhost:3000/api/antigravity", { method: "POST", headers: { "x-lumen-study-antigravity": "1" } }), async () => assert.fail("must not run"), () => true)).status, 403);
	const checks: boolean[] = [];
	const read = async (check: boolean) => { checks.push(check); return STATUS; };
	const response = await antigravityStatusResponse(statusRequest({ origin: "http://localhost:3000", "sec-fetch-site": "same-origin" }), read, () => true);
	assert.equal(response.status, 200);
	assert.equal(response.headers.get("cache-control"), "no-store");
	assert.deepEqual(await response.json(), STATUS);
	await antigravityStatusResponse(statusRequest({}, "http://localhost:3000/api/antigravity?check=1"), read, () => true);
	assert.deepEqual(checks, [false, true]);
});

test("the opt-in is off unless a boolean says otherwise", () => {
	assert.deepEqual(parseAntigravitySettingsBody({ enabled: true }), { ok: true, settings: { enabled: true } });
	assert.deepEqual(parseAntigravitySettingsBody({}), { ok: true, settings: {} });
	assert.equal(parseAntigravitySettingsBody({ enabled: "yes" }).ok, false);
	assert.deepEqual(sanitizeUserSettings({ version: 1, antigravity: { enabled: true } })?.antigravity, { enabled: true });
	assert.deepEqual(sanitizeUserSettings({ version: 1, antigravity: { enabled: "yes" } })?.antigravity, {});
	assert.equal(sanitizeUserSettings({ version: 1 })?.antigravity, undefined);
});

test("an unavailable Antigravity model is refused with its own setup hint, and its models read as plan-included", () => {
	const refusal = providerKeyMissing("antigravity", ["strong"]);
	assert.equal(refusal.error, "Antigravity is unavailable. Enable and set it up in Settings → AI providers.");
	assert.equal(isProviderKeyRefusal(refusal.error), true);
	assert.equal(subscriptionLabel("antigravity:gemini-4-neon-high"), "Antigravity");
	assert.equal(subscriptionLabel("google:gemini-4-neon"), undefined);
});

test("status cache serves fresh hits immediately, revalidates stale entries in the background, and survives restarts", async () => {
	let saved: CachedAntigravityStatus | null = null;
	const storage = {
		load: () => saved,
		save: (record: CachedAntigravityStatus) => { saved = record; },
	};
	configureAntigravityStatusStorage(storage);

	let clock = 1_000_000;
	let probes = 0;
	const first: AntigravityStatusBody = {
		state: "meets-minimum",
		version: "1.5.25",
		minimumVersion: ANTIGRAVITY_MINIMUM_VERSION,
		account: { state: "signed-in", usage: [{ label: "Gemini Models", kind: "session", utilization: 4, resetsAt: null }], models: 17 },
	};
	const second: AntigravityStatusBody = {
		...first,
		account: { state: "signed-in", usage: [{ label: "Gemini Models", kind: "session", utilization: 18, resetsAt: null }], models: 17 },
	};

	const miss = await readAntigravityStatus({}, async () => { probes++; return first; }, () => clock);
	assert.equal(miss.cache, "miss");
	assert.deepEqual(miss.body, first);
	assert.equal(probes, 1);
	assert.ok(saved);

	// Within TTL: memory hit, zero probes.
	clock += ANTIGRAVITY_STATUS_TTL_MS - 1_000;
	const hit = await readAntigravityStatus({}, async () => { probes++; return second; }, () => clock);
	assert.equal(hit.cache, "hit");
	assert.deepEqual(hit.body, first);
	assert.equal(probes, 1);

	// Past TTL: immediate stale reply + single-flight background probe joined by wait=true.
	clock += 2_000;
	let resolveBg!: (value: AntigravityStatusBody) => void;
	const stale = await readAntigravityStatus({}, () => {
		probes++;
		return new Promise<AntigravityStatusBody>((resolve) => { resolveBg = resolve; });
	}, () => clock);
	assert.equal(stale.cache, "stale");
	assert.deepEqual(stale.body, first);
	assert.equal(probes, 2);

	const waiting = readAntigravityStatus({ wait: true }, async () => assert.fail("must join inflight"), () => clock);
	resolveBg(second);
	const revalidated = await waiting;
	assert.equal(revalidated.cache, "revalidated");
	assert.deepEqual(revalidated.body, second);

	// Transient background failure keeps the last good signed-in snapshot.
	clock += ANTIGRAVITY_STATUS_TTL_MS + 1_000;
	const failedBg = await readAntigravityStatus({}, async () => ({
		state: "version-unchecked", version: null, minimumVersion: ANTIGRAVITY_MINIMUM_VERSION, account: null,
	}), () => clock);
	assert.equal(failedBg.cache, "stale");
	const afterFail = await readAntigravityStatus({ wait: true }, async () => second, () => clock);
	assert.deepEqual(afterFail.body, second);

	// Simulate app restart: reload from disk storage and serve immediately while fresh.
	resetAntigravityStatusCache();
	configureAntigravityStatusStorage(storage);
	const afterRestart = await readAntigravityStatus({}, async () => assert.fail("disk cache should serve without probing"), () => saved!.updatedAt + 1_000);
	assert.equal(afterRestart.cache, "hit");
	assert.deepEqual(afterRestart.body, second);

	// Explicit Check again forces a live probe.
	const forced = await readAntigravityStatus({ check: true }, async (check) => {
		assert.equal(check, true);
		probes++;
		return first;
	}, () => clock);
	assert.equal(forced.cache, "miss");
	assert.deepEqual(forced.body, first);
});
