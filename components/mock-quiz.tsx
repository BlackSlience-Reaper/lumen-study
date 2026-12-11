"use client";

/**
 * THE MOCK QUIZ (finals-week plan #13; core/mock-quiz.ts): the launcher in
 * the stats row, the run's clock and flags while the dock walks the set,
 * the hand-in, the request's line in the transcript and the result card
 * under the answered set.
 *
 * The run's start time and flags live in localStorage under the request's
 * id, so a reload keeps the clock and the flags (and the run stays one
 * while the hand-in sends the questions one by one). Answers he has
 * moved past are the set's own (memory only, as in every set); his drafts
 * survive a reload, his held answers do not. So the countdown hands in by
 * itself only while the session is open when it runs out; opened after
 * that, the clock says time is up and he hands in.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { DumbbellIcon, FlagIcon, TimerIcon } from "lucide-react";
import { MenuShell } from "@/components/menu-shell";
import { useInteractionLayers } from "@/components/interaction-layers";
import { useMockQuizStrings } from "@/components/i18n/mock-quiz";
import { useMistakesStrings } from "@/components/i18n/mistakes";
import { mistakePicks, mistakePracticePrompt } from "@/components/mistakes-actions";
import { SessionStarter } from "@/components/start-session";
import type { MockQuizResult } from "@/components/mock-quiz-model";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatClock, MOCK_QUIZ_MAX_COUNT, MOCK_QUIZ_MIN_COUNT, MOCK_QUIZ_MINUTES, type MistakesView, type MockQuizOpen, type MockQuizRequest } from "@/src/core";

const CHOICE_KEY = "lh-mock-quiz-choice";
const RUN_PREFIX = "lh-mock-run:";
const RUN_KEEP_MS = 2 * 24 * 3600 * 1000;
const COUNTS = Array.from({ length: MOCK_QUIZ_MAX_COUNT - MOCK_QUIZ_MIN_COUNT + 1 }, (_, i) => MOCK_QUIZ_MIN_COUNT + i);
const DEFAULT_CHOICE: MockQuizRequest = { count: 5, minutes: 10 };

function readChoice(): MockQuizRequest {
	try {
		const saved = JSON.parse(window.localStorage.getItem(CHOICE_KEY) ?? "null") as MockQuizRequest | null;
		if (saved && COUNTS.includes(saved.count) && (saved.minutes === undefined || (MOCK_QUIZ_MINUTES as readonly number[]).includes(saved.minutes))) return saved;
	} catch { /* storage unavailable: the default */ }
	return DEFAULT_CHOICE;
}

/** The stats row's "Mock quiz": a menu to pick the count (5–10) and the
 *  limit, remembered for next time; Start sends the request. */
