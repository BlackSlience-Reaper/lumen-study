"use client";
/**
 * Thin settings primitives (settings-app wave): the control kit the
 * settings dialog needs. Sections → groups (lifted cards) → rows;
 * everything SSRs clean (render tests pin the sections' markup).
 *
 * The dependency graying (owner, 2026-09-20) follows the graph viewer's
 * render-panel convention: the WHOLE row dims (opacity-40, label and
 * control together) and the control itself locks — the row owns the dim.
 */

import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ComponentPropsWithRef, type ReactNode } from "react";
import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { useSettingsStrings } from "./strings.ts";

/** A lifted rounded card container dividing sibling setting rows with hairlines. */
export function SettingsCard({
	children,
	className,
	testid,
}: {
	children: ReactNode;
	className?: string;
	testid?: string;
}) {
	return (
		<div data-testid={testid} className={cn("lh-settings-card divide-y divide-border/50 overflow-hidden font-prose", className)}>
			{children}
		</div>
	);
}

/** A section block (Claude-style redesign, 2026-12-05): a crisp sans
 *  title, then grouped cards. `onBack` turns the title into a sub-page header
 *  with a back arrow to its parent (Providers › API keys). */
export function SettingsSection({
	title,
	hint,
	children,
	testid,
	onBack,
	backLabel,
}: {
	title: string;
	/** One quiet line under the header — only where it earns its place. */
	hint?: string;
	children: React.ReactNode;
	testid?: string;
	onBack?: () => void;
	/** The parent page's name, read by screen readers on the back arrow. */
	backLabel?: string;
}) {
	const s = useSettingsStrings();
	return (
		<section data-testid={testid} className="lh-settings-pane px-8 pt-6 pb-9">
			<div className="flex items-center gap-2">
				{onBack && <button type="button" onClick={onBack} aria-label={s.backTo(backLabel ?? "")} data-testid="settings-back"
					className="lh-press -ml-1.5 flex size-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground">
					<ChevronLeftIcon aria-hidden="true" className="size-4" strokeWidth={1.75} />
				</button>}
				<h2 className="font-prose text-[17px] font-semibold tracking-[-0.01em] text-foreground">{title}</h2>
			</div>
			{hint && <p className="mt-1 font-prose text-[13px] leading-relaxed text-muted-foreground">{hint}</p>}
			<div className="mt-5 flex flex-col gap-5">{children}</div>
		</section>
	);
}

/** A labeled sub-group inside a section (owner, 2026-09-20: clear
 *  separation — Models / Tools / Prompts read as distinct lifted cards). */
export function SettingsGroup({
	label,
	hint,
	children,
	testid,
	cardClassName,
	action,
}: {
	label: string;
	hint?: ReactNode;
	children: React.ReactNode;
	testid?: string;
	cardClassName?: string;
	/** A control at the right end of the label line (Memory's project picker). */
	action?: ReactNode;
}) {
	const heading = (
		<>
			<p className="text-xs font-medium tracking-[0.01em] text-muted-foreground">{label}</p>
			{hint && <p className="mt-0.5 text-[12.5px] leading-snug text-muted-foreground/80">{hint}</p>}
		</>
	);
	return (
		<div data-testid={testid} className="font-prose">
			{action ? (
				<div className="mb-2 flex items-end justify-between gap-3 px-1">
					<div className="min-w-0">{heading}</div>
					{action}
				</div>
			) : (
				<div className="mb-2 px-1">{heading}</div>
			)}
			<SettingsCard className={cardClassName}>{children}</SettingsCard>
		</div>
	);
}

/** A search hit inside a folded Advanced group raises this number; the
 *  group opens when it changes (0 = no request). */
export const AdvancedRequestContext = createContext(0);

/** The folded "Advanced" group at the bottom of a section (owner
 *  2026-12-06: the tuning knobs stay out of the way). Its rows stay mounted
 *  while folded, so drafts and loaded data survive a fold. Controlled when
 *  `open`/`onOpenChange` are given. */
