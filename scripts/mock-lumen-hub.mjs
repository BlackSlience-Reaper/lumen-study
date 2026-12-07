#!/usr/bin/env node
/**
 * A local stand-in for Lumen Hub's desktop contract (spec v2 §2.5–2.6), for
 * testing the desktop admission gate without the real Hub:
 *
 *   node scripts/mock-lumen-hub.mjs [port]
 *   LH_HUB_GATE=1 LH_HUB_URL=http://127.0.0.1:<port> <run the desktop app>
 *
 * Implements discovery, an authorize endpoint that approves at once
 * (redirecting to the loopback callback), the token endpoint (authorization
 * code + PKCE S256, refresh with rotation), revocation, device registration
 * and admission. POST /__mock/control switches its behavior:
 *
 *   { "status": "active" | "banned" | "revoked",
 *     "reason": { "zh": "...", "en": "..." } | null, "banExpiresAt": ISO | null,
 *     "down": true          → every endpoint answers 503,
 *     "deny": true          → authorize answers error=access_denied,
 *     "expireAccess": true  → all current access tokens answer 401 invalid_token,
 *     "killRefresh": true   → all current refresh tokens are invalid_grant }
 *
 * GET /__mock/state returns the devices, counters and recent calls (no tokens).
 * Test-only: in-memory, loopback-only, not a security reference.
 */
import { createHash, randomBytes } from "node:crypto";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const b64url = (buf) => Buffer.from(buf).toString("base64url");

