/**
 * THE MOCK QUIZ'S TEXT (finals-week plan #13): the launcher in the stats
 * row, the request line in the transcript, the dock's clock, flag and
 * hand-in, and the result card, in English and Chinese. The language is
 * the app's (components/app-locale.tsx).
 */

import type { AppLanguage } from "@/src/core";
import { useAppLocale } from "@/components/app-locale";

const en = {
	launch: "Mock quiz",
	launchTitle: "A timed run of exam-style questions, marked together at the end",
	menuTitle: "Mock quiz",
	questions: "Questions",
	timeLimit: "Time limit",
	untimed: "None",
	minutes: (n: number) => `${n} min`,
	start: "Start the mock quiz",
	requestLine: (count: number, minutes?: number) => minutes ? `Mock quiz · ${count} questions · ${minutes} min` : `Mock quiz · ${count} questions · untimed`,
	remaining: (clock: string) => `${clock} left`,
	elapsed: (clock: string) => `${clock} elapsed`,
	timeUp: "Time is up",
	flag: "Flag as unsure",
	unflag: "Remove the flag",
	flagged: "Flagged",
	handIn: "Hand in",
	handInUnanswered: (n: number) => `${n} unanswered · hand in?`,
	dotFlagged: "flagged",
	result: "Mock quiz result",
	score: (right: number, total: number) => `${right} / ${total} correct`,
	ungraded: (n: number) => `${n} for the teacher to mark`,
	unanswered: (n: number) => `${n} unanswered`,
	time: (used: string, limit?: string) => limit ? `Time ${used} of ${limit}` : `Time ${used}`,
	timedOut: "handed in when time ran out",
	confidentMistakes: "Confident mistakes",
	flaggedQuestions: "Flagged as unsure",
	flaggedRight: (n: number) => n === 1 ? "1 of them right" : `${n} of them right`,
	weakPoints: "Weak points",
	listSeparator: ", ",
	questionNumbers: (numbers: readonly number[]) => numbers.map((n) => `Q${n}`).join(", "),
	practiceMistakes: "Practice these mistakes",
	practiceTitle: "Start a practice session on this quiz's mistakes",
	practiceFailed: "Could not start the practice session.",
	practiceNone: "These mistakes are not in the mistakes book yet. Try again in a moment.",
};

export type MockQuizStrings = typeof en;

const zh: MockQuizStrings = {
	launch: "模拟小测",
	launchTitle: "限时连做一组考试式题目，交卷后统一批改",
	menuTitle: "模拟小测",
	questions: "题数",
	timeLimit: "限时",
	untimed: "不限时",
	minutes: (n) => `${n} 分钟`,
	start: "开始模拟小测",
	requestLine: (count, minutes) => minutes ? `模拟小测 · ${count} 题 · 限时 ${minutes} 分钟` : `模拟小测 · ${count} 题 · 不限时`,
	remaining: (clock) => `剩余 ${clock}`,
	elapsed: (clock) => `用时 ${clock}`,
	timeUp: "时间到",
	flag: "标记存疑",
	unflag: "取消存疑",
	flagged: "已标记存疑",
	handIn: "交卷",
	handInUnanswered: (n) => `还有 ${n} 题未答 · 确认交卷`,
	dotFlagged: "存疑",
	result: "模拟小测成绩",
	score: (right, total) => `答对 ${right} / ${total}`,
	ungraded: (n) => `${n} 题待老师批改`,
	unanswered: (n) => `${n} 题未作答`,
	time: (used, limit) => limit ? `用时 ${used} / 限时 ${limit}` : `用时 ${used}`,
	timedOut: "时间到自动交卷",
	confidentMistakes: "高置信错题",
	flaggedQuestions: "存疑题",
	flaggedRight: (n) => `其中 ${n} 题答对`,
	weakPoints: "薄弱知识点",
	listSeparator: "、",
	questionNumbers: (numbers) => numbers.map((n) => `第 ${n} 题`).join("、"),
	practiceMistakes: "针对错题开练",
	practiceTitle: "用这次小测的错题新建练习会话",
	practiceFailed: "没能开始练习会话。",
	practiceNone: "这些错题还没进错题本，请稍后再试。",
};

export function mockQuizStrings(locale: AppLanguage): MockQuizStrings {
	return locale === "zh" ? zh : en;
}

export function useMockQuizStrings(): MockQuizStrings {
	return mockQuizStrings(useAppLocale());
}
