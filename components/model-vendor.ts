/**
 * The model picker's vendor sections (owner, 2026-12-08): every model is
 * filed under the company that makes it, whatever route serves it — a
 * Claude model is under Anthropic whether the API, Claude Code, Antigravity
 * or Copilot runs it. The maker is read from the model id; a model no rule
 * recognises is filed under its provider's name. Sections run Anthropic,
 * OpenAI, Google, xAI, then the rest A–Z.
 */
import { AUTH_PROVIDER_KEYS, CUSTOM_PROVIDER, subscriptionLabel } from "@/src/core";

export interface ModelVendor {
	/** Section identity and its heading. */
	key: string;
	label: string;
	/** Section order: known makers first, the rest after them A–Z by label. */
	rank: number;
}

const MAKERS: readonly { key: string; label: string; test: RegExp }[] = [
	{ key: "anthropic", label: "Anthropic", test: /^claude/ },
	{ key: "openai", label: "OpenAI", test: /^(gpt|o\d|codex|chatgpt|chat-latest)/ },
	{ key: "google", label: "Google", test: /^(gemini|gemma)/ },
	{ key: "xai", label: "xAI", test: /^grok/ },
];

function providerName(provider: string): string {
	if (provider === CUSTOM_PROVIDER.id) return CUSTOM_PROVIDER.label;
	return subscriptionLabel(`${provider}:`) ?? AUTH_PROVIDER_KEYS.find((p) => p.id === provider)?.label ?? provider;
}

export function modelVendor(model: { provider: string; id: string }): ModelVendor {
	// Aggregator ids carry the maker as a path ("anthropic/claude-…"): read the last segment.
	const bare = model.id.slice(model.id.lastIndexOf("/") + 1).toLowerCase();
	const maker = MAKERS.findIndex((m) => m.test.test(bare));
	if (maker >= 0) return { key: MAKERS[maker]!.key, label: MAKERS[maker]!.label, rank: maker };
	const label = providerName(model.provider);
	return { key: `provider:${model.provider}`, label, rank: MAKERS.length };
}

/** Section order for `modelVendor` results: rank, then heading A–Z. */
export function compareVendors(a: ModelVendor, b: ModelVendor): number {
	return a.rank - b.rank || a.label.localeCompare(b.label);
}

/**
 * A model's family and version, read from its id (owner, 2026-12-08): the
 * quick menu lists the newest model of each family. The id's last path
 * segment splits on "-"; the first run of number tokens ("5", "5.5", "2.5")
 * is the version, every other number (dates such as 20241022 or 0125, a
 * preview's -05-06) is dropped, and the remaining words name the family:
 * claude-opus-5-5 → claude-opus 5.5, claude-3-5-sonnet-20241022 →
 * claude-sonnet 3.5, gemini-2.5-flash-lite → gemini-flash-lite 2.5. OpenAI's
 * o-series reads o3 → o 3, o4-mini → o-mini 4. Tags (latest, preview, exp…)
 * leave the family; preview-like ones mark the model unstable.
 */
export interface ModelFamily { family: string; version: number[]; stable: boolean }

const DROPPED_TAGS = new Set(["latest"]);
const UNSTABLE_TAGS = new Set(["preview", "exp", "experimental", "beta", "alpha"]);

export function modelFamily(id: string): ModelFamily {
	const bare = id.slice(id.lastIndexOf("/") + 1).toLowerCase();
	const words: string[] = [];
	const version: number[] = [];
	let stable = true;
	// Collecting: before the first number run; in the run; after it (numbers dropped).
	let run: "before" | "in" | "after" = "before";
	for (const token of bare.split("-").filter(Boolean)) {
		if (/^\d+(\.\d+)*$/.test(token) && token.split(".").every((part) => part.length < 4)) {
			if (run === "after") continue;
			run = "in";
			version.push(...token.split(".").map(Number));
			continue;
		}
		if (run === "in") run = "after";
		// A date: the numbers after it are its month and day (gpt-4o-2024-11-20), not a version.
		if (/^\d+$/.test(token)) { run = "after"; continue; }
		if (DROPPED_TAGS.has(token)) continue;
		if (UNSTABLE_TAGS.has(token)) { stable = false; continue; }
		const oSeries = /^o(\d+(?:\.\d+)*)$/.exec(token);
		if (oSeries && words.length === 0 && run === "before") {
			words.push("o");
			version.push(...oSeries[1]!.split(".").map(Number));
			run = "after";
			continue;
		}
		words.push(token);
	}
	return { family: words.join("-"), version, stable };
}

/** Newer first: higher version (missing parts count as 0), then stable. */
function compareNewest(a: ModelFamily, b: ModelFamily): number {
	for (let i = 0; i < Math.max(a.version.length, b.version.length); i++) {
		const d = (b.version[i] ?? 0) - (a.version[i] ?? 0);
		if (d) return d;
	}
	return Number(b.stable) - Number(a.stable);
}

/** How many rows the quick menu computes for a maker the user has not edited (owner, 2026-12-08). */
export const VENDOR_TOP_LIMIT = 4;

/** How many models the user can keep in one maker's quick menu rows: one per 1–9 key (owner, 2026-12-11). */
export const QUICK_MENU_MAX = 9;

/** Specialty families (owner, 2026-12-11): a family with one of these words
 *  stays out of the computed rows. More models still lists it, and the user
 *  can tick it into the quick menu. */
const SPECIALTY_WORDS = new Set(["healthcare", "cyber", "safeguard", "robotics", "image", "imagine", "audio", "voice", "customtools"]);

function isSpecialtyFamily(family: ModelFamily): boolean {
	return family.family.split("-").some((word) => SPECIALTY_WORDS.has(word));
}

type QuickModel = { provider: string; id: string; cost: { output: number } | null };

/** The quick menu's row order (owner, 2026-12-11): newest version first,
 *  then the more expensive (unpriced last), then id. */
export function compareQuickRows(a: QuickModel, b: QuickModel): number {
	return compareNewest(modelFamily(a.id), modelFamily(b.id))
		|| (b.cost?.output ?? -1) - (a.cost?.output ?? -1)
		|| a.id.localeCompare(b.id);
}

/**
 * The quick menu's computed rows for one maker (owner, 2026-12-08, order
 * 2026-12-11): the newest model of each family, one row per family even when
 * several routes serve it — the maker's own connection (provider id equal to
 * the maker key) wins, else the catalog's order — specialty families left
 * out, newest first (`compareQuickRows`), at most `VENDOR_TOP_LIMIT`.
 */
export function vendorTopModels<M extends QuickModel>(
	models: readonly M[],
	vendorKey: string,
	limit = VENDOR_TOP_LIMIT,
): M[] {
	const best = new Map<string, { model: M; family: ModelFamily; index: number }>();
	models.forEach((model, index) => {
		if (modelVendor(model).key !== vendorKey) return;
		const family = modelFamily(model.id);
		if (isSpecialtyFamily(family)) return;
		const held = best.get(family.family);
		const own = (m: M) => Number(m.provider === vendorKey);
		if (!held || (compareNewest(family, held.family) || own(held.model) - own(model) || index - held.index) < 0) {
			best.set(family.family, { model, family, index });
		}
	});
	return [...best.values()]
		.map((entry) => entry.model)
		.sort(compareQuickRows)
		.slice(0, limit);
}