export function MockQuizLauncher({ disabled, onStart }: { disabled: boolean; onStart: (request: MockQuizRequest) => void }) {
	const t = useMockQuizStrings();
	const [open, setOpen] = useState(false);
	const [choice, setChoice] = useState<MockQuizRequest>(DEFAULT_CHOICE);
	const anchorRef = useRef<HTMLButtonElement>(null);
	const interactions = useInteractionLayers();
	useEffect(() => {
		if (!open) return;
		setChoice(readChoice());
		const onPointerDown = (e: PointerEvent) => {
			if (!interactions.isElementEligible(document.querySelector<HTMLElement>('[data-testid="mock-quiz-menu"]'))) return;
			const target = e.target as Node;
			if (target instanceof Element && target.closest("[data-lh-menu]")) return;
			if (anchorRef.current?.contains(target)) return;
			setOpen(false);
		};
		document.addEventListener("pointerdown", onPointerDown);
		return () => document.removeEventListener("pointerdown", onPointerDown);
	}, [open, interactions]);
	useEffect(() => { if (disabled) setOpen(false); }, [disabled]);
	const pick = (next: MockQuizRequest) => {
		setChoice(next);
		try { window.localStorage.setItem(CHOICE_KEY, JSON.stringify(next)); } catch { /* not remembered */ }
	};
	const chip = (selected: boolean) => cn(
		"min-w-9 rounded-md border px-2 py-1 font-ui text-xs tabular-nums transition-colors",
		selected ? "border-foreground/60 bg-accent text-foreground" : "border-transparent text-muted-foreground hover:bg-accent hover:text-foreground",
	);
	return (
		<>
			<button
				ref={anchorRef}
				type="button"
				data-testid="mock-quiz-launch"
				aria-haspopup="menu"
				aria-expanded={open}
				aria-label={t.launch}
				title={t.launchTitle}
				disabled={disabled}
				onClick={() => setOpen((o) => !o)}
				className="flex shrink-0 items-center gap-1 rounded-md px-2 py-1 font-ui text-xs text-foreground transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-50"
			>
				<TimerIcon aria-hidden="true" className="size-3" />
				{t.launch}
			</button>
			{open && (
				<MenuShell onClose={() => { setOpen(false); return "closed"; }} anchorRef={anchorRef} testid="mock-quiz-menu" preferredSide="up" align="right"
					menuClass="flex w-80 flex-col gap-3 select-none rounded-xl border bg-card p-3 text-sm shadow-xl">
					<div className="font-medium text-foreground">{t.menuTitle}</div>
					<div>
						<div className="mb-1.5 font-ui text-xs text-muted-foreground">{t.questions}</div>
						<div className="flex flex-wrap gap-1" role="radiogroup" aria-label={t.questions}>
							{COUNTS.map((count) => (
								<button key={count} type="button" role="radio" aria-checked={choice.count === count} data-testid={`mock-quiz-count-${count}`}
									onClick={() => pick({ ...choice, count })} className={chip(choice.count === count)}>{count}</button>
							))}
						</div>
					</div>
					<div>
						<div className="mb-1.5 font-ui text-xs text-muted-foreground">{t.timeLimit}</div>
						<div className="flex flex-wrap gap-1" role="radiogroup" aria-label={t.timeLimit}>
							{MOCK_QUIZ_MINUTES.map((minutes) => {
								const selected = (choice.minutes ?? 0) === minutes;
								return (
									<button key={minutes} type="button" role="radio" aria-checked={selected} data-testid={`mock-quiz-minutes-${minutes}`}
										onClick={() => pick(minutes ? { count: choice.count, minutes } : { count: choice.count })} className={chip(selected)}>
										{minutes ? t.minutes(minutes) : t.untimed}
									</button>
								);
							})}
						</div>
					</div>
					<Button type="button" size="sm" data-testid="mock-quiz-start" onClick={() => { setOpen(false); onStart(choice); }}>
						{t.start}
					</Button>
				</MenuShell>
			)}
		</>
	);
}

/** The run of the mock the open set answers: when it started, its
 *  deadline, and the questions he flagged (by call id). Null for any
 *  other set. */
export interface MockQuizRun {
	request: MockQuizRequest;
	startedAt: number;
	deadline: number | null;
	flagged: ReadonlySet<string>;
	toggleFlag: (toolCallId: string) => void;
	/** The set was handed in: forget the run. */
	finish: () => void;
}

interface SavedRun { startedAt: number; flagged: string[] }

function readRun(key: string): SavedRun | null {
	try {
		const saved = JSON.parse(window.localStorage.getItem(key) ?? "null") as SavedRun | null;
		if (saved && typeof saved.startedAt === "number" && Array.isArray(saved.flagged)) return saved;
	} catch { /* none */ }
	return null;
}

function writeRun(key: string, run: SavedRun) {
	try {
		window.localStorage.setItem(key, JSON.stringify(run));
		// Runs nobody handed in (he asked about a question instead) go after two days.
		for (let i = window.localStorage.length - 1; i >= 0; i--) {
			const other = window.localStorage.key(i);
			if (!other?.startsWith(RUN_PREFIX) || other === key) continue;
			const old = readRun(other);
			if (!old || Date.now() - old.startedAt > RUN_KEEP_MS) window.localStorage.removeItem(other);
		}
	} catch { /* the run lives in memory only */ }
}

