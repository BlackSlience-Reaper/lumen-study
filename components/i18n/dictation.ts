/**
 * THE DICTATION CONTROLS' TEXT (components/dictation.tsx's button and
 * strip, dictation-language.tsx's picker), in English and Chinese. The
 * language is the app's (components/app-locale.tsx).
 *
 * The dictation hook keeps its errors in English (callers compare them and
 * plugins receive them); `error` only words the known ones for display. An
 * unknown message (a server's own) shows as it came.
 */

import type { AppLanguage } from "@/src/core";
import { useAppLocale } from "@/components/app-locale";

const ERRORS_ZH: Record<string, string> = {
	"Dictation needs a Deepgram key": "语音输入需要 Deepgram 密钥",
	"Dictation is active elsewhere": "其他地方正在语音输入",
	"Microphone permission denied": "麦克风权限被拒绝",
	"Deepgram reconnect failed": "Deepgram 重新连接失败",
	"Dictation transcript could not be applied": "转写的文字没能写入",
	"Dictation transcript delivery canceled": "转写的文字已取消写入",
	"Dictation language unavailable": "语音输入语言不可用",
	"mic unavailable": "麦克风不可用",
	"token unavailable": "无法获取语音输入令牌",
	"Could not load dictation language. Try again.": "语音输入语言没能加载，请重试。",
	"Could not save dictation language. Try again.": "语音输入语言没能保存，请重试。",
};

const en = {
	error: (message: string) => message,
	dictate: "Dictate",
	failed: (error: string) => `Dictation failed: ${error}`,
	start: "Start dictation",
	stopHint: "Stop dictation (Esc)",
	stopLabel: "Stop dictation",
	stop: "Stop",
	// The language picker.
	language: (label: string) => `Dictation language: ${label}`,
	searchLanguages: "Search dictation languages",
	searchPlaceholder: "Search languages…",
	noLanguages: "No languages match.",
};

export type DictationStrings = typeof en;

const zh: DictationStrings = {
	error: (message) => {
		const lost = /^Deepgram connection lost \((.*)\)$/.exec(message);
		if (lost) return `Deepgram 连接中断（${lost[1]}）`;
		return ERRORS_ZH[message] ?? message;
	},
	dictate: "语音输入",
	failed: (error) => `语音输入失败：${error}`,
	start: "开始语音输入",
	stopHint: "停止语音输入（Esc）",
	stopLabel: "停止语音输入",
	stop: "停止",
	language: (label) => `语音输入语言：${label}`,
	searchLanguages: "搜索语音输入语言",
	searchPlaceholder: "搜索语言…",
	noLanguages: "没有匹配的语言。",
};

export function dictationStrings(locale: AppLanguage): DictationStrings {
	return locale === "zh" ? zh : en;
}

export function useDictationStrings(): DictationStrings {
	return dictationStrings(useAppLocale());
}
