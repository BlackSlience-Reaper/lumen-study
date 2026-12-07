"use client";

import { RefreshCw, Settings } from "lucide-react";
import { usePlugins } from "@/components/plugins";
import type { FrontendPlugin } from "@/components/plugin-manager";
import { pluginDisplayDescription, pluginDisplayName } from "@/src/core";
import { Button } from "@/components/ui/button";
import { SettingsCard, SettingsRow, SettingsSection, Toggle } from "./controls";
import { OnlineDot } from "./usage-meters";
import { useSettingsStrings } from "./strings";

export const PLUGIN_TRUST_WARNING = "Only enable plugins you trust. Plugins run trusted local code with broad file and network access; they are not sandboxed. A broken plugin may require restarting Lumen Study.";

export function PluginsSection({ onOpenSettings, origin = "community" }: { onOpenSettings?: (pluginId: string) => void; origin?: "core" | "community" }) {
	const { manager, snapshot } = usePlugins();
	const s = useSettingsStrings();
	const core = origin === "core";
	const plugins = snapshot.plugins.filter(plugin => plugin.info.origin === origin);
	return <SettingsSection title={core ? s.nav["core-plugins"] : s.nav.plugins} testid={core ? "section-core-plugins" : "section-plugins"}>
		{!core && <>
		<p className="rounded-xl border border-border/70 bg-(--lh-settings-control-bg)/60 px-4 py-3 font-prose text-[13px] leading-relaxed text-muted-foreground">{s.pluginTrust}</p>
		{/* The plugin marketplace and plugin development resources live on the
		    website; both are closed during the internal beta (owner 2026-12-07),
		    so the button stays disabled. It becomes a link when they open. */}
		<SettingsCard>
			<div data-testid="plugin-market" className="space-y-2 px-4 py-3.5">
				<h3 className="text-sm font-medium text-foreground">{s.pluginMarket}</h3>
				<p className="font-prose text-[12.5px] leading-snug text-muted-foreground">{s.pluginMarketHint}</p>
				<div className="flex flex-wrap items-center gap-3 pt-1">
					<Button variant="outline" size="sm" disabled data-testid="open-plugin-market">{s.pluginMarketOpen}</Button>
					<span className="text-xs text-muted-foreground">{s.pluginMarketClosed}</span>
				</div>
			</div>
			<div data-testid="plugin-directory" className="px-4 py-3.5">
				<p className="text-xs font-medium text-muted-foreground">{s.pluginDirectory}</p>
				<div className="mt-1.5 flex items-center gap-3">
					<code className="min-w-0 flex-1 break-all rounded-md bg-(--lh-settings-control-bg) px-2.5 py-1.5 text-xs select-text text-foreground/90">{snapshot.directory}</code>
					<Button variant="outline" size="icon-sm" className="lh-press cursor-pointer" aria-label={s.pluginRefresh} title={s.pluginRefresh} aria-busy={snapshot.refreshing}
						disabled={!manager || snapshot.refreshing || snapshot.plugins.some(plugin => plugin.busy)} onClick={() => void manager?.refresh()}>
						<RefreshCw aria-hidden="true" className={snapshot.refreshing ? "animate-spin" : undefined} />
					</Button>
				</div>
			</div>
		</SettingsCard>
		{snapshot.conflicts.map(conflict => <p role="alert" key={conflict.id} className="break-words text-xs text-destructive">{conflict.error}</p>)}
		</>}
		{snapshot.error && <p role="alert" className="text-xs text-destructive">{snapshot.error}</p>}
		{snapshot.loading ? <p role="status" className="px-1 text-xs text-muted-foreground">{s.loadingPlugins}</p>
			: plugins.length === 0 ? <p className="px-1 text-xs text-muted-foreground">{core ? s.pluginNoneCore : s.pluginNoneCommunity}</p>
				: <SettingsCard>{plugins.map(plugin => <PluginRow key={plugin.info.id} plugin={plugin}
					onSettings={() => onOpenSettings?.(plugin.info.id)} />)}</SettingsCard>}
	</SettingsSection>;
}

function PluginRow({ plugin, onSettings }: { plugin: FrontendPlugin; onSettings: () => void }) {
	const { manager, snapshot } = usePlugins();
	const s = useSettingsStrings();
	const { info } = plugin;
	const name = info.manifest ? pluginDisplayName(info.manifest, s.locale) : info.id;
	const description = info.manifest ? pluginDisplayDescription(info.manifest, s.locale) : undefined;
	const statusText = [info.origin === "community" ? info.manifest?.version : undefined, plugin.busy ? s.pluginSaving : plugin.error ? s.pluginError : plugin.phase === "loading" ? s.pluginLoading : info.enabled ? s.pluginEnabled : s.pluginDisabled].filter(Boolean).join(" · ");
	const online = info.enabled && !plugin.busy && !plugin.error && plugin.phase !== "loading";
	return <div data-testid={`plugin-${info.id}`}>
		<SettingsRow label={name} hint={<>
			<span className="inline-flex items-center gap-1.5">
				{online && <OnlineDot />}
				<span>{statusText}</span>
			</span>
			{description && <span className="mt-1 block text-[12.5px] leading-snug text-muted-foreground/85">{description}</span>}
		</>}>
			<div className="flex shrink-0 items-center gap-2.5">
				{info.enabled && <button type="button" aria-label={s.pluginSettingsFor(name)} title={s.pluginSettingsFor(name)}
					className="lh-press flex size-7.5 cursor-pointer items-center justify-center rounded-md border border-transparent text-muted-foreground hover:border-border/70 hover:bg-accent hover:text-foreground"
					onClick={onSettings}><Settings className="size-3.5" aria-hidden="true" /></button>}
				<Toggle label={s.pluginEnable(name)} checked={info.enabled} disabled={!manager || plugin.busy || snapshot.refreshing || (!info.manifest && !info.enabled)} onChange={enabled => void manager?.setEnabled(info.id, enabled)} />
			</div>
		</SettingsRow>
		{plugin.error && <p role="alert" className="px-4 pb-3 break-words text-xs text-destructive">{plugin.error}</p>}
	</div>;
}
