/**
 * SHORT NOTICES AROUND THE CONTENT AREA (the file-path drop zone, the
 * sessions-moved notice, the startup announcement's close buttons), in
 * English and Chinese. The language is the app's (components/app-locale.tsx).
 * The drop zone's browser notice is BROWSER_NOTICE / components/i18n/home.ts.
 */

import type { AppLanguage } from "@/src/core";
import { useAppLocale } from "@/components/app-locale";

/** Why a session was not moved (components/batch-move.ts SkipReason). */
type SkipReason = "busy" | "winding down" | "failed";

const en = {
	// ── The file-path drop zone ─────────────────────────────────────────
	dropToAttach: "Drop to attach file paths",
	noPaths: "No local file paths were available. Drop existing files or folders from your computer.",
	openChatFirst: "Open a chat to attach file paths.",
	someWithoutPath: "Some dropped items had no available file path.",
	dismissNotice: "Dismiss attachment notice",

	// ── Moving several sessions to a project (batch-move.ts) ────────────
	movedNone: (project: string) => `No sessions moved to ${project}`,
	moved: (n: number, project: string) => `Moved ${n} session${n === 1 ? "" : "s"} to ${project}`,
	/** `why`: the reason in parentheses. */
	movedSkipped: (head: string, skipped: number, why: string) => `${head}; ${skipped} skipped ${why}.`,
	movedDone: (head: string) => `${head}.`,
	skipReason: { busy: "busy", "winding down": "winding down", failed: "failed" } as Record<SkipReason, string>,
	/** One reason, or several with their counts. */
	oneReason: (reason: string) => `(${reason})`,
	reasonCount: (n: number, reason: string) => `${n} ${reason}`,
	reasons: (parts: readonly string[]) => `(${parts.join(", ")})`,

	// ── The startup announcement ────────────────────────────────────────
	closeAnnouncement: "Close announcement",
	close: "Close",
};

export type NoticeStrings = typeof en;

const zh: NoticeStrings = {
	dropToAttach: "松开即可附加文件路径",
	noPaths: "没有拿到本地文件路径。请拖入电脑上已有的文件或文件夹。",
	openChatFirst: "请先打开一个会话，再附加文件路径。",
	someWithoutPath: "有些拖入的项目没有可用的文件路径。",
	dismissNotice: "关闭附件提示",

	movedNone: (project) => `没有会话移到“${project}”`,
	moved: (n, project) => `已将 ${n} 个会话移到“${project}”`,
	movedSkipped: (head, skipped, why) => `${head}；跳过 ${skipped} 个${why}。`,
	movedDone: (head) => `${head}。`,
	skipReason: { busy: "正忙", "winding down": "记忆更新收尾中", failed: "失败" },
	oneReason: (reason) => `（${reason}）`,
	reasonCount: (n, reason) => `${n} 个${reason}`,
	reasons: (parts) => `（${parts.join("，")}）`,

	closeAnnouncement: "关闭公告",
	close: "关闭",
};

export function noticeStrings(locale: AppLanguage): NoticeStrings {
	return locale === "zh" ? zh : en;
}

export function useNoticeStrings(): NoticeStrings {
	return noticeStrings(useAppLocale());
}
