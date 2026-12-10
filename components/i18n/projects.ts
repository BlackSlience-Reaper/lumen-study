/**
 * THE PROJECTS' TEXT (the sidebar switcher, the New project and Project
 * settings dialogs, and the session page's project chip), in English and
 * Chinese. The language is the app's (components/app-locale.tsx).
 */

import type { AppLanguage } from "@/src/core";
import { useAppLocale } from "@/components/app-locale";

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const en = {
	// The switcher (components/project-switcher.tsx).
	projects: "Projects",
	newProject: "New project",
	projectSettings: "Project settings",
	switchProject: "Switch project",
	projectPrefix: "Project:",

	// The dialogs (components/project-dialogs.tsx).
	defaultCantDelete: "The default project can’t be deleted.",
	checkingContents: "Checking what this project contains…",
	stillHasSessions: (n: number) => `This project still has ${count(n, "session", "sessions")}. Move them to another project or delete them first.`,
	deleteConfirmation: (name: string, importedNotes: number, memoryTopics: number) => {
		const goes = [
			importedNotes > 0 ? count(importedNotes, "imported notes file", "imported notes files") : null,
			memoryTopics > 0 ? count(memoryTopics, "memory topic", "memory topics") : null,
		].filter((part): part is string => part !== null);
		const what = goes.length === 0
			? "It has no imported notes or memory topics."
			: `Its ${goes.join(" and ")} (and the knowledge graph built from them) will be deleted with it.`;
		return `Delete “${name}”? ${what} This cannot be undone.`;
	},
	nameMissing: "Give the project a name.",
	nameEmpty: "The name can’t be empty.",
	createFailed: (status: number) => `Could not create the project (${status})`,
	createNetwork: "Could not create the project — network error.",
	saveFailed: (status: number) => `Could not save the project (${status})`,
	saveNetwork: "Could not save the project — network error.",
	deleteFailed: (status: number) => `Could not delete the project (${status})`,
	deleteNetwork: "Could not delete the project — network error.",
	newProjectIntro: "A project keeps its own sessions, knowledge graph and memory topics. Your Profile is shared by all projects.",
	name: "Name",
	instructionsOptional: "Instructions (optional)",
	instructions: "Instructions",
	instructionsPlaceholder: "For example: Analog electronics, textbook by Tong Shibai, 5th edition, graduate-exam level.",
	instructionsHint: "The teacher sees this in every session started in this project.",
	instructionsChangeHint: "Changes apply to sessions started afterwards; existing sessions keep the instructions they began with.",
	examDateOptional: "Exam date (optional)",
	examDateHint: "Home counts down to it, and Flashcards can cram before it.",
	clearExamDate: "Clear",
	goalOptional: "Goal (optional)",
	goalPlaceholder: "For example: pass the final with an A.",
	cancel: "Cancel",
	creating: "Creating…",
	createProject: "Create project",
	deleteProject: "Delete project",
	deleteProjectHeading: "Delete project?",
	deleting: "Deleting…",
	saving: "Saving…",
	save: "Save",

	// The session page's chip (components/session-project-chip.tsx).
	noOtherProjects: "No other projects",
	moveSessionToProject: "Move session to project",
	moveToAnotherProject: "Move to another project",
	dismiss: "Dismiss",
};

export type ProjectStrings = typeof en;

const zh: ProjectStrings = {
	projects: "项目",
	newProject: "新建项目",
	projectSettings: "项目设置",
	switchProject: "切换项目",
	projectPrefix: "项目：",

	defaultCantDelete: "默认项目不能删除。",
	checkingContents: "正在检查这个项目里有什么…",
	stillHasSessions: (n) => `这个项目里还有 ${n} 个会话。请先把它们移到其他项目或删除。`,
	deleteConfirmation: (name, importedNotes, memoryTopics) => {
		const goes = [
			importedNotes > 0 ? `${importedNotes} 个导入笔记文件` : null,
			memoryTopics > 0 ? `${memoryTopics} 个记忆主题` : null,
		].filter((part): part is string => part !== null);
		const what = goes.length === 0
			? "它没有导入笔记或记忆主题。"
			: `它的 ${goes.join("和 ")}（以及由它们建立的知识图谱）会一并删除。`;
		return `删除“${name}”？${what}此操作无法撤销。`;
	},
	nameMissing: "请给项目起个名字。",
	nameEmpty: "名称不能为空。",
	createFailed: (status) => `项目创建失败（${status}）`,
	createNetwork: "项目创建失败：网络错误。",
	saveFailed: (status) => `项目保存失败（${status}）`,
	saveNetwork: "项目保存失败：网络错误。",
	deleteFailed: (status) => `项目删除失败（${status}）`,
	deleteNetwork: "项目删除失败：网络错误。",
	newProjectIntro: "每个项目有自己的会话、知识图谱和记忆主题。“关于你”的记忆由所有项目共用。",
	name: "名称",
	instructionsOptional: "说明（可选）",
	instructions: "说明",
	instructionsPlaceholder: "例如：模拟电子技术，童诗白第五版教材，考研难度。",
	instructionsHint: "在这个项目里开始的每个会话，导师都会看到这段说明。",
	instructionsChangeHint: "修改只对之后开始的会话生效；已有会话保留开始时的说明。",
	examDateOptional: "考试日期（可选）",
	examDateHint: "首页会倒计时，闪卡也能按它安排考前冲刺。",
	clearExamDate: "清除",
	goalOptional: "目标（可选）",
	goalPlaceholder: "例如：期末考到 A。",
	cancel: "取消",
	creating: "正在创建…",
	createProject: "创建项目",
	deleteProject: "删除项目",
	deleteProjectHeading: "删除项目？",
	deleting: "正在删除…",
	saving: "正在保存…",
	save: "保存",

	noOtherProjects: "没有其他项目",
	moveSessionToProject: "把会话移到项目",
	moveToAnotherProject: "移到其他项目",
	dismiss: "关闭",
};

export function projectStrings(locale: AppLanguage): ProjectStrings {
	return locale === "zh" ? zh : en;
}

export function useProjectStrings(): ProjectStrings {
	return projectStrings(useAppLocale());
}