export function startMockHub({ port = 0, log = () => {} } = {}) {
	const control = { status: "active", reason: null, banExpiresAt: null, down: false, deny: false };
	const codes = new Map(); // code → { challenge, redirectUri, deviceName, expires, used }
	const access = new Map(); // token → { sub, expires }
	const refresh = new Map(); // token → { sub }
	const devices = new Map();
	const calls = [];
	const counters = { authorize: 0, tokenCode: 0, tokenRefresh: 0, revoke: 0, devices: 0, admission: 0, unauthorized: 0 };
	let lastDeviceName = null;
	let base = "";

	const json = (res, status, body, headers = {}) => {
		res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", ...headers });
		res.end(JSON.stringify(body));
	};
	const readBody = (req) => new Promise((resolve) => {
		let data = "";
		req.on("data", (chunk) => { data += chunk; });
		req.on("end", () => resolve(data));
	});
	const issue = (sub) => {
		const accessToken = b64url(randomBytes(24));
		const refreshToken = b64url(randomBytes(24));
		access.set(accessToken, { sub, expires: Date.now() + 3600_000 });
		refresh.set(refreshToken, { sub });
		const idToken = [b64url(JSON.stringify({ alg: "none" })), b64url(JSON.stringify({ sub, iss: base })), ""].join(".");
		return { access_token: accessToken, refresh_token: refreshToken, token_type: "Bearer", expires_in: 3600, id_token: idToken, scope: "openid profile offline_access" };
	};
	const bearer = (req) => {
		const match = /^Bearer (.+)$/.exec(req.headers.authorization ?? "");
		const record = match && access.get(match[1]);
		return record && record.expires > Date.now() ? record : null;
	};

	const server = http.createServer(async (req, res) => {
		const url = new URL(req.url, base);
		calls.push(`${req.method} ${url.pathname}`);
		if (calls.length > 200) calls.shift();
		log(`${req.method} ${url.pathname}`);

		if (url.pathname === "/__mock/control" && req.method === "POST") {
			const body = JSON.parse((await readBody(req)) || "{}");
			for (const key of ["status", "reason", "banExpiresAt", "down", "deny"]) if (key in body) control[key] = body[key];
			if (body.expireAccess) for (const record of access.values()) record.expires = 0;
			if (body.killRefresh) refresh.clear();
			return json(res, 200, control);
		}
		if (url.pathname === "/__mock/state") {
			return json(res, 200, { control, devices: [...devices.values()], counters, lastDeviceName, calls, liveRefreshTokens: refresh.size });
		}
		if (control.down) return json(res, 503, { error: "unavailable" });

		if (url.pathname === "/.well-known/openid-configuration") {
			return json(res, 200, {
				issuer: base,
				authorization_endpoint: `${base}/oauth2/authorize`,
				token_endpoint: `${base}/oauth2/token`,
				revocation_endpoint: `${base}/oauth2/revoke`,
				userinfo_endpoint: `${base}/oauth2/userinfo`,
				code_challenge_methods_supported: ["S256"],
				grant_types_supported: ["authorization_code", "refresh_token"],
			});
		}
		if (url.pathname === "/oauth2/authorize" && req.method === "GET") {
			counters.authorize++;
			const p = url.searchParams;
			const redirect = p.get("redirect_uri") ?? "";
			let target;
			try { target = new URL(redirect); } catch { return json(res, 400, { error: "invalid_request" }); }
			if (p.get("client_id") !== "lumen-desktop" || target.hostname !== "127.0.0.1" || target.protocol !== "http:" || target.pathname !== "/callback"
				|| p.get("response_type") !== "code" || p.get("code_challenge_method") !== "S256" || !p.get("code_challenge") || !p.get("state")) {
				return json(res, 400, { error: "invalid_request" });
			}
			lastDeviceName = p.get("device_name");
			target.searchParams.set("state", p.get("state"));
			if (control.deny) target.searchParams.set("error", "access_denied");
			else {
				const code = b64url(randomBytes(18));
				codes.set(code, { challenge: p.get("code_challenge"), redirectUri: redirect, expires: Date.now() + 60_000, used: false });
				target.searchParams.set("code", code);
			}
			res.writeHead(302, { location: target.href });
			return res.end();
		}
		if (url.pathname === "/oauth2/token" && req.method === "POST") {
			const p = new URLSearchParams(await readBody(req));
			if (p.get("client_id") !== "lumen-desktop") return json(res, 401, { error: "invalid_client" });
			if (p.get("grant_type") === "authorization_code") {
				counters.tokenCode++;
				const record = codes.get(p.get("code") ?? "");
				const verifier = p.get("code_verifier") ?? "";
				if (!record || record.used || record.expires < Date.now() || record.redirectUri !== p.get("redirect_uri")
					|| createHash("sha256").update(verifier).digest("base64url") !== record.challenge) {
					return json(res, 400, { error: "invalid_grant" });
				}
				record.used = true;
				return json(res, 200, issue("user-1"));
			}
			if (p.get("grant_type") === "refresh_token") {
				counters.tokenRefresh++;
				const token = p.get("refresh_token") ?? "";
				const record = refresh.get(token);
				if (!record) return json(res, 400, { error: "invalid_grant" });
				refresh.delete(token); // rotation: the old refresh token dies
				const { id_token: _id, ...rest } = issue(record.sub);
				return json(res, 200, rest);
			}
			return json(res, 400, { error: "unsupported_grant_type" });
		}
		// Like the real Hub: profile claims come from userinfo, not the ID token.
		if (url.pathname === "/oauth2/userinfo" && req.method === "GET") {
			const who = bearer(req);
			if (!who) return json(res, 401, { error: "invalid_token" });
			return json(res, 200, { sub: who.sub, name: "Mock Learner", email: "learner@example.test" });
		}
		if (url.pathname === "/oauth2/revoke" && req.method === "POST") {
			counters.revoke++;
			const p = new URLSearchParams(await readBody(req));
			refresh.delete(p.get("token") ?? "");
			access.delete(p.get("token") ?? "");
			res.writeHead(200); return res.end();
		}
		if (url.pathname === "/api/v1/desktop/devices" && req.method === "POST") {
			counters.devices++;
			const who = bearer(req);
			if (!who) { counters.unauthorized++; return json(res, 401, { error: "invalid_token" }, { "www-authenticate": 'Bearer error="invalid_token"' }); }
			const body = JSON.parse((await readBody(req)) || "{}");
			if (control.status === "banned") return json(res, 403, { error: "banned", reason: control.reason, banExpiresAt: control.banExpiresAt });
			devices.set(body.deviceId, { deviceId: body.deviceId, name: body.name, os: body.os, appVersion: body.appVersion, sub: who.sub });
			return json(res, 200, { deviceId: body.deviceId, registeredAt: new Date().toISOString() });
		}
		if (url.pathname === "/api/v1/desktop/admission" && req.method === "POST") {
			counters.admission++;
			const who = bearer(req);
			if (!who) { counters.unauthorized++; return json(res, 401, { error: "invalid_token" }, { "www-authenticate": 'Bearer error="invalid_token"' }); }
			const body = JSON.parse((await readBody(req)) || "{}");
			// Like the real Hub: a banned account is told so even for an unregistered device.
			if (control.status !== "banned" && devices.get(body.deviceId)?.sub !== who.sub) return json(res, 404, { error: "device_not_registered" });
			return json(res, 200, {
				status: control.status,
				...(control.status === "banned" ? { reason: control.reason, banExpiresAt: control.banExpiresAt } : {}),
				checkedAt: new Date().toISOString(),
				graceDays: 7,
			});
		}
		if (/^\/(zh|en)\/privacy$/.test(url.pathname)) {
			res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
			return res.end("<!doctype html><title>Privacy (mock)</title><h1>Mock Lumen Hub privacy page</h1>");
		}
		json(res, 404, { error: "not_found" });
	});

	return new Promise((resolve) => {
		server.listen(port, "127.0.0.1", () => {
			base = `http://127.0.0.1:${server.address().port}`;
			resolve({ url: base, server, control, devices, counters, codes, access, refresh, lastDeviceName: () => lastDeviceName, close: () => new Promise((done) => { server.closeAllConnections?.(); server.close(() => done()); }) });
		});
	});
}

if (process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()) {
	const hub = await startMockHub({ port: Number(process.argv[2] ?? 4020), log: (line) => console.log(line) });
	console.log(`MOCK_HUB ${hub.url}`);
}
