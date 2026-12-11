"use client";
/**
 * The Appearance + Graph sections (thin settings wave).
 *
 * Appearance controls resolve against the factory in the provider; writes
 * PUT the whole appearance section and hand the delta back so the CSS
 * variables move IMMEDIATELY (the section's whole point — it must DO
 * something). Theme wave (2026-11-04; two Claude themes since 2026-12-05): the
 * theme cards (./theme-cards.tsx) sit on top and sets every color; the "Colors" block below holds one
 * hex override per theme color (empty = the theme's), kept across theme
 * switches; "Typography" holds the type knobs. Hex inputs commit on
 * blur/Enter.
 *
 * Graph graying (owner, 2026-09-20) follows the graph viewer's render-panel
 * convention: the whole row dims when a parent is off (stored values
 * persist but resolve inert — the switch shows stored, the dim effective).
 *
 * Overrides live in two homes by design: `background` and
 * `mdRendering.boldColor/italicColor` keep their pre-theme keys (existing
 * records keep their colors); the other nine sit in `colors`. core/
 * themes.ts effectiveColors is the one place they merge.
 */

import { useEffect, useRef, useState } from "react";
import {
	DISCLOSURE_KINDS,
	DISCLOSURES,
	EXTRACTION_CHUNK_TOKENS_FLOOR,
	TRANSCRIPT_WIDTH_MAX_REM,
	TRANSCRIPT_WIDTH_MIN_REM,
	TRANSCRIPT_WIDTH_STEP_REM,
	resolveSettings,
	FACTORY_SETTINGS,
	THEME_COLOR_KEYS,
	type AppearanceSettings,
	type DisclosureKind,
	type GraphSettings,
	type ThemeColorKey,
} from "@/src/core";
import { useAppearance } from "./appearance.tsx";
import { ThemeCards } from "./theme-cards.tsx";
import { CommitInput, SettingsAdvanced, SettingsCard, SettingsGroup, SettingsRow, Toggle } from "./controls.tsx";
import { useSettingsStrings } from "./strings.ts";
import type { ReactNode } from "react";

/** The slider position past the last width step: Full (no cap). */
const TRANSCRIPT_FULL_POSITION = TRANSCRIPT_WIDTH_MAX_REM + TRANSCRIPT_WIDTH_STEP_REM;

/** The transcript width's label: px at the root's 16px rem, or Full.
 *  Exported for tests. */
export function transcriptWidthLabel(rem: number | null, full = "Full"): string {
	return rem === null ? full : `${rem * 16}px`;
}

/**
 * Transcript width: a slider whose last position is Full. The thumb moves
 * a local draft while dragging; the section PUT happens once, on the
 * native `change` (release / keyboard step) — not one write per tick.
 */
function TranscriptWidthSlider({ value, onCommit }: { value: number | null; onCommit: (rem: number | null) => void }) {
	const s = useSettingsStrings();
	const position = value ?? TRANSCRIPT_FULL_POSITION;
	const [draft, setDraft] = useState(position);
	const inputRef = useRef<HTMLInputElement>(null);
	const commitRef = useRef(onCommit);
	commitRef.current = onCommit;
	useEffect(() => setDraft(position), [position]);
	useEffect(() => {
		const input = inputRef.current;
		if (!input) return;
		const onChange = () => {
			const next = Number(input.value);
			commitRef.current(next >= TRANSCRIPT_FULL_POSITION ? null : next);
		};
		input.addEventListener("change", onChange);
		return () => input.removeEventListener("change", onChange);
	}, []);
	const draftRem = draft >= TRANSCRIPT_FULL_POSITION ? null : draft;
	const pct = ((draft - TRANSCRIPT_WIDTH_MIN_REM) / (TRANSCRIPT_FULL_POSITION - TRANSCRIPT_WIDTH_MIN_REM)) * 100;
	return (
		<span className="flex items-center gap-3">
			<input
				ref={inputRef}
				type="range"
				aria-label={s.sessionWidth}
				aria-valuetext={transcriptWidthLabel(draftRem, s.widthFull)}
				data-testid="input-transcript-width"
				min={TRANSCRIPT_WIDTH_MIN_REM}
				max={TRANSCRIPT_FULL_POSITION}
				step={TRANSCRIPT_WIDTH_STEP_REM}
				value={draft}
				onChange={(e) => setDraft(Number(e.target.value))}
				className="lh-slider w-40"
				style={{ background: `linear-gradient(90deg, var(--lh-accent) ${pct}%, color-mix(in oklab, var(--foreground) 14%, transparent) ${pct}%)` }}
			/>
			<span data-testid="transcript-width-value" className="w-12 text-right font-ui text-xs tabular-nums text-muted-foreground">{transcriptWidthLabel(draftRem, s.widthFull)}</span>
		</span>
	);
}

