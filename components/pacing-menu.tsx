"use client";

/**
 * THE PACING MENU (finals-week plan #13): beside the mode menu on home and
 * the draft page, and beside the model control inside a session — a quiet
 * text button naming the pace ("Deep" / "Exam cram") that opens a two-row
 * menu, each row with its one-line hint and a tick on the current one.
 * Deep is the default; cram tells the teacher to probe briefly and go
 * straight to the exam frame and exam-style questions (core/pacing.ts).
 */

import { useEffect, useRef, useState } from "react";
import { CheckIcon, ChevronDownIcon, ZapIcon } from "lucide-react";
import { MenuShell } from "@/components/menu-shell";
import { useInteractionLayers } from "@/components/interaction-layers";
import { useModeStrings } from "@/components/i18n/modes";
import { CHAT_PACINGS, type ChatPacing } from "@/src/core";

export function PacingMenu({
	pacing,
	onChange,
	preferredSide = "down",
	testid = "pacing",
	size = "sm",
	disabled = false,
}: {
	pacing: ChatPacing;
	onChange: (pacing: ChatPacing) => void;
	preferredSide?: "up" | "down";
	/** The trigger's testid; the menu is `${testid}-menu`, items `${testid}-${pacing}`. */
	testid?: string;
	size?: "sm" | "xs";
	disabled?: boolean;
}) {
	const t = useModeStrings().pacing;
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
	const cram = pacing === "cram";
	return (
		<>
			<button
				ref={anchorRef}
				type="button"
				data-testid={testid}
				data-pacing={pacing}
				aria-haspopup="menu"
				aria-expanded={open}
				aria-label={`${t.menuLabel}: ${t.label[pacing]}`}
				title={t.hint[pacing]}
				disabled={disabled}
				onClick={() => setOpen((o) => !o)}
				className={`flex shrink-0 items-center gap-1 rounded-md px-2 py-1 font-ui ${size === "xs" ? "text-xs" : "text-sm"} transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-50 ${cram ? "text-primary" : "text-foreground"}`}
			>
				{cram && <ZapIcon aria-hidden="true" className={size === "xs" ? "size-3" : "size-3.5"} />}
				{t.label[pacing]}
				<ChevronDownIcon aria-hidden="true" className={`${size === "xs" ? "size-3" : "size-3.5"} text-muted-foreground transition-transform ${open && preferredSide === "up" ? "rotate-180" : ""}`} />
			</button>
			{open && (
				<MenuShell onClose={() => { setOpen(false); return "closed"; }} anchorRef={anchorRef} testid={menuTestid} preferredSide={preferredSide} align="right"
					menuClass="flex w-72 flex-col gap-0.5 select-none rounded-xl border bg-card p-1.5 text-sm shadow-xl">
					{CHAT_PACINGS.map((p) => (
						<button key={p} type="button" role="menuitemradio" aria-checked={p === pacing} data-testid={`${testid}-${p}`}
							onClick={() => { setOpen(false); if (p !== pacing) onChange(p); }}
							className="flex items-start gap-2 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-accent">
							<span className="min-w-0 flex-1">
								<span className="block text-foreground">{t.label[p]}</span>
								<span className="mt-0.5 block text-xs text-muted-foreground">{t.hint[p]}</span>
							</span>
							<CheckIcon aria-hidden="true" className={`mt-0.5 size-4 shrink-0 text-foreground ${p === pacing ? "opacity-100" : "opacity-0"}`} />
						</button>
					))}
				</MenuShell>
			)}
		</>
	);
}

/** The in-session pacing menu: reads the session's pace and writes it
 *  (PUT /api/chats/:id/pacing); the change reaches the teacher next turn. */
export function SessionPacingMenu({ chatId, initialPacing }: { chatId: string; initialPacing: ChatPacing }) {
	const t = useModeStrings().pacing;
	const [pacing, setPacing] = useState<ChatPacing>(initialPacing);
	const [saving, setSaving] = useState(false);
	const [failed, setFailed] = useState(false);
	useEffect(() => { setPacing(initialPacing); }, [chatId, initialPacing]);
	const change = async (next: ChatPacing) => {
		const before = pacing;
		setPacing(next);
		setSaving(true);
		setFailed(false);
		try {
			const res = await fetch(`/api/chats/${encodeURIComponent(chatId)}/pacing`, {
				method: "PUT",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ pacing: next }),
			});
			if (!res.ok) throw new Error(String(res.status));
		} catch {
			setPacing(before);
			setFailed(true);
		} finally {
			setSaving(false);
		}
	};
	return (
		<span className="flex shrink-0 items-center gap-1" data-testid="session-pacing">
			<PacingMenu pacing={pacing} onChange={(next) => { void change(next); }} preferredSide="up" testid="session-pacing-menu" size="xs" disabled={saving} />
			{failed && <span role="alert" className="font-ui text-xs text-error">{t.saveFailed}</span>}
		</span>
	);
}
