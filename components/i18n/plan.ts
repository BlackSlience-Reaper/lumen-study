/**
 * THE PLAN SURFACES' TEXT (the plan block in the transcript, the full-plan
 * popup, the approval card and its node comment editor), in English and
 * Chinese. The language is the app's (components/app-locale.tsx).
 *
 * The fixed approval and cancel messages the card sends (PLAN_APPROVAL_TEXT,
 * PLAN_CANCEL_TEXT) go to the teacher and are not here.
 */

import type { AppLanguage } from "@/src/core";
import { useAppLocale } from "@/components/app-locale";

const en = {
	// ── The diagram, the transcript block and the popup ─────────────────
	planDiagram: "Plan diagram",
	commentOn: (title: string) => `Comment on ${title}`,
	openFullPlan: "Open the full plan",
	theFullPlan: "The full plan",
	thePlan: "The plan",
	popupCommentHint: "click a node to comment on it",
	popupLiveHint: "live — statuses derive from your check outcomes",
	close: "Close",
	panZoomHint: "Drag to pan · scroll to zoom",
	zoomOut: "Zoom out",
	fitToScreen: "Fit plan to screen",
	zoomIn: "Zoom in",
	noPlanYet: "No plan in this session yet.",

	// ── The approval card ───────────────────────────────────────────────
	proposedPlan: "The teacher proposed a plan",
	openPlan: "Open plan",
	planComments: "Plan comments",
	removeCommentOn: (title: string) => `Remove the comment on ${title}`,
	changeLabel: "Anything to change in the plan",
	changePlaceholder: "Anything to change? Click a node in the plan to comment on it.",
	cancelPlan: "Cancel plan",
	revise: "Revise",
	startTeaching: "Start teaching",

	// ── The node comment editor ─────────────────────────────────────────
	/** Followed by the node's title. */
	commentOnLead: "Comment on ",
	commentPlaceholder: "What should change here?",
	remove: "Remove",
	cancel: "Cancel",
	save: "Save",
};

export type PlanStrings = typeof en;

const zh: PlanStrings = {
	planDiagram: "计划图",
	commentOn: (title) => `评论“${title}”`,
	openFullPlan: "打开完整计划",
	theFullPlan: "完整计划",
	thePlan: "计划",
	popupCommentHint: "点击节点即可评论",
	popupLiveHint: "实时更新：状态根据你的答题结果推算",
	close: "关闭",
	panZoomHint: "拖动平移 · 滚轮缩放",
	zoomOut: "缩小",
	fitToScreen: "适应屏幕",
	zoomIn: "放大",
	noPlanYet: "这个会话还没有计划。",

	proposedPlan: "导师提出了一个计划",
	openPlan: "查看计划",
	planComments: "计划评论",
	removeCommentOn: (title) => `删除对“${title}”的评论`,
	changeLabel: "计划里需要修改的地方",
	changePlaceholder: "有要改的吗？点击计划里的节点即可评论。",
	cancelPlan: "取消计划",
	revise: "修改",
	startTeaching: "开始讲解",

	commentOnLead: "评论：",
	commentPlaceholder: "这里应该怎么改？",
	remove: "删除",
	cancel: "取消",
	save: "保存",
};

export function planStrings(locale: AppLanguage): PlanStrings {
	return locale === "zh" ? zh : en;
}

export function usePlanStrings(): PlanStrings {
	return planStrings(useAppLocale());
}