export function SettingsAdvanced({
	children,
	open: controlled,
	onOpenChange,
	testid = "settings-advanced",
}: {
	children: ReactNode;
	open?: boolean;
	onOpenChange?: (open: boolean) => void;
	testid?: string;
}) {
	const s = useSettingsStrings();
	const request = useContext(AdvancedRequestContext);
	const [own, setOwn] = useState(false);
	const open = controlled ?? own;
	const setOpen = (next: boolean) => { setOwn(next); onOpenChange?.(next); };
	const setOpenRef = useRef(setOpen);
	setOpenRef.current = setOpen;
	useEffect(() => { if (request > 0) setOpenRef.current(true); }, [request]);
	return (
		<div data-testid={`${testid}-group`} className="mt-1 font-prose">
			<button
				type="button"
				data-testid={testid}
				aria-expanded={open}
				onClick={() => setOpen(!open)}
				className="lh-press flex w-full cursor-pointer items-center gap-2 rounded-lg border border-border/60 bg-(--lh-settings-control-bg)/70 px-3.5 py-2.5 text-left text-xs font-medium text-muted-foreground hover:border-border hover:text-foreground"
			>
				<ChevronRightIcon aria-hidden="true" className={cn("lh-chevron size-3.5 shrink-0", open && "rotate-90 text-(--lh-accent)")} strokeWidth={2} />
				<span>{s.advanced}</span>
			</button>
			<div hidden={!open} data-testid={`${testid}-body`} className={open ? "lh-settings-pane mt-3 flex flex-col gap-4" : undefined}>
				<p className="-mb-1 px-1 text-xs text-muted-foreground/85">{s.advancedHint}</p>
				{children}
			</div>
		</div>
	);
}

/** One label + one control. Label left (with optional muted hint), control
 *  right — the settings row shape. */
export function SettingsRow({
	label,
	hint,
	children,
	testid,
	dimmed,
}: {
	label: string;
	hint?: ReactNode;
	children: React.ReactNode;
	testid?: string;
	/** Dependency graying, graph-view style: the whole row dims when the
	 *  control is inert (parent off, no file yet, …). */
	dimmed?: boolean;
}) {
	return (
		<div data-testid={testid} data-setting-row="" className={cn("lh-setting-row flex items-center justify-between gap-4 px-4 py-3", dimmed && "opacity-40")}>
			<span className="min-w-0">
				<span className="block font-prose text-sm text-foreground">{label}</span>
				{hint && <span className="mt-0.5 block font-prose text-[12.5px] leading-snug text-muted-foreground">{hint}</span>}
			</span>
			{children}
		</div>
	);
}

/** The shared collapsed-menu trigger used by Agent, Appearance, and Dictation.
 * `unavailable` preserves callers that gate clicks without native disabling;
 * `disabled` retains native button semantics where the caller requires them. */
export function SettingsMenuTrigger({
	value, unavailable, disabled, className, ...props
}: Omit<ComponentPropsWithRef<"button">, "value" | "children"> & {
	value: string;
	unavailable?: boolean;
}) {
	const expanded = props["aria-expanded"] === true || props["aria-expanded"] === "true";
	return <button
		type="button"
		{...props}
		disabled={disabled}
		className={cn(
			"lh-press flex h-8 items-center gap-1.5 rounded-md border border-border bg-(--lh-settings-control-bg) px-2.5 font-ui text-xs text-foreground",
			disabled || unavailable
				? "cursor-not-allowed opacity-60"
				: "cursor-pointer hover:border-muted-foreground/60 hover:bg-accent/50",
			expanded && "border-(--lh-accent)/75",
			className,
		)}
	>
		<span className="min-w-0 flex-1 truncate text-left">{value}</span>
		<ChevronDownIcon
			aria-hidden="true"
			strokeWidth={1.75}
			className={cn("lh-chevron size-3.5 shrink-0 text-muted-foreground", expanded && "rotate-180 text-(--lh-accent)")}
		/>
	</button>;
}

