import type { SubscriptionUsageWindow } from "./subscriptions.ts";

/** Models served by the externally installed Antigravity CLI (`agy`). */
export const ANTIGRAVITY_PROVIDER = "antigravity";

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
