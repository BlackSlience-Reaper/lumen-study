"use client";

import { DEFAULT_SESSION_MODE, SESSION_MODE_LABEL, SESSION_MODE_PLACEHOLDER, type SessionMode } from "@/components/session-modes";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { SurfaceRegion, usePageSurfaceBoundary, useSurfaceChromeStyle } from "./plugin-surfaces";
import { Composer } from "@/components/composer";
import { DictationBar, joinDictation, useDictation } from "@/components/dictation";
import { useFieldCycle } from "@/components/field-cycle";
import { useOptionalInteractionLayers } from "./interaction-layers";
import { isInteractionScopeEligible } from "./plugin-input-focus";
import { SidebarToggle } from "@/components/sidebar";
import { SetupDialog } from "@/components/setup-dialog";
import { useModelSetup, selectedModelUnavailable, openModelPicker, ZeroKeysPill } from "@/components/setup-cta";
import { ModelControl } from "@/components/model-picker";
import { ProjectSwitcher } from "@/components/project-switcher";
import { MenuShell } from "@/components/menu-shell";
import { LhMark } from "@/components/lh-mark";
import { useInteractionLayers } from "@/components/interaction-layers";
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import { ChainTableOverlay } from "@/components/chain-table.tsx";
import { ComposerActions, NodePickerControl } from "@/components/composer-actions";
import { OPENING_PROMPT_FAILURE } from "@/components/opening-prompt";
import { SessionStarter } from "@/components/start-session";
import { useDraftImages } from "@/components/draft-images";
import type { DraftImage } from "@/components/pasted-images";
import type { ImageContent } from "@earendil-works/pi-ai";
import { useProject } from "@/components/project-context";
import { ComposerLock, SetupLock, useIntakeLock, useQuickCheck } from "@/components/intake-lock";
import { projectFetch } from "@/components/project-fetch";
import type { ChatSettings, GraphSnapshot, IntakeLockState } from "@/src/core";

/** The draft's pick set (owner round 10): the SAME shape the home pick
 *  bar lifts — resolved nodes as the learner SAW them at pick time. */
export type DraftPick = { id: string; name: string; statement: string };

/**
 * The sessionless draft view at /chat/new (owner, 2026-09-13): "+ New
 * session" opens THIS, never a created record — a session comes to exist
 * only when the learner sends the first message, and that message becomes
 * the session's interim title, which a model-written one replaces after the
 * first turn (the exact create-then-redirect contract the home
 * composer established). Visually identical to a fresh chat: same header
 * (title + probe chip), the same empty state, the same composer blob +
 * stats dock. The draft's model control binds the strong slot (the
 * new-session default); the created session is stamped from it
 * server-side (per-session models, owner 2026-09-28).
 */

const DOCK = "mx-auto w-full max-w-[46rem] px-4";

/** The greeting over the empty draft (Claude-style start screen): the
 *  learner's name from the identity check when it is known. */
export function draftGreeting(mode: SessionMode, name?: string): string {
	if (mode === "intake") return name ? `Let's get to know you, ${name}.` : "Let's get to know you.";
	const verb = mode === "practice" ? "practice" : mode === "ask" ? "figure out" : "learn";
	return name ? `What shall we ${verb}, ${name}?` : `What shall we ${verb}?`;
}

/** The modes the draft's mode menu offers (intake keeps its own entry). */
const MENU_MODES = ["auto", "teach", "practice", "ask"] as const satisfies readonly SessionMode[];
const MENU_MODE_HINT: Record<(typeof MENU_MODES)[number], string> = {
	auto: "The agent picks teaching, practice or a direct answer as it goes.",
	teach: "The teacher opens by probing what you already know.",
	practice: "Practice nodes from your graph, a topic, or your own problem.",
	ask: "Ask a question directly, with images, text or PDFs.",
};

/** Where Claude shows its permission mode: the draft's Teach / Practice
 *  menu, a quiet text button that opens a two-row menu. */
