/**
 * THE TEACHER'S TASK LIST'S TEXT (components/todo-panel.tsx), in English
 * and Chinese. The language is the app's (components/app-locale.tsx).
 */

import type { AppLanguage } from "@/src/core";
import { useAppLocale } from "@/components/app-locale";

const en = {
	/** The list's landmark name. */
	label: "Teacher's task list",
	collapse: "Collapse task list",
	expand: "Expand task list",
	completed: "completed",
	inProgress: "in progress",
	pending: "pending",
};

export type TodoPanelStrings = typeof en;

const zh: TodoPanelStrings = {
	label: "老师的任务清单",
	collapse: "收起任务列表",
	expand: "展开任务列表",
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