/** The legacy test ids of the three pre-theme rows (kept stable). */
const LEGACY_TESTIDS: Partial<Record<ThemeColorKey, string>> = {
	background: "input-background",
	bold: "input-bold-color",
	italic: "input-italic-color",
};

/** The stored override for one theme color ("" = none). Pure — exported
 *  for tests. */
export function colorOverride(appearance: AppearanceSettings | undefined, key: ThemeColorKey): string {
	if (key === "background") return appearance?.background ?? "";
	if (key === "bold") return appearance?.mdRendering?.boldColor ?? "";
	if (key === "italic") return appearance?.mdRendering?.italicColor ?? "";
	return appearance?.colors?.[key] ?? "";
}

/** Compose one override into the section ("" = back to the theme's).
 *  Every other field rides along untouched. Pure — exported for tests. */
export function composeColorOverride(
	appearance: AppearanceSettings | undefined,
	key: ThemeColorKey,
	value: string,
): AppearanceSettings {
	const v = value === "" ? null : value;
	if (key === "background") return { ...appearance, background: v };
	if (key === "bold") return { ...appearance, mdRendering: { ...appearance?.mdRendering, boldColor: v } };
	if (key === "italic") return { ...appearance, mdRendering: { ...appearance?.mdRendering, italicColor: v } };
	const colors = { ...appearance?.colors };
	if (v === null) delete colors[key];
	else colors[key] = v;
	return { ...appearance, colors };
}

/** "Reset all": every color back to the theme's; type knobs untouched. */
export function clearColorOverrides(appearance: AppearanceSettings | undefined): AppearanceSettings {
	const { background: _bg, colors: _colors, ...rest } = appearance ?? {};
	const md = appearance?.mdRendering;
	if (!md) return rest;
	const { boldColor: _b, italicColor: _i, ...mdRest } = md;
	return { ...rest, mdRendering: mdRest };
}

function ColorOverrideRow({
	colorKey,
	value,
	themeColor,
	effective,
	onCommit,
}: {
	colorKey: ThemeColorKey;
	value: string;
	themeColor: string;
	effective: string;
	onCommit: (next: string) => boolean | Promise<boolean>;
}) {
	const s = useSettingsStrings();
	const { label, note } = s.color[colorKey] as { label: string; note?: string };
	const empty = s.themeColor(themeColor);
	return (
		<SettingsRow label={label} hint={note ? `${note} · ${empty}` : empty} testid={`row-color-${colorKey}`}>
			<span className="flex items-center gap-2">
				<span
					aria-hidden
					data-testid={`swatch-${colorKey}`}
					className="size-5 shrink-0 rounded-md ring-1 ring-inset ring-foreground/15"
					style={{ background: effective }}
				/>
				<CommitInput
					value={value}
					placeholder={themeColor}
					ariaLabel={s.hexOf(label)}
					testid={LEGACY_TESTIDS[colorKey] ?? `input-color-${colorKey}`}
					onCommit={onCommit}
				/>
			</span>
		</SettingsRow>
	);
}

