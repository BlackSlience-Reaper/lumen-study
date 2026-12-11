/**
 * THE SIDE QUESTION'S TEXT (the transcript's forks, components/fork-fold.tsx,
 * and the selection's Ask popover that opens one), in English and Chinese.
 * The language is the app's (components/app-locale.tsx).
 */

import type { AppLanguage } from "@/src/core";
import { useAppLocale } from "@/components/app-locale";

const en = {
	placeholderPassage: "Ask about this passage…",
	placeholderFollowUp: "Ask a follow-up…",
	showQuoted: "Show the quoted tutor text",
	showInLesson: "Show in the lesson",
	micLevel: "Microphone input level",
	sideQuestion: "Fork question",
	/** The button at a segment's end that opens a fork's input. */
	fork: "Fork",
	forkTitle: "Ask about this part in a fork; the lesson goes on",
	/** A fold's label, before its first question. */
	forkLabel: "Fork: ",
	forkReplies: (count: number) => count === 1 ? "1 reply" : `${count} replies`,
	forkPlaceholder: "Ask about this part…",
	cancel: "Cancel",
	stopped: "Stopped",
	answering: "Answering",
	retryAnswer: "Retry answer",
	stopDictation: "Stop dictating into the fork",
	startDictation: "Start side dictation",
	dictate: "Dictate a fork question",
	stopAnswer: "Stop side answer",
	send: "Send the fork question",

	// The selection toolbar's Ask and its popover.
	ask: "Ask",
	askAboutSelection: "Ask the teacher about this selection",
	shortenSelection: "Shorten selection",
	/** The Cite comment field's words, for a question to the teacher. */
	askCopy: {
		label: "Ask the teacher about this selection",
		description: "Enter to send the question to the teacher; Shift+Enter for a new line; Escape to discard it.",
		placeholder: "Ask the teacher about this…",
		save: "Send",
		tooLong: "Questions can contain up to 8,000 characters.",
		shorten: "Shorten question",
	},
};

export type SideThreadStrings = typeof en;

const zh: SideThreadStrings = {
	placeholderPassage: "就这段内容提问…",
	placeholderFollowUp: "继续追问…",
	showQuoted: "显示引用的导师原文",
	showInLesson: "在课程中显示",
	micLevel: "麦克风输入音量",
	sideQuestion: "分叉提问",
	fork: "分叉提问",
	forkTitle: "就这一段单独提问，不打断讲解",
	forkLabel: "分叉：",
	forkReplies: (count: number) => `${count} 条回复`,
	forkPlaceholder: "就这一段单独问…",
	cancel: "取消",
	stopped: "已停止",
	answering: "正在回答",
	retryAnswer: "重新回答",
	stopDictation: "停止语音输入",
	startDictation: "开始语音输入",
	dictate: "语音输入分叉提问",
	stopAnswer: "停止回答",
	send: "发送分叉提问",

	ask: "提问",
	askAboutSelection: "就选中的内容向导师提问",
	shortenSelection: "请缩短选中的内容",
	askCopy: {
		label: "就选中的内容向导师提问",
		description: "Enter 发给导师，Shift+Enter 换行，Esc 放弃。",
		placeholder: "就这段问问导师…",
		save: "发送",
		tooLong: "问题最多 8,000 个字符。",
		shorten: "缩短问题",
	},
};

export function sideThreadStrings(locale: AppLanguage): SideThreadStrings {
	return locale === "zh" ? zh : en;
}

export function useSideThreadStrings(): SideThreadStrings {
	return sideThreadStrings(useAppLocale());
}
