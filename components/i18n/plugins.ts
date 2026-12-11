/**
 * THE HOST'S TEXT AROUND PLUGINS (a plugin's page, its top-bar and graph
 * actions, the host-drawn pickers, dialogs and surfaces a plugin opens, and
 * the transcript lines for plugin blocks, tools, questions and problems), in
 * English and Chinese. The language is the app's (components/app-locale.tsx).
 *
 * Plugin and view names, action names and everything a plugin draws itself
 * stay as the plugin writes them. Errors handed back to a plugin are not here.
 */

import type { AppLanguage } from "@/src/core";
import { useAppLocale } from "@/components/app-locale";

const en = {
	// ── A plugin's page (plugin-view.tsx) ───────────────────────────────
	/** The title while neither the view nor the plugin has a name. */
	plugin: "Plugin",
	pluginSettings: "Plugin settings",
	loadingPlugin: "Loading plugin…",
	notInstalled: "Plugin is not installed.",
	disabled: "This plugin is disabled.",
	viewUnavailable: "This plugin view is not available.",
	backToHome: "Back to home",

	// ── Plugin renderers in the transcript (plugin-renderers.tsx) ───────
	/** A figure still being drawn. */
	drawing: "Drawing",
	/** Before a renderer's error. */
	codeBlockRenderer: (language: string) => `Plugin code block (${language})`,
	toolRenderer: (tool: string) => `Plugin tool (${tool})`,

	// ── Plugin questions and problems in the transcript ─────────────────
	questionUnavailable: "Question unavailable",
	preparingQuestion: "Preparing question…",
	questionDismissed: "Question dismissed",
	problem: "Problem",
	problemUnavailable: "Problem unavailable",

	// ── Chrome (plugin-chrome.tsx) ──────────────────────────────────────
	graphActions: "Plugin graph actions",
	moreActions: "More plugin actions",

	// ── Host-drawn controls ─────────────────────────────────────────────
	pickNodes: "Pick nodes",
	/** The thinking-level picker's label. */
	thinking: "Thinking",
	noThinkingLevels: "No thinking levels.",
	loading: "Loading…",
	closeDialog: "Close dialog",
	close: "Close",
};

export type PluginStrings = typeof en;

const zh: PluginStrings = {
	plugin: "插件",
	pluginSettings: "插件设置",
	loadingPlugin: "正在加载插件…",
	notInstalled: "这个插件没有安装。",
	disabled: "这个插件已关闭。",
	viewUnavailable: "这个插件页面不可用。",
	backToHome: "返回首页",

	drawing: "正在画图",
	codeBlockRenderer: (language) => `插件代码块（${language}）`,
	toolRenderer: (tool) => `插件工具（${tool}）`,

	questionUnavailable: "题目无法显示",
	preparingQuestion: "正在准备题目…",
	questionDismissed: "题目已跳过",
	problem: "题目",
	problemUnavailable: "题目无法显示",

	graphActions: "插件图谱操作",
	moreActions: "更多插件操作",

	pickNodes: "选择节点",
	thinking: "思考强度",
	noThinkingLevels: "没有可选的思考强度。",
	loading: "正在加载…",
	closeDialog: "关闭对话框",
	close: "关闭",
};

export function pluginStrings(locale: AppLanguage): PluginStrings {
	return locale === "zh" ? zh : en;
}

export function usePluginStrings(): PluginStrings {
	return pluginStrings(useAppLocale());
}