function ModeMenu({ mode, onChange }: { mode: SessionMode; onChange: (mode: SessionMode) => void }) {
	const [open, setOpen] = useState(false);
	const anchorRef = useRef<HTMLButtonElement>(null);
	const interactions = useInteractionLayers();
	useEffect(() => {
		if (!open) return;
		const onPointerDown = (e: PointerEvent) => {
			if (!interactions.isElementEligible(document.querySelector<HTMLElement>('[data-testid="draft-mode-menu"]'))) return;
			const target = e.target as Node;
			if (target instanceof Element && target.closest("[data-lh-menu]")) return;
			if (anchorRef.current?.contains(target)) return;
			setOpen(false);
		};
		document.addEventListener("pointerdown", onPointerDown);
		return () => document.removeEventListener("pointerdown", onPointerDown);
	}, [open, interactions]);
	return (
		<>
			<button
				ref={anchorRef}
				type="button"
				data-testid="draft-mode"
				aria-haspopup="menu"
				aria-expanded={open}
				onClick={() => setOpen((o) => !o)}
				className="flex items-center gap-1 rounded-md px-2 py-1 font-ui text-sm text-foreground transition-colors hover:bg-accent"
			>
				{SESSION_MODE_LABEL[mode]}
				<ChevronDownIcon aria-hidden="true" className="size-3.5 text-muted-foreground" />
			</button>
			{open && (
				<MenuShell onClose={() => { setOpen(false); return "closed"; }} anchorRef={anchorRef} testid="draft-mode-menu" preferredSide="down" align="right"
					menuClass="flex w-72 flex-col gap-0.5 select-none rounded-xl border bg-card p-1.5 text-sm shadow-xl">
					{MENU_MODES.map((m) => (
						<button key={m} type="button" role="menuitemradio" aria-checked={m === mode} data-testid={`draft-mode-${m}`}
							onClick={() => { setOpen(false); if (m !== mode) onChange(m); }}
							className="flex items-start gap-2 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-accent">
							<span className="min-w-0 flex-1">
								<span className="block text-foreground">{SESSION_MODE_LABEL[m]}</span>
								<span className="mt-0.5 block text-xs text-muted-foreground">{MENU_MODE_HINT[m]}</span>
							</span>
							<CheckIcon aria-hidden="true" className={`mt-0.5 size-4 shrink-0 text-foreground ${m === mode ? "opacity-100" : "opacity-0"}`} />
						</button>
					))}
				</MenuShell>
			)}
		</>
	);
}

/**
 * Create, safely hand over the full opening text, then return a short
 * /chat/<id> target. Storage/creation failures leave the caller's draft
 * intact. A per-composer starter reuses an already-created session on an
 * unchanged retry. The server stamps settings at birth; no settings PUT.
 */
export async function startDraftSession(
	text: string,
	fetchLike: typeof fetch,
	mode?: "practice" | "intake" | "ask" | "auto",
	picks?: readonly DraftPick[],
	starter = new SessionStarter(),
	settingsIdentity?: string,
	projectId?: string,
	images: readonly DraftImage[] = [],
): Promise<string | null> {
	const t = text.trim();
	if (!t && images.length === 0) return null;
	// THE PICKS RIDE THE CREATE (owner round 10): a practice draft seeded
	// from the pick bar creates its session WITH the graph context — the
	// same contract as the home screen's practice send (the marker with
	// [id] name: statement lines, target validation's truth set).
	const project = projectId === undefined ? {} : { projectId };
	return starter.start(
		mode === "practice"
			? { title: t, ...project, kind: "practice", ...(picks && picks.length > 0 ? { graphContext: { propositions: picks } } : {}) }
			: mode === "auto" ? { title: t, ...project, kind: mode, ...(picks && picks.length > 0 ? { graphContext: { propositions: picks } } : {}) }
				: mode === "intake" || mode === "ask" ? { title: t, ...project, kind: mode } : { title: t, ...project },
		fetchLike,
		settingsIdentity,
		images,
	);
}

/** The pure shell (no router) — the render-test seam: the draft view's
 *  visible surface, assembled from the same pieces a fresh chat shows. */
/* FINISH-FIRST SEND + RUN-END FOCUS live in the shell (it owns the
 * dictation instance); the truth of the text stays in the parent, whose
 * send reads a REF mirror — see NewSession below. */
