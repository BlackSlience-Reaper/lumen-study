/**
 * THE SESSION MODES' TEXT (labels, menu hints, composer placeholders and
 * the draft's greeting), in English and Chinese. The modes themselves live
 * in components/session-modes.ts; the language is the app's
 * (components/app-locale.tsx).
 */

import type { AppLanguage, ChatPacing } from "@/src/core";
import { useAppLocale } from "@/components/app-locale";
import type { SessionMode } from "@/components/session-modes";

interface ModeStrings {
	label: Record<SessionMode, string>;
	hint: Record<SessionMode, string>;
	placeholder: Record<SessionMode, string>;
	greeting: (mode: SessionMode, name?: string) => string;
	menuLabel: string;
	/** The pacing menu beside the mode (finals-week plan #13). */
	pacing: {
		menuLabel: string;
		label: Record<ChatPacing, string>;
		hint: Record<ChatPacing, string>;
		saveFailed: string;
	};
}

const en: ModeStrings = {
	label: { auto: "Auto", teach: "Teach", practice: "Practice", ask: "Ask", intake: "Intake" },
	hint: {
		auto: "The agent picks teaching, practice or a direct answer as it goes.",
		teach: "The teacher opens by probing what you already know.",
		practice: "Practice nodes from your graph, a topic, or your own problem.",
		ask: "Ask a question directly, with images, text or PDFs.",
		intake: "Tell your tutor about yourself and your courses.",
	},
	placeholder: {
		auto: "What do you want to learn?",
		teach: "What do you want to learn?",
		practice: "What do you want to practice?",
		ask: "What do you want to ask?",
		intake: "Tell me about yourself, and attach notes or course folders if you have them",
	},
	greeting: (mode, name) => {
		if (mode === "intake") return name ? `Let's get to know you, ${name}.` : "Let's get to know you.";
		const verb = mode === "practice" ? "practice" : mode === "ask" ? "figure out" : "learn";
		return name ? `What shall we ${verb}, ${name}?` : `What shall we ${verb}?`;
	},
	menuLabel: "Session mode",
	pacing: {
		menuLabel: "Pacing",
		label: { deep: "Deep", cram: "Exam cram" },
		hint: {
			deep: "Probe what you know, build real understanding, then check it.",
			cram: "Exam soon: a quick probe at most, the exam frame (key points, formulas, question types, traps), then exam-style questions.",
		},
		saveFailed: "Could not change the pacing.",
	},
};

const zh: ModeStrings = {
	label: { auto: "自动", teach: "讲解", practice: "练习", ask: "提问", intake: "学习画像" },
	hint: {
		auto: "导师边学边判断，自动在讲解、练习和直接回答之间切换。",
		teach: "导师先摸底你已经掌握了什么，再开始讲。",
		practice: "练习图谱里的知识点、一个主题，或你自己的题目。",
		ask: "直接提问，可以附上图片、文本或 PDF。",
		intake: "告诉导师你的情况和正在学的课程。",
	},
	placeholder: {
		auto: "你想学什么？",
		teach: "你想学什么？",
		practice: "你想练什么？",
		ask: "你想问什么？",
		intake: "介绍一下你自己，有笔记或课程文件夹也可以一起附上",
	},
	greeting: (mode, name) => {
		if (mode === "intake") return name ? `${name}，先来认识一下你吧。` : "先来认识一下你吧。";
		const verb = mode === "practice" ? "练点什么" : mode === "ask" ? "弄明白什么" : "学点什么";
		return name ? `${name}，今天想${verb}？` : `今天想${verb}？`;
	},
	menuLabel: "会话模式",
	pacing: {
		menuLabel: "节奏",
		label: { deep: "深度理解", cram: "考前速通" },
		hint: {
			deep: "先摸底，再把道理讲透，最后检验。",
			cram: "临近考试：最多简短摸底，直接给考点框架、核心公式、题型套路和易错点，再上高频真题式检验。",
		},
		saveFailed: "节奏没能切换。",
	},
};

export function modeStrings(locale: AppLanguage): ModeStrings {
	return locale === "zh" ? zh : en;
}

export function useModeStrings(): ModeStrings {
	return modeStrings(useAppLocale());
}
