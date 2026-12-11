/**
 * THE STATS BAR'S TEXT (the row under the composer and its detail
 * popover), in English and Chinese. The language is the app's
 * (components/app-locale.tsx).
 */

import type { AppLanguage } from "@/src/core";
import { useAppLocale } from "@/components/app-locale";

const en = {
	sessionStats: "Session stats",
	contextLastCall: "Context (last call)",
	claudeCodeWindow: "Window reported by Claude Code; may be lower for auto-compaction.",
	totalCost: "Total cost",
	promptFromCache: "Prompt from cache",
	promptFromCacheTitle: (scope: string) => `Share of all prompt tokens served from cache: cache reads ÷ (fresh input + cache reads + cache writes). Not the console's Read ratio. ${scope}`,
	writeAmortization: "Write amort.",
	writeAmortizationTitle: (scope: string) => `Cache-read tokens per cache-written token, as in the Anthropic console. ${scope}`,
	expiredRewrites: "Expired rewrites",
	keepWarmPings: "Keep-warm pings",
	manageChatGPTUsage: "Manage ChatGPT usage",
	unpricedTurns: "Unpriced turns",
	models: "Models",
	sessionCallsScope: "Covers only this session's conversation, side-chat, compaction and keep-warm calls.",
	/** The reminder shown with the figures hidden (finals-week plan #10). */
	nearCompaction: (percent: number) => `Context ${percent}% · compacting soon`,
	nearCompactionTitle: "This conversation is close to the size at which older turns get summarized. Click for details.",
};

export type StatsBarStrings = typeof en;

const zh: StatsBarStrings = {
	sessionStats: "会话统计",
	contextLastCall: "上下文（最近一次调用）",
	claudeCodeWindow: "窗口大小由 Claude Code 报告；自动压缩可能更早触发。",
	totalCost: "总费用",
	promptFromCache: "缓存命中的提示",
	promptFromCacheTitle: (scope) => `所有提示 token 中由缓存提供的比例：缓存读取 ÷（新输入 + 缓存读取 + 缓存写入）。不同于控制台的 Read 比率。${scope}`,
	writeAmortization: "写入摊销",
	writeAmortizationTitle: (scope) => `每写入一个缓存 token 对应的缓存读取 token 数，与 Anthropic 控制台一致。${scope}`,
	expiredRewrites: "过期重写",
	keepWarmPings: "保温请求",
	manageChatGPTUsage: "管理 ChatGPT 用量",
	unpricedTurns: "未计价的回合",
	models: "模型",
	sessionCallsScope: "只统计本会话的对话、侧边提问、压缩和保温调用。",
	nearCompaction: (percent) => `上下文 ${percent}% · 即将压缩`,
	nearCompactionTitle: "这段对话快要达到压缩阈值，较早的内容会被总结。点击查看详情。",
};

export function statsBarStrings(locale: AppLanguage): StatsBarStrings {
	return locale === "zh" ? zh : en;
}

export function useStatsBarStrings(): StatsBarStrings {
	return statsBarStrings(useAppLocale());
}