export function DraftShell({
	busy,
	text,
	onChange,
	onSend,
	startError = false,
	setupCta,
	mode = DEFAULT_SESSION_MODE,
	onModeChange,
	profileName,
	picks = [],
	onOpenPicker,
	onClearPicks,
	overlay,
	lock,
	composerLock,
	images,
	onPasteImages,
	onRemoveImage,
}: {
	busy: boolean;
	text: string;
	onChange: (v: string) => void;
	onSend: () => void;
	/** Images pasted into the draft: the opening message carries them. */
	images?: readonly DraftImage[];
	onPasteImages?: (images: ImageContent[]) => void;
	onRemoveImage?: (id: string) => void;
	startError?: boolean;
	/** The practice draft (owner, 2026-10-04): ?mode=practice — the
	 *  created session carries kind:"practice" and the copy changes
	 *  (the practice agent opens; no probing). */
	mode?: SessionMode;
	/** The Teach / Practice menu's switch; absent hides the menu. */
	onModeChange?: (mode: SessionMode) => void;
	/** The learner's display name (settings profile.name) for the greeting. */
	profileName?: string;
	/** The first-run CTA (fix wave chunk B): the same "Set up your models"
	 *  affordance home carries, rendered above the draft shell — passed by
	 *  NewSession, which owns the configured state and the SetupDialog. */
	setupCta?: ReactNode;
	/** THE PICK BAR (owner round 10): the SAME pill the home screen
	 *  carries above its composer — dashed "Pick nodes" when empty,
	 *  count + Clear when picked. The draft screen has
	 *  no graph behind it, so the picker opens the standalone chain-table
	 *  overlay over fetched snapshot data (owned by NewSession). */
	picks?: DraftPick[];
	onOpenPicker?: () => void;
	onClearPicks?: () => void;
	/** THE PICKER SLOT (owner round 10b): the chain-table overlay hosts
	 *  INSIDE the content column's relative container — the same law as
	 *  the graph view (the overlay fills its column, never the sidebar).
	 *  Passed as a node so the pick state stays in NewSession. */
	overlay?: ReactNode;
	/** THE SETUP CARD (components/intake-lock.tsx): rendered last in the
	 *  shell's root, so it covers the whole draft — header included. */
	lock?: ReactNode;
	/** THE COMPOSER LOCK: the composer and its stats row become the
	 *  "Verification Required" button while `locked`. */
	composerLock?: { locked: boolean; onVerify: () => void };
}) {
	const controller = useOptionalInteractionLayers();
	const pathname = usePathname();
	const bodyRef = useRef<HTMLDivElement>(null);
	const surfaceTarget = usePageSurfaceBoundary({ active: pathname === "/chat/new", viewKey: "/chat/new", bodyRef });
	const chromeStyle = useSurfaceChromeStyle(surfaceTarget);
	// Voice dictation (STT wave, 2026-09-17): finals append at the end of the
	// draft text (via the parent's onChange — the truth lives there); the
	// strip lives in the stats bar's middle slot.
	// Tab navigates INTO the composer (owner, keyboard round 2026-10-06):
	// the only text field on this surface — the cycle's whole chain.
	const cycleComposer = useCallback((): readonly HTMLElement[] =>
		Array.from(document.querySelectorAll<HTMLElement>('[data-testid="composer"] [data-file-path-input]')),
		[]);
	useFieldCycle(cycleComposer);
	const dictation = useDictation({
		append: (t) => onChange(joinDictation(text, t)),
	});
	// A LIVE dictation keeps the composer sendable ("nothing gets lost"
	// round, owner 2026-10-01): the spoken text is deferred in the run's
	// buffer — Enter must reach the finish-first send, not be gated out by
	// an empty textarea. Nothing said → the send no-ops.
	const canSend = text.trim().length > 0 || dictation.active || (images?.length ?? 0) > 0;
	/* FINISH DICTATION FIRST (owner, 2026-10-01): stop the run, let the
	 * last finals land through onChange, THEN call the parent's send —
	 * which reads its REF mirror, so the post-await timing of React's
	 * re-render cannot eat the dictated tail. */
	const handleSend = () => {
		if (dictation.active) {
			void dictation.finish().then(onSend);
			return;
		}
		onSend();
	};
	/* Run end focuses the composer (owner, 2026-10-01): the hands are on
	 * the keyboard from the stop — falling edge of `active` only. */
	const composerInputRef = useRef<HTMLDivElement>(null);
	const dictationWasActiveRef = useRef(false);
	useEffect(() => {
		if (dictation.active) {
			dictationWasActiveRef.current = true;
		} else if (dictationWasActiveRef.current) {
			dictationWasActiveRef.current = false;
			if (isInteractionScopeEligible(composerInputRef.current, controller)) composerInputRef.current!.focus();
		}
	}, [dictation.active, controller]);
	return (
		/* CHROME-LESS CREATION SURFACE (owner round 11, 2026-10-05): the
		 * drafts join home's register — no TopBar, no title (the serif title
		 * always names a session; a draft has none). Home's proven pattern
		 * verbatim: a drag mask first in the DOM, a floating reopen toggle
		 * (the only pointer-events-auto spot), the empty state carrying the
		 * orientation. The chain picker then owns the column top exactly
		 * like the graph view's — no stacked bars. */
		<div className="relative flex h-dvh">
			{/* Window-drag strip — deliberately FIRST in the DOM (the mask
			    law: no-drag subtraction resolves by DOM order, so every
			    carved control later in the tree subtracts correctly). */}
			<div className="lh-drag absolute inset-x-0 top-0 h-13" aria-hidden="true" />
			<div className="flex min-w-0 flex-1 flex-col">
				<div ref={bodyRef} className="relative flex min-h-0 flex-1">
					{/* THE CENTERED START (Claude UI wave, 2026-12-05): an empty
					    draft shows the greeting and the composer together, a little
					    above the middle of the column, like Claude's start screen.
					    The first send opens the session, whose dock sits at the
					    bottom. The pointer-events pattern (953b22b): the wrapper is
					    pointer-events-none so nothing here blocks the overlay area;
					    the composer and the stats row re-enable it themselves. */}
					<div className="pointer-events-none flex w-full flex-col justify-center pb-[12vh]">
							<div className={`${DOCK} mb-8 flex items-center justify-center gap-3`}>
								<LhMark className="size-9 shrink-0" />
								<h1 data-testid="draft-greeting" className="min-w-0 font-title text-4xl tracking-tight text-foreground">
									{draftGreeting(mode, profileName)}
								</h1>
							</div>
							<div>
								<div className={DOCK}>
									<ComposerActions
										picker={(picks.length > 0 || mode === "practice") && (
											<NodePickerControl count={picks.length} onOpen={onOpenPicker} onClear={onClearPicks} />
										)}
										setup={setupCta}
									/>
									{startError && <p role="alert" className="pointer-events-auto mb-2 text-sm text-destructive">{OPENING_PROMPT_FAILURE}</p>}
									<ComposerLock locked={!!composerLock?.locked} onVerify={() => composerLock?.onVerify()}>
									{/* THE CLAUDE-STYLE BOX (2026-12-06): text on top, + and the
									    mic inside the box, the send button only once there is
									    something to send. */}
									<div data-attachment-composer="" className="pointer-events-auto overflow-hidden rounded-[1.25rem] border border-(--lh-composer-edge) bg-(--lh-composer) shadow-sm">
										<Composer
											layout="stacked"
											toolbarEnd={<DictationBar dictation={dictation} compact />}
											busy={busy}
											value={text}
											onChange={onChange}
											onSend={handleSend}
											onStop={() => {}}
											canSend={canSend}
											inputRef={composerInputRef}
											autoFocus
											onEscape={dictation.active ? dictation.cancel : undefined}
											// The opening question, same as the graph view's new-session
											// input (owner refinement round, 2026-09-24) — no lesson has
											// started yet, so the composer must not read like one is in
											// flight.
											placeholder={SESSION_MODE_PLACEHOLDER[mode]}
											images={images}
											onPasteImages={onPasteImages}
											onRemoveImage={onRemoveImage}
										/>
									</div>
									{/* Under the box, Claude's row: the project on the left; the
									    model and the Teach / Practice menu on the right. */}
									<div data-testid="draft-controls" className="pointer-events-auto flex items-center justify-between gap-3 px-1 pt-2">
										<ProjectSwitcher variant="inline" />
										<div className="flex shrink-0 items-center gap-1">
											<ModelControl plain />
											{onModeChange && mode !== "intake" && <ModeMenu mode={mode} onChange={onModeChange} />}
										</div>
									</div>
									</ComposerLock>
								</div>
							</div>
						</div>
					<SurfaceRegion target={surfaceTarget}>
						<div className="contents pointer-events-auto">{overlay}</div>
					</SurfaceRegion>
				</div>
			</div>
			{/* The floating reopen toggle — pointer-events-none except the
			    toggle itself (home's pattern), painted AFTER the overlay's
			    column so nothing of it blocks the canvas area. */}
			<header style={chromeStyle} className="pointer-events-none absolute inset-x-0 top-0 flex items-center gap-2 px-3 py-2">
				<div className="pointer-events-auto">
					<SidebarToggle />
				</div>
			</header>
			{lock}
		</div>
	);
}

