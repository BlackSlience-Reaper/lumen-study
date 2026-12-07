"use strict";
/**
 * Lumen Hub sign-in and admission (spec v2 §2.5–2.6, owner 2026-12-07).
 *
 * Official release builds must be signed in to a Lumen Hub account and
 * admitted by the Hub before the app's main window opens. This module is the
 * protocol half: no Electron imports — main.cjs injects fetch (Electron's
 * net.fetch, which follows the system proxy), the browser opener and the
 * clock, so every rule here runs in plain Node tests.
 *
 *   sign-in   OAuth 2.0 authorization code + PKCE S256 + a loopback
 *             redirect on 127.0.0.1 (RFC 8252), public client
 *             "lumen-desktop", scope "openid profile offline_access".
 *   devices   POST /api/v1/desktop/devices once per sign-in.
 *   admission POST /api/v1/desktop/admission at every launch and every 24 h:
 *             active | banned | revoked. A 401 refreshes the access token
 *             once (refresh tokens rotate: the new one is stored before use).
 *   grace     When the Hub cannot be reached, the last successful admission
 *             counts for graceDays (7); after that the app asks to connect.
 *
 * userData/hub-session.json holds the tokens, the per-install deviceId (kept
 * across sign-out) and lastAdmittedAt — owner-only, replaced atomically, the
 * same plain-file pattern as subscription-store.cjs. Tokens never reach a
 * log line, and they are only ever sent to the Hub they were issued by.
 */
const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const http = require("node:http");
const path = require("node:path");

const CLIENT_ID = "lumen-desktop";
const SCOPE = "openid profile offline_access";
const DEFAULT_HUB_URL = "https://hub.lumenstudy.dpdns.org";
const SESSION_FILE = "hub-session.json";
const GRACE_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;
/** A small allowance for clocks that differ by seconds, not a grace extension. */
const CLOCK_SKEW_MS = 5 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 15_000;
const SIGN_IN_TIMEOUT_MS = 10 * 60 * 1000;
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const STATUSES = ["active", "banned", "revoked"];

const failure = (code, message = code) => Object.assign(new Error(message), { code });
const nonempty = (value) => typeof value === "string" && value.length > 0 && value.length <= 8192 && !/[\x00-\x20\x7f]/.test(value);

/** Off in every build while sign-in is optional (owner, 2026-12-07: the
 * internal beta needs no Lumen Hub account and the plugin marketplace is
 * closed, so the desktop app makes no Hub calls). LH_HUB_GATE=1 turns it on
 * anywhere, for testing. The other inputs stay so the release rule can come
 * back without touching the callers. */
function gateApplies({ env }) {
	return env?.LH_HUB_GATE === "1";
}

/** The environment hubBaseUrl may read. An official release build (packaged,
 * not lhLocalBuild, not the dev shell) ignores LH_HUB_URL: a variable must not
 * be enough to point a release at a Hub that admits everyone (owner,
 * 2026-12-07). Testing a packaged build against a mock uses a local build. */
function hubUrlEnv({ devUrl, isPackaged, localBuild, env }) {
	const officialRelease = !devUrl && isPackaged === true && !localBuild;
	return officialRelease ? {} : env;
}

/** The Hub origin (+ optional path prefix), without a trailing slash.
 * LH_HUB_URL overrides package.json's lumenHubUrl, which overrides the
 * default. https only; plain http is allowed for a loopback test Hub. */
function hubBaseUrl(env, configured) {
	const raw = (typeof env?.LH_HUB_URL === "string" && env.LH_HUB_URL.trim()) || (typeof configured === "string" && configured.trim()) || DEFAULT_HUB_URL;
	let url;
	try { url = new URL(raw); } catch { throw failure("hub-url", "Lumen Hub URL is not a URL"); }
	const loopback = url.hostname === "127.0.0.1" || url.hostname === "localhost" || url.hostname === "[::1]";
	if (url.username || url.password || url.search || url.hash) throw failure("hub-url", "Lumen Hub URL must be a plain origin");
	if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) throw failure("hub-url", "Lumen Hub URL must use https");
	return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
}