export function AppearanceSection({
	appearance,
	onSectionChange,
	beforeAdvanced,
}: {
	/** The record's appearance delta (absent = factory). */
	appearance: AppearanceSettings | undefined;
	/** PUT the whole appearance section; the page re-applies on success. */
	onSectionChange: (next: AppearanceSettings) => boolean | Promise<boolean>;
	/** Rendered between the everyday rows and the folded Advanced group. */
	beforeAdvanced?: ReactNode;
}) {
	const s = useSettingsStrings();
	const { appearance: resolved, activeTheme, colors, themes } = useAppearance();
	const md = appearance?.mdRendering;
	return (
		<>
			<ThemeCards
				themes={themes}
				active={activeTheme}
				onSelect={(id) => onSectionChange({ ...appearance, theme: id })}
			/>
			<SettingsCard>
				<SettingsRow label={s.textSize} hint={`${s.textSizeHint} ${s.now(`${resolved.proseFontSize}px`)}`} testid="row-prose-size">
					<CommitInput
						type="number"
						value={String(appearance?.proseFontSize ?? "")}
						placeholder={String(FACTORY_SETTINGS.appearance.proseFontSize)}
						ariaLabel={s.textSize}
						testid="input-prose-size"
						onCommit={(v) => {
							// Empty = factory default (owner, fix wave): omit the key so the record
							// UNSETS and the field stays empty (absence, not null, is the
							// unset for numbers). Number("") is 0, so the old clamp wrote 12.
							if (v === "") {
								return onSectionChange({ ...appearance, proseFontSize: undefined });
							}
							const n = Number(v);
							if (!Number.isFinite(n)) return false; // bad input: no write, factory stays
							return onSectionChange({ ...appearance, proseFontSize: Math.min(24, Math.max(12, Math.round(n))) });
						}}
					/>
				</SettingsRow>
				<SettingsRow label={s.compactList} hint={s.compactListHint} testid="row-compact-session-list">
					<Toggle
						checked={resolved.compactSessionList}
						label={s.compactList}
						testid="toggle-compact-session-list"
						onChange={(on) => onSectionChange({ ...appearance, compactSessionList: on })}
					/>
				</SettingsRow>
				<SettingsRow label={s.sessionWidth} hint={s.sessionWidthHint} testid="row-transcript-width">
					<TranscriptWidthSlider
						value={resolved.transcriptMaxWidth}
						// Full = null: absence is the factory reading width.
						onCommit={(rem) => { void onSectionChange({ ...appearance, transcriptMaxWidth: rem }); }}
					/>
				</SettingsRow>
				<SettingsRow label={s.fitQuestions} hint={s.fitQuestionsHint} testid="row-adaptive-questions">
					<Toggle
						checked={resolved.adaptiveQuestions}
						label={s.fitQuestions}
						testid="toggle-adapt-question-layout"
						onChange={(on) => onSectionChange({ ...appearance, adaptiveQuestions: on })}
					/>
				</SettingsRow>
				<SettingsRow label={s.showTelemetry} hint={s.showTelemetryHint} testid="row-show-telemetry">
					<Toggle
						checked={resolved.showTelemetry}
						label={s.showTelemetry}
						testid="toggle-show-telemetry"
						onChange={(on) => onSectionChange({ ...appearance, showTelemetry: on })}
					/>
				</SettingsRow>
			</SettingsCard>
			{beforeAdvanced}
			<SettingsAdvanced testid="appearance-advanced">
				<div data-testid="group-colors" className="lh-settings-card flex flex-col gap-3 p-4">
					<div className="flex items-end justify-between gap-4">
						<p className="text-xs font-medium text-muted-foreground">
							<span className="block text-foreground">{s.colors}</span>
							<span className="mt-0.5 block font-normal text-muted-foreground">{s.colorsHint}</span>
						</p>
						<button
							type="button"
							data-testid="colors-reset"
							onClick={() => onSectionChange(clearColorOverrides(appearance))}
							className="lh-press h-7 shrink-0 cursor-pointer rounded-md border border-border px-2.5 font-ui text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
						>
							{s.resetAll}
						</button>
					</div>
					<div className="-mx-4 grid grid-cols-2 divide-y divide-border/40 border-t border-border/50">
						{THEME_COLOR_KEYS.map((key) => (
							<ColorOverrideRow
								key={key}
								colorKey={key}
								value={colorOverride(appearance, key)}
								themeColor={activeTheme.colors[key]}
								effective={colors[key]}
								onCommit={(v) => onSectionChange(composeColorOverride(appearance, key, v))}
							/>
						))}
					</div>
				</div>
				<SettingsCard>
					<SettingsRow label={s.ligatures} hint={s.ligaturesHint} testid="row-code-ligatures">
						<Toggle
							checked={resolved.codeLigatures}
							label={s.ligatures}
							testid="toggle-code-ligatures"
							onChange={(on) => onSectionChange({ ...appearance, codeLigatures: on })}
						/>
					</SettingsRow>
					<SettingsRow label={s.headingWeight} hint={`${s.headingWeightHint} ${s.now(String(resolved.mdRendering.headingWeight))}`} testid="row-heading-weight">
						<CommitInput
							type="number"
							value={String(md?.headingWeight ?? "")}
							placeholder="900"
							ariaLabel={s.headingWeight}
							testid="input-heading-weight"
							onCommit={(v) => {
								// Empty = factory default: absence is the unset representation.
								if (v === "") {
									return onSectionChange({ ...appearance, mdRendering: { ...md, headingWeight: undefined } });
								}
								const n = Number(v);
								if (!Number.isFinite(n)) return false;
								return onSectionChange({
									...appearance,
									mdRendering: { ...md, headingWeight: Math.min(900, Math.max(100, Math.round(n))) },
								});
							}}
						/>
					</SettingsRow>
				</SettingsCard>
			</SettingsAdvanced>
		</>
	);
}

