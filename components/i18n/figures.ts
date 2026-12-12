/**
 * THE FIGURES' AND IMAGES' TEXT (the Markdown blocks' corner buttons in
 * components/md-blocks.tsx, the full-screen view in session-overlay.tsx,
 * the figure comment box, the figure window, pasted and submitted images,
 * and the display-only Markdown's image fallback), in English and Chinese.
 * The language is the app's (components/app-locale.tsx).
 *
 * The click location a figure comment sends (figureLocationText) is for the
 * models and is not here.
 */

import type { AppLanguage } from "@/src/core";
import { useAppLocale } from "@/components/app-locale";

const en = {
	// ── The Markdown blocks' corner buttons ─────────────────────────────
	copyDiagramSource: "Copy diagram source",
	openFullScreen: "Open full-screen",
	expandDiagram: "Expand diagram",
	copyCode: "Copy code",
	copyTable: "Copy table",
	copyEquationSource: "Copy equation source",
	/** A teacher diagram's line before the figure window knows its name. */
	diagram: "Diagram",

	// ── The full-screen view (session-overlay.tsx) ──────────────────────
	image: "Image",
	/** The view's region label, after "Image" or "Diagram". */
	focusRegion: (media: string) => `${media} focus`,
	fromThisLesson: "from this lesson",
	close: "Close",
	panZoomHint: "Drag to pan · scroll to zoom",
	zoomOut: "Zoom out",
	zoomIn: "Zoom in",
	fitImage: "Fit image to view",
	fitDiagram: "Fit diagram to view",
	renderingDiagram: "Rendering diagram…",
	submittedImage: "Submitted image",
	openSubmittedImage: "Open submitted image fullscreen",

	// ── The figure comment box ──────────────────────────────────────────
	commentFailed: "Could not send the comment. Try again.",
	commentOnFigure: "Comment on this figure",
	commentOnPoint: "Comment on this point of the figure",
	commentPlaceholder: "What about this point? Ask about it, or say what to fix…",
	cancel: "Cancel",
	ask: "Ask",
	fix: "Fix",

	// ── The figure window ───────────────────────────────────────────────
	figureWindow: (name: string) => `Figure window: ${name}`,
	previousFigure: "Previous figure",
	previous: "Previous",
	nextFigure: "Next figure",
	next: "Next",
	closeFigureWindow: "Close the figure window",
	closeEsc: "Close (Esc)",
	/** A transcript row's button: open or close the window on it. */
	showInFigureWindow: "Show in the figure window",
	rowShowing: "Showing",
	rowOpen: "Open",
	/** A teacher figure's name: "Figure 3". */
	figureName: (n: string | undefined) => (n ? `Figure ${n}` : "Figure"),
	/** A teacher diagram's name: "Diagram 2". */
	diagramName: (n: number) => `Diagram ${n}`,
	/** null: FIGURE_WINDOW_TAGS (figure-window-context.tsx), the English tags. */
	tags: null as Partial<Record<string, string>> | null,
	/** A figure or demo still being made (the drawing item). */
	newFigure: "New figure",
	drawingFailedTag: "Failed",
	drawingNow: (job: "visual" | "demo"): string => job === "demo" ? "Building the demo…" : "Drawing the figure…",
	drawingElapsed: (time: string) => `${time} so far`,
	drawingFailed: (job: "visual" | "demo"): string => job === "demo" ? "The demo could not be built." : "The figure could not be drawn.",
	/** A finished one held back while a prediction question is open. */
	drawingReadyTag: "Ready",
	drawingReady: (job: "visual" | "demo"): string => job === "demo"
		? "The demo is ready. It shows once you answer this question."
		: "The figure is ready. It shows once you answer this question.",

	// ── Pasted images waiting to be sent (draft-images.tsx) ─────────────
	imagesToSend: "Images to send",
	pastedImage: (n: number) => `Pasted image ${n}`,
	openPastedImage: (n: number) => `Open pasted image ${n} fullscreen`,
	removePastedImage: (n: number) => `Remove pasted image ${n}`,

	// ── Display-only Markdown (host-markdown.tsx) ───────────────────────
	imageNotAvailable: "Image not available",
};

export type FigureStrings = typeof en;

const zh: FigureStrings = {
	copyDiagramSource: "复制图示源码",
	openFullScreen: "全屏查看",
	expandDiagram: "全屏查看图示",
	copyCode: "复制代码",
	copyTable: "复制表格",
	copyEquationSource: "复制公式源码",
	diagram: "图示",

	image: "图片",
	focusRegion: (media) => `全屏${media}`,
	fromThisLesson: "来自这节课",
	close: "关闭",
	panZoomHint: "拖动平移 · 滚轮缩放",
	zoomOut: "缩小",
	zoomIn: "放大",
	fitImage: "图片适应窗口",
	fitDiagram: "图示适应窗口",
	renderingDiagram: "正在渲染图示…",
	submittedImage: "提交的图片",
	openSubmittedImage: "全屏查看提交的图片",

	commentFailed: "评论没能发送，请重试。",
	commentOnFigure: "评论这张图",
	commentOnPoint: "评论图中的这个位置",
	commentPlaceholder: "这里怎么了？可以提问，也可以说说要怎么改…",
	cancel: "取消",
	ask: "提问",
	fix: "修改",

	figureWindow: (name) => `图示窗口：${name}`,
	previousFigure: "上一个图示",
	previous: "上一个",
	nextFigure: "下一个图示",
	next: "下一个",
	closeFigureWindow: "关闭图示窗口",
	closeEsc: "关闭（Esc）",
	showInFigureWindow: "在图示窗口中显示",
	rowShowing: "正在显示",
	rowOpen: "打开",
	figureName: (n) => (n ? `图 ${n}` : "图"),
	diagramName: (n) => `图示 ${n}`,
	tags: { demo: "演示", image: "图片", drawing: "正在画" },
	newFigure: "新图",
	drawingFailedTag: "没画成",
	drawingNow: (job) => job === "demo" ? "正在做演示…" : "正在画图…",
	drawingElapsed: (time) => `已用 ${time}`,
	drawingFailed: (job) => job === "demo" ? "这个演示没能做出来。" : "这张图没能画出来。",
	drawingReadyTag: "已做好",
	drawingReady: (job) => job === "demo" ? "演示已做好，答完这道题就显示。" : "图已画好，答完这道题就显示。",

	imagesToSend: "待发送的图片",
	pastedImage: (n) => `粘贴的图片 ${n}`,
	openPastedImage: (n) => `全屏查看粘贴的图片 ${n}`,
	removePastedImage: (n) => `移除粘贴的图片 ${n}`,

	imageNotAvailable: "图片无法显示",
};

export function figureStrings(locale: AppLanguage): FigureStrings {
	return locale === "zh" ? zh : en;
}

export function useFigureStrings(): FigureStrings {
	return figureStrings(useAppLocale());
}
