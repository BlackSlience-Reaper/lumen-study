/**
 * THE SESSION SIDEBAR'S TEXT (header, new-session doors, search, kind
 * filter, rows, context and folder menus, the Move to project item and the
 * session/folder delete dialogs), in English and Chinese. The language is
 * the app's (components/app-locale.tsx).
 */

import type { AppLanguage } from "@/src/core";
import { useAppLocale } from "@/components/app-locale";

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const en = {
	openSidebar: "Open sidebar",
	closeSidebar: "Close sidebar",
	home: "Home",

	// The row's resting-state dot.
	dot: { error: "Error", unread: "Unread output", input: "Needs input" },
	// Relative time (components/sidebar.tsx timeAgo).
	justNow: "just now",
	minutesAgo: (n: number) => `${n}m ago`,
	hoursAgo: (n: number) => `${n}h ago`,
	daysAgo: (n: number) => `${n}d ago`,
	// The row's second line.
	metaCompacting: (ago: string) => `Compacting context · ${ago}`,
	metaWaiting: (ago: string) => `Waiting for input · ${ago}`,
	metaProblem: (ago: string) => `Problem waiting · ${ago}`,
	metaWorking: "Working…",
	practiceSession: "Practice session",
	intakeSession: "Intake session",
	askSession: "Ask session",
	renameSession: "Rename session",

	// The new-session doors.
	teachingTitle: "Teaching",
	newTeaching: "New teaching",
	newTeachingSr: "create a new teaching session",
	practiceTitle: "Practice",
	newPractice: "New practice",
	newPracticeSr: "create a new practice session",
	mistakes: "Mistakes",
	mistakesTitle: "Mistakes & blind spots",

	searchSessions: "Search sessions",
	searchPlaceholder: "Search…",
	addFolder: "Add folder",
	filter: { teach: "Teaching", practice: "Practice", all: "All", archived: "Archived" },
	dismiss: "Dismiss",
	loading: "Loading…",
	noMatch: "No sessions match.",
	noSessions: "No sessions yet.",
	moveOutsideFolders: "Move outside folders",

	archiveFailed: (archived: boolean, failed: number) => `Could not ${archived ? "archive" : "unarchive"} ${failed === 1 ? "the session" : `${failed} sessions`}. Try again.`,
	pinFailed: (pinned: boolean) => `Could not ${pinned ? "pin" : "unpin"} the session. Try again.`,
	// The heading over the pinned sessions, above the folders.
	pinned: "Pinned",
	folderDeleteFailed: (status: number) => `Could not delete the folder (${status}).`,
	folderDeleteNetwork: "Could not delete the folder — network error.",

	// The session context menu.
	batchArchive: (n: number) => `Archive ${n} sessions`,
	batchUnarchive: (n: number) => `Unarchive ${n} sessions`,
	batchMove: (n: number) => `Move ${n} sessions to project`,
	batchMoveToFolder: (n: number) => `Move ${n} sessions to folder`,
	pin: "Pin",
	unpin: "Unpin",
	markUnread: "Mark as unread",
	markRead: "Mark as read",
	moveToFolder: "Move to folder",
	// The move submenus' first choice: out of every folder.
	topLevel: "Top level",
	rename: "Rename",
	regenerateTitle: "Regenerate title",
	exportMarkdown: "Export as Markdown…",
	archive: "Archive",
	unarchive: "Unarchive",
	deleteEllipsis: "Delete…",
	moveToProject: "Move to project",
	// The folder menu and rows.
	newSubfolder: "New subfolder",
	delete: "Delete",
	toggleFolder: (open: boolean, name: string) => `${open ? "Collapse" : "Expand"} folder ${name}`,

	// The delete dialogs (components/delete-session-dialog.tsx).
	tryAgain: "Try again",
	cancel: "Cancel",
	deleting: "Deleting…",
	deleteFailed: (status: number) => `Delete failed (${status})`,
	deleteNetwork: "Delete failed — network error. Try again.",
	folderChanged: "This folder changed. Nothing was deleted.",
	sessionDelete: {
		label: "Delete session",
		heading: "Delete session?",
		body: "This permanently removes the session — its messages, background jobs, and extraction records. Everything it added to the graph stays unless you check below. This cannot be undone.",
		tracesTitle: "Also remove its graph traces",
		tracesBody: "This session’s topics, links, and events leave the graph too. Topics other sessions or imported notes also cover survive; topics only this session created are removed entirely.",
	},
	folderDelete: {
		label: "Delete folder",
		heading: "Delete folder?",
		body: (input: { sessions: number; subfolders: number; notes: number; parentName: string | null }) => {
			const what = [count(input.sessions, "session", "sessions"), ...(input.subfolders ? [count(input.subfolders, "subfolder", "subfolders")] : [])].join(" and ");
			const notes = input.notes
				? ` ${count(input.notes, "imported notes file", "imported notes files")} inside ${input.notes === 1 ? "moves" : "move"} to ${input.parentName === null ? "the top level" : `“${input.parentName}”`}.`
				: "";
			return `This permanently removes the folder and the ${what} inside — the sessions’ messages, background jobs, and extraction records. Everything they added to the graph stays unless you check below.${notes} This cannot be undone.`;
		},
		tracesTitle: "Also remove their graph traces",
		tracesBody: "These sessions’ topics, links, and events leave the graph too. Topics other sessions or imported notes also cover survive; topics only these sessions created are removed entirely.",
	},
};