// ─── PKCE and state (RFC 7636) ──────────────────────────────────────────────

function pkceChallenge(verifier) {
	return crypto.createHash("sha256").update(verifier, "ascii").digest("base64url");
}

/** 32 random bytes → a 43-character verifier (the RFC's recommended size). */
function createPkce(random = crypto.randomBytes) {
	const verifier = random(32).toString("base64url");
	return { verifier, challenge: pkceChallenge(verifier), method: "S256" };
}

function createState(random = crypto.randomBytes) {
	return random(32).toString("base64url");
}

function sameSecret(a, b) {
	if (typeof a !== "string" || typeof b !== "string") return false;
	const left = Buffer.from(a), right = Buffer.from(b);
	return left.length === right.length && crypto.timingSafeEqual(left, right);
}

/** The loopback callback: only GET /callback counts; a wrong state is
 * ignored (another local process guessing), never treated as a result. */
function parseCallback(requestUrl, expectedState) {
	let url;
	try { url = new URL(requestUrl, "http://127.0.0.1"); } catch { return { kind: "ignore" }; }
	if (url.pathname !== "/callback") return { kind: "ignore" };
	if (!sameSecret(url.searchParams.get("state") ?? "", expectedState)) return { kind: "state-mismatch" };
	const error = url.searchParams.get("error");
	if (error) return { kind: "error", error: error.slice(0, 100) };
	const code = url.searchParams.get("code");
	if (!nonempty(code)) return { kind: "error", error: "missing_code" };
	return { kind: "code", code };
}

/** OS hostname for the Hub's device list: no control characters, at most
 * 64 characters (code points, so CJK names are not cut mid-character). */
function deviceName(hostname, platform) {
	const clean = Array.from(String(hostname ?? "").replace(/[\x00-\x1f\x7f]/g, "").trim()).slice(0, 64).join("");
	return clean || `Lumen Study (${platform})`;
}

// ─── Response validation ────────────────────────────────────────────────────

/** Every endpoint must live on the Hub's own origin: tokens and codes are
 * never sent anywhere a tampered discovery document points. */
function validateDiscovery(doc, hubUrl) {
	if (!doc || typeof doc !== "object") throw failure("discovery");
	const origin = new URL(hubUrl).origin;
	const endpoint = (value, required) => {
		if (value === undefined || value === null) {
			if (required) throw failure("discovery");
			return null;
		}
		let url;
		try { url = new URL(value); } catch { throw failure("discovery"); }
		if (url.origin !== origin || url.username || url.password || url.hash) throw failure("discovery");
		return url.href;
	};
	const methods = doc.code_challenge_methods_supported;
	if (methods !== undefined && !(Array.isArray(methods) && methods.includes("S256"))) throw failure("discovery");
	return {
		authorizationEndpoint: endpoint(doc.authorization_endpoint, true),
		tokenEndpoint: endpoint(doc.token_endpoint, true),
		revocationEndpoint: endpoint(doc.revocation_endpoint, false),
		userinfoEndpoint: endpoint(doc.userinfo_endpoint, false),
	};
}

function authorizeUrl(discovery, { redirectUri, challenge, state, deviceName: name }) {
	const url = new URL(discovery.authorizationEndpoint);
	url.searchParams.set("response_type", "code");
	url.searchParams.set("client_id", CLIENT_ID);
	url.searchParams.set("redirect_uri", redirectUri);
	url.searchParams.set("scope", SCOPE);
	url.searchParams.set("state", state);
	url.searchParams.set("code_challenge", challenge);
	url.searchParams.set("code_challenge_method", "S256");
	url.searchParams.set("device_name", name);
	return url.href;
}

/** Display-only claims from the ID token, which arrived straight from the
 * token endpoint over TLS. Nothing is authorized on these. */
