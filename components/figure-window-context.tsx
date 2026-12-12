"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from "react";
import { ImageIcon, PanelTopOpenIcon, PenLine, Shapes, SlidersHorizontal, Workflow } from "lucide-react";
import { cn } from "@/lib/utils";
import { useFigureStrings } from "@/components/i18n/figures";
import { useAppLocale } from "@/components/app-locale";
import type { JobRecord, LhMessage, LhViewMessage } from "@/src/core";
import { FIGURE_COMMENT_LANGUAGES } from "@/components/figure-comment";
import { sourceMessageIdOf } from "@/components/render-failure-report";
import { figureWindowItems, newestArrival, type FigureWindowItem, type FigureWindowKind } from "@/components/figure-window-items";

/**
 * THE FIGURE WINDOW's seam (components/figure-window-items.ts explains the
 * feature): the session's chat page provides the controller; the
 * transcript's figures, demos, shown images and teacher-drawn diagrams read
 * it and render one line each instead of the item itself. Without a
 * controller (previews, tests, other surfaces) they render inline as before.
 */

export interface FigureWindowApi {
	/** Every item, in transcript order. */
	items: readonly FigureWindowItem[];
	/** The item the window shows; null while it is closed. */
	current: FigureWindowItem | null;
	itemOf: (key: string) => FigureWindowItem | undefined;
	show: (item: FigureWindowItem) => void;
	/** Show the item, or close the window when it already shows it. */
	toggle: (item: FigureWindowItem) => void;
	close: () => void;
}

export const FigureWindowContext = createContext<FigureWindowApi | null>(null);

export function useFigureWindow(): FigureWindowApi | null {
	return useContext(FigureWindowContext);
}

/** True inside the teacher's own text in the transcript (TranscriptText):
 *  only there does a diagram fence become a line. Question content, side
 *  answers and the assistant's notes keep their diagrams inline. */
export const TeacherTextContext = createContext(false);

/** Every language a diagram item can have: what the transcript had at
 *  mount is scanned with all of them, so plugins registering late never
 *  read as new diagrams. */
export const ALL_DIAGRAM_LANGUAGES: ReadonlySet<string> = FIGURE_COMMENT_LANGUAGES;

/** The languages that draw a diagram here: mermaid (built in) and the
 *  figure languages an installed plugin renders. */
export function diagramLanguages(pluginLanguages: readonly string[]): ReadonlySet<string> {
	return new Set(["mermaid", ...pluginLanguages.filter((language) => FIGURE_COMMENT_LANGUAGES.has(language))]);
}

/**
 * The chat page's window state. Items already in the record when the
 * session opened are history; an item that appears later (a delivery, a
 * shown image, a diagram fence that just closed, a figure or demo the
 * teacher just dispatched) opens the window on it. A delivered figure
 * takes its drawing's place in the same render, so a window showing the
 * drawing turns to the result. What is open is not saved: a session switch
 * remounts the page.
 */
export function useFigureWindowState({ record, view, languages, streamingMessageId, jobs = [] }: {
	record: readonly LhMessage[];
	view: readonly LhViewMessage[];
	languages: ReadonlySet<string>;
	streamingMessageId: string | null;
	/** The session's background jobs: figures and demos being made show as
	 *  drawings, finished ones before their delivery (figure-window-items.ts jobItems). */
	jobs?: readonly JobRecord[];
}): FigureWindowApi {
	const locale = useAppLocale();
	// The figure and demo jobs this page saw running: only their failures show.
	const watched = useMemo(() => new Set<string>(), []);
	for (const job of jobs) if (job.status === "running" && (job.kind === "visual" || job.kind === "demo")) watched.add(job.id);
	const items = useMemo(
		() => figureWindowItems({ record, view, figureLanguages: languages, streamingMessageId, locale, jobs, watched }),
		[record, view, languages, streamingMessageId, locale, jobs, watched],
	);
	const seenRef = useRef<Set<string> | null>(null);
	if (seenRef.current === null) {
		seenRef.current = new Set(figureWindowItems({ record, view, figureLanguages: ALL_DIAGRAM_LANGUAGES, streamingMessageId }).map((item) => item.key));
	}
	const [currentKey, setCurrentKey] = useState<string | null>(null);
	// An item opened from its line that the list does not know (a mismatch
	// between the scan and the renderer must not leave the line dead).
	const [loose, setLoose] = useState<FigureWindowItem | null>(null);
	const byKey = useMemo(() => new Map(items.map((item) => [item.key, item])), [items]);

	useEffect(() => {
		const seen = seenRef.current!;
		const arrived = newestArrival(items, seen);
		for (const item of items) seen.add(item.key);
		if (arrived) {
			setCurrentKey(arrived.key);
			setLoose(null);
		}
	}, [items]);

	const itemOf = useCallback((key: string) => byKey.get(key), [byKey]);
	const show = useCallback((item: FigureWindowItem) => {
		setCurrentKey(item.key);
		setLoose(byKey.has(item.key) ? null : item);
	}, [byKey]);
	const close = useCallback(() => setCurrentKey(null), []);
	const current = currentKey === null ? null : byKey.get(currentKey) ?? (loose?.key === currentKey ? loose : null);
	const toggle = useCallback((item: FigureWindowItem) => {
		if (current?.key === item.key) close();
		else show(item);
	}, [current, close, show]);
	return useMemo(() => ({ items, current, itemOf, show, toggle, close }), [items, current, itemOf, show, toggle, close]);
}

