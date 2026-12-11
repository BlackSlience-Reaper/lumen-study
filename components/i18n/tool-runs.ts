/**
 * THE TEACHER'S FOLDED WORK GROUPS' TEXT (components/tool-run-groups.ts and
 * tool-run-group.tsx): the summary row ("Thought, asked (1 correct) +1 in
 * 5 steps"), the live row's action ("Reading notes.md") and the times, in
 * English and Chinese. The language is the app's (components/app-locale.tsx).
 *
 * English keeps the tool rows' own words (components/tool-row-words.ts);
 * Chinese has its own table for the same tools.
 */

import { batchCalls, type AppLanguage } from "@/src/core";
import { useAppLocale } from "@/components/app-locale";
import { toolRowWords } from "@/components/tool-row-words";
import { answerCardStrings } from "@/components/i18n/answer-cards";

/** [past, present] — the summary's verb and the live row's. */
export type Tense = readonly [string, string];

/** The roles with a verb of their own (tool-run-groups.ts RunRole). */
type VerbRole = "thinking" | "retry" | "plan" | "assessment" | "question" | "check";

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

const en = {
	roles: {
		thinking: ["thought", "thinking"],
		retry: ["retried", "retrying"],
		plan: ["planned", "planning"],
		assessment: ["assessed", "assessing"],
		question: ["asked", "asking"],
		check: ["checked", "checking"],
	} as Record<VerbRole, Tense>,
	/** A question still waiting for its answer. */
	asking: "asking",
	/** Rows whose tool has no row words (card tools only show here while being
	 *  written), and the built-in background dispatches. */
	cardVerbs: {
		plan_init: ["planned", "planning"],
		probe: ["asked", "asking"], quiz: ["asked", "asking"], recall: ["asked", "asking"], explain: ["asked", "asking"], ask_user_question: ["asked", "asking"],
		problem: ["asked", "asking"],
		probe_done: ["assessed", "assessing"],
		research: ["dispatched research", "researching"],
		pdf: ["read PDF", "reading PDF"],
		visual: ["drew", "drawing"],
		demo: ["built demo", "building demo"],
		memory_commit: ["wrote memory", "writing memory"],
		conclude: ["graded", "grading"],
		offer_practice: ["offered practice", "offering practice"],
		start_session: ["offered a new session", "offering a new session"],
	} as Readonly<Record<string, Tense>>,
	/** A plugin's background call. */
	pluginDispatch: (tool: string): Tense => [`dispatched ${tool}`, `dispatching ${tool}`],
	/** The batch row reads "Ran 3 lookups"; the verb alone would say nothing. */
	batch: ["ran lookups", "running lookups"] as Tense,
	/** A quiet tool's verb in the summary, lower case. */
	toolVerb: (tool: string, input: unknown, running: boolean): string => lowerFirst(toolRowWords(tool, input, running).verb),
	/** A quiet tool in the live row: the verb and what it acts on. */
	liveTool: (tool: string, input: unknown): string => {
		const { verb, target } = toolRowWords(tool, input, true);
		return target ? `${verb} ${target}` : verb;
	},
	/** The live row while a thought has no words yet. */
	thinking: "Thinking",
	// How the summary joins its parts.
	verbSeparator: ", ",
	verdictsOpen: " (",
	verdictsClose: ")",
	verdictSeparator: ", ",
	/** Between a result's count and its word: "1 correct". */
	verdictJoin: " ",
	verdictWord: (verdict: string): string => verdict,
	more: (n: number) => ` +${n}`,
	inSteps: (n: number) => ` in ${n} steps`,
	// Times: 18s, 2m 34s, 1h 3m.
	seconds: (s: number) => `${s}s`,
	minutesSeconds: (m: number, s: number) => `${m}m ${s}s`,
	hoursMinutes: (h: number, m: number) => `${h}h ${m}m`,
};

export type ToolRunStrings = typeof en;

