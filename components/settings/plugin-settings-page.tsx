"use client";

import type { FrontendPlugin } from "@/components/plugin-manager";
import { PluginMountPoint } from "@/components/plugins";
import { PluginSettingsRows } from "@/components/plugin-ui-host";
import { pluginDisplayName } from "@/src/core";
import { SettingsSection } from "./controls";
import { useSettingsStrings } from "./strings";

/** Plugin persistence belongs to the registration; the host only presents it. */
export function PluginSettingsPage({ plugin }: { plugin: FrontendPlugin }) {
	const s = useSettingsStrings();
	const { info, settings } = plugin;
	const name = info.manifest ? pluginDisplayName(info.manifest, s.locale) : info.id;
	return <SettingsSection title={name} testid={`section-plugin-${info.id}`}>
		{plugin.error && <p role="alert" className="break-words text-xs text-destructive">{plugin.error}</p>}
		{plugin.phase === "loading" ? <p role="status" className="text-xs text-muted-foreground">{s.pluginSettingsLoading}</p>
			: plugin.phase === "error" ? !plugin.error && <p role="alert" className="text-xs text-destructive">{s.pluginSettingsFailed}</p>
				: !settings ? <p className="text-xs text-muted-foreground">{s.pluginSettingsNone}</p>
					: typeof settings === "function" ? <PluginMountPoint pluginId={info.id} mount={settings} label={s.pluginSettingsFor(name)} />
						: <PluginSettingsRows schema={settings} />}
	</SettingsSection>;
}
