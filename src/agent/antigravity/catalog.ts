import type { Api, Model, ThinkingLevel } from "@earendil-works/pi-ai";
import { getBuiltinModels } from "@earendil-works/pi-ai/providers/all";
import {
	ANTIGRAVITY_EFFORT_LEVELS,
	ANTIGRAVITY_PROVIDER,
	splitAntigravityModelId,
	type AntigravityEffortLevel,
} from "../../core/contracts/antigravity.ts";
import { DEFAULT_THINKING_ORDER } from "../../core/settings.ts";
import { getAgyBinary } from "./binary.ts";
import { runAgy, type RunAgy } from "./installation.ts";

export const ANTIGRAVITY_API = "antigravity-cli";

/**
 * The Antigravity model catalog is whatever `agy models` lists for the signed-in
 * account: one `id<TAB>name` line per model variant, where the reasoning effort
 * is encoded in the CLI id ("gemini-4-neon-high", "gemini-4-neon-medium", …).
 * Variants of the same base model are grouped into one catalog model with a
 * `thinkingLevelMap` containing only the efforts the CLI actually offers; the
 * stream adapter maps `(model, reasoning)` back to the real CLI `--model` id.
 * The CLI reports no limits, so each model borrows the context window and output
 * limit of the bundled catalog model its id extends ("gemini-4-neon",
 * "claude-opus-5-5"). A model with no such twin (the multi-agent "Orchestrator"
 * entries) is not offered.
 */

export type AgyModelRow = { id: string; name: string };
type VariantMap = Map<string, Map<AntigravityEffortLevel, string>>;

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
const DISPLAY_EFFORT_SUFFIX = /\s*\((?:minimal|low|medium|high|xhigh|max)\)\s*$/i;

/** The bundled model whose id this one extends: the longest match. */
function twinOf(id: string, catalog: readonly Model<Api>[]): Model<Api> | undefined {
	return catalog
		.filter((model) => id === model.id || id.startsWith(`${model.id}-`))
		.sort((a, b) => b.id.length - a.id.length)[0];
}

function baseDisplayName(name: string): string {
	return name.replace(DISPLAY_EFFORT_SUFFIX, "").trim() || name;
}

function buildThinkingLevelMap(efforts: ReadonlySet<AntigravityEffortLevel>) {
	return {
		off: null,
		minimal: efforts.has("minimal") ? "minimal" : null,
		low: efforts.has("low") ? "low" : null,
		medium: efforts.has("medium") ? "medium" : null,
		high: efforts.has("high") ? "high" : null,
		xhigh: efforts.has("xhigh") ? "xhigh" : null,
		max: efforts.has("max") ? "max" : null,
	} as const;
}

function buildCatalog(
	rows: readonly AgyModelRow[],
	catalog: readonly Model<Api>[] = TWIN_PROVIDERS.flatMap((provider) => getBuiltinModels(provider)),
): { models: Model<Api>[]; variants: VariantMap } {
	type GroupedEntry = {
		id: string;
		name: string;
		twin: Model<Api>;
		efforts: Map<AntigravityEffortLevel, string>;
		standalone: boolean;
	};
	const ordered: GroupedEntry[] = [];
	const byId = new Map<string, GroupedEntry>();

	for (const row of rows) {
		const split = splitAntigravityModelId(row.id);
		const baseTwin = split ? twinOf(split.baseId, catalog) : undefined;
		if (split && baseTwin) {
			let group = byId.get(split.baseId);
			if (!group) {
				group = {
					id: split.baseId,
					name: baseDisplayName(row.name),
					twin: baseTwin,
					efforts: new Map(),
					standalone: false,
				};
				byId.set(split.baseId, group);
				ordered.push(group);
			}
			group.efforts.set(split.effort, row.id);
			continue;
		}
		const twin = twinOf(row.id, catalog);
		if (!twin || byId.has(row.id)) continue;
		const entry: GroupedEntry = {
			id: row.id,
			name: row.name,
			twin,
			efforts: new Map(),
			standalone: true,
		};
		byId.set(row.id, entry);
		ordered.push(entry);
	}

	const variants: VariantMap = new Map();
	const models: Model<Api>[] = ordered.map((entry) => {
		if (!entry.standalone && entry.efforts.size > 0) {
			variants.set(entry.id, entry.efforts);
			return {
				id: entry.id,
				name: entry.name,
				api: ANTIGRAVITY_API,
				provider: ANTIGRAVITY_PROVIDER,
				baseUrl: "",
				// Headless input accepts text blocks only.
				input: ["text"],
				// Pi-required placeholders, not prices: cost estimates use the API twin's rates (server/pricing.ts).
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
				reasoning: true,
				thinkingLevelMap: buildThinkingLevelMap(new Set(entry.efforts.keys())),
				contextWindow: entry.twin.contextWindow,
				maxTokens: entry.twin.maxTokens,
			};
		}
		return {
			id: entry.id,
			name: entry.name,
			api: ANTIGRAVITY_API,
			provider: ANTIGRAVITY_PROVIDER,
			baseUrl: "",
			input: ["text"],
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
			reasoning: false,
			contextWindow: entry.twin.contextWindow,
			maxTokens: entry.twin.maxTokens,
		};
	});

	return { models, variants };
}

