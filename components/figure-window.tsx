"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { ChevronLeftIcon, ChevronRightIcon, XIcon } from "lucide-react";
import { useOptionalInteractionLayers } from "@/components/interaction-layers";
import { floatViewport } from "@/components/float-viewport";
import { VisualWindowBody } from "@/components/artifacts/visual-card";
import { DemoWindowBody } from "@/components/artifacts/demo-card";
import { ImageWindowBody } from "@/components/artifacts/image-card";
import { DiagramWindowBody } from "@/components/md-blocks";
import { DrawingWindowBody } from "@/components/artifacts/drawing-window";
import {
	FIGURE_WINDOW_BUTTON,
	FIGURE_WINDOW_ICONS,
	FIGURE_WINDOW_TAGS,
	type FigureWindowApi,
	type FigureWindowBodyProps,
	type FigureWindowSlots,
} from "@/components/figure-window-context";
import {
	FIGURE_WINDOW_FRAME_KEY,
	defaultFigureWindowFrame,
	fitFigureWindowFrame,
	parseFigureWindowFrame,
	resizeFigureWindow,
	steppedItem,
	type FigureWindowFrame,
	type FigureWindowItem,
	type FigureWindowResizeEdge,
} from "@/components/figure-window-items";
import { useFigureStrings } from "@/components/i18n/figures";

/**
 * THE FIGURE WINDOW (owner, 2026-12-11; figure-window-items.ts explains the
 * feature): one floating window over the session, showing one figure, demo,
 * image or diagram at a time while the lesson stays readable beside it.
 * Drag the title bar to move it, any edge or corner to resize it; the frame
 * is remembered on this device. ‹ › step through the lesson's items in
 * transcript order; × (or Esc inside it) closes it.
 *
 * A figure or demo still being made shows as its 「正在画」 drawing until
 * the finished result replaces it (artifacts/drawing-window.tsx).
 *
 * Rendered as session content: the session's full-screen views and app
 * dialogs cover it without closing it.
 */

const RESIZE_HANDLES: { edge: FigureWindowResizeEdge; className: string }[] = [
	{ edge: "n", className: "inset-x-3 top-0 h-1.5 cursor-ns-resize" },
	{ edge: "s", className: "inset-x-3 bottom-0 h-1.5 cursor-ns-resize" },
	{ edge: "w", className: "inset-y-3 left-0 w-1.5 cursor-ew-resize" },
	{ edge: "e", className: "inset-y-3 right-0 w-1.5 cursor-ew-resize" },
	{ edge: "nw", className: "left-0 top-0 size-3 cursor-nwse-resize" },
	{ edge: "ne", className: "right-0 top-0 size-3 cursor-nesw-resize" },
	{ edge: "sw", className: "bottom-0 left-0 size-3 cursor-nesw-resize" },
	{ edge: "se", className: "bottom-0 right-0 size-3 cursor-nwse-resize" },
];

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

function storeFrame(frame: FigureWindowFrame | null) {
	if (!frame) return;
	try { window.localStorage.setItem(FIGURE_WINDOW_FRAME_KEY, JSON.stringify(frame)); } catch { /* storage denied */ }
}

function readFrame(): FigureWindowFrame | null {
	try { return parseFigureWindowFrame(window.localStorage.getItem(FIGURE_WINDOW_FRAME_KEY)); } catch { return null; }
}

/** The window, while it shows an item. `areaRef` is the session area: the
 *  first frame sits at its top right. */
export function FigureWindow({ api, areaRef }: { api: FigureWindowApi; areaRef: RefObject<HTMLElement | null> }) {
	if (!api.current) return null;
	return <FigureWindowShell api={api} item={api.current} areaRef={areaRef} />;
}

