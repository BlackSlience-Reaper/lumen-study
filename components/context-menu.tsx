"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { CheckIcon, ChevronRightIcon } from "lucide-react";
import { MenuShell, type MenuAlign } from "@/components/menu-shell";
import { useInteractionLayers } from "@/components/interaction-layers";
import { cn } from "@/lib/utils";

/**
 * THE RIGHT-CLICK MENU (owner, 2026-12-11, after Claude's session menu): the
 * one look and behaviour of every context menu — the sidebar's session,
 * selection and folder menus and the graph's node menu.
 *
 *  - Opens where the pointer was (a virtual anchor at the click point; a
 *    keyboard-opened menu, with no point, sits under its row instead) and
 *    flips like any MenuShell when there is no room.
 *  - Rows: the label on the left, its key (or › for a submenu) on the right
 *    in muted ink; full-width rules between groups; a destructive row is red.
 *  - Single-key shortcuts: while focus is in the menu itself (not a submenu,
 *    not a field), a row's key runs it. They are menu-local: nothing reaches
 *    the global keyboard registry (the event is claimed).
 *  - Submenus: a nested MenuShell beside the menu (right when it fits, else
 *    left), top-aligned with its row. Hover, click or → opens one; ← or Esc
 *    goes back to the row; hovering another row closes it.
 *  - Dismissal: any pointerdown outside the menu, its submenu and its anchor
 *    closes the whole menu (the menu owns this, since a parent stands down
 *    while its submenu is the top layer). Esc closes the top layer first.
 */

export type MenuPoint = { x: number; y: number };

/** Where a contextmenu event asks the menu to open. A keyboard-opened menu
 *  (the Menu key, Shift+F10) reports no pointer — (0, 0) — and opens under
 *  its row instead. */
export function menuPointOf(e: { clientX: number; clientY: number }): MenuPoint | null {
	return e.clientX === 0 && e.clientY === 0 ? null : { x: e.clientX, y: e.clientY };
}

// rounded-lg is 12px in this theme (globals.css --radius-lg), rows rounded-md 8px.
export const CONTEXT_MENU_CLASS = "flex w-64 flex-col select-none rounded-lg border bg-popover p-1.5 text-sm text-popover-foreground shadow-xl";
const SUBMENU_CLASS = "flex w-60 flex-col select-none rounded-lg border bg-popover p-1.5 text-sm text-popover-foreground shadow-xl";
const SUBMENU_W = 240; // w-60
const SUBMENU_GAP = 4;
// The submenu's first row lines up with the row that opened it: the shell's
// 4px gap + the panel's border and padding (1 + 6).
const SUBMENU_LIFT = 4 + 1 + 6;

const ROW = "flex w-full min-w-0 items-center gap-3 rounded-md px-2.5 py-1.5 text-left text-sm transition-colors hover:bg-accent focus-visible:bg-accent disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent";

/** The key label a destructive row shows: ⌫ on a Mac, Backspace elsewhere. */
export function deleteKeyLabel(): string {
	return typeof navigator !== "undefined" && /Mac/i.test(navigator.platform) ? "⌫" : "Backspace";
}

/** The keys a shortcut label answers to (KeyboardEvent.key, lowercased):
 *  the delete row takes Backspace and Delete alike. */
export function shortcutKeys(label: string): string[] {
	if (label === "⌫" || label.toLowerCase() === "backspace") return ["backspace", "delete"];
	return [label.toLowerCase()];
}

type Level = {
	/** Shortcut key → the row's action; null inside a submenu (no keys there). */
	registry: Map<string, () => void> | null;
	/** A row was hovered: close any open submenu, keep focus in the menu. */
	onRowHover: (row: HTMLElement) => void;
	openSubmenu: string | null;
	setOpenSubmenu: (id: string | null) => void;
	/** The main menu's testid (submenus place beside it). */
	menuTestid: string;
	anchorRef: RefObject<HTMLElement | null>;
	/** Close the whole menu after a row ran. */
	close: () => void;
};

const LevelContext = createContext<Level | null>(null);

