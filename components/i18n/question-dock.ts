/**
 * THE ANSWER DOCKS' TEXT (question dock and practice dock), in English and
 * Chinese. The language is the app's (components/app-locale.tsx).
 */

import type { AppLanguage } from "@/src/core";
import { useAppLocale } from "@/components/app-locale";

const en = {
	yourThinking: "Your thinking",
	yourAnswer: "Your answer",
	confidence: "Confidence",
	confidenceAria: "Confidence — the probability your selected answer is correct",
	confidenceTitle: "The probability your selected answer is correct — 50% is a coin flip. Adjust with ←/→.",
	dontKnow: "I don't know",
	other: "Other…",
	otherPlaceholder: "Type your own answer…",
	answerPlaceholder: "Type your answer…",
	thinkingPlaceholder: "Why this answer? Whatever comes to mind.",
	submitAnswer: "Submit answer",
	submit: "Submit",
	submitAll: "Submit all",
	next: "Next",
	checking: "Checking…",
	showAnswer: "Show answer",
	retry: "Retry",
	notCorrect: "Not correct.",
	formula: "Formula",
	insertFormula: (chord: string) => `Insert a formula (${chord})`,
	compacting: "compacting session…",
	hintSubmitNewline: "↵ submits · ⇧↵ newline",
	hintSubmitNewlineFormula: (chord: string) => `↵ submits · ⇧↵ newline · ${chord} formula`,
	hintTemplate: "↵ submits · ⇥ next blank",
	/** Enter pressed before the card has an answer (#3). */
	nudgePick: "Pick an answer first — or “I don't know”.",
	nudgePickOption: "Pick an option first.",
	nudgeType: "Type your answer first.",
	nudgeChange: "Change your answer before checking it again.",
	checkYourUnderstanding: "Check your understanding",
	challengeProblem: "Challenge problem",
	kind: {
		probe: "Probe",
		recall: "Recall",
		challenge: "Challenge",
		prediction: "Prediction",
		check: "Check",
		numeric: "Numeric",
		explain: "Explain",
		question: "Question",
	},
	// The practice dock.
	problem: "Problem",
	practiceThinkingPlaceholder: "Work here, think out loud.",
	submitThinking: "Submit thinking",
};

export type QuestionDockStrings = typeof en;

const zh: QuestionDockStrings = {
	yourThinking: "我的思路",
	yourAnswer: "我的答案",
	confidence: "把握",
	confidenceAria: "把握：你认为所选答案正确的概率",
	confidenceTitle: "你认为所选答案正确的概率，50% 相当于抛硬币。可用 ←/→ 调整。",
	dontKnow: "我不知道",
	other: "其他…",
	otherPlaceholder: "写下你自己的答案…",
	answerPlaceholder: "写下你的答案…",
	thinkingPlaceholder: "为什么选这个？想到什么写什么。",
	submitAnswer: "提交答案",
	submit: "提交",
	submitAll: "全部提交",
	next: "下一题",
	checking: "正在检查…",
	showAnswer: "看答案",
	retry: "重试",
	notCorrect: "不对。",
	formula: "公式",
	insertFormula: (chord) => `插入公式（${chord}）`,
	compacting: "正在压缩会话…",
	hintSubmitNewline: "↵ 提交 · ⇧↵ 换行",
	hintSubmitNewlineFormula: (chord) => `↵ 提交 · ⇧↵ 换行 · ${chord} 公式`,
	hintTemplate: "↵ 提交 · ⇥ 下一空",
	nudgePick: "先选一个答案，或选「我不知道」。",
	nudgePickOption: "先选一个选项。",
	nudgeType: "先写下你的答案。",
	nudgeChange: "改一改答案再检查。",
	checkYourUnderstanding: "检验一下理解",
	challengeProblem: "挑战题",
	kind: {
		probe: "摸底",
		recall: "回忆",
		challenge: "挑战",
		prediction: "预测",
		check: "检验",
		numeric: "数值",
		explain: "解释",
		question: "提问",
	},
	problem: "题目",
	practiceThinkingPlaceholder: "在这里一步步做，边做边说。",
	submitThinking: "提交思路",
};

export function questionDockStrings(locale: AppLanguage): QuestionDockStrings {
	return locale === "zh" ? zh : en;
}

export function useQuestionDockStrings(): QuestionDockStrings {
	return questionDockStrings(useAppLocale());
}
