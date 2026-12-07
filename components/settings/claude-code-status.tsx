"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { CLAUDE_CODE_MINIMUM_VERSION, type ClaudeCodeAuthOperation, type ClaudeCodeAuthStatus, type ClaudeCodeStatus, type ClaudeCodeUsage, type ClaudeCodeUsageWindow, type UserSettings } from "@/src/core";
import { notifySettingsSaved, useSettingsSaved } from "@/components/settings-signal";
import { Button } from "@/components/ui/button";
import { Toggle } from "./controls";
import { settingsStrings, useSettingsStrings, type SettingsStrings } from "./strings";
import { SubscriptionRow } from "./subscription-row";
import { OnlineDot, RefreshIcon, UsageMeters, usageResetLabel, windowHasReset } from "./usage-meters";

export function claudeCodeStatusLabel(status: ClaudeCodeStatus | null, s: SettingsStrings = settingsStrings("en"), bare = false): string {
	switch (status?.state) {
		case "not-found": return s.ccNotFound;
		case "meets-minimum": return s.ccMeets(status.version, bare);
		case "update-required": return s.ccUpdateRequired(status.version, bare);
		default: return s.ccVersionUnknown;
	}
}

export function claudeCodeAuthLabel(auth: ClaudeCodeAuthStatus | null, s: SettingsStrings = settingsStrings("en")): string {
	if (auth?.state === "signed-out") return s.ccNotSignedIn;
	if (auth?.state !== "signed-in") return s.ccSignInUnknown;
	const parts = [s.ccSignedIn];
	if (auth.method === "subscription") parts.push(s.ccPlan(auth.plan));
	if (auth.email) parts.push(auth.email);
	return parts.join(" · ");
}

/** Signed in, but not through a Claude plan login: say who bills it. Models keep working. */
export function claudeCodeBillingWarning(auth: ClaudeCodeAuthStatus | null, s: SettingsStrings = settingsStrings("en")): string | null {
	if (auth?.state !== "signed-in") return null;
	switch (auth.method) {
		case "subscription": return null;
		case "api-key": return s.ccBillingApiKey;
		case "third-party": return s.ccBillingThirdParty;
		case "token": return s.ccBillingToken;
		default: return s.ccBillingOther;
	}
}

const AUTH_URL = "/api/claude-code/auth";
const AUTH_HEADERS = { "x-lumen-study-claude-code": "1" };

function isAuthStatus(value: unknown): value is ClaudeCodeAuthStatus {
	if (!value || typeof value !== "object" || Array.isArray(value)) return false;
	const v = value as Record<string, unknown>;
	return ["signed-in", "signed-out", "unavailable"].includes(v.state as string)
		&& (v.method === null || ["subscription", "api-key", "token", "third-party", "other"].includes(v.method as string))
		&& (v.plan === null || typeof v.plan === "string")
		&& (v.email === null || typeof v.email === "string")
		&& ["idle", "pending", "failed"].includes(v.login as string)
		&& typeof v.controls === "boolean";
}

function serverMessage(body: unknown, fallback: string): string {
	const message = body && typeof body === "object" ? (body as { error?: unknown }).error : undefined;
	return typeof message === "string" && message.length > 0 && message.length <= 300 ? message : fallback;
}

const USAGE_URL = "/api/claude-code/usage";

function isUsageWindow(value: unknown): value is ClaudeCodeUsageWindow {
	if (!value || typeof value !== "object" || Array.isArray(value)) return false;
	const v = value as Record<string, unknown>;
	return (v.utilization === null || (typeof v.utilization === "number" && Number.isFinite(v.utilization)))
		&& (v.resetsAt === null || typeof v.resetsAt === "string");
}

function isUsage(value: unknown): value is ClaudeCodeUsage {
	if (!value || typeof value !== "object" || Array.isArray(value)) return false;
	const v = value as Record<string, unknown>;
	return (v.fiveHour === null || isUsageWindow(v.fiveHour))
		&& (v.sevenDay === null || isUsageWindow(v.sevenDay))
		&& Array.isArray(v.models)
		&& v.models.every((row) => isUsageWindow(row) && typeof (row as { name?: unknown }).name === "string");
}

function resetTime(iso: string, locale = "en-US"): string {
	return new Date(iso).toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
}

/** "Resets at 2:40 AM" today, "Resets Wednesday 1:00 PM" within the week, else the date. */
export function claudeCodeResetLabel(iso: string | null, now = new Date()): string | null {
	return usageResetLabel(iso, now);
}