export function ContextMenu({ testid, point, anchorRef, onClose, children }: {
	testid: string;
	/** Where the menu opens (the pointer, viewport px); null: under the anchor. */
	point: MenuPoint | null;
	/** The element the menu belongs to (the clicked row, or a point anchor):
	 *  its layer owner, and a pointerdown inside it does not close the menu. */
	anchorRef: RefObject<HTMLElement | null>;
	onClose: () => void;
	children: ReactNode;
}) {
	const interactions = useInteractionLayers();
	const registryRef = useRef(new Map<string, () => void>());
	const [openSubmenu, setOpenSubmenu] = useState<string | null>(null);
	const onCloseRef = useRef(onClose);
	onCloseRef.current = onClose;

	// Outside pointerdown closes the whole menu. While a submenu is the top
	// layer, the main menu is not eligible, so the check follows the top one.
	useEffect(() => {
		const onPointerDown = (e: PointerEvent) => {
			const top = document.querySelector<HTMLElement>(`[data-lh-context-submenu="${testid}"]`) ?? document.querySelector<HTMLElement>(`[data-testid="${testid}"]`);
			if (!interactions.isElementEligible(top)) return;
			const target = e.target as Node;
			if (target instanceof Element && target.closest("[data-lh-menu]")) return;
			if (anchorRef.current?.contains(target)) return;
			onCloseRef.current();
		};
		document.addEventListener("pointerdown", onPointerDown);
		return () => document.removeEventListener("pointerdown", onPointerDown);
	}, [testid, anchorRef, interactions]);

	// The rows' single keys, live only while focus is in this menu itself.
	useEffect(() => {
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
			const menu = document.querySelector<HTMLElement>(`[data-testid="${testid}"]`);
			const focused = document.activeElement;
			if (!menu || !(focused instanceof Element) || !menu.contains(focused)) return;
			if (focused instanceof HTMLInputElement || focused instanceof HTMLTextAreaElement) return;
			if (!interactions.isElementEligible(menu)) return;
			const run = registryRef.current.get(e.key.toLowerCase());
			if (!run) return;
			e.preventDefault();
			e.stopPropagation();
			run();
		};
		document.addEventListener("keydown", onKeyDown);
		return () => document.removeEventListener("keydown", onKeyDown);
	}, [testid, interactions]);

	const level: Level = {
		registry: registryRef.current,
		onRowHover: (row) => {
			if (openSubmenu === null) return;
			setOpenSubmenu(null);
			row.focus();
		},
		openSubmenu,
		setOpenSubmenu,
		menuTestid: testid,
		anchorRef,
		close: () => onCloseRef.current(),
	};

	return (
		<MenuShell
			// A new point is a new menu: the shell places once per mount.
			key={point ? `${point.x}:${point.y}` : "anchor"}
			anchorRef={anchorRef}
			getAnchorRect={point ? () => ({ top: point.y, bottom: point.y, left: point.x, right: point.x }) : undefined}
			testid={testid}
			preferredSide="down"
			align={point ? "left" : "right"}
			onClose={() => { onCloseRef.current(); return "closed"; }}
			menuClass={CONTEXT_MENU_CLASS}
		>
			<div role="menu" className="flex flex-col">
				<LevelContext.Provider value={level}>{children}</LevelContext.Provider>
			</div>
		</MenuShell>
	);
}

/** One row: label left, key right. `onSelect` runs on click, Enter, or the
 *  key; the menu closes after it unless the row keeps it open. */
export function ContextMenuItem({ testid, label, shortcut, onSelect, destructive = false, disabled = false, checked, keepOpen = false, indent = 0, icon }: {
	testid: string;
	label: ReactNode;
	/** The row's key as shown ("P", "Backspace"); also binds it. */
	shortcut?: string;
	onSelect: () => void;
	destructive?: boolean;
	disabled?: boolean;
	/** A choice row: ✓ when true (the current folder in a move submenu). */
	checked?: boolean;
	/** Leave the menu open after the action (the action closes it itself). */
	keepOpen?: boolean;
	/** Tree depth inside a submenu (folders), 12px a level. */
	indent?: number;
	icon?: ReactNode;
}) {
	const level = useContext(LevelContext);
	const selectRef = useRef(onSelect);
	selectRef.current = onSelect;
	const run = () => {
		selectRef.current();
		if (!keepOpen) level?.close();
	};
	const runRef = useRef(run);
	runRef.current = run;
	const registry = level?.registry ?? null;
	useEffect(() => {
		if (!registry || !shortcut || disabled) return;
		const keys = shortcutKeys(shortcut);
		const bound = () => runRef.current();
		for (const key of keys) registry.set(key, bound);
		return () => { for (const key of keys) if (registry.get(key) === bound) registry.delete(key); };
	}, [registry, shortcut, disabled]);
	return (
		<button
			type="button"
			role={checked === undefined ? "menuitem" : "menuitemradio"}
			aria-checked={checked}
			aria-keyshortcuts={shortcut}
			data-testid={testid}
			disabled={disabled}
			onClick={run}
			onMouseEnter={(e) => level?.onRowHover(e.currentTarget)}
			className={cn(ROW, destructive ? "text-destructive" : "text-popover-foreground")}
			style={indent > 0 ? { paddingLeft: 10 + indent * 12 } : undefined}
		>
			{icon}
			<span className="min-w-0 flex-1 truncate">{label}</span>
			{checked && <CheckIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />}
			{shortcut && <kbd className="shrink-0 font-sans text-sm text-muted-foreground">{shortcut}</kbd>}
		</button>
	);
}

