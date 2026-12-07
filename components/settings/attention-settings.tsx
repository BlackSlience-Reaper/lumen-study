"use client";

import { useEffect, useState } from "react";
import { SettingsRow, Toggle } from "./controls.tsx";
import { useSettingsStrings } from "./strings.ts";

/** Settings → General: the desktop app's attention signals while its window
 * is in the background (electron/attention.cjs). Desktop only — a browser
 * has no taskbar highlight or system notification from this app. */
export function AttentionSettings({
	taskbarHighlight,
	systemNotifications,
	onChange,
}: {
	taskbarHighlight: boolean;
	systemNotifications: boolean;
	onChange: (next: { taskbarHighlight?: boolean; systemNotifications?: boolean }) => void;
}) {
	const s = useSettingsStrings();
	// Read after mount: the server render has no desktop bridge.
	const [desktop, setDesktop] = useState(false);
	useEffect(() => setDesktop(typeof window.lh?.onOpenChat === "function"), []);
	if (!desktop) return null;
	return (
		<>
			<SettingsRow label={s.taskbarHighlight} hint={s.taskbarHighlightHint} testid="row-taskbar-highlight">
				<Toggle checked={taskbarHighlight} label={s.taskbarHighlight} testid="toggle-taskbar-highlight" onChange={(on) => onChange({ taskbarHighlight: on })} />
			</SettingsRow>
			<SettingsRow label={s.systemNotifications} hint={s.systemNotificationsHint} testid="row-system-notifications">
				<Toggle checked={systemNotifications} label={s.systemNotifications} testid="toggle-system-notifications" onChange={(on) => onChange({ systemNotifications: on })} />
			</SettingsRow>
		</>
	);
}