function accountClaims(payload) {
	const text = (value) => typeof value === "string" && value.trim() ? value.trim().slice(0, 200) : null;
	const account = { sub: text(payload?.sub), name: text(payload?.name) ?? text(payload?.preferred_username), email: text(payload?.email) };
	return account.sub || account.name || account.email ? account : null;
}

function idTokenClaims(idToken) {
	if (typeof idToken !== "string") return null;
	try {
		return accountClaims(JSON.parse(Buffer.from(idToken.split(".")[1] ?? "", "base64url").toString("utf8")));
	} catch { return null; }
}

/** The ID token carries only `sub`; name and email come from userinfo
 * (OIDC Core §5.4). Display only: a userinfo answer for another subject is
 * ignored, and any failure keeps what the ID token had. */
function mergeUserinfo(account, userinfo) {
	const extra = accountClaims(userinfo);
	if (!extra || (account?.sub && extra.sub && extra.sub !== account.sub)) return account;
	return { sub: account?.sub ?? extra.sub, name: extra.name ?? account?.name ?? null, email: extra.email ?? account?.email ?? null };
}

/** A token endpoint answer → the stored token record. A refresh answer
 * without a refresh_token keeps the previous one (RFC 6749 §6). */
function validateTokenResponse(body, now, previous = null) {
	if (!body || typeof body !== "object" || !nonempty(body.access_token)) throw failure("token-response");
	if (body.token_type !== undefined && String(body.token_type).toLowerCase() !== "bearer") throw failure("token-response");
	if (body.refresh_token !== undefined && !nonempty(body.refresh_token)) throw failure("token-response");
	const expiresIn = Number(body.expires_in);
	return {
		accessToken: body.access_token,
		refreshToken: body.refresh_token ?? previous?.refreshToken ?? null,
		accessExpiresAt: Number.isFinite(expiresIn) && expiresIn > 0 ? now + expiresIn * 1000 : null,
		deviceRegistered: previous?.deviceRegistered ?? false,
	};
}

function validateAdmission(body) {
	if (!body || typeof body !== "object" || !STATUSES.includes(body.status)) throw failure("admission-response");
	let reason = null;
	if (body.reason !== undefined && body.reason !== null) {
		const text = (value) => typeof value === "string" && value.trim() ? value.trim().slice(0, 2000) : null;
		const zh = text(body.reason?.zh), en = text(body.reason?.en);
		if (zh || en) reason = { zh: zh ?? en, en: en ?? zh };
	}
	let banExpiresAt = null;
	if (typeof body.banExpiresAt === "string" && Number.isFinite(Date.parse(body.banExpiresAt))) banExpiresAt = new Date(Date.parse(body.banExpiresAt)).toISOString();
	const grace = Number(body.graceDays);
	return {
		status: body.status,
		reason,
		banExpiresAt,
		checkedAt: typeof body.checkedAt === "string" ? body.checkedAt.slice(0, 64) : null,
		graceDays: Number.isInteger(grace) && grace >= 0 && grace <= 30 ? grace : GRACE_DAYS,
	};
}

// ─── Decisions ──────────────────────────────────────────────────────────────

/** The last successful admission still counts: within graceDays, and not
 * recorded in the future (beyond small clock differences). */
function withinGrace(lastAdmittedAt, now, graceDays = GRACE_DAYS) {
	if (!Number.isFinite(lastAdmittedAt)) return false;
	const age = now - lastAdmittedAt;
	return age >= -CLOCK_SKEW_MS && age <= graceDays * DAY_MS;
}

/**
 * One check's outcome → what the app shows.
 *   outcome.kind: "admission" (with .admission) | "unreachable" | "signin"
 *   result: { action: "open" } | { action: "gate", screen: "signin" | "offline" | "banned", ban? }
 * A Hub that cannot be reached is not a verdict: within grace the app keeps
 * working, beyond it the gate asks for a connection.
 */
