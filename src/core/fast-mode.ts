import { CLAUDE_CODE_PROVIDER, claudeCodeFastMode } from "./contracts/claude-code.ts";

/** The stored fast-mode pick (ChatSettings.fastMode, the strong slot's
 *  fastMode): true is fast, "ultrafast" is OpenAI's ultrafast tier. A
 *  model without ultrafast runs an "ultrafast" pick as fast. */
export type FastModePick = boolean | "ultrafast";

/** The speed a request actually runs at. */
export type FastSpeed = "fast" | "ultrafast";

export function isFastModePick(value: unknown): value is FastModePick {
	return typeof value === "boolean" || value === "ultrafast";
}

/** Anthropic API models that accept `speed: "fast"` on a plain Messages
 *  request (no beta flag). Opus 5.5 runs at 2x price ($8 / $40 per MTok),
 *  Fable 5.2 at $16 / $80. Changing speed invalidates the prompt cache. */
export const ANTHROPIC_FAST_MODE_MODELS: Readonly<Record<string, { input: number; output: number }>> = {
	"claude-opus-5-5": { input: 8, output: 40 },
	"claude-fable-5-2": { input: 16, output: 80 },
};

/** OpenAI models with the Ultrafast service tier (OpenAI's Ultrafast mode
 *  guide, checked 2026-12-11). Fast (`service_tier: "priority"`) is offered
 *  on every OpenAI model; OpenAI's own error names one that lacks it. */
export const OPENAI_ULTRAFAST_MODELS: readonly string[] = ["gpt-6.2-astra", "gpt-6.2-sol", "gpt-6-astra", "gpt-6.1-sol"];

/** The routes that serve OpenAI models: the API key, or the ChatGPT subscription. */
const OPENAI_ROUTES: ReadonlySet<string> = new Set(["openai", "chatgpt"]);

/** The subscription routes that take a fast-mode pick. Fast mode there
 *  needs the user's opt-in (billing.subscriptionFastMode). */
export function isSubscriptionFastRoute(provider: string): boolean {
	return provider === CLAUDE_CODE_PROVIDER || provider === "chatgpt";
}

/** The `anthropic` API route (API key). */
export function anthropicFastMode(provider: string, id: string): boolean {
	return provider === "anthropic" && Object.hasOwn(ANTHROPIC_FAST_MODE_MODELS, id);
}

/** An OpenAI model on the API or ChatGPT route: fast on every model. */
export function openAIFastMode(provider: string, _id: string): boolean {
	return OPENAI_ROUTES.has(provider);
}

/** An OpenAI model with the Ultrafast tier, on either OpenAI route. */
export function openAIUltrafast(provider: string, id: string): boolean {
	return OPENAI_ROUTES.has(provider) && OPENAI_ULTRAFAST_MODELS.includes(id);
}

/** Whether a model accepts the app's fast-mode toggle on the route serving
 *  it: the Anthropic API models above, Claude Code's Opus 5.x / 4.8
 *  (`--fast-mode on`), or any OpenAI model. Subscription opt-in is separate. */
export function fastModeSupported(provider: string, id: string): boolean {
	return anthropicFastMode(provider, id) || claudeCodeFastMode(provider, id) || openAIFastMode(provider, id);
}

/** Whether the model on this route offers the ultrafast tier. */
export function ultrafastSupported(provider: string, id: string): boolean {
	return openAIUltrafast(provider, id);
}

/** The speed a pick runs at on the route serving it, or undefined for
 *  standard speed. `subscriptionAllowed` is billing.subscriptionFastMode. */
export function effectiveFastSpeed(provider: string, id: string, pick: FastModePick | undefined, subscriptionAllowed: boolean): FastSpeed | undefined {
	if (!pick || !fastModeSupported(provider, id)) return undefined;
	if (isSubscriptionFastRoute(provider) && !subscriptionAllowed) return undefined;
	return pick === "ultrafast" && ultrafastSupported(provider, id) ? "ultrafast" : "fast";
}

/** OpenAI's `service_tier` for a speed: fast is "priority" (OpenAI treats
 *  "fast" the same; the Codex backend knows "priority"). */
export function openAIServiceTier(speed: FastSpeed): "priority" | "ultrafast" {
	return speed === "ultrafast" ? "ultrafast" : "priority";
}

/** The speed a model call was sent at, as the engine records it on Pi's
 *  `Usage` (`usage.lhSpeed`, set in agent/models.ts; app metadata like
 *  `lhFallback`, never sent to a provider). Undefined = standard speed. */
export function usageSpeed(usage: unknown): FastSpeed | undefined {
	const speed = (usage as { lhSpeed?: unknown } | undefined)?.lhSpeed;
	return speed === "fast" || speed === "ultrafast" ? speed : undefined;
}

/** Anthropic API models with an official fast-mode price (Anthropic's fast
 *  mode page, checked 2026-12-11): 2× the standard rate on every token, with
 *  the prompt-caching multipliers on top, across the whole context window.
 *  Claude Code is priced as the same model here. Fast mode on Opus 4.8 was
 *  removed on 2026-11-30, so it has no fast price. */
const ANTHROPIC_FAST_PRICED: readonly string[] = ["claude-opus-5-5", "claude-fable-5-2", "claude-mythos-5-2", "claude-opus-5"];

/** OpenAI's Ultrafast price as a multiple of Standard (OpenAI's pricing
 *  page, checked 2026-12-11), on every token including cached input. */
const OPENAI_ULTRAFAST_MULTIPLIER: Readonly<Record<string, number>> = {
	"gpt-6-astra": 6,
	"gpt-6.1-sol": 6,
	"gpt-6.2-astra": 6,
	"gpt-6.2-sol": 6,
};

/** GPT-6.2 Astra and Sol cost 3× Standard on Ultrafast through 2027-02-28
 *  and 6× from 2027-03-01, Pacific time (00:00 PST = 08:00 UTC). */
const OPENAI_ULTRAFAST_PROMOTION: Readonly<Record<string, number>> = { "gpt-6.2-astra": 3, "gpt-6.2-sol": 3 };
export const OPENAI_ULTRAFAST_PROMOTION_ENDS = Date.parse("2027-03-01T08:00:00Z");

/** The providers an OpenAI model is priced under (pricing resolves the
 *  ChatGPT route to these). */
const OPENAI_PRICING_PROVIDERS: ReadonlySet<string> = new Set(["openai", "openai-codex", "chatgpt"]);

/** What a call sent at `speed` costs, as a multiple of the model's standard
 *  rates, at the time `at` it was made (ms since the epoch). The provider and
 *  id are the API model the call is priced as. 1 where the model has no
 *  price for that speed. */
export function speedPriceMultiplier(provider: string, id: string, speed: FastSpeed, at: number): number {
	if (provider === "anthropic") return speed === "fast" && ANTHROPIC_FAST_PRICED.includes(id) ? 2 : 1;
	if (!OPENAI_PRICING_PROVIDERS.has(provider)) return 1;
	if (speed === "ultrafast" && Object.hasOwn(OPENAI_ULTRAFAST_MULTIPLIER, id)) {
		return at < OPENAI_ULTRAFAST_PROMOTION_ENDS && Object.hasOwn(OPENAI_ULTRAFAST_PROMOTION, id)
			? OPENAI_ULTRAFAST_PROMOTION[id]!
			: OPENAI_ULTRAFAST_MULTIPLIER[id]!;
	}
	// Fast (priority) is 2× Standard; GPT-5.5 is 2.5× (the same rule Pi
	// applies to a response's service tier).
	return id === "gpt-5.5" ? 2.5 : 2;
}
