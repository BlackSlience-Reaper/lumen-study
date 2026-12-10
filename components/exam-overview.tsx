"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { BookXIcon, CalendarClockIcon, ChevronDownIcon, ChevronUpIcon, DumbbellIcon, LayersIcon, MessageSquareIcon } from "lucide-react";
import { daysUntil, localDay, type ProjectOverview } from "@/src/core";
import { useServerEvent } from "@/components/server-events";
import { usePlugins } from "@/components/plugins";
import { placedPluginActions } from "@/components/plugin-chrome";
import { SessionStarter } from "@/components/start-session";
import { ProjectSettingsDialog } from "@/components/project-dialogs";
import { useExamStrings, type ExamStrings } from "@/components/i18n/exam";
import { cn } from "@/lib/utils";

/**
 * THE EXAM OVERVIEW (finals-week plan #9): the countdown to the project's
 * exam, the flashcards due today, the open mistakes and the weak points on
 * the map, and the last session — each with the one click that acts on it.
 * Two shapes: the minimal home's dashboard and the graph's collapsible strip.
 */

/** The overview of one project, re-read as the learner works. */
export function useProjectOverview(projectId: string): ProjectOverview | null {
	const [state, setState] = useState<ProjectOverview | null>(null);
	const generation = useRef(0);
	const load = useCallback(async () => {
		const mine = ++generation.current;
		try {
			const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/overview`, { cache: "no-store" });
			if (!response.ok) return;
			const body = await response.json() as ProjectOverview;
			if (mine === generation.current) setState(body);
		} catch { /* keep the last reading */ }
	}, [projectId]);
	useEffect(() => { void load(); }, [load]);
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const soon = useCallback(() => { clearTimeout(timer.current); timer.current = setTimeout(() => void load(), 600); }, [load]);
	useEffect(() => {
		// Flashcards reviews happen in the plugin's own panel: catch up on return.
		window.addEventListener("focus", soon);
		return () => { window.removeEventListener("focus", soon); clearTimeout(timer.current); };
	}, [soon]);
	useServerEvent("turn-settled", soon);
	useServerEvent("record-changed", soon);
	useServerEvent("chats-changed", soon);
	useServerEvent("projects-changed", soon);
	return state?.projectId === projectId ? state : null;
}

const SIDEBAR_CONTEXT = { placement: "sidebar", surface: "sidebar" } as const;

function useOverviewActions(overview: ProjectOverview, t: ExamStrings) {
	const router = useRouter();
	const { manager, snapshot } = usePlugins();
	const [failed, setFailed] = useState(false);
	const [busy, setBusy] = useState(false);
	const cards = placedPluginActions(snapshot.plugins, SIDEBAR_CONTEXT).find((item) => item.pluginId === "flashcards");
	const reviewCards = cards && manager ? () => { void manager.runAction(cards.pluginId, cards.action, () => SIDEBAR_CONTEXT); } : null;
	const practiceWeak = async () => {
		if (overview.weakNodes.length === 0 || busy) return;
		setBusy(true); setFailed(false);
		try {
			const picks = overview.weakNodes.map(({ id, name, statement }) => ({ id, name, statement }));
			const items = picks.map((p, i) => t.weakItem(i + 1, p.name, p.statement)).join("\n");
			router.push(await new SessionStarter().start({ title: t.practiceWeakOpening(items), kind: "practice", projectId: overview.projectId, graphContext: { propositions: picks } }, fetch));
		} catch { setFailed(true); }
		finally { setBusy(false); }
	};
	return {
		failed,
		busy,
		reviewCards,
		practiceWeak: () => void practiceWeak(),
		fixMistakes: () => router.push("/mistakes"),
		continueSession: (id: string) => router.push(`/chat/${encodeURIComponent(id)}`),
	};
}

function countdownText(overview: ProjectOverview, t: ExamStrings, short = false): string | null {
	if (!overview.examDate) return null;
	const days = daysUntil(overview.examDate, localDay(new Date()));
	if (days < 0) return t.examPast(-days);
	return short ? t.countdownShort(days) : t.countdown(days);
}

const ACTION = "shrink-0 rounded-md px-2 py-0.5 text-xs font-medium text-foreground transition-colors hover:bg-accent disabled:opacity-50";

function Row({ icon, text, action, testId }: { icon: ReactNode; text: string; action?: ReactNode; testId: string }) {
	return (
		<li className="flex min-w-0 items-center gap-2" data-testid={testId}>
			<span className="shrink-0 text-muted-foreground" aria-hidden="true">{icon}</span>
			<span className="min-w-0 flex-1 truncate text-muted-foreground" title={text}>{text}</span>
			{action}
		</li>
	);
}

/** The rows both shapes share. */
function OverviewRows({ overview, t, actions }: { overview: ProjectOverview; t: ExamStrings; actions: ReturnType<typeof useOverviewActions> }) {
	const { mistakes, latestSession } = overview;
	return (
		<ul className="flex flex-col gap-1.5 text-xs">
			{overview.dueCards !== null && (
				<Row testId="overview-cards" icon={<LayersIcon className="size-3.5" />} text={t.dueCards(overview.dueCards)}
					action={overview.dueCards > 0 && actions.reviewCards && <button type="button" className={ACTION} onClick={actions.reviewCards} data-testid="overview-review">{t.reviewCards}</button>} />
			)}
			<Row testId="overview-mistakes" icon={<BookXIcon className="size-3.5" />} text={t.mistakes(mistakes.open, mistakes.blindSpots)}
				action={mistakes.open > 0 && <button type="button" className={ACTION} onClick={actions.fixMistakes} data-testid="overview-fix">{t.fixMistakes}</button>} />
			<Row testId="overview-weak" icon={<DumbbellIcon className="size-3.5" />} text={t.weak(overview.weakCount)}
				action={overview.weakNodes.length > 0 && <button type="button" className={ACTION} disabled={actions.busy} onClick={actions.practiceWeak} data-testid="overview-practice">{t.practiceWeak}</button>} />
			<Row testId="overview-latest" icon={<MessageSquareIcon className="size-3.5" />} text={latestSession ? t.latest(latestSession.title) : t.noSession}
				action={latestSession && <button type="button" className={ACTION} onClick={() => actions.continueSession(latestSession.id)} data-testid="overview-continue">{t.continueSession}</button>} />
			{actions.failed && <li role="alert" className="text-destructive">{t.startFailed}</li>}
		</ul>
	);
}

function ExamHeading({ overview, t, onEdit }: { overview: ProjectOverview; t: ExamStrings; onEdit: () => void }) {
	const countdown = countdownText(overview, t);
	return (
		<div className="min-w-0">
			<div className="flex items-center gap-2">
				<CalendarClockIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
				<span className={cn("min-w-0 flex-1 truncate text-sm", countdown ? "font-medium text-foreground" : "text-muted-foreground")} data-testid="overview-countdown">
					{countdown ?? t.noExamDate}
				</span>
				<button type="button" className={ACTION} onClick={onEdit} data-testid="overview-edit-exam">{overview.examDate ? t.editExam : t.setExamDate}</button>
			</div>
			{overview.goal && <p className="mt-0.5 truncate pl-6 text-xs text-muted-foreground" title={overview.goal}>{t.goal(overview.goal)}</p>}
		</div>
	);
}

/** The minimal home's dashboard: a quiet card over the knowledge summary. */
export function ExamDashboard({ projectId }: { projectId: string }) {
	const overview = useProjectOverview(projectId);
	return overview ? <ExamDashboardBody overview={overview} /> : null;
}

function ExamDashboardBody({ overview }: { overview: ProjectOverview }) {
	const t = useExamStrings();
	const actions = useOverviewActions(overview, t);
	const [editing, setEditing] = useState(false);
	const projectId = overview.projectId;
	return (
		<section aria-label={t.overview} data-testid="exam-dashboard" className="w-80 max-w-[calc(100vw-2rem)] rounded-xl border bg-card/80 p-4 text-left">
			<ExamHeading overview={overview} t={t} onEdit={() => setEditing(true)} />
			<div className="mt-3 border-t pt-3">
				<OverviewRows overview={overview} t={t} actions={actions} />
			</div>
			<ProjectSettingsDialog open={editing} projectId={projectId} onClose={() => setEditing(false)} />
		</section>
	);
}

const STRIP_KEY = "lh.graph.exam-strip.v1";

/** The graph's status strip: the countdown as a pill, opening into the rows.
 *  Open or folded is remembered per device. */
export function ExamStatusStrip({ projectId }: { projectId: string }) {
	const overview = useProjectOverview(projectId);
	return overview ? <ExamStripBody overview={overview} /> : null;
}

/* The bodies mount only with an overview in hand: their actions need the
 * app router, which a bare GraphView render (tests) does not have. */
function ExamStripBody({ overview }: { overview: ProjectOverview }) {
	const t = useExamStrings();
	const actions = useOverviewActions(overview, t);
	const [editing, setEditing] = useState(false);
	const projectId = overview.projectId;
	const [open, setOpen] = useState(true);
	useEffect(() => {
		try { if (localStorage.getItem(STRIP_KEY) === "folded") setOpen(false); } catch { /* storage unavailable */ }
	}, []);
	const toggle = () => setOpen((was) => {
		try { localStorage.setItem(STRIP_KEY, was ? "folded" : "open"); } catch { /* storage unavailable */ }
		return !was;
	});
	const pill = countdownText(overview, t, true) ?? t.overview;
	return (
		<div data-testid="exam-strip" className="lh-no-drag flex flex-col items-end gap-1.5">
			<button type="button" onClick={toggle} aria-expanded={open} aria-label={open ? t.hideOverview : t.showOverview} title={open ? t.hideOverview : t.showOverview}
				data-testid="exam-strip-toggle"
				className="flex items-center gap-1.5 rounded-lg bg-background/85 px-2 py-1 text-xs text-muted-foreground backdrop-blur transition-colors hover:bg-accent hover:text-foreground">
				<CalendarClockIcon className="size-3.5" aria-hidden="true" />
				<span className={overview.examDate ? "font-medium text-foreground" : undefined}>{pill}</span>
				{open ? <ChevronUpIcon className="size-3.5" aria-hidden="true" /> : <ChevronDownIcon className="size-3.5" aria-hidden="true" />}
			</button>
			{open && (
				<div className="w-72 max-w-[calc(100vw-1.5rem)] rounded-xl border bg-card/90 p-3 shadow-lg backdrop-blur" data-testid="exam-strip-panel">
					<ExamHeading overview={overview} t={t} onEdit={() => setEditing(true)} />
					<div className="mt-2.5 border-t pt-2.5">
						<OverviewRows overview={overview} t={t} actions={actions} />
					</div>
				</div>
			)}
			<ProjectSettingsDialog open={editing} projectId={projectId} onClose={() => setEditing(false)} />
		</div>
	);
}
