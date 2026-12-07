"use client";
/**
 * Plan-usage meters shared by every subscription row (2026-12-05): the
 * format Claude's own settings use — label with its reset time on the
 * left, a thin bar with semantic gradient tiers, "N% used" on the right.
 */
import type { CSSProperties } from "react";
import { settingsStrings, useSettingsStrings, type SettingsStrings } from "./strings";
import type { SubscriptionUsageWindow } from "@/src/core";

export type UsageTier = "low" | "mid" | "high";

export function usageTier(used: number | null): UsageTier {
	if (used !== null && used >= 90) return "high";
	if (used !== null && used >= 65) return "mid";
	return "low";
}

export function OnlineDot({ className = "" }: { className?: string }) {
	return <span aria-hidden="true" data-testid="online-dot" className={`lh-online-dot shrink-0 ${className}`} />;
}

export function RefreshIcon({ spinning = false, className = "size-3" }: { spinning?: boolean; className?: string }) {
	return <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" data-spinning={spinning ? "true" : undefined} className={`lh-refresh-icon shrink-0 ${className}`}>
		<path d="M13.5 8a5.5 5.5 0 1 1-1.35-3.62" />
		<path d="M13.5 2.75v2.75h-2.75" />
	</svg>;
}

function clock(at: Date, locale = "en-US"): string {
	return at.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
}

/** "Resets at 2:40 AM" today, "Resets Wednesday 1:00 PM" within the week, else the date. */
export function usageResetLabel(iso: string | null, now = new Date(), s: SettingsStrings = settingsStrings("en")): string | null {
	if (!iso) return null;
	const at = new Date(iso);
	if (Number.isNaN(at.getTime())) return null;
	const locale = s.usageLocale;
	if (at.toDateString() === now.toDateString()) return s.usageResetsAt(clock(at, locale));
	if (at.getTime() - now.getTime() < 6 * 24 * 3600_000) return s.usageResetsOn(at.toLocaleDateString(locale, { weekday: "long" }), clock(at, locale));
	return s.usageResetsDate(at.toLocaleDateString(locale, { month: "short", day: "numeric" }), clock(at, locale));
}

/** A reading is from the last request: once its window has reset, it is 0% used. */
export function windowHasReset(window: Pick<SubscriptionUsageWindow, "resetsAt">, now: number): boolean {
	return window.resetsAt !== null && Date.parse(window.resetsAt) <= now;
}

function UsageMeter({ window, now, index }: { window: SubscriptionUsageWindow; now: number; index: number }) {
	const s = useSettingsStrings();
	const reset = windowHasReset(window, now);
	const used = reset ? 0 : window.utilization === null ? null : Math.round(Math.min(100, Math.max(0, window.utilization)));
	const tier = usageTier(used);
	const empty = used === null || used <= 0;
	const ratio = empty ? 0 : used / 100;
	const delay = `${Math.min(index, 8) * 40}ms`;
	const resetLabel = reset ? null : usageResetLabel(window.resetsAt, new Date(now), s);
	const sub = [resetLabel, reset ? null : window.detail].filter(Boolean).join(" · ");
	const label = window.kind === "week" ? s.ccThisWeek : window.kind === "session" ? s.ccCurrentSession : window.label;
	const percentTone = tier === "high" ? "font-medium text-error" : tier === "mid" ? "font-medium text-warning" : "text-muted-foreground";
	return <div className="lh-usage-row -mx-2 grid grid-cols-[minmax(0,11rem)_minmax(0,1fr)_5.5rem] items-center gap-4 rounded-md px-2 py-1" data-testid="usage-meter" data-tier={tier}>
		<div className="min-w-0">
			<div className="truncate text-sm text-foreground">{label}</div>
			{sub && <div className="truncate text-xs text-muted-foreground">{sub}</div>}
		</div>
		<div className="h-1.5 overflow-hidden rounded-full bg-foreground/10" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={used ?? undefined}>
			<div
				className={`lh-usage-fill h-full w-full rounded-full ${empty ? "opacity-0" : ""}`}
				data-tier={tier}
				style={{ "--lh-usage-ratio": ratio, "--lh-usage-delay": delay } as CSSProperties}
			/>
		</div>
		<span className={`lh-usage-percent text-right text-xs tabular-nums ${percentTone}`} data-tier={tier}>{used === null ? "—" : s.usageUsed(used)}</span>
	</div>;
}

export function UsageMeters({ windows, testid, staggerOffset = 0 }: { windows: readonly SubscriptionUsageWindow[]; testid?: string; staggerOffset?: number }) {
	const now = Date.now();
	return <div className="space-y-1.5" data-testid={testid}>
		{windows.map((window, i) => <UsageMeter key={window.label} window={window} now={now} index={staggerOffset + i} />)}
	</div>;
}

/** No reading available: say so plainly and point at the provider's own page. */
export function UsageUnavailable({ href, note }: { href: string; note?: string }) {
	const s = useSettingsStrings();
	return <p className="text-xs text-muted-foreground" data-testid="usage-unavailable">
		{note ?? s.usageUnavailableYet} · <a href={href} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-foreground">{s.usageView}</a>
	</p>;
}
