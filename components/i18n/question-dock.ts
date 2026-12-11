/**
 * THE ANSWER DOCKS' TEXT (question dock and practice dock, and what sits in
 * or beside them: the question set's header, the ask box, hints, a
 * challenge's attempts, attachments, the formula row, the plugin docks), in
 * English and Chinese. The language is the app's (components/app-locale.tsx).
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

	/** After the card's label on a multi-select question (" · " before it). */
	selectAllThatApply: "select all that apply",
	/** The confidence slider's spoken value. */
	percentValue: (percent: number) => `${percent} percent`,
	/** The collapsed bars' call to action: the reveal invitation, the scroll strip. */
	open: "Open",
	answerBar: "Answer",
	/** The question helper's failures (components/use-answer-assist.ts,
	 *  components/use-question-assist.ts), shown in the dock. */
	challengeHintUnavailable: "Hint unavailable — try again or show the answer.",
	checkUnavailable: "Couldn't check your answer — try again or show the answer.",
	answerTooLong: (max: string) => `Answers can contain up to ${max} characters.`,
	/** A numeric question's answer field. */
	numericPlaceholder: "A number — with its unit if it has one",

	// A question set's header and its held (checked or skipped) question.
	setNav: {
		previous: "Previous question",
		next: "Next question",
		dot: (n: number, state: string) => `Question ${n}: ${state}`,
		state: {
			empty: "not answered yet",
			answered: "answered",
			skipped: "skipped",
			locked: "checked",
		},
		youSkipped: "You skipped this question.",
		answerIt: "Answer it",
		flagged: "flagged as unsure",
	},

	// The ask box under the card.
	askBox: {
		placeholder: "Ask the teacher about this question…",
		ariaLabel: "Ask the teacher about this question",
		idleHint: "↵ ask · ⇧↵ newline",
		hint: "Hint",
		askTeacher: "Ask teacher",
	},
	/** Why Ask teacher is off: chat.tsx passes these English sentences
	 *  (ASK_BROKEN_QUESTION_FIRST, ASK_WAIT_FOR_TEACHER and its literals);
	 *  askReasonText shows them in the language in use. */
	askReasons: {
		brokenQuestionFirst: "Retry or discard the broken question first",
		compacting: "compacting session…",
		syncing: "syncing…",
		waitForTeacher: "Wait for the teacher to finish",
		preparing: "preparing…",
	},

	// The hints used on the open question.
	hints: {
		hint: (n: number) => `Hint ${n}`,
		gettingHint: "Getting a hint",
		gettingHintEllipsis: "Getting a hint…",
		unavailable: "Hint unavailable — try again",
		requestTooLong: (max: string) => `Hint requests can contain up to ${max} characters.`,
	},

	// A challenge's earlier attempts (dock and answered card).
	attempts: {
		dontKnow: "“I don't know”",
		attempt: (n: number) => `Attempt ${n}`,
		notCorrect: "— not correct",
		hint: "Hint:",
	},

	// The question's attachments.
	attachments: {
		cropping: "Cropping the figure…",
		cropFailed: "Couldn't crop the figure — showing the whole page.",
		imageFailed: "The image could not be loaded.",
		loadingImage: "Loading image…",
		openLarge: "Open the figure large",
		figure: "Figure",
		drawing: "Drawing the figure…",
		drawFailed: "The figure could not be drawn.",
	},

	// The insert-formula row and the fill-in form's boxes.
	formulaRow: {
		ariaLabel: "Formula",
		placeholder: "Formula — / fraction, sqrt root, ^ power",
		hint: "↵ insert · esc cancel",
	},
	blank: (n: number) => `Blank ${n}`,

	// The plugin docks.
	plugin: {
		preparingProblem: "Preparing problem…",
		problemUnavailable: "Problem unavailable",
		preparingQuestion: "Preparing question…",
		questionUnavailable: "Question unavailable",
		dismissQuestion: "Dismiss question",
	},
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

	selectAllThatApply: "可多选",
	percentValue: (percent) => `${percent}%`,
	open: "打开",
	answerBar: "作答",
	challengeHintUnavailable: "暂时拿不到提示，请重试或看答案。",
	checkUnavailable: "没能检查你的答案，请重试或看答案。",
	answerTooLong: (max) => `答案最多 ${max} 个字符。`,
	numericPlaceholder: "一个数值，有单位就带上单位",

	setNav: {
		previous: "上一题",
		next: "下一题",
		dot: (n, state) => `第 ${n} 题：${state}`,
		state: {
			empty: "未作答",
			answered: "已作答",
			skipped: "已跳过",
			locked: "已检查",
		},
		youSkipped: "你跳过了这道题。",
		answerIt: "回答这题",
		flagged: "已标记存疑",
	},

	askBox: {
		placeholder: "就这道题问问导师…",
		ariaLabel: "就这道题向导师提问",
		idleHint: "↵ 提问 · ⇧↵ 换行",
		hint: "提示",
		askTeacher: "问导师",
	},
	askReasons: {
		brokenQuestionFirst: "请先重试或丢弃出错的题目",
		compacting: "正在压缩会话…",
		syncing: "正在同步…",
		waitForTeacher: "请等导师说完",
		preparing: "正在准备…",
	},

	hints: {
		hint: (n) => `提示 ${n}`,
		gettingHint: "正在获取提示",
		gettingHintEllipsis: "正在获取提示…",
		unavailable: "暂时拿不到提示，请重试",
		requestTooLong: (max) => `提示请求最多 ${max} 个字符。`,
	},

	attempts: {
		dontKnow: "「我不知道」",
		attempt: (n) => `第 ${n} 次尝试`,
		notCorrect: "— 不对",
		hint: "提示：",
	},

	attachments: {
		cropping: "正在裁剪插图…",
		cropFailed: "插图没能裁剪出来，先显示整页。",
		imageFailed: "图片加载失败。",
		loadingImage: "正在加载图片…",
		openLarge: "放大查看插图",
		figure: "插图",
		drawing: "正在绘制插图…",
		drawFailed: "插图没能画出来。",
	},

	formulaRow: {
		ariaLabel: "公式",
		placeholder: "公式：/ 分数，sqrt 根号，^ 乘方",
		hint: "↵ 插入 · esc 取消",
	},
	blank: (n) => `第 ${n} 空`,

	plugin: {
		preparingProblem: "正在准备题目…",
		problemUnavailable: "题目不可用",
		preparingQuestion: "正在准备题目…",
		questionUnavailable: "题目不可用",
		dismissQuestion: "跳过这道题",
	},
};

export function questionDockStrings(locale: AppLanguage): QuestionDockStrings {
	return locale === "zh" ? zh : en;
}

export function useQuestionDockStrings(): QuestionDockStrings {
	return questionDockStrings(useAppLocale());
}

/** Why Ask teacher is off, in the language in use: the reasons arrive as
 *  English sentences (en.askReasons); any other text shows as it is. */
export function askReasonText(reason: string, t: QuestionDockStrings): string {
	for (const key of Object.keys(en.askReasons) as (keyof QuestionDockStrings["askReasons"])[]) {
		if (en.askReasons[key] === reason) return t.askReasons[key];
	}
	return reason;
}