/** What an item puts in the window: its own buttons (the title bar's right
 *  side), an optional notice under the title bar, and the content. */
export interface FigureWindowSlots {
	controls?: ReactNode;
	notice?: ReactNode;
	body: ReactNode;
}

/** Each kind's window content: the window lays out the slots; `stage` is
 *  the content area's size in CSS px (0 × 0 before the first measure). */
export interface FigureWindowBodyProps<T extends FigureWindowItem> {
	item: T;
	stage: { w: number; h: number };
	layout: (slots: FigureWindowSlots) => ReactNode;
}

/** The title bar's icon buttons. */
export const FIGURE_WINDOW_BUTTON = "flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-40";

export const FIGURE_WINDOW_ICONS: Record<FigureWindowKind, ComponentType<{ className?: string; "aria-hidden"?: boolean }>> = {
	figure: Shapes,
	demo: SlidersHorizontal,
	image: ImageIcon,
	diagram: Workflow,
	drawing: PenLine,
};

/** "Demo" and "Image" lead their own names; "Figure 2" and "Diagram 3" already say what they are. */
export const FIGURE_WINDOW_TAGS: Partial<Record<FigureWindowKind, string>> = { demo: "Demo", image: "Image", drawing: "Drawing" };

/**
 * The item's place in the transcript: one line — icon, name, and whether
 * the window shows it. A click shows it in the window; a second click, while
 * the window shows it, closes the window.
 */
export function FigureWindowRow({ item, testId }: { item: FigureWindowItem; testId?: string }): ReactNode {
	const api = useFigureWindow();
	if (!api) return null;
	const known = api.itemOf(item.key) ?? item;
	const showing = api.current?.key === item.key;
	const Icon = FIGURE_WINDOW_ICONS[item.kind];
	const t = useFigureStrings();
	const tag = (t.tags ?? FIGURE_WINDOW_TAGS)[item.kind];
	return (
		<button
			type="button"
			data-testid={testId ?? "figure-window-row"}
			data-item-kind={item.kind}
			aria-pressed={showing}
			title={showing ? t.closeFigureWindow : t.showInFigureWindow}
			onClick={(event) => {
				// A diagram's message is only known from where its line sits.
				const messageId = known.kind === "diagram" && !known.messageId ? sourceMessageIdOf(event.currentTarget) : undefined;
				api.toggle(known.kind === "diagram" && messageId ? { ...known, messageId } : known);
			}}
			className={cn(
				"my-2 flex w-fit max-w-full items-center gap-2 rounded-lg border px-2.5 py-1 text-left text-sm transition-colors hover:bg-muted",
				showing ? "border-primary/40 bg-muted" : "bg-muted/40",
			)}
		>
			<Icon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
			{tag && <span className="shrink-0 text-xs font-medium uppercase tracking-wide text-muted-foreground">{tag}</span>}
			<span className="min-w-0 truncate font-medium text-foreground">{known.name}</span>
			<span className={cn("ml-1 flex shrink-0 items-center gap-1 text-xs", showing ? "text-primary" : "text-muted-foreground")}>
				<PanelTopOpenIcon aria-hidden className="size-3.5" />
				{showing ? t.rowShowing : t.rowOpen}
			</span>
		</button>
	);
}
