import type { SubscriptionUsageWindow } from "../../core/contracts/subscriptions.ts";
import { getAgyBinary } from "./binary.ts";
import { runAgy, type RunAgy } from "./installation.ts";

/**
 * Plan quota from `agy usage --json`: model groups ("Gemini Models", "Claude
 * and GPT models"), each with a weekly and a five-hour bucket reported as the
 * fraction remaining. The command starts no conversation and spends no quota.
 */

function resetTime(value: unknown): string | null {
	const time = typeof value === "string" ? Date.parse(value) : NaN;
	// The CLI prints the epoch for a bucket that has no reset scheduled.
	return Number.isFinite(time) && time > 0 ? new Date(time).toISOString() : null;
}

/** One window per bucket, labelled with its group and marked weekly ("week") or
 * five-hour ("session"); null when the output has none. */
export function parseAgyUsage(stdout: string): SubscriptionUsageWindow[] | null {
	let value: unknown;
	try { value = JSON.parse(stdout); } catch { return null; }
	const groups = (value as { command?: { data?: { groups?: unknown } } } | null)?.command?.data?.groups;
	if (!Array.isArray(groups)) return null;
	const windows: SubscriptionUsageWindow[] = [];
	for (const group of groups) {
		if (!group || typeof group !== "object") continue;
		const { name, buckets } = group as { name?: unknown; buckets?: unknown };
		if (typeof name !== "string" || !name.trim() || name.length > 80 || !Array.isArray(buckets)) continue;
		for (const bucket of buckets) {
			if (!bucket || typeof bucket !== "object") continue;
			const { window, remaining_fraction: remaining, reset_time: reset } = bucket as Record<string, unknown>;
			if (typeof remaining !== "number" || !Number.isFinite(remaining) || (window !== "weekly" && window !== "5h")) continue;
			windows.push({
				label: name.trim(),
				kind: window === "weekly" ? "week" : "session",
				utilization: Math.min(100, Math.max(0, (1 - remaining) * 100)),
				resetsAt: resetTime(reset),
			});
		}
	}
	return windows.length > 0 ? windows : null;
}

/** The current reading, or null when the CLI is missing, signed out, or unreadable. */
export async function readAgyUsage(findBinary: () => string | null = getAgyBinary, run: RunAgy = runAgy): Promise<SubscriptionUsageWindow[] | null> {
	const binary = findBinary();
	if (!binary) return null;
	try { return parseAgyUsage(await run(binary, ["usage", "--json"], 20_000)); } catch { return null; }
}
