"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ContextMenu, ContextMenuItem, ContextMenuSeparator, deleteKeyLabel, menuPointOf, type MenuPoint } from "@/components/context-menu";
import { DeleteFolderDialog, DeleteSessionDialog, folderDeleteCopy, type DeleteDialogCopy } from "@/components/delete-session-dialog";
import type { AppLanguage, ChatDeleteMode, ThemeMode } from "@/src/core";
import { BookUserIcon, BookXIcon, DumbbellIcon, FolderPlusIcon, MessageCircleQuestionIcon, PanelLeftCloseIcon, PanelLeftOpenIcon, PlusIcon, SearchIcon } from "lucide-react";
import { ActivitySection } from "@/components/activity-dock";
import { CoverageMenuBlock } from "@/components/extraction-coverage";
import { LhMark } from "@/components/lh-mark";
import { BrailleSpinner } from "@/components/braille-spinner";
import { KeyboardShortcuts } from "@/components/keyboard-shortcuts";
import { SettingsDialogProvider } from "@/components/settings/settings-dialog.tsx";
import { Hint } from "@/components/ui/hint";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { buildSessionTree, flattenSessionTree, folderChoices, folderDeletionScope, pinnedSessions, placementOf, type FolderDeletionScope, type SessionTreeNode } from "@/src/core";
import { useSourceDirectory } from "@/components/source-directory";
import { useProject } from "@/components/project-context";
import { ProjectSwitcher } from "@/components/project-switcher";
import { projectFetch } from "@/components/project-fetch";
import { projectAfterMove, turnStartNeedsRefresh } from "@/components/project-navigation";
import { moveSessionToProject, moveTargets } from "@/components/move-session";
import { MoveToProjectSubmenu } from "@/components/move-to-project-menu";
import { MoveToFolderSubmenu } from "@/components/move-to-folder-menu";
import { batchMoveNotice, runBatchMove } from "@/components/batch-move";
import { dragSessionIds } from "@/components/session-drag";
import { SESSION_MOVED_EVENT, announceSessionMoved, type SessionMovedDetail } from "@/components/session-moved";
import { archiveRedirect } from "@/components/session-archive";
import { pruneSelection, rangeSelection, rowClickAction, selectedInOrder, toggleSelection } from "@/components/session-selection";
import { SESSION_SEEN_KEY, SESSION_UNREAD_KEY, dropSeenMarks, isUnread, markSeen, mergeSeenMarks, parseManualUnread, parseSeenMarks, reconcileSeenMarks, setManualUnread, type ManualUnread, type SeenMarks } from "@/components/session-seen";
import { NewFolderRow, SidebarFolderRow, SidebarFolderRule, SIDEBAR_COMPACT_ROW, sidebarNameFont, sidebarRail, sidebarRowBox, useOpenFolders, useSidebarDrop } from "@/components/sidebar-folders";
import { useAppearance } from "@/components/settings/appearance";
import { SourceDragRow } from "@/components/source-folder-tree";
import { OverlayScrollArea } from "@/components/overlay-scroll";
import { isUntouchedRename, regenerateTitle } from "@/components/regenerate-title";
import { useServerEvent, useServerResync } from "@/components/server-events";
import type { ChatListItem } from "@/src/core";
import { kbdEventForAction } from "@/src/core";
import { notifySettingsSaved } from "@/components/settings-signal";
import { PluginWidgets } from "@/components/plugins";
import { PluginSidebarActions } from "@/components/plugin-chrome";
import { HostContentRootContext, HostRouteLifetimeProvider } from "@/components/host-content-root";
import { isInteractionScopeEligible } from "@/components/plugin-input-focus";
import { InteractionLayersProvider, useInteractionLayers, useOptionalInteractionLayers } from "@/components/interaction-layers";
import { StartupMessage, type StartupMessageOffer } from "@/components/startup-message";
import { AccountMenu } from "@/components/account-menu";
import { useAppLocale } from "@/components/app-locale";
import { sidebarStrings, useSidebarStrings } from "@/components/i18n/sidebar";

/**
 * Toggleable sidebar — NOT a modal drawer: no backdrop, no focus theft. It
 * sits inline next to the content and can stay open while working in a
 * session. Open state persists across pages (provider lives in the root
 * layout) and across reloads (localStorage).
 */

const STORAGE_KEY = "lh:sidebar-open";

/*
 * Narrow-window behavior (owner, 2026-09-17): below SIDEBAR_AUTOCLOSE the
 * sidebar would squeeze the page below the 640px window floor (the two
 * numbers compose: 640 + 288 sidebar = 928), so it auto-closes — and
 * auto-RESTORES when the window widens again (owner choice: the sidebar
 * pops back, not a manual re-open). The whole behavior is one expression:
 * rendered = pref && !narrow, where pref is the persisted user choice.
 * Manual closes persist and stay closed; auto-close does not touch the
 * preference. Opening the sidebar while narrow asks the Electron shell to
 * widen the window to the threshold (window.lh.expandWindow, IPC in
 * electron/main.cjs) — the resize listener flips `narrow` and the sidebar
 * appears. In the plain browser there is no window to widen and no
 * suppression — a narrow tab opens the sidebar if the user says so.
 *
 * Mirrors SIDEBAR_AUTOCLOSE in electron/main.cjs — keep in sync.
 */
import type { ChatGPTControlBridge, NativeSubscriptionControlBridge } from "@/src/core";
import type { UpdateState } from "@/components/settings/update-settings.tsx";
import { FilePathDropZone } from "@/components/file-path-drop-zone";
const SIDEBAR_AUTOCLOSE = 928;

// Module scope, guarded for SSR (the server has no navigator).
const IS_ELECTRON = typeof navigator !== "undefined" && navigator.userAgent.includes("Electron");

declare global {
	interface Window {
		/** Preload bridge (electron/preload.cjs) — Electron only, absent in the browser. */
		lh?: {
			/** Read-only host OS; determines the native-control gutter. */
			platform?: string;
			/** Resolve an OS-backed File without copying/uploading its contents. */
			getPathForFile?: (file: File) => string;
			/** Choose one original directory path, without reading its contents. */
			chooseAttachmentFolder?: () => Promise<string | null>;
			/** External Next desktop-dev uses the server's web connections. */
			subscriptionTransport?: "desktop" | "web";
			openSubscriptionBrowser?: (action: string) => Promise<void>;
			chatgpt?: ChatGPTControlBridge;
			subscriptions?: NativeSubscriptionControlBridge;
			/** Lumen Hub sign-in of official desktop builds; get() is null elsewhere. */
			hubAccount?: {
				get: () => Promise<{ name: string | null; email: string | null } | null>;
				signOut: () => Promise<boolean>;
			};
			expandWindow: () => void;
			/** Native chrome follows the active theme (theme wave): main sets
			 *  themeSource and repaints the window background / overlay. */
			setAppearance?: (a: { mode: ThemeMode; background: string }) => void;
			/** The zoom truth (owner round 7): subscribes to "lh:zoom" pushes; returns unsubscribe. */
			onZoom?: (cb: (factor: number) => void) => () => void;
			getZoom?: () => Promise<number>;
			/** Observational update events and a snapshot for late subscribers. */
			onUpdateStatus?: (cb: (status: UpdateState) => void) => () => void;
			getUpdateState?: () => Promise<UpdateState>;
			/** Explicit manual check also downloads and stages available updates. */
			checkForUpdates?: () => Promise<void>;
			installUpdate?: () => void;
			onOpenSettings?: (cb: (section: string) => void) => () => void;
			/** A clicked desktop notification asks to open its session; buffered until subscribed. */
			onOpenChat?: (cb: (chatId: string) => void) => () => void;
			takeStartupMessage?: () => Promise<StartupMessageOffer | null>;
			dismissStartupMessage?: (id: string) => Promise<boolean>;
		};
	}
}

const SidebarContext = createContext<{ open: boolean; toggle: () => void }>({
	open: false,
	toggle: () => {},
});

export function useSidebar() {
	return useContext(SidebarContext);
}

export function SidebarProvider({ children }: { children: React.ReactNode }) {
	useEffect(() => {
		const bridge = window.lh?.chatgpt;
		if (!bridge) return;
		const off = bridge.onChange(() => notifySettingsSaved("keys"));
		notifySettingsSaved("keys"); // cover changes missed before this root-lifetime subscription
		return off;
	}, []);
	// Start closed so server and client first-render agree (no hydration
	// mismatch); the stored value is applied after mount.
	const [open, setOpen] = useState(false);
	const [narrow, setNarrow] = useState(false);
	const [mounted, setMounted] = useState(false);

	useEffect(() => {
		// Electron shell detection (merged chrome, 2026-09-17): keys the
		// .lh-electron CSS (app/globals.css) that turns the header bands
		// into the window's drag surface. Post-mount only — server HTML
		// and first client render must agree (no hydration mismatch),
		// and in the plain browser the class never appears.
		if (IS_ELECTRON) {
			document.documentElement.classList.add("lh-electron");
			document.documentElement.dataset.lhPlatform = window.lh?.platform ?? "";
		}

		// THE ZOOM TRUTH (owner round 7, 2026-10-05): ⌘±/⌘0 zoom the UI
		// (Electron zoomFactor) while the native traffic lights stay
		// physical-fixed — the CSS gutter lengths divide by this factor so
		// their RENDERED size never moves. getZoom covers the first-paint
		// race; every later change arrives as an lh:zoom push.
		const setZoomVar = (factor: number) =>
			document.documentElement.style.setProperty("--lh-zoom", String(factor));
		const off = window.lh?.onZoom?.(setZoomVar);
		void window.lh?.getZoom?.().then(setZoomVar);

		const stored = localStorage.getItem(STORAGE_KEY);
		// Default: open (first run introduces the sidebar).
		setOpen(stored === null ? true : stored === "1");
		setMounted(true);
		return () => off?.();
	}, []);

	// Narrow-window auto-close/auto-restore (see SIDEBAR_AUTOCLOSE note):
	// fires only on actual resizes — a boolean compare, no layout work.
	// Both this and the mount effect land before the first paint, so a
	// narrow window never flashes the open sidebar on load.
	useEffect(() => {
		if (!IS_ELECTRON) return; // plain-browser tabs open freely
		const onResize = () => setNarrow(window.innerWidth < SIDEBAR_AUTOCLOSE);
		onResize();
		window.addEventListener("resize", onResize);
		return () => window.removeEventListener("resize", onResize);
	}, []);

	const toggle = useCallback(() => {
		// Opening while narrow (auto-closed, or the user's own closed-at-
		// narrow): ask the shell to widen to the threshold — the resize
		// listener flips `narrow` and the sidebar appears. The preference
		// persists like any other open, so a restart at a narrow width
		// still auto-restores when widened.
		if (narrow && !open) {
			localStorage.setItem(STORAGE_KEY, "0");
			setOpen(true);
			window.lh?.expandWindow();
			return;
		}
		setOpen((v) => {
			localStorage.setItem(STORAGE_KEY, v ? "0" : "1");
			return !v;
		});
	}, [narrow, open]);

	// ⌘B: the global shortcut dispatches kbdEventForAction("toggle-sidebar")
	// and the context answers on exactly that name — the shared spelling
	// is the fix for the interlude bug (the listener sat on the pre-
	// convention name "lh:toggle-sidebar" while the dispatcher sent
	// "lh:kbd-toggle-sidebar", so ⌘B silently did nothing; owner
	// 2026-09-25).
	useEffect(() => {
		const event = kbdEventForAction("toggle-sidebar");
		const onToggle = () => toggle();
		window.addEventListener(event, onToggle);
		return () => window.removeEventListener(event, onToggle);
	}, [toggle]);

	return (
		<SidebarContext.Provider value={{ open: open && !narrow, toggle }}>
			{/* transitions gated on mount: no slide-in flash on page load */}
			<div className={cn("flex h-dvh", mounted && "[&_.sidebar-motion]:transition-[width,margin,opacity]")}>{children}</div>
		</SidebarContext.Provider>
	);
}

