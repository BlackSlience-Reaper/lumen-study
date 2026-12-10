"use client";

/**
 * THE SESSION MODE MENU (finals-week plan #8, 2026-12-11; first the draft
 * page's): a quiet text button naming the mode that opens a menu of the
 * four ways to start (Auto / Teach / Practice / Ask), each with its one-line
 * hint and a tick on the current one. The draft page opens it downward
 * under its box; home opens it upward from the row under its composer,
 * right of the model control. Intake is not in it: it starts from Settings
 * → Memory and the account menu.
 */

import { useEffect, useRef, useState } from "react";
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import { MenuShell } from "@/components/menu-shell";
import { useInteractionLayers } from "@/components/interaction-layers";
import { useModeStrings } from "@/components/i18n/modes";
import type { SessionMode } from "@/components/session-modes";

/** The modes the menu offers (intake keeps its own entries). */
export const MENU_MODES = ["auto", "teach", "practice", "ask"] as const satisfies readonly SessionMode[];

export function ModeMenu({
	mode,
	onChange,
	preferredSide = "down",
	testid = "draft-mode",
	size = "sm",
}: {
	mode: SessionMode;
	onChange: (mode: SessionMode) => void;
	/** "up" on home, whose row sits at the bottom of the window. */
	preferredSide?: "up" | "down";
	/** The trigger's testid; the menu is `${testid}-menu`, items `${testid}-${mode}`. */
	testid?: string;
	/** "xs" matches the row under home's composer. */
	size?: "sm" | "xs";
}) {
	const t = useModeStrings();
	const [open, setOpen] = useState(false);
	const anchorRef = useRef<HTMLButtonElement>(null);
	const interactions = useInteractionLayers();
	const menuTestid = `${testid}-menu`;
	useEffect(() => {
		if (!open) return;
		const onPointerDown = (e: PointerEvent) => {
			if (!interactions.isElementEligible(document.querySelector<HTMLElement>(`[data-testid="${menuTestid}"]`))) return;
			const target = e.target as Node;
			if (target instanceof Element && target.closest("[data-lh-menu]")) return;
			if (anchorRef.current?.contains(target)) return;
			setOpen(false);
		};
		document.addEventListener("pointerdown", onPointerDown);
		return () => document.removeEventListener("pointerdown", onPointerDown);
	}, [open, interactions, menuTestid]);
	return (
		<>
			<button
				ref={anchorRef}
				type="button"
				data-testid={testid}
				aria-haspopup="menu"
				aria-expanded={open}
				aria-label={`${t.menuLabel}: ${t.label[mode]}`}
				onClick={() => setOpen((o) => !o)}
				className={size === "xs"
					? "flex shrink-0 items-center gap-1 rounded-md px-2 py-1 font-ui text-xs text-foreground transition-colors hover:bg-accent"
					: "flex items-center gap-1 rounded-md px-2 py-1 font-ui text-sm text-foreground transition-colors hover:bg-accent"}
			>
				{t.label[mode]}
				<ChevronDownIcon aria-hidden="true" className={`${size === "xs" ? "size-3" : "size-3.5"} text-muted-foreground transition-transform ${open && preferredSide === "up" ? "rotate-180" : ""}`} />
			</button>
			{open && (
				<MenuShell onClose={() => { setOpen(false); return "closed"; }} anchorRef={anchorRef} testid={menuTestid} preferredSide={preferredSide} align="right"
					menuClass="flex w-72 flex-col gap-0.5 select-none rounded-xl border bg-card p-1.5 text-sm shadow-xl">
					{MENU_MODES.map((m) => (
						<button key={m} type="button" role="menuitemradio" aria-checked={m === mode} data-testid={`${testid}-${m}`}
							onClick={() => { setOpen(false); if (m !== mode) onChange(m); }}
							className="flex items-start gap-2 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-accent">
							<span className="min-w-0 flex-1">
								<span className="block text-foreground">{t.label[m]}</span>
								<span className="mt-0.5 block text-xs text-muted-foreground">{t.hint[m]}</span>
							</span>
							<CheckIcon aria-hidden="true" className={`mt-0.5 size-4 shrink-0 text-foreground ${m === mode ? "opacity-100" : "opacity-0"}`} />
						</button>
					))}
				</MenuShell>
			)}
		</>
	);
}