export function SettingsSegmentedControl<T extends string>({ label, options, value, disabled, testidPrefix, onChange }: {
	label: string;
	options: readonly { value: T; label: string }[];
	value: T;
	disabled?: boolean;
	testidPrefix?: string;
	onChange: (value: T) => void;
}) {
	const activeIndex = Math.max(0, options.findIndex((option) => option.value === value));
	return <div
		role="radiogroup"
		aria-label={label}
		className="relative inline-grid shrink-0 rounded-lg border border-border/80 bg-(--lh-settings-control-bg) p-0.5"
		style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
	>
		<span
			aria-hidden="true"
			className="lh-segmented-indicator pointer-events-none absolute top-0.5 bottom-0.5 left-0.5 rounded-[6px] bg-accent"
			style={{
				width: `calc((100% - 4px) / ${options.length})`,
				transform: `translateX(${activeIndex * 100}%)`,
			}}
		/>
		{options.map((option) => {
			const active = option.value === value;
			return <button
				key={option.value}
				type="button"
				role="radio"
				aria-checked={active}
				data-testid={testidPrefix ? `${testidPrefix}-${option.value}` : undefined}
				disabled={disabled}
				onClick={() => onChange(option.value)}
				className={cn(
					"relative z-10 flex h-7 cursor-pointer items-center justify-center whitespace-nowrap rounded-[6px] px-3 text-[13px] font-medium transition-colors disabled:cursor-not-allowed",
					active ? "text-foreground" : "text-muted-foreground hover:text-foreground",
				)}
			>
				{option.label}
			</button>;
		})}
	</div>;
}

