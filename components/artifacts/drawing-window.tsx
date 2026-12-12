"use client";

/**
 * THE FIGURE WINDOW's 「正在画」 item (owner, 2026-12-11): while a figure or
 * demo the teacher dispatched is being made, the window shows a pen tracing
 * a small sketch in a loop, what is being made and how long it has taken.
 * The finished result replaces it (figure-window-items.ts jobItems).
 * A failed one shows the sketch still, with the error. One held back while
 * a prediction question is open shows the sketch still and says it is
 * ready. With reduced motion the sketch stands finished.
 */

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import type { FigureWindowBodyProps } from "@/components/figure-window-context";
import { formatElapsed, type FigureWindowDrawing } from "@/components/figure-window-items";
import { useFigureStrings } from "@/components/i18n/figures";

/** The curve the pen traces. The nib rides it on a CSS motion path, so it
 *  keeps time with the strokes' CSS animations (SMIL runs on the SVG's own
 *  clock and drifts from them). */
const CURVE = "M24 78 C 50 74, 62 20, 84 22 S 120 70, 142 30";

/** Axes, a curve, a drop line: drawn in turn, held, faded, again. */
export function PenSketch({ still = false, className }: { still?: boolean; className?: string }) {
	return (
		<svg viewBox="0 0 160 100" aria-hidden="true" data-testid="pen-sketch" data-still={still ? "" : undefined}
			className={cn("lh-sketch h-24 w-40 text-muted-foreground", still && "lh-sketch-still", className)}>
			<path className="lh-sketch-stroke lh-sketch-axes" pathLength={1} strokeWidth={1.5} d="M20 12 V84 H146" />
			<path className="lh-sketch-stroke lh-sketch-curve text-foreground" pathLength={1} strokeWidth={2} d={CURVE} />
			<path className="lh-sketch-stroke lh-sketch-marks" pathLength={1} strokeWidth={1.25} d="M84 26 V84" />
			{!still && <circle r={2.6} className="lh-sketch-nib fill-primary" style={{ offsetPath: `path("${CURVE}")`, offsetRotate: "0deg" }} />}
		</svg>
	);
}

/** Seconds since `since`, ticking while `running`. */
function useElapsed(since: string, running: boolean): string {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		if (!running) return;
		setNow(Date.now());
		const timer = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(timer);
	}, [running]);
	const start = Date.parse(since);
	return formatElapsed(Number.isFinite(start) ? now - start : 0);
}

export function DrawingWindowBody({ item, layout }: FigureWindowBodyProps<FigureWindowDrawing>) {
	const t = useFigureStrings();
	const failed = item.error !== undefined;
	const ready = !failed && item.ready === true;
	const drawing = !failed && !ready;
	const elapsed = useElapsed(item.startedAt, drawing);
	return layout({
		body: (
			<div data-testid="figure-drawing-window" data-ready={ready ? "" : undefined} aria-busy={drawing} className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center">
				<PenSketch still={!drawing} className={failed ? "opacity-40" : undefined} />
				<p className="text-sm font-medium" role={failed ? undefined : "status"}>
					{failed ? t.drawingFailed(item.job) : ready ? t.drawingReady(item.job) : t.drawingNow(item.job)}
				</p>
				{failed
					? <p role="alert" data-testid="figure-drawing-error" className="max-w-[90%] text-xs text-destructive [overflow-wrap:anywhere]">{item.error}</p>
					: drawing && <p data-testid="figure-drawing-elapsed" className="text-xs tabular-nums text-muted-foreground">{t.drawingElapsed(elapsed)}</p>}
			</div>
		),
	});
}
