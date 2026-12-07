import type { Api, Model } from "@earendil-works/pi-ai";
import { getBuiltinModels } from "@earendil-works/pi-ai/providers/all";
import { ANTIGRAVITY_PROVIDER } from "../../core/contracts/antigravity.ts";
import { getAgyBinary } from "./binary.ts";
import { runAgy, type RunAgy } from "./installation.ts";

export const ANTIGRAVITY_API = "antigravity-cli";

/**
 * The Antigravity model catalog is whatever `agy models` lists for the signed-in
 * account: one `id<TAB>name` line per model, the reasoning effort already part
 * of the id ("gemini-4-neon-high"). The CLI reports no limits, so each model
 * borrows the context window and output limit of the bundled catalog model its
 * id extends ("gemini-4-neon", "claude-opus-5-5"). A model with no such twin
 * (the multi-agent "Orchestrator" entries) is not offered.
 */

export type AgyModelRow = { id: string; name: string };

/** Only `id<TAB>name` lines; the CLI's progress line and anything else is skipped. */
export function parseAgyModels(stdout: string): AgyModelRow[] {
	const rows: AgyModelRow[] = [];
	for (const line of stdout.split(/\r?\n/)) {
		const [id, name, ...rest] = line.split("\t");
		if (rest.length > 0 || !id || !name?.trim() || !/^[a-z0-9][a-z0-9._-]{0,99}$/i.test(id) || name.length > 120) continue;
		if (!rows.some((row) => row.id === id)) rows.push({ id, name: name.trim() });
	}
	return rows;
}

const TWIN_PROVIDERS = ["google", "anthropic"] as const;

/** The bundled model whose id this one extends with an effort suffix: the longest match. */
function twinOf(id: string, catalog: readonly Model<Api>[]): Model<Api> | undefined {
	return catalog
		.filter((model) => id === model.id || id.startsWith(`${model.id}-`))
		.sort((a, b) => b.id.length - a.id.length)[0];
}

export function toAntigravityModels(rows: readonly AgyModelRow[], catalog: readonly Model<Api>[] = TWIN_PROVIDERS.flatMap((provider) => getBuiltinModels(provider))): Model<Api>[] {
	return rows.flatMap((row): Model<Api>[] => {
		const twin = twinOf(row.id, catalog);
		if (!twin) return [];
		return [{
			id: row.id,
			name: row.name,
			api: ANTIGRAVITY_API,
			provider: ANTIGRAVITY_PROVIDER,
			baseUrl: "",
			// Headless input accepts text blocks only.
			input: ["text"],
			// Pi-required placeholders, not prices: the plan's quota is the only charge.
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
			// The effort is part of the model id; there is no separate level to send.
			reasoning: false,
			contextWindow: twin.contextWindow,
			maxTokens: twin.maxTokens,
		}];
	});
}

/** Where the last list is kept across restarts; the composition root provides it. */
export interface AgyModelStorage { load(): AgyModelRow[]; save(rows: readonly AgyModelRow[]): void }

const REFRESH_TTL_MS = 10 * 60_000;
const STATE_KEY = Symbol.for("lh.antigravity.catalog");
type State = { models?: Model<Api>[]; refreshedAt: number; inflight?: Promise<void>; storage?: AgyModelStorage };
/** On globalThis: Next compiles each route entry separately, and they must share one copy. */
const state = (): State => ((globalThis as typeof globalThis & { [STATE_KEY]?: State })[STATE_KEY] ??= { refreshedAt: 0 });

/** Keep the list in `storage` (src/server/stores.ts, without this layer importing
 *  a store). A list read before this call came from no storage at all, so it is
 *  read again from here unless the CLI has reported one since. */
export function configureAntigravityModelStorage(storage: AgyModelStorage): void {
	const current = state();
	if (current.storage) return;
	current.storage = storage;
	if (current.refreshedAt === 0) current.models = undefined;
}

/** Test seam: forget the list, its storage and the last refresh time. */
export function resetAntigravityCatalog(): void {
	const current = state();
	current.models = undefined;
	current.storage = undefined;
	current.refreshedAt = 0;
	current.inflight = undefined;
}

/** Saved rows pass the same line check as the CLI's own output. */
function readSavedRows(): AgyModelRow[] {
	try {
		return parseAgyModels((state().storage?.load() ?? []).map((row) => `${row.id}\t${row.name}`).join("\n"));
	} catch {
		return [];
	}
}

/** The last list the CLI reported, from memory or the saved copy. Empty before any reading. */
export function antigravityModels(): readonly Model<Api>[] {
	const current = state();
	return current.models ??= toAntigravityModels(readSavedRows());
}

/** Ask the CLI for its models again. At most one run at a time, and not more
 * often than every ten minutes unless `force`. A failed run keeps the last list. */
export function refreshAntigravityModels(force = false, findBinary: () => string | null = getAgyBinary, run: RunAgy = runAgy): Promise<void> {
	const current = state();
	if (current.inflight) return current.inflight;
	if (!force && current.refreshedAt > 0 && Date.now() - current.refreshedAt < REFRESH_TTL_MS) return Promise.resolve();
	const binary = findBinary();
	if (!binary) return Promise.resolve();
	current.inflight = (async () => {
		try {
			const rows = parseAgyModels(await run(binary, ["models"], 30_000));
			if (rows.length === 0) return;
			current.models = toAntigravityModels(rows);
			current.refreshedAt = Date.now();
			try {
				current.storage?.save(rows);
			} catch (error) {
				console.error("Could not save the Antigravity model list:", error);
			}
		} catch {
			// Signed out, offline, or an older CLI: the last list stays.
		} finally {
			current.inflight = undefined;
		}
	})();
	return current.inflight;
}