/** The on/off switch — a tactile button in the switch role. */
export function Toggle({
	checked,
	disabled,
	onChange,
	label,
	discIcon,
	title,
	testid,
}: {
	checked: boolean;
	disabled?: boolean;
	onChange: (next: boolean) => void;
	/** Accessible name for the switch role. */
	label: string;
	/** Optional icon disc (owner round, 2026-10-07): the figure cards' invert
	 *  toggle renders the half-filled contrast circle AS the disc — the icon
	 *  carries the meaning; plain toggles keep the plain disc. */
	discIcon?: ReactNode;
	/** Optional native tooltip on the switch. */
	title?: string;
	/** The test id, when the label is translated (default: from the label). */
	testid?: string;
}) {
	return (
		<button
			type="button"
			role="switch"
			aria-checked={checked}
			aria-label={label}
			{...(title ? { title } : {})}
			disabled={disabled}
			data-testid={testid ?? `toggle-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
			onClick={() => onChange(!checked)}
			className={cn(
				"lh-toggle-track relative h-5 w-9 shrink-0 rounded-full border",
				checked
					? "border-(--lh-accent) bg-(--lh-accent)"
					: "border-border bg-foreground/12",
				disabled ? "cursor-not-allowed" : "cursor-pointer",
			)}
		>
			{discIcon ? (
				<span
					className={cn(
						"lh-toggle-thumb absolute left-0 top-0.5 flex size-3.5 items-center justify-center rounded-full",
						checked ? "translate-x-[18px] text-white" : "translate-x-0.5 text-muted-foreground",
					)}
				>
					{discIcon}
				</span>
			) : (
				<span
					className={cn(
						"lh-toggle-thumb absolute left-0 top-0.5 size-3.5 rounded-full",
						checked ? "translate-x-[18px] bg-white" : "translate-x-0.5 bg-foreground/70",
					)}
				/>
			)}
		</button>
	);
}

/** A thin select — native element, options as given. */
export function ThinSelect({
	value,
	onChange,
	children,
	ariaLabel,
	testid,
	disabled,
}: {
	value: string;
	onChange: (next: string) => void;
	children: React.ReactNode;
	ariaLabel: string;
	testid?: string;
	disabled?: boolean;
}) {
	return (
		<select
			value={value}
			aria-label={ariaLabel}
			data-testid={testid}
			disabled={disabled}
			onChange={(e) => onChange(e.target.value)}
			className={cn(
				"h-8 rounded-md border border-border bg-(--lh-settings-control-bg) px-2.5 font-ui text-xs text-foreground outline-none transition-colors hover:border-muted-foreground/50 focus:border-(--lh-accent)/75",
				disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer",
			)}
		>
			{children}
		</select>
	);
}

/** Shared graph/settings range control; the label and value stay paired. */
export function SettingsSlider({ label, min = 0, max = 100, step, value, display, onChange, disabled, showLabel = true }: {
	label: string;
	min?: number;
	max?: number;
	step?: number;
	value: number;
	display?: string;
	/** SettingsRow supplies the visible label when false. */
	showLabel?: boolean;
	onChange: (value: number) => void;
	disabled?: boolean;
}) {
	const pct = max > min ? Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100)) : 0;
	return <label className={`flex flex-col gap-1.5${disabled ? " opacity-40" : ""}`}>
		<span className="flex items-center justify-between text-[11px] text-muted-foreground">
			{showLabel && label}<span className="tabular-nums font-medium text-foreground/85">{display ?? value}</span>
		</span>
		<input
			type="range"
			aria-label={label}
			min={min}
			max={max}
			step={step}
			value={value}
			disabled={disabled}
			onChange={(e) => onChange(Number(e.target.value))}
			className="lh-slider w-full"
			style={{ background: `linear-gradient(90deg, var(--lh-accent) ${pct}%, color-mix(in oklab, var(--foreground) 14%, transparent) ${pct}%)` }}
		/>
	</label>;
}

/** Internal acknowledgement: false retains a rejected/unsaved draft. */
export type SettingsCommitResult = boolean | Promise<boolean>;

/** A thin hex/text input committing on blur + Enter (settings pace, not
 *  typing pace — every commit is a section PUT). */
export function CommitInput({
	value,
	placeholder,
	onCommit,
	ariaLabel,
	testid,
	type = "text",
	disabled,
	min,
	max,
	step,
}: {
	/** "" = unset (the factory default). Mirrors the STORED record —
	 *  after a clamped/normalized commit this flows back and the field
	 *  snaps to the stored truth (owner repro: a negative size kept
	 *  displaying "-5" while 12 was stored). */
	value: string;
	placeholder?: string;
	onCommit: (next: string) => SettingsCommitResult;
	ariaLabel: string;
	testid?: string;
	type?: "text" | "number";
	disabled?: boolean;
	min?: number;
	max?: number;
	step?: number;
}) {
	// Keep the native editing buffer: number inputs can display an incomplete
	// token while exposing value="" and badInput=true. Writing a controlled
	// value back on blur/render would erase text we cannot reconstruct.
	const [initialValue] = useState(value);
	const [, renderAcknowledgement] = useState(0);
	const input = useRef<HTMLInputElement>(null);
	const dirty = useRef(false);
	const revision = useRef(0);
	const latestCommit = useRef(0);
	const pending = useRef(new Set<number>());
	useLayoutEffect(() => {
		if (!dirty.current && input.current && input.current.value !== value) {
			input.current.value = value;
		}
	});

	const commit = async (element: HTMLInputElement) => {
		if (disabled || !dirty.current || element.validity?.badInput) return;
		const version = revision.current;
		if (pending.current.has(version)) return;
		const next = element.value.trim();
		if (next === value && pending.current.size === 0) {
			dirty.current = false;
			renderAcknowledgement((n) => n + 1);
			return;
		}
		const ticket = ++latestCommit.current;
		pending.current.add(version);
		try {
			const accepted = await onCommit(next);
			if (accepted && input.current === element && revision.current === version && latestCommit.current === ticket) {
				dirty.current = false;
				// Reconcile even when normalization accepted the old canonical value.
				renderAcknowledgement((n) => n + 1);
			}
		} catch {
			// Domain adapters own error presentation; a rejected save keeps text.
		} finally {
			pending.current.delete(version);
		}
	};
	return (
		<input
			ref={input}
			type={type}
			defaultValue={initialValue}
			placeholder={placeholder}
			aria-label={ariaLabel}
			data-testid={testid}
			disabled={disabled}
			min={min}
			max={max}
			step={step}
			onInput={() => {
				dirty.current = true;
				revision.current++;
			}}
			onBlur={(e) => { void commit(e.currentTarget); }}
			onKeyDown={(e) => {
				if (e.key === "Enter") e.currentTarget.blur();
				if (e.key === "Escape") {
					e.preventDefault();
					e.stopPropagation();
					e.currentTarget.blur();
				}
			}}
			className="h-8 w-40 rounded-md border border-border bg-(--lh-settings-control-bg) px-2.5 font-ui text-xs text-foreground outline-none transition-colors placeholder:text-muted-foreground/60 hover:border-muted-foreground/50 focus:border-(--lh-accent)/75 disabled:cursor-not-allowed disabled:opacity-60"
		/>
	);
}