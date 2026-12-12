"use client";
/**
 * Settings › Providers (2026-12-05 redesign). Two kinds of connection:
 *  - API keys: one row that opens its own sub-page (KeysSection: Models,
 *    Dictation, Search);
 *  - Subscriptions: listed right here, each with its plan usage, then the
 *    subscription fast-mode opt-in;
 *  - Billing: API key or subscription, for providers that have both.
 */
import { useEffect, useState } from "react";
import type { AuthKeyStatus } from "@/src/core";
import { useSettingsSaved } from "@/components/settings-signal";
import { SettingsGroup } from "./controls.tsx";
import { SubscriptionList } from "./subscription-list.tsx";
import { BillingSettingsGroup, SubscriptionFastModeRow } from "./billing-settings.tsx";
import { useSettingsStrings } from "./strings.ts";

function useKeyCount(): number | null {
	const [count, setCount] = useState<number | null>(null);
	const [version, setVersion] = useState(0);
	useSettingsSaved((section) => { if (section === "keys") setVersion((v) => v + 1); });
	useEffect(() => {
		const controller = new AbortController();
		fetch("/api/keys", { cache: "no-store", signal: controller.signal })
			.then((r) => r.ok ? r.json() as Promise<{ keys?: AuthKeyStatus[] }> : Promise.reject(new Error(String(r.status))))
			.then((body) => setCount((body.keys ?? []).filter((k) => k.present).length))
			.catch(() => { if (!controller.signal.aborted) setCount(null); });
		return () => controller.abort();
	}, [version]);
	return count;
}

export function ProvidersSection({ onOpenKeys }: { onOpenKeys: () => void }) {
	const count = useKeyCount();
	const s = useSettingsStrings();
	return <>
		<div data-testid="group-api-keys" className="lh-settings-card overflow-hidden font-prose">
			<button type="button" onClick={onOpenKeys} data-testid="open-api-keys" data-setting-row=""
				className="lh-setting-row lh-press flex w-full cursor-pointer items-center justify-between gap-4 px-4 py-3.5 text-left">
				<span className="min-w-0">
					<span className="block text-sm font-medium text-foreground">{s.apiKeys}</span>
					<span className="mt-0.5 block text-[12.5px] text-muted-foreground">
						{count === null ? s.apiKeysFallback : count === 0 ? s.apiKeysNone : s.apiKeysCount(count)}
					</span>
				</span>
				<svg viewBox="0 0 16 16" className="size-4 shrink-0 text-muted-foreground" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5" /></svg>
			</button>
		</div>
		<SettingsGroup label={s.subscriptions} hint={s.subscriptionsHint} testid="group-subscriptions">
			<SubscriptionList />
			<SubscriptionFastModeRow />
		</SettingsGroup>
		<BillingSettingsGroup />
	</>;
}
