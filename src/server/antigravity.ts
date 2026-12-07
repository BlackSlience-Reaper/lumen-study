import { antigravityModels, refreshAntigravityModels } from "../agent/antigravity/catalog.ts";
import { inspectAgyInstallation } from "../agent/antigravity/installation.ts";
import { readAgyUsage } from "../agent/antigravity/usage.ts";
import type { AntigravityAccountStatus, AntigravityStatus } from "../core/contracts/antigravity.ts";
import type { AntigravityStatusStorage, CachedAntigravityStatus } from "../store/antigravity-status.ts";
import { antigravityEnabled } from "./antigravity-config.ts";
import { initAuthEnv } from "./keys.ts";
import { subscriptionRequestOrigin } from "./web-subscription-http.ts";

const HEADERS = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const REFUSAL = "Antigravity checks require a same-origin Lumen Study request.";
export const ANTIGRAVITY_STATUS_TTL_MS = 5 * 60_000;

export type AntigravityStatusBody = AntigravityStatus & { account: AntigravityAccountStatus | null };
export type AntigravityCacheState = "hit" | "stale" | "miss" | "revalidated";

const STATE_KEY = Symbol.for("lh.antigravity.status");
type CacheStore = {
	record?: CachedAntigravityStatus | null;
	storage?: AntigravityStatusStorage;
	inflight?: Promise<AntigravityStatusBody>;
};
/** On globalThis: Next compiles each route entry separately, and they must share one cache. */
const cacheStore = (): CacheStore => ((globalThis as typeof globalThis & { [STATE_KEY]?: CacheStore })[STATE_KEY] ??= {});

export function configureAntigravityStatusStorage(storage: AntigravityStatusStorage): void {
	const current = cacheStore();
	if (current.storage) return;
	current.storage = storage;
	if (current.record === undefined) current.record = storage.load();
}

/** Test seam: forget cached status, disk storage and inflight probe. */
export function resetAntigravityStatusCache(): void {
	const current = cacheStore();
	current.record = undefined;
	current.storage = undefined;
	current.inflight = undefined;
}

/** Live CLI probe: version, then (only when meeting minimum) usage and model list.
 *  When saved models already exist and `check` is false, `agy models` refreshes in
 *  the background instead of blocking the status response. */
export async function probeAntigravityStatus(check: boolean): Promise<AntigravityStatusBody> {
	// Provenance first: no CLI child may receive keys injected by the key store.
	initAuthEnv();
	const installation = await inspectAgyInstallation();
	if (installation.state !== "meets-minimum") return { ...installation, account: null };
	const hasModels = antigravityModels().length > 0;
	const modelsRefresh = refreshAntigravityModels(check);
	const usage = await (hasModels && !check
		? (void modelsRefresh, readAgyUsage())
		: Promise.all([readAgyUsage(), modelsRefresh]).then(([reading]) => reading));
	return { ...installation, account: { state: usage ? "signed-in" : "unknown", usage: usage ?? [], models: antigravityModels().length } };
}

function isSignedIn(status: AntigravityStatusBody | null | undefined): boolean {
	return status?.state === "meets-minimum" && status.account?.state === "signed-in";
}

function saveRecord(current: CacheStore, status: AntigravityStatusBody, updatedAt: number, force: boolean): AntigravityStatusBody {
	const prev = current.record?.status;
	// A background refresh that hits a transient CLI/network hiccup keeps the
	// last good signed-in reading rather than wiping the UI.
	if (!force && isSignedIn(prev) && !isSignedIn(status) && status.state !== "not-found") {
		return prev!;
	}
	const record: CachedAntigravityStatus = { status, updatedAt };
	current.record = record;
	if (status.state !== "version-unchecked") {
		try {
			current.storage?.save(record);
		} catch (error) {
			console.error("Could not save the Antigravity status cache:", error);
		}
	}
	return status;
}

function startRefresh(
	current: CacheStore,
	force: boolean,
	probe: (check: boolean) => Promise<AntigravityStatusBody>,
	now: () => number,
): Promise<AntigravityStatusBody> {
	if (current.inflight && !force) return current.inflight;
	let task: Promise<AntigravityStatusBody> | undefined;
	task = (async () => {
		try {
			const fresh = await probe(force);
			return saveRecord(current, fresh, now(), force);
		} finally {
			if (current.inflight === task) current.inflight = undefined;
		}
	})();
	current.inflight = task;
	return task;
}

/** Stale-while-revalidate status read:
 *  - `check`: force a live probe (used by "Check again").
 *  - `wait`: join an inflight background refresh (used after a "stale" reply).
 *  - default: return memory/disk cache immediately when present; trigger a
 *    silent background refresh when older than ANTIGRAVITY_STATUS_TTL_MS. */
export async function readAntigravityStatus(
	options: { check?: boolean; wait?: boolean } = {},
	probe: (check: boolean) => Promise<AntigravityStatusBody> = probeAntigravityStatus,
	now: () => number = Date.now,
): Promise<{ body: AntigravityStatusBody; cache: AntigravityCacheState }> {
	const current = cacheStore();
	if (current.record === undefined) current.record = current.storage?.load() ?? null;
	if (options.check) {
		return { body: await startRefresh(current, true, probe, now), cache: "miss" };
	}
	if (options.wait && current.inflight) {
		return { body: await current.inflight, cache: "revalidated" };
	}
	if (current.record) {
		if (now() - current.record.updatedAt < ANTIGRAVITY_STATUS_TTL_MS) {
			return { body: current.record.status, cache: "hit" };
		}
		if (options.wait) {
			return { body: await startRefresh(current, false, probe, now), cache: "revalidated" };
		}
		void startRefresh(current, false, probe, now).catch(() => {});
		return { body: current.record.status, cache: "stale" };
	}
	return { body: await startRefresh(current, false, probe, now), cache: "miss" };
}

export async function antigravityStatus(check: boolean): Promise<AntigravityStatusBody> {
	return (await readAntigravityStatus({ check })).body;
}

/** GET /api/antigravity (`?check=1` after "Check again", `?wait=1` to await a
 *  stale background refresh). Same-origin browser intent, not user
 *  authentication: no CORS grants, and an ordinary image or subresource request
 *  cannot start the CLI. */
export async function antigravityStatusResponse(
	request: Request,
	read: (check: boolean) => Promise<AntigravityStatusBody> = antigravityStatus,
	enabled = antigravityEnabled,
): Promise<Response> {
	const refuse = (message: string, status: number) => Response.json({ error: message }, { status, headers: HEADERS });
	if (request.method !== "GET") return refuse(REFUSAL, 403);
	const origin = subscriptionRequestOrigin(request);
	const supplied = request.headers.get("origin");
	if (!origin || request.headers.get("x-lumen-study-antigravity") !== "1" || request.headers.get("sec-fetch-site") === "cross-site" || (supplied !== null && supplied !== origin)) return refuse(REFUSAL, 403);
	if (!enabled()) return refuse("Antigravity is disabled.", 403);
	const params = new URL(request.url).searchParams;
	const check = params.get("check") === "1";
	const wait = params.get("wait") === "1";
	if (read !== antigravityStatus) {
		return Response.json(await read(check), { headers: HEADERS });
	}
	const { body, cache } = await readAntigravityStatus({ check, wait });
	return Response.json(body, { headers: { ...HEADERS, "X-Lumen-Study-Cache": cache } });
}
