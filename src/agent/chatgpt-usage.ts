import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { SubscriptionUsageReading, SubscriptionUsageWindow } from "../core/contracts/subscriptions.ts";
import { chatGPTRequest } from "./chatgpt-bridge.ts";

/**
 * CHATGPT PLAN USAGE, READ ON DEMAND (owner 2026-12-06). The app's ChatGPT
 * sign-in calls api.openai.com, whose replies carry no plan-usage headers,
 * so the meters had nothing to show. Two sources, in order:
 *
 *   1. ChatGPT's usage endpoint (the one the Codex CLI reads), called by the
 *      process that owns the sign-in (electron/chatgpt.cjs usage()). Whether
 *      it accepts this app's token is not known in advance; a refusal just
 *      moves on.
 *   2. The newest rate-limit record the Codex CLI on this machine wrote into
 *      its session logs (~/.codex/sessions). These are not tied to the
 *      signed-in account (Codex's credentials are never read), so the reading
 *      says it came from Codex and when.
 */

/** Live reads at most this often; Settings and the sidebar both ask. */
const LIVE_TTL_MS = 60_000;
/** How many of the newest Codex session logs to look through. */
const CODEX_FILES = 30;
/** Only the end of a log is read: the newest record is near it. */
const CODEX_TAIL_BYTES = 512 * 1024;

const SESSION_MINUTES = 300;
const WEEK_MINUTES = 10_080;

