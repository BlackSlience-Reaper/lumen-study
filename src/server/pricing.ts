/** Read-time API-dollar estimates. Pi owns both rates and arithmetic.
 * Catalog resolution is key-independent; no provider dispatch/auth is needed.
 * Never mutate saved native messages: calculateCost mutates its usage.cost.
 */
import { calculateCost, type Api, type Model, type Usage } from "@earendil-works/pi-ai";
import { piModels } from "../agent/models.ts";
import { CUSTOM_PROVIDER } from "../core/auth-keys.ts";
import { ANTIGRAVITY_PROVIDER } from "../core/contracts/antigravity.ts";
import { canonicalModelRef } from "../core/contracts/claude-code.ts";
import type { CallUsage, ChatRecord, JobRecord, TurnUsage } from "../core/contracts.ts";
import { sessionCost as foldSessionCost, turnCost as foldTurnCost, jobCost as foldJobCost } from "../core/prices.ts";
import { speedPriceMultiplier } from "../core/fast-mode.ts";

/** Subscription routes priced as the same model id on this API provider. */
const API_TWIN_PROVIDERS: Record<string, readonly string[]> = {
	chatgpt: ["openai", "openai-codex"],
	"github-copilot-subscription": ["github-copilot"],
	"xai-subscription": ["xai"],
};
/** Antigravity ids extend an API model id with an effort ("gemini-4-neon-high"). */
const ANTIGRAVITY_TWIN_PROVIDERS = ["google", "anthropic"] as const;

/** The API model whose rates price a call. Routes with no per-token price of
 *  their own (Claude Code, owner 2026-12-03; ChatGPT, Antigravity, Copilot and
 *  Grok plans, owner 2026-12-08) are priced as the same model on its public
 *  API: the adapters' zero rates are placeholders, never a price. */
export function pricingModel(id: string): Model<Api> | undefined {
	const colon = id.indexOf(":");
	if (colon < 0) return undefined;
	const provider = id.slice(0, colon);
	const modelId = id.slice(colon + 1);
	if (provider === CUSTOM_PROVIDER.id) return undefined;
	const models = piModels();
	if (provider === ANTIGRAVITY_PROVIDER) {
		// The longest API id this one equals or extends with a "-suffix".
		return ANTIGRAVITY_TWIN_PROVIDERS.flatMap((twin) => models.getModels(twin))
			.filter((model) => modelId === model.id || modelId.startsWith(`${model.id}-`))
			.sort((a, b) => b.id.length - a.id.length)[0];
	}
	const twins = API_TWIN_PROVIDERS[provider];
	if (twins) {
		for (const twin of twins) {
			const model = models.getModel(twin, modelId);
			if (model) return model;
		}
		return undefined;
	}
	const ref = canonicalModelRef({ provider, id: modelId });
	return models.getModel(ref.provider, ref.id);
}

/** One call at its own model's rates: `call.model` when a server-side fallback served or declined it,
 *  else the turn's `modelId`. A call sent at a fast-mode speed costs that speed's official multiple of
 *  every rate, as of `at` (the record's ISO date; now when absent or unreadable). */
export function callCost(call: Partial<CallUsage>, modelId: string, at?: string): number | null {
	const model = pricingModel(call.model ?? modelId);
	if (!model || call.inputTokens === undefined || call.outputTokens === undefined) return null;
	const input = call.inputTokens;
	const output = call.outputTokens;
	const cacheRead = call.cacheReadTokens ?? 0;
	const cacheWrite = call.cacheWriteTokens ?? 0;
	const cacheWrite1h = call.cacheWrite1hTokens ?? 0;
	if ([input, output, cacheRead, cacheWrite, cacheWrite1h].some((v) => !Number.isFinite(v) || v < 0) || cacheWrite1h > cacheWrite) return null;
	// Old records discarded this split. Only price them if it cannot affect
	// the result; do not invent short-retention precision from a missing field.
	if (cacheWrite > 0 && call.cacheWrite1hTokens === undefined &&
		[model.cost, ...(model.cost.tiers ?? [])].some((rate) => rate.cacheWrite !== 2 * rate.input)) return null;
	const usage: Usage = {
		input, output, cacheRead, cacheWrite, cacheWrite1h,
		totalTokens: input + output + cacheRead + cacheWrite,
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
	};
	const when = at === undefined ? NaN : Date.parse(at);
	const multiplier = call.speed ? speedPriceMultiplier(model.provider, model.id, call.speed, Number.isFinite(when) ? when : Date.now()) : 1;
	const total = calculateCost(model, usage).total * multiplier;
	return Number.isFinite(total) && total >= 0 ? total : null;
}

export function turnCost(turn: TurnUsage): number | null {
	return foldTurnCost(turn, callCost);
}
export function sessionCost(record: Pick<ChatRecord, "turns">) {
	return foldSessionCost(record, callCost);
}
export function jobCost(job: Pick<JobRecord, "usage"> & Partial<Pick<JobRecord, "createdAt">>): number | null {
	const usage = job.usage;
	if (!usage || usage.steps < 1) return null;
	const hasCalls = usage.calls?.length === usage.steps;
	if (!hasCalls && usage.steps > 1 && pricingModel(usage.model)?.cost.tiers?.length) return null;
	return foldJobCost(job, callCost);
}
