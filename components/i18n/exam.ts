/**
 * THE EXAM OVERVIEW'S TEXT (finals-week plan #9): the home dashboard and the
 * graph's status strip, in English and Chinese. The language is the app's
 * (components/app-locale.tsx).
 */

import type { AppLanguage } from "@/src/core";
import { useAppLocale } from "@/components/app-locale";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const en = {
	overview: "Exam overview",
	showOverview: "Show the exam overview",
	hideOverview: "Hide the exam overview",
	countdown: (days: number) => days === 0 ? "Exam today" : days === 1 ? "Exam tomorrow" : `${days} days to the exam`,
	countdownShort: (days: number) => days === 0 ? "Exam today" : days === 1 ? "Tomorrow" : `${days} days`,
	examPast: (days: number) => `The exam was ${plural(days, "day", "days")} ago`,
	noExamDate: "No exam date set",
	setExamDate: "Set a date",
	editExam: "Edit",
	goal: (goal: string) => `Goal: ${goal}`,
	dueCards: (n: number) => n === 0 ? "No flashcards due today" : `${plural(n, "flashcard", "flashcards")} due today`,
	reviewCards: "Review",
	mistakes: (open: number, blindSpots: number) => open === 0
		? "No open mistakes"
		: `${plural(open, "open mistake", "open mistakes")}${blindSpots > 0 ? `, ${plural(blindSpots, "blind spot", "blind spots")}` : ""}`,
	fixMistakes: "Fix them",
	weak: (n: number) => n === 0 ? "No weak points on the map" : `${plural(n, "weak point", "weak points")} on the map`,
	practiceWeak: "Practice",
	latest: (title: string) => `Last: ${title}`,
	noSession: "No sessions yet",
	continueSession: "Continue",
	startFailed: "Could not start the session.",
	weakItem: (n: number, name: string, statement: string) => `${n}. ${name}: ${statement}`,
	practiceWeakOpening: (items: string) => `Give me practice on my weak points, one question at a time, starting with the weakest:\n\n${items}`,
};

export type ExamStrings = typeof en;

const zh: ExamStrings = {
	overview: "备考概览",
	showOverview: "展开备考概览",
	hideOverview: "收起备考概览",
	countdown: (days) => days === 0 ? "今天考试" : days === 1 ? "明天考试" : `距离考试还有 ${days} 天`,
	countdownShort: (days) => days === 0 ? "今天考试" : days === 1 ? "明天考试" : `还有 ${days} 天`,
	examPast: (days) => `考试已过去 ${days} 天`,
	noExamDate: "还没设置考试日期",
	setExamDate: "设置日期",
	editExam: "修改",
	goal: (goal) => `目标：${goal}`,
	dueCards: (n) => n === 0 ? "今天没有待复习的闪卡" : `今天有 ${n} 张闪卡待复习`,
	reviewCards: "去复习",
	mistakes: (open, blindSpots) => open === 0
		? "没有待攻克的错题"
		: `${open} 道错题待攻克${blindSpots > 0 ? `，其中 ${blindSpots} 个盲区` : ""}`,
	fixMistakes: "去攻克",
	weak: (n) => n === 0 ? "图谱上没有薄弱点" : `图谱上有 ${n} 个薄弱点`,
	practiceWeak: "去练习",
	latest: (title) => `上次：${title}`,
	noSession: "还没有会话",
	continueSession: "继续",
	startFailed: "会话没能开始。",
	weakItem: (n, name, statement) => `${n}. ${name}：${statement}`,
	practiceWeakOpening: (items) => `请针对我的薄弱点出练习题，一次一道，从最薄弱的开始：\n\n${items}`,
};

export function examStrings(locale: AppLanguage): ExamStrings {
	return locale === "zh" ? zh : en;
}

export function useExamStrings(): ExamStrings {
	return examStrings(useAppLocale());
}
