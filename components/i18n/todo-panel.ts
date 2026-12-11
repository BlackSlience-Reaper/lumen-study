/**
 * THE TEACHER'S TASK LIST'S TEXT (components/todo-panel.tsx), in English
 * and Chinese. The language is the app's (components/app-locale.tsx).
 */

import type { AppLanguage } from "@/src/core";
import { useAppLocale } from "@/components/app-locale";

const en = {
	collapse: "Collapse task list",
	expand: "Expand task list",
	tasksCompleted: (n: number) => `${n} tasks completed`,
	completed: "completed",
	inProgress: "in progress",
	pending: "pending",
};

export type TodoPanelStrings = typeof en;

const zh: TodoPanelStrings = {
	collapse: "收起任务列表",
	expand: "展开任务列表",
	tasksCompleted: (n) => `已完成 ${n} 项任务`,
	completed: "已完成",
	inProgress: "进行中",
	pending: "待办",
};

export function todoPanelStrings(locale: AppLanguage): TodoPanelStrings {
	return locale === "zh" ? zh : en;
}

export function useTodoPanelStrings(): TodoPanelStrings {
	return todoPanelStrings(useAppLocale());
}
