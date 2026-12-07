import type { ThinkingLevel } from "@earendil-works/pi-agent-core";
import type { SubscriptionUsageWindow } from "./subscriptions.ts";

/** Models served by the externally installed Antigravity CLI (`agy`). */
export const ANTIGRAVITY_PROVIDER = "antigravity";

/** Reasoning effort suffixes that `agy models` appends to base model ids. */
export const ANTIGRAVITY_EFFORT_LEVELS = ["minimal", "low", "medium", "high", "xhigh", "max"] as const;
export type AntigravityEffortLevel = (typeof ANTIGRAVITY_EFFORT_LEVELS)[number];

const EFFORT_SUFFIX = /^(.+)-(minimal|low|medium|high|xhigh|max)$/;

/** Split an Antigravity CLI variant id like "gemini-4-neon-high" into its base
 *  model id ("gemini-4-neon") and reasoning effort ("high"). */
export function splitAntigravityModelId(id: string): { baseId: string; effort: AntigravityEffortLevel } | null {
	const match = EFFORT_SUFFIX.exec(id);
	if (!match?.[1] || !match[2]) return null;
	return { baseId: match[1], effort: match[2] as AntigravityEffortLevel };
}

/** Normalize a stored Antigravity model reference: legacy effort-suffixed ids
 *  (e.g. "gemini-4-neon-high") become the canonical base model id plus the
 *  extracted thinking level when none was explicitly stored. */
export function canonicalAntigravitySelection<T extends { provider: string; id: string }>(
	model: T,
	thinkingLevel?: ThinkingLevel,
): { model: T; thinkingLevel?: ThinkingLevel } {
	if (model.provider !== ANTIGRAVITY_PROVIDER) return { model, thinkingLevel };
	const split = splitAntigravityModelId(model.id);
	if (!split) return { model, thinkingLevel };
	return {
		model: { ...model, id: split.baseId },
		thinkingLevel: thinkingLevel && thinkingLevel !== "off" ? thinkingLevel : split.effort,
	};
}

/** Normalize an Antigravity model reference without changing its effort field
 *  (for model-only lists such as the model menu shortlist). */
export function canonicalAntigravityModelRef<T extends { provider: string; id: string }>(model: T): T {
	return canonicalAntigravitySelection(model).model;
}

/** The version the adapter was verified against: custom agents selected with
 * `--agent`, eager MCP tools, `--settings` permission rules, stream-json
 * input, and `agy usage`. Not an official stability contract. */
export const ANTIGRAVITY_MINIMUM_VERSION = "1.5.25";

/** Installation/version only. Never an authentication, quota, or billing verdict. */
export interface AntigravityStatus {
	state: "not-found" | "meets-minimum" | "update-required" | "version-unchecked";
	version: string | null;
	minimumVersion: string;
}

/** What Settings shows once the CLI meets the minimum version: whether
 * `agy usage` answered (it only does for a signed-in account) and the plan
 * windows it reported. Never tokens, emails, or paths. */
export interface AntigravityAccountStatus {
	/** "unknown": `agy usage` failed or printed nothing readable. */
	state: "signed-in" | "unknown";
	usage: SubscriptionUsageWindow[];
	/** How many models `agy models` listed that Lumen Study can offer. */
	models: number;
}
