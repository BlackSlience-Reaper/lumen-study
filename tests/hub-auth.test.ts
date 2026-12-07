/** Lumen Hub sign-in and admission (electron/hub-auth.cjs): the pure rules,
 * then the real client against the local mock Hub (scripts/mock-lumen-hub.mjs)
 * with Node's fetch standing in for Electron's net.fetch. */
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";
import { startMockHub } from "../scripts/mock-lumen-hub.mjs";

const hubAuth = createRequire(import.meta.url)("../electron/hub-auth.cjs");
const {
	gateApplies, hubUrlEnv, hubBaseUrl, pkceChallenge, createPkce, createState, parseCallback, deviceName,
	validateDiscovery, authorizeUrl, idTokenClaims, mergeUserinfo, validateTokenResponse, validateAdmission,
	withinGrace, decide, normalizeSession, signedOut, sessionFile, createHubClient, DAY_MS, DEFAULT_HUB_URL,
} = hubAuth;

const UUID = "0f8fad5b-d9cb-469f-a165-70867728950e";

describe("gateApplies: off unless LH_HUB_GATE=1 (sign-in optional)", () => {
	const cases: [string, Record<string, unknown>, boolean][] = [
		["packaged official release", { devUrl: undefined, isPackaged: true, localBuild: false, env: {} }, false],
		["packaged local fork build", { devUrl: undefined, isPackaged: true, localBuild: true, env: {} }, false],
		["unpackaged run", { devUrl: undefined, isPackaged: false, localBuild: false, env: {} }, false],
		["dev shell", { devUrl: "http://localhost:3000", isPackaged: false, localBuild: false, env: {} }, false],
		["official release, forced", { devUrl: undefined, isPackaged: true, localBuild: false, env: { LH_HUB_GATE: "1" } }, true],
		["dev shell, forced", { devUrl: "http://localhost:3000", isPackaged: false, localBuild: false, env: { LH_HUB_GATE: "1" } }, true],
		["local build, forced", { devUrl: undefined, isPackaged: true, localBuild: true, env: { LH_HUB_GATE: "1" } }, true],
		["other values do not force", { devUrl: undefined, isPackaged: true, localBuild: false, env: { LH_HUB_GATE: "true" } }, false],
		["no env", { devUrl: undefined, isPackaged: true, localBuild: false }, false],
	];
	for (const [label, input, expected] of cases) it(label, () => assert.equal(gateApplies(input), expected));
});

describe("hubUrlEnv: an official release ignores LH_HUB_URL", () => {
	const env = { LH_HUB_URL: "http://127.0.0.1:4020", LH_HUB_GATE: "1" };
	it("official release → built-in Hub", () => {
		const used = hubUrlEnv({ devUrl: undefined, isPackaged: true, localBuild: false, env });
		assert.equal(hubBaseUrl(used, "https://hub.lumenstudy.dpdns.org"), "https://hub.lumenstudy.dpdns.org");
	});
	it("local build and dev shell keep the override", () => {
		assert.equal(hubBaseUrl(hubUrlEnv({ devUrl: undefined, isPackaged: true, localBuild: true, env }), DEFAULT_HUB_URL), "http://127.0.0.1:4020");
		assert.equal(hubBaseUrl(hubUrlEnv({ devUrl: "http://localhost:3000", isPackaged: false, localBuild: false, env }), DEFAULT_HUB_URL), "http://127.0.0.1:4020");
	});
});

describe("hubBaseUrl", () => {
	it("defaults, then package.json, then LH_HUB_URL", () => {
		assert.equal(hubBaseUrl({}, undefined), DEFAULT_HUB_URL);
		assert.equal(hubBaseUrl({}, "https://hub.example.test/"), "https://hub.example.test");
		assert.equal(hubBaseUrl({ LH_HUB_URL: "http://127.0.0.1:4020" }, "https://hub.example.test"), "http://127.0.0.1:4020");
	});
	it("accepts plain http only on loopback, and only plain origins", () => {
		assert.throws(() => hubBaseUrl({ LH_HUB_URL: "http://hub.example.test" }), /https/);
		assert.throws(() => hubBaseUrl({ LH_HUB_URL: "https://u:p@hub.example.test" }), /plain origin/);
		assert.throws(() => hubBaseUrl({ LH_HUB_URL: "https://hub.example.test/?x=1" }), /plain origin/);
		assert.throws(() => hubBaseUrl({ LH_HUB_URL: "not a url" }), /not a URL/);
	});
});