export function toAntigravityModels(rows: readonly AgyModelRow[], catalog?: readonly Model<Api>[]): Model<Api>[] {
	return buildCatalog(rows, catalog).models;
}

/** Where the last list is kept across restarts; the composition root provides it. */
export interface AgyModelStorage { load(): AgyModelRow[]; save(rows: readonly AgyModelRow[]): void }

const REFRESH_TTL_MS = 10 * 60_000;
const STATE_KEY = Symbol.for("lh.antigravity.catalog");
type State = { models?: Model<Api>[]; variants?: VariantMap; refreshedAt: number; inflight?: Promise<void>; storage?: AgyModelStorage };
/** On globalThis: Next compiles each route entry separately, and they must share one copy. */
const state = (): State => ((globalThis as typeof globalThis & { [STATE_KEY]?: State })[STATE_KEY] ??= { refreshedAt: 0 });

/** Keep the list in `storage` (src/server/stores.ts, without this layer importing
 *  a store). A list read before this call came from no storage at all, so it is
 *  read again from here unless the CLI has reported one since. */
export function configureAntigravityModelStorage(storage: AgyModelStorage): void {
	const current = state();
	if (current.storage) return;
	current.storage = storage;
	if (current.refreshedAt === 0) {
		current.models = undefined;
		current.variants = undefined;
	}
}

/** Test seam: forget the list, its storage and the last refresh time. */
export function resetAntigravityCatalog(): void {
	const current = state();
	current.models = undefined;
	current.variants = undefined;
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

function ensureCatalogLoaded(): State {
	const current = state();
	if (!current.models) {
		const built = buildCatalog(readSavedRows());
		current.models = built.models;
		current.variants = built.variants;
	}
	return current;
}

/** The last list the CLI reported, from memory or the saved copy. Empty before any reading. */
export function antigravityModels(): readonly Model<Api>[] {
	return ensureCatalogLoaded().models ?? [];
}

function isEffortLevel(level: string | undefined): level is AntigravityEffortLevel {
	return level !== undefined && (ANTIGRAVITY_EFFORT_LEVELS as readonly string[]).includes(level);
}

/** Map a grouped Antigravity catalog model + chosen reasoning effort back to the
 *  exact `--model` id that `agy` expects (e.g. `gemini-4-neon` + `high` →
 *  `gemini-4-neon-high`). Legacy suffixed ids pass through untouched. */
export function resolveAntigravityCliModelId(model: Pick<Model<Api>, "id" | "reasoning" | "thinkingLevelMap">, reasoning?: ThinkingLevel): string {
	if (splitAntigravityModelId(model.id)) return model.id;
	const byEffort = ensureCatalogLoaded().variants?.get(model.id);
	if (byEffort && byEffort.size > 0) {
		if (isEffortLevel(reasoning) && byEffort.has(reasoning)) return byEffort.get(reasoning)!;
		for (const fallback of DEFAULT_THINKING_ORDER) {
			if (isEffortLevel(fallback) && byEffort.has(fallback)) return byEffort.get(fallback)!;
		}
		return byEffort.values().next().value!;
	}
	if (model.reasoning && model.thinkingLevelMap) {
		if (isEffortLevel(reasoning) && model.thinkingLevelMap[reasoning]) return `${model.id}-${reasoning}`;
		for (const fallback of DEFAULT_THINKING_ORDER) {
			if (isEffortLevel(fallback) && model.thinkingLevelMap[fallback]) return `${model.id}-${fallback}`;
		}
		for (const fallback of ANTIGRAVITY_EFFORT_LEVELS) {
			if (model.thinkingLevelMap[fallback]) return `${model.id}-${fallback}`;
		}
	}
	return isEffortLevel(reasoning) ? `${model.id}-${reasoning}` : model.id;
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
			const built = buildCatalog(rows);
			current.models = built.models;
			current.variants = built.variants;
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
