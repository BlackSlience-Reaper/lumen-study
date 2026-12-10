"use client";

import { useEffect, useState } from "react";
import { ChevronDownIcon, CircleCheckIcon, CircleIcon, LoaderCircleIcon } from "lucide-react";
import { ToolContentResponse } from "@/components/ai-elements/message";
import { todoFinished, type TodoItem } from "@/src/core";
import { useTodoPanelStrings } from "@/components/i18n/todo-panel";

/**
 * The teacher's working list (the `todo` tool), pinned above the composer
 * in the style of Claude's task list: a filled check for a completed step
 * (muted text), a spinning ring and bright text for the step in progress, a
 * hollow circle for a pending one. Only the latest list shows. It folds to
 * one line once every item is completed, and opens again when a new
 * unfinished list arrives.
 */
export function TodoPanel({ items }: { items: readonly TodoItem[] | null }) {
	const t = useTodoPanelStrings();
	const finished = items ? todoFinished(items) : false;
	const [open, setOpen] = useState(!finished);
	// A list that becomes finished folds; one that is unfinished again opens.
	useEffect(() => { setOpen(!finished); }, [finished]);
	if (!items || items.length === 0) return null;
	const current = items.find((item) => item.status === "in_progress");
	return (
		<div data-testid="todo-panel" className="group/todo pointer-events-auto relative mb-2 rounded-xl border bg-card/90 px-3.5 py-2.5 text-sm backdrop-blur">
			<button
				type="button"
				onClick={() => setOpen((value) => !value)}
				aria-expanded={open}
				aria-label={open ? t.collapse : t.expand}
				className={`absolute right-2 top-2 rounded p-0.5 text-muted-foreground transition-opacity hover:text-foreground ${open ? "opacity-0 focus-visible:opacity-100 group-hover/todo:opacity-100" : ""}`}
			>
				<ChevronDownIcon aria-hidden="true" className={`size-3.5 transition-transform ${open ? "rotate-180" : ""}`} />
			</button>
			{open ? (
				<ol className="flex flex-col gap-1.5 pr-5">
					{items.map((item, index) => <TodoRow key={index} item={item} />)}
				</ol>
			) : (
				<button type="button" onClick={() => setOpen(true)} className="flex w-full min-w-0 items-center gap-2.5 pr-5 text-left">
					{current
						? <TodoRow item={current} as="span" />
						: <TodoRow item={{ content: t.tasksCompleted(items.length), status: "completed" }} as="span" />}
				</button>
			)}
		</div>
	);
}

function TodoRow({ item, as = "li" }: { item: TodoItem; as?: "li" | "span" }) {
	const t = useTodoPanelStrings();
	const Tag = as;
	return (
		<Tag className="flex min-w-0 items-start gap-2.5">
			{item.status === "completed"
				? <CircleCheckIcon aria-label={t.completed} className="mt-px size-4 shrink-0 fill-muted-foreground text-card" />
				: item.status === "in_progress"
					? <LoaderCircleIcon aria-label={t.inProgress} className="mt-px size-4 shrink-0 animate-spin text-foreground" />
					: <CircleIcon aria-label={t.pending} className="mt-px size-4 shrink-0 text-muted-foreground/60" />}
			{/* Same Markdown/math rendering as the question cards: `$U_{GD}$` renders as math. */}
			<span className={`min-w-0 ${item.status === "in_progress" ? "text-foreground" : "text-muted-foreground"}`}>
				<ToolContentResponse className="inline [&>p:first-child]:inline [&>p:first-child]:m-0">{item.content}</ToolContentResponse>
			</span>
		</Tag>
	);
}
