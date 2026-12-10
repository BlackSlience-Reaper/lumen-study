/**
 * THE EXTRACTION COVERAGE SURFACES' TEXT (components/extraction-coverage.tsx:
 * the chat top bar's ring, its popover, and the session menu's coverage
 * block), in English and Chinese. The language is the app's
 * (components/app-locale.tsx).
 */

import type { AppLanguage } from "@/src/core";
import { useAppLocale } from "@/components/app-locale";

interface CoverageStrings {
	extracting: string;
	fullyExtracted: string;
	tokUncovered: (tokens: string) => string;
	messagesUnextracted: (n: number) => string;
	refused: string;
	running: string;
	extract: string;
	ringHint: string;
	title: string;
	uncovered: string;
	covered: string;
	tokens: (tokens: string) => string;
	messages: string;
	chunkThreshold: string;
	lastExtraction: string;
	status: string;
	extractNow: string;
	/** The last fold's age; null keeps the sidebar's English timeAgo. */
	ago: ((iso: string) => string) | null;
}

const en: CoverageStrings = {
	extracting: "extracting…",
	fullyExtracted: "fully extracted",
	tokUncovered: (tokens) => `${tokens} tok uncovered`,
	messagesUnextracted: (n) => `${n} message${n === 1 ? "" : "s"} unextracted`,
	refused: "Extraction couldn't start",
	running: "Running",
	extract: "Extract",
	ringHint: "How much of this session isn't mapped yet",
	title: "Extraction coverage",
	uncovered: "Uncovered",
	covered: "Covered",
	tokens: (tokens) => `${tokens} tokens`,
	messages: "Messages",
	chunkThreshold: "Chunk threshold",
	lastExtraction: "Last extraction",
	status: "Status",
	extractNow: "Extract now",
	ago: null,
};

/** "刚刚", "5 分钟前", "3 小时前", "2 天前", then the date (the sidebar's steps). */
function agoZh(iso: string, now = new Date()): string {
	const ms = now.getTime() - new Date(iso).getTime();
	if (ms < 60_000) return "刚刚";
	const min = Math.floor(ms / 60_000);
	if (min < 60) return `${min} 分钟前`;
	const h = Math.floor(min / 60);
	if (h < 24) return `${h} 小时前`;
	const d = Math.floor(h / 24);
	if (d < 7) return `${d} 天前`;
	const date = new Date(iso);
	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

const zh: CoverageStrings = {
	extracting: "正在提取…",
	fullyExtracted: "已全部提取",
	tokUncovered: (tokens) => `${tokens} tokens 未覆盖`,
	messagesUnextracted: (n) => `${n} 条消息未提取`,
	refused: "提取没能开始",
	running: "运行中",
	extract: "提取",
	ringHint: "这个会话还有多少内容没加入图谱",
	title: "提取覆盖",
	uncovered: "未覆盖",
	covered: "已覆盖",
	tokens: (tokens) => `${tokens} tokens`,
	messages: "消息",
	chunkThreshold: "提取阈值",
	lastExtraction: "上次提取",
	status: "状态",
	extractNow: "立即提取",
	ago: agoZh,
};

export function coverageStrings(locale: AppLanguage): CoverageStrings {
	return locale === "zh" ? zh : en;
}

export function useCoverageStrings(): CoverageStrings {
	return coverageStrings(useAppLocale());
}