/** Hamburger for page headers — only visible when the sidebar is closed.
 *
 *  Owner, round 6c: the toggle is ALWAYS MOUNTED, owning a slot whose
 *  width+margin animate in LOCKSTEP with the sidebar's own width
 *  transition (same duration-200, same easing, both gated on mount) —
 *  before, it mounted/unmounted in one frame, so its 48px footprint
 *  (button + gap) popped and dragged the title and chips sideways while
 *  the sidebar was still mid-slide. When open the slot is exactly zero
 *  (w-0 -mr-3: width 0, the negative margin cancels the header's gap-3),
 *  so resting layouts are pixel-identical to the old conditional render.
 *  The icon fades with the slot and is clipped by it as it collapses —
 *  no popping in either direction. */
export function SidebarToggle() {
	const { open, toggle } = useSidebar();
	const s = useSidebarStrings();
	return (
		<span
			className={cn(
				"sidebar-motion lh-no-drag relative flex h-9 shrink-0 overflow-hidden duration-200",
				open ? "w-0 -mr-3" : "w-9 mr-0 lh-closed-toggle",
			)}
		>
			<Hint label={s.openSidebar} action="toggle-sidebar">
			<Button
				variant="ghost"
				size="icon"
				aria-label={s.openSidebar}
				aria-hidden={open}
				tabIndex={open ? -1 : 0}
				onClick={toggle}
				className={cn("sidebar-motion duration-200", open ? "pointer-events-none opacity-0" : "opacity-100")}
			>
				{/* Owner, round 6: size-4, SAME as the close glyph — the toggle
				    must not grow when the sidebar is closed (it did: size-5 here).
				    The small look is the standard, both directions. */}
				<PanelLeftOpenIcon className="size-4" />
			</Button>
			</Hint>
		</span>
	);
}

/**
 * The row's status indicator (owner, minimal-color round): the braille
 * spinner, ONLY while a teach turn is in flight — monochrome motion, the
 * terminal's own glyph, existing exactly as long as the work does and
 * vanishing the moment it ends. Phases render nothing: they only advance
 * (all sessions end in Teaching — phase-as-signal was decoration, now
 * retired app-wide). The resting states that want attention (error,
 * unread, input wanted) are the dot at the row's far right — SessionDot
 * below; idle is the absence of both.
 */
function SessionStatus({ busy }: { busy: boolean }) {
	if (!busy) return null;
	return <BrailleSpinner />;
}

/**
 * The row's resting-state dot (2026-12-04), at the far right: red — the
 * record ends in a failed response; blue — output arrived while the session
 * was not open (read marks: components/session-seen.ts); yellow — the
 * session waits for the learner (a question, a practice problem, a plan to
 * approve, a plugin question). One dot per row, red over blue over yellow:
 * most teaching sessions rest on a question, so unread has to outrank it to
 * be seen at all. Nothing while a turn or a compaction runs — the spinner
 * is that state's indicator.
 */
export type SessionDotState = "error" | "unread" | "input";

export function sessionDotState(chat: ChatListItem, unread: boolean): SessionDotState | null {
	if (chat.busy || chat.compacting) return null;
	if (chat.failed) return "error";
	if (unread) return "unread";
	if (chat.pendingQuestion || chat.pendingProblem || chat.pendingPlan || chat.pendingPluginQuestion) return "input";
	return null;
}

const SESSION_DOT_COLOR: Record<SessionDotState, string> = {
	error: "bg-error",
	unread: "bg-unread",
	input: "bg-warning",
};

function SessionDot({ state }: { state: SessionDotState }) {
	const label = useSidebarStrings().dot[state];
	const color = SESSION_DOT_COLOR[state];
	return <span role="img" aria-label={label} data-testid="session-dot" data-state={state} className={cn("session-dot size-2 shrink-0 rounded-full", color)} />;
}

/** Compact "how long ago": "just now", "5m ago", "3h ago", "2d ago",
 *  then a plain date. How long a session has been WAITING matters more
 *  than an absolute timestamp. Beyond a week the date renders ISO
 *  (YYYY-MM-DD, zero-padded) — the international standard: unambiguous
 *  in any locale and it sorts (owner, typography round 5; the old
 *  M/D/YYYY was the US convention. A user-locale setting can come later
 *  — trivial, a format function swap). Pure — exported for tests. */
export function timeAgo(iso: string, now = new Date(), locale: AppLanguage = "en"): string {
	const s = sidebarStrings(locale);
	const ms = now.getTime() - new Date(iso).getTime();
	if (ms < 60_000) return s.justNow;
	const min = Math.floor(ms / 60_000);
	if (min < 60) return s.minutesAgo(min);
	const h = Math.floor(min / 60);
	if (h < 24) return s.hoursAgo(h);
	const d = Math.floor(h / 24);
	if (d < 7) return s.daysAgo(d);
	const date = new Date(iso);
	const mm = String(date.getMonth() + 1).padStart(2, "0");
	const dd = String(date.getDate()).padStart(2, "0");
	return `${date.getFullYear()}-${mm}-${dd}`;
}

/** The row's second line: the state when a state exists (waiting/working),
 *  otherwise just how long ago. The message count is DROPPED (owner,
 *  typography round 5): it informed no decision — clutter. messageCount
 *  still rides the API payload, so this is a one-line flip back if it's
 *  ever wanted. */
function sessionMeta(chat: ChatListItem, locale: AppLanguage): string {
	const s = sidebarStrings(locale);
	const ago = () => timeAgo(chat.updatedAt, undefined, locale);
	if (chat.compacting) return s.metaCompacting(ago());
	if (chat.pendingQuestion) return s.metaWaiting(ago());
	if ((chat.kind === "practice" || chat.kind === "auto") && chat.pendingProblem) {
		return s.metaProblem(ago());
	}
	if (chat.busy) return s.metaWorking;
	return ago();
}

/**
 * One session row: the status spinner (only while working), then title +
 * state-aware meta. Exported for render tests — pure function of the
 * list item.
 */
export function SessionRow({
	chat,
	active,
	onOpen,
	kbdSelected = false,
	multiSelected = false,
	onContextMenu,
	depth = 0,
	compact = false,
	titlePending = false,
	unread = false,
}: {
	chat: ChatListItem;
	compact?: boolean;
	/** Output arrived while this session was not open (the blue dot). */
	unread?: boolean;
	/** Regenerate title is running for this session: the title pulses. */
	titlePending?: boolean;
	active: boolean;
	onOpen: (e: React.MouseEvent<HTMLButtonElement>) => void;
	/** Part of the sidebar's multi-selection (Ctrl/Cmd+click, Shift+click). */
	multiSelected?: boolean;
	/** Folder depth in the sidebar tree (0 = unfiled). */
	depth?: number;
	/** Keyboard-cycle highlight (shortcut wave A: Alt+↑/↓ + Alt+Enter) —
	 *  visually distinct from the active session, which stays filled. */
	kbdSelected?: boolean;
	/** Right-click opens the context menu (wave 6: Rename / Delete). */
	onContextMenu?: (e: React.MouseEvent<HTMLButtonElement>) => void;
}) {
	const locale = useAppLocale();
	const s = sidebarStrings(locale);
	const dot = sessionDotState(chat, unread);
	return (
		<button
			type="button"
			onClick={onOpen}
			onContextMenu={onContextMenu}
			data-testid={kbdSelected ? "session-row-kbd" : "session-row"}
			data-session-id={chat.id}
			data-multi-selected={multiSelected ? "true" : undefined}
			className={cn(
				"relative flex w-full items-center gap-2 pr-3 text-left hover:bg-accent",
				compact ? SIDEBAR_COMPACT_ROW : "py-2",
				active && "bg-accent",
				kbdSelected && !active && "bg-accent/60 ring-1 ring-inset ring-border",
				multiSelected && "bg-primary/10 ring-1 ring-inset ring-primary/40",
			)}
			style={{ paddingLeft: sidebarRowBox(depth).paddingLeft }}
		>
			<SessionStatus busy={chat.busy || chat.compacting} />
			<span className="min-w-0 flex-1">
				<span className={cn("block truncate", sidebarNameFont(compact), titlePending && "animate-pulse")}>{chat.title}</span>
				{!compact && <span className="block text-xs text-muted-foreground">{sessionMeta(chat, locale)}</span>}
			</span>
			{/* The dumbbell rides the FAR RIGHT (owner round 6, 2026-10-05) —
			    was left of the name; right-aligned keeps the titles flush with
			    the teaching rows and reads cleaner. */}
			{(chat.kind ?? "teach") === "practice" && (
				<DumbbellIcon className="size-3.5 shrink-0 text-muted-foreground/70" aria-label={s.practiceSession} />
			)}
			{chat.kind === "intake" && (
				<BookUserIcon className="size-3.5 shrink-0 text-muted-foreground/70" aria-label={s.intakeSession} />
			)}
			{chat.kind === "ask" && (
				<MessageCircleQuestionIcon className="size-3.5 shrink-0 text-muted-foreground/70" aria-label={s.askSession} />
			)}
			{/* Auto sessions carry no mark (owner, 2026-12-11). */}
			{dot && <SessionDot state={dot} />}
		</button>
	);
}