/** The test ids the three switches had under their English labels. */
const EXPAND_TESTID: Record<DisclosureKind, string> = {
	userThinking: "toggle-your-thinking",
	why: "toggle-why-explanations",
	agentThinking: "toggle-agent-thinking",
};

export function StartExpandedSwitches({ onToggle }: { onToggle: (kind: DisclosureKind) => void }) {
	const s = useSettingsStrings();
	const { appearance } = useAppearance();
	return (
		<SettingsGroup label={s.openByDefault}>
			{DISCLOSURE_KINDS.map((kind) => {
				const text = s.disclosure[kind] ?? { label: DISCLOSURES[kind].label, hint: "" };
				return (
					<SettingsRow key={kind} label={text.label} hint={text.hint || undefined} testid={`row-expand-${kind}`}>
						<Toggle
							checked={appearance.expandByDefault[kind]}
							label={text.label}
							testid={EXPAND_TESTID[kind]}
							onChange={() => onToggle(kind)}
						/>
					</SettingsRow>
				);
			})}
		</SettingsGroup>
	);
}

export function GraphSection({
	graph,
	onSectionChange,
}: {
	graph: GraphSettings | undefined;
	onSectionChange: (next: GraphSettings) => boolean | Promise<boolean>;
}) {
	const s = useSettingsStrings();
	// Resolved through the SAME core resolver the server's effective settings
	// use: the hint and placeholder report exactly the number the trigger
	// waits for, never a second hand-rolled default.
	const resolved = resolveSettings(graph === undefined ? null : { version: 1, graph }).graph;
	return (
		<>
			<SettingsCard>
				{/* The DATA channel (owner 2026-10-06): the pipeline, the auditor,
				    the graph tools of the prober. Off = the map stops growing. */}
				<SettingsRow label={s.extraction} hint={s.extractionHint} testid="graph-row-enabled">
					<Toggle
						checked={graph?.enabled ?? true}
						label={s.extraction}
						testid="toggle-extraction-enabled"
						onChange={(on) =>
							// Compose, never replace-whole: the row must not drop its sibling fields.
							onSectionChange({ ...graph, enabled: on })
						}
					/>
				</SettingsRow>
				{/* Display only (owner 2026-10-06): off = the home shows the chains
				    view instead of the canvas; the data keeps flowing. */}
				<SettingsRow label={s.rendering} hint={s.renderingHint} testid="graph-row-rendering">
					<Toggle
						checked={graph?.rendering ?? true}
						label={s.rendering}
						testid="toggle-graph-rendering-enabled"
						onChange={(on) => onSectionChange({ ...graph, rendering: on })}
					/>
				</SettingsRow>
			</SettingsCard>
			<SettingsAdvanced testid="graph-advanced">
				<SettingsCard>
					{/* The chunk budget denominates the coverage ring and gates the
					    auto-extraction trigger (turn settle ≥ budget fires the run). */}
					<SettingsRow
						label={s.chunk}
						hint={`${s.chunkHint} ${s.now(s.tokens(resolved.extractionChunkTokens))}`}
						testid="graph-row-chunk-tokens"
					>
						<CommitInput
							type="number"
							value={String(graph?.extractionChunkTokens ?? "")}
							placeholder={String(resolved.extractionChunkTokens)}
							ariaLabel={s.chunk}
							testid="input-chunk-tokens"
							onCommit={(v) => {
								// Empty = factory default: absence is the unset for numbers.
								if (v === "") {
									return onSectionChange({ ...graph, extractionChunkTokens: undefined });
								}
								const n = Number(v);
								if (!Number.isFinite(n) || n <= 0) return false; // bad input: no write
								// Mirror the server sanitize exactly: floor only, no ceiling.
								return onSectionChange({
									...graph,
									extractionChunkTokens: Math.max(EXTRACTION_CHUNK_TOKENS_FLOOR, Math.round(n)),
								});
							}}
						/>
					</SettingsRow>
				</SettingsCard>
			</SettingsAdvanced>
		</>
	);
}
