"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BookXIcon, CircleCheckBigIcon, DumbbellIcon, LayersIcon, PinIcon, RotateCcwIcon } from "lucide-react";
import {
	BLIND_SPOT_CONFIDENCE,
	DEFAULT_MISTAKE_FILTER,
	filterMistakes,
	messageAnchorId,
	mistakeCounts,
	type Mistake,
	type MistakeFilter,
	type MistakeFilterKind,
	type MistakeFolder,
	type MistakeRange,
	type MistakesView,
} from "@/src/core";
import { TopBar } from "@/components/top-bar";
import { useProject } from "@/components/project-context";
import { useServerEvent } from "@/components/server-events";
import { usePlugins } from "@/components/plugins";
import { useAppLocale } from "@/components/app-locale";
import { SessionStarter } from "@/components/start-session";
import { ToolContentResponse } from "@/components/ai-elements/message";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useMistakesStrings, type MistakesStrings } from "@/components/i18n/mistakes";
import { correctAnswerText, makeMistakeFlashcards, mistakePicks, mistakePracticePrompt, myAnswerText } from "@/components/mistakes-actions";

/**
 * THE MISTAKES BOOK (finals-week plan #6): the current project's wrong
 * answers, "I don't know"s and hint-heavy passes, blind spots pinned on
 * top. Filter by kind, folder and time; jump back to the question; mark one
 * conquered; start variant practice or make FSRS flashcards from one or a
 * selection.
 */

const KINDS: readonly MistakeFilterKind[] = ["all", "blind-spot", "wrong", "dont-know", "hinted", "mastered"];
const RANGES: readonly MistakeRange[] = ["all", "7d", "30d"];

/** Folders in tree order, with their depth. */
function folderRows(folders: readonly MistakeFolder[]): { folder: MistakeFolder; depth: number }[] {
	const rows: { folder: MistakeFolder; depth: number }[] = [];
	const visit = (parentId: string | null, depth: number) => {
		for (const folder of folders.filter((f) => f.parentId === parentId).sort((a, b) => a.name.localeCompare(b.name))) {
			rows.push({ folder, depth });
			visit(folder.id, depth + 1);
		}
	};
	visit(null, 0);
	return rows;
}

function useMistakes(projectId: string) {
	const [view, setView] = useState<MistakesView | null>(null);
	const [failed, setFailed] = useState(false);
	const generation = useRef(0);
	const load = useCallback(async () => {
		const mine = ++generation.current;
		try {
			const response = await fetch(`/api/mistakes?projectId=${encodeURIComponent(projectId)}`, { cache: "no-store" });
			if (!response.ok) throw new Error(String(response.status));
			const body = await response.json() as MistakesView;
			if (mine !== generation.current) return;
			setView(body);
			setFailed(false);
		} catch {
			if (mine === generation.current) setFailed(true);
		}
	}, [projectId]);
	useEffect(() => { setView(null); void load(); }, [load]);
	// New answers, moved or renamed sessions, new folders, a fresh extraction.
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const soon = useCallback(() => { clearTimeout(timer.current); timer.current = setTimeout(() => void load(), 400); }, [load]);
	useEffect(() => () => clearTimeout(timer.current), []);
	useServerEvent("turn-settled", soon);
	useServerEvent("record-changed", soon);
	useServerEvent("chats-changed", soon);
	useServerEvent("sources-changed", soon);
	useServerEvent("activity-changed", soon);
	return { view: view?.projectId === projectId ? view : null, failed, reload: load, adopt: setView };
}