export function useMockQuizRun(chatId: string, request: MockQuizOpen | null): MockQuizRun | null {
	const key = request ? `${RUN_PREFIX}${chatId}:${request.requestId}` : null;
	const [run, setRun] = useState<{ key: string; saved: SavedRun } | null>(null);
	useEffect(() => {
		if (!key) { setRun(null); return; }
		const saved = readRun(key) ?? { startedAt: Date.now(), flagged: [] };
		writeRun(key, saved);
		setRun({ key, saved });
	}, [key]);
	const toggleFlag = useCallback((toolCallId: string) => {
		setRun((prev) => {
			if (!prev) return prev;
			const flagged = prev.saved.flagged.includes(toolCallId) ? prev.saved.flagged.filter((id) => id !== toolCallId) : [...prev.saved.flagged, toolCallId];
			const saved = { ...prev.saved, flagged };
			writeRun(prev.key, saved);
			return { ...prev, saved };
		});
	}, []);
	const finish = useCallback(() => {
		if (!key) return;
		try { window.localStorage.removeItem(key); } catch { /* gone with the session */ }
	}, [key]);
	if (!request || !key || run?.key !== key) return null;
	return {
		request: { count: request.count, ...(request.minutes ? { minutes: request.minutes } : {}) },
		startedAt: run.saved.startedAt,
		deadline: request.minutes ? run.saved.startedAt + request.minutes * 60_000 : null,
		flagged: new Set(run.saved.flagged),
		toggleFlag,
		finish,
	};
}

/** Seconds ticking: the time left against a deadline, else the time used. */
function useNow(): number {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(timer);
	}, []);
	return now;
}

export function MockQuizClock({ startedAt, deadline }: { startedAt: number; deadline: number | null }) {
	const t = useMockQuizStrings();
	const now = useNow();
	const left = deadline === null ? null : deadline - now;
	const state = left === null ? "elapsed" : left <= 0 ? "over" : left < 60_000 ? "low" : "ok";
	return (
		<span data-testid="mock-quiz-clock" data-state={state} role="timer"
			className={cn("tabular-nums", (state === "low" || state === "over") && "font-medium")}
			style={state === "low" || state === "over" ? { color: "var(--lh-error)" } : undefined}>
			{left === null ? t.elapsed(formatClock(now - startedAt)) : left <= 0 ? t.timeUp : t.remaining(formatClock(left))}
		</span>
	);
}

/** The set header's mock controls: flag the shown question, the clock,
 *  and hand in (a second press confirms while questions are unanswered). */
export function MockQuizBar({ flagged, onToggleFlag, startedAt, deadline, unanswered, onHandIn, disabled }: {
	flagged: boolean;
	onToggleFlag: () => void;
	startedAt: number;
	deadline: number | null;
	/** Questions other than the shown one with no answer held. */
	unanswered: number;
	onHandIn: () => void;
	disabled: boolean;
}) {
	const t = useMockQuizStrings();
	const [confirming, setConfirming] = useState(false);
	useEffect(() => {
		if (!confirming) return;
		const timer = setTimeout(() => setConfirming(false), 4000);
		return () => clearTimeout(timer);
	}, [confirming]);
	return (
		<span className="ml-auto flex items-center gap-2" data-testid="mock-quiz-bar">
			<button type="button" data-testid="mock-quiz-flag" aria-pressed={flagged} title={flagged ? t.unflag : t.flag} disabled={disabled}
				onClick={onToggleFlag}
				className={cn("flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-accent disabled:opacity-40", flagged && "font-medium")}
				style={flagged ? { color: "var(--lh-warning)" } : undefined}>
				<FlagIcon aria-hidden="true" className="size-3" />
				{flagged ? t.flagged : t.flag}
			</button>
			<MockQuizClock startedAt={startedAt} deadline={deadline} />
			<Button type="button" size="xs" data-testid="mock-quiz-hand-in" data-confirming={confirming || undefined} disabled={disabled}
				onClick={() => {
					if (unanswered > 0 && !confirming) { setConfirming(true); return; }
					setConfirming(false);
					onHandIn();
				}}>
				{confirming ? t.handInUnanswered(unanswered) : t.handIn}
			</Button>
		</span>
	);
}

/** The learner's request in the transcript: one centered line. */
export function MockQuizRequestLine({ data }: { data: unknown }) {
	const t = useMockQuizStrings();
	const { count, minutes } = (data ?? {}) as { count?: number; minutes?: number };
	return (
		<div data-testid="mock-quiz-line" className="my-4 flex items-center justify-center gap-1.5 font-ui text-xs font-medium text-muted-foreground">
			<TimerIcon aria-hidden="true" className="size-3" />
			{t.requestLine(count ?? 0, minutes)}
		</div>
	);
}

