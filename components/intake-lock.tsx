"use client";

/**
 * FIRST-RUN ONBOARDING: three surfaces. The setup card is a friendly welcome
 * in the app's own look; the quick identity check that follows is the
 * surprise, modelled on an identity-verification check (an ivory card, a
 * line-drawn illustration, a white "You'll need" panel, a black button).
 *
 *   1. THE SETUP CARD (SetupLock): while no model provider is connected or
 *      the three model slots are not all saved, home, every draft and every
 *      session show this card over their main area — whatever the memory
 *      settings. Two steps, each opening the SetupDialog (which stages
 *      itself: provider first, then models). It cannot be dismissed (no
 *      close button, Escape is taken and does nothing); the sidebar stays
 *      usable and the page underneath is inert.
 *
 *   2. THE QUICK IDENTITY CHECK (QuickCheckDialog): set up, but the intake
 *      lock holds (server/memory.ts intakeLockState: memory on and empty).
 *      Teaching and practice surfaces stay usable until the learner tries to
 *      send; the send opens this card instead (the draft stays in the
 *      composer). Start opens the full-window verification flow (/verify,
 *      components/verify), Continue resumes its unsaved run; the page's
 *      composer draft is kept in sessionStorage and put back on return. It
 *      can be closed. Light or dark with the app theme (owner 2026-12-06).
 *
 *   3. THE COMPOSER LOCK (ComposerLock): once the check has been closed,
 *      or the verification flow left with its ✕ (owner 2026-12-12)
 *      (memory.intakeCheckDismissed, stored server-side so it survives a
 *      restart), every locked surface hides its whole composer — model
 *      picker included — and shows an "Identity verification required" card in
 *      its place that reopens the check. It lifts when an intake saves to
 *      memory.
 *
 * The server refuses teach/practice requests with a 403 (code
 * intake_required) while the intake lock holds, whatever the client shows.
 */

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { useRouter } from "next/navigation";
import { CheckIcon, FileTextIcon, LockIcon, SparklesIcon, TargetIcon, UserRoundIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { HostDialog } from "@/components/host-dialog";
import { SidebarToggle } from "@/components/sidebar";
import { useNotifyHub } from "@/components/server-events";
import { notifySettingsSaved, useSettingsSaved } from "@/components/settings-signal";
import { useModelSetup } from "@/components/setup-cta";
import { useInteractionLayer, useOptionalInteractionLayers } from "@/components/interaction-layers";
import { verifyHref } from "@/components/verify/verify-paths";
import { useSystemLocale, verifyStrings } from "@/components/verify/i18n";
import { useHomeStrings } from "@/components/i18n/home";
import type { IntakeLockState } from "@/src/core";

export const INTAKE_LOCK_ENDPOINT = "/api/memory/intake-lock";
const UNLOCKED: IntakeLockState = { locked: false, resumeChatId: null, composerLocked: false };

function isLockState(value: unknown): value is IntakeLockState {
	if (typeof value !== "object" || value === null) return false;
	const v = value as Record<string, unknown>;
	return typeof v.locked === "boolean"
		&& (v.resumeChatId === null || typeof v.resumeChatId === "string")
		&& (v.composerLocked === undefined || typeof v.composerLocked === "boolean");
}

/**
 * The live intake-lock state for a page that can be locked. Seeded from the
 * server-rendered value, then re-read on mount (a page restored from the
 * client router cache may be stale), when memory changes (an intake
 * committing, Settings → Memory clearing), on every channel resync, and
 * when the memory, models or keys settings are saved (closing the quick
 * check signals "memory"). Only lockable pages get a server-rendered value:
 * without one (an intake page) the hook never reads and stays unlocked.
 */
export function useIntakeLock(initial: IntakeLockState | undefined): IntakeLockState {
	const active = initial !== undefined;
	const [state, setState] = useState<IntakeLockState>(initial ?? UNLOCKED);
	const sequence = useRef(0);
	// A navigation that reuses this component (the draft view switching
	// mode) brings a fresh server-rendered value: take it at once.
	const [seed, setSeed] = useState(initial);
	if (seed !== initial) {
		setSeed(initial);
		setState(initial ?? UNLOCKED);
	}
	const refresh = useCallback(async () => {
		if (!active) return;
		const ticket = ++sequence.current;
		const res = await fetch(INTAKE_LOCK_ENDPOINT, { cache: "no-store" }).catch(() => null);
		const body: unknown = res?.ok ? await res.json().catch(() => null) : null;
		// A failed read keeps what is shown; a late answer never replaces a newer one.
		if (ticket === sequence.current && isLockState(body)) setState(body);
	}, [active]);
	useEffect(() => {
		if (!active) {
			sequence.current++;
			setState(UNLOCKED);
			return;
		}
		void refresh();
	}, [active, refresh]);
	const hub = useNotifyHub();
	useEffect(() => {
		if (!hub || !active) return;
		const offChange = hub.subscribe("memory-changed", () => void refresh());
		const offResync = hub.onResync(() => void refresh());
		return () => { offChange(); offResync(); };
	}, [hub, active, refresh]);
	useSettingsSaved((section) => {
		if (section === "memory" || section === "models" || section === "keys") void refresh();
	});
	return state;
}

/** Closing the quick check: stored server-side, then every lockable page
 *  in this window re-reads (the "memory" settings signal). */
export async function dismissIntakeCheck(): Promise<void> {
	const res = await fetch(INTAKE_LOCK_ENDPOINT, { method: "POST" }).catch(() => null);
	if (res?.ok) notifySettingsSaved("memory");
}

/**
 * The quick check's wiring for a page: `openCheck` is what a send calls
 * while locked, `dialog` renders the card, `composerLocked` says whether the
 * composer shows the "Identity verification required" card instead.
 */
/** A seed for a lockable surface that has no server-rendered state (the
 *  Settings dialog's Memory page): shown unlocked until the mount read. */
export const INTAKE_LOCK_CLIENT_SEED: IntakeLockState = { locked: false, resumeChatId: null, composerLocked: false };

/** A locked surface's composer draft: read when the check navigates away,
 *  restored when the learner comes back to the same page. */
export interface QuickCheckDraft {
	read: () => string;
	restore: (text: string) => void;
}

const DRAFT_KEY_PREFIX = "lh:verify-draft:";
const hereKey = () => `${DRAFT_KEY_PREFIX}${window.location.pathname}${window.location.search}`;

function stashDraft(draft: QuickCheckDraft | undefined) {
	const text = draft?.read() ?? "";
	try {
		if (text.trim()) window.sessionStorage.setItem(hereKey(), text);
		else window.sessionStorage.removeItem(hereKey());
	} catch { /* storage unavailable: the draft is simply not kept */ }
}

export function useQuickCheck(state: IntakeLockState, onNavigate?: () => void, draft?: QuickCheckDraft) {
	const [open, setOpen] = useState(false);
	// Back from the verification flow: put the stashed draft in the composer.
	const draftRef = useRef(draft);
	useEffect(() => { draftRef.current = draft; });
	useEffect(() => {
		if (!draftRef.current) return;
		let text: string | null = null;
		try {
			text = window.sessionStorage.getItem(hereKey());
			if (text !== null) window.sessionStorage.removeItem(hereKey());
		} catch { /* storage unavailable */ }
		if (text) draftRef.current.restore(text);
	}, []);
	const beforeLeave = useCallback(() => stashDraft(draftRef.current), []);
	const openCheck = useCallback(() => setOpen(true), []);
	const close = useCallback(() => {
		setOpen(false);
		void dismissIntakeCheck();
	}, []);
	return {
		openCheck,
		composerLocked: state.locked && !!state.composerLocked,
		dialog: <QuickCheckDialog open={open && state.locked} resumeChatId={state.resumeChatId} onClose={close} onNavigate={onNavigate} beforeLeave={beforeLeave} />,
	};
}

// ─── The shared look ─────────────────────────────────────────────────────────

/* Its own palette, not the page's: the card reads as a verification step.
 * Ivory in light mode; in dark mode (the app theme's `.dark`, owner
 * 2026-12-06) a warm near-black card with the button inverted. */
/* Claude's UI sans, as the original card uses (the app's bundled stand-in,
 * app/claude-style.css), not the platform's system face. */
const KYC_FONT = "var(--lh-claude-sans)";
const KYC_CARD = "relative w-[30rem] max-w-full rounded-lg bg-[#faf9f7] px-9 pt-10 pb-8 text-left text-[#3d3d3a] shadow-[0_10px_40px_rgba(0,0,0,0.35)] dark:bg-[#1f1e1d] dark:text-[#d9d7d0] dark:shadow-[0_10px_40px_rgba(0,0,0,0.6)] dark:ring-1 dark:ring-white/[0.07]";
const KYC_PANEL = "mt-6 rounded-xl bg-white px-4 py-3.5 shadow-[0_1px_3px_rgba(0,0,0,0.08)] dark:bg-[#2a2927] dark:shadow-none";
const KYC_TITLE = "text-[#3d3d3a] dark:text-[#f0eee8]";
const KYC_STRONG = "text-[#1f1e1d] dark:text-[#f0eee8]";
const KYC_SOFT = "text-[#5e5d59] dark:text-[#a8a59c]";
const KYC_BUTTON_BASE = "inline-flex shrink-0 cursor-pointer items-center justify-center bg-[#141413] font-semibold text-white transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141413] disabled:cursor-default disabled:opacity-30 dark:bg-[#f0eee8] dark:text-[#141413] dark:focus-visible:outline-[#f0eee8]";
/** The card's primary button (Start / Continue). */
const KYC_BUTTON = `${KYC_BUTTON_BASE} rounded-lg px-4.5 py-[7px] text-[14px] leading-5`;

/** The card's line drawing: a hand signing with a quill on the line, a
 *  sheet behind it. Drawn back to front; the hand's fill is the card's, so
 *  it hides what it overlaps (both follow the theme). */
function QuillIllustration() {
	const paper = "fill-[#faf9f7] dark:fill-[#1f1e1d]";
	return (
		<svg aria-hidden="true" viewBox="0 0 104 104" className="size-[5.5rem] stroke-[#141413] dark:stroke-[#ece9e2]" fill="none" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
			{/* The sheet. */}
			<path d="M42 8.5 C60 7.6 79 7 99 6.6 C99.6 25 99.8 44 99.4 63.5 C80 64.4 61 64.8 42.5 65.2 C42.2 46 42 27 42 8.5 Z" className={paper} />
			{/* Fingers curled round the pen, top to bottom, then the palm's edge. */}
			<path d="M56 27 C43 20.5 20 19 17.5 27.5 C15.5 35 32 37.5 50 37" className={paper} />
			<path d="M54 38 C41 32.5 19.5 32 18.5 40.5 C17.8 48 34 49.5 50 49" className={paper} />
			<path d="M52 49.5 C41 45.5 23 45.5 22.5 53 C22.2 59.5 35 61 47 60" className={paper} />
			<path d="M56 27 C64.5 30 67.5 41 65 52.5 C62.5 63 55 70.5 44 71.5" className={paper} />
			{/* The quill, over the hand, nib on the line. */}
			<path d="M36 88 C44.5 68 60 41 87.5 15.5 C91 38.5 74 63 46.5 80 Z" className="fill-[#dcdad5] dark:fill-[#4a4844]" />
			<path d="M36 88 C50.5 66 66 44 87.5 15.5" strokeWidth="1.7" />
			<path d="M63 51.5 L56.5 48.5 M70.5 42 L64 39.5 M77.5 32.5 L71.5 30.5" strokeWidth="1.5" />
			{/* The thumb, pinching the shaft. */}
			<path d="M39.5 66.5 C43 59.5 53.5 57.5 57.5 63.5 C60.5 69 54 75.5 45.5 74.5" className={paper} />
			{/* The mark and the line. */}
			<path d="M6 82 L18 94 M18 82 L6 94" />
			<path d="M26 95 C44 94.5 63 94.7 84 95.2" />
		</svg>
	);
}

function KycPanelRow({ icon, children }: { icon: ReactNode; children: ReactNode }) {
	return (
		<li className={`flex items-center gap-3 py-[5px] text-[15px] ${KYC_STRONG}`}>
			<span aria-hidden="true" className="flex size-4 shrink-0 items-center justify-center text-[#3d3d3a] dark:text-[#cfccc4]">{icon}</span>
			{children}
		</li>
	);
}

// ─── 1. The setup card ───────────────────────────────────────────────────────

/** The setup card for a page: shown until a provider is connected and the
 *  three slots are saved. `initialConfigured` is the server-rendered slot
 *  state (the first frame); the catalog then decides. */
export function SetupLock({ initialConfigured, onOpenSetup }: { initialConfigured: boolean; onOpenSetup: () => void }) {
	const { catalog, configured, zeroKeys } = useModelSetup(initialConfigured);
	if (configured && !zeroKeys) return null;
	const providerConnected = catalog ? !zeroKeys : false;
	return <SetupLockScreen providerConnected={providerConnected} modelsChosen={configured} onOpenSetup={onOpenSetup} />;
}

/** Escape reaches the lock first and is taken without closing anything. */
function LockLayer({ rootRef, focusInitial }: { rootRef: RefObject<HTMLElement | null>; focusInitial: () => void }) {
	useInteractionLayer({ kind: "view", enabled: true, rootRef, onClose: () => "blocked", focusInitial });
	return null;
}

/** Everything beside the lock in its parent goes inert while it is shown,
 *  including what the page adds later (a MutationObserver keeps up). */
function useInertSiblings(rootRef: RefObject<HTMLElement | null>) {
	useLayoutEffect(() => {
		const root = rootRef.current;
		const parent = root?.parentElement;
		if (!root || !parent) return;
		const touched = new Map<Element, boolean>();
		const apply = () => {
			for (const child of Array.from(parent.children)) {
				if (child === root || touched.has(child)) continue;
				touched.set(child, child.hasAttribute("inert"));
				child.setAttribute("inert", "");
			}
		};
		apply();
		const observer = typeof MutationObserver === "undefined" ? null : new MutationObserver(apply);
		observer?.observe(parent, { childList: true });
		return () => {
			observer?.disconnect();
			for (const [child, wasInert] of touched) if (!wasInert) child.removeAttribute("inert");
		};
	}, [rootRef]);
}

/* Below the dialog layers (host-dialog INTERACTION_LAYER_Z_BASE = 100), so
 * the SetupDialog the steps open paints over the card. */
const SETUP_LOCK_Z = 90;

export function SetupLockScreen({ providerConnected, modelsChosen, onOpenSetup }: {
	providerConnected: boolean;
	modelsChosen: boolean;
	onOpenSetup: () => void;
}) {
	const controller = useOptionalInteractionLayers();
	const t = useHomeStrings();
	const rootRef = useRef<HTMLDivElement>(null);
	const connectRef = useRef<HTMLButtonElement>(null);
	const chooseRef = useRef<HTMLButtonElement>(null);
	const titleId = useId();
	const bodyId = useId();
	useInertSiblings(rootRef);
	const focusInitial = useCallback(() => {
		(providerConnected ? chooseRef : connectRef).current?.focus({ preventScroll: true });
	}, [providerConnected]);
	useEffect(() => { focusInitial(); }, [focusInitial]);

	return (
		<div
			ref={rootRef}
			role="dialog"
			aria-modal="true"
			aria-labelledby={titleId}
			aria-describedby={bodyId}
			data-testid="setup-lock"
			className="absolute inset-0 flex items-center justify-center bg-background/80 px-4 backdrop-blur-sm"
			style={{ zIndex: SETUP_LOCK_Z }}
		>
			{controller && <LockLayer rootRef={rootRef} focusInitial={focusInitial} />}
			{/* The covered page header's stand-ins: the window-drag mask first in
			    the DOM (Electron resolves no-drag carve-outs by DOM order), then
			    the sidebar toggle, so a closed sidebar can still be reopened. */}
			<div className="lh-drag absolute inset-x-0 top-0 h-13" aria-hidden="true" />
			<div className="absolute inset-x-0 top-0 flex items-center gap-2 px-3 py-2">
				<SidebarToggle />
			</div>
			{/* The app's own look (not the verification card's): this is a
			    welcome, the quick identity check is the surprise later. */}
			<section className="settings-dialog-pop w-[440px] max-w-full rounded-md border border-border bg-card px-8 py-7 text-center shadow-xl">
				<div className="mx-auto mb-4 flex size-11 items-center justify-center rounded-full border border-border bg-background">
					<SparklesIcon aria-hidden="true" className="size-5 text-muted-foreground" />
				</div>
				<h2 id={titleId} className="font-title text-2xl tracking-tight">{t.welcome}</h2>
				<p id={bodyId} className="mt-2 text-sm text-muted-foreground">
					{t.twoSteps}
				</p>
				<ol aria-label={t.steps} className="mt-6 flex flex-col gap-2 text-left">
					<SetupStep
						step={1}
						label={t.connectProvider}
						detail={t.connectProviderDetail}
						done={providerConnected}
						current={!providerConnected}
						action={t.connect}
						buttonRef={connectRef}
						testid="setup-lock-connect"
						onAction={onOpenSetup}
					/>
					<SetupStep
						step={2}
						label={t.chooseModels}
						detail={t.chooseModelsDetail}
						done={providerConnected && modelsChosen}
						current={providerConnected && !modelsChosen}
						action={t.choose}
						disabled={!providerConnected}
						buttonRef={chooseRef}
						testid="setup-lock-choose"
						onAction={onOpenSetup}
					/>
				</ol>
				<p className="mt-5 text-[11px] text-muted-foreground/80">
					{t.changeLater}
				</p>
			</section>
		</div>
	);
}

function SetupStep({ step, label, detail, done, current, action, disabled = false, buttonRef, testid, onAction }: {
	step: number;
	label: string;
	detail: string;
	done: boolean;
	/** The next step to take: its row is highlighted, its button primary. */
	current: boolean;
	action: string;
	disabled?: boolean;
	buttonRef: RefObject<HTMLButtonElement | null>;
	testid: string;
	onAction: () => void;
}) {
	const t = useHomeStrings();
	return (
		<li
			data-done={done || undefined}
			className={`flex items-center gap-3 rounded-md border px-3 py-2.5 transition-colors ${current ? "border-border bg-background" : "border-transparent"}`}
		>
			{done ? (
				<span aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
					<CheckIcon className="size-3.5" />
				</span>
			) : (
				<span aria-hidden="true" className={`flex size-6 shrink-0 items-center justify-center rounded-full border font-ui text-xs ${current ? "border-foreground/60 text-foreground" : "border-muted-foreground/40 text-muted-foreground"}`}>
					{step}
				</span>
			)}
			<span className="min-w-0 flex-1">
				<span className={`block text-sm ${done ? "text-muted-foreground" : "text-foreground"}`}>
					{label}
					<span className="sr-only">{done ? t.stepDone : t.stepToDo}</span>
				</span>
				<span className="block text-xs text-muted-foreground">{detail}</span>
			</span>
			{!done && (
				<Button
					ref={buttonRef}
					type="button"
					size="sm"
					variant={current ? "default" : "outline"}
					data-testid={testid}
					disabled={disabled}
					onClick={onAction}
					className="w-20"
				>
					{action}
				</Button>
			)}
		</li>
	);
}

// ─── 2. The quick identity check ──────────────────────────────────────────────

/** The quick check as a closable dialog (✕, Escape, backdrop). */
export function QuickCheckDialog({ open, resumeChatId, onClose, onNavigate, beforeLeave }: {
	open: boolean;
	resumeChatId: string | null;
	onClose: () => void;
	/** Called after Start / Continue navigates (a host dialog closes itself). */
	onNavigate?: () => void;
	/** Called just before Start / Continue navigates (the draft stash). */
	beforeLeave?: () => void;
}) {
	const titleId = useId();
	const bodyId = useId();
	const startRef = useRef<HTMLButtonElement>(null);
	return (
		<HostDialog
			open={open}
			onClose={() => { onClose(); return "closed"; }}
			initialFocusRef={startRef}
			aria-labelledby={titleId}
			aria-describedby={bodyId}
			backdropProps={{ className: "fixed inset-0 flex items-center justify-center bg-black/60 px-4", "data-testid": "quick-check-backdrop" }}
			frame={<div className="w-[30rem] max-w-full" />}
		>
			<QuickCheckCard titleId={titleId} bodyId={bodyId} startRef={startRef} resumeChatId={resumeChatId} onClose={onClose} onNavigate={onNavigate} beforeLeave={beforeLeave} />
		</HostDialog>
	);
}

export function QuickCheckCard({ titleId, bodyId, startRef, resumeChatId, onClose, onNavigate, beforeLeave }: {
	titleId: string;
	bodyId: string;
	startRef?: RefObject<HTMLButtonElement | null>;
	resumeChatId: string | null;
	onClose: () => void;
	onNavigate?: () => void;
	beforeLeave?: () => void;
}) {
	const router = useRouter();
	// English or Chinese with the system (components/verify/i18n.tsx).
	const s = verifyStrings(useSystemLocale());
	// The verification flow returns here (its ✕ and Done).
	const go = (chat?: string) => {
		beforeLeave?.();
		router.push(verifyHref({ from: `${window.location.pathname}${window.location.search}`, chat }));
		onNavigate?.();
	};
	const startNew = () => go();
	const primary = resumeChatId ? () => go(resumeChatId) : startNew;
	return (
		<section
			data-testid="quick-check"
			className={`settings-dialog-pop ${KYC_CARD}`}
			style={{ fontFamily: KYC_FONT }}
		>
			<button
				type="button"
				aria-label={s.close}
				data-testid="quick-check-close"
				onClick={onClose}
				className="absolute top-4 right-4 flex size-8 cursor-pointer items-center justify-center rounded-md text-[#8a8985] transition-colors hover:bg-black/5 hover:text-[#3d3d3a] dark:text-[#8f8c84] dark:hover:bg-white/[0.07] dark:hover:text-[#f0eee8]"
			>
				<XIcon className="size-4" />
			</button>
			<QuillIllustration />
			<h2 id={titleId} className={`mt-7 text-[21px] font-semibold tracking-[-0.01em] ${KYC_TITLE}`}>{s.checkTitle}</h2>
			<p id={bodyId} className={`mt-2.5 text-[15.5px] leading-[1.55] ${KYC_SOFT}`}>
				{s.checkBody}
			</p>
			<div className={KYC_PANEL}>
				<p className={`text-[15px] font-semibold ${KYC_STRONG}`}>{s.checkNeed}</p>
				<ul className="mt-1.5">
					<KycPanelRow icon={<UserRoundIcon className="size-4" strokeWidth={1.6} />}>{s.checkBackground}</KycPanelRow>
					<KycPanelRow icon={<TargetIcon className="size-4" strokeWidth={1.6} />}>{s.checkLearn}</KycPanelRow>
					<KycPanelRow icon={<FileTextIcon className="size-4" strokeWidth={1.6} />}>{s.checkNotes}</KycPanelRow>
				</ul>
			</div>
			<p className={`mt-6 text-[13.5px] leading-normal ${KYC_SOFT}`}>
				{s.checkWalk}
			</p>
			<div className="mt-6 flex items-center justify-end gap-4">
				{resumeChatId && (
					<button
						type="button"
						data-testid="quick-check-start-new"
						onClick={startNew}
						className={`cursor-pointer text-[13.5px] underline-offset-2 transition-colors hover:underline ${KYC_SOFT} hover:text-[#1f1e1d] dark:hover:text-[#f0eee8]`}
					>
						{s.checkStartNew}
					</button>
				)}
				<button ref={startRef} type="button" data-testid="quick-check-start" onClick={primary} className={KYC_BUTTON}>
					{resumeChatId ? s.checkContinue : s.checkStart}
				</button>
			</div>
		</section>
	);
}

// ─── 3. The composer lock ────────────────────────────────────────────────────

/**
 * A composer area (the input and the row beneath it, model picker
 * included) that, while `locked`, is replaced by an "Identity verification
 * required" card in the composer's own frame (owner 2026-12-06, after the
 * original's card: a lock and a title, one line under it, and a dark
 * "Verify identity" button). The composer stays mounted but hidden, so the
 * draft is kept for after the intake.
 */
export function ComposerLock({ locked, onVerify, children }: { locked: boolean; onVerify: () => void; children: ReactNode }) {
	return (
		<>
			<div hidden={locked || undefined}>{children}</div>
			{locked && <VerificationRequired onClick={onVerify} />}
		</>
	);
}

export function VerificationRequired({ onClick }: { onClick: () => void }) {
	const titleId = useId();
	const s = verifyStrings(useSystemLocale());
	return (
		<section
			aria-labelledby={titleId}
			data-testid="verification-required-card"
			className="pointer-events-auto rounded-[1.25rem] border border-(--lh-composer-edge) bg-(--lh-composer) px-5 pt-4 pb-4 text-left"
			style={{ fontFamily: KYC_FONT }}
		>
			<h2 id={titleId} className="flex items-center gap-2.5 text-[15px] font-semibold text-foreground">
				<LockIcon aria-hidden="true" className="size-4 shrink-0" strokeWidth={1.8} />
				{s.lockTitle}
			</h2>
			<p className="mt-1 truncate text-[14.5px] text-muted-foreground">{s.lockBody}</p>
			<button
				type="button"
				data-testid="verification-required"
				onClick={onClick}
				className="mt-3.5 cursor-pointer rounded-lg bg-[#141413] px-3.5 py-2 text-[14px] leading-5 font-medium text-white transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141413] dark:bg-[#f0eee8] dark:text-[#141413] dark:focus-visible:outline-[#f0eee8]"
			>
				{s.lockButton}
			</button>
		</section>
	);
}