export function MistakesScreen() {
	const t = useMistakesStrings();
	const { current: projectId } = useProject();
	const { view, failed, reload, adopt } = useMistakes(projectId);
	const [filter, setFilter] = useState<MistakeFilter>(DEFAULT_MISTAKE_FILTER);
	const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
	useEffect(() => { setFilter(DEFAULT_MISTAKE_FILTER); setSelected(new Set()); }, [projectId]);
	const all = useMemo(() => view?.mistakes ?? [], [view]);
	const folders = useMemo(() => view?.folders ?? [], [view]);
	const shown = useMemo(() => filterMistakes(all, filter, folders), [all, filter, folders]);
	const counts = useMemo(() => mistakeCounts(all), [all]);
	// A selection only holds what is on screen.
	const picked = shown.filter((m) => selected.has(m.id));
	const toggle = (id: string) => setSelected((prev) => {
		const next = new Set(prev);
		if (next.has(id)) next.delete(id); else next.add(id);
		return next;
	});
	const actions = useMistakeActions(projectId, t, adopt);

	return (
		<div className="flex h-dvh min-w-0 flex-col">
			<TopBar>
				<h1 className="flex min-w-0 items-center gap-2 truncate font-ui text-sm font-medium">
					<BookXIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />{t.title}
				</h1>
				<div className="min-w-4 flex-1" aria-hidden="true" />
			</TopBar>
			<div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto" data-testid="mistakes-scroll">
				<div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-5 py-5">
					<FilterBar t={t} filter={filter} counts={counts} folders={folders} onChange={(next) => { setFilter(next); setSelected(new Set()); }} />
					{actions.notice && <ActionNotice notice={actions.notice} t={t} onClose={actions.clearNotice} />}
					{failed && !view ? (
						<div role="alert" className="flex items-center gap-3 text-sm text-destructive">{t.loadFailed}<Button variant="outline" size="sm" onClick={() => void reload()}>{t.retry}</Button></div>
					) : !view ? (
						<p role="status" className="text-sm text-muted-foreground">{t.loading}</p>
					) : shown.length === 0 ? (
						<p data-testid="mistakes-empty" className="rounded-xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">{all.length === 0 ? t.empty : t.emptyFiltered}</p>
					) : (
						<ol className="flex flex-col gap-3" data-testid="mistakes-list">
							{shown.map((m) => (
								<li key={m.id}>
									<MistakeCard mistake={m} t={t} selected={selected.has(m.id)} onSelect={() => toggle(m.id)} actions={actions} />
								</li>
							))}
						</ol>
					)}
				</div>
				{picked.length > 0 && (
					<div className="sticky bottom-0 mt-auto border-t bg-background/95 backdrop-blur" data-testid="mistakes-selection">
						<div className="mx-auto flex w-full max-w-3xl flex-wrap items-center gap-2 px-5 py-2.5">
							<span className="text-sm text-muted-foreground">{t.selected(picked.length)}</span>
							<Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>{t.clearSelection}</Button>
							<div className="flex-1" />
							<PracticeButton t={t} actions={actions} mistakes={picked} />
							<FlashcardsButton t={t} actions={actions} mistakes={picked} />
						</div>
					</div>
				)}
			</div>
		</div>
	);
}

type Notice = { tone: "info" | "error"; text: string; flashcardsLink?: boolean };