function FigureWindowShell({ api, item, areaRef }: { api: FigureWindowApi; item: FigureWindowItem; areaRef: RefObject<HTMLElement | null> }) {
	const t = useFigureStrings();
	const layers = useOptionalInteractionLayers();
	const [frame, setFrame] = useState<FigureWindowFrame | null>(null);
	const frameRef = useRef(frame);
	frameRef.current = frame;

	// The first frame, before paint: the remembered one, else the top right
	// of the session area. A window resize keeps it on screen.
	useIsoLayoutEffect(() => {
		const viewport = floatViewport();
		const stored = readFrame();
		const area = areaRef.current?.getBoundingClientRect();
		setFrame(stored
			? fitFigureWindowFrame(stored, viewport)
			: defaultFigureWindowFrame({ top: area?.top ?? 60, right: area?.right ?? viewport.width }, viewport));
		const refit = () => setFrame((current) => (current ? fitFigureWindowFrame(current, floatViewport()) : current));
		window.addEventListener("resize", refit);
		return () => window.removeEventListener("resize", refit);
	}, [areaRef]);

	// The content area's size: the bodies fit their content to it.
	const [stage, setStage] = useState({ w: 0, h: 0 });
	const observerRef = useRef<ResizeObserver | null>(null);
	const stageRef = useCallback((element: HTMLDivElement | null) => {
		observerRef.current?.disconnect();
		observerRef.current = null;
		if (!element) return;
		const measure = () => setStage((prev) => {
			const next = { w: element.clientWidth, h: element.clientHeight };
			return prev.w === next.w && prev.h === next.h ? prev : next;
		});
		measure();
		if (typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(measure);
		observer.observe(element);
		observerRef.current = observer;
	}, []);
	useEffect(() => () => observerRef.current?.disconnect(), []);

	const track = (event: React.PointerEvent<HTMLElement>, onMove: (event: PointerEvent) => void) => {
		const handle = event.currentTarget;
		handle.setPointerCapture(event.pointerId);
		const end = () => {
			handle.removeEventListener("pointermove", onMove);
			handle.removeEventListener("pointerup", end);
			handle.removeEventListener("pointercancel", end);
			storeFrame(frameRef.current);
		};
		handle.addEventListener("pointermove", onMove);
		handle.addEventListener("pointerup", end);
		handle.addEventListener("pointercancel", end);
	};
	const startDrag = (event: React.PointerEvent<HTMLElement>) => {
		const start = frameRef.current;
		if (event.button !== 0 || !start || (event.target as Element).closest("button, a, input, textarea, select")) return;
		event.preventDefault();
		const dx = event.clientX - start.x, dy = event.clientY - start.y;
		track(event, (move) => setFrame(fitFigureWindowFrame({ ...start, x: move.clientX - dx, y: move.clientY - dy }, floatViewport())));
	};
	const startResize = (event: React.PointerEvent<HTMLElement>, edge: FigureWindowResizeEdge) => {
		const start = frameRef.current;
		if (event.button !== 0 || !start) return;
		event.preventDefault();
		const origin = { x: event.clientX, y: event.clientY };
		track(event, (move) => setFrame(resizeFigureWindow(start, edge, { x: move.clientX - origin.x, y: move.clientY - origin.y }, floatViewport())));
	};

	const index = api.items.findIndex((other) => other.key === item.key);
	const previous = steppedItem(api.items, item.key, -1);
	const next = steppedItem(api.items, item.key, 1);
	const previousRef = useRef<HTMLButtonElement>(null);
	const nextRef = useRef<HTMLButtonElement>(null);
	// Stepping onto the first or last item disables the button just pressed;
	// focus moves to the other one so it stays in the window (and Esc still closes it).
	const steppedRef = useRef<-1 | 1 | null>(null);
	const step = (target: FigureWindowItem, direction: -1 | 1) => {
		steppedRef.current = direction;
		api.show(target);
	};
	useIsoLayoutEffect(() => {
		const direction = steppedRef.current;
		steppedRef.current = null;
		if (direction === null) return;
		const pressed = (direction < 0 ? previousRef : nextRef).current;
		if (pressed && !pressed.disabled) return;
		(direction < 0 ? nextRef : previousRef).current?.focus();
	}, [item.key]);
	const Icon = FIGURE_WINDOW_ICONS[item.kind];
	const tag = item.kind === "drawing" && item.error !== undefined ? t.drawingFailedTag
		: item.kind === "drawing" && item.ready ? t.drawingReadyTag
		: (t.tags ?? FIGURE_WINDOW_TAGS)[item.kind];

	// The title bar belongs to the window, not to the item: stepping to
	// another item keeps it (and the focused ‹ › button) in place. Each
	// item's own buttons are portaled into its slot.
	const [controlsHost, setControlsHost] = useState<HTMLDivElement | null>(null);
	const layout = (slots: FigureWindowSlots) => (
		<>
			{controlsHost && slots.controls ? createPortal(slots.controls, controlsHost) : null}
			{slots.notice ? <div className="shrink-0 px-2">{slots.notice}</div> : null}
			<div ref={stageRef} className="relative min-h-0 flex-1" data-testid="figure-window-body">
				<div className="absolute inset-0">{slots.body}</div>
			</div>
		</>
	);

	const style: React.CSSProperties = frame
		? { left: frame.x, top: frame.y, width: frame.width, height: frame.height }
		: { left: 0, top: 0, visibility: "hidden" };
	return (
		<div
			role="dialog"
			aria-label={t.figureWindow(item.name)}
			data-testid="figure-window"
			data-item-kind={item.kind}
			style={{ position: "fixed", zIndex: 50, ...style }}
			// group/md: the diagram's copy button shows while the pointer is over the window.
			className="group/md lh-no-drag flex flex-col overflow-hidden rounded-xl border bg-background text-foreground shadow-xl"
			onKeyDown={(event) => {
				if (event.key !== "Escape" || event.defaultPrevented) return;
				// Claimed: the same Esc must not also fold the dock or stop a turn.
				if (layers) layers.claimEscape(event);
				else event.preventDefault();
				event.stopPropagation();
				api.close();
			}}
		>
			<div
				data-testid="figure-window-titlebar"
				onPointerDown={startDrag}
				className="flex h-10 shrink-0 cursor-grab touch-none select-none items-center gap-1.5 border-b pl-3 pr-1.5 active:cursor-grabbing"
			>
				<Icon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
				{tag && <span className="shrink-0 text-xs font-medium uppercase tracking-wide text-muted-foreground">{tag}</span>}
				<span className="min-w-0 flex-1 truncate text-sm font-medium" title={item.name} data-testid="figure-window-name">{item.name}</span>
				{index >= 0 && api.items.length > 1 && (
					<div className="flex shrink-0 items-center">
						<button type="button" aria-label={t.previousFigure} title={t.previous} data-testid="figure-window-previous"
							ref={previousRef} disabled={!previous} onClick={() => previous && step(previous, -1)} className={FIGURE_WINDOW_BUTTON}>
							<ChevronLeftIcon className="size-4" />
						</button>
						<span className="px-0.5 text-xs tabular-nums text-muted-foreground" data-testid="figure-window-position">{index + 1} / {api.items.length}</span>
						<button type="button" aria-label={t.nextFigure} title={t.next} data-testid="figure-window-next"
							ref={nextRef} disabled={!next} onClick={() => next && step(next, 1)} className={FIGURE_WINDOW_BUTTON}>
							<ChevronRightIcon className="size-4" />
						</button>
					</div>
				)}
				<div ref={setControlsHost} data-testid="figure-window-controls" className="flex shrink-0 items-center gap-0.5 empty:hidden" />
				<button type="button" aria-label={t.closeFigureWindow} title={t.closeEsc} data-testid="figure-window-close"
					onClick={api.close} className={FIGURE_WINDOW_BUTTON}>
					<XIcon className="size-4" />
				</button>
			</div>
			<FigureWindowBody key={item.key} item={item} stage={stage} layout={layout} />
			{RESIZE_HANDLES.map(({ edge, className }) => (
				<div key={edge} aria-hidden="true" data-figure-window-resize={edge}
					className={`absolute touch-none ${className}`} onPointerDown={(event) => startResize(event, edge)} />
			))}
		</div>
	);
}

function FigureWindowBody({ item, stage, layout }: FigureWindowBodyProps<FigureWindowItem>) {
	switch (item.kind) {
		case "figure": return <VisualWindowBody item={item} stage={stage} layout={layout} />;
		case "demo": return <DemoWindowBody item={item} stage={stage} layout={layout} />;
		case "image": return <ImageWindowBody item={item} stage={stage} layout={layout} />;
		case "diagram": return <DiagramWindowBody item={item} stage={stage} layout={layout} />;
		case "drawing": return <DrawingWindowBody item={item} stage={stage} layout={layout} />;
	}
}
