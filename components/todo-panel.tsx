"use client";

import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { ChevronsLeftIcon, ChevronsRightIcon, CircleCheckIcon, CircleIcon, LoaderCircleIcon } from "lucide-react";
import { ToolContentResponse } from "@/components/ai-elements/message";
import { Hint } from "@/components/ui/hint";
import type { TodoItem } from "@/src/core";
import { useTodoPanelStrings, type TodoPanelStrings } from "@/components/i18n/todo-panel";

/**
 * The teacher's working list (the `todo` tool), in the style of Claude's
 * task list: a filled check for a completed step (muted text), a spinning
 * ring and bright text for the step in progress, a hollow circle for a
 * pending one. Only the latest list shows.
 *
 * It sits at the session area's left edge (owner, 2026-12-11; it was
 * pinned above the composer, and at the transcript's end while a question
 * owned the dock), still while the transcript scrolls. Open, it floats
 * over the text's left margin and does not move the text; folded, it is
 * one column of status icons, each naming its step on hover, that opens
 * on a click. Open by default; the learner's choice holds on this device
 * for every session, like the sidebar. A finished list stays as it is
 * until the teacher writes a new one.
 */

/** "1" once the learner folds the list to its column, "0" once they open it. */
export const TODO_RAIL_FOLDED_KEY = "lh:todo-rail-folded";
const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** The learner's fold choice, read after mount (the server renders it open). */
export function useTodoRailFolded(): [boolean, (folded: boolean) => void] {
	const [folded, setFolded] = useState(false);
	useIsoLayoutEffect(() => {
		try { setFolded(window.localStorage.getItem(TODO_RAIL_FOLDED_KEY) === "1"); } catch { /* storage denied */ }
	}, []);
	const set = useCallback((next: boolean) => {
		setFolded(next);
		try { window.localStorage.setItem(TODO_RAIL_FOLDED_KEY, next ? "1" : "0"); } catch { /* storage denied */ }
	}, []);
	return [folded, set];
}

/** The session's list, with the remembered fold. `bottomClearance`: the
 *  height at the area's bottom it must stay above (the dock). */
export function SessionTodoRail({ items, bottomClearance = 0 }: { items: readonly TodoItem[] | null; bottomClearance?: number }) {
	const [folded, setFolded] = useTodoRailFolded();
	return <TodoRail items={items} folded={folded} onFold={setFolded} bottomClearance={bottomClearance} />;
}

export function TodoRail({ items, folded, onFold, bottomClearance = 0 }: {
	items: readonly TodoItem[] | null;
	folded: boolean;
	onFold: (folded: boolean) => void;
	bottomClearance?: number;
}) {
	const t = useTodoPanelStrings();
	if (!items || items.length === 0) return null;
	// Top and bottom gaps of 12px: a long list scrolls inside the rail.
	const maxHeight = `calc(100% - ${bottomClearance + 24}px)`;
	if (folded) {
		return (
			<nav aria-label={t.label} data-testid="todo-rail" data-folded=""
				className="pointer-events-auto absolute left-3 top-3 z-10 flex w-8 flex-col items-center rounded-full border bg-card/90 py-1 backdrop-blur"
				style={{ maxHeight }}>
				<ol className="flex min-h-0 flex-col items-center gap-0.5 overflow-y-auto">
					{items.map((item, index) => (
						<li key={index}>
							<Hint label={item.content} side="right">
								<button type="button" data-testid="todo-rail-step" onClick={() => onFold(false)}
									aria-label={`${statusName(item, t)}: ${item.content}`}
									className="flex size-6 items-center justify-center rounded-full transition-colors hover:bg-accent">
									<StatusIcon item={item} t={t} />
								</button>
							</Hint>
						</li>
					))}
				</ol>
				<Hint label={t.expand} side="right">
					<button type="button" data-testid="todo-rail-toggle" onClick={() => onFold(false)} aria-label={t.expand}
						className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground">
						<ChevronsRightIcon aria-hidden="true" className="size-3.5" />
					</button>
				</Hint>
			</nav>
		);
	}
	return (
		<nav aria-label={t.label} data-testid="todo-rail"
			className="group/todo pointer-events-auto absolute left-3 top-3 z-10 flex w-60 max-w-[calc(100%-1.5rem)] flex-col rounded-xl border bg-card/90 text-sm backdrop-blur"
			style={{ maxHeight }}>
			<button type="button" data-testid="todo-rail-toggle" onClick={() => onFold(true)} aria-label={t.collapse}
				className="absolute right-1.5 top-1.5 z-10 rounded p-0.5 text-muted-foreground opacity-0 transition-opacity hover:text-foreground focus-visible:opacity-100 group-hover/todo:opacity-100">
				<ChevronsLeftIcon aria-hidden="true" className="size-3.5" />
			</button>
			<ol className="flex min-h-0 flex-col gap-1.5 overflow-y-auto px-3.5 py-2.5 pr-7">
				{items.map((item, index) => <TodoRow key={index} item={item} t={t} />)}
			</ol>
		</nav>
	);
}

function statusName(item: TodoItem, t: TodoPanelStrings): string {
	return item.status === "completed" ? t.completed : item.status === "in_progress" ? t.inProgress : t.pending;
}

function StatusIcon({ item, t }: { item: TodoItem; t: TodoPanelStrings }) {
	return item.status === "completed"
		? <CircleCheckIcon aria-label={t.completed} className="mt-px size-4 shrink-0 fill-muted-foreground text-card" />
		: item.status === "in_progress"
			? <LoaderCircleIcon aria-label={t.inProgress} className="mt-px size-4 shrink-0 animate-spin text-foreground" />
			: <CircleIcon aria-label={t.pending} className="mt-px size-4 shrink-0 text-muted-foreground/60" />;
}

function TodoRow({ item, t }: { item: TodoItem; t: TodoPanelStrings }) {
	return (
		<li data-testid="todo-rail-row" data-status={item.status} className="flex min-w-0 items-start gap-2.5">
			<StatusIcon item={item} t={t} />
			{/* Same Markdown/math rendering as the question cards: `$U_{GD}$` renders as math. */}
			<span className={`min-w-0 ${item.status === "in_progress" ? "text-foreground" : "text-muted-foreground"}`}>
				<ToolContentResponse className="inline [&>p:first-child]:inline [&>p:first-child]:m-0">{item.content}</ToolContentResponse>
			</span>
		</li>
	);
}