export function NewSession({ initialConfigured, mode: initialMode = DEFAULT_SESSION_MODE, intakeLock, profileName }: {
	initialConfigured: boolean;
	mode?: SessionMode;
	/** The learner's display name (settings profile.name), for the greeting. */
	profileName?: string;
	/** The intake lock's server-rendered state; absent on the intake draft,
	 *  which is never locked. */
	intakeLock?: IntakeLockState;
}) {
	const router = useRouter();
	// THE MODE MENU: Teach / Practice switch in place; the URL follows
	// (?mode=practice) so a reload keeps the pick. A navigation that brings
	// another ?mode= (the sidebar, a shortcut) wins.
	const [mode, setMode] = useState<SessionMode>(initialMode);
	useEffect(() => { setMode(initialMode); }, [initialMode]);
	const changeMode = useCallback((next: SessionMode) => {
		setMode(next);
		window.history.replaceState(null, "", next === DEFAULT_SESSION_MODE ? "/chat/new" : `/chat/new?mode=${next}`);
	}, []);
	// THE INTAKE LOCK: on the Teaching and Practice drafts a send opens the
	// quick identity check; once closed, the composer is locked.
	const lock = useIntakeLock(intakeLock);
	// The draft rides along to the verification flow and back (arrow bodies
	// run after render, once the draft state below exists).
	const quickCheck = useQuickCheck(lock, undefined, { read: () => textRef.current, restore: (v) => applyText(v) });
	const locked = lock.locked;
	const openCheck = quickCheck.openCheck;
	const [text, setText] = useState("");
	/* The draft MIRROR ("nothing gets lost" round, 2026-10-01): the shell's
	 * finish-first send calls THIS send after the dictation flush — which
	 * landed via setState and may not have re-rendered yet. The send reads
	 * the mirror; every write keeps it current. */
	const textRef = useRef("");
	const applyText = (v: string) => {
		textRef.current = v;
		setText(v);
	};
	const draftImages = useDraftImages();
	const [busy, setBusy] = useState(false);
	const startingRef = useRef(false);
	const starterRef = useRef(new SessionStarter());
	const [startError, setStartError] = useState(false);
	// THE PICK BAR (owner round 10): the draft's lifted pick set + the
	// snapshot the standalone chain-table picker reads. Lazy — the graph
	// is fetched on FIRST open only, then reused.
	// The draft's project: where the first send creates the session, and
	// whose graph the pick bar reads.
	const { current: projectId } = useProject();
	const [picks, setPicks] = useState<DraftPick[]>([]);
	const picksRef = useRef<DraftPick[]>([]);
	const applyPicks = (next: DraftPick[]) => {
		picksRef.current = next;
		setPicks(next);
	};
	const [pickerOpen, setPickerOpen] = useState(false);
	const [snapshot, setSnapshot] = useState<GraphSnapshot | null>(null);
	// Another project: its graph, not the old one's picks and snapshot.
	const shownProject = useRef(projectId);
	useEffect(() => {
		if (shownProject.current === projectId) return;
		shownProject.current = projectId;
		picksRef.current = [];
		setPicks([]);
		setSnapshot(null);
		setPickerOpen(false);
	}, [projectId]);
	const openPicker = () => {
		if (snapshot) {
			setPickerOpen(true);
			return;
		}
		void projectFetch(projectId, "/api/graph")
			.then((r) => r.json() as Promise<GraphSnapshot>)
			.then((snap) => {
				setSnapshot(snap);
				setPickerOpen(true);
			})
			.catch(() => {
				/* an unreachable graph leaves the draft usable — pickless */
			});
	};

	// First-run gate (model-slots wave, owner 2026-09-20): the send
	// INTERCEPTS into the setup flow while unconfigured — no defaults for
	// 33 providers, chats cannot start. The draft stays in the textarea;
	// Save stores the slots and never sends (owner ruling 2026-10-09) —
	// the learner sends the draft themselves.
	const { catalog, configured, zeroKeys } = useModelSetup(initialConfigured);
	const [setupOpen, setSetupOpen] = useState(false);

	const send = useCallback(() => {
		const draft = textRef.current.trim();
		const images = draftImages.read();
		if ((!draft && images.length === 0) || startingRef.current) return;
		if (!configured) {
			setSetupOpen(true);
			return;
		}
		// The pre-send KEY guards (owner interlude, no-orphan-chats): guard
		// BEFORE startDraftSession creates the record — a refused first
		// send would otherwise leave an orphan error-shell chat in the
		// sidebar. Zero providers opens connection setup; an unavailable
		// selection with another provider opens the ordinary Strong picker.
		// The server's admission gate remains the belt.
		if (zeroKeys) {
			setSetupOpen(true);
			return;
		}
		// The intake lock: the quick identity check instead (the draft stays).
		if (locked) {
			openCheck();
			return;
		}
		const strong = catalog?.slots.strong?.model;
		if (selectedModelUnavailable(catalog, strong ? `${strong.provider}:${strong.id}` : undefined)) {
			openModelPicker();
			return; // The learner replaces it explicitly, then sends again.
		}
		startingRef.current = true;
		setBusy(true);
		setStartError(false);
		void startDraftSession(draft, fetch, mode === "teach" ? undefined : mode, mode === "practice" || mode === "auto" ? picksRef.current : undefined,
			starterRef.current, JSON.stringify(catalog?.slots.strong), projectId, images)
			.then((target) => {
				if (target) router.push(target);
				else { startingRef.current = false; setBusy(false); }
			})
			.catch(() => {
				startingRef.current = false;
				setBusy(false);
				setStartError(true);
			});
	}, [router, configured, zeroKeys, catalog, mode, projectId, draftImages.read, locked, openCheck]);

	return (
		<>
			<DraftShell
				busy={busy}
				startError={startError}
				text={text}
				onChange={applyText}
				onSend={send}
				images={draftImages.images}
				onPasteImages={draftImages.add}
				onRemoveImage={draftImages.remove}
				mode={mode}
				onModeChange={changeMode}
				profileName={profileName}
				lock={<SetupLock initialConfigured={initialConfigured} onOpenSetup={() => setSetupOpen(true)} />}
				composerLock={{ locked: quickCheck.composerLocked, onVerify: openCheck }}
				picks={picks}
				onOpenPicker={openPicker}
				onClearPicks={() => applyPicks([])}
				overlay={
					// THE PICKER (owner round 10b): hosted INSIDE the content
					// column — absolute inset-0 resolves to the column's relative
					// container, the same confinement the graph view gives it;
					// never over the sidebar or the traffic lights.
					<ChainTableOverlay
						open={pickerOpen}
						nodes={snapshot?.propositions ?? []}
						chains={snapshot?.chains ?? []}
						sessions={snapshot?.sessions ?? {}}
						fileSources={snapshot?.fileSources ?? {}}
						onClose={() => setPickerOpen(false)}
						selectMode
						controlledSelection={new Set(picks.map((p) => p.id))}
						onSelectionChange={(ids) => {
							const byId = new Map((snapshot?.propositions ?? []).map((n) => [n.id, n]));
							const next: DraftPick[] = [];
							for (const id of ids) {
								const n = byId.get(id);
								if (n) next.push({ id: n.id, name: n.name, statement: n.statement });
							}
							applyPicks(next);
						}}
					/>
				}
				setupCta={
					zeroKeys ? (
						<ZeroKeysPill inline onOpen={() => setSetupOpen(true)} />
					) : (
						!configured && (
							<button
								type="button"
								data-testid="setup-cta"
								onClick={() => setSetupOpen(true)}
								className="rounded-sm border border-border bg-card px-3 py-1.5 font-ui text-xs text-foreground transition-colors hover:border-muted-foreground/50 hover:bg-accent cursor-pointer"
							>
								Set up your models
							</button>
						)
					)
				}
			/>
			{/* First-run setup: the send interception's landing surface — stage
			    1 is the self-contained first-key screen (zero-keys wave). */}
			<SetupDialog
				open={setupOpen}
				onClose={() => setSetupOpen(false)}
				onDone={() => {
					setSetupOpen(false);
					// Save only saves (owner ruling 2026-10-09): the draft
					// waits in the composer; the learner sends it.
				}}
				/>
			{quickCheck.dialog}
		</>
	);
}