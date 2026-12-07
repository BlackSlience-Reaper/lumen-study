"use client";
/**
 * Settings › Providers › Subscriptions (2026-12-05): every account-based
 * connection in one list — ChatGPT, Claude (the Claude Code CLI, folded in
 * from the old "External CLI" group), GitHub Copilot and Grok — each with
 * its mark, status, control and plan usage. The connect/manage dialogs are
 * the existing ones, opened through their root providers.
 */
import { NATIVE_SUBSCRIPTIONS, type NativeSubscriptionProviderId, type SubscriptionUsageProviderId } from "@/src/core";
import { Button } from "@/components/ui/button";
import { useChatGPTUI } from "./chatgpt-connection";
import { emptySubscriptionStatus, useNativeSubscriptionUI } from "./subscription-connections";
import { ClaudeCodeInstallationStatus } from "./claude-code-status";
import { AntigravityInstallationStatus } from "./antigravity-status";
import { useSettingsStrings } from "./strings";
import { SubscriptionRow } from "./subscription-row";
import { OnlineDot, UsageMeters, UsageUnavailable } from "./usage-meters";
import { useSubscriptionUsage } from "./subscription-usage-client";

const USAGE_PAGE: Record<SubscriptionUsageProviderId, string> = {
	chatgpt: "https://chatgpt.com/settings/usage",
	"github-copilot": "https://github.com/settings/copilot/features",
	xai: "https://grok.com/",
};

function Usage({ providerId }: { providerId: SubscriptionUsageProviderId }) {
	const s = useSettingsStrings();
	const { reading, loading } = useSubscriptionUsage(providerId);
	if (reading && reading.windows.length > 0) return <>
		<UsageMeters windows={reading.windows} testid={`${providerId}-usage`} />
		{/* A reading from the Codex CLI's own logs: say so, and when it was taken. */}
		{reading.source === "codex" && <p className="text-xs text-muted-foreground" data-testid={`${providerId}-usage-source`}>
			{s.subUsageFromCodex(new Date(reading.observedAt).toLocaleString(s.usageLocale, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }))}
		</p>}
	</>;
	if (loading) return <p className="text-xs text-muted-foreground">{s.subReadingUsage}</p>;
	// ChatGPT: the usage endpoint refused and Codex has no record on this machine.
	const note = providerId === "xai" ? s.subNoUsageYet : s.subUsageUnavailable;
	return <UsageUnavailable href={USAGE_PAGE[providerId]} note={note} />;
}

function ActionButton({ connected, disabled, onClick, testid }: { connected: boolean; disabled: boolean; onClick: () => void; testid?: string }) {
	const s = useSettingsStrings();
	return <Button type="button" size="xs" variant={connected ? "ghost" : "outline"} data-testid={testid}
		className={`cursor-pointer disabled:cursor-not-allowed ${connected ? "text-muted-foreground hover:text-foreground" : ""}`}
		disabled={disabled} onClick={onClick}>{connected ? s.subManage : s.subConnect}</Button>;
}

function ChatGPTRow() {
	const s = useSettingsStrings();
	const ui = useChatGPTUI();
	const active = ui.status.accounts.find((a) => a.id === ui.status.activeId && a.connected);
	const accounts = ui.status.accounts.filter((a) => a.connected);
	const status = active
		? <span className="inline-flex items-center gap-2">
			<OnlineDot />
			{accounts.length > 1
				? <select aria-label={s.subAccount} value={active.id} disabled={ui.busy || ui.status.pending} onChange={(event) => ui.select(event.target.value)}
					className="-ml-0.5 max-w-full rounded-sm border border-border bg-background px-1.5 py-0.5 text-[13px] text-foreground">
					{accounts.map((a) => <option key={a.id} value={a.id}>{a.email || s.subAccount}</option>)}
				</select>
				: <span>{active.email || s.subConnected}</span>}
		</span>
		: ui.status.pending ? s.subWaitingBrowser : ui.status.available ? s.subNotConnected : s.subNeedsDesktop;
	return <SubscriptionRow icon="chatgpt" name="ChatGPT" status={status} testid="chatgpt-connection"
		control={<ActionButton connected={!!active} testid={active ? undefined : "chatgpt-login"}
			disabled={!ui.status.available || ui.busy || ui.status.pending}
			onClick={() => active ? ui.manage(active.id) : ui.connect()} />}>
		{ui.inlineError && <p role="alert" className="text-xs text-error">{ui.inlineError}</p>}
		{ui.warning && <div role="alert" data-testid="chatgpt-revocation-warning" className="rounded-sm border border-border px-3 py-2 text-xs text-muted-foreground">{s.chatgptRevocation}<button type="button" className="ml-2 cursor-pointer underline underline-offset-2" onClick={ui.dismissWarning}>{s.dismiss}</button></div>}
		{active && <Usage providerId="chatgpt" />}
	</SubscriptionRow>;
}

function NativeRow({ providerId }: { providerId: NativeSubscriptionProviderId }) {
	const s = useSettingsStrings();
	const ui = useNativeSubscriptionUI();
	const descriptor = NATIVE_SUBSCRIPTIONS.find((p) => p.providerId === providerId)!;
	const status = ui.statuses.find((s) => s.providerId === providerId) ?? emptySubscriptionStatus(providerId);
	const line = status.pending ? s.subWaiting
		: status.connected ? <span className="inline-flex items-center gap-2"><OnlineDot /><span>{s.subConnected}</span></span>
		: status.connectionId ? s.subNeedsAttention
		: status.available ? s.subNotConnected : s.subNeedsDesktop;
	return <SubscriptionRow icon={providerId} name={descriptor.label} status={line} testid={`${providerId}-connection`}
		control={<ActionButton connected={!!status.connectionId}
			disabled={ui.busy || !status.available || ui.statuses.some((s) => s.pending)}
			onClick={() => ui.open(providerId)} />}>
		{status.error && <p role="alert" className="text-xs text-error">{status.error}</p>}
		{status.connected && <Usage providerId={providerId} />}
	</SubscriptionRow>;
}

export function SubscriptionList() {
	return <div data-testid="subscription-connections">
		<ChatGPTRow />
		<ClaudeCodeInstallationStatus />
		<AntigravityInstallationStatus />
		{NATIVE_SUBSCRIPTIONS.map((p) => <NativeRow key={p.providerId} providerId={p.providerId} />)}
	</div>;
}
