/**
 * THE MODEL MENUS' HOVER TEXT (components/model-hints.ts: the Claude family
 * lines, the Effort flyout's header and level lines, the fast-mode row and
 * the route detail), in English and Chinese. Model, provider and product
 * names stay as written. The level words themselves are Settings'
 * (components/settings/strings.ts thinkingLevels).
 */

import type { AppLanguage } from "@/src/core";

/** The Claude families with a line of their own. */
export type ModelFamily = "opus" | "sonnet" | "haiku" | "fable";

const en = {
	family: {
		opus: "Most capable, for complex reasoning and long work.",
		sonnet: "Balanced speed and intelligence for everyday work.",
		haiku: "Fastest, for quick questions and light tasks.",
		fable: "Requires usage credits.",
	} as Record<ModelFamily, string>,
	effortHeader: "Higher effort means more thorough responses, but takes longer and uses your limits faster.",
	effortHints: {
		off: "No extended thinking.",
		minimal: "Barely thinks; quickest replies.",
		low: "Quick answers to simple questions.",
		medium: "Balanced speed and depth.",
		high: "Thinks longer on harder problems.",
		xhigh: "Deep reasoning; slower and uses more of your limits.",
		max: "Thinks as long as it needs; uses the most.",
	} as Record<string, string>,
	// The fast-mode row.
	pickModelFirst: "Pick a model first.",
	fastPriced: (input: number, output: number) => `Up to 2.5× faster output at $${input} / $${output} per million tokens. Switching resets the prompt cache.`,
	fastSupported: "Faster output from Claude Opus. May use usage credits.",
	fastClaudeCodeOnly: "Fast mode through Claude Code is available on Claude Opus 5.x and 4.8 only.",
	fastOnly: "Fast mode is available on Claude Opus 5.5, Fable 5.2 and OpenAI models only.",
	fastBlocked: "Fast mode is off on subscriptions by default. Turn it on in Settings › AI providers.",
	/** OpenAI's tiers: `fast` and `ultrafast.now` are multiples of the
	 *  standard price today; `ultrafast.later` the multiple once the
	 *  launch promotion ends (null when it does not change). */
	fastOpenAI: (fast: number, ultrafast: { now: number; later: number | null } | null, chatgptPlan: boolean) =>
		`Fast: priority processing at ${fast}× the price.${ultrafast ? ` Ultrafast: OpenAI's fastest tier at ${ultrafast.now}× the price${ultrafast.later !== null ? ` until Feb 28, 2027, then ${ultrafast.later}×` : ""}.` : ""}${chatgptPlan ? " Uses your ChatGPT plan faster." : ""}`,
	// The route serving a Claude or OpenAI model.
	viaClaudeCode: "via Claude Code (your Claude sign-in)",
	anthropicKey: "Anthropic API key",
	viaChatGPT: "via ChatGPT (your ChatGPT plan)",
	openAIKey: "OpenAI API key",
};

export type ModelHintStrings = typeof en;

const zh: ModelHintStrings = {
	family: {
		opus: "能力最强，适合复杂推理和长时间的任务。",
		sonnet: "速度与智能兼顾，适合日常使用。",
		haiku: "速度最快，适合简单问题和轻量任务。",
		fable: "需要用量额度。",
	},
	effortHeader: "思考强度越高，回答越周全，但耗时更长，也会更快用完你的额度。",
	effortHints: {
		off: "不进行深度思考。",
		minimal: "几乎不思考，回复最快。",
		low: "快速回答简单问题。",
		medium: "速度与深度兼顾。",
		high: "遇到难题时想得更久。",
		xhigh: "深入推理，较慢，会用掉更多额度。",
		max: "需要想多久就想多久，用量最大。",
	},
	pickModelFirst: "请先选择模型。",
	fastPriced: (input, output) => `输出速度最高提升 2.5 倍，价格为每百万 token $${input} / $${output}。切换会重置提示缓存。`,
	fastSupported: "Claude Opus 输出更快，可能会消耗用量额度。",
	fastClaudeCodeOnly: "通过 Claude Code 使用时，快速模式仅支持 Claude Opus 5.x 和 4.8。",
	fastOnly: "快速模式仅支持 Claude Opus 5.5、Fable 5.2 和 OpenAI 模型。",
	fastBlocked: "订阅默认不开快速模式，可在 设置 → AI 服务 里打开。",
	fastOpenAI: (fast, ultrafast, chatgptPlan) =>
		`快速：优先处理，价格为标准价的 ${fast} 倍。${ultrafast ? `极速：OpenAI 最快的一档，价格为标准价的 ${ultrafast.now} 倍${ultrafast.later !== null ? `（到 2027 年 2 月 28 日，之后为 ${ultrafast.later} 倍）` : ""}。` : ""}${chatgptPlan ? "会更快用完你的 ChatGPT 订阅额度。" : ""}`,
	viaClaudeCode: "通过 Claude Code（你的 Claude 登录）",
	anthropicKey: "Anthropic API 密钥",
	viaChatGPT: "通过 ChatGPT（你的 ChatGPT 订阅）",
	openAIKey: "OpenAI API 密钥",
};

export function modelHintStrings(locale: AppLanguage): ModelHintStrings {
	return locale === "zh" ? zh : en;
}
