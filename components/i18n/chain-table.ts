/**
 * THE CHAIN TABLE'S TEXT (components/chain-table.tsx, its source and folder
 * rows in source-folder-tree.tsx, and the source deletion dialog in
 * delete-source-dialog.tsx), in English and Chinese. The language is the
 * app's (components/app-locale.tsx).
 */

import type { AppLanguage } from "@/src/core";
import { useAppLocale } from "@/components/app-locale";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const en = {
	// The top bar.
	counts: (chains: number, nodes: number) => `${plural(chains, "chain", "chains")} · ${plural(nodes, "node", "nodes")}`,
	addFolder: "Add folder",
	searchNodes: "Search nodes",
	searchNodesPlaceholder: "Search nodes…",
	closeChains: "Close chains",
	// The column headers.
	name: "Name",
	props: "Props",
	created: "Created",
	noMatchingChains: "No matching chains.",
	// The rows.
	unlabeled: "unlabeled",
	notes: "notes",
	selectBornIn: (label: string) => `Select everything born in ${label}`,
	selectSource: (label: string) => `Select source ${label}`,
	expandCluster: (label: string) => `Expand cluster ${label}`,
	expandSource: (label: string) => `Expand source ${label}`,
	selectChain: (name: string) => `Select chain ${name}`,
	expandChain: (name: string) => `Expand chain ${name}`,
	selectNode: (name: string) => `Select node ${name}`,
	// The floating selection bar.
	pickedSummary: (nodes: number, chains: number) => `${plural(nodes, "node", "nodes")} → ${plural(chains, "chain", "chains")}`,
	sourcesSelected: (n: number) => plural(n, "source", "sources"),
	foldersSelected: (n: number) => ` · ${plural(n, "folder", "folders")}`,
	clear: "Clear",
	donePicking: (n: number) => `Done picking — ${plural(n, "proposition", "propositions")} selected`,
	done: "Done",
	deleteSelected: "Delete selected sources and folders",
	delete: "Delete",
	// Failures the client words itself (server messages pass through).
	readFailed: "Could not read source organization.",
	saveFailed: "Could not save source organization.",
	deleteFailed: "Could not delete sources.",
	// The folder tree (source-folder-tree.tsx).
	sessionsDragged: (n: number) => `${n} sessions`,
	folderName: "Folder name",
	sourceOrFolderName: "Source or folder name",
	rename: "Rename",
	selectFolder: (name: string) => `Select folder ${name}`,
	selectContents: (name: string) => `Select contents of ${name}`,
	expandFolder: (name: string) => `Expand folder ${name}`,
	newSubfolderIn: (name: string) => `New subfolder in ${name}`,
	newSubfolder: "New subfolder",
	moveOutside: "Move outside folders",
	// The source deletion dialog (delete-source-dialog.tsx).
	deleteSources: "Delete sources",
	deleteSourcesTitle: "Delete selected sources and folders?",
	andMore: (n: number) => `, and ${n} more`,
	contributions: "Removes these sources’ contributions to propositions and reasoning chains. Knowledge supported by other sources survives; knowledge supported only by these sources is removed.",
	recordsNote: "Imported source records are removed, but original files on disk are never changed. Selected folders are removed only when empty; folders needed by kept sessions remain.",
	alsoDeleteSessions: (n: number) => `Also delete the ${n} selected ${n === 1 ? "session" : "sessions"}`,
	sessionsNote: "Unchecked, conversations stay in their current folders and can be extracted again. Either way, their graph contributions and extraction coverage are cleared. Checking this also permanently deletes their messages and background jobs.",
	cancel: "Cancel",
	deleting: "Deleting…",
	tryAgain: "Try again",
};

export type ChainTableStrings = typeof en;

const zh: ChainTableStrings = {
	counts: (chains, nodes) => `${chains} 条推理链 · ${nodes} 个节点`,
	addFolder: "添加文件夹",
	searchNodes: "搜索节点",
	searchNodesPlaceholder: "搜索节点…",
	closeChains: "关闭推理链",
	name: "名称",
	props: "命题",
	created: "创建时间",
	noMatchingChains: "没有匹配的推理链。",
	unlabeled: "未命名",
	notes: "笔记",
	selectBornIn: (label) => `选择来自 ${label} 的全部内容`,
	selectSource: (label) => `选择来源 ${label}`,
	expandCluster: (label) => `展开聚类 ${label}`,
	expandSource: (label) => `展开来源 ${label}`,
	selectChain: (name) => `选择推理链 ${name}`,
	expandChain: (name) => `展开推理链 ${name}`,
	selectNode: (name) => `选择节点 ${name}`,
	pickedSummary: (nodes, chains) => `${nodes} 个节点 → ${chains} 条推理链`,
	sourcesSelected: (n) => `${n} 个来源`,
	foldersSelected: (n) => ` · ${n} 个文件夹`,
	clear: "清除",
	donePicking: (n) => `完成选择，已选 ${n} 个命题`,
	done: "完成",
	deleteSelected: "删除选中的来源和文件夹",
	delete: "删除",
	readFailed: "无法读取来源的文件夹结构。",
	saveFailed: "无法保存来源的文件夹结构。",
	deleteFailed: "无法删除来源。",
	sessionsDragged: (n) => `${n} 个会话`,
	folderName: "文件夹名称",
	sourceOrFolderName: "来源或文件夹名称",
	rename: "重命名",
	selectFolder: (name) => `选择文件夹 ${name}`,
	selectContents: (name) => `选择 ${name} 中的内容`,
	expandFolder: (name) => `展开文件夹 ${name}`,
	newSubfolderIn: (name) => `在 ${name} 中新建子文件夹`,
	newSubfolder: "新建子文件夹",
	moveOutside: "移到文件夹外",
	deleteSources: "删除来源",
	deleteSourcesTitle: "删除选中的来源和文件夹？",
	andMore: (n) => `，以及另外 ${n} 个`,
	contributions: "移除这些来源对命题和推理链的贡献。有其他来源支持的知识会保留；只由这些来源支持的知识会被删除。",
	recordsNote: "导入的来源记录会被移除，但磁盘上的原始文件不会改动。选中的文件夹只有为空时才会移除；保留的会话还用得到的文件夹会留下。",
	alsoDeleteSessions: (n) => `同时删除选中的 ${n} 个会话`,
	sessionsNote: "不勾选时，对话留在原来的文件夹里，之后可以重新提取。无论是否勾选，它们对图谱的贡献和提取覆盖都会清除。勾选后还会永久删除它们的消息和后台任务。",
	cancel: "取消",
	deleting: "正在删除…",
	tryAgain: "重试",
};

export function chainTableStrings(locale: AppLanguage): ChainTableStrings {
	return locale === "zh" ? zh : en;
}

export function useChainTableStrings(): ChainTableStrings {
	return chainTableStrings(useAppLocale());
}
