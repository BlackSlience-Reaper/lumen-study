"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ANTIGRAVITY_MINIMUM_VERSION, type AntigravityAccountStatus, type AntigravityStatus, type SubscriptionUsageWindow, type UserSettings } from "@/src/core";
import { notifySettingsSaved, useSettingsSaved } from "@/components/settings-signal";
import { Button } from "@/components/ui/button";
import { claudeCodeStatusLabel } from "./claude-code-status";
import { Toggle } from "./controls";
import { useSettingsStrings, type SettingsStrings } from "./strings";
import { SubscriptionRow } from "./subscription-row";
import { OnlineDot, RefreshIcon, UsageMeters } from "./usage-meters";

/**
 * The Antigravity CLI (`agy`) row in Settings › Providers: an app-wide opt-in
 * (off by default), the installed version against the minimum, whether the
 * CLI's account answered, and the plan's weekly and five-hour quota. Sign-in
 * happens in the CLI or the Antigravity app; Lumen Study only reads status.
 */

type Status = AntigravityStatus & { account: AntigravityAccountStatus | null };

const STATUS_URL = "/api/antigravity";
const HEADERS = { "x-lumen-study-antigravity": "1" };
const INSTALL_URL = "https://antigravity.google/docs/install/";
let cachedStatus: Status | null = null;

function isWindow(value: unknown): value is SubscriptionUsageWindow {
	if (!value || typeof value !== "object" || Array.isArray(value)) return false;
	const v = value as Record<string, unknown>;
	return typeof v.label === "string" && v.label.length > 0 && v.label.length <= 80
		&& (v.utilization === null || (typeof v.utilization === "number" && Number.isFinite(v.utilization)))
		&& (v.resetsAt === null || typeof v.resetsAt === "string")
		&& (v.kind === "week" || v.kind === "session");
}

export function isAntigravityStatus(value: unknown): value is Status {
	if (!value || typeof value !== "object" || Array.isArray(value)) return false;
	const v = value as Record<string, unknown>;
	if (!["not-found", "meets-minimum", "update-required", "version-unchecked"].includes(v.state as string)
		|| v.minimumVersion !== ANTIGRAVITY_MINIMUM_VERSION
		|| (v.version !== null && (typeof v.version !== "string" || !/^\d+\.\d+\.\d+$/.test(v.version)))) return false;
	if (v.account === null) return true;
	const account = v.account as Record<string, unknown> | undefined;
	return !!account && typeof account === "object" && (account.state === "signed-in" || account.state === "unknown")
		&& Array.isArray(account.usage) && account.usage.every(isWindow)
		&& typeof account.models === "number" && Number.isSafeInteger(account.models) && account.models >= 0;
}

const WINDOW_ORDER: Record<NonNullable<SubscriptionUsageWindow["kind"]>, number> = {
	session: 0,
	week: 1,
};

/** The CLI's model groups in the order it lists them, each ordered like Claude
 *  (current session above this week) with localized headings and window labels. */
export function antigravityUsageGroups(usage: readonly SubscriptionUsageWindow[], s: SettingsStrings): { name: string; windows: SubscriptionUsageWindow[] }[] {
	const groups: { raw: string; name: string; windows: SubscriptionUsageWindow[] }[] = [];
	for (const { kind, label, ...window } of usage) {
		let group = groups.find((candidate) => candidate.raw === label);
		if (!group) groups.push(group = { raw: label, name: s.agGroupName(label), windows: [] });
		group.windows.push({
			...window,
			kind,
			label: kind === "week" ? s.ccThisWeek : kind === "session" ? s.ccCurrentSession : label,
		});
	}
	for (const group of groups) {
		group.windows.sort((a, b) => (a.kind ? WINDOW_ORDER[a.kind] : 2) - (b.kind ? WINDOW_ORDER[b.kind] : 2));
	}
	return groups.map(({ name, windows }) => ({ name, windows }));
}