/** The full-width rule between groups. */
export function ContextMenuSeparator() {
	return <div role="separator" className="-mx-1.5 my-1.5 border-t border-border" />;
}

/** A row that opens a submenu beside the menu. Its children are the
 *  submenu's rows (ContextMenuItem; no keys there). */
export function ContextMenuSubmenu({ id, testid, listTestid, label, disabled = false, children }: {
	id: string;
	testid: string;
	/** The submenu panel's testid. */
	listTestid: string;
	label: ReactNode;
	disabled?: boolean;
	children: ReactNode;
}) {
	const level = useContext(LevelContext);
	const interactions = useInteractionLayers();
	const rowRef = useRef<HTMLButtonElement>(null);
	const [align, setAlign] = useState<MenuAlign>("left");
	const open = level?.openSubmenu === id;
	const closeRef = useRef<() => void>(() => {});
	// ← goes back to the row from anywhere in the open submenu. It is heard
	// on the document: on open, focus lands on the submenu shell's body,
	// which wraps the rows' panel, so a handler on the panel missed the first
	// ← until an arrow had moved focus onto a row.
	useEffect(() => {
		if (!open) return;
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key !== "ArrowLeft" || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
			const panel = document.querySelector<HTMLElement>(`[data-testid="${listTestid}"]`);
			const focused = document.activeElement;
			if (!panel || !(focused instanceof Element) || !panel.contains(focused)) return;
			if (focused instanceof HTMLInputElement || focused instanceof HTMLTextAreaElement) return;
			if (!interactions.isElementEligible(panel)) return;
			e.preventDefault();
			closeRef.current();
		};
		document.addEventListener("keydown", onKeyDown);
		return () => document.removeEventListener("keydown", onKeyDown);
	}, [open, listTestid, interactions]);
	if (!level) return null;
	const mainMenu = () => document.querySelector<HTMLElement>(`[data-testid="${level.menuTestid}"]`);
	const openIt = () => {
		if (disabled || open) return;
		const rect = mainMenu()?.getBoundingClientRect();
		const fitsRight = !rect || rect.right + SUBMENU_GAP + SUBMENU_W + 8 <= window.innerWidth;
		setAlign(fitsRight ? "left" : "right");
		level.setOpenSubmenu(id);
	};
	const closeIt = () => {
		level.setOpenSubmenu(null);
		rowRef.current?.focus();
	};
	closeRef.current = closeIt;
	// The submenu's virtual anchor: a zero-height line just above the row's
	// top, past the main menu's side.
	const submenuRect = () => {
		const menu = mainMenu()?.getBoundingClientRect();
		const row = rowRef.current?.getBoundingClientRect();
		if (!menu || !row) return null;
		const top = row.top - SUBMENU_LIFT;
		return align === "left"
			? { top, bottom: top, left: menu.right + SUBMENU_GAP, right: menu.right + SUBMENU_GAP }
			: { top, bottom: top, left: menu.left - SUBMENU_GAP, right: menu.left - SUBMENU_GAP };
	};
	const inner: Level = { ...level, registry: null, onRowHover: () => {}, openSubmenu: null, setOpenSubmenu: () => {} };
	return (
		<>
			<button
				ref={rowRef}
				type="button"
				role="menuitem"
				aria-haspopup="menu"
				aria-expanded={open}
				data-testid={testid}
				disabled={disabled}
				// Click only opens: a pointer's hover has already opened the
				// submenu by the time it clicks, and a toggle closed it again.
				// ← and Esc are the ways back.
				onClick={openIt}
				onMouseEnter={openIt}
				onKeyDown={(e) => { if (e.key === "ArrowRight") { e.preventDefault(); openIt(); } }}
				className={cn(ROW, "text-popover-foreground", open && "bg-accent")}
			>
				<span className="min-w-0 flex-1 truncate">{label}</span>
				<ChevronRightIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
			</button>
			{open && (
				<MenuShell
					anchorRef={level.anchorRef}
					getAnchorRect={submenuRect}
					testid={listTestid}
					preferredSide="down"
					align={align}
					onClose={() => { closeIt(); return "closed"; }}
					menuClass={SUBMENU_CLASS}
				>
					<div role="menu" data-lh-context-submenu={level.menuTestid} className="flex flex-col">
						<LevelContext.Provider value={inner}>{children}</LevelContext.Provider>
					</div>
				</MenuShell>
			)}
		</>
	);
}
