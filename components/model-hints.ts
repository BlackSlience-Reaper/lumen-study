/**
 * Hover text for the model menu (Claude-app style): one line per Claude
 * family, the Effort flyout's header, one line per thinking level, and the
 * fast-mode row. Text only; the menus own the tooltips. The words are in
 * components/i18n/model-hints.ts; a helper given no language uses the one
 * the page is in (English where there is no page).
 */

import { ANTHROPIC_FAST_MODE_MODELS, CHATGPT_PROVIDER, CHATGPT_ROUTED_PROVIDER, CLAUDE_CODE_PROVIDER, CLAUDE_CODE_ROUTED_PROVIDER, OPENAI_ULTRAFAST_PROMOTION_ENDS, anthropicFastMode, fastModeSupported, openAIFastMode, openAIUltrafast, speedPriceMultiplier, type AppLanguage } from "@/src/core";
import { documentLocale } from "@/components/i18n/document-locale";
import { modelHintStrings, type ModelFamily } from "@/components/i18n/model-hints";

const FAMILY_HINTS: readonly (readonly [RegExp, ModelFamily])[] = [
	[/opus/i, "opus"],
	[/sonnet/i, "sonnet"],
	[/haiku/i, "haiku"],
	[/fable/i, "fable"],
];

/** The family line for a Claude model (matched on id or name); undefined
 *  for every other model, which shows only its name and provider:id. */
export function modelFamilyHint(id: string, name: string | undefined, locale: AppLanguage = documentLocale()): string | undefined {
	const haystack = `${id} ${name ?? ""}`;
	const family = FAMILY_HINTS.find(([pattern]) => pattern.test(haystack))?.[1];
	return family && modelHintStrings(locale).family[family];
}

/** The Effort flyout's header, in English (effortHeader for the page's language). */
export const EFFORT_HEADER = modelHintStrings("en").effortHeader;

export function effortHeader(locale: AppLanguage = documentLocale()): string {
	return modelHintStrings(locale).effortHeader;
}

/** One line per thinking level, in English (effortHints for the page's language). */
export const EFFORT_HINTS: Record<string, string> = modelHintStrings("en").effortHints;

export function effortHints(locale: AppLanguage = documentLocale()): Record<string, string> {
	return modelHintStrings(locale).effortHints;
}

/** The fast-mode row hint for the current model, on the route serving it
 *  (`route` "claude-code" / "chatgpt": an Anthropic / OpenAI model run
 *  through the subscription). `blocked`: the route is a subscription and
 *  fast mode there has not been allowed in Settings › AI providers. */
export function fastModeHint(provider: string | undefined, id: string | undefined, route?: string, blocked?: boolean, locale: AppLanguage = documentLocale()): string {
	const t = modelHintStrings(locale);
	if (!provider || !id) return t.pickModelFirst;
	const served = route ?? provider;
	if (blocked) return t.fastBlocked;
	const price = anthropicFastMode(served, id) ? ANTHROPIC_FAST_MODE_MODELS[id] : undefined;
	if (price) return t.fastPriced(price.input, price.output);
	if (openAIFastMode(served, id)) {
		// OpenAI's official multiples of the standard price (core/fast-mode.ts).
		const now = Date.now();
		const ultra = speedPriceMultiplier("openai", id, "ultrafast", now);
		const later = speedPriceMultiplier("openai", id, "ultrafast", OPENAI_ULTRAFAST_PROMOTION_ENDS);
		return t.fastOpenAI(
			speedPriceMultiplier("openai", id, "fast", now),
			openAIUltrafast(served, id) ? { now: ultra, later: ultra !== later ? later : null } : null,
			served === CHATGPT_PROVIDER,
		);
	}
	if (fastModeSupported(served, id)) return t.fastSupported;
	return served === CLAUDE_CODE_PROVIDER ? t.fastClaudeCodeOnly : t.fastOnly;
}

/** The hover detail for one menu model: Claude and OpenAI models name the
 *  route that serves them now; others show provider:id. */
export function modelRouteDetail(model: { provider: string; id: string; route?: string }, locale: AppLanguage = documentLocale()): string {
	const t = modelHintStrings(locale);
	if (model.provider === CLAUDE_CODE_ROUTED_PROVIDER) {
		return `${model.id} · ${model.route === CLAUDE_CODE_PROVIDER ? t.viaClaudeCode : t.anthropicKey}`;
	}
	if (model.provider === CHATGPT_ROUTED_PROVIDER) {
		return `${model.id} · ${model.route === CHATGPT_PROVIDER ? t.viaChatGPT : t.openAIKey}`;
	}
	return `${model.provider}:${model.id}`;
}