/** Plan usage for subscription logins, from the latest Claude Code turn. Hidden before any reading. */
function ClaudeCodeUsagePanel({ check }: { check: number }) {
	const s = useSettingsStrings();
	const [usage, setUsage] = useState<ClaudeCodeUsage | null>(null);
	useEffect(() => {
		const controller = new AbortController();
		void (async () => {
			try {
				const response = await fetch(USAGE_URL, { cache: "no-store", signal: controller.signal, headers: AUTH_HEADERS });
				const body = await response.json() as { usage?: unknown };
				if (!controller.signal.aborted) setUsage(response.ok && isUsage(body.usage) ? body.usage : null);
			} catch {
				if (!controller.signal.aborted) setUsage(null);
			}
		})();
		return () => controller.abort();
	}, [check]);
	if (!usage) return <p className="text-xs text-muted-foreground" data-testid="usage-unavailable">{s.ccUsageLater} · <a href="https://claude.ai/settings/usage" target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-foreground">{s.usageView}</a></p>;
	const now = Date.now();
	const atLimit = usage.fiveHour !== null && !windowHasReset(usage.fiveHour, now) && usage.fiveHour.utilization !== null && usage.fiveHour.utilization >= 100;
	const windows: Array<{ label: string; utilization: number | null; resetsAt: string | null }> = [];
	if (usage.fiveHour) windows.push({ label: s.ccCurrentSession, ...usage.fiveHour });
	if (usage.sevenDay) windows.push({ label: s.ccThisWeek, ...usage.sevenDay });
	for (const model of usage.models) windows.push({ label: model.name, utilization: model.utilization, resetsAt: model.resetsAt });
	return <div className="space-y-3" data-testid="claude-code-usage">
		{atLimit && <p className="text-sm font-medium text-foreground">
			{s.ccAtLimit(usage.fiveHour?.resetsAt ? resetTime(usage.fiveHour.resetsAt, s.usageLocale) : null)}
		</p>}
		<UsageMeters windows={windows} />
	</div>;
}

/** Sign-in runs in Claude Code's own browser flow; Lumen Study only starts, cancels,
 * and reads it. `check` changes whenever the user asks to check again. */