/** The inline-rename row (wave 6): same geometry as SessionRow, but the
 *  title line becomes a text input — select-all on entry (the click means
 *  "replace", the header rename's rule), Enter/blur commits, Esc discards.
 *  The row retains the list's density mid-edit. */
export function RenameRow({ chat, onCommit, onCancel, depth = 0, compact = false }: { chat: ChatListItem; onCommit: (next: string) => void; onCancel: () => void; depth?: number; compact?: boolean }) {
	const locale = useAppLocale();
	const s = sidebarStrings(locale);
	const [draft, setDraft] = useState(chat.title);
	// The title the editor opened with: submitting it untouched changes
	// nothing, even if a generated title has replaced the row's title since.
	const openedTitle = useRef(chat.title);
	const interactions = useOptionalInteractionLayers();
	const inputRef = useRef<HTMLInputElement | null>(null);
	useEffect(() => {
		const el = inputRef.current;
		if (el) {
			el.focus();
			el.select();
		}
	}, []);
	return (
		<div
			data-testid="session-rename-row"
			className={cn("relative flex w-full items-center bg-accent pr-3", compact ? SIDEBAR_COMPACT_ROW : "py-2")}
			style={{ paddingLeft: sidebarRowBox(depth).paddingLeft }}
		>
			{/* NOTHING MOVES (owner, polish round): an idle row renders no
			    status spacer (SessionStatus is null when not busy), so the
			    title starts at the row's own px-3 — 12px in. The old rename
			    row always carried a 14px spacer + gap + the input's border
			    and padding, landing the text ~41px in (and the meta with
			    it). The input here is borderless and padding-free at the
			    exact title x; the underline is the only editing cue. */}
			<span className="flex min-w-0 w-full flex-col">
				<input
					ref={inputRef}
					value={draft}
					spellCheck={false}
					onChange={(e) => setDraft(e.target.value)}
					onBlur={() => (isUntouchedRename(draft, openedTitle.current) ? onCancel() : onCommit(draft))}
					onKeyDown={(e) => {
						if (e.key === "Enter") e.currentTarget.blur();
						if (e.key === "Escape") {
							if (interactions && !interactions.isElementEligible(e.currentTarget)) return;
							interactions?.claimEscape(e);
							e.stopPropagation(); // discard, not also the sidebar/chat chains
							onCancel();
						}
					}}
					aria-label={s.renameSession}
					data-testid="session-rename-input"
					className={cn("w-full min-w-0 truncate border-0 border-b border-border bg-transparent px-0 text-foreground outline-none", sidebarNameFont(compact))}
				/>
				{!compact && <span className="block truncate text-xs text-muted-foreground">{sessionMeta(chat, locale)}</span>}
			</span>
		</div>
	);
}

/** The three-way kind filter (practice sessions, owner 2026-10-04):
 *  Teaching / All / Practice — a client-side filter over the same
 *  snapshot, persisted in localStorage, defaulting to All. */
export type SessionKindFilter = "teach" | "all" | "practice" | "archived";
const KIND_FILTER_KEY = "lh:session-kind-filter";
const NO_SELECTION: ReadonlySet<string> = new Set();

