"use client";

/**
 * MARKDOWN BLOCKS, MELTED INTO THE MESSAGE (owner wave, 2026-09-19): the
 * boxed streamdown chrome — the double-framed tables (border + sidebar bg +
 * a second inner border + copy/download/fullscreen button rows), the mermaid
 * container (border box + mono label header + action pill + inner border +
 * in-chart zoom buttons), the code header bars — is REPLACED by this
 * component set, wired into Streamdown via its `components` prop:
 *
 * - Tables: a plain PROSE table (no box, no sidebar bg, no buttons bar) —
 *   hairline row rules + a stronger header underline (globals.css), wide
 *   tables scroll inside the column.
 * - Mermaid: the bare chart, part of the message — no label, no container,
 *   no zoom pill (zoom/pan lives in the session-scoped focus overlay now).
 * - Code: streamdown's CodeBlock skeleton keeps the shiki plumbing, but the
 *   container melts (subtle bg tint, no border, no header — globals.css) and
 *   the buttons go.
 * - Display math: untouched visually, but gains the corner copy.
 *
 * THE ONE AFFORDANCE (user-decided): a small muted COPY icon at each block's
 * top-right corner, revealed on hover — copying the SOURCE (table →
 * Markdown, code → text, mermaid → chart source, math → the raw TeX). It
 * never fakes a table column or shifts layout, and hover-reveal keeps the
 * reading surface clean — the whole point of the melt. Text selection stays
 * free: the icon lives in dead corner space. Mermaid additionally gets an
 * EXPAND icon (opens the session overlay) when a chat page is mounted.
 */