function decide(outcome, session, now) {
	if (outcome.kind === "admission") {
		const { admission } = outcome;
		if (admission.status === "active") return { action: "open" };
		if (admission.status === "banned") return { action: "gate", screen: "banned", ban: { reason: admission.reason, expiresAt: admission.banExpiresAt } };
		return { action: "gate", screen: "signin" };
	}
	if (outcome.kind === "unreachable") {
		return withinGrace(session?.lastAdmittedAt, now, session?.graceDays ?? GRACE_DAYS)
			? { action: "open" }
			: { action: "gate", screen: "offline" };
	}
	return { action: "gate", screen: "signin" };
}

// ─── The session file ───────────────────────────────────────────────────────

function validTokens(tokens) {
	return !!tokens && typeof tokens === "object" && nonempty(tokens.accessToken)
		&& (tokens.refreshToken === null || nonempty(tokens.refreshToken))
		&& (tokens.accessExpiresAt === null || Number.isFinite(tokens.accessExpiresAt))
		&& typeof tokens.deviceRegistered === "boolean";
}

function validAccount(account) {
	return account === null || (!!account && typeof account === "object"
		&& ["sub", "name", "email"].every((key) => account[key] === null || typeof account[key] === "string"));
}

/** A stored record → a clean session; anything malformed is dropped piece by
 * piece (a bad token record signs out, a bad deviceId makes a new device). */
function normalizeSession(raw, randomUUID) {
	const r = raw && typeof raw === "object" ? raw : {};
	const signedIn = typeof r.hubUrl === "string" && validTokens(r.tokens);
	return {
		version: 1,
		deviceId: typeof r.deviceId === "string" && UUID_V4.test(r.deviceId) ? r.deviceId.toLowerCase() : randomUUID(),
		hubUrl: signedIn ? r.hubUrl : null,
		tokens: signedIn ? r.tokens : null,
		account: signedIn && validAccount(r.account ?? null) ? r.account ?? null : null,
		lastAdmittedAt: signedIn && Number.isFinite(r.lastAdmittedAt) ? r.lastAdmittedAt : null,
		graceDays: Number.isInteger(r.graceDays) && r.graceDays >= 0 && r.graceDays <= 30 ? r.graceDays : GRACE_DAYS,
	};
}

/** The session without its tokens: sign-out, revocation, a dead refresh
 * token. The deviceId stays — it identifies this install, not the account. */
function signedOut(session) {
	return { ...session, hubUrl: null, tokens: null, account: null, lastAdmittedAt: null };
}

/** Owner-only JSON file, replaced atomically (temp + rename). */
function sessionFile(file, io = fs) {
	return {
		file,
		async read() {
			try {
				return JSON.parse(await io.readFile(file, "utf8"));
			} catch (error) {
				if (error?.code === "ENOENT") return null;
				throw failure("storage");
			}
		},
		async write(session) {
			const temporary = `${file}.${crypto.randomUUID()}.tmp`;
			let handle;
			try {
				await io.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
				handle = await io.open(temporary, "wx", 0o600);
				await handle.writeFile(`${JSON.stringify(session)}\n`);
				await handle.sync(); await handle.close(); handle = null;
				await io.rename(temporary, file);
			} catch { throw failure("storage"); }
			finally { await handle?.close().catch(() => {}); await io.unlink(temporary).catch(() => {}); }
		},
	};
}

// ─── Transport ──────────────────────────────────────────────────────────────

/** One Hub request. Network errors, timeouts and 5xx are "unreachable" —
 * the Hub gave no verdict. The body is parsed as JSON when it is JSON. */
