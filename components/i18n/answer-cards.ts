/**
 * THE ANSWERED CARDS' TEXT (an answered question, a question set in the
 * transcript, the practice problem and conclusion cards), in English and
 * Chinese. The language is the app's (components/app-locale.tsx).
 */

import type { AppLanguage } from "@/src/core";
import { useAppLocale } from "@/components/app-locale";

const en = {
	// The hints he was given on a question.
	hideHints: "Hide hints",
	hintsUsed: (n: number) => `Hints used (${n})`,
	hintLabel: (n: number) => `Hint ${n}:`,
	/** A card's place in a question set. */
	questionOf: (index: number, total: number) => `Question ${index} of ${total}`,
	/** After the question text of a skipped or paused card. */
	skippedSuffix: " — skipped",
	pausedSuffix: (asked: boolean) => ` — paused${asked ? ": you asked the teacher" : ""}`,
	/** The verdict words (components/tool-run-groups.ts Verdict): the card's
	 *  badge, a question set's summary and rows. A dismissed question reads
	 *  "skipped". */
	verdict: {
		correct: "correct",
		incorrect: "incorrect",
		"didn't know": "didn't know",
		"showed answer": "showed answer",
		paused: "paused",
		dismissed: "skipped",
	},
	correctWithHints: (n: number) => `correct · ${n} ${n === 1 ? "hint" : "hints"}`,
	notGraded: "Not graded automatically",
	answeredDontKnow: "Answered “I don't know”.",
	yourThinking: "Your thinking",
	why: "Why",
	hideWhy: "Hide why",
	whyLabel: "Why: ",
	theAnswer: "The answer: ",

	// A question set in the transcript.
	questionSet: "Question set",
	questionCount: (n: number) => `${n} questions`,
	verdictCount: (n: number, word: string) => `${n} ${word}`,
	listSeparator: ", ",
	setRow: (index: number, word: string | null) => `Question ${index}${word ? `: ${word}` : ""}`,

	// The practice cards.
	problem: "Problem",
	problemDismissed: "Problem dismissed.",
	concluded: "Concluded",
	modelSolution: "Model solution",
	outcome: {
		solved: "Solved",
		solvedWithHints: "Solved with hints",
		movedOn: "Moved on",
		surrendered: "Surrendered",
		dismissed: "Dismissed",
	} as Record<string, string>,
	metadata: "Metadata",
	meta: {
		mode: "Mode",
		targets: "Targets",
		untagged: "untagged",
		outcome: "Outcome",
		hintRung: "Hint rung",
		missClass: "Miss class",
		retest: "Retest",
		none: "none",
		yes: "yes",
		no: "no",
	},
};

export type AnswerCardStrings = typeof en;

const zh: AnswerCardStrings = {
	hideHints: "收起提示",
	hintsUsed: (n) => `用过的提示（${n}）`,
	hintLabel: (n) => `提示 ${n}：`,
	questionOf: (index, total) => `第 ${index} 题，共 ${total} 题`,
	skippedSuffix: " — 已跳过",
	pausedSuffix: (asked) => ` — 已暂停${asked ? "：你向导师提了问" : ""}`,
	verdict: {
		correct: "正确",
		incorrect: "错误",
		"didn't know": "不知道",
		"showed answer": "看了答案",
		paused: "已暂停",
		dismissed: "已跳过",
	},
	correctWithHints: (n) => `正确 · 用了 ${n} 个提示`,
	notGraded: "未自动批改",
	answeredDontKnow: "回答了「我不知道」。",
	yourThinking: "我的思路",
	why: "解析",
	hideWhy: "收起解析",
	whyLabel: "解析：",
	theAnswer: "答案：",

	questionSet: "题组",
	questionCount: (n) => `${n} 题`,
	verdictCount: (n, word) => `${n} 题${word}`,
	listSeparator: "，",
	setRow: (index, word) => `第 ${index} 题${word ? `：${word}` : ""}`,

	problem: "题目",
	problemDismissed: "题目已跳过。",
	concluded: "已结束",
	modelSolution: "参考解答",
	outcome: {
		solved: "已解出",
		solvedWithHints: "借助提示解出",
		movedOn: "先放下",
		surrendered: "已放弃",
		dismissed: "已跳过",
	},
	metadata: "元数据",
	meta: {
		mode: "模式",
		targets: "目标",
		untagged: "未标注",
		outcome: "结果",
		hintRung: "提示层级",
		missClass: "错误类型",
		retest: "复测",
		none: "无",
		yes: "是",
		no: "否",
	},
};

export function answerCardStrings(locale: AppLanguage): AnswerCardStrings {
	return locale === "zh" ? zh : en;
}

export function useAnswerCardStrings(): AnswerCardStrings {
	return answerCardStrings(useAppLocale());
}
