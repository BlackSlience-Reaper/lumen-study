/** Client-safe accounting folds. Rates and calculation live on the server,
 * using Pi's catalog and calculateCost; no copied pricing table lives here.
 * Subscription routes (ChatGPT, Antigravity, Copilot, Grok) are priced at the
 * same model's API rates, cache reads at the cache rate (owner, 2026-12-08). */
import { ANTIGRAVITY_PROVIDER } from "./contracts/antigravity.ts";
import type { CallUsage, ChatRecord, JobRecord, TurnUsage } from "./contracts.ts";
import { canonicalModelRef } from "./contracts/claude-code.ts";
import { NATIVE_SUBSCRIPTIONS } from "./contracts/subscriptions.ts";

/** `at`: the ISO date the call was made, for prices that change over time
 *  (a fast-mode speed's price); the pricer reads now when it is absent. */
export type CallPricer = (usage: Partial<CallUsage>, model: string, at?: string) => number | null;
export interface SessionPricing {
	cost: number;
	unpriced: number;
	/** Derived at read time, keyed by the persisted turn's id. Never stored. */
	turnCosts: Record<string, number | null>;
	/** Dollars per billed model, in the order the session first used each.
	 * Every call counts under the model that served it (a fallback's calls
	 * under the fallback model), and a Claude Code call under the same model
	 * on the Anthropic provider. Only priced turns add dollars, so the rows sum
	 * to `cost`; null = the model has no priced turn. */
	modelCosts: { model: string; cost: number | null }[];
}

export function isChatGPTPlan(model: string | undefined): boolean {
	return model?.startsWith("chatgpt:") === true;
}
export function subscriptionLabel(model: string | undefined): string | undefined {
	if (isChatGPTPlan(model)) return "ChatGPT";
	if (model?.startsWith(`${ANTIGRAVITY_PROVIDER}:`)) return "Antigravity";
	return NATIVE_SUBSCRIPTIONS.find((p) => model?.startsWith(`${p.logicalId}:`))?.label;
}
export function isSubscriptionModel(model: string | undefined): boolean { return subscriptionLabel(model) !== undefined; }
export function subscriptionLabels(models: readonly (string | undefined)[]): string[] {
	return [...new Set(models.flatMap((model) => { const label = subscriptionLabel(model); return label ? [label] : []; }))];
}

/** Absent stays absent. Long-cache precision is unknown if any write-bearing
 * step lacks the split; never silently turn that missing detail into zero. */
export function sumSteps(steps: readonly CallUsage[]): CallUsage {
	const sumIfAny = (vals: (number | undefined)[]): number | undefined =>
		vals.every((v) => v === undefined) ? undefined : vals.reduce<number>((a, v) => a + (v ?? 0), 0);
	return {
		inputTokens: sumIfAny(steps.map((s) => s.inputTokens)),
		outputTokens: sumIfAny(steps.map((s) => s.outputTokens)),
		cacheReadTokens: sumIfAny(steps.map((s) => s.cacheReadTokens)),
		cacheWriteTokens: sumIfAny(steps.map((s) => s.cacheWriteTokens)),
		cacheWrite1hTokens: steps.some((s) => (s.cacheWriteTokens ?? 0) > 0 && s.cacheWrite1hTokens === undefined)
			? undefined : sumIfAny(steps.map((s) => s.cacheWrite1hTokens)),
		reasoningTokens: sumIfAny(steps.map((s) => s.reasoningTokens)),
	};
}

/** Session-wide prompt-token buckets over every recorded call (conversation
 * turns, compaction summaries, side chats, keep-warm pings). Pi's fresh input
 * excludes both cache buckets; writes count once (the 1h bucket is a
 * subset). Missing cache counts are 0. Null when any count is invalid. */
function sessionPromptTokens(record: Pick<ChatRecord, "turns">): { prompt: number; read: number; write: number } | null {
	let prompt = 0;
	let read = 0;
	let write = 0;
	for (const turn of record.turns ?? []) {
		for (const step of turn.steps) {
			const input = step.inputTokens;
			const stepRead = step.cacheReadTokens ?? 0;
			const stepWrite = step.cacheWriteTokens ?? 0;
			if (input === undefined || [input, stepRead, stepWrite].some((v) => !Number.isFinite(v) || v < 0)) return null;
			prompt += input + stepRead + stepWrite;
			read += stepRead;
			write += stepWrite;
		}
	}
	return Number.isFinite(prompt) ? { prompt, read, write } : null;
}