async function hubRequest(fetchImpl, url, { method = "GET", headers = {}, body, follow = false, timeoutMs = REQUEST_TIMEOUT_MS } = {}) {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	try {
		const response = await fetchImpl(url, {
			method, body, credentials: "omit", cache: "no-store",
			redirect: follow ? "follow" : "error",
			headers: { accept: "application/json", ...headers },
			signal: controller.signal,
		});
		const text = await response.text();
		let json = null;
		try { json = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
		return { status: response.status, json };
	} catch {
		throw failure("unreachable");
	} finally {
		clearTimeout(timer);
	}
}

const form = (fields) => new URLSearchParams(Object.entries(fields).filter(([, value]) => value !== undefined && value !== null)).toString();
const FORM = { "content-type": "application/x-www-form-urlencoded" };

/** The loopback listener for one sign-in. Resolves with the code; a wrong
 * state or path gets a 4xx answer and the listener keeps waiting. */
function listenForCallback({ state, page, signal, timeoutMs = SIGN_IN_TIMEOUT_MS, createServer = http.createServer }) {
	return new Promise((resolveListening, rejectListening) => {
		if (signal?.aborted) return rejectListening(failure("cancelled"));
		let settle;
		const result = new Promise((resolve, reject) => { settle = { resolve, reject }; });
		result.catch(() => {});
		let done = false;
		const server = createServer((req, res) => {
			const parsed = req.method === "GET" ? parseCallback(req.url ?? "/", state) : { kind: "ignore" };
			const reply = (status, html) => {
				res.writeHead(status, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'" });
				res.end(html);
			};
			if (parsed.kind === "ignore") return reply(404, page("notFound"));
			if (parsed.kind === "state-mismatch") return reply(400, page("failed"));
			if (done) return reply(200, page(parsed.kind === "code" ? "done" : "failed"));
			reply(200, page(parsed.kind === "code" ? "done" : "failed"));
			finish(parsed.kind === "code" ? null : failure(parsed.error === "access_denied" ? "denied" : "authorize", parsed.error), parsed.code);
		});
		const timer = setTimeout(() => finish(failure("timeout")), timeoutMs);
		const onAbort = () => finish(failure("cancelled"));
		function finish(error, code) {
			if (done) return;
			done = true;
			clearTimeout(timer);
			signal?.removeEventListener("abort", onAbort);
			server.close();
			server.closeAllConnections?.();
			if (error) settle.reject(error); else settle.resolve(code);
		}
		signal?.addEventListener("abort", onAbort);
		server.on("error", (error) => { if (!done) { finish(failure("loopback")); rejectListening(error); } });
		server.listen(0, "127.0.0.1", () => {
			const { port } = server.address();
			resolveListening({ redirectUri: `http://127.0.0.1:${port}/callback`, result });
		});
	});
}

// ─── The client ─────────────────────────────────────────────────────────────

/**
 * deps: fetch (net.fetch), hubUrl, file (session path), openExternal(url),
 * hostname, platform, appVersion, log(line), now(), callbackPage(kind) → HTML,
 * and optionally randomBytes / randomUUID / createServer / io for tests.
 */
function createHubClient(deps) {
	const now = deps.now ?? (() => Date.now());
	const randomUUID = deps.randomUUID ?? (() => crypto.randomUUID());
	const store = sessionFile(deps.file, deps.io);
	let session = null;
	let discovery = null;
	let refreshing = null;

	async function load() {
		let raw = null;
		try { raw = await store.read(); } catch { deps.log("hub: the session file could not be read; starting signed out"); }
		session = normalizeSession(raw, randomUUID);
		// Tokens issued by another Hub (LH_HUB_URL during testing) are never sent here.
		if (session.hubUrl && session.hubUrl !== deps.hubUrl) session = signedOut(session);
		if (!raw || raw.deviceId !== session.deviceId) await save(session);
		return session;
	}

	async function save(next) {
		session = next;
		try { await store.write(next); }
		catch { deps.log("hub: the session file could not be saved"); }
	}

	async function discover() {
		if (discovery) return discovery;
		const { status, json } = await hubRequest(deps.fetch, `${deps.hubUrl}/.well-known/openid-configuration`, { follow: true });
		if (status !== 200) throw failure(status >= 500 ? "unreachable" : "discovery");
		discovery = validateDiscovery(json, deps.hubUrl);
		return discovery;
	}

	const bearer = () => ({ authorization: `Bearer ${session.tokens.accessToken}`, "content-type": "application/json" });

	/** Exchange or refresh at the token endpoint. 400/401 means the grant is
	 * dead ("signin"); anything else is the Hub being unreachable. */
	async function tokenRequest(fields, previous) {
		const { tokenEndpoint } = await discover();
		const { status, json } = await hubRequest(deps.fetch, tokenEndpoint, { method: "POST", headers: FORM, body: form({ ...fields, client_id: CLIENT_ID }) });
		if (status === 400 || status === 401) throw failure("grant", typeof json?.error === "string" ? json.error.slice(0, 60) : "grant");
		if (status !== 200) throw failure("unreachable");
		return { tokens: validateTokenResponse(json, now(), previous), json };
	}

	/** One refresh at a time; the rotated refresh token is stored before any
	 * request uses the new access token. Returns false when sign-in is needed. */
	async function refreshOnce() {
		const previous = session.tokens;
		if (!previous?.refreshToken) {
			await save(signedOut(session));
			return false;
		}
		try {
			const { tokens } = await tokenRequest({ grant_type: "refresh_token", refresh_token: previous.refreshToken }, previous);
			await save({ ...session, tokens });
			deps.log("hub: access token refreshed");
			return true;
		} catch (error) {
			if (error.code === "unreachable") throw error;
			deps.log(`hub: refresh failed (${error.code}); sign-in needed`);
			await save(signedOut(session));
			return false;
		}
	}
	function refresh() {
		if (!refreshing) refreshing = refreshOnce().finally(() => { refreshing = null; });
		return refreshing;
	}

	/** An authorized JSON POST; a 401 refreshes once and retries. A 401 on
	 * a freshly refreshed token also ends the session. */
	async function authorizedPost(pathName, payload) {
		for (let attempt = 0; ; attempt++) {
			if (!session.tokens) return { status: 401, json: null, signin: true };
			const { status, json } = await hubRequest(deps.fetch, `${deps.hubUrl}${pathName}`, { method: "POST", headers: bearer(), body: JSON.stringify(payload) });
			if (status !== 401) return { status, json };
			if (attempt === 1) {
				await save(signedOut(session));
				return { status: 401, json: null, signin: true };
			}
			if (!(await refresh())) return { status: 401, json: null, signin: true };
		}
	}

	async function registerDevice() {
		const result = await authorizedPost("/api/v1/desktop/devices", {
			deviceId: session.deviceId, name: deviceName(deps.hostname, deps.platform), os: deps.platform, appVersion: deps.appVersion,
		});
		if (result.signin) return "signin";
		// A banned account cannot register; admission then answers "banned".
		if (result.status === 403 && result.json?.error === "banned") return "banned";
		if (result.status < 200 || result.status >= 300) {
			deps.log(`hub: device registration answered ${result.status}`);
			return "unreachable";
		}
		await save({ ...session, tokens: { ...session.tokens, deviceRegistered: true } });
		deps.log("hub: device registered");
		return "ok";
	}

	/** One admission check → { kind: "admission", admission } | { kind: "unreachable" } | { kind: "signin" }. */
	async function check() {
		if (!session) await load();
		if (!session.tokens) return { kind: "signin" };
		try {
			const admit = async () => {
				if (!session.tokens.deviceRegistered) {
					const registered = await registerDevice();
					if (registered !== "ok" && registered !== "banned") return { kind: registered };
				}
				return authorizedPost("/api/v1/desktop/admission", { deviceId: session.deviceId, appVersion: deps.appVersion });
			};
			let result = await admit();
			// The device moved to another account signed in on this computer
			// since: register it again, then ask once more.
			if (result.status === 404 && result.json?.error === "device_not_registered" && session.tokens?.deviceRegistered) {
				deps.log("hub: device no longer registered to this account; registering again");
				await save({ ...session, tokens: { ...session.tokens, deviceRegistered: false } });
				result = await admit();
			}
			if (result.kind) return result;
			if (result.signin) return { kind: "signin" };
			if (result.status !== 200) {
				deps.log(`hub: admission answered ${result.status}`);
				return { kind: "unreachable" };
			}
			const admission = validateAdmission(result.json);
			deps.log(`hub: admission ${admission.status}`);
			if (admission.status === "active") await save({ ...session, lastAdmittedAt: now(), graceDays: admission.graceDays });
			else if (admission.status === "revoked") await save(signedOut(session));
			// Banned: keep the tokens (sign-out can revoke them; a later check
			// sees an expired ban) but the grace window is gone.
			else await save({ ...session, lastAdmittedAt: null });
			return { kind: "admission", admission };
		} catch (error) {
			deps.log(`hub: admission check failed (${error.code ?? "error"})`);
			return { kind: "unreachable" };
		}
	}

	/** The full browser sign-in. Resolves with check()'s outcome; rejects with
	 * a coded error ("cancelled", "timeout", "denied", "unreachable", ...). */
	async function signIn({ signal, onBrowserOpened } = {}) {
		if (!session) await load();
		const disc = await discover();
		const pkce = createPkce(deps.randomBytes);
		const state = createState(deps.randomBytes);
		// The listener lives exactly as long as this attempt, whatever ends it.
		const attempt = new AbortController();
		const forward = () => attempt.abort();
		if (signal?.aborted) throw failure("cancelled");
		signal?.addEventListener("abort", forward);
		try {
			const listener = await listenForCallback({ state, page: deps.callbackPage, signal: attempt.signal, createServer: deps.createServer, timeoutMs: deps.signInTimeoutMs });
			const target = authorizeUrl(disc, { redirectUri: listener.redirectUri, challenge: pkce.challenge, state, deviceName: deviceName(deps.hostname, deps.platform) });
			await deps.openExternal(target);
			deps.log("hub: sign-in opened in the browser");
			onBrowserOpened?.();
			const code = await listener.result;
			if (signal?.aborted) throw failure("cancelled");
			const { tokens, json } = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: listener.redirectUri, code_verifier: pkce.verifier }, null);
			let account = idTokenClaims(json.id_token);
			if (disc.userinfoEndpoint) {
				try {
					const info = await hubRequest(deps.fetch, disc.userinfoEndpoint, { headers: { authorization: `Bearer ${tokens.accessToken}` } });
					if (info.status === 200) account = mergeUserinfo(account, info.json);
				} catch { /* display only */ }
			}
			await save({ ...session, hubUrl: deps.hubUrl, tokens, account, lastAdmittedAt: null });
			deps.log("hub: signed in");
		} finally {
			signal?.removeEventListener("abort", forward);
			attempt.abort();
		}
		return check();
	}

	/** Revoke the refresh token (best effort), then forget the tokens. */
	async function signOut() {
		if (!session) await load();
		const token = session.tokens?.refreshToken ?? session.tokens?.accessToken;
		if (token) {
			try {
				const { revocationEndpoint } = await discover();
				if (revocationEndpoint) {
					const { status } = await hubRequest(deps.fetch, revocationEndpoint, {
						method: "POST", headers: FORM,
						body: form({ token, token_type_hint: session.tokens.refreshToken ? "refresh_token" : "access_token", client_id: CLIENT_ID }),
					});
					deps.log(`hub: token revocation answered ${status}`);
				}
			} catch (error) {
				deps.log(`hub: token revocation failed (${error.code ?? "error"})`);
			}
		}
		await save(signedOut(session));
		deps.log("hub: signed out");
	}

	return {
		load,
		check,
		signIn,
		signOut,
		decide: (outcome) => decide(outcome, session, now()),
		signedIn: () => !!session?.tokens,
		account: () => session?.tokens ? session.account : null,
		session: () => session,
	};
}

module.exports = {
	CLIENT_ID, SCOPE, DEFAULT_HUB_URL, SESSION_FILE, GRACE_DAYS, DAY_MS,
	gateApplies, hubUrlEnv, hubBaseUrl, pkceChallenge, createPkce, createState, parseCallback, deviceName,
	validateDiscovery, authorizeUrl, idTokenClaims, mergeUserinfo, validateTokenResponse, validateAdmission,
	withinGrace, decide, normalizeSession, signedOut, sessionFile, hubRequest, listenForCallback, createHubClient,
};