/** Starts a practice session on some of this session's mistakes, by call
 *  id, the way the mistakes book does (its prompt and graph picks).
 *  "none" when the book does not hold them (yet). */
export function usePracticeMockMistakes(chatId: string, projectId: string | undefined) {
	const router = useRouter();
	const mistakesT = useMistakesStrings();
	return useCallback(async (toolCallIds: readonly string[]): Promise<"started" | "none"> => {
		const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : "";
		const response = await fetch(`/api/mistakes${query}`, { cache: "no-store" });
		if (!response.ok) throw new Error(String(response.status));
		const view = (await response.json()) as MistakesView;
		const ids = new Set(toolCallIds.map((id) => `${chatId}:${id}`));
		const mistakes = view.mistakes.filter((m) => ids.has(m.id));
		if (mistakes.length === 0) return "none";
		const picks = mistakePicks(mistakes);
		const target = await new SessionStarter().start({
			title: mistakePracticePrompt(mistakes, mistakesT),
			kind: "practice",
			...(projectId ? { projectId } : {}),
			...(picks.length > 0 ? { graphContext: { propositions: picks } } : {}),
		}, fetch);
		router.push(target);
		return "started";
	}, [chatId, projectId, mistakesT, router]);
}

/** The result card at the top of an answered mock set. */
export function MockQuizResultCard({ result, onPracticeMistakes }: {
	result: MockQuizResult;
	onPracticeMistakes?: (toolCallIds: readonly string[]) => Promise<"started" | "none">;
}) {
	const t = useMockQuizStrings();
	const [busy, setBusy] = useState(false);
	const [notice, setNotice] = useState<string | null>(null);
	const practice = async () => {
		if (!onPracticeMistakes || busy) return;
		setBusy(true); setNotice(null);
		try {
			if ((await onPracticeMistakes(result.mistakes)) === "none") setNotice(t.practiceNone);
		} catch {
			setNotice(t.practiceFailed);
		} finally { setBusy(false); }
	};
	const extras = [
		result.ungraded > 0 ? t.ungraded(result.ungraded) : null,
		result.unanswered > 0 ? t.unanswered(result.unanswered) : null,
	].filter(Boolean).join(" · ");
	return (
		<div data-testid="mock-quiz-result" className="mx-2 mb-2 rounded-lg border bg-background/40 px-3 py-2.5 font-ui text-[13px]">
			<div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
				<span className="font-semibold text-foreground">{t.result}</span>
				<span data-testid="mock-quiz-score" className="text-[15px] font-semibold tabular-nums text-foreground">{t.score(result.correct, result.total)}</span>
				{extras && <span className="text-muted-foreground">{extras}</span>}
				<span data-testid="mock-quiz-time" className="tabular-nums text-muted-foreground">
					{t.time(formatClock(result.usedMs), result.minutes ? formatClock(result.minutes * 60_000) : undefined)}
					{result.timedOut && <> · {t.timedOut}</>}
				</span>
			</div>
			<dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
				{result.confident.length > 0 && (<>
					<dt className="text-muted-foreground">{t.confidentMistakes}</dt>
					<dd data-testid="mock-quiz-confident" style={{ color: "var(--lh-error)" }}>{t.questionNumbers(result.confident)}</dd>
				</>)}
				{result.flagged.length > 0 && (<>
					<dt className="text-muted-foreground">{t.flaggedQuestions}</dt>
					<dd data-testid="mock-quiz-flagged">{t.questionNumbers(result.flagged)}<span className="text-muted-foreground"> · {t.flaggedRight(result.flaggedRight)}</span></dd>
				</>)}
				{result.weak.length > 0 && (<>
					<dt className="text-muted-foreground">{t.weakPoints}</dt>
					<dd data-testid="mock-quiz-weak">{result.weak.join(t.listSeparator)}</dd>
				</>)}
			</dl>
			{result.mistakes.length > 0 && onPracticeMistakes && (
				<div className="mt-2 flex items-center gap-2">
					<Button type="button" size="xs" variant="outline" data-testid="mock-quiz-practice" title={t.practiceTitle} disabled={busy} onClick={() => void practice()}>
						<DumbbellIcon aria-hidden="true" />{t.practiceMistakes}
					</Button>
					{notice && <span role="status" className="text-xs text-muted-foreground">{notice}</span>}
				</div>
			)}
		</div>
	);
}

