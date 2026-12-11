/**
 * THE SESSION PAGE'S TEXT (top bar, transcript chrome, empty states, the
 * dock's own lines and the composer), in English and Chinese. The language
 * is the app's (components/app-locale.tsx). The plan surfaces have their own
 * file (components/i18n/plan.ts).
 *
 * Only what the learner reads: nothing here is sent to the server or a model.
 */

import type { AppLanguage, Phase3 } from "@/src/core";
import { useAppLocale } from "@/components/app-locale";
import type { WorkingActivity } from "@/components/working-status-line";
import type { AbortMode } from "@/components/abort-turn-dialog";

const en = {
	// The top bar's reading width switch (finals-week plan #4).
	readingWidthWiden: "Full width",
	readingWidthNarrow: "Reading width",
	readingWidthFailed: "The width could not be saved.",

	// ── The top bar ─────────────────────────────────────────────────────
	sessionTitle: "Session title",
	renameThisSession: "Rename this session",
	renameSession: "Rename session",
	closePlan: "Close the plan",
	openFullPlan: "Open the full plan",
	planChip: "Plan",
	/** The quiet tags that stand in for the phase chip. */
	kindTag: { practice: "Practice", intake: "Intake", auto: "Auto", ask: "Ask" },
	/** The phase chip, and the transcript's phase dividers. */
	phase: { probe: "Probing", plan: "Planning", teach: "Teaching" } as Record<Phase3, string>,
	planDivider: (nodes: number) => `Plan · ${nodes} node${nodes === 1 ? "" : "s"}`,

	// ── The empty session ───────────────────────────────────────────────
	newSession: "New session",
	emptyIntake: "The intake reads what you attached, asks a few questions, and saves what it learns to Memory.",
	emptyAuto: "The agent picks teaching, practice or a direct answer as it goes.",
	emptyAsk: "Ask your question; attach images, PDFs or other files if it helps.",
	emptyTeach: "The teacher will open by probing what you already know.",

	// ── The transcript ──────────────────────────────────────────────────
	nextProblem: "Next problem",
	retrying: "Retrying…",
	answerOrDiscardFirst: "Answer or discard the remaining question first.",
	compactingContext: "Compacting context",
	compactingContextShimmer: "COMPACTING CONTEXT…",
	/** Followed by the error itself. */
	somethingWentWrong: "Something went wrong: ",
	retry: "Retry",
	openSideConversation: "Open side conversation",
	askSideQuestion: "Ask a side question",
	contextCompacted: "Context compacted",
	historyCompacted: "History compacted",
	memory: "Memory",
	memoryAsOf: (date: string) => `as of ${date}, when this session started`,
	graphContext: "Graph context",
	propositions: (n: number) => `${n} ${n === 1 ? "proposition" : "propositions"}`,
	chains: (n: number) => `${n} ${n === 1 ? "chain" : "chains"}`,
	/** The learner's own thinking row. */
	yourThinking: "Your thinking",

	// ── The turn in progress ────────────────────────────────────────────
	thinking: "Thinking",
	evaluating: "Evaluating",
	thinkingShimmer: "THINKING…",
	evaluatingShimmer: "EVALUATING…",
	activity: {
		Thinking: "Thinking",
		Writing: "Writing",
		"Running tools": "Running tools",
		Evaluating: "Evaluating",
	} as Record<WorkingActivity, string>,

	// ── Why a send or an ask is held ────────────────────────────────────
	compactingSession: "compacting session…",
	syncing: "syncing…",
	preparing: "preparing…",
	answerOpenQuestionFirst: "Answer the open question first.",
	finishProblemFirst: "Finish the current problem first.",

	// ── The dock ────────────────────────────────────────────────────────
	setUpModels: "Set up your models",
	/** Followed by the Retry syncing button. */
	couldNotSync: "Could not sync the saved session. ",
	retrySyncing: "Retry syncing",
	preparingQuestion: "Preparing question…",
	questionUnavailable: "Question unavailable",
	dismissQuestion: "Dismiss question",
	optionsCorrected: "The options were corrected — choose again.",
	nextReadyPlaceholder: "Ask anything, or press Enter for the next one.",
	/** The button under a part the teacher paused after. */
	continueSegment: "Continue",
	continueReadyPlaceholder: "Ask about this part, or press Enter to continue.",
	hint: "Hint",
	hintOnSelection: "Ask for a hint on this selection",
	shortenSelection: "Shorten selection",
	showPlan: "Show the plan",
	hidePlan: "Hide the plan",
	selectionActions: "Selection actions",
	queuedEdit: "Edit",
	queuedSendNow: "Send now",

	// ── The composer ────────────────────────────────────────────────────
	composerPlaceholder: "Ask, answer, or steer the lesson…",
	send: "Send",
	stop: "Stop",

	// ── The Esc confirm ─────────────────────────────────────────────────
	abort: {
		turn: {
			title: "Abort this turn?",
			line: "The partial answer stays in the transcript.",
			action: "Abort",
		},
		question: {
			title: "Dismiss this question?",
			line: "Skipped — the teacher moves on without it.",
			action: "Dismiss",
		},
		problem: {
			title: "Discard this problem?",
			line: "The problem is dropped — no solution is revealed.",
			action: "Discard",
		},
	} as Record<AbortMode, { title: string; line: string; action: string }>,
	/** Appended to the line when a turn is still running. */
	abortWorkingTurnToo: " The working turn stops too.",
	cancel: "Cancel",
};

