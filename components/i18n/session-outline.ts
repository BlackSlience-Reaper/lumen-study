/**
 * THE SESSION INDEX'S TEXT (finals-week plan #11): the drawer that jumps
 * through a long session's plan, checks and side questions, in English and
 * Chinese. The language is the app's (components/app-locale.tsx).
 */

import type { AppLanguage } from "@/src/core";
import { useAppLocale } from "@/components/app-locale";

const en = {
	index: "Session index",
	close: "Close the session index",
	plan: "Plan",
	questions: "Checks & mistakes",
	sides: "Side questions",
	fullPlan: "Full plan",
	noPlan: "No plan yet.",
	noQuestions: "No answered checks yet.",
	noMistakes: "No mistakes here.",
	noSides: "No side questions yet.",
	all: "All",
	mistakesOnly: "Mistakes only",
	status: { current: "Now", visited: "Covered", upcoming: "Not yet" } as Record<"current" | "visited" | "upcoming", string>,
	notReached: "Not reached yet",
	answered: "Answered",
	confidence: (n: number) => `${n}% sure`,
	blindSpot: "Sure but wrong",
	sideCount: (n: number) => `${n} ${n === 1 ? "question" : "questions"}`,
	counts: (shown: number, total: number) => shown === total ? String(total) : `${shown}/${total}`,
};

export type SessionOutlineStrings = typeof en;

const zh: SessionOutlineStrings = {
	index: "本节索引",
	close: "关闭本节索引",
	plan: "大纲",
	questions: "测验与错题",
	sides: "侧边追问",
	fullPlan: "完整计划",
	noPlan: "还没有学习计划。",
	noQuestions: "还没有答过的题。",
	noMistakes: "这里没有错题。",
	noSides: "还没有侧边追问。",
	all: "全部",
	mistakesOnly: "只看错题",
	status: { current: "进行中", visited: "已讲", upcoming: "未开始" },
	notReached: "还没讲到",
	answered: "已作答",
	confidence: (n) => `把握 ${n}%`,
	blindSpot: "高置信错题",
	sideCount: (n) => `${n} 个问题`,
	counts: (shown, total) => shown === total ? String(total) : `${shown}/${total}`,
};

export function sessionOutlineStrings(locale: AppLanguage): SessionOutlineStrings {
	return locale === "zh" ? zh : en;
}

export function useSessionOutlineStrings(): SessionOutlineStrings {
	return sessionOutlineStrings(useAppLocale());
}
