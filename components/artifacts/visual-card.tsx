"use client";

import { DownloadIcon, MaximizeIcon } from "lucide-react";
import { InvertDiscIcon } from "@/components/artifacts/invert-disc";
import { Toggle } from "@/components/settings/controls";
import { chartSize, useSessionMermaid } from "@/components/session-overlay";
import { downloadFile } from "@/components/artifacts/download";
import { DispatchCard } from "@/components/artifacts/dispatch-card";
import { SvgImage } from "@/components/artifacts/svg-image";
import { FIGURE_WINDOW_BUTTON, FigureWindowRow, useFigureWindow, type FigureWindowBodyProps } from "@/components/figure-window-context";
import { containSize, figureItemKey, type FigureWindowFigure } from "@/components/figure-window-items";
import { embedLearnerImage, type ArtifactPartProps, type VisualResult } from "@/src/core";
import { useImageSnapshot } from "./use-image-snapshot";
import { usePersistedInvert } from "./invert-state";

/**
 * Visual artifact card (W6 → ack protocol): the tool part's output is the
 * dispatch ack, so the tool-call box is the DispatchCard (live status via
 * the chat view's jobs feed). The SVG itself renders from the steer message
 * (sub-agent result delivery) via VisualOutputCard.
 *
 * Both display modes use an SVG image document: generated markup and its
 * styles never join the app's DOM. Downloads still contain the original SVG.
 */

/** The svg root's DECLARED width in px, when there is one — the natural
 *  size the card displays at instead of stretching to full width (owner,
 *  2026-10-07). %, em, "auto", or a missing attribute → null (the caller
 *  falls back to full-width). Pure. */
export function svgNaturalWidth(svg: string): number | null {
	const m = /<svg\b[^>]*?\bwidth\s*=\s*["']([^"']+)["'][^>]*>/i.exec(svg);
	if (!m) return null;
	const value = m[1]!.trim();
	const px = /^(\d+(?:\.\d+)?)(?:px)?$/i.exec(value);
	if (!px) return null;
	const n = Number.parseFloat(px[1]!);
	return Number.isFinite(n) && n > 0 ? n : null;
}

export function VisualCard({ part }: ArtifactPartProps) {
	if (part.state !== "output-available") return null;
	return <DispatchCard toolCallId={part.toolCallId} kind="visual" />;
}

/** The figure itself — exported: the steer card renders the delivered
 *  artifact. In a session's transcript it is one line, and the figure
 *  window shows it (figure-window-items.ts). */
export function VisualOutputCard({
	output,
	messageId,
	initialInverted = false,
}: {
	output: unknown;
	messageId?: string;
	initialInverted?: boolean;
}) {
	const windowApi = useFigureWindow();
	const result = output as VisualResult | undefined;
	if (windowApi && messageId && result && typeof result.svg === "string" && result.svg.length > 0) {
		return (
			<FigureWindowRow
				testId="visual-card-row"
				item={{ kind: "figure", key: figureItemKey(messageId), name: "Figure", messageId, result, inverted: initialInverted }}
			/>
		);
	}
	return <VisualInlineCard output={output} messageId={messageId} initialInverted={initialInverted} />;
}