export type SessionStrings = typeof en;

const zh: SessionStrings = {
	readingWidthWiden: "全宽显示",
	readingWidthNarrow: "阅读宽度",
	readingWidthFailed: "宽度没有保存成功。",

	sessionTitle: "会话标题",
	renameThisSession: "重命名这个会话",
	renameSession: "重命名会话",
	closePlan: "关闭计划",
	openFullPlan: "打开完整计划",
	planChip: "计划",
	kindTag: { practice: "练习", intake: "学习画像", auto: "自动", ask: "提问" },
	phase: { probe: "摸底", plan: "制定计划", teach: "讲解" },
	planDivider: (nodes) => `计划 · ${nodes} 个节点`,

	newSession: "新会话",
	emptyIntake: "学习画像会读取你附上的内容，问你几个问题，再把了解到的信息存进记忆。",
	emptyAuto: "导师边学边判断，自动在讲解、练习和直接回答之间切换。",
	emptyAsk: "直接提问；需要的话可以附上图片、PDF 或其他文件。",
	emptyTeach: "导师会先摸底你已经掌握了什么。",

	nextProblem: "下一题",
	retrying: "正在重试…",
	answerOrDiscardFirst: "请先回答或放弃剩下的题目。",
	compactingContext: "正在压缩上下文",
	compactingContextShimmer: "正在压缩上下文…",
	somethingWentWrong: "出错了：",
	retry: "重试",
	openSideConversation: "打开侧边对话",
	askSideQuestion: "侧边提问",
	contextCompacted: "上下文已压缩",
	historyCompacted: "历史已压缩",
	memory: "记忆",
	memoryAsOf: (date) => `截至 ${date}，即本会话开始时`,
	graphContext: "图谱上下文",
	propositions: (n) => `${n} 个命题`,
	chains: (n) => `${n} 条推理链`,
	yourThinking: "我的思路",

	thinking: "思考中",
	evaluating: "评估中",
	thinkingShimmer: "思考中…",
	evaluatingShimmer: "评估中…",
	activity: {
		Thinking: "思考中",
		Writing: "撰写中",
		"Running tools": "运行工具中",
		Evaluating: "评估中",
	},

	compactingSession: "正在压缩会话…",
	syncing: "正在同步…",
	preparing: "正在准备…",
	answerOpenQuestionFirst: "请先回答当前的题目。",
	finishProblemFirst: "请先完成当前这道题。",

	setUpModels: "设置模型",
	couldNotSync: "无法同步已保存的会话。",
	retrySyncing: "重新同步",
	preparingQuestion: "正在准备题目…",
	questionUnavailable: "题目无法显示",
	dismissQuestion: "跳过这道题",
	optionsCorrected: "选项已更正，请重新选择。",
	nextReadyPlaceholder: "有问题随时问，或按 Enter 进入下一题。",
	continueSegment: "继续",
	continueReadyPlaceholder: "对这一段有疑问就直接问，或按 Enter 继续。",
	hint: "提示",
	hintOnSelection: "针对选中的内容要一个提示",
	shortenSelection: "请缩短选区",
	showPlan: "显示计划",
	hidePlan: "隐藏计划",
	selectionActions: "选区操作",
	queuedEdit: "编辑",
	queuedSendNow: "立即发送",

	composerPlaceholder: "提问、作答，或引导课程方向…",
	send: "发送",
	stop: "停止",

	abort: {
		turn: {
			title: "中止这一轮回复？",
			line: "已生成的部分会保留在对话记录里。",
			action: "中止",
		},
		question: {
			title: "跳过这道题？",
			line: "跳过后，导师会直接往下讲。",
			action: "跳过",
		},
		problem: {
			title: "放弃这道题？",
			line: "这道题会被放弃，不会显示解答。",
			action: "放弃",
		},
	},
	abortWorkingTurnToo: "正在进行的回复也会停止。",
	cancel: "取消",
};

export function sessionStrings(locale: AppLanguage): SessionStrings {
	return locale === "zh" ? zh : en;
}

export function useSessionStrings(): SessionStrings {
	return sessionStrings(useAppLocale());
}