function isRecord(value: unknown): value is Record<string, unknown> {
	return !!value && typeof value === "object" && !Array.isArray(value);
}
function finite(value: unknown): number | null {
	return typeof value === "number" && Number.isFinite(value) ? value : null;
}
function iso(ms: number | null): string | null {
	if (ms === null) return null;
	const date = new Date(ms);
	return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

/** Which meter a window is, from its length: the 5-hour one or the weekly one. */
function windowKind(minutes: number | null, fallback: "session" | "week"): "session" | "week" {
	if (minutes === null) return fallback;
	return Math.abs(minutes - WEEK_MINUTES) < Math.abs(minutes - SESSION_MINUTES) ? "week" : "session";
}
function usageWindow(kind: "session" | "week", used: number, resetsAt: string | null): SubscriptionUsageWindow {
	return { label: kind === "week" ? "This week" : "Current session", kind, utilization: Math.min(100, Math.max(0, used)), resetsAt };
}

/** The usage endpoint's body: { plan_type, rate_limit: { primary_window, secondary_window } }. */
export function readingFromUsageBody(body: unknown, now = Date.now()): SubscriptionUsageReading | null {
	if (!isRecord(body)) return null;
	const limits = isRecord(body.rate_limit) ? body.rate_limit : null;
	const windows: SubscriptionUsageWindow[] = [];
	for (const [key, fallback] of [["primary_window", "session"], ["secondary_window", "week"]] as const) {
		const window = limits && isRecord(limits[key]) ? limits[key] as Record<string, unknown> : null;
		const used = finite(window?.used_percent);
		if (!window || used === null) continue;
		const seconds = finite(window.limit_window_seconds);
		const resetAt = finite(window.reset_at);
		const resetAfter = finite(window.reset_after_seconds);
		const resetsAt = iso(resetAt !== null ? resetAt * 1000 : resetAfter !== null ? now + resetAfter * 1000 : null);
		windows.push(usageWindow(windowKind(seconds === null ? null : seconds / 60, fallback), used, resetsAt));
	}
	const plan = typeof body.plan_type === "string" && body.plan_type.trim() ? body.plan_type.trim() : undefined;
	return windows.length ? { windows, observedAt: new Date(now).toISOString(), source: "chatgpt", ...(plan ? { plan } : {}) } : null;
}

/** One Codex token_count record's rate_limits: { primary, secondary, plan_type }. */
export function readingFromCodexLimits(limits: unknown, observedAt: string): SubscriptionUsageReading | null {
	if (!isRecord(limits)) return null;
	const windows: SubscriptionUsageWindow[] = [];
	for (const [key, fallback] of [["primary", "session"], ["secondary", "week"]] as const) {
		const window = isRecord(limits[key]) ? limits[key] as Record<string, unknown> : null;
		const used = finite(window?.used_percent);
		if (!window || used === null) continue;
		const resetsAt = finite(window.resets_at);
		windows.push(usageWindow(windowKind(finite(window.window_minutes), fallback), used, iso(resetsAt === null ? null : resetsAt * 1000)));
	}
	const plan = typeof limits.plan_type === "string" && limits.plan_type.trim() ? limits.plan_type.trim() : undefined;
	return windows.length ? { windows, observedAt, source: "codex", ...(plan ? { plan } : {}) } : null;
}

/** The newest record in one log's text, or null. Lines are read from the end. */
export function newestCodexReading(text: string): SubscriptionUsageReading | null {
	const lines = text.split("\n");
	for (let i = lines.length - 1; i >= 0; i--) {
		const line = lines[i]!;
		if (!line.includes("\"rate_limits\":{")) continue;
		let entry: unknown;
		try { entry = JSON.parse(line); } catch { continue; }
		if (!isRecord(entry) || !isRecord(entry.payload)) continue;
		const limits = entry.payload.rate_limits;
		// Model-specific limits carry their own id; the plan's own is "codex".
		if (!isRecord(limits) || (limits.limit_id !== undefined && limits.limit_id !== null && limits.limit_id !== "codex")) continue;
		const observedAt = typeof entry.timestamp === "string" && Number.isFinite(Date.parse(entry.timestamp)) ? new Date(entry.timestamp).toISOString() : null;
		if (!observedAt) continue;
		const reading = readingFromCodexLimits(limits, observedAt);
		if (reading) return reading;
	}
	return null;
}

function codexSessionsDir(): string {
	const home = process.env.CODEX_HOME?.trim() || path.join(os.homedir(), ".codex");
	return path.join(home, "sessions");
}

/** Newest first: sessions/YYYY/MM/DD/rollout-*.jsonl, by name then mtime. */
function newestCodexLogs(root: string, limit: number): string[] {
	const files: string[] = [];
	const desc = (dir: string) => {
		try { return fs.readdirSync(/* turbopackIgnore: true */ dir).sort().reverse(); } catch { return []; }
	};
	for (const year of desc(root)) {
		for (const month of desc(path.join(root, year))) {
			for (const day of desc(path.join(root, year, month))) {
				const dir = path.join(root, year, month, day);
				const logs = desc(dir).filter((name) => name.startsWith("rollout-") && name.endsWith(".jsonl")).map((name) => path.join(dir, name));
				logs.sort((a, b) => mtime(b) - mtime(a));
				files.push(...logs);
				if (files.length >= limit) return files.slice(0, limit);
			}
		}
	}
	return files;
}
function mtime(file: string): number {
	try { return fs.statSync(/* turbopackIgnore: true */ file).mtimeMs; } catch { return 0; }
}
function tail(file: string): string {
	const handle = fs.openSync(/* turbopackIgnore: true */ file, "r");
	try {
		const size = fs.fstatSync(handle).size;
		const length = Math.min(size, CODEX_TAIL_BYTES);
		const buffer = Buffer.alloc(length);
		fs.readSync(handle, buffer, 0, length, size - length);
		return buffer.toString("utf8");
	} finally { fs.closeSync(handle); }
}

/** The newest Codex reading on this machine, or null. */
export function readCodexUsage(root = codexSessionsDir()): SubscriptionUsageReading | null {
	let best: SubscriptionUsageReading | null = null;
	for (const file of newestCodexLogs(root, CODEX_FILES)) {
		let reading: SubscriptionUsageReading | null = null;
		try { reading = newestCodexReading(tail(file)); } catch { continue; }
		if (reading && (!best || Date.parse(reading.observedAt) > Date.parse(best.observedAt))) best = reading;
		// Logs are newest first: once one has a reading, older ones cannot beat
		// it by much, but a log can stay open for days, so look a few further.
		if (best && Date.now() - mtime(file) > 3 * 86_400_000) break;
	}
	return best;
}

interface LiveValue { accountId: string | null; plan: string | null; body: unknown }
const cache: { at: number; accountId: string | null; reading: SubscriptionUsageReading | null; plan: string | null } = { at: 0, accountId: null, reading: null, plan: null };

/** The usage to show for the active account and its plan: the endpoint's
 * reading (cached a minute), else the stored header reading, else Codex's.
 * The plan comes from the sign-in's own claim first, then the reading. */
export async function readChatGPTUsage(activeId: string | null, stored: SubscriptionUsageReading | null, force = false): Promise<{ reading: SubscriptionUsageReading | null; plan: string | null }> {
	if (activeId && (force || cache.accountId !== activeId || Date.now() - cache.at > LIVE_TTL_MS)) {
		let value: LiveValue | null = null;
		try { value = await chatGPTRequest<LiveValue>("usage"); } catch { value = null; }
		const own = value?.accountId === activeId;
		cache.at = Date.now();
		cache.accountId = activeId;
		cache.reading = own ? readingFromUsageBody(value!.body) : null;
		cache.plan = own && typeof value!.plan === "string" ? value!.plan : null;
	}
	const current = activeId !== null && cache.accountId === activeId;
	const reading = (current ? cache.reading : null) ?? stored ?? readCodexUsage();
	const plan = (current ? cache.plan : null) ?? reading?.plan ?? null;
	return { reading, plan };
}

/** Drop the cached live read (a ChatGPT reply just changed the numbers). */
export function invalidateChatGPTUsage(): void {
	cache.at = 0;
}