/** [past, present] for the tools with row words (tool-row-words.ts VERBS). */
const TOOL_VERBS_ZH: Readonly<Record<string, Tense>> = {
	read: ["读取", "正在读取"],
	ls: ["列出", "正在列出"],
	find: ["查找文件", "正在查找文件"],
	grep: ["搜索", "正在搜索"],
	memory_read: ["读取记忆", "正在读取记忆"],
	list_sessions: ["列出会话", "正在列出会话"],
	list_propositions: ["查看会话", "正在查看会话"],
	show_image: ["展示图片", "正在展示图片"],
	list_chats: ["列出会话", "正在列出会话"],
	read_chat: ["读取会话", "正在读取会话"],
	web_search: ["联网搜索", "正在联网搜索"],
	web_fetch: ["抓取网页", "正在抓取网页"],
	calculate: ["计算", "正在计算"],
	set_session_title: ["重命名会话", "正在重命名会话"],
	plan_cancel: ["取消计划", "正在取消计划"],
	batch: ["运行", "正在运行"],
	load_probe: ["加载工具", "正在加载工具"],
	load_teach: ["加载工具", "正在加载工具"],
	load_practice: ["加载工具", "正在加载工具"],
	load_ask: ["加载工具", "正在加载工具"],
	load_skill: ["加载技能", "正在加载技能"],
};

const toolVerbZh = (tool: string, running: boolean): string => {
	const verbs = Object.hasOwn(TOOL_VERBS_ZH, tool) ? TOOL_VERBS_ZH[tool]! : [`使用 ${tool}`, `正在使用 ${tool}`] as const;
	return verbs[running ? 1 : 0];
};

const zh: ToolRunStrings = {
	roles: {
		thinking: ["思考", "正在思考"],
		retry: ["重试", "正在重试"],
		plan: ["制定计划", "正在制定计划"],
		assessment: ["评估", "正在评估"],
		question: ["提问", "正在提问"],
		check: ["检查", "正在检查"],
	},
	asking: "正在提问",
	cardVerbs: {
		plan_init: ["制定计划", "正在制定计划"],
		probe: ["提问", "正在提问"], quiz: ["提问", "正在提问"], recall: ["提问", "正在提问"], explain: ["提问", "正在提问"], ask_user_question: ["提问", "正在提问"],
		problem: ["提问", "正在提问"],
		probe_done: ["评估", "正在评估"],
		research: ["查资料", "正在查资料"],
		pdf: ["读 PDF", "正在读 PDF"],
		visual: ["画图", "正在画图"],
		demo: ["制作演示", "正在制作演示"],
		memory_commit: ["写入记忆", "正在写入记忆"],
		conclude: ["批改", "正在批改"],
		offer_practice: ["推荐练习", "正在推荐练习"],
		start_session: ["推荐新会话", "正在推荐新会话"],
	},
	pluginDispatch: (tool) => [`后台运行 ${tool}`, `正在后台运行 ${tool}`],
	batch: ["批量查询", "正在批量查询"],
	toolVerb: (tool, _input, running) => toolVerbZh(tool, running),
	liveTool: (tool, input) => {
		let { target } = toolRowWords(tool, input, true);
		if (tool === "batch") {
			const n = batchCalls((input && typeof input === "object" ? input : {}) as Record<string, unknown>).length;
			target = n > 0 ? `${n} 个查询` : "查询";
		}
		const verb = toolVerbZh(tool, true);
		return target ? `${verb} ${target}` : verb;
	},
	thinking: "思考中",
	verbSeparator: "、",
	verdictsOpen: "（",
	verdictsClose: "）",
	verdictSeparator: "，",
	verdictJoin: " 题",
	verdictWord: (verdict) => (answerCardStrings("zh").verdict as Record<string, string>)[verdict] ?? verdict,
	more: (n) => ` +${n}`,
	inSteps: (n) => `，共 ${n} 步`,
	seconds: (s) => `${s}秒`,
	minutesSeconds: (m, s) => `${m}分${s}秒`,
	hoursMinutes: (h, m) => `${h}小时${m}分`,
};

export function toolRunStrings(locale: AppLanguage): ToolRunStrings {
	return locale === "zh" ? zh : en;
}

export function useToolRunStrings(): ToolRunStrings {
	return toolRunStrings(useAppLocale());
}