function ClaudeCodeSignIn({ check }: { check: number }) {
	const s = useSettingsStrings();
	const [auth, setAuth] = useState<ClaudeCodeAuthStatus | null>(null);
	const [reading, setReading] = useState(true);
	const [action, setAction] = useState<ClaudeCodeAuthOperation | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [confirmSignOut, setConfirmSignOut] = useState(false);
	const read = useRef<AbortController | null>(null);
	const write = useRef<AbortController | null>(null);

	const readAuth = useCallback(async () => {
		read.current?.abort();
		const controller = new AbortController();
		read.current = controller;
		setReading(true);
		try {
			const response = await fetch(AUTH_URL, { cache: "no-store", signal: controller.signal, headers: AUTH_HEADERS });
			const body: unknown = await response.json();
			if (!response.ok || !isAuthStatus(body)) throw new Error("status unavailable");
			if (!controller.signal.aborted) setAuth(body);
		} catch {
			if (!controller.signal.aborted) setAuth(null);
		} finally {
			if (!controller.signal.aborted) setReading(false);
		}
	}, []);
	useEffect(() => {
		void readAuth();
	}, [check, readAuth]);
	useEffect(() => () => { read.current?.abort(); write.current?.abort(); }, []);

	// While the CLI waits for the browser, poll only the login progress (no CLI process),
	// then read the full status once it ends.
	useEffect(() => {
		if (auth?.login !== "pending") return;
		let stopped = false;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const tick = async () => {
			try {
				const response = await fetch(`${AUTH_URL}?progress=1`, { cache: "no-store", headers: AUTH_HEADERS });
				const body = await response.json() as { login?: unknown };
				if (stopped) return;
				if (!response.ok || body.login !== "pending") { void readAuth(); return; }
			} catch {
				if (stopped) return;
			}
			timer = setTimeout(() => void tick(), 2000);
		};
		timer = setTimeout(() => void tick(), 2000);
		return () => { stopped = true; clearTimeout(timer); };
	}, [auth, readAuth]);

	const control = async (op: ClaudeCodeAuthOperation) => {
		write.current?.abort();
		const controller = new AbortController();
		write.current = controller;
		read.current?.abort();
		setAction(op);
		setError(null);
		try {
			const response = await fetch(AUTH_URL, { method: "POST", cache: "no-store", signal: controller.signal,
				headers: { ...AUTH_HEADERS, "Content-Type": "application/json" }, body: JSON.stringify({ op }) });
			const body: unknown = await response.json();
			if (!response.ok) throw new Error(serverMessage(body, s.ccAuthFailed));
			if (!isAuthStatus(body)) throw new Error(s.ccAuthFailed);
			if (!controller.signal.aborted) { setAuth(body); setReading(false); setConfirmSignOut(false); }
		} catch (cause) {
			if (!controller.signal.aborted) {
				setError(cause instanceof Error && cause.message !== "Failed to fetch" ? cause.message : s.ccAuthFailed);
				void readAuth();
			}
		} finally {
			if (!controller.signal.aborted) setAction(null);
		}
	};

	const pending = auth?.login === "pending";
	const signedIn = auth?.state === "signed-in";
	const subscription = signedIn && auth.method === "subscription";
	const warning = claudeCodeBillingWarning(auth, s);
	const busy = action !== null;
	const label = reading && !auth ? s.ccCheckingSignIn : pending ? s.ccWaitingBrowser : claudeCodeAuthLabel(auth, s);

	return <div className="space-y-2" data-testid="claude-code-sign-in">
		<div className="flex flex-wrap items-center gap-3">
			<span role="status" className="inline-flex items-center gap-2 text-[13px] text-foreground">
				{signedIn && !pending && <OnlineDot />}
				<span>{label}</span>
			</span>
			{auth?.controls && !confirmSignOut && <>
				{pending && <Button type="button" size="xs" variant="outline" className="cursor-pointer disabled:cursor-not-allowed" disabled={busy} onClick={() => void control("cancel")} data-testid="claude-code-sign-in-cancel">{s.cancel}</Button>}
				{!pending && auth.state !== "unavailable" && !subscription && <Button type="button" size="xs" variant="outline" className="cursor-pointer disabled:cursor-not-allowed" disabled={busy || reading} onClick={() => void control("login")} data-testid="claude-code-sign-in-start">{action === "login" ? s.ccOpeningBrowser : s.ccSignIn}</Button>}
				{!pending && signedIn && <Button type="button" size="xs" variant="ghost" className="cursor-pointer text-error hover:bg-error/10 hover:text-error disabled:cursor-not-allowed" disabled={busy || reading} onClick={() => { setError(null); setConfirmSignOut(true); }} data-testid="claude-code-sign-out">{s.ccSignOut}</Button>}
			</>}
		</div>
		{confirmSignOut && <div className="space-y-2" data-testid="claude-code-sign-out-confirmation">
			<p className="text-xs leading-relaxed text-foreground">{s.ccSignOutConfirm}</p>
			<div className="flex flex-wrap items-center gap-2">
				<Button type="button" size="xs" variant="destructive" className="cursor-pointer disabled:cursor-not-allowed" disabled={busy} onClick={() => void control("logout")} data-testid="claude-code-confirm-sign-out">{action === "logout" ? s.ccSigningOut : s.ccSignOutButton}</Button>
				<Button type="button" size="xs" variant="outline" className="cursor-pointer disabled:cursor-not-allowed" disabled={busy} onClick={() => setConfirmSignOut(false)}>{s.cancel}</Button>
			</div>
		</div>}
		{pending && auth?.controls && <p className="text-xs leading-relaxed text-muted-foreground">{s.ccFinishBefore}<code>claude auth login</code>{s.ccFinishAfter}</p>}
		{auth?.login === "failed" && !subscription && !pending && <p role="alert" className="text-xs text-error">{s.ccFailedBefore}<code>claude auth login</code>{s.ccFailedAfter}</p>}
		{error && <p role="alert" className="text-xs text-error">{error}</p>}
		{warning && <p role="alert" className="text-xs leading-relaxed text-warning">{warning}</p>}
		{auth?.state === "unavailable" && <p className="text-xs leading-relaxed text-muted-foreground">{s.ccStatusBefore}<code>claude auth status</code>{s.ccStatusAfter}</p>}
		{auth && !auth.controls && auth.state !== "unavailable" && <p className="text-xs leading-relaxed text-muted-foreground">{s.ccManualBefore}<code>claude auth login</code>{s.ccManualOr}<code>claude auth logout</code>{s.ccManualAfter}</p>}
		{subscription && !pending && <ClaudeCodeUsagePanel check={check} />}
	</div>;
}

/** `compact`: the first-run setup's subscription list, whose rows are a
 *  label and a control (connection-controls ConnectionRow) rather than
 *  Providers' marked two-line rows. Same state and controls either way. */
