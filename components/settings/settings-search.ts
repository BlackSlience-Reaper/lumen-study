/**
 * Per-setting search for the Settings dialog (owner, 2026-12-05: "like
 * Claude" — typing filters to individual settings across every section).
 * A static index: each entry names the setting as its row shows it, the
 * section (and sub-page) that holds it, and extra words people search by.
 * Clicking a result opens the section (and its Advanced group when the row
 * lives there) and flashes the row whose visible label equals `title` (see
 * highlightSetting).
 *
 * Two languages (owner 2026-12-06): a query matches the English or the
 * Chinese text of an entry; results show in the language in use.
 */

import { settingsStrings, type SettingsStrings } from "./strings.ts";
import type { AppLanguage } from "@/src/core";

export type SearchSection = "keys" | "agent" | "appearance" | "graph" | "memory" | "keyboard" | "general";
export type SearchSubPage = "api-keys";

export interface SettingEntry {
	title: string;
	section: SearchSection;
	sub?: SearchSubPage;
	keywords?: string;
	/** The row sits in the section's folded Advanced group. */
	advanced?: boolean;
}

/** The index in one language. Both languages list the same entries in the
 *  same order (searchSettings pairs them by position). */
function buildIndex(s: SettingsStrings): SettingEntry[] {
	const advanced = true;
	return [
		// AI providers
		{ title: s.apiKeys, section: "keys", keywords: "key token provider openai anthropic openrouter gemini deepseek 密钥 服务商 模型" },
		{ title: s.addProvider.replace(/^\+\s*/, ""), section: "keys", sub: "api-keys", keywords: "api key new provider custom endpoint openai compatible 添加 服务 密钥" },
		{ title: s.customEndpoint, section: "keys", sub: "api-keys", keywords: "base url local ollama lm studio openai compatible 自定义 接口 本地" },
		{ title: "Deepgram", section: "keys", sub: "api-keys", keywords: "dictation voice speech transcription key 语音 输入 听写 密钥" },
		{ title: s.dictationLanguage, section: "keys", sub: "api-keys", keywords: "dictation voice speech language 语音 输入 语言" },
		{ title: "Tavily", section: "keys", sub: "api-keys", keywords: "web search key 联网 搜索 密钥" },
		{ title: "Brave Search", section: "keys", sub: "api-keys", keywords: "web search key 联网 搜索 密钥" },
		{ title: "Exa", section: "keys", sub: "api-keys", keywords: "web search key 联网 搜索 密钥" },
		{ title: "Firecrawl", section: "keys", sub: "api-keys", keywords: "web search scrape key 联网 搜索 密钥" },
		{ title: "Ollama", section: "keys", sub: "api-keys", keywords: "web search key 联网 搜索 密钥" },
		{ title: "ChatGPT", section: "keys", keywords: "subscription openai account plan usage limit sign in 订阅 登录 用量" },
		{ title: "Claude", section: "keys", keywords: "claude code subscription anthropic cli max pro usage limit sign in 订阅 登录 用量" },
		{ title: "Antigravity", section: "keys", keywords: "antigravity agy google gemini subscription cli usage limit sign in 订阅 登录 用量" },
		{ title: "GitHub Copilot", section: "keys", keywords: "subscription copilot premium requests usage sign in 订阅 登录 用量" },
		{ title: "Grok", section: "keys", keywords: "xai subscription usage sign in 订阅 登录 用量" },
		{ title: s.subscriptionFastMode, section: "keys", keywords: "fast mode ultrafast priority subscription claude code chatgpt 快速 订阅" },
		// Tutor
		{ title: s.slot.strong.label, section: "agent", keywords: "strong model main session default 主 模型" },
		{ title: s.slot.cheap.label, section: "agent", keywords: "cheap model assistants research demos grading helper 辅助 便宜 模型" },
		{ title: s.slot.vision.label, section: "agent", keywords: "vision model images pdf draw 图像 图片 视觉 模型" },
		{ title: s.graphTools, section: "agent", keywords: "graph tools knowledge map tutor 图谱 工具" },
		{ title: s.quizzing, section: "agent", keywords: "quizzing multiple choice free recall questions mechanics 提问 出题 选择题 问答题" },
		{ title: s.fileAccess, section: "agent", keywords: "folders restrict permissions read 文件夹 权限 读取" },
		{ title: s.webSearch, section: "agent", keywords: "search engine web tavily brave 搜索 引擎" },
		{ title: s.assistant, section: "agent", advanced, keywords: "teaching assistant checker mistakes model 助教 检查" },
		{ title: s.modelList, section: "agent", advanced, keywords: "model catalog refresh models list 模型 列表 刷新" },
		{ title: s.concurrency, section: "agent", advanced, keywords: "concurrent worker requests parallel background concurrency 并发 后台" },
		{ title: s.keepWarm, section: "agent", advanced, keywords: "keep cache warm prompt cache ping 缓存" },
		{ title: s.compaction, section: "agent", advanced, keywords: "compaction threshold context tokens compact summarize 压缩 上下文 摘要" },
		{ title: s.includeReasoning, section: "agent", advanced, keywords: "include reasoning token estimates openai responses context 思考 推理" },
		{ title: s.idleTidy, section: "agent", advanced, keywords: "idle compaction tidy 闲置 整理" },
		{ title: s.idleAfter, section: "agent", advanced, keywords: "idle minutes 闲置 分钟" },
		{ title: s.prompts, section: "agent", advanced, keywords: "system prompts prompt instructions override 提示词 指令" },
		// Appearance
		{ title: s.theme, section: "appearance", keywords: "theme dark light 主题 深色 浅色 暗色 亮色" },
		{ title: s.textSize, section: "appearance", keywords: "reading font size text prose 字号 字体 大小" },
		{ title: s.compactList, section: "appearance", keywords: "sidebar density 侧边栏 紧凑" },
		{ title: s.sessionWidth, section: "appearance", keywords: "transcript width chat column 宽度 对话" },
		{ title: s.fitQuestions, section: "appearance", keywords: "adapt question layout quiz figures 题目 布局" },
		{ title: s.showTelemetry, section: "appearance", keywords: "telemetry usage cost tokens context debug 用量 费用 上下文 调试" },
		{ title: s.colors, section: "appearance", advanced, keywords: "colors palette override accent background 颜色 配色" },
		{ title: s.ligatures, section: "appearance", advanced, keywords: "font code ligatures 连字 代码" },
		{ title: s.headingWeight, section: "appearance", advanced, keywords: "heading weight bold font 标题 粗细 字重" },
		// Knowledge map
		{ title: s.extraction, section: "graph", keywords: "extraction concepts knowledge map graph 提取 概念 图谱" },
		{ title: s.rendering, section: "graph", keywords: "graph rendering knowledge map draw home 首页 图谱 显示" },
		{ title: s.chunk, section: "graph", advanced, keywords: "extraction chunk budget tokens 更新 频率" },
		// Memory
		{ title: s.memoryOn, section: "memory", keywords: "memory profile learned about you 记忆" },
		{ title: s.memoryAuto, section: "memory", keywords: "keep it updated auto update memory 自动 更新 记忆" },
		{ title: s.memoryTopics, section: "memory", keywords: "memory subjects topics 主题" },
		{ title: s.memoryChunk, section: "memory", advanced, keywords: "update chunk budget tokens memory 更新 频率" },
		{ title: s.memoryCapacity, section: "memory", advanced, keywords: "capacity memory size 容量 上限" },
		// Keyboard / General
		{ title: s.nav.keyboard, section: "keyboard", keywords: "keyboard shortcuts hotkeys bindings keys 快捷键 键盘" },
		{ title: s.profileName, section: "general", keywords: "profile name nickname account 个人资料 名称 名字 昵称 账户" },
		{ title: s.profileAvatar, section: "general", keywords: "profile avatar picture photo 个人资料 头像 图片" },
		{ title: s.language, section: "general", keywords: "language english chinese 语言 中文 英文" },
		{ title: s.autoUpdate, section: "general", keywords: "update version auto 更新 版本" },
		{ title: s.taskbarHighlight, section: "general", keywords: "taskbar highlight flash attention 任务栏 高亮 闪烁 提醒" },
		{ title: s.systemNotifications, section: "general", keywords: "notifications notify alert 通知 提醒" },
	];
}

