"use client";
/**
 * Settings › Providers › Billing (owner, 2026-12-11): when Claude or OpenAI
 * has both an API key and a subscription, pick which one runs its models;
 * and whether fast mode may run on a subscription (off by default). The
 * catalog reports which pairs exist (core/billing.ts, server/keys.ts).
 */
import { useEffect, useState } from "react";
import type { BillingChoice, BillingProvider, BillingSettings, UserSettings } from "@/src/core";
import { useModelCatalog } from "@/components/model-catalog";
import { notifySettingsSaved, useSettingsSaved } from "@/components/settings-signal";
import { SettingsGroup, SettingsRow, SettingsSegmentedControl, Toggle } from "./controls.tsx";
import { useSettingsStrings } from "./strings.ts";

async function readBilling(): Promise<BillingSettings> {
	const response = await fetch("/api/settings", { cache: "no-store" });
	if (!response.ok) throw new Error(String(response.status));
	const body = await response.json() as { settings?: UserSettings | null };
	return body.settings?.billing ?? {};
}

async function writeBilling(next: BillingSettings): Promise<BillingSettings> {
	const response = await fetch("/api/settings/billing", {
		method: "PUT",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(next),
	});
	if (!response.ok) throw new Error(String(response.status));
	const body = await response.json() as { settings?: UserSettings };
	return body.settings?.billing ?? {};
}

/** The stored section, re-read after any billing write. */
function useBilling(): [BillingSettings | null, (next: BillingSettings) => Promise<boolean>] {
	const [billing, setBilling] = useState<BillingSettings | null>(null);
	const [version, setVersion] = useState(0);
	useSettingsSaved((section) => { if (section === "billing") setVersion((v) => v + 1); });
	useEffect(() => {
		let live = true;
		readBilling().then((value) => { if (live) setBilling(value); }).catch(() => { if (live) setBilling({}); });
		return () => { live = false; };
	}, [version]);
	const save = async (next: BillingSettings) => {
		try {
			setBilling(await writeBilling(next));
			notifySettingsSaved("billing");
			return true;
		} catch {
			return false;
		}
	};
	return [billing, save];
}

/** The billing rows: one per provider that has both an API key and a subscription. */
export function BillingSettingsGroup() {
	const s = useSettingsStrings();
	const { catalog, refresh } = useModelCatalog();
	const [billing, save] = useBilling();
	const [error, setError] = useState(false);
	// Connections can change while the dialog was closed: read them fresh.
	useEffect(() => { refresh(); }, [refresh]);
	const pairs = catalog?.billing?.pairs;
	const rows = (["anthropic", "openai"] as const satisfies readonly BillingProvider[])
		.filter((provider) => pairs?.[provider]?.apiKey && pairs[provider].subscription);
	if (!billing || rows.length === 0) return null;
	const options = [
		{ value: "api-key" as const, label: s.billingApiKey },
		{ value: "subscription" as const, label: s.billingSubscription },
	];
	const pick = async (provider: BillingProvider, choice: BillingChoice) => {
		setError(false);
		if (!await save({ ...billing, [provider]: choice })) setError(true);
	};
	return (
		<SettingsGroup label={s.billing} hint={s.billingHint} testid="group-billing">
			{rows.map((provider) => (
				<SettingsRow key={provider} label={provider === "anthropic" ? "Claude" : "OpenAI"}
					hint={provider === "anthropic" ? s.billingClaudeHint : s.billingOpenAIHint} testid={`billing-${provider}`}>
					<SettingsSegmentedControl label={s.billingOf(provider === "anthropic" ? "Claude" : "OpenAI")} options={options}
						value={billing[provider] ?? "api-key"} testidPrefix={`billing-${provider}`} onChange={(choice) => void pick(provider, choice)} />
				</SettingsRow>
			))}
			{error && <p role="alert" className="px-4 py-2 text-xs text-error">{s.billingSaveFailed}</p>}
		</SettingsGroup>
	);
}

/** The subscription fast-mode opt-in, a row in the Subscriptions card. */
export function SubscriptionFastModeRow() {
	const s = useSettingsStrings();
	const [billing, save] = useBilling();
	const [error, setError] = useState(false);
	const on = billing?.subscriptionFastMode === true;
	return (
		<>
			<SettingsRow label={s.subscriptionFastMode} hint={s.subscriptionFastModeHint} testid="subscription-fast-mode">
				<Toggle checked={on} disabled={!billing} label={s.subscriptionFastMode} testid="toggle-subscription-fast-mode"
					onChange={async (next) => {
						if (!billing) return;
						setError(false);
						const { subscriptionFastMode: _previous, ...rest } = billing;
						if (!await save(next ? { ...rest, subscriptionFastMode: true } : rest)) setError(true);
					}} />
			</SettingsRow>
			{error && <p role="alert" className="px-4 py-2 text-xs text-error">{s.billingSaveFailed}</p>}
		</>
	);
}