function useMistakeActions(projectId: string, t: MistakesStrings, adopt: (view: MistakesView) => void) {
	const router = useRouter();
	const { snapshot } = usePlugins();
	const flashcardsOn = snapshot.plugins.some((p) => p.info.id === "flashcards" && p.info.enabled);
	const [busy, setBusy] = useState<null | "practice" | "flashcards" | string>(null);
	const [notice, setNotice] = useState<Notice | null>(null);
	const practice = async (mistakes: readonly Mistake[]) => {
		if (busy) return;
		setBusy("practice"); setNotice(null);
		const picks = mistakePicks(mistakes);
		try {
			const target = await new SessionStarter().start({
				title: mistakePracticePrompt(mistakes, t),
				kind: "practice",
				projectId,
				...(picks.length > 0 ? { graphContext: { propositions: picks } } : {}),
			}, fetch);
			router.push(target);
		} catch {
			setNotice({ tone: "error", text: t.practiceFailed });
		} finally { setBusy(null); }
	};
	const flashcards = async (mistakes: readonly Mistake[]) => {
		if (busy) return;
		if (!flashcardsOn) { setNotice({ tone: "error", text: t.flashcardsOff }); return; }
		setBusy("flashcards"); setNotice({ tone: "info", text: t.flashcardsMaking });
		try {
			const { made, had } = await makeMistakeFlashcards(mistakes, t);
			setNotice({ tone: "info", text: t.flashcardsDone(made, had), flashcardsLink: true });
		} catch (error) {
			setNotice({ tone: "error", text: t.flashcardsFailed(error instanceof Error ? error.message : String(error)) });
		} finally { setBusy(null); }
	};
	const master = async (mistake: Mistake, mastered: boolean) => {
		if (busy) return;
		setBusy(mistake.id);
		try {
			const response = await fetch("/api/mistakes", {
				method: "PATCH",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ projectId, id: mistake.id, mastered }),
			});
			if (!response.ok) throw new Error(String(response.status));
			adopt(await response.json() as MistakesView);
		} catch {
			setNotice({ tone: "error", text: t.markFailed });
		} finally { setBusy(null); }
	};
	return { busy, notice, clearNotice: () => setNotice(null), flashcardsOn, practice, flashcards, master };
}

type MistakeActions = ReturnType<typeof useMistakeActions>;

function ActionNotice({ notice, t, onClose }: { notice: Notice; t: MistakesStrings; onClose: () => void }) {
	return (
		<div role={notice.tone === "error" ? "alert" : "status"} data-testid="mistakes-notice"
			className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border px-3 py-2 text-sm", notice.tone === "error" ? "border-destructive/40 text-destructive" : "text-foreground")}>
			<span className="min-w-0 flex-1">{notice.text}</span>
			{notice.flashcardsLink && <Link href="/plugins/flashcards/library" className="font-medium text-primary underline-offset-2 hover:underline">{t.openFlashcards}</Link>}
			<button type="button" onClick={onClose} aria-label="×" className="text-muted-foreground hover:text-foreground">×</button>
		</div>
	);
}

function PracticeButton({ t, actions, mistakes, compact }: { t: MistakesStrings; actions: MistakeActions; mistakes: readonly Mistake[]; compact?: boolean }) {
	return (
		<Button variant={compact ? "ghost" : "default"} size="sm" title={t.practiceTitle} disabled={actions.busy !== null}
			data-testid="mistakes-practice" onClick={() => void actions.practice(mistakes)}>
			<DumbbellIcon className="size-3.5" />{t.practice}
		</Button>
	);
}

function FlashcardsButton({ t, actions, mistakes, compact }: { t: MistakesStrings; actions: MistakeActions; mistakes: readonly Mistake[]; compact?: boolean }) {
	return (
		<Button variant={compact ? "ghost" : "outline"} size="sm" title={actions.flashcardsOn ? t.flashcardsTitle : t.flashcardsOff} disabled={actions.busy !== null}
			data-testid="mistakes-flashcards" onClick={() => void actions.flashcards(mistakes)}>
			<LayersIcon className="size-3.5" />{t.flashcards}
		</Button>
	);
}

