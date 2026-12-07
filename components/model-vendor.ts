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