/** `compact`: the first-run setup's subscription list (see ClaudeCodeInstallationStatus). */
export function AntigravityInstallationStatus({ compact = false }: { compact?: boolean } = {}) {
	const s = useSettingsStrings();
	const [enabled, setEnabled] = useState(false);
	const [loaded, setLoaded] = useState(false);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [status, setStatus] = useState<Status | null>(() => cachedStatus);
	const [busy, setBusy] = useState(false);
	const request = useRef<AbortController | null>(null);
	const revalidateRequest = useRef<AbortController | null>(null);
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
				setEnabled(body.settings?.antigravity?.enabled === true);
				setLoaded(true);
				setError(null);
			}
		} catch {
			if (!controller.signal.aborted) setError(s.agLoadFailed);
		}
	}, [s]);
	useEffect(() => {
		void read();
		return () => { settingsRead.current?.abort(); settingsWrite.current?.abort(); };
	}, [read]);
	useSettingsSaved((section) => { if (section === "antigravity") void read(); });

	const save = async (next: boolean) => {
		const controller = new AbortController();
		settingsWrite.current = controller;
		settingsRead.current?.abort();
		setSaving(true);
		setError(null);
		try {
			const response = await fetch("/api/settings/antigravity", { method: "PUT", headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ enabled: next }), signal: controller.signal });
			if (!response.ok) throw new Error("settings write failed");
			const body = await response.json() as { settings: UserSettings };
			if (typeof body.settings?.antigravity?.enabled !== "boolean") throw new Error("invalid settings response");
			if (!controller.signal.aborted) {
				setEnabled(body.settings.antigravity.enabled);
				notifySettingsSaved("antigravity");
			}
		} catch {
			if (!controller.signal.aborted) setError(s.agSaveFailed);
		} finally {
			if (!controller.signal.aborted) setSaving(false);
		}
	};

	const refresh = useCallback(async (check: boolean) => {
		request.current?.abort();
		revalidateRequest.current?.abort();
		const controller = new AbortController();
		request.current = controller;
		setBusy(true);
		try {
			const response = await fetch(check ? `${STATUS_URL}?check=1` : STATUS_URL, { cache: "no-store", signal: controller.signal, headers: HEADERS });
			const value: unknown = await response.json();
			if (!response.ok || !isAntigravityStatus(value)) throw new Error("status unavailable");
			if (!controller.signal.aborted) {
				const prevModels = cachedStatus?.account?.models;
				cachedStatus = value;
				setStatus(value);
				// Only notify model pickers when the model count changed or the user explicitly checked.
				if (value.account && (check || value.account.models !== prevModels)) notifySettingsSaved("antigravity");
				// Server returned a stale cached snapshot and started a background probe:
				// quietly await the refreshed snapshot without blanking the meters.
				if (!check && response.headers.get("x-lumen-study-cache") === "stale") {
					const bg = new AbortController();
					revalidateRequest.current = bg;
					void fetch(`${STATUS_URL}?wait=1`, { cache: "no-store", signal: bg.signal, headers: HEADERS })
						.then(async (res) => {
							const next: unknown = await res.json();
							if (!bg.signal.aborted && res.ok && isAntigravityStatus(next)) {
								const before = cachedStatus?.account?.models;
								cachedStatus = next;
								setStatus(next);
								if (next.account && next.account.models !== before) notifySettingsSaved("antigravity");
							}
						})
						.catch(() => {});
				}
			}
		} catch {
			if (!controller.signal.aborted && (check || !cachedStatus)) {
				cachedStatus = null;
				setStatus(null);
			}
		} finally {
			if (!controller.signal.aborted) setBusy(false);
		}
	}, []);
	useEffect(() => {
		if (enabled) void refresh(false);
		else if (loaded) {
			request.current?.abort();
			revalidateRequest.current?.abort();
			cachedStatus = null;
			setStatus(null);
			setBusy(false);
		}
		return () => {
			request.current?.abort();
			revalidateRequest.current?.abort();
		};
	}, [enabled, loaded, refresh]);

	const version = busy && !status ? s.agChecking : `Antigravity CLI · ${claudeCodeStatusLabel(status, s, true)}`;
	const account = status?.account;
	const groups = account?.state === "signed-in" ? antigravityUsageGroups(account.usage, s) : [];
	let staggerCursor = 0;
	const control = <>
		{enabled && <Button type="button" size="xs" variant="ghost" className="cursor-pointer gap-1.5 text-muted-foreground hover:text-foreground disabled:cursor-not-allowed" disabled={busy} onClick={() => void refresh(true)} data-testid="antigravity-check-again"><RefreshIcon spinning={busy} />{s.subCheckAgain}</Button>}
		<Toggle label="Antigravity" checked={enabled} disabled={!loaded || saving} onChange={(next) => void save(next)} />
	</>;
	const details = <>
		{error && <p role="alert" className="text-xs text-error">{error}</p>}
		{enabled && status?.state === "not-found" && <p className="text-xs leading-relaxed text-muted-foreground" data-testid="antigravity-install-hint">{s.agInstallBefore}<code>agy</code>{s.agInstallAfter} <a href={INSTALL_URL} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-foreground">{s.agInstallLink}</a></p>}
		{enabled && status?.state === "update-required" && <p className="text-xs leading-relaxed text-muted-foreground">{s.agUpdateBefore}<code>agy update</code>{s.agUpdateAfter}</p>}
		{enabled && account?.state === "signed-in" && <>
			<span role="status" className="inline-flex items-center gap-2 text-[13px] text-foreground" data-testid="antigravity-account">
				<OnlineDot />
				<span>{s.agSignedIn(account.models)}</span>
			</span>
			{groups.length > 0 && <div className="space-y-4" data-testid="antigravity-usage">
				{groups.map((group) => {
					const offset = staggerCursor;
					staggerCursor += group.windows.length;
					return <div key={group.name} className="space-y-2">
						<div className="text-xs font-medium text-muted-foreground">{group.name}</div>
						<UsageMeters windows={group.windows} staggerOffset={offset} />
					</div>;
				})}
			</div>}
		</>}
		{enabled && account?.state === "unknown" && <p className="text-xs leading-relaxed text-muted-foreground" data-testid="antigravity-sign-in-hint">{s.agSignInBefore}<code>agy</code>{s.agSignInAfter}</p>}
	</>;
	if (compact) {
		return <div className="flex flex-col gap-2" data-testid="antigravity-installation">
			<div className="flex flex-wrap items-center gap-3">
				<span className="font-ui text-xs text-foreground">Antigravity</span>
				<span className="text-xs text-muted-foreground">{!enabled ? s.subOff : version}</span>
				<span className="ml-auto flex items-center gap-2">{control}</span>
			</div>
			{details}
		</div>;
	}
	return <SubscriptionRow icon="antigravity" name="Antigravity" testid="antigravity-installation" status={!enabled ? s.subOff : version} control={control}>
		{details}
	</SubscriptionRow>;
}
