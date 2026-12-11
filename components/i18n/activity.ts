/**
 * THE BACKGROUND-AGENTS SECTION'S TEXT (the sidebar's bottom strip,
 * components/activity-dock.tsx), in English and Chinese. The language is
 * the app's (components/app-locale.tsx).
 */

import type { AppLanguage } from "@/src/core";
import { useAppLocale } from "@/components/app-locale";

const en = {
	backgroundAgents: "Background agents",
	totalCostTitle: "Total running cost (inferred)",
	// What a blob is, when it has no activity line of its own.
	extraction: (phase: string) => `Extraction — ${phase}`,
	/** Extraction phases and a plugin worker's queued/running status, as the
	 *  server names them; unknown ones (and all but "running" in English)
	 *  show as sent. */
	phase: { running: "running" } as Record<string, string>,
	researcher: "Researcher",
	demoBuilder: "Demo builder",
	figureMaker: "Figure maker",
	pdfReader: "PDF reader",
	pluginWorker: "Plugin worker",
	subAgent: "Sub-agent",
	// Refusals shown as the activity line.
	needsModelSetup: "needs model setup",
	needsProviderKey: "needs a provider key",
	// The END button and the detail.
	abortFailed: "Abort failed — try again",
	endProcess: "End this background process",
	endLabel: (label: string, title: string) => `End ${label} in ${title}`,
	cost: "Cost",
	context: "Context",
	model: "Model",
	steps: "Steps",
	openSession: "Open session →",
	stopping: "Stopping…",
	// Elapsed time (formatElapsed): 45s / 3m 04s / 1h 12m.
	seconds: (s: number) => `${s}s`,
	minutesSeconds: (m: number, ss: string) => `${m}m ${ss}s`,
	hoursMinutes: (h: number, mm: string) => `${h}h ${mm}m`,
};

export type ActivityStrings = typeof en;

const zh: ActivityStrings = {
	backgroundAgents: "后台助手",
	totalCostTitle: "运行中的总费用（估算）",
	extraction: (phase) => `提取 — ${phase}`,
	phase: { running: "运行中", queued: "排队中", extracting: "提取中", waiting: "等待中", auditing: "核查中", merging: "合并中", embedding: "嵌入中" },
	researcher: "资料助手",
	demoBuilder: "演示助手",
	figureMaker: "画图助手",
	pdfReader: "PDF 助手",
	pluginWorker: "插件助手",
	subAgent: "子助手",
	needsModelSetup: "需要设置模型",
	needsProviderKey: "需要服务商密钥",
	abortFailed: "停止失败，请重试",
	endProcess: "结束这个后台任务",
	endLabel: (label, title) => `结束“${title}”中的${label}`,
	cost: "费用",
	context: "上下文",
	model: "模型",
	steps: "步数",
	openSession: "打开会话 →",
	stopping: "正在停止…",
	seconds: (s) => `${s}秒`,
	minutesSeconds: (m, ss) => `${m}分${ss}秒`,
	hoursMinutes: (h, mm) => `${h}小时${mm}分`,
};

export function activityStrings(locale: AppLanguage): ActivityStrings {
	return locale === "zh" ? zh : en;
}

export function useActivityStrings(): ActivityStrings {
	return activityStrings(useAppLocale());
}
