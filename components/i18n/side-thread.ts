/**
 * THE SIDE QUESTION'S TEXT (the side thread, docked or floating, and the
 * selection's Ask popover that opens it), in English and Chinese. The
 * language is the app's (components/app-locale.tsx).
 */

import type { AppLanguage } from "@/src/core";
import { useAppLocale } from "@/components/app-locale";

const en = {
	placeholderPassage: "Ask about this passage…",
	placeholderFollowUp: "Ask a follow-up…",
	placeholderNew: "Ask a side question…",
	showQuoted: "Show the quoted tutor text",
	showInLesson: "Show in the lesson",
	micLevel: "Microphone input level",
	sideQuestion: "Side question",
	dock: "Dock side conversation",
	float: "Float side conversation",
	pinToSide: "Pin to side",
	unpinToFloat: "Unpin to float",
	closeConversation: "Close side conversation",
	close: "Close",
	stopped: "Stopped",
	answering: "Answering",
	retryAnswer: "Retry answer",
	stopDictation: "Stop side dictation",
	startDictation: "Start side dictation",
	dictate: "Dictate side question",
	stopAnswer: "Stop side answer",
	send: "Send side question",

	// The selection toolbar's Ask and its popover.
	ask: "Ask",
	askAboutSelection: "Ask the teacher about this selection",
	shortenSelection: "Shorten selection",
	/** ASK_WAIT_FOR_SIDE_ANSWER (components/ask-teacher-popover.tsx). */
	waitForSideAnswer: "Wait for the side answer to finish",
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
	placeholderNew: "提一个侧边追问…",
	showQuoted: "显示引用的导师原文",
	showInLesson: "在课程中显示",
	micLevel: "麦克风输入音量",
	sideQuestion: "侧边追问",
	dock: "把侧边追问停靠到侧边",
	float: "让侧边追问浮动显示",
	pinToSide: "固定到侧边",
	unpinToFloat: "取消固定，改为浮动",
	closeConversation: "关闭侧边追问",
	close: "关闭",
	stopped: "已停止",
	answering: "正在回答",
	retryAnswer: "重新回答",
	stopDictation: "停止语音输入",
	startDictation: "开始语音输入",
	dictate: "语音输入侧边追问",
	stopAnswer: "停止回答",
	send: "发送侧边追问",

	ask: "提问",
	askAboutSelection: "就选中的内容向导师提问",
	shortenSelection: "请缩短选中的内容",
	waitForSideAnswer: "请等侧边回答结束",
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