function SessionsSidebar() {
	const { appearance: { compactSessionList } } = useAppearance();
	const locale = useAppLocale();
	const s = sidebarStrings(locale);
	const interactions = useInteractionLayers();
	const { open, toggle } = useSidebar();
	const [chats, setChats] = useState<ChatListItem[] | null>(null);
	const [query, setQuery] = useState("");
	const [kindFilter, setKindFilter] = useState<SessionKindFilter>("all");
	useEffect(() => {
		const stored = window.localStorage.getItem(KIND_FILTER_KEY);
		if (stored === "teach" || stored === "all" || stored === "practice" || stored === "archived") setKindFilter(stored);
	}, []);
	const setFilter = useCallback((f: SessionKindFilter) => {
		setKindFilter(f);
		window.localStorage.setItem(KIND_FILTER_KEY, f);
	}, []);
	const pathname = usePathname();
	const router = useRouter();
	// The list, the folders and the search all belong to the current project.
	const { current: projectId, projects, switchProject } = useProject();
	const projectRef = useRef(projectId);
	projectRef.current = projectId;
	const pathnameRef = useRef(pathname);
	pathnameRef.current = pathname;

	/* The session being opened shows as current at once (owner, 2026-12-05):
	   the URL changes only after the session has rendered, so the highlight
	   used to lag the click. Dropped as soon as the URL moves. */
	const [opening, setOpening] = useState<{ id: string; from: string } | null>(null);
	if (opening && opening.from !== pathname) setOpening(null);
	const openSession = useCallback((id: string) => {
		const from = pathnameRef.current;
		setOpening(from === `/chat/${id}` ? null : { id, from });
		router.push(`/chat/${id}`);
	}, [router]);
	// A clicked desktop notification (electron/attention.cjs) opens its
	// session; the session page adopts the session's project.
	useEffect(() => window.lh?.onOpenChat?.(openSession), [openSession]);

	/* New session (owner, 2026-09-13): NO POST — the button opens the
	   sessionless draft view; the session is created only when the first
	   message is sent (and that message becomes its title). Search: a
	   client-side filter over the poll snapshot — no server round trip. */
	const newSession = useCallback(() => {
		router.push("/chat/new");
	}, [router]);

	/* FUZZY (owner round 8, 2026-10-05): subsequence match ranked by
	 * fuzzyScore — prefix beats word-boundary beats scattered. FOLDERS
	 * (approved plan): the list is the shared source organization's tree;
	 * the type filter still narrows sessions first, search keeps matching
	 * titles only, and each tree level ranks by match while searching.
	 * Outside search every level orders by recent activity. Any active
	 * filter or search hides folders without matches. */
	const { directory, failure: folderFailure, clearFailure: clearFolderFailure, reportFailure: reportFolderFailure, change: changeFolders } = useSourceDirectory(open);
	const organization = directory?.organization;
	const { openFolders, setOpen: setFolderOpen } = useOpenFolders();
	const searching = query.trim() !== "";
	// Search shows every folder open; collapsing one there affects only that
	// search, never the remembered open/closed state.
	const [searchFolds, setSearchFolds] = useState<{ query: string; ids: ReadonlySet<string> }>({ query: "", ids: new Set() });
	const searchFolded = useCallback((id: string) => searchFolds.query === query && searchFolds.ids.has(id), [searchFolds, query]);
	const isFolderOpen = useCallback((id: string) => searching ? !searchFolded(id) : openFolders.has(id), [searching, searchFolded, openFolders]);
	const toggleFolder = useCallback((id: string) => {
		if (searching) {
			setSearchFolds((previous) => {
				const ids = new Set(previous.query === query ? previous.ids : []);
				if (ids.has(id)) ids.delete(id); else ids.add(id);
				return { query, ids };
			});
			return;
		}
		setFolderOpen(id, !openFolders.has(id));
	}, [searching, query, openFolders, setFolderOpen]);
	// The Pinned group (owner, 2026-12-11): pinned sessions the tab shows sit
	// above the folders, out of their own folder; search and the Archived tab
	// list them where they are, as before.
	const pinnedGroupOn = !searching && kindFilter !== "archived";
	const { tree, pinned } = useMemo(() => {
		if (!chats) return { tree: null, pinned: [] as ChatListItem[] };
		// Archived sessions show only under the Archived tab (any kind); the
		// other tabs leave them out.
		const include = (c: ChatListItem) => kindFilter === "archived"
			? c.archivedAt !== undefined
			: c.archivedAt === undefined && (kindFilter === "all" || (c.kind ?? "teach") === kindFilter);
		const lift = pinnedGroupOn ? (c: ChatListItem) => c.pinnedAt !== undefined : undefined;
		return {
			tree: buildSessionTree(chats, organization, { query, include, hideEmptyFolders: kindFilter === "archived", lift }),
			pinned: pinnedGroupOn ? pinnedSessions(chats, include) : [],
		};
	}, [chats, kindFilter, organization, query, pinnedGroupOn]);
	const rows = useMemo(() => tree && flattenSessionTree(tree, isFolderOpen), [tree, isFolderOpen]);
	// The keyboard walk follows the visible session rows: the Pinned group,
	// then the tree in order.
	const shown = useMemo(() => rows ? [...pinned, ...rows.flatMap((r) => r.type === "session" ? [r.session] : [])] : null, [rows, pinned]);

	const refreshInFlightRef = useRef(false);
	const refresh = useCallback(async () => {
		// In-flight coalesce (S6): event bursts may land several refresh
		// calls at once — one fetch serves them all; anything newer arrives
		// with the next event's fetch.
		if (refreshInFlightRef.current) return;
		refreshInFlightRef.current = true;
		const asked = projectRef.current;
		let switchedMeanwhile = false;
		try {
			const res = await projectFetch(asked, "/api/chats", { cache: "no-store" });
			const d = (await res.json()) as { chats: ChatListItem[] };
			// A project switch while this was in flight: the answer is the old
			// project's — drop it and ask again for the new one.
			if (asked !== projectRef.current) switchedMeanwhile = true;
			else setChats(d.chats);
		} catch {
			// a transient failure keeps the last snapshot
			if (asked === projectRef.current) setChats((prev) => prev ?? []);
			else switchedMeanwhile = true;
		} finally {
			refreshInFlightRef.current = false;
		}
		if (switchedMeanwhile) void refreshAgainRef.current();
	}, []);
	const refreshAgainRef = useRef<() => Promise<void>>(async () => {});
	refreshAgainRef.current = refresh;

	/* Instant rename propagation (2026-09-17): the chat header's rename
	   commits dispatch lh:chat-renamed; patch the snapshot in place instead
	   of waiting for the 2.5s poll. */
	useEffect(() => {
		const onRenamed = (e: Event) => {
			const { id, title } = (e as CustomEvent<{ id: string; title: string }>).detail;
			setChats((prev) => (prev ? prev.map((c) => (c.id === id ? { ...c, title } : c)) : prev));
		};
		window.addEventListener("lh:chat-renamed", onRenamed);
		return () => window.removeEventListener("lh:chat-renamed", onRenamed);
	}, []);

	/* INSTANT TURN-STATE (owner, sidebar round 2026-10-02): the open
	   session broadcasts lh:turn-state the instant its turn starts
	   (submitted — the optimistic machine's own flip) and at settle —
	   busy mirrors the server's own definition (isTurnRunning), so the
	   patch is exact: spinner up the moment the action happens, cleared
	   and refetched once at settle (title/order move with turns). The
	   events channel is the backstop for everything only the server
	   knows: other windows, wake turns in unopened sessions. A start on
	   a chat not yet in the snapshot (a brand-new session) = one
	   immediate refresh instead of a patch. */
	const chatsRef = useRef(chats);
	chatsRef.current = chats;

	/* READ MARKS (2026-12-04; components/session-seen.ts): the blue dot's
	   state, per device in localStorage. The ref is what the effects read;
	   the state mirrors it for render. Every change starts from what is
	   stored now, so two windows never roll each other's marks back. */
	const openSessionId = pathname.startsWith("/chat/") ? pathname.slice("/chat/".length) : null;
	const seenRef = useRef<SeenMarks>({});
	const [seen, setSeen] = useState<SeenMarks>(seenRef.current);
	const storeSeen = useCallback((change: (marks: SeenMarks) => SeenMarks) => {
		let raw: string | null = null;
		try { raw = window.localStorage.getItem(SESSION_SEEN_KEY); } catch { /* storage denied */ }
		const next = change(mergeSeenMarks(seenRef.current, parseSeenMarks(raw)));
		const json = JSON.stringify(next);
		if (json !== raw) try { window.localStorage.setItem(SESSION_SEEN_KEY, json); } catch { /* storage denied */ }
		if (next !== seenRef.current) {
			seenRef.current = next;
			setSeen(next);
		}
	}, []);
	// A fresh list: new sessions start out read, the open one is seen as it stands.
	useEffect(() => {
		if (chats) storeSeen((marks) => reconcileSeenMarks(marks, chats, openSessionId));
	}, [chats, openSessionId, storeSeen]);
	// Leaving a session: everything it showed up to now was seen, even what
	// the list has not refetched yet. A deleted session has no mark to move.
	const lastOpenSessionRef = useRef<string | null>(null);
	useEffect(() => {
		const left = lastOpenSessionRef.current;
		lastOpenSessionRef.current = openSessionId;
		if (left === null || left === openSessionId) return;
		storeSeen((marks) => (marks[left] === undefined ? marks : markSeen(marks, left, new Date().toISOString())));
	}, [openSessionId, storeSeen]);
	// Another window moved the marks.
	useEffect(() => {
		const onStorage = (e: StorageEvent) => { if (e.key === SESSION_SEEN_KEY) storeSeen((marks) => marks); };
		window.addEventListener("storage", onStorage);
		return () => window.removeEventListener("storage", onStorage);
	}, [storeSeen]);

	/* MARK AS UNREAD (the session menu, owner 2026-12-11): hand marks, per
	   device beside the read marks. Stored is truth; the ref and state mirror
	   it, as for the read marks. Opening the session clears its hand mark. */
	const manualRef = useRef<ManualUnread>(new Set());
	const [manualUnread, setManualUnreadState] = useState<ManualUnread>(manualRef.current);
	const storeManual = useCallback((change: (manual: ManualUnread) => ManualUnread) => {
		let raw: string | null = null;
		try { raw = window.localStorage.getItem(SESSION_UNREAD_KEY); } catch { /* storage denied */ }
		const next = change(raw === null ? manualRef.current : parseManualUnread(raw));
		const json = JSON.stringify([...next]);
		if (json !== (raw ?? "[]")) try { window.localStorage.setItem(SESSION_UNREAD_KEY, json); } catch { /* storage denied */ }
		if (json !== JSON.stringify([...manualRef.current])) {
			manualRef.current = next;
			setManualUnreadState(next);
		}
	}, []);
	useEffect(() => {
		storeManual((manual) => manual); // what is stored now
		const onStorage = (e: StorageEvent) => { if (e.key === SESSION_UNREAD_KEY) storeManual((manual) => manual); };
		window.addEventListener("storage", onStorage);
		return () => window.removeEventListener("storage", onStorage);
	}, [storeManual]);
	useEffect(() => {
		if (openSessionId !== null) storeManual((manual) => setManualUnread(manual, [openSessionId], false));
	}, [openSessionId, storeManual]);
	// Mark as read also moves the read mark up to what the session shows now.
	const markSessionUnread = useCallback((chat: ChatListItem, unread: boolean) => {
		storeManual((manual) => setManualUnread(manual, [chat.id], unread));
		if (!unread) storeSeen((marks) => markSeen(marks, chat.id, chat.updatedAt));
	}, [storeManual, storeSeen]);
	// Ids a turn start already asked about: a session the refetch still does
	// not list belongs to another project, so it is not asked about again.
	const askedTurnIdsRef = useRef(new Set<string>());
	useEffect(() => {
		const onTurnState = (e: Event) => {
			const { id, running } = (e as CustomEvent<{ id: string; running: boolean }>).detail;
			if (running) {
				if (chatsRef.current?.some((c) => c.id === id)) {
					setChats((prev) => (prev ? prev.map((c) => (c.id === id ? { ...c, busy: true } : c)) : prev));
				} else if (turnStartNeedsRefresh(id, chatsRef.current, askedTurnIdsRef.current)) {
					void refresh(); // the brand-new session: it isn't in the snapshot yet
				}
				return;
			}
			setChats((prev) => (prev ? prev.map((c) => (c.id === id ? { ...c, busy: false } : c)) : prev));
			void refresh(); // settle: the server snapshot is now truthful — land it now
		};
		window.addEventListener("lh:turn-state", onTurnState);
		return () => window.removeEventListener("lh:turn-state", onTurnState);
	}, [refresh]);

	/* PUSH (architecture S6, 2026-10-02): the 2.5s poll is RETIRED — the
	   last standing network poll in the app. List truth arrives as
	   events: chats-changed (create/rename/delete — the list-SHAPE
	   writes), and turn-started/turn-settled for EVERY chat (unfiltered:
	   any chat's turn flips busy/order/phase in this list). Announced
	   fetches ride the 250ms trailing debounce (the S4/S5 law); resync
	   (reconnect / dev-restart) is immediate. lh:turn-state +
	   lh:chat-renamed stay for same-tab INSTANTS — local beats any
	   round-trip. */
	const refreshRef = useRef(refresh);
	refreshRef.current = refresh;
	const eventDebounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const scheduleEventRefresh = () => {
		if (eventDebounceRef.current) clearTimeout(eventDebounceRef.current);
		eventDebounceRef.current = setTimeout(() => {
			eventDebounceRef.current = undefined;
			void refreshRef.current();
		}, 250);
	};
	useServerEvent("chats-changed", scheduleEventRefresh);
	useServerEvent("turn-started", scheduleEventRefresh);
	useServerEvent("turn-settled", scheduleEventRefresh);
	useServerEvent("compaction-changed", scheduleEventRefresh);
	useServerResync(() => void refreshRef.current());
	useEffect(
		() => () => {
			if (eventDebounceRef.current) clearTimeout(eventDebounceRef.current);
		},
		[],
	);

	/* ── Keyboard seams (shortcut wave A, 2026-09-17; search-walk round
	   2026-10-10) ── ⌘⇧F focuses the search field — and THE SEARCH OWNS THE
	   WALK: ↑/↓ cycle the filtered list (wrap — "cycle"), Enter opens the
	   walked row, or the FIRST match when nothing is walked (owner,
	   2026-10-10 — the quick-open pattern: ⌘⇧F, type, Enter, done). The
	   Alt+↑/↓/↵ global cycle was RETIRED the same round: barely used,
	   felt laggy. The selection is a row index into `shown`, so the walk
	   follows whatever the query + kind filter leave. Mouse and keyboard
	   coexist: hovering doesn't claim, a click or an open clears the
	   selection. */
	const [kbdIndex, setKbdIndex] = useState<number | null>(null);
	const searchRef = useRef<HTMLInputElement>(null);
	const listRef = useRef<HTMLDivElement>(null);

	/* ── The right-click menus (components/context-menu.tsx; the Claude-style
	   redesign, owner 2026-12-11) ── Right-click a session row → the session
	   menu, opened where the pointer was: Pin / Mark as unread / Rename /
	   Regenerate title / Export, then the moves, then Archive / Delete, and —
	   below a rule — the extraction coverage block. The anchor is the row
	   that was right-clicked (the menu's layer owner; a pointerdown on it
	   does not close the menu). */
	const [ctxChatId, setCtxChatId] = useState<string | null>(null);
	const ctxAnchorRef = useRef<HTMLElement | null>(null);
	const [ctxPoint, setCtxPoint] = useState<MenuPoint | null>(null);
	const [pinFailure, setPinFailure] = useState<string | null>(null);
	const [renamingId, setRenamingId] = useState<string | null>(null);
	// Regenerate title: sessions being named (their rows pulse) and the last failure.
	const [regeneratingIds, setRegeneratingIds] = useState<ReadonlySet<string>>(new Set());
	const [titleFailure, setTitleFailure] = useState<string | null>(null);
	const [archiveFailure, setArchiveFailure] = useState<string | null>(null);
	const [deleting, setDeleting] = useState<ChatListItem | null>(null);
	// Move to project: the server's refusal line (a running turn, job or
	// extraction) until dismissed.
	const [moveFailure, setMoveFailure] = useState<string | null>(null);
	// The outcome of a batch move ("Moved 3 sessions to X; 1 skipped (busy).").
	const [moveNotice, setMoveNotice] = useState<{ text: string; skipped: boolean } | null>(null);

	/* Multi-select (Ctrl/Cmd+click toggles, Shift+click ranges from the anchor,
	   Esc clears): the selected rows are moved to a project as a batch. */
	const [selected, setSelected] = useState<ReadonlySet<string>>(NO_SELECTION);
	const selectionAnchorRef = useRef<string | null>(null);
	const asideRef = useRef<HTMLElement>(null);
	const shownIds = useMemo(() => shown?.map((s) => s.id) ?? [], [shown]);
	const [ctxBatch, setCtxBatch] = useState(false);

	const onRowClick = (e: React.MouseEvent<HTMLButtonElement>, chat: ChatListItem) => {
		setKbdIndex(null);
		const action = rowClickAction(e);
		if (action === "open") {
			setSelected(NO_SELECTION);
			openSession(chat.id);
			return;
		}
		const next = action === "toggle" ? toggleSelection(selected, chat.id) : rangeSelection(shownIds, selectionAnchorRef.current, chat.id);
		selectionAnchorRef.current = next.anchor;
		setSelected(next.selected);
	};

	// A session that left the list (moved, deleted, filtered out) leaves the selection.
	useEffect(() => { if (shown) setSelected((prev) => pruneSelection(prev, shownIds)); }, [shown, shownIds]);

	// Esc clears the selection — unless a layer or field owns that Esc, or focus
	// is out in the page (there Esc keeps its usual job).
	useEffect(() => {
		if (selected.size === 0) return;
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key !== "Escape" || e.defaultPrevented || interactions.isEscapeOwned(e)) return;
			const focused = document.activeElement;
			if (focused && focused !== document.body && !asideRef.current?.contains(focused)) return;
			interactions.claimEscape(e);
			setSelected(NO_SELECTION);
		};
		document.addEventListener("keydown", onKeyDown);
		return () => document.removeEventListener("keydown", onKeyDown);
	}, [selected, interactions]);

	// The menu contract (ContextMenu owns it): any pointerdown outside the
	// menu or its row closes it; Esc is CLAIMED so it never also aborts a
	// turn or folds the sidebar. Right-clicking another row re-anchors: its
	// pointerdown closes this menu, its contextmenu opens the next.
	const openContext = (e: React.MouseEvent<HTMLButtonElement>, chat: ChatListItem) => {
		e.preventDefault(); // suppress the native menu
		ctxAnchorRef.current = e.currentTarget;
		setCtxPoint(menuPointOf(e));
		setCtxFolderId(null);
		// Right-click inside a 2+ selection: the batch menu.
		setCtxBatch(selected.size >= 2 && selected.has(chat.id));
		setCtxChatId(chat.id);
	};

	// Pin / Unpin (the session menu): the row joins or leaves the Pinned group
	// once the server has it (the events channel is the backstop).
	const pinSession = useCallback(async (id: string, pinned: boolean) => {
		setPinFailure(null);
		try {
			const res = await fetch(`/api/chats/${id}/pin`, {
				method: "PUT",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ pinned }),
			});
			if (!res.ok) throw new Error(`pin failed: ${res.status}`);
			const body = (await res.json()) as { pinnedAt: string | null };
			setChats((prev) => prev && prev.map((c) => c.id === id ? { ...c, pinnedAt: body.pinnedAt ?? undefined } : c));
		} catch (err) {
			console.error("pin failed:", err);
			setPinFailure(s.pinFailed(pinned));
		}
	}, [s]);

	// Inline rename (owner ruling, wave 6): the row swaps to a text input;
	// commit rides the SAME plumbing as the header rename — PUT the title,
	// then lh:chat-renamed patches every listener (this sidebar's own
	// listener patches the snapshot instantly; an open chat header hears
	// it too). Esc discards; empty commit discards (the header's rules).
	const commitRename = useCallback(async (id: string, next: string) => {
		setRenamingId(null);
		const t = next.trim();
		if (t === "") return;
		try {
			const res = await fetch(`/api/chats/${id}`, {
				method: "PUT",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ title: t }),
			});
			if (!res.ok) throw new Error(`rename failed: ${res.status}`);
			window.dispatchEvent(new CustomEvent("lh:chat-renamed", { detail: { id, title: t } }));
		} catch (err) {
			console.error("rename failed:", err); // keep the old title
		}
	}, []);

	// Regenerate title (the context menu): the title model names the session
	// again; success patches every view through lh:chat-renamed (inside
	// regenerateTitle), failure shows the server's message in the error bar.
	const regenerateSessionTitle = useCallback(async (id: string) => {
		setTitleFailure(null);
		setRegeneratingIds((prev) => new Set(prev).add(id));
		const result = await regenerateTitle(id);
		setRegeneratingIds((prev) => { const next = new Set(prev); next.delete(id); return next; });
		if (!result.ok) setTitleFailure(result.error);
	}, []);

	// Archive / Unarchive (one session or the selection): the rows switch tabs
	// at once (the events channel is the backstop); archiving the open session
	// takes the window to the new-session page, any other leaves it as it is.
	const archiveSessions = useCallback(async (ids: readonly string[], archived: boolean) => {
		setArchiveFailure(null);
		const results = await Promise.all(ids.map(async (id) => {
			try {
				const res = await fetch(`/api/chats/${id}/archive`, {
					method: "PUT",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ archived }),
				});
				if (!res.ok) throw new Error(`archive failed: ${res.status}`);
				const body = (await res.json()) as { archivedAt: string | null };
				return { id, archivedAt: body.archivedAt ?? undefined };
			} catch (err) {
				console.error("archive failed:", err);
				return null;
			}
		}));
		const done = new Map(results.flatMap((r) => r ? [[r.id, r.archivedAt] as const] : []));
		setChats((prev) => prev && prev.map((c) => done.has(c.id) ? { ...c, archivedAt: done.get(c.id) } : c));
		const failed = ids.length - done.size;
		if (failed > 0) setArchiveFailure(s.archiveFailed(archived, failed));
		const redirect = archiveRedirect(pathnameRef.current, done.keys(), archived);
		if (redirect) router.push(redirect);
	}, [router, s]);

	// Delete success: patch the list instantly (the poll is the backstop),
	// navigate home if the open session died (the chat view unmounts —
	// drafts die with it, no orphan bubbles), and announce the graph
	// revision so the graph view refetches (deletion is the one writer
	// the status poll can't see — no run ever transitions some→none).
	const onDeleted = useCallback(
		(id: string, _mode: ChatDeleteMode, graphRevision: number) => {
			setDeleting(null);
			setChats((prev) => (prev ? prev.filter((c) => c.id !== id) : prev));
			storeSeen((marks) => dropSeenMarks(marks, [id]));
			storeManual((manual) => setManualUnread(manual, [id], false));
			if (pathname === `/chat/${id}`) router.push("/");
			window.dispatchEvent(new CustomEvent("lh:graph-revision", { detail: { revision: graphRevision } }));
		},
		[pathname, router, storeSeen, storeManual],
	);

	// Move success: the row leaves this project's list at once (the events
	// channel is the backstop), and the graph views refetch — the old
	// project lost the session's contribution. Moving the OPEN session makes
	// the target project current: it stays open and the list follows it.
	const dropMovedFromList = useCallback((ids: readonly string[], graphRevision: number) => {
		const gone = new Set(ids);
		setChats((prev) => (prev ? prev.filter((c) => !gone.has(c.id)) : prev));
		window.dispatchEvent(new CustomEvent("lh:graph-revision", { detail: { revision: graphRevision } }));
	}, []);
	const followMoved = useCallback((ids: readonly string[], target: string) => {
		const follow = ids.map((id) => projectAfterMove(pathnameRef.current, id, target, projectRef.current)).find((p) => p !== null);
		if (follow) void switchProject(follow);
	}, [switchProject]);
	const moveSession = useCallback(async (id: string, target: string) => {
		setMoveFailure(null);
		setMoveNotice(null);
		const outcome = await moveSessionToProject(id, target);
		if (!outcome.ok) { setMoveFailure(outcome.error); return; }
		if (outcome.moved) {
			dropMovedFromList([id], outcome.graphRevision);
			announceSessionMoved({ id, projectId: target, graphRevision: outcome.graphRevision, source: "sidebar" });
			followMoved([id], target);
		}
	}, [dropMovedFromList, followMoved]);

	// Several sessions (the selection, or a multi-row drag): one move each, the
	// refused ones skipped, one notice for the lot. Moving the open session
	// makes the target project current, as for a single move.
	const moveSessions = useCallback(async (ids: readonly string[], target: string) => {
		if (ids.length === 1) { setSelected(NO_SELECTION); await moveSession(ids[0]!, target); return; }
		setMoveFailure(null);
		setMoveNotice(null);
		const result = await runBatchMove(ids, target, moveSessionToProject);
		setSelected(NO_SELECTION);
		if (result.moved.length > 0) {
			dropMovedFromList(result.moved, result.graphRevision);
			for (const id of result.moved) announceSessionMoved({ id, projectId: target, graphRevision: result.graphRevision, source: "sidebar" });
			followMoved(result.moved, target);
		}
		const name = projects.find((p) => p.id === target)?.name ?? target;
		setMoveNotice({ text: batchMoveNotice(result, name), skipped: result.skipped.length > 0 });
	}, [moveSession, dropMovedFromList, followMoved, projects]);

	// The top bar's project chip moved the open session: this list drops it.
	useEffect(() => {
		const onMoved = (e: Event) => {
			const detail = (e as CustomEvent<SessionMovedDetail>).detail;
			if (detail.source === "top-bar") dropMovedFromList([detail.id], detail.graphRevision);
		};
		window.addEventListener(SESSION_MOVED_EVENT, onMoved);
		return () => window.removeEventListener(SESSION_MOVED_EVENT, onMoved);
	}, [dropMovedFromList]);

	useEffect(() => {
		const onFocusSearch = () => {
			if (interactions.getActiveModal() || interactions.getTopLayer()?.kind === "popup") return;
			if (!open) toggle();
			// A clipped (overflow-hidden) input still focuses — the sidebar's
			// slide-in doesn't gate the keystroke.
			requestAnimationFrame(() => { if (isInteractionScopeEligible(searchRef.current, interactions)) searchRef.current?.focus(); });
		};
		window.addEventListener("lh:kbd-sessions-search", onFocusSearch);
		return () => window.removeEventListener("lh:kbd-sessions-search", onFocusSearch);
	}, [open, toggle, interactions]);

	// Keep the kbd-selected row in view.
	const kbdId = kbdIndex === null ? null : shown?.[kbdIndex]?.id ?? null;
	useEffect(() => {
		if (kbdId === null) return;
		listRef.current?.querySelector(`[data-session-id="${CSS.escape(kbdId)}"]`)?.scrollIntoView({ block: "nearest" });
	}, [kbdId]);

	useEffect(() => {
		if (!open) return;
		void refresh();
		// Opening + navigation refetch; while open, the events channel owns
		// freshness (S6) — no interval, nothing standing.
	}, [open, pathname, refresh]);

	// Another project: its sessions replace the list at once (never the old
	// project's rows under the new name), and the rest of this sidebar's
	// per-project state starts over.
	const shownProjectRef = useRef(projectId);
	useEffect(() => {
		if (shownProjectRef.current === projectId) return;
		shownProjectRef.current = projectId;
		setChats(null);
		setKbdIndex(null);
		setSelected(NO_SELECTION);
		askedTurnIdsRef.current.clear();
		void refresh();
	}, [projectId, refresh]);

	/* ── Folders (approved plan): drag to move, right-click a folder for
	   Rename / New subfolder / Delete. ── */
	const folderDrop = useSidebarDrop(organization, changeFolders);
	const [creatingFolder, setCreatingFolder] = useState<{ parentId: string | null } | null>(null);
	const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
	const [ctxFolderId, setCtxFolderId] = useState<string | null>(null);
	const [deletingFolder, setDeletingFolder] = useState<{ id: string; name: string; copy: DeleteDialogCopy; scope: FolderDeletionScope } | null>(null);
	const folderAnchorRef = useRef<HTMLElement | null>(null);
	const openFolderContext = (e: React.MouseEvent<HTMLButtonElement>, id: string) => {
		e.preventDefault();
		folderAnchorRef.current = e.currentTarget;
		setCtxPoint(menuPointOf(e));
		setCtxChatId(null);
		setCtxFolderId(id);
	};
	// Move to folder (the session, selection and folder menus): what a drag
	// onto a folder does, one organization move per item, in order.
	const moveToFolder = (kind: "source" | "folder", ids: readonly string[], parentId: string | null) => {
		for (const id of ids) void changeFolders({ action: "move", kind, id, parentId }).catch(() => {});
	};
	// A folder deletion's success: the session Delete's, for every session
	// that went (list patch, home if the open one died, graph refetch).
	const onFolderDeleted = useCallback(({ deletedChatIds, graphRevision }: { deletedChatIds: string[]; graphRevision: number }) => {
		setDeletingFolder(null);
		const gone = new Set(deletedChatIds);
		setChats((prev) => (prev ? prev.filter((c) => !gone.has(c.id)) : prev));
		storeSeen((marks) => dropSeenMarks(marks, deletedChatIds));
		storeManual((manual) => setManualUnread(manual, deletedChatIds, false));
		const openId = pathname.startsWith("/chat/") ? pathname.slice("/chat/".length) : null;
		if (openId !== null && gone.has(openId)) router.push("/");
		window.dispatchEvent(new CustomEvent("lh:graph-revision", { detail: { revision: graphRevision } }));
	}, [pathname, router, storeSeen, storeManual]);
	// The folder Delete (owner, 2026-11-18): the folder, its subfolders and
	// every session inside go — practice sessions hidden by the type filter
	// included — after the session dialog's confirmation; imported notes
	// inside move to the parent. A folder without sessions goes at once.
	const deleteFolder = (id: string) => {
		if (!directory) return;
		const organization = directory.organization;
		const folder = organization.folders.find((f) => f.id === id);
		const scope = folderDeletionScope(directory, id);
		if (!folder || !scope) return;
		setCtxFolderId(null);
		clearFolderFailure();
		if (scope.chatIds.length === 0) {
			void projectFetch(projectId, `/api/graph/sources/folders/${encodeURIComponent(id)}?mode=preserve-graph`, {
				method: "DELETE",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(scope),
			})
				.then(async (res) => { if (!res.ok) reportFolderFailure(((await res.json().catch(() => ({}))) as { error?: string }).error ?? s.folderDeleteFailed(res.status)); })
				.catch(() => reportFolderFailure(s.folderDeleteNetwork));
			return;
		}
		const copy = folderDeleteCopy({
			sessions: scope.chatIds.length,
			subfolders: scope.folderIds.length - 1,
			notes: scope.noteIds.length,
			parentName: folder.parentId === null ? null : organization.folders.find((f) => f.id === folder.parentId)?.name ?? null,
		}, locale);
		setDeletingFolder({ id, name: folder.name, copy, scope });
	};

	const placedFolder = (id: string) => organization ? placementOf(organization, id)?.folderId ?? null : null;
	// One session row. A row inside the tree is also a drop target for its
	// folder; a pinned row is not (its folder is not where it shows).
	const renderSession = (c: ChatListItem, depth: number, dropTarget: boolean) => (
		<SourceDragRow key={c.id} kind="source" id={c.id} name={c.title} enabled={Boolean(organization) && renamingId !== c.id}
			sessionDragIds={dragSessionIds(shownIds, selected, c.id)}
				className="relative" style={{ marginLeft: sidebarRowBox(depth).marginLeft }} {...(dropTarget ? folderDrop.dropProps(placedFolder(c.id)) : {})}>
			{renamingId === c.id ? (
				<RenameRow
					chat={c}
					depth={depth}
					compact={compactSessionList}
					onCommit={(next) => void commitRename(c.id, next)}
					onCancel={() => setRenamingId(null)}
				/>
			) : (
				<SessionRow
					chat={c}
					depth={depth}
					compact={compactSessionList}
					active={(opening?.id ?? openSessionId) === c.id}
					kbdSelected={kbdId === c.id}
					multiSelected={selected.has(c.id)}
					titlePending={regeneratingIds.has(c.id)}
					unread={isUnread(c, seen, openSessionId, manualUnread)}
					onOpen={(e) => onRowClick(e, c)}
					onContextMenu={(e) => openContext(e, c)}
				/>
			)}
		</SourceDragRow>
	);

	const renderTree = (nodes: SessionTreeNode<ChatListItem>[], depth: number): React.ReactNode => nodes.map((node, index) => {
		if (node.type === "session") return renderSession(node.session, depth, true);
		const folder = node.folder;
		const folderOpen = isFolderOpen(folder.id);
		const creatingHere = creatingFolder?.parentId === folder.id;
		const contentsShown = folderOpen && (node.children.length > 0 || creatingHere);
		return (
			<div key={folder.id} data-testid={`sidebar-folder-branch-${folder.id}`} className="relative" {...folderDrop.dropProps(folder.id)}>
				{/* Adjacent folders share one rule. Expanded folders use the
				    same outer rules, with no line under the folder heading. */}
				{nodes[index - 1]?.type !== "folder" && <SidebarFolderRule depth={depth} edge="top" />}
				{/* Keep the guide joined to the bottom rule below the last item. */}
				{contentsShown && (
					<div aria-hidden="true" data-testid={`sidebar-folder-thread-${folder.id}`} className="pointer-events-none absolute top-[23px] bottom-0 w-px bg-border/50"
						style={{ left: sidebarRail(depth) }} />
				)}
				<SidebarFolderRow
					folder={folder}
					depth={depth}
					open={folderOpen}
					compact={compactSessionList}
					draggable={Boolean(organization)}
					dropActive={folderDrop.dropTarget === folder.id}
					renaming={renamingFolderId === folder.id}
					onToggle={() => toggleFolder(folder.id)}
					onContextMenu={(e) => openFolderContext(e, folder.id)}
					onRename={(name) => changeFolders({ action: "rename-folder", id: folder.id, name })}
					onRenameDone={() => setRenamingFolderId(null)}
				/>
				{folderOpen && creatingHere && (
					<NewFolderRow depth={depth + 1} compact={compactSessionList} onDone={() => setCreatingFolder(null)}
						onCreate={(name) => changeFolders({ action: "create-folder", name, parentId: folder.id })} />
				)}
				{folderOpen && renderTree(node.children, depth + 1)}
				<SidebarFolderRule depth={depth} edge="bottom" />
			</div>
		);
	});

	return (
		<aside
			ref={asideRef}
			// Chrome, not content (owner, 2026-12-03): nothing here selects.
			className={cn("sidebar-motion shrink-0 select-none overflow-hidden duration-200", open ? "w-72" : "w-0")}
			aria-hidden={!open}
		>
			<div className="flex h-full w-72 flex-col bg-(--lh-sidebar)">
				{/* LH wordmark — the owner's header; close toggle sits at the edge.
				    Merged chrome (2026-09-17): in Electron this band is the
				    window's drag surface and starts after the traffic lights
				    (.lh-lights-gutter); in the browser those classes are inert. */}
				<div className="lh-drag lh-lights-gutter flex items-center justify-between px-4 py-3">
					{/* The owner's mark (2026-09-17) replaces the "LH" text — still the
					    home link, still vertically centered by the band's items-center.
					    The 92px .lh-lights-gutter keeps it clear of the traffic lights
					    with the lights' own edge-inset as the gap. */}
					{/* Hover mirrors the ghost toggle buttons (owner ask, 2026-09-17):
					    same size-9 chip geometry, same hover:bg-accent treatment. */}
					<Hint
						// Kept (owner, subtlety round 2026-09-25) but to the RIGHT
						// of the logo, carrying its real shortcut: ⌘G jumps to
						// the graph view (keyboard-shortcuts routes it to "/",
						// the same destination as this logo).
						label={s.home}
						action="jump-graph"
						side="right"
					>
						<Link
							href="/"
							aria-label={s.home}
							className="lh-no-drag flex size-9 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-accent hover:text-accent-foreground dark:hover:bg-accent/50"
						>
							<LhMark className="size-6" />
						</Link>
					</Hint>
					<Hint label={s.closeSidebar} action="toggle-sidebar">
						<Button
							variant="ghost"
							size="icon"
							aria-label={s.closeSidebar}
							onClick={toggle}
							className="lh-no-drag"
						>
							<PanelLeftCloseIcon className="size-4" />
						</Button>
					</Hint>
				</div>

				{/* The project switcher: which project's sessions, graph and memory
				    topics the whole window shows. */}
				<ProjectSwitcher onDropSessions={(target, ids) => void moveSessions(ids, target)} />

				{/* Core doors always lead explicit plugin sidebar placements. */}
				<PluginSidebarActions>
					<button
						type="button"
						data-testid="new-session"
						title={s.teachingTitle}
						onClick={() => void newSession()}
						className="flex h-8 min-w-0 w-full items-center gap-2.5 rounded-lg px-3 text-sm font-medium text-foreground transition-colors hover:bg-accent"
					>
						<PlusIcon className="size-4 shrink-0" />
						<span className="min-w-0 truncate">{s.newTeaching}</span>
						<span className="sr-only">{s.newTeachingSr}</span>
					</button>
					<button
						type="button"
						data-testid="new-session-practice"
						title={s.practiceTitle}
						onClick={() => router.push("/chat/new?mode=practice")}
						className="flex h-8 min-w-0 w-full items-center gap-2.5 rounded-lg px-3 text-sm font-medium text-foreground transition-colors hover:bg-accent"
					>
						<DumbbellIcon className="size-4 shrink-0" />
						<span className="min-w-0 truncate">{s.newPractice}</span>
						<span className="sr-only">{s.newPracticeSr}</span>
					</button>
					{/* The mistakes book (finals-week plan #6). */}
					<button
						type="button"
						data-testid="open-mistakes"
						title={s.mistakesTitle}
						aria-current={pathname === "/mistakes" ? "page" : undefined}
						onClick={() => router.push("/mistakes")}
						className={`flex h-8 min-w-0 w-full items-center gap-2.5 rounded-lg px-3 text-sm font-medium text-foreground transition-colors hover:bg-accent ${pathname === "/mistakes" ? "bg-accent" : ""}`}
					>
						<BookXIcon className="size-4 shrink-0" />
						<span className="min-w-0 truncate">{s.mistakes}</span>
					</button>
				</PluginSidebarActions>

				<div className="mx-2 mt-1 mb-3 flex items-center gap-1">
					<Hint label={s.searchSessions} action="sessions-search" side="bottom">
					<span className="relative flex-1">
						<Input
							ref={searchRef}
							data-testid="session-search"
							value={query}
							onChange={(e) => {
								setQuery(e.target.value);
								// The list reorders under the query every keystroke —
								// a stale walk index would point at the wrong row.
								setKbdIndex(null);
							}}
							// THE SEARCH OWNS THE WALK (owner, 2026-10-10 — the
							// retired Alt+↑/↓/↵ cycle's successor): ↑/↓ cycle the
							// filtered rows (wrap), Enter opens the walked row —
							// or the FIRST match when nothing is walked (the
							// quick-open pattern) — then blurs (focus returns to
							// the app per the Enter law; the query stays for
							// re-searching). Esc leaves the search (owner,
							// keyboard wave): blur back to normal, and claim the
							// key so the window Esc chain (dictation / abort)
							// doesn't also fire.
							onKeyDown={(e) => {
								if (e.key === "Escape") {
									if (!interactions.isElementEligible(e.currentTarget)) return;
									interactions.claimEscape(e);
									e.stopPropagation();
									e.currentTarget.blur();
									return;
								}
								// Modified keys belong to the surface (⇧↵ etc.).
								if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
								const n = shown?.length ?? 0;
								if (n === 0) return;
								if (e.key === "ArrowDown" || e.key === "ArrowUp") {
									// The rows move, not the caret.
									e.preventDefault();
									const dir = e.key === "ArrowDown" ? 1 : -1;
									setKbdIndex((i) =>
										i === null || i >= n ? (dir === 1 ? 0 : n - 1) : (i + dir + n) % n,
										);
									return;
								}
								if (e.key === "Enter") {
									const target = shown![kbdIndex !== null && kbdIndex < n ? kbdIndex : 0];
									if (!target) return;
									e.preventDefault();
									openSession(target.id);
									setKbdIndex(null);
									e.currentTarget.blur();
								}
							}}
							placeholder={s.searchPlaceholder}
							aria-label={s.searchSessions}
							className="h-8 rounded-lg border-transparent bg-accent/60 pl-9 text-sm shadow-none placeholder:text-muted-foreground focus-visible:border-transparent focus-visible:bg-accent focus-visible:ring-0"
						/>
						<SearchIcon className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
					</span>
					</Hint>
					{organization && (
						<Hint label={s.addFolder} side="bottom">
							<button
								type="button"
								aria-label={s.addFolder}
								data-testid="sidebar-add-folder"
								onClick={() => setCreatingFolder({ parentId: null })}
								className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
							>
								<FolderPlusIcon className="size-4" />
							</button>
						</Hint>
					)}
				</div>

				{/* The three-way filter, HEADING THE LIST (owner round 8b,
				    2026-10-05 — moved below the search): it scopes what the
				    list shows, so it sits directly above it as a caption row;
				    search stays the top muscle-memory target. Order: Teaching /
				    Practice / All — the real modes first, "All" as the escape
				    hatch, mirroring the create-buttons above; Archived last (it
				    holds every archived session, which the others leave out).
				    The "Sessions" label went to make room (owner, 2026-12-06).
				    Persisted client-side. */}
				<div data-testid="session-kind-filter-band" className="mx-2 flex items-center gap-2 pb-1 pl-3">
				<div className="flex items-center gap-0.5" data-testid="session-kind-filter">
					{(["teach", "practice", "all", "archived"] as const).map((f) => (
						<button
							key={f}
							type="button"
							data-testid={`kind-filter-${f}`}
							onClick={() => setFilter(f)}
							className={cn(
								"rounded-md px-1.5 py-0.5 text-xs transition-colors",
								kindFilter === f
									? "font-medium text-foreground"
									: "text-muted-foreground hover:text-foreground",
							)}
						>
							{s.filter[f]}
						</button>
					))}
				</div>
				</div>

				{folderFailure && (
					<div role="alert" data-testid="sidebar-folder-error" className="mx-3 mt-2 flex items-start gap-2 text-xs text-error">
						<span className="min-w-0 flex-1">{folderFailure}</span>
						<button type="button" onClick={clearFolderFailure} className="shrink-0 text-muted-foreground hover:text-foreground">{s.dismiss}</button>
					</div>
				)}

				{moveFailure && (
					<div role="alert" data-testid="sidebar-move-error" className="mx-3 mt-2 flex items-start gap-2 text-xs text-error">
						<span className="min-w-0 flex-1">{moveFailure}</span>
						<button type="button" onClick={() => setMoveFailure(null)} className="shrink-0 text-muted-foreground hover:text-foreground">{s.dismiss}</button>
					</div>
				)}

				{moveNotice && (
					<div role="status" data-testid="sidebar-move-notice" className={cn("mx-3 mt-2 flex items-start gap-2 text-xs", moveNotice.skipped ? "text-error" : "text-muted-foreground")}>
						<span className="min-w-0 flex-1">{moveNotice.text}</span>
						<button type="button" onClick={() => setMoveNotice(null)} className="shrink-0 text-muted-foreground hover:text-foreground">{s.dismiss}</button>
					</div>
				)}

				{archiveFailure && (
					<div role="alert" data-testid="sidebar-archive-error" className="mx-3 mt-2 flex items-start gap-2 text-xs text-error">
						<span className="min-w-0 flex-1">{archiveFailure}</span>
						<button type="button" onClick={() => setArchiveFailure(null)} className="shrink-0 text-muted-foreground hover:text-foreground">{s.dismiss}</button>
					</div>
				)}

				{pinFailure && (
					<div role="alert" data-testid="sidebar-pin-error" className="mx-3 mt-2 flex items-start gap-2 text-xs text-error">
						<span className="min-w-0 flex-1">{pinFailure}</span>
						<button type="button" onClick={() => setPinFailure(null)} className="shrink-0 text-muted-foreground hover:text-foreground">{s.dismiss}</button>
					</div>
				)}

				{titleFailure && (
					<div role="alert" data-testid="sidebar-title-error" className="mx-3 mt-2 flex items-start gap-2 text-xs text-error">
						<span className="min-w-0 flex-1">{titleFailure}</span>
						<button type="button" onClick={() => setTitleFailure(null)} className="shrink-0 text-muted-foreground hover:text-foreground">{s.dismiss}</button>
					</div>
				)}

				{/* The bar overlays the rows (owner polish round): rules and
				    highlights run to the edge; it shows while scrolling/hovering. */}
				<OverlayScrollArea scrollRef={listRef} data-testid="session-list" className="flex flex-col" {...folderDrop.containerProps}>
					{(creatingFolder?.parentId === null || pinned.length > 0 || (rows !== null && rows.length > 0)) && (
						<div data-testid="session-rows">
							{pinned.length > 0 && (
								<div data-testid="sidebar-pinned" className={cn("pb-1", tree?.[0]?.type !== "folder" && "border-b border-border/60")}>
									<div className="px-5 pt-1 pb-1 text-xs text-muted-foreground">{s.pinned}</div>
									{pinned.map((c) => renderSession(c, 0, false))}
								</div>
							)}
							{creatingFolder?.parentId === null && (
								<NewFolderRow depth={0} compact={compactSessionList} onDone={() => setCreatingFolder(null)}
									onCreate={(name) => changeFolders({ action: "create-folder", name, parentId: null })} />
							)}
							{renderTree(tree ?? [], 0)}
						</div>
					)}
					{rows === null ? (
						<div className="px-4 py-4 text-xs text-muted-foreground">{s.loading}</div>
					) : rows.length === 0 && pinned.length === 0 && (
						<div className="px-4 py-4 text-xs text-muted-foreground">
							{query.trim() ? s.noMatch : s.noSessions}
						</div>
					)}
					{/* Empty space below the list: drop here to move out of all folders. */}
					{organization && (
						<div data-testid="sidebar-root-drop" aria-label={s.moveOutsideFolders} data-drop-active={folderDrop.dropTarget === null}
							className={cn("min-h-16 flex-1 transition-colors", folderDrop.dropTarget === null && "bg-accent/30")}
							{...folderDrop.dropProps(null)} />
					)}
				</OverlayScrollArea>

					{/* Background agents (owner, sidebar round): the section is
					    ALWAYS here — empty means empty (the header sits alone); it
					    populates and grows when processes run. The session list is
					    flex-1, so this pins to the bottom. Sidebar closed = the
					    learner opted out (no ambient signal, user decision). */}
					<ActivitySection />

					{/* The account row (owner 2026-12-06, after Claude's): avatar,
					    name and plan; its menu holds Settings (also mod+, in the
					    keyboard registry), Usage, Language, Edit profile, Shortcuts. */}
					<AccountMenu />
				</div>

				{/* The right-click menus (components/context-menu.tsx; the Claude-style
				    redesign, owner 2026-12-11). Several rows selected: the batch
				    menu — the moves, then Archive (no batch rename/delete; the
				    Archived tab unarchives, the other tabs archive). */}
				{ctxChatId !== null && ctxBatch && (
					<ContextMenu testid="session-context-menu" point={ctxPoint} anchorRef={ctxAnchorRef} onClose={() => setCtxChatId(null)}>
						{organization && (
							<MoveToFolderSubmenu
								organization={organization}
								current={undefined}
								testid="ctx-batch-move-folder"
								label={s.batchMoveToFolder(selected.size)}
								onMove={(folderId) => {
									const ids = selectedInOrder(shownIds, selected);
									setSelected(NO_SELECTION);
									moveToFolder("source", ids, folderId);
								}}
							/>
						)}
						<MoveToProjectSubmenu
							projects={projects}
							sessionProjectId={projectId}
							label={s.batchMove(selected.size)}
							onMove={(target) => void moveSessions(selectedInOrder(shownIds, selected), target)}
						/>
						{((organization && folderChoices(organization).length > 0) || moveTargets(projects, projectId).length > 0) && <ContextMenuSeparator />}
						<ContextMenuItem
							testid="ctx-batch-archive"
							label={kindFilter === "archived" ? s.batchUnarchive(selected.size) : s.batchArchive(selected.size)}
							shortcut="A"
							onSelect={() => {
								const ids = selectedInOrder(shownIds, selected);
								setSelected(NO_SELECTION);
								void archiveSessions(ids, kindFilter !== "archived");
							}}
						/>
					</ContextMenu>
				)}
				{/* One session: Pin / Mark as unread / Rename / Regenerate title /
				    Export, then the moves, then Archive / Delete (the destructive
				    action stays last — the danger-fence law), and below a rule the
				    extraction coverage block (the numbers + the manual Extract;
				    fetched on menu open, renders nothing on a failed read). */}
				{ctxChatId !== null && !ctxBatch && (() => {
					const chat = chats?.find((c) => c.id === ctxChatId);
					if (!chat) return null;
					const chatId = chat.id;
					const isPinned = chat.pinnedAt !== undefined;
					const isArchived = chat.archivedAt !== undefined;
					const unread = isUnread(chat, seen, openSessionId, manualUnread);
					const canMove = (organization !== undefined && folderChoices(organization).length > 0) || moveTargets(projects, projectId).length > 0;
					return (
						<ContextMenu testid="session-context-menu" point={ctxPoint} anchorRef={ctxAnchorRef} onClose={() => setCtxChatId(null)}>
							<ContextMenuItem testid="ctx-pin" label={isPinned ? s.unpin : s.pin} shortcut="P" onSelect={() => void pinSession(chatId, !isPinned)} />
							<ContextMenuItem testid="ctx-unread" label={unread ? s.markRead : s.markUnread} shortcut="U" onSelect={() => markSessionUnread(chat, !unread)} />
							<ContextMenuItem testid="ctx-rename" label={s.rename} shortcut="R" onSelect={() => setRenamingId(chatId)} />
							<ContextMenuItem testid="ctx-regenerate-title" label={s.regenerateTitle} shortcut="T" onSelect={() => void regenerateSessionTitle(chatId)} />
							{/* Export as Markdown (owner, release polish 2026-10-06): a
							    same-origin anchor download; the route's
							    Content-Disposition names the file. */}
							<ContextMenuItem
								testid="ctx-export-md"
								label={s.exportMarkdown}
								shortcut="E"
								onSelect={() => {
									const a = document.createElement("a");
									a.href = `/api/chats/${chatId}/markdown`;
									a.download = ""; // the route's filename wins
									document.body.appendChild(a);
									a.click();
									a.remove();
								}}
							/>
							{canMove && <ContextMenuSeparator />}
							{organization && (
								<MoveToFolderSubmenu
									organization={organization}
									current={placedFolder(chatId) !== null && organization.folders.some((f) => f.id === placedFolder(chatId)) ? placedFolder(chatId) : null}
									testid="ctx-move-folder"
									onMove={(folderId) => moveToFolder("source", [chatId], folderId)}
								/>
							)}
							<MoveToProjectSubmenu projects={projects} sessionProjectId={projectId} onMove={(target) => void moveSession(chatId, target)} />
							<ContextMenuSeparator />
							<ContextMenuItem testid="ctx-archive" label={isArchived ? s.unarchive : s.archive} shortcut="A" onSelect={() => void archiveSessions([chatId], !isArchived)} />
							<ContextMenuItem testid="ctx-delete" label={s.deleteEllipsis} shortcut={deleteKeyLabel()} destructive onSelect={() => setDeleting(chat)} />
							<ContextMenuSeparator />
							<CoverageMenuBlock chatId={chatId} />
						</ContextMenu>
					);
				})()}

				{/* The folder menu: Rename, New subfolder, Move to folder, then
				    Delete (the folder, its subfolders and every session inside,
				    after the delete dialog). */}
				{ctxFolderId !== null && (() => {
					const folderId = ctxFolderId;
					const folder = organization?.folders.find((f) => f.id === folderId);
					return (
						<ContextMenu testid="folder-context-menu" point={ctxPoint} anchorRef={folderAnchorRef} onClose={() => setCtxFolderId(null)}>
							<ContextMenuItem testid="folder-ctx-rename" label={s.rename} shortcut="R" onSelect={() => setRenamingFolderId(folderId)} />
							<ContextMenuItem
								testid="folder-ctx-new-subfolder"
								label={s.newSubfolder}
								shortcut="N"
								onSelect={() => {
									if (searching) setSearchFolds((previous) => ({ query, ids: new Set([...(previous.query === query ? previous.ids : [])].filter((f) => f !== folderId)) }));
									else setFolderOpen(folderId, true);
									setCreatingFolder({ parentId: folderId });
								}}
							/>
							{organization && folder && (
								<MoveToFolderSubmenu
									organization={organization}
									current={folder.parentId !== null && organization.folders.some((f) => f.id === folder.parentId) ? folder.parentId : null}
									excludeSubtree={folderId}
									testid="folder-ctx-move"
									onMove={(parentId) => moveToFolder("folder", [folderId], parentId)}
								/>
							)}
							<ContextMenuSeparator />
							<ContextMenuItem testid="folder-ctx-delete" label={s.delete} shortcut={deleteKeyLabel()} destructive onSelect={() => deleteFolder(folderId)} />
						</ContextMenu>
					);
				})()}

				{/* The two-option delete dialog (wave 6) — portaled to body
				    by the component itself, lives here for state locality. */}
				<DeleteSessionDialog
					chat={deleting}
					onClose={() => setDeleting(null)}
					onDeleted={onDeleted}
				/>
				<DeleteFolderDialog
					folder={deletingFolder}
					onClose={() => setDeletingFolder(null)}
					onStale={(message) => {
						setDeletingFolder(null);
						reportFolderFailure(message);
					}}
					onDeleted={onFolderDeleted}
				/>
			</aside>
	);
}

/** The app frame: sidebar inline + content. Rendered once in the root layout. */
export function AppShell({ children }: { children: React.ReactNode }) {
	const [contentRoot, setContentRoot] = useState<HTMLElement | null>(null);
	const pathname = usePathname();
	return (
		<HostRouteLifetimeProvider pathname={pathname}>
		<HostContentRootContext.Provider value={contentRoot}>
			<InteractionLayersProvider><SettingsDialogProvider>
				<SessionsSidebar />
				<FilePathDropZone className="relative isolate min-w-0 flex-1" onContentRoot={setContentRoot}>{children}</FilePathDropZone>
				{/* The single document-level keydown listener (keyboard wave A) —
				    after the content in the tree, but it's window-level so order only
				    matters for the events it dispatches, never for DOM priority. */}
				<KeyboardShortcuts />
				<PluginWidgets />
				<StartupMessage />
			</SettingsDialogProvider></InteractionLayersProvider>
		</HostContentRootContext.Provider>
		</HostRouteLifetimeProvider>
	);
}