/** "Prompt from cache": the share of all prompt tokens served from cache —
 * cache reads ÷ (fresh input + cache reads + cache writes). Observed reuse,
 * not a prediction of cache warmth, and not the console's Read ratio. Weight
 * by prompt tokens, never by call percentages. Missing cache counts mean no
 * recorded reuse, not proven cache misses. Hide until positive reads exist;
 * incomplete/invalid input cannot yield a rate. */
export function sessionCacheReadShare(record: Pick<ChatRecord, "turns">): number | null {
	const tokens = sessionPromptTokens(record);
	return tokens && tokens.read > 0 ? tokens.read / tokens.prompt : null;
}

/** "Write amort.", as in the Anthropic console: cache-read tokens per
 * cache-written token over the same calls. Hidden (null) without positive
 * writes or with any invalid count. */
export function sessionWriteAmortization(record: Pick<ChatRecord, "turns">): number | null {
	const tokens = sessionPromptTokens(record);
	return tokens && tokens.write > 0 ? tokens.read / tokens.write : null;
}

/** Each step's dollars, or null when the turn has no price (no steps, or any
 * step without one). */
function stepCosts(turn: Pick<TurnUsage, "model" | "steps"> & Partial<Pick<TurnUsage, "at">>, price: CallPricer): number[] | null {
	if (turn.steps.length === 0) return null;
	const costs: number[] = [];
	for (const step of turn.steps) {
		const cost = price(step, turn.model, turn.at);
		if (cost === null) return null;
		costs.push(cost);
	}
	return costs;
}

export function turnCost(turn: Pick<TurnUsage, "model" | "steps"> & Partial<Pick<TurnUsage, "at">>, price: CallPricer): number | null {
	return stepCosts(turn, price)?.reduce((total, cost) => total + cost, 0) ?? null;
}

/** The model a usage stamp is billed as: a Claude Code stamp is the same
 * model under the Anthropic provider (one identity per Claude model). */
function billedModel(model: string): string {
	const colon = model.indexOf(":");
	if (colon < 0) return model;
	const ref = canonicalModelRef({ provider: model.slice(0, colon), id: model.slice(colon + 1) });
	return `${ref.provider}:${ref.id}`;
}

export function sessionCost(record: Pick<ChatRecord, "turns">, price: CallPricer): SessionPricing {
	let cost = 0;
	let unpriced = 0;
	const turnCosts: Record<string, number | null> = {};
	const byModel = new Map<string, number | null>();
	for (const turn of record.turns ?? []) {
		const steps = stepCosts(turn, price);
		const dollars = steps?.reduce((total, step) => total + step, 0) ?? null;
		turnCosts[turn.id] = dollars;
		if (dollars === null) unpriced++;
		else cost += dollars;
		if (steps === null) {
			const model = billedModel(turn.model);
			if (!byModel.has(model)) byModel.set(model, null);
		} else {
			turn.steps.forEach((step, i) => {
				const model = billedModel(step.model ?? turn.model);
				byModel.set(model, (byModel.get(model) ?? 0) + steps[i]!);
			});
		}
	}
	const modelCosts = [...byModel].map(([model, dollars]) => ({ model, cost: dollars }));
	return { cost, unpriced, turnCosts, modelCosts };
}

export function jobCost(job: Pick<JobRecord, "usage"> & Partial<Pick<JobRecord, "createdAt">>, price: CallPricer): number | null {
	const usage = job.usage;
	if (!usage) return null;
	if (usage.calls && usage.calls.length === usage.steps) {
		return turnCost({ model: usage.model, steps: usage.calls, at: job.createdAt }, price);
	}
	// An old one-call job is fully reconstructible from its total. For a
	// multi-call job, the server resolver decides whether aggregate pricing
	// is safe for this model (tiered models need the lost per-call sizes).
	return price(usage, usage.model, job.createdAt);
}