export type SidebarStrings = typeof en;

const zh: SidebarStrings = {
	openSidebar: "打开侧边栏",
	closeSidebar: "关闭侧边栏",
	home: "首页",

	dot: { error: "出错", unread: "有未读内容", input: "等你回应" },
	justNow: "刚刚",
	minutesAgo: (n) => `${n} 分钟前`,
	hoursAgo: (n) => `${n} 小时前`,
	daysAgo: (n) => `${n} 天前`,
	metaCompacting: (ago) => `正在压缩上下文 · ${ago}`,
	metaWaiting: (ago) => `等你回答 · ${ago}`,
	metaProblem: (ago) => `有题待做 · ${ago}`,
	metaWorking: "进行中…",
	practiceSession: "练习会话",
	intakeSession: "学习画像会话",
	askSession: "提问会话",
	renameSession: "重命名会话",

	teachingTitle: "讲解",
	newTeaching: "新建讲解",
	newTeachingSr: "新建一个讲解会话",
	practiceTitle: "练习",
	newPractice: "新建练习",
	newPracticeSr: "新建一个练习会话",
	mistakes: "错题本",
	mistakesTitle: "错题与盲区",

	searchSessions: "搜索会话",
	searchPlaceholder: "搜索…",
	addFolder: "新建文件夹",
	filter: { teach: "讲解", practice: "练习", all: "全部", archived: "已归档" },
	dismiss: "关闭",
	loading: "加载中…",
	noMatch: "没有匹配的会话。",
	noSessions: "还没有会话。",
	moveOutsideFolders: "移出所有文件夹",

	archiveFailed: (archived, failed) => `${failed === 1 ? "这个会话" : `有 ${failed} 个会话`}没能${archived ? "归档" : "取消归档"}，请重试。`,
	pinFailed: (pinned) => `这个会话没能${pinned ? "置顶" : "取消置顶"}，请重试。`,
	pinned: "已置顶",
	folderDeleteFailed: (status) => `文件夹删除失败（${status}）。`,
	folderDeleteNetwork: "文件夹删除失败：网络错误。",

	batchArchive: (n) => `归档 ${n} 个会话`,
	batchUnarchive: (n) => `取消归档 ${n} 个会话`,
	batchMove: (n) => `把 ${n} 个会话移到项目`,
	batchMoveToFolder: (n) => `把 ${n} 个会话移到文件夹`,
	pin: "置顶",
	unpin: "取消置顶",
	markUnread: "标记为未读",
	markRead: "标记为已读",
	moveToFolder: "移到文件夹",
	topLevel: "顶层",
	rename: "重命名",
	regenerateTitle: "重新生成标题",
	exportMarkdown: "导出为 Markdown…",
	archive: "归档",
	unarchive: "取消归档",
	deleteEllipsis: "删除…",
	moveToProject: "移到项目",
	newSubfolder: "新建子文件夹",
	delete: "删除",
	toggleFolder: (open, name) => `${open ? "收起" : "展开"}文件夹 ${name}`,

	tryAgain: "重试",
	cancel: "取消",
	deleting: "正在删除…",
	deleteFailed: (status) => `删除失败（${status}）`,
	deleteNetwork: "删除失败：网络错误，请重试。",
	folderChanged: "这个文件夹已有变动，没有删除任何内容。",
	sessionDelete: {
		label: "删除会话",
		heading: "删除会话？",
		body: "这会永久删除这个会话，包括它的消息、后台任务和提取记录。它加入知识图谱的内容会保留，除非你勾选下面的选项。此操作无法撤销。",
		tracesTitle: "同时删除它在知识图谱中的痕迹",
		tracesBody: "这个会话产生的主题、关联和事件也会从图谱中移除。其他会话或导入笔记也涉及的主题会保留；只由这个会话创建的主题会被彻底删除。",
	},
	folderDelete: {
		label: "删除文件夹",
		heading: "删除文件夹？",
		body: (input) => {
			const what = [`${input.sessions} 个会话`, ...(input.subfolders ? [`${input.subfolders} 个子文件夹`] : [])].join("和 ");
			const notes = input.notes
				? `里面的 ${input.notes} 个导入笔记文件会移到${input.parentName === null ? "顶层" : `“${input.parentName}”`}。`
				: "";
			return `这会永久删除这个文件夹以及其中的 ${what}，包括这些会话的消息、后台任务和提取记录。它们加入知识图谱的内容会保留，除非你勾选下面的选项。${notes}此操作无法撤销。`;
		},
		tracesTitle: "同时删除它们在知识图谱中的痕迹",
		tracesBody: "这些会话产生的主题、关联和事件也会从图谱中移除。其他会话或导入笔记也涉及的主题会保留；只由这些会话创建的主题会被彻底删除。",
	},
};

export function sidebarStrings(locale: AppLanguage): SidebarStrings {
	return locale === "zh" ? zh : en;
}

export function useSidebarStrings(): SidebarStrings {
	return sidebarStrings(useAppLocale());
}