const INDEX: Record<AppLanguage, SettingEntry[]> = { en: buildIndex(settingsStrings("en")), zh: buildIndex(settingsStrings("zh")) };

/** The English index (the entry list every language shares). */
export const SETTINGS_INDEX: readonly SettingEntry[] = INDEX.en;

export function sectionLabel(entry: SettingEntry, locale: AppLanguage = "en"): string {
	const s = settingsStrings(locale);
	return entry.sub === "api-keys" ? `${s.nav[entry.section]} › ${s.apiKeys}` : s.nav[entry.section];
}

/** Every query word must appear in the title, keywords or section name, in
 *  either language; title hits rank first. Results are `locale`'s entries. */
export function searchSettings(query: string, locale: AppLanguage = "en"): SettingEntry[] {
	const words = query.toLowerCase().split(/\s+/).filter(Boolean);
	if (words.length === 0) return [];
	const scored: { entry: SettingEntry; score: number }[] = [];
	INDEX[locale].forEach((entry, index) => {
		const title = entry.title.toLowerCase();
		const other = INDEX[locale === "zh" ? "en" : "zh"][index]!;
		const titles = `${title} ${other.title.toLowerCase()}`;
		const haystack = `${titles} ${entry.keywords ?? ""} ${sectionLabel(entry, "en").toLowerCase()} ${sectionLabel(entry, "zh").toLowerCase()}`;
		if (!words.every((word) => haystack.includes(word))) return;
		const first = words[0] ?? "";
		const score = title.startsWith(first) || other.title.toLowerCase().startsWith(first) ? 0 : words.every((word) => titles.includes(word)) ? 1 : 2;
		scored.push({ entry, score });
	});
	return scored.sort((a, b) => a.score - b.score).map(({ entry }) => entry);
}

/** Scroll to and flash the row showing `title`. Sections load their data
 *  asynchronously, so keep looking for up to ~2s. */
export function highlightSetting(root: HTMLElement | null, title: string): () => void {
	let tries = 0, timer: ReturnType<typeof setTimeout> | undefined;
	const find = () => {
		if (!root) return;
		const label = Array.from(root.querySelectorAll<HTMLElement>("span, p, h2, h3, label, button"))
			.find((el) => el.childElementCount === 0 && el.textContent?.trim() === title && !el.closest("[hidden]"));
		if (!label) {
			if (++tries < 20) timer = setTimeout(find, 100);
			return;
		}
		const row = label.closest<HTMLElement>("[data-setting-row], [data-testid]") ?? label;
		row.scrollIntoView({ block: "center", behavior: "smooth" });
		row.classList.remove("settings-flash");
		void row.offsetWidth;
		row.classList.add("settings-flash");
		timer = setTimeout(() => row.classList.remove("settings-flash"), 1600);
	};
	timer = setTimeout(find, 0);
	return () => clearTimeout(timer);
}