function FilterBar({ t, filter, counts, folders, onChange }: {
	t: MistakesStrings;
	filter: MistakeFilter;
	counts: Record<MistakeFilterKind, number>;
	folders: readonly MistakeFolder[];
	onChange: (filter: MistakeFilter) => void;
}) {
	const rows = folderRows(folders);
	return (
		<div className="flex flex-col gap-2.5">
			<div role="group" aria-label={t.title} className="flex flex-wrap gap-1.5">
				{KINDS.map((kind) => (
					<button key={kind} type="button" aria-pressed={filter.kind === kind} data-testid={`mistakes-kind-${kind}`}
						onClick={() => onChange({ ...filter, kind })}
						title={kind === "blind-spot" ? t.blindSpotHint(BLIND_SPOT_CONFIDENCE) : undefined}
						className={cn("inline-flex h-7 items-center gap-1.5 rounded-full border px-3 text-xs transition-colors",
							filter.kind === kind ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground")}>
						{kind === "blind-spot" && <PinIcon aria-hidden="true" className="size-3" />}
						{t.kinds[kind]}
						<span className="tabular-nums opacity-75">{counts[kind]}</span>
					</button>
				))}
			</div>
			<div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
				{rows.length > 0 && (
					<label className="flex items-center gap-1.5">
						{t.folderLabel}
						<select data-testid="mistakes-folder" value={filter.folderId ?? ""} onChange={(e) => onChange({ ...filter, folderId: e.target.value || null })}
							className="min-w-0 max-w-[16rem] rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground">
							<option value="">{t.allFolders}</option>
							{rows.map(({ folder, depth }) => <option key={folder.id} value={folder.id}>{"\u00a0\u00a0".repeat(depth)}{folder.name}</option>)}
						</select>
					</label>
				)}
				<label className="flex items-center gap-1.5">
					{t.rangeLabel}
					<select data-testid="mistakes-range" value={filter.range} onChange={(e) => onChange({ ...filter, range: e.target.value as MistakeRange })}
						className="rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground">
						{RANGES.map((range) => <option key={range} value={range}>{t.ranges[range]}</option>)}
					</select>
				</label>
			</div>
		</div>
	);
}

const KIND_TONE: Record<Mistake["kind"], string> = {
	"blind-spot": "bg-[color-mix(in_oklab,var(--lh-error)_14%,transparent)] text-[var(--lh-error)]",
	wrong: "bg-[color-mix(in_oklab,var(--lh-warning)_16%,transparent)] text-[var(--lh-warning)]",
	"dont-know": "bg-muted text-muted-foreground",
	hinted: "bg-[color-mix(in_oklab,var(--primary)_12%,transparent)] text-primary",
};

function Section({ label, children, tone }: { label: string; children: ReactNode; tone?: "good" }) {
	return (
		<div className="flex flex-col gap-1">
			<div className={cn("text-[11px] font-semibold uppercase tracking-wide", tone === "good" ? "text-[var(--lh-success)]" : "text-muted-foreground")}>{label}</div>
			<div className="min-w-0 text-sm text-foreground">{children}</div>
		</div>
	);
}

const prose = "[&>p:first-child]:mt-0 [&>p:last-child]:mb-0";

function MistakeCard({ mistake: m, t, selected, onSelect, actions }: { mistake: Mistake; t: MistakesStrings; selected: boolean; onSelect: () => void; actions: MistakeActions }) {
	const locale = useAppLocale();
	const date = new Date(m.answeredAt);
	const when = Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString(locale === "zh" ? "zh-CN" : "en-US", { month: "short", day: "numeric" });
	const mine = m.options?.length ? undefined : myAnswerText(m, t);
	const correct = m.options?.length ? undefined : correctAnswerText(m);
	const isProblem = m.tool === "problem";
	return (
		<article data-testid="mistake-card" data-kind={m.kind} data-mastered={m.masteredAt ? "" : undefined}
			className={cn("flex flex-col gap-3 rounded-xl border bg-card p-4 text-card-foreground", m.kind === "blind-spot" && !m.masteredAt && "border-[color-mix(in_oklab,var(--lh-error)_45%,var(--border))]", selected && "ring-2 ring-primary/50")}>
			<header className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
				<input type="checkbox" checked={selected} onChange={onSelect} aria-label={t.select(m.question.slice(0, 80))} className="size-3.5 accent-[var(--primary)]" />
				<span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium", KIND_TONE[m.kind])}>
					{m.kind === "blind-spot" && <PinIcon aria-hidden="true" className="size-3" />}{t.kindBadge[m.kind]}
				</span>
				<span>{t.tools[m.tool] ?? m.tool}</span>
				{typeof m.confidence === "number" && <span className="tabular-nums">{t.confidence(m.confidence)}</span>}
				{m.hints > 0 && <span className="tabular-nums">{t.hints(m.hints)}</span>}
				{when && <span className="tabular-nums">{when}</span>}
				<span className="min-w-0 flex-1" />
				<Link href={`/chat/${encodeURIComponent(m.chatId)}#${messageAnchorId(m.messageId)}`} data-testid="mistake-source"
					title={t.openInSession} className="min-w-0 max-w-[16rem] truncate text-primary underline-offset-2 hover:underline">
					{t.fromSession} {m.sessionTitle}
				</Link>
			</header>
			<div className={cn("lh-prose min-w-0 text-[15px] leading-[1.6]", prose)}><ToolContentResponse>{m.question}</ToolContentResponse></div>
			{m.options?.length ? (
				<ul className="flex flex-col gap-1">
					{m.options.map((o, i) => (
						<li key={i} className={cn("flex items-start gap-2 rounded-md px-2 py-1 text-sm",
							o.correct ? "bg-[color-mix(in_oklab,var(--lh-success)_12%,transparent)]" : o.chosen ? "bg-[color-mix(in_oklab,var(--lh-error)_10%,transparent)]" : "")}>
							<span className="w-4 shrink-0 font-medium text-muted-foreground">{o.letter ?? "•"}</span>
							<span className={cn("lh-prose min-w-0 flex-1", prose)}><ToolContentResponse>{o.label}</ToolContentResponse></span>
							{(o.chosen || o.correct) && (
								<span className={cn("shrink-0 text-[11px] font-medium", o.correct ? "text-[var(--lh-success)]" : "text-[var(--lh-error)]")}>
									{[o.chosen ? t.yourChoice : "", o.correct ? t.correctMark : ""].filter(Boolean).join(" · ")}
								</span>
							)}
						</li>
					))}
				</ul>
			) : null}
			{m.options?.length && m.dontKnow ? <Section label={t.myAnswer}>{t.dontKnowAnswer}</Section> : null}
			{mine && <Section label={t.myAnswer}><div className={cn("lh-prose whitespace-pre-wrap", prose)}><ToolContentResponse>{mine}</ToolContentResponse></div></Section>}
			{m.thinking && <Section label={t.myThinking}><div className={cn("lh-prose whitespace-pre-wrap text-muted-foreground", prose)}><ToolContentResponse>{m.thinking}</ToolContentResponse></div></Section>}
			{correct && <Section label={t.correctAnswer} tone="good"><div className={cn("lh-prose", prose)}><ToolContentResponse>{correct}</ToolContentResponse></div></Section>}
			{m.explanation && (
				<details className="group">
					<summary className="cursor-pointer text-[11px] font-semibold uppercase tracking-wide text-muted-foreground hover:text-foreground">{isProblem ? t.verdict : t.explanation}</summary>
					<div className={cn("lh-prose mt-1.5 text-sm", prose)}><ToolContentResponse>{m.explanation}</ToolContentResponse></div>
				</details>
			)}
			{m.nodes.length > 0 && (
				<div className="flex flex-wrap items-center gap-1.5 text-xs">
					<span className="text-muted-foreground">{t.concepts}</span>
					{m.nodes.map((n) => <span key={n.id} title={n.statement} className="max-w-[14rem] truncate rounded-full border px-2 py-0.5 text-foreground">{n.name}</span>)}
				</div>
			)}
			<footer className="flex flex-wrap items-center gap-1 border-t pt-2.5">
				<PracticeButton t={t} actions={actions} mistakes={[m]} compact />
				<FlashcardsButton t={t} actions={actions} mistakes={[m]} compact />
				<span className="flex-1" />
				<Button variant="ghost" size="sm" disabled={actions.busy !== null} data-testid="mistake-master" onClick={() => void actions.master(m, !m.masteredAt)}>
					{m.masteredAt ? <RotateCcwIcon className="size-3.5" /> : <CircleCheckBigIcon className="size-3.5" />}
					{m.masteredAt ? t.reopen : t.markMastered}
				</Button>
			</footer>
		</article>
	);
}