function VisualInlineCard({
	output,
	messageId,
	initialInverted = false,
}: {
	output: unknown;
	messageId?: string;
	initialInverted?: boolean;
}) {
	const result = output as VisualResult | undefined;
	const snapshot = useImageSnapshot(result?.image?.snapshotId);
	const svg = result?.image && snapshot.image ? embedLearnerImage(result.svg, snapshot.image) : result?.svg ?? "";
	const overlay = useSessionMermaid();
	// Brightness inversion (owner, 2026-10-07): persisted on the steer
	// record (invert-state.ts). The toggled state also feeds the fullscreen
	// overlay (openFigure).
	const [inverted, toggleInverted] = usePersistedInvert(messageId, initialInverted);
	const natural = result && typeof result.svg === "string" ? svgNaturalWidth(result.svg) : null;
	if (!result || typeof result.svg !== "string") {
		return (
			<div className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">
				Figure completed, but the result could not be displayed.
			</div>
		);
	}
	const failed = result.svg.length === 0;
	// An annotated learner image (issue #363) is a photo: inverting it
	// shows a negative, so it never inverts and shows no switch.
	const invertible = result.image === undefined;
	const shownInverted = invertible && inverted;
	if (failed) {
		return (
			<div className="rounded-xl border bg-card p-4 text-card-foreground" data-testid="visual-card-failed">
				<div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
					Figure
					<span className="rounded bg-error/15 px-1.5 py-0.5 text-error">failed</span>
				</div>
				<p className="mt-2 text-sm text-muted-foreground">{result.notes ?? "The figure could not be drawn."}</p>
			</div>
		);
	}
	if (result.image && !snapshot.image) return <div className="my-4 text-sm text-muted-foreground" role="status">{snapshot.failed ? "Image snapshot could not be loaded." : "Loading image…"}</div>;
	return (
		/* NO CARD CHROME (owner round, 2026-10-07): the figure is document
		   material — no border, no padding box. Image first, then the CAPTION
		   ROW below: "Figure" left, the controls right, both edges following
		   the IMAGE's own width (the wrapper carries the natural-sizing law,
		   so the row hugs a centered narrow figure, not the column). */
		<div
			className={
				!invertible || natural !== null
					? "my-4 mx-auto w-fit max-w-full"
					: "my-4 w-full"
			}
			data-testid="visual-card"
		>
			{/* Ordinary figures keep their natural-width/full-width sizing law.
			   Learner-image annotations use intrinsic auto sizing with a 60vh cap;
			   width and height shrink together, with no cropping or enlargement.
			   The invert filter rides the bg-white holder, so the backing flips
			   white→black together with the strokes; transparent areas ARE the
			   backing. */}
			<div
				className={
					!invertible || natural !== null
						? "w-fit max-w-full overflow-hidden rounded-lg bg-white"
						: "w-full overflow-hidden rounded-lg bg-white"
				}
				style={{ filter: shownInverted ? "invert(1) hue-rotate(180deg)" : undefined }}
				data-testid="visual-svg"
			>
				<SvgImage
					svg={svg}
					width={natural ?? undefined}
					className={
						!invertible
							? "block h-auto w-auto max-h-[60vh] max-w-full"
							: natural !== null ? "block h-auto max-w-full" : "block h-auto w-full"
					}
				/>
			</div>
			<div className={
				!invertible
					? "mt-2 flex w-0 min-w-full flex-wrap items-center justify-between gap-2"
					: "mt-2 flex items-center justify-between gap-2"
			}>
				<div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Figure</div>
				<div className={!invertible ? "ml-auto flex items-center gap-1.5" : "flex items-center gap-1.5"}>
					{/* The invert affordance (owner round, 2026-10-07): the disc IS
					    the half-filled contrast circle; the tooltip names it. */}
					{invertible && (
						<Toggle
							checked={inverted}
							onChange={toggleInverted}
							label="Invert figure brightness"
							title="Invert colors"
							discIcon={<InvertDiscIcon className="size-3" />}
						/>
					)}
					<button
						type="button"
						aria-label="Download figure as SVG"
						title="Download as SVG"
						onClick={() => downloadFile("figure.svg", svg, "image/svg+xml")}
						data-testid="visual-download"
						className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
					>
						<DownloadIcon className="size-3.5" />
					</button>
					{overlay && (
						<button
							type="button"
							aria-label="Open figure fullscreen"
							title="Open fullscreen"
							onClick={() => overlay.openFigure(svg, shownInverted)}
							data-testid="visual-open"
							className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
						>
							<MaximizeIcon className="size-3.5" />
						</button>
					)}
				</div>
			</div>
		</div>
	);
}

/** The figure in the figure window: the whole figure, scaled to fit the
 *  window on its white backing (an annotated photo never grows past its
 *  pixels); the switch, download and fullscreen ride the title bar. */
export function VisualWindowBody({ item, stage, layout }: FigureWindowBodyProps<FigureWindowFigure>) {
	const { result, messageId } = item;
	const snapshot = useImageSnapshot(result.image?.snapshotId);
	const overlay = useSessionMermaid();
	const [inverted, toggleInverted] = usePersistedInvert(messageId, item.inverted);
	const invertible = result.image === undefined;
	const shownInverted = invertible && inverted;
	if (result.image && !snapshot.image) {
		return layout({
			body: <div className="p-4 text-sm text-muted-foreground" role="status">{snapshot.failed ? "Image snapshot could not be loaded." : "Loading image…"}</div>,
		});
	}
	const svg = result.image && snapshot.image ? embedLearnerImage(result.svg, snapshot.image) : result.svg;
	const size = containSize(chartSize(svg), { w: stage.w - 16, h: stage.h - 16 }, invertible ? Infinity : 1);
	return layout({
		controls: (
			<>
				{invertible && (
					<Toggle
						checked={inverted}
						onChange={toggleInverted}
						label="Invert figure brightness"
						title="Invert colors"
						discIcon={<InvertDiscIcon className="size-3" />}
					/>
				)}
				<button type="button" aria-label="Download figure as SVG" title="Download as SVG" data-testid="visual-download"
					onClick={() => downloadFile("figure.svg", svg, "image/svg+xml")} className={FIGURE_WINDOW_BUTTON}>
					<DownloadIcon className="size-3.5" />
				</button>
				{overlay && (
					<button type="button" aria-label="Open figure fullscreen" title="Open fullscreen" data-testid="visual-open"
						onClick={() => overlay.openFigure(svg, shownInverted)} className={FIGURE_WINDOW_BUTTON}>
						<MaximizeIcon className="size-3.5" />
					</button>
				)}
			</>
		),
		body: (
			<div className="flex h-full w-full items-center justify-center" data-testid="visual-card">
				{size.width > 0 && (
					<div
						className="overflow-hidden rounded-lg bg-white"
						style={{ width: size.width, height: size.height, filter: shownInverted ? "invert(1) hue-rotate(180deg)" : undefined }}
						data-testid="visual-svg"
					>
						<SvgImage svg={svg} className="block h-full w-full" />
					</div>
				)}
			</div>
		),
	});
}
