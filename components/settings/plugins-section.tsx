"use client";

import { RefreshCw, Settings } from "lucide-react";
import { usePlugins } from "@/components/plugins";
import type { FrontendPlugin } from "@/components/plugin-manager";
import { pluginDisplayDescription, pluginDisplayName } from "@/src/core";
import { Button } from "@/components/ui/button";
import { SettingsRow, SettingsSection, Toggle } from "./controls";
import { useSettingsStrings } from "./strings";

export const PLUGIN_TRUST_WARNING = "Only enable plugins you trust. Plugins run trusted local code with broad file and network access; they are not sandboxed. A broken plugin may require restarting Lumen Study.";

export function PluginsSection({ onOpenSettings, origin = "community" }: { onOpenSettings?: (pluginId: string) => void; origin?: "core" | "community" }) {
	const { manager, snapshot } = usePlugins();
	const s = useSettingsStrings();
	const core = origin === "core";
	const plugins = snapshot.plugins.filter(plugin => plugin.info.origin === origin);
	return <SettingsSection title={core ? s.nav["core-plugins"] : s.nav.plugins} testid={core ? "section-core-plugins" : "section-plugins"}>
		{!core && <>
		<p className="font-prose text-sm text-muted-foreground">{s.pluginTrust}</p>
		<details data-testid="plugin-install-help" className="text-xs text-muted-foreground">
			<summary className="w-fit cursor-pointer list-none text-muted-foreground underline underline-offset-2 hover:text-foreground [&::-webkit-details-marker]:hidden">{s.pluginInstallHelp}</summary>
			<ol className="mt-2 list-decimal space-y-2 pl-5">
				<li>{s.pluginStepCopy}</li>
				<li>{s.pluginStepBuild[0]}<code>npm run build</code>{s.pluginStepBuild[1]}<code>dist/manifest.json</code>{s.pluginStepBuild[2]}</li>
				<li>{s.pluginStepEnable}</li>
				<li>{s.pluginStepRestart[0]}<code>data/</code>{s.pluginStepRestart[1]}<code>dist/</code>{s.pluginStepRestart[2]}</li>
			</ol>
		</details>
		<div data-testid="plugin-authoring-help" className="space-y-2 border-t border-border/60 pt-3">
			<h3 className="text-[13px] font-medium">{s.pluginBuild}</h3>
			<p className="font-prose text-sm text-muted-foreground">{s.pluginBuildHint}</p>
			<Button variant="outline" size="sm" asChild><a href="/plugin-authoring/lumen-study-plugins.zip" download={`lumen-study-plugins-${process.env.LH_VERSION ?? "authoring"}.zip`} data-testid="download-plugin-authoring">{s.pluginDownload}</a></Button>
		</div>
		<div data-testid="plugin-directory" className="border-t border-border/60 pt-3">
			<p className="text-xs text-muted-foreground">{s.pluginDirectory}</p>
			<div className="mt-1 flex items-center gap-3">
				<code className="min-w-0 flex-1 break-all text-xs select-text">{snapshot.directory}</code>
				<Button variant="outline" size="icon-sm" aria-label={s.pluginRefresh} title={s.pluginRefresh} aria-busy={snapshot.refreshing}
					disabled={!manager || snapshot.refreshing || snapshot.plugins.some(plugin => plugin.busy)} onClick={() => void manager?.refresh()}>
					<RefreshCw aria-hidden="true" className={snapshot.refreshing ? "animate-spin" : undefined} />
				</Button>
			</div>
		</div>
		{snapshot.conflicts.map(conflict => <p role="alert" key={conflict.id} className="break-words text-xs text-destructive">{conflict.error}</p>)}
		</>}
		{snapshot.error && <p role="alert" className="text-xs text-destructive">{snapshot.error}</p>}
		{snapshot.loading ? <p role="status" className="text-xs text-muted-foreground">{s.loadingPlugins}</p>
			: plugins.length === 0 ? <p className="text-xs text-muted-foreground">{core ? s.pluginNoneCore : s.pluginNoneCommunity}</p>
				: plugins.map(plugin => <PluginRow key={plugin.info.id} plugin={plugin}
					onSettings={() => onOpenSettings?.(plugin.info.id)} />)}
	</SettingsSection>;
}

function PluginRow({ plugin, onSettings }: { plugin: FrontendPlugin; onSettings: () => void }) {
	const { manager, snapshot } = usePlugins();
	const s = useSettingsStrings();
	const { info } = plugin;
	const name = info.manifest ? pluginDisplayName(info.manifest, s.locale) : info.id;
	const description = info.manifest ? pluginDisplayDescription(info.manifest, s.locale) : undefined;
	return <div className="border-t border-border/60 pt-3" data-testid={`plugin-${info.id}`}>
		<SettingsRow label={name} hint={[info.origin === "community" ? info.manifest?.version : undefined, plugin.busy ? s.pluginSaving : plugin.error ? s.pluginError : plugin.phase === "loading" ? s.pluginLoading : info.enabled ? s.pluginEnabled : s.pluginDisabled].filter(Boolean).join(" · ")}>
			<div className="flex shrink-0 items-center gap-2">
				{info.enabled && <button type="button" aria-label={s.pluginSettingsFor(name)} title={s.pluginSettingsFor(name)}
					className="flex size-7 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
					onClick={onSettings}><Settings className="size-3.5" aria-hidden="true" /></button>}
				<Toggle label={s.pluginEnable(name)} checked={info.enabled} disabled={!manager || plugin.busy || snapshot.refreshing || (!info.manifest && !info.enabled)} onChange={enabled => void manager?.setEnabled(info.id, enabled)} />
			</div>
		</SettingsRow>
		{description && <p className="mt-1 font-prose text-sm text-muted-foreground">{description}</p>}
		{plugin.error && <p role="alert" className="mt-2 break-words text-xs text-destructive">{plugin.error}</p>}
	</div>;
}
