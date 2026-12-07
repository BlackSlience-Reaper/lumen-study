"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { fuzzyScore } from "@/src/core";

/** The model picker's search, arrow-walk, row styling and scrolling machine.
 * Models and dictation languages supply only their catalog and row content.
 * The caller owns the shared MenuShell and dismissal behavior. */
export interface MenuSection { key: string; label: string }

export function SearchMenuList<T, G extends MenuSection = MenuSection>({
	items, itemKey, searchTerms, compare, prioritize, idleFilter, section, compareSections, isSelected, onPick, renderItem, rowAction,
	searchTestid, listTestid, optionTestid, placeholder, ariaLabel, loading, empty,
	disabled = false,
}: {
	items: readonly T[] | undefined;
	itemKey: (item: T) => string;
	searchTerms: (item: T) => string[];
	compare?: (a: T, b: T) => number;
	/** Optional grouping key: items it answers true (or a higher number) for
	 *  sort ahead of the rest, fuzzy rank still deciding within each group (a
	 *  stable partition, never a filter — nothing is hidden). */
	prioritize?: (item: T) => boolean | number;
	/** Optional narrowing that applies ONLY while the search field is empty:
	 *  typing always searches every item. */
	idleFilter?: (item: T) => boolean;
	/** Optional headed sections. Each keeps its items in rank order. With an
	 *  empty search the sections follow `compareSections`; while searching,
	 *  the section holding the best match comes first, so Enter still picks
	 *  the best match. */
	section?: (item: T) => G;
	compareSections?: (a: G, b: G) => number;
	isSelected: (item: T) => boolean;
	onPick: (item: T) => void;
	renderItem: (item: T) => ReactNode;
	/** Optional control rendered beside the row, outside its pick button. */
	rowAction?: (item: T) => ReactNode;
	searchTestid: string;
	listTestid: string;
	optionTestid: (item: T) => string;
	placeholder: string;
	ariaLabel?: string;
	loading?: string;
	empty: string;
	disabled?: boolean;
}) {
	const [query, setQuery] = useState("");
	const [menuIdx, setMenuIdx] = useState<number | null>(null);
	const searchRef = useRef<HTMLInputElement>(null);
	const listRef = useRef<HTMLUListElement>(null);

	useEffect(() => { searchRef.current?.focus(); }, []);
	useEffect(() => {
		if (menuIdx === null) return;
		listRef.current?.querySelector(`[data-idx="${menuIdx}"]`)?.scrollIntoView({ block: "nearest" });
	}, [menuIdx]);

	const idle = query.trim() === "";
	const ranked = (items ?? [])
		.filter((item) => !idle || !idleFilter || idleFilter(item))
		.map((item) => ({ item, score: fuzzyScore(query, ...searchTerms(item)) }))
		.filter((result) => result.score !== null)
		.sort(
			(a, b) =>
				(prioritize ? Number(prioritize(b.item)) - Number(prioritize(a.item)) : 0) ||
				b.score! - a.score! ||
				(compare?.(a.item, b.item) ?? 0),
		)
		.map(({ item }) => item);
	const sections = section ? sectioned(ranked, section, idle ? compareSections : undefined) : undefined;
	const results = sections ? sections.flatMap((s) => s.items) : ranked;
	// The heading above each section's first row, by that row's index.
	const headings = new Map<number, MenuSection>();
	let offset = 0;
	for (const s of sections ?? []) { headings.set(offset, s.section); offset += s.items.length; }

	return <>
		<input
			type="text"
			ref={searchRef}
			data-testid={searchTestid}
			aria-label={ariaLabel}
			value={query}
			disabled={disabled}
			onChange={(event) => { setQuery(event.target.value); setMenuIdx(null); }}
			onKeyDown={(event) => {
				if (event.key === "ArrowDown" || event.key === "ArrowUp") {
					event.preventDefault();
					event.stopPropagation();
					if (disabled || results.length === 0) return;
					setMenuIdx((i) => event.key === "ArrowDown"
						? Math.min((i ?? -1) + 1, results.length - 1)
						: Math.max((i ?? results.length) - 1, 0));
				} else if (event.key === "Enter") {
					const chosen = results[menuIdx ?? 0];
					if (!disabled && chosen !== undefined) {
						event.preventDefault();
						event.stopPropagation();
						onPick(chosen);
					}
				}
			}}
			placeholder={placeholder}
			className="lh-input mb-1.5 w-full rounded-lg border bg-background px-2 py-1.5 text-foreground outline-none focus:ring-1 focus:ring-ring"
		/>
		{!items && loading && <div className="px-2 py-3 text-center text-muted-foreground">{loading}</div>}
		{items && results.length === 0 && <div className="px-2 py-3 text-center text-muted-foreground">{empty}</div>}
		<ul ref={listRef} data-testid={listTestid} className="flex max-h-72 flex-col overflow-y-auto px-1">
			{results.map((item, i) => [
				headings.has(i) && <li
					key={`section:${headings.get(i)!.key}`}
					role="presentation"
					data-testid={`${listTestid}-section`}
					className="px-2 pb-0.5 pt-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground first:pt-0.5"
				>{headings.get(i)!.label}</li>,
				<li key={itemKey(item)} className={rowAction ? "flex items-center gap-1.5 pr-1" : undefined}>
				<button
					type="button"
					data-testid={optionTestid(item)}
					data-idx={i}
					disabled={disabled}
					onClick={() => onPick(item)}
					className={`flex w-full ${rowAction ? "min-w-0 " : ""}flex-col gap-0.5 rounded-lg px-2 py-1.5 text-left outline-none transition-colors hover:bg-accent ${
						i === menuIdx ? "bg-accent/40 ring-1 ring-inset ring-border" : ""
					}${isSelected(item) && i !== menuIdx ? " bg-muted/60" : ""}`}
				>{renderItem(item)}</button>
				{rowAction?.(item)}
			</li>])}
		</ul>
	</>;
}

/** Split rank-ordered items into sections, keeping rank order inside each.
 *  With `order`, sections follow it; without, the section whose first item
 *  ranks highest comes first. */
function sectioned<T, G extends MenuSection>(ranked: readonly T[], section: (item: T) => G, order?: (a: G, b: G) => number) {
	const byKey = new Map<string, { section: G; items: T[] }>();
	for (const item of ranked) {
		const s = section(item);
		const entry = byKey.get(s.key) ?? byKey.set(s.key, { section: s, items: [] }).get(s.key)!;
		entry.items.push(item);
	}
	const list = [...byKey.values()];
	return order ? list.sort((a, b) => order(a.section, b.section)) : list;
}