import { cloneElement, createContext, isValidElement, useContext, useEffect, useId, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { CheckIcon, CopyIcon, MaximizeIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import {
	CodeBlock,
	extractTableDataFromElement,
	tableDataToMarkdown,
	useIsCodeFenceIncomplete,
} from "streamdown";
import type { ExtraProps } from "streamdown";
import { MERMAID_FONT_SIZE, renderMermaid } from "@/components/mermaid-render";
import { FIGURE_COMMENT_LANGUAGES, FigureCommentArea } from "@/components/figure-comment";
import { FIGURE_WINDOW_BUTTON, FigureWindowRow, TeacherTextContext, useFigureWindow, type FigureWindowBodyProps } from "@/components/figure-window-context";
import { containSize, diagramItemKey, normalizeDiagramSource, type FigureWindowDiagram } from "@/components/figure-window-items";
import { MermaidError } from "@/components/mermaid-error";
import { blurAfterPointerClick } from "@/components/focus-hygiene";
import { chartSize, useChartFont, useSessionMermaid } from "@/components/session-overlay";
import { Hint } from "@/components/ui/hint";
import { BUILTIN_MERMAID_LANGUAGE, DrawingStatus, PluginCodeBlock } from "@/components/plugin-renderers";
import { useFigureStrings } from "@/components/i18n/figures";

/** Local rendering profile for host-mounted, display-only Markdown. Ordinary
 * transcript rendering (including SSR/static Streamdown) stays interactive. */
export const MarkdownDisplayOnlyContext = createContext(false);

// ─── The one affordance: the hover-reveal corner copy ────────────────────────

/** Clipboard write with a fallback: navigator.clipboard needs the
 *  `clipboard-sanitized-write` permission, which Electron's deny-by-default
 *  handler (electron/main.cjs) must grant from the loopback origin — and
 *  browsers with a stale/absent API reject too. The hidden-textarea
 *  execCommand path is the belt under that: a failed write would otherwise
 *  be a silent no-op, which is exactly what the owner saw. Returns whether
 *  the copy landed (drives the Copied pill). */
async function copyText(text: string): Promise<boolean> {
	try {
		await navigator.clipboard.writeText(text);
		return true;
	} catch {
		/* fall through to the legacy path */
	}
	try {
		const ta = document.createElement("textarea");
		ta.value = text;
		ta.setAttribute("readonly", "");
		ta.style.position = "fixed";
		ta.style.opacity = "0";
		document.body.appendChild(ta);
		ta.select();
		const ok = document.execCommand("copy");
		ta.remove();
		return ok;
	} catch {
		return false;
	}
}

/** A small muted copy icon for a block's top-right corner. The CONSUMER'S
 *  wrapper carries `group/md relative` (a NAMED group — the message container
 *  is also a `group`, and an unnamed group-hover would light EVERY corner in
 *  the message at once, the all-at-once the owner saw) and positions this
 *  via className; the icon self-hides until hover (opacity-0 →
 *  group-hover/md:opacity-100). Copies getText() on click; the icon flips
 *  to a check for a beat — enough feedback on its own (a "Copied" pill was
 *  tried and removed by owner ask, 2026-09-19). */
export function CopyCorner({
	getText,
	label,
	className,
}: {
	getText: () => string;
	label: string;
	className?: string;
}) {
	const [copied, setCopied] = useState(false);
	const timerRef = useRef<number | undefined>(undefined);
	useEffect(() => () => window.clearTimeout(timerRef.current), []);
	return (
		<span className={cn("relative inline-flex", className)}>
			<button
				type="button"
				aria-label={label}
				data-testid="md-copy"
				className="flex size-6 items-center justify-center rounded-md text-muted-foreground/70 opacity-0 transition-opacity hover:bg-accent hover:text-foreground focus-visible:opacity-100 group-hover/md:opacity-100"
				onClick={(e) => {
					blurAfterPointerClick(e);
					void copyText(getText()).then((ok) => {
						if (!ok) return;
						setCopied(true);
						window.clearTimeout(timerRef.current);
						timerRef.current = window.setTimeout(() => setCopied(false), 1500);
					});
				}}
			>
				{copied ? <CheckIcon className="size-3.5" /> : <CopyIcon className="size-3.5" />}
			</button>
		</span>
	);
}

/** The corner copy with its label in the app's language. Its own component,
 *  so the span and inline-code overrides (every span of every message) do not
 *  each read the language. */
function FigureCopyCorner({ label, ...props }: Omit<ComponentProps<typeof CopyCorner>, "label"> & {
	label: "copyCode" | "copyTable" | "copyEquationSource";
}) {
	const t = useFigureStrings();
	return <CopyCorner {...props} label={t[label]} />;
}

// ─── Code + mermaid fences (the Streamdown `code` override) ──────────────────

/** The fence source from a code element's children — a bare string in the
 *  common case; an element wrapping a string when rehype nests it. Pure. */
export function codeSource(children: ReactNode): string {
	if (typeof children === "string") return children;
	if (typeof children === "number") return String(children);
	if (isValidElement(children)) {
		const inner = (children.props as { children?: ReactNode }).children;
		if (typeof inner === "string") return inner;
	}
	return "";
}

/** Mermaid, in the message flow: the bare chart rendered synchronously via pele
 *  (components/mermaid-render.ts, styled by --pele-* CSS tokens), the hover
 *  corner with copy + expand, and the house error fallback. No container
 *  chrome, no zoom pill — zoom/pan lives in the session overlay. While the
 *  fence is still streaming, a quiet skeleton avoids doomed parses. */
function MermaidInline({ chart }: { chart: string }) {
	const t = useFigureStrings();
	const displayOnly = useContext(MarkdownDisplayOnlyContext);
	const chartId = useId();
	const holderRef = useRef<HTMLDivElement>(null);
	const [attempt, setAttempt] = useState(0);
	const overlay = useSessionMermaid();
	const incomplete = useIsCodeFenceIncomplete();
	const { fontFamily: chartFont, fontEpoch } = useChartFont(holderRef);
	const rendered = useMemo(() => {
		if (incomplete) return null;
		void attempt;
		void fontEpoch;
		return renderMermaid(chart, chartFont, `md-${chartId}`);
	}, [chart, incomplete, chartFont, fontEpoch, chartId, attempt]);
	const svg = rendered?.svg ?? null;
	const error = rendered?.error ?? null;
	// The font-parity cap (owner rule, 2026-09-19): express the holder's cap in
	// `em` (natural svg width / 16px base font) while globals.css gives svg.pele
	// `width: 100%`, so diagram text tracks the live session reading font size
	// (including sizes above 16px) and shrinks to fit narrow columns — in SSR
	// and on live font-size changes without an extra effect pass.
	const capEm = useMemo(() => (svg ? chartSize(svg).w / MERMAID_FONT_SIZE : null), [svg]);

	if (incomplete) {
		return (
			<div data-testid="md-mermaid" className="my-4">
				<DrawingStatus />
			</div>
		);
	}
	if (error !== null) {
		return <MermaidError chart={chart} error={error} retry={() => setAttempt((a) => a + 1)} displayOnly={displayOnly} />;
	}
	return (
		// data-streamdown="mermaid" keeps the house CSS hook (the svg
		// width/max-width rules in globals.css) alive for this app-owned block.
		<div data-testid="md-mermaid" data-streamdown="mermaid" className="group/md relative my-4">
			<FigureCommentArea language="mermaid" source={chart}>
				<div
					ref={holderRef}
					className="mx-auto flex w-full justify-center"
					style={capEm === null ? undefined : { maxWidth: `${capEm}em` }}
					dangerouslySetInnerHTML={{ __html: svg ?? "" }}
				/>
			</FigureCommentArea>
			{!displayOnly && <div className="absolute top-0 right-0 flex items-start gap-0.5">
				<CopyCorner getText={() => chart} label={t.copyDiagramSource} />
				{overlay && (
					<Hint
					// Full-screen overlay copy (tooltip wave) — "session view" was
					// internal direction-speak for the same thing.
					label={t.openFullScreen}
					side="bottom"
				>
<button
						type="button"
						aria-label={t.expandDiagram}
						data-testid="md-mermaid-expand"
												className="flex size-6 items-center justify-center rounded-md text-muted-foreground/70 opacity-0 transition-opacity hover:bg-accent hover:text-foreground group-hover/md:opacity-100"
						onClick={(e) => {
							blurAfterPointerClick(e);
							overlay.openMermaid(chart);
						}}
					>
						<MaximizeIcon className="size-3.5" />
					</button>
				</Hint>
				)}
			</div>}
		</div>
	);
}

/** The Streamdown `code` override: inline code passes through with the
 *  house inline classes; block fences split — mermaid renders as the bare
 *  chart above, everything else delegates to streamdown's exported
 *  CodeBlock (shiki highlighting + line numbers preserved) inside a
 *  hover-copy wrapper, with NO children so its sticky button row never
 *  mounts. The container/look is CSS-melted in globals.css
 *  (data-streamdown="code-block"…). */
export function MarkdownCode(props: ComponentProps<"code"> & ExtraProps) {
	const displayOnly = useContext(MarkdownDisplayOnlyContext);
	const incomplete = useIsCodeFenceIncomplete();
	// The teacher's own diagrams go to the figure window (figure-window-items.ts):
	// in the transcript's teacher text they are one line each.
	const windowApi = useFigureWindow();
	const teacherText = useContext(TeacherTextContext);
	const toWindow = !!windowApi && teacherText && !displayOnly;
	const { children, className, node, ...rest } = props;

	// Inline code: no data-block (the pre handler stamps block fences only).
	if (!("data-block" in props)) {
		return (
			<code className={cn("rounded px-1.5 py-0.5 font-mono text-sm text-(--lh-ink-code)", className)} data-streamdown="inline-code" {...rest}>
				{children}
			</code>
		);
	}

	const language = /language-([^\s]+)/.exec(className ?? "")?.[1] ?? "";
	const meta = (node?.properties?.metastring as string | undefined) ?? "";
	const source = codeSource(children);

	if (language === BUILTIN_MERMAID_LANGUAGE) {
		if (!toWindow) return <MermaidInline chart={source} />;
		return incomplete
			? <div data-testid="md-mermaid" className="my-4"><DrawingStatus /></div>
			: <DiagramRow language={language} source={source} meta={meta} />;
	}

	const startMatch = /startLine=(\d+)/.exec(meta);
	const startLine = startMatch ? Number.parseInt(startMatch[1]!, 10) : undefined;
	const lineNumbers = !/\bnoLineNumbers\b/.test(meta);
	const fallback = (
		<div className="group/md relative" data-testid="md-code">
			{!displayOnly && <FigureCopyCorner className="absolute top-1.5 right-2 z-10" getText={() => source} label="copyCode" />}
			<CodeBlock
				code={source}
				language={language}
				className={className}
				isIncomplete={incomplete}
				startLine={startLine !== undefined && startLine >= 1 ? startLine : undefined}
				lineNumbers={lineNumbers}
			/>
		</div>
	);
	// A plugin's static figure becomes a line only when a plugin draws it
	// (PluginCodeBlock decides); an unclaimed fence stays a code block.
	const windowRow = toWindow && FIGURE_COMMENT_LANGUAGES.has(language) ? <DiagramRow language={language} source={source} meta={meta} /> : undefined;
	return displayOnly ? fallback : <PluginCodeBlock language={language} source={source} meta={meta} incomplete={incomplete} fallback={fallback} windowRow={windowRow} />;
}

/** A teacher-drawn diagram's line in the transcript (figure-window-context.tsx). */
function DiagramRow({ language, source, meta }: { language: string; source: string; meta: string }) {
	const t = useFigureStrings();
	const item: FigureWindowDiagram = {
		kind: "diagram",
		key: diagramItemKey(language, source),
		name: t.diagram,
		language,
		source: normalizeDiagramSource(source),
		...(meta ? { meta } : {}),
	};
	return <FigureWindowRow testId="md-diagram-row" item={item} />;
}

/** A teacher-drawn diagram in the figure window. Its message id rides the
 *  wrapper, so a click on it still opens a comment (figure-comment.tsx) and
 *  a plugin's render failure still reaches the teaching assistant. */
export function DiagramWindowBody(props: FigureWindowBodyProps<FigureWindowDiagram>) {
	const { item, layout } = props;
	if (item.language === BUILTIN_MERMAID_LANGUAGE) return <MermaidWindowBody {...props} />;
	return layout({
		body: (
			<div data-source-message-id={item.messageId} data-testid="diagram-window-body" className="h-full overflow-auto p-3">
				<PluginCodeBlock
					language={item.language}
					source={item.source}
					meta={item.meta ?? ""}
					incomplete={false}
					fallback={<pre className="overflow-auto rounded-md bg-muted p-3 font-mono text-xs">{item.source}</pre>}
				/>
			</div>
		),
	});
}

/** Mermaid in the figure window: the chart scaled to fit the window. */
function MermaidWindowBody({ item, stage, layout }: FigureWindowBodyProps<FigureWindowDiagram>) {
	const t = useFigureStrings();
	const chartId = useId();
	const holderRef = useRef<HTMLDivElement>(null);
	const [attempt, setAttempt] = useState(0);
	const overlay = useSessionMermaid();
	const { fontFamily: chartFont, fontEpoch } = useChartFont(holderRef);
	const rendered = useMemo(() => {
		void attempt;
		void fontEpoch;
		return renderMermaid(item.source, chartFont, `fw-${chartId}`);
	}, [item.source, chartFont, fontEpoch, chartId, attempt]);
	const svg = rendered?.svg ?? null;
	const error = rendered?.error ?? null;
	const size = svg ? containSize(chartSize(svg), { w: stage.w - 24, h: stage.h - 24 }) : null;
	return layout({
		controls: (
			<>
				<CopyCorner getText={() => item.source} label={t.copyDiagramSource} />
				{overlay && (
					<button type="button" aria-label={t.expandDiagram} title={t.openFullScreen} data-testid="md-mermaid-expand"
						onClick={() => overlay.openMermaid(item.source)} className={FIGURE_WINDOW_BUTTON}>
						<MaximizeIcon className="size-3.5" />
					</button>
				)}
			</>
		),
		body: error !== null ? (
			<div className="h-full overflow-auto p-3">
				<MermaidError chart={item.source} error={error} retry={() => setAttempt((a) => a + 1)} />
			</div>
		) : (
			<div data-source-message-id={item.messageId} className="flex h-full w-full items-center justify-center">
				<div data-testid="md-mermaid" data-streamdown="mermaid">
					<FigureCommentArea language="mermaid" source={item.source}>
						<div
							ref={holderRef}
							style={size && size.width > 0 ? { width: size.width } : { visibility: "hidden" }}
							dangerouslySetInnerHTML={{ __html: svg ?? "" }}
						/>
					</FigureCommentArea>
				</div>
			</div>
		),
	});
}

// ─── Key-idea callouts (the Streamdown `blockquote` override) ────────────────

/** GitHub-style alert markers — the syntax the models already know from a
 *  million READMEs. The PROMPT teaches only [!IMPORTANT] (one emphasis
 *  device, one meaning: load-bearing); the renderer accepts all five and
 *  boxes them identically — a stray [!NOTE] still meant "this deserves
 *  emphasis", and a literal marker line must never leak as text (owner
 *  design, callout round 2026-10-07). */
const ALERT_MARKER_RE = /^\[!(note|tip|important|warning|caution)\][ \t]*(?:\n|$)/i;

export interface ParsedAlert {
	kind: string;
	/** The blockquote children with the marker line stripped — prose intact. */
	children: ReactNode;
}

const significant = (c: ReactNode) => c !== null && c !== undefined && c !== "" && !(typeof c === "string" && c.trim() === "");

/** The element's markdown tag — Streamdown wraps every block in its own
 *  styled component (MarkdownParagraph, …), so the React type is rarely
 *  the raw "p": the hast node carried in props tells the truth. */
function markdownTag(el: React.ReactElement): string | null {
	if (typeof el.type === "string") return el.type;
	const node = (el.props as { node?: { tagName?: string } }).node;
	return node?.tagName ?? null;
}

/** Pure: does this blockquote open with a GitHub alert marker? Returns the
 *  kind and the children with the marker line removed (the marker's own
 *  paragraph dropped entirely when it stands alone — `> [!IMPORTANT]` then
 *  a blank quote line then content; a standalone marker also drops the
 *  <br> hard-break artifact that carried its line break). Non-alert
 *  blockquotes pass through untouched. Exported for hermetic tests. */
export function parseAlertMarker(children: ReactNode): ParsedAlert | null {
	const list = Array.isArray(children) ? children : [children];
	const para = list.find(significant);
	if (!isValidElement(para) || markdownTag(para) !== "p") return null;
	const inner = (para.props as { children?: ReactNode }).children;
	const innerList = Array.isArray(inner) ? inner : [inner];
	const lead = innerList.find(significant);
	if (typeof lead !== "string") return null;
	const match = ALERT_MARKER_RE.exec(lead);
	if (!match) return null;
	const kind = match[1]!.toLowerCase();
	const stripped = lead.slice(match[0].length);
	// Rebuild the paragraph without the marker line; drop it entirely when
	// the marker stood alone (nothing but the marker text in the paragraph).
	const leadIdxInner = innerList.indexOf(lead);
	const hasFollowing = innerList.some((c, i) => i > leadIdxInner && significant(c));
	let rebuiltPara: ReactNode = null;
	if (stripped.trim() !== "" || hasFollowing) {
		let rest = innerList.map((c) => (c === lead ? (stripped === "" ? null : stripped) : c));
		if (stripped === "") {
			// the hard-break <br> that ended the marker line is now leading junk
			while (rest.length && (rest[0] === null || (isValidElement(rest[0]) && markdownTag(rest[0]) === "br"))) rest = rest.slice(1);
		}
		rebuiltPara = cloneElement(para, {}, ...rest);
	}
	const leadIdx = list.indexOf(para);
	const restChildren = [...list.slice(0, leadIdx), ...(rebuiltPara ? [rebuiltPara] : []), ...list.slice(leadIdx + 1)];
	return { kind, children: restChildren };
}

/** The key-idea callout (owner rulings, 2026-10-07: sharp corners, no
 *  label, no icon). Since the finals-week plan #4 (2026-12-11) it is a
 *  quiet left rule over a faint tint instead of an outline, so key points
 *  stand apart from the paragraphs around them: the accent for
 *  [!IMPORTANT] / [!NOTE] / [!TIP], the warning hue for the pitfalls
 *  ([!WARNING] / [!CAUTION]). The look lives in globals.css (.lh-callout). */
export function MarkdownBlockquote(props: ComponentProps<"blockquote"> & ExtraProps) {
	const { children, node, ...rest } = props;
	const alert = parseAlertMarker(children);
	if (!alert) {
		// Plain quote: overriding `blockquote` displaced Streamdown's styled
		// component, and bare <blockquote> rendered unstyled (owner report,
		// 2026-10-07). Its look (globals.css .lh-quote) is the callout's
		// quieter sibling since the finals-week plan #4: a soft left rule and
		// tint, upright text.
		return (
			<blockquote
				{...rest}
				className="lh-quote"
				data-streamdown="blockquote"
			>
				{children}
			</blockquote>
		);
	}
	return (
		<div
			data-testid="md-callout"
			data-alert-kind={alert.kind}
			className="lh-callout [&> :first-child]:mt-0 [&> :last-child]:mb-0"
		>
			{alert.children}
		</div>
	);
}

// ─── Tables (the Streamdown `table` override) ────────────────────────────────

/** A plain PROSE table: no wrapper box, no button rows — just the table
 *  (streamdown's inner cells keep their padding/typography; the hairline
 *  rules live in globals.css on the data-streamdown attributes) inside a
 *  horizontal-scroller for wide ones, with the corner copy. The copy
 *  serializes the REAL DOM table (the library's own extractor → Markdown). */
export function MarkdownTable(props: ComponentProps<"table"> & ExtraProps) {
	const displayOnly = useContext(MarkdownDisplayOnlyContext);
	const { children, node, ...rest } = props;
	const ref = useRef<HTMLTableElement>(null);
	return (
		<div className="group/md relative my-4" data-testid="md-table">
			{!displayOnly && <FigureCopyCorner
				// Contained in the table's top-right corner (owner note, 2026-09-19:
				// the old -top-3 lifted only half the 24px button above the 12px
				// offset, so it straddled the top outline). 4px inset, z above the
				// cells it hovers over; the scroll container stays under it (the
				// corner is fixed to the wrapper, not the scrolling table).
				className="absolute top-1 right-1 z-10"
				label="copyTable"
				getText={() => (ref.current ? tableDataToMarkdown(extractTableDataFromElement(ref.current)) : "")}
			/>}
			<div className="overflow-x-auto">
				<table
					ref={ref}
					// No text-sm here — the table text runs at the session prose size
				// (owner note, 2026-09-19: streamdown's cells pin their own text-sm
				// 12.5px; globals.css overrides cells to inherit, so tables match the
				// 16px chat text for a consistent look).
					className="w-full border-collapse"
					data-streamdown="table"
					{...rest}
				>
					{children}
				</table>
			</div>
		</div>
	);
}

// ─── Display math (the Streamdown `span` override) ────────────────────────────

/** KaTeX display equations are wrapped in a SPAN.katex-display (rehype-katex
 *  renders them as spans with display:block CSS — NOT divs; verified in the
 *  static render). The corner copies TeX from the formula's data-tex,
 *  falling back to the MathML annotation for older markup. No re-parse.
 *  Every other span passes through untouched. */
export function MathDisplay(props: ComponentProps<"span"> & ExtraProps) {
	const displayOnly = useContext(MarkdownDisplayOnlyContext);
	const { children, className, node, ...rest } = props;
	const ref = useRef<HTMLSpanElement>(null);
	if (!className?.includes("katex-display")) {
		return (
			<span className={className} {...rest}>
				{children}
			</span>
		);
	}
	return (
		// BLOCK, not inline: the katex-display child is itself display:block
		// (KaTeX's CSS), and an inline wrapper around a block child gets
		// FRAGMENTED by the anonymous-block rules — the absolutely positioned
		// corner then has no clean containing block and pointer events never
		// land on it (owner report: the math corner neither highlights on hover
		// nor copies; everything else works). display:block gives the corner a
		// real box; z-10 keeps it above the equation spans it overlays.
		<span className="group/md relative block z-0" data-testid="md-math">
			{!displayOnly && <FigureCopyCorner
				className="absolute top-0 right-0 z-10"
				label="copyEquationSource"
				getText={() => ref.current?.querySelector(".katex[data-tex]")?.getAttribute("data-tex")
					?? ref.current?.querySelector('annotation[encoding="application/x-tex"]')?.textContent
					?? ""}
			/>}
			<span ref={ref} className={className} {...rest}>
				{children}
			</span>
		</span>
	);
}

// ─── The stable override set (module identity: Streamdown is memoized) ────────

/** Bold as the REAL element (appearance fix, 2026-09-23): streamdown's
 *  default `strong` renders `<span class="font-semibold" data-streamdown=
 *  "strong">` — and `.lh-prose :where(strong, b)` matches strong/b
 *  ELEMENTS, so neither the factory ink (#ee928c) nor a settings
 *  boldColor ever landed on bold text (italic worked: streamdown leaves
 *  `em` native). Rendering the semantic element restores screen-reader
 *  emphasis AND lets the designed token rule apply unmodified — color
 *  --lh-ink-strong, weight 700 (beating the old 600 utility). */
export function MarkdownStrong(props: ComponentProps<"strong"> & ExtraProps) {
	const { children, className, node, ...rest } = props;
	return (
		<strong data-streamdown="strong" className={className} {...rest}>
			{children}
		</strong>
	);
}

export const mdComponents = {
	code: MarkdownCode,
	table: MarkdownTable,
	span: MathDisplay,
	strong: MarkdownStrong,
	blockquote: MarkdownBlockquote,
};
