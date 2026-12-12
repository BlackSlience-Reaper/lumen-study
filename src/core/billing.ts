/**
 * Billing choice (owner, 2026-12-11): when a provider has both an API key
 * and a subscription, Settings › Providers picks which one serves its
 * models. Two providers have such a pair, each one model identity:
 *  - Claude: the Anthropic API key, or Claude Code (the user's Claude plan);
 *  - OpenAI: the OpenAI API key, or the ChatGPT subscription.
 * Unset means the API key (today's Claude behavior). Without one half of a
 * pair the other serves regardless of the choice. The server decides the
 * route per request (server/keys.ts). PURE, browser-safe.
 */
import { canonicalModelRef } from "./contracts/claude-code.ts";

/** The ChatGPT subscription's provider id: the route, never a stored choice. */
export const CHATGPT_PROVIDER = "chatgpt";

/** The API provider whose models the ChatGPT subscription serves under the same ids. */
export const CHATGPT_ROUTED_PROVIDER = "openai";

export const BILLING_PROVIDERS = ["anthropic", "openai"] as const;
export type BillingProvider = (typeof BILLING_PROVIDERS)[number];

export const BILLING_CHOICES = ["api-key", "subscription"] as const;
export type BillingChoice = (typeof BILLING_CHOICES)[number];

export function isBillingChoice(value: unknown): value is BillingChoice {
	return value === "api-key" || value === "subscription";
}

/** The `billing` settings section. */
export interface BillingSettings {
	anthropic?: BillingChoice;
	openai?: BillingChoice;
	/** Fast mode on a subscription route (Claude Code, ChatGPT). Off unless
	 *  the user turns it on: those routes draw on plan limits or credits. */
	subscriptionFastMode?: boolean;
}

/** The choice in effect for one provider; unset is the API key. */
export function billingChoice(settings: BillingSettings | undefined, provider: BillingProvider): BillingChoice {
	return settings?.[provider] ?? "api-key";
}

/** One identity per OpenAI model: a stored ChatGPT choice becomes the same
 *  model under the OpenAI provider. */
export function canonicalChatGPTRef<T extends { provider: string; id: string }>(ref: T): T {
	return ref.provider === CHATGPT_PROVIDER ? { ...ref, provider: CHATGPT_ROUTED_PROVIDER } : ref;
}

/** A stored model choice's one identity: Claude Code choices become
 *  Anthropic, ChatGPT choices become OpenAI. For selections only; usage
 *  stamps keep the provider that served them. */
export function canonicalSelectionRef<T extends { provider: string; id: string }>(ref: T): T {
	return canonicalChatGPTRef(canonicalModelRef(ref));
}

/** Read the billing section from arbitrary JSON: unknown values drop. */
export function sanitizeBilling(raw: unknown): BillingSettings {
	if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return {};
	const r = raw as Record<string, unknown>;
	const out: BillingSettings = {};
	for (const provider of BILLING_PROVIDERS) {
		if (isBillingChoice(r[provider])) out[provider] = r[provider];
	}
	if (typeof r.subscriptionFastMode === "boolean") out.subscriptionFastMode = r.subscriptionFastMode;
	return out;
}
