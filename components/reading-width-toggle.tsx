"use client";

/**
 * THE READING WIDTH SWITCH (finals-week plan #4, 2026-12-11): one icon in
 * the session's top bar flips the transcript between the reading width
 * (Settings → Appearance → Session width; 54rem by default) and Full, for
 * a wide table or a long derivation. The choice is saved like the
 * slider's (appearance.transcriptMaxWidth; null = Full). Going back to
 * the reading width restores the width last used on this device, else
 * the factory one. Ctrl/⌘+Shift+L does the same (registry
 * "toggle-reading-width").
 */

import { useCallback, useEffect, useRef } from "react";
import { FoldHorizontalIcon, UnfoldHorizontalIcon } from "lucide-react";
import { Hint } from "@/components/ui/hint";
import { useAppearance } from "@/components/settings/appearance";
import { blurAfterPointerClick } from "@/components/focus-hygiene";
import { useSessionStrings } from "@/components/i18n/session";
import { FACTORY_SETTINGS, isTranscriptMaxWidth, kbdEventForAction, type AppearanceSettings } from "@/src/core";

const REMEMBERED_KEY = "lh:reading-width";

function rememberedWidth(): number | null {
	try {
		const raw = Number(window.localStorage.getItem(REMEMBERED_KEY));
		return isTranscriptMaxWidth(raw) ? raw : null;
	} catch {
		return null;
	}
}

function remember(width: number): void {
	try { window.localStorage.setItem(REMEMBERED_KEY, String(width)); } catch { /* storage off: the factory width next time */ }
}

/** The width the switch moves to: Full from a capped column, else the
 *  remembered reading width (the factory one when none). Pure for tests. */
export function nextReadingWidth(current: number | null, remembered: number | null): number | null {
	if (current !== null) return null;
	return remembered ?? FACTORY_SETTINGS.appearance.transcriptMaxWidth ?? 54;
}

export function ReadingWidthToggle() {
	const { appearance, delta, onAppearanceChange } = useAppearance();
	const t = useSessionStrings();
	const full = appearance.transcriptMaxWidth === null;
	const state = useRef({ current: appearance.transcriptMaxWidth, delta });
	state.current = { current: appearance.transcriptMaxWidth, delta };

	const toggle = useCallback(async () => {
		const { current, delta: before } = state.current;
		if (current !== null) remember(current);
		const next = nextReadingWidth(current, rememberedWidth());
		const body: AppearanceSettings = { ...(before ?? {}), transcriptMaxWidth: next };
		onAppearanceChange(body);
		try {
			const res = await fetch("/api/settings/appearance", {
				method: "PUT",
				headers: { "content-type": "application/json" },
				body: JSON.stringify(body),
			});
			const reply = res.ok ? (await res.json().catch(() => null)) as { settings?: { appearance?: AppearanceSettings } } | null : null;
			if (!reply?.settings) throw new Error(t.readingWidthFailed);
			onAppearanceChange(reply.settings.appearance);
		} catch (error) {
			console.warn("[reading-width]", error);
			onAppearanceChange(before);
		}
	}, [onAppearanceChange, t.readingWidthFailed]);

	useEffect(() => {
		const name = kbdEventForAction("toggle-reading-width");
		const onKey = () => { void toggle(); };
		window.addEventListener(name, onKey);
		return () => window.removeEventListener(name, onKey);
	}, [toggle]);

	const label = full ? t.readingWidthNarrow : t.readingWidthWiden;
	return (
		<Hint label={label} action="toggle-reading-width" side="bottom">
			<button
				type="button"
				data-testid="reading-width-toggle"
				data-full={full ? "" : undefined}
				aria-label={label}
				aria-pressed={full}
				onClick={(e) => { blurAfterPointerClick(e); void toggle(); }}
				className="lh-no-drag flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
			>
				{full ? <FoldHorizontalIcon className="size-4" aria-hidden /> : <UnfoldHorizontalIcon className="size-4" aria-hidden />}
			</button>
		</Hint>
	);
}