export function ClaudeCodeInstallationStatus({ compact = false }: { compact?: boolean } = {}) {
	const [enabled, setEnabled] = useState(false);
	const [loaded, setLoaded] = useState(false);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [status, setStatus] = useState<ClaudeCodeStatus | null>(null);
	const [busy, setBusy] = useState(false);
	const [checks, setChecks] = useState(0);
	const request = useRef<AbortController | null>(null);
	const settingsRead = useRef<AbortController | null>(null);
	const settingsWrite = useRef<AbortController | null>(null);

	const read = useCallback(async () => {
		settingsRead.current?.abort();
		const controller = new AbortController();
		settingsRead.current = controller;
		setLoaded(false);
		try {
			const response = await fetch("/api/settings", { cache: "no-store", signal: controller.signal });
			if (!response.ok) throw new Error("settings unavailable");
			const body = await response.json() as { settings: UserSettings | null };
			if (!controller.signal.aborted) {
				setEnabled(body.settings?.claudeCode?.enabled === true);
				setLoaded(true);
				setError(null);
			}
		} catch {
			if (!controller.signal.aborted) setError(s.ccLoadFailed);
		}
	}, []);
	useEffect(() => {
		void read();
		return () => { settingsRead.current?.abort(); settingsWrite.current?.abort(); };
	}, [read]);
	useSettingsSaved((section) => { if (section === "claudeCode") void read(); });

	const save = async (next: boolean) => {
		const controller = new AbortController();
		settingsWrite.current = controller;
		settingsRead.current?.abort();
		setSaving(true);
		setError(null);
		try {
			const response = await fetch("/api/settings/claudeCode", { method: "PUT", headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ enabled: next }), signal: controller.signal });
			if (!response.ok) throw new Error("settings write failed");
			const body = await response.json() as { settings: UserSettings };
			if (typeof body.settings?.claudeCode?.enabled !== "boolean") throw new Error("invalid settings response");
			if (!controller.signal.aborted) {
				setEnabled(body.settings.claudeCode.enabled);
				notifySettingsSaved("claudeCode");
			}
		} catch {
			if (!controller.signal.aborted) setError(s.ccSaveFailed);
		} finally {
			if (!controller.signal.aborted) setSaving(false);
		}
	};

	const refresh = useCallback(async () => {
		if (!enabled) return;
		request.current?.abort();
		const controller = new AbortController();
		request.current = controller;
		setBusy(true);
		try {
			const response = await fetch("/api/claude-code", { cache: "no-store", signal: controller.signal, headers: { "x-lumen-study-claude-code": "1" } });
			if (!response.ok) throw new Error("status unavailable");
			const value = await response.json() as ClaudeCodeStatus;
			if (!["not-found", "meets-minimum", "update-required", "version-unchecked"].includes(value.state)
				|| value.minimumVersion !== CLAUDE_CODE_MINIMUM_VERSION
				|| (value.version !== null && (typeof value.version !== "string" || !/^\d+\.\d+\.\d+$/.test(value.version)))) throw new Error("invalid status");
			if (!controller.signal.aborted) setStatus(value);
		} catch {
			if (!controller.signal.aborted) setStatus(null);
		} finally {
			if (!controller.signal.aborted) setBusy(false);
		}
	}, [enabled]);
	useEffect(() => {
		if (enabled) void refresh();
		else { request.current?.abort(); setStatus(null); setBusy(false); }
		return () => request.current?.abort();
	}, [enabled, refresh]);

	const s = useSettingsStrings();
	const version = busy ? s.ccChecking : `Claude Code · ${claudeCodeStatusLabel(status, s, true)}`;
	const control = <>
		{enabled && <Button type="button" size="xs" variant="ghost" className="cursor-pointer gap-1.5 text-muted-foreground hover:text-foreground disabled:cursor-not-allowed" disabled={busy} onClick={() => { void refresh(); setChecks((count) => count + 1); }} data-testid="claude-code-check-again"><RefreshIcon spinning={busy} />{s.subCheckAgain}</Button>}
		<Toggle label="Claude Code" checked={enabled} disabled={!loaded || saving} onChange={(next) => void save(next)} />
	</>;
	const details = <>
		{error && <p role="alert" className="text-xs text-error">{error}</p>}
		{enabled && status?.state === "meets-minimum" && <ClaudeCodeSignIn check={checks} />}
	</>;
	if (compact) {
		return <div className="flex flex-col gap-2" data-testid="claude-code-installation">
			<div className="flex flex-wrap items-center gap-3">
				<span className="font-ui text-xs text-foreground">Claude</span>
				<span className="text-xs text-muted-foreground">{!enabled ? s.subOff : version}</span>
				<span className="ml-auto flex items-center gap-2">{control}</span>
			</div>
			{details}
		</div>;
	}
	return <SubscriptionRow icon="claude" name="Claude" testid="claude-code-installation" status={!enabled ? s.subOff : version} control={control}>
		{details}
	</SubscriptionRow>;
}