describe("PKCE and state", () => {
	it("matches the RFC 7636 appendix B vector", () => {
		assert.equal(pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
	});
	it("makes a 43-character verifier with its S256 challenge, fresh each time", () => {
		const a = createPkce(), b = createPkce();
		assert.match(a.verifier, /^[A-Za-z0-9_-]{43}$/);
		assert.equal(a.challenge, pkceChallenge(a.verifier));
		assert.equal(a.method, "S256");
		assert.notEqual(a.verifier, b.verifier);
		assert.notEqual(createState(), createState());
	});
	it("the callback accepts only /callback with the exact state", () => {
		assert.deepEqual(parseCallback("/callback?code=abc&state=s1", "s1"), { kind: "code", code: "abc" });
		assert.deepEqual(parseCallback("/callback?code=abc&state=s2", "s1"), { kind: "state-mismatch" });
		assert.deepEqual(parseCallback("/callback?code=abc", "s1"), { kind: "state-mismatch" });
		assert.deepEqual(parseCallback("/other?code=abc&state=s1", "s1"), { kind: "ignore" });
		assert.deepEqual(parseCallback("/callback?error=access_denied&state=s1", "s1"), { kind: "error", error: "access_denied" });
		assert.deepEqual(parseCallback("/callback?state=s1", "s1"), { kind: "error", error: "missing_code" });
	});
	it("device names drop control characters and keep at most 64 code points", () => {
		assert.equal(deviceName("my\u0000-pc\n", "win32"), "my-pc");
		assert.equal(Array.from(deviceName("机".repeat(80), "win32")).length, 64);
		assert.equal(deviceName("", "darwin"), "Lumen Study (darwin)");
	});
});

describe("response validation", () => {
	const hub = "https://hub.example.test";
	const doc = { authorization_endpoint: `${hub}/api/auth/oauth2/authorize`, token_endpoint: `${hub}/api/auth/oauth2/token`, revocation_endpoint: `${hub}/api/auth/oauth2/revoke`, userinfo_endpoint: `${hub}/api/auth/oauth2/userinfo`, code_challenge_methods_supported: ["S256"] };
	it("discovery endpoints must live on the Hub's own origin and support S256", () => {
		assert.deepEqual(validateDiscovery(doc, hub), { authorizationEndpoint: doc.authorization_endpoint, tokenEndpoint: doc.token_endpoint, revocationEndpoint: doc.revocation_endpoint, userinfoEndpoint: doc.userinfo_endpoint });
		assert.throws(() => validateDiscovery({ ...doc, userinfo_endpoint: "https://evil.example.test/userinfo" }, hub));
		assert.throws(() => validateDiscovery({ ...doc, token_endpoint: "https://evil.example.test/token" }, hub));
		assert.throws(() => validateDiscovery({ ...doc, authorization_endpoint: undefined }, hub));
		assert.throws(() => validateDiscovery({ ...doc, code_challenge_methods_supported: ["plain"] }, hub));
		assert.equal(validateDiscovery({ ...doc, revocation_endpoint: undefined }, hub).revocationEndpoint, null);
	});
	it("the authorize URL carries the public client, loopback redirect, S256 challenge and device name", () => {
		const url = new URL(authorizeUrl(validateDiscovery(doc, hub), { redirectUri: "http://127.0.0.1:5555/callback", challenge: "ch", state: "st", deviceName: "pc" }));
		assert.equal(url.searchParams.get("client_id"), "lumen-desktop");
		assert.equal(url.searchParams.get("scope"), "openid profile offline_access");
		assert.equal(url.searchParams.get("response_type"), "code");
		assert.equal(url.searchParams.get("code_challenge_method"), "S256");
		assert.equal(url.searchParams.get("redirect_uri"), "http://127.0.0.1:5555/callback");
		assert.equal(url.searchParams.get("device_name"), "pc");
		assert.equal(url.searchParams.get("state"), "st");
	});
	it("token responses: bearer only, expiry from expires_in, a refresh without a new refresh token keeps the old one", () => {
		const first = validateTokenResponse({ access_token: "a1", refresh_token: "r1", token_type: "Bearer", expires_in: 60 }, 1000);
		assert.deepEqual(first, { accessToken: "a1", refreshToken: "r1", accessExpiresAt: 61_000, deviceRegistered: false });
		const rotated = validateTokenResponse({ access_token: "a2", refresh_token: "r2" }, 0, { ...first, deviceRegistered: true });
		assert.equal(rotated.refreshToken, "r2");
		assert.equal(rotated.deviceRegistered, true);
		assert.equal(validateTokenResponse({ access_token: "a3" }, 0, rotated).refreshToken, "r2");
		assert.throws(() => validateTokenResponse({ access_token: "a", token_type: "mac" }, 0));
		assert.throws(() => validateTokenResponse({ access_token: "" }, 0));
		assert.throws(() => validateTokenResponse({ access_token: "a", refresh_token: "has space" }, 0));
	});
	it("ID token claims are read for display only, and garbage is null", () => {
		const token = `x.${Buffer.from(JSON.stringify({ sub: "u1", preferred_username: "amy" })).toString("base64url")}.`;
		assert.deepEqual(idTokenClaims(token), { sub: "u1", name: "amy", email: null });
		assert.equal(idTokenClaims("nope"), null);
		assert.equal(idTokenClaims(undefined), null);
	});
	it("userinfo fills in the name and email; another subject or garbage is ignored", () => {
		assert.deepEqual(mergeUserinfo({ sub: "u1", name: null, email: null }, { sub: "u1", name: "Amy" }), { sub: "u1", name: "Amy", email: null });
		assert.deepEqual(mergeUserinfo({ sub: "u1", name: "amy", email: null }, { sub: "u2", name: "Mallory" }), { sub: "u1", name: "amy", email: null });
		assert.deepEqual(mergeUserinfo({ sub: "u1", name: "amy", email: null }, null), { sub: "u1", name: "amy", email: null });
		assert.deepEqual(mergeUserinfo(null, { sub: "u1", name: "Amy", email: "a@x.test" }), { sub: "u1", name: "Amy", email: "a@x.test" });
	});
	it("admission answers: three statuses, reasons fall back between languages, bad dates dropped", () => {
		assert.deepEqual(validateAdmission({ status: "active", checkedAt: "2026-12-07T00:00:00Z", graceDays: 7 }), { status: "active", reason: null, banExpiresAt: null, checkedAt: "2026-12-07T00:00:00Z", graceDays: 7 });
		const banned = validateAdmission({ status: "banned", reason: { en: "Spam" }, banExpiresAt: "2027-01-01T00:00:00Z" });
		assert.deepEqual(banned.reason, { zh: "Spam", en: "Spam" });
		assert.equal(banned.banExpiresAt, "2027-01-01T00:00:00.000Z");
		assert.equal(validateAdmission({ status: "banned", banExpiresAt: "someday" }).banExpiresAt, null);
		assert.equal(validateAdmission({ status: "revoked", graceDays: 999 }).graceDays, 7);
		assert.throws(() => validateAdmission({ status: "ok" }));
		assert.throws(() => validateAdmission(null));
	});
});

describe("admission decisions and the 7-day grace", () => {
	const now = Date.parse("2026-12-07T12:00:00Z");
	const session = (lastAdmittedAt: number | null) => ({ lastAdmittedAt, graceDays: 7 });
	it("grace: up to 7 days back, not from the future", () => {
		assert.equal(withinGrace(now - 7 * DAY_MS, now), true);
		assert.equal(withinGrace(now - 7 * DAY_MS - 1, now), false);
		assert.equal(withinGrace(now + 60_000, now), true, "small clock differences are tolerated");
		assert.equal(withinGrace(now + DAY_MS, now), false);
		assert.equal(withinGrace(null, now), false);
	});
	it("active opens, banned shows the ban, revoked asks to sign in", () => {
		const ban = { status: "banned", reason: { zh: "原因", en: "Reason" }, banExpiresAt: null };
		assert.deepEqual(decide({ kind: "admission", admission: { status: "active" } }, session(null), now), { action: "open" });
		assert.deepEqual(decide({ kind: "admission", admission: ban }, session(now), now), { action: "gate", screen: "banned", ban: { reason: ban.reason, expiresAt: null } });
		assert.deepEqual(decide({ kind: "admission", admission: { status: "revoked" } }, session(now), now), { action: "gate", screen: "signin" });
		assert.deepEqual(decide({ kind: "signin" }, session(now), now), { action: "gate", screen: "signin" });
	});
	it("an unreachable Hub opens within grace and asks to connect beyond it", () => {
		assert.deepEqual(decide({ kind: "unreachable" }, session(now - 6 * DAY_MS), now), { action: "open" });
		assert.deepEqual(decide({ kind: "unreachable" }, session(now - 8 * DAY_MS), now), { action: "gate", screen: "offline" });
		assert.deepEqual(decide({ kind: "unreachable" }, session(null), now), { action: "gate", screen: "offline" });
		assert.deepEqual(decide({ kind: "unreachable" }, { lastAdmittedAt: now - 2 * DAY_MS, graceDays: 1 }, now), { action: "gate", screen: "offline" });
	});
});

describe("the session file", () => {
	let dir: string;
	beforeEach(async () => { dir = await mkdtemp(path.join(tmpdir(), "lh-hub-")); });
	after(async () => { if (dir) await rm(dir, { recursive: true, force: true }); });

	it("normalizes piece by piece: a bad deviceId becomes a new device, bad tokens sign out", () => {
		const fresh = normalizeSession({ deviceId: "nope" }, () => UUID);
		assert.equal(fresh.deviceId, UUID);
		assert.equal(fresh.tokens, null);
		const tokens = { accessToken: "a", refreshToken: "r", accessExpiresAt: null, deviceRegistered: true };
		const kept = normalizeSession({ deviceId: UUID.toUpperCase(), hubUrl: "https://h", tokens, lastAdmittedAt: 5, account: { sub: "s", name: null, email: null } }, () => "x");
		assert.equal(kept.deviceId, UUID);
		assert.deepEqual(kept.tokens, tokens);
		assert.equal(kept.lastAdmittedAt, 5);
		const broken = normalizeSession({ deviceId: UUID, hubUrl: "https://h", tokens: { accessToken: 3 }, lastAdmittedAt: 5 }, () => "x");
		assert.equal(broken.tokens, null);
		assert.equal(broken.lastAdmittedAt, null, "no grace without a sign-in");
		assert.deepEqual(signedOut(kept), { ...kept, hubUrl: null, tokens: null, account: null, lastAdmittedAt: null });
	});

	it("writes atomically, owner-only, and leaves no temporary file", async () => {
		const file = path.join(dir, "nested", "hub-session.json");
		const store = sessionFile(file);
		assert.equal(await store.read(), null);
		await store.write({ version: 1, deviceId: UUID });
		await store.write({ version: 1, deviceId: UUID, n: 2 });
		assert.deepEqual(await store.read(), { version: 1, deviceId: UUID, n: 2 });
		const { readdir } = await import("node:fs/promises");
		assert.deepEqual(await readdir(path.dirname(file)), ["hub-session.json"]);
		if (process.platform !== "win32") assert.equal((await stat(file)).mode & 0o777, 0o600);
		await writeFile(file, "{corrupt");
		await assert.rejects(store.read(), { code: "storage" });
	});
});

// ─── The client against the mock Hub ────────────────────────────────────────

type Mock = Awaited<ReturnType<typeof startMockHub>>;

describe("hub client end to end (mock Hub)", () => {
	let hub: Mock;
	let dir: string;
	let clock = Date.parse("2026-12-07T12:00:00Z");
	const logs: string[] = [];
	const opened: string[] = [];

	before(async () => { hub = await startMockHub(); });
	after(async () => { await hub.close(); if (dir) await rm(dir, { recursive: true, force: true }); });
	beforeEach(async () => {
		dir = await mkdtemp(path.join(tmpdir(), "lh-hub-e2e-"));
		Object.assign(hub.control, { status: "active", reason: null, banExpiresAt: null, down: false, deny: false });
		logs.length = 0; opened.length = 0;
	});

	/** The "browser": GET the authorize URL, follow its redirect to the loopback. */
	async function browser(target: string) {
		opened.push(target);
		const answer = await fetch(target, { redirect: "manual" });
		const location = answer.headers.get("location");
		if (location) await (await fetch(location)).text();
	}

	function client(options: Record<string, unknown> = {}) {
		return createHubClient({
			fetch, hubUrl: hub.url, file: path.join(dir, "hub-session.json"),
			openExternal: async (target: string) => { void browser(target); },
			hostname: "Test-PC", platform: "win32", appVersion: "9.9.9",
			callbackPage: (kind: string) => `<p>${kind}</p>`,
			log: (line: string) => logs.push(line), now: () => clock,
			...options,
		});
	}
	const saved = async () => JSON.parse(await readFile(path.join(dir, "hub-session.json"), "utf8"));

	it("signs in through the browser, registers the device and is admitted", async () => {
		const c = client();
		await c.load();
		assert.equal(c.signedIn(), false);
		assert.deepEqual(await c.check(), { kind: "signin" });
		const outcome = await c.signIn();
		assert.equal(outcome.kind, "admission");
		assert.equal(outcome.admission.status, "active");
		assert.deepEqual(c.decide(outcome), { action: "open" });
		const file = await saved();
		assert.match(file.deviceId, /^[0-9a-f-]{36}$/);
		assert.equal(file.hubUrl, hub.url);
		assert.equal(file.tokens.deviceRegistered, true);
		assert.equal(file.lastAdmittedAt, clock);
		assert.deepEqual(c.account(), { sub: "user-1", name: "Mock Learner", email: "learner@example.test" });
		const device = [...hub.devices.values()].find((d) => d.deviceId === file.deviceId);
		assert.deepEqual({ ...device }, { deviceId: file.deviceId, name: "Test-PC", os: "win32", appVersion: "9.9.9", sub: "user-1" });
		assert.equal(hub.lastDeviceName(), "Test-PC");
		const url = new URL(opened[0]!);
		assert.match(url.searchParams.get("redirect_uri")!, /^http:\/\/127\.0\.0\.1:\d+\/callback$/);
		assert.ok(!logs.join("\n").includes(file.tokens.accessToken) && !logs.join("\n").includes(file.tokens.refreshToken), "tokens never reach the log");
	});

	it("an expired access token refreshes once; the rotated refresh token is stored and the old one is dead", async () => {
		const c = client();
		await c.load(); await c.signIn();
		const before = (await saved()).tokens;
		await fetch(`${hub.url}/__mock/control`, { method: "POST", body: JSON.stringify({ expireAccess: true }) });
		const refreshes = hub.counters.tokenRefresh;
		const outcome = await c.check();
		assert.equal(outcome.kind, "admission");
		assert.equal(hub.counters.tokenRefresh, refreshes + 1);
		const after = (await saved()).tokens;
		assert.notEqual(after.accessToken, before.accessToken);
		assert.notEqual(after.refreshToken, before.refreshToken);
		assert.equal(hub.refresh.has(before.refreshToken), false);
		assert.equal(after.deviceRegistered, true);
	});

	it("a dead refresh token signs out but keeps the deviceId", async () => {
		const c = client();
		await c.load(); await c.signIn();
		const deviceId = (await saved()).deviceId;
		await fetch(`${hub.url}/__mock/control`, { method: "POST", body: JSON.stringify({ expireAccess: true, killRefresh: true }) });
		assert.deepEqual(await c.check(), { kind: "signin" });
		const file = await saved();
		assert.equal(file.tokens, null);
		assert.equal(file.lastAdmittedAt, null);
		assert.equal(file.deviceId, deviceId);
		assert.equal(c.signedIn(), false);
	});

	it("concurrent checks share one refresh", async () => {
		const c = client();
		await c.load(); await c.signIn();
		await fetch(`${hub.url}/__mock/control`, { method: "POST", body: JSON.stringify({ expireAccess: true }) });
		const refreshes = hub.counters.tokenRefresh;
		const outcomes = await Promise.all([c.check(), c.check(), c.check()]);
		assert.deepEqual(outcomes.map((o) => o.kind), ["admission", "admission", "admission"]);
		assert.equal(hub.counters.tokenRefresh, refreshes + 1);
	});

	it("banned: shows the ban and ends the grace; revoked: clears the tokens", async () => {
		const c = client();
		await c.load(); await c.signIn();
		Object.assign(hub.control, { status: "banned", reason: { zh: "刷接口", en: "API abuse" }, banExpiresAt: "2027-01-01T00:00:00Z" });
		const banned = await c.check();
		assert.deepEqual(c.decide(banned), { action: "gate", screen: "banned", ban: { reason: { zh: "刷接口", en: "API abuse" }, expiresAt: "2027-01-01T00:00:00.000Z" } });
		assert.equal((await saved()).lastAdmittedAt, null);
		assert.ok((await saved()).tokens, "a banned session keeps its tokens for sign-out and re-checks");
		hub.control.down = true;
		assert.deepEqual(c.decide(await c.check()), { action: "gate", screen: "offline" }, "no grace after a ban");
		Object.assign(hub.control, { down: false, status: "revoked" });
		assert.deepEqual(c.decide(await c.check()), { action: "gate", screen: "signin" });
		assert.equal((await saved()).tokens, null);
	});

	it("a device that moved to another account is registered again, then admitted", async () => {
		const c = client();
		await c.load(); await c.signIn();
		const deviceId = (await saved()).deviceId;
		hub.devices.set(deviceId, { ...hub.devices.get(deviceId)!, sub: "someone-else" });
		const registrations = hub.counters.devices;
		const outcome = await c.check();
		assert.equal(outcome.kind, "admission");
		assert.equal(outcome.admission.status, "active");
		assert.equal(hub.counters.devices, registrations + 1);
		assert.equal(hub.devices.get(deviceId)!.sub, "user-1");
		assert.equal((await saved()).tokens.deviceRegistered, true);
	});

	it("a banned account that cannot register its device still sees the ban", async () => {
		Object.assign(hub.control, { status: "banned", reason: { zh: "刷接口", en: "API abuse" }, banExpiresAt: "2027-01-01T00:00:00Z" });
		const c = client();
		await c.load();
		const outcome = await c.signIn();
		assert.equal(c.decide(outcome).screen, "banned");
		assert.equal((await saved()).tokens.deviceRegistered, false);
	});

	it("an unreachable Hub keeps the session and counts the grace from the last admission", async () => {
		const c = client();
		await c.load(); await c.signIn();
		hub.control.down = true;
		const start = clock;
		try {
			clock = start + 6 * DAY_MS;
			assert.deepEqual(c.decide(await c.check()), { action: "open" });
			clock = start + 8 * DAY_MS;
			assert.deepEqual(c.decide(await c.check()), { action: "gate", screen: "offline" });
			assert.ok((await saved()).tokens);
			hub.control.down = false;
			assert.deepEqual(c.decide(await c.check()), { action: "open" });
			assert.equal((await saved()).lastAdmittedAt, start + 8 * DAY_MS);
		} finally { clock = start; }
	});

	it("an unreachable Hub at sign-in is a coded error, not a hang", async () => {
		hub.control.down = true;
		const c = client();
		await c.load();
		await assert.rejects(c.signIn(), { code: "unreachable" });
	});

	it("sign-out revokes the refresh token, forgets the tokens and keeps the deviceId", async () => {
		const c = client();
		await c.load(); await c.signIn();
		const { deviceId, tokens } = await saved();
		const revokes = hub.counters.revoke;
		await c.signOut();
		assert.equal(hub.counters.revoke, revokes + 1);
		assert.equal(hub.refresh.has(tokens.refreshToken), false);
		const file = await saved();
		assert.equal(file.tokens, null);
		assert.equal(file.deviceId, deviceId);
		// A second client (the next launch) sees the same device, signed out.
		const next = client();
		await next.load();
		assert.equal(next.signedIn(), false);
		assert.equal(next.session().deviceId, deviceId);
	});

	it("sign-out still forgets the tokens when the Hub is down", async () => {
		const c = client();
		await c.load(); await c.signIn();
		hub.control.down = true;
		await c.signOut();
		assert.equal((await saved()).tokens, null);
	});

	it("tokens from another Hub are never sent to this one", async () => {
		const c = client();
		await c.load(); await c.signIn();
		const other = client({ hubUrl: "http://127.0.0.1:9" });
		await other.load();
		assert.equal(other.signedIn(), false);
		assert.deepEqual(await other.check(), { kind: "signin" });
	});

	it("a declined authorization and a cancelled wait are coded errors", async () => {
		hub.control.deny = true;
		const c = client();
		await c.load();
		await assert.rejects(c.signIn(), { code: "denied" });
		hub.control.deny = false;
		const abort = new AbortController();
		const waiting = client({ openExternal: async () => { setTimeout(() => abort.abort(), 20); } });
		await waiting.load();
		await assert.rejects(waiting.signIn({ signal: abort.signal }), { code: "cancelled" });
	});

	it("the loopback ignores a wrong state and other paths, then accepts the real callback", async () => {
		let redirect = "";
		const c = client({
			openExternal: async (target: string) => {
				const answer = await fetch(target, { redirect: "manual" });
				redirect = answer.headers.get("location")!;
				const forged = new URL(redirect); forged.searchParams.set("state", "forged");
				assert.equal((await fetch(forged)).status, 400);
				assert.equal((await fetch(new URL("/favicon.ico", redirect))).status, 404);
				setTimeout(() => void fetch(redirect).then((r) => r.text()), 10);
			},
		});
		await c.load();
		const outcome = await c.signIn();
		assert.equal(outcome.kind, "admission");
	});

	it("a sign-in that is never completed times out", async () => {
		const c = client({ openExternal: async () => {}, signInTimeoutMs: 50 });
		await c.load();
		await assert.rejects(c.signIn(), { code: "timeout" });
	});
});
