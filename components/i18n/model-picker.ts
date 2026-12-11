/**
 * THE CONVERSATION MODEL CONTROL'S TEXT (components/model-picker.tsx and its
 * menu, model-quick-menu.tsx), in English and Chinese. Model, provider and
 * brand names stay as the catalog writes them. The language is the app's
 * (components/app-locale.tsx).
 */

import type { AppLanguage } from "@/src/core";
import { useAppLocale } from "@/components/app-locale";
import { THINKING_LABEL } from "@/components/thinking-default";

/** The same words as Settings → Agent's thinking levels. */
const THINKING_LABEL_ZH: Record<string, string> = {
	off: "关闭",
	minimal: "极少",
	low: "低",
	medium: "中",
	high: "高",
	xhigh: "超高",
	max: "最高",
};

const en = {
	thinkingLevel: (level: string) => THINKING_LABEL[level] ?? level,
	// The trigger and the control's notes.
	modelSelector: "Model selector",
	noLevels: (model: string) => `${model} has no thinking levels.`,
	pickModelFirst: "Pick a model first.",
	loading: "Loading…",
	noModels: "No models — add a provider key in Keys",
	sessionModel: "This session's model",
	strongDefault: "Strong tier — the default for new sessions",
	rejected: (status: number) => `settings rejected (${status})`,
	unreachable: "Could not reach the server — try again.",
	// The quick menu.
	loadingModels: "Loading models…",
	nothingHere: "Nothing here — tick models in More models",
	currentModel: "current model",
	removeFromQuick: (model: string) => `Remove ${model} from the quick menu`,
	removeFromQuickTitle: "Remove from the quick menu",
	effort: "Effort",
	moreModels: "More models",
	moreProviders: "More providers",
	fastMode: "Fast mode",
	enableFastMode: "Enable fast mode",
	// OpenAI models' speed tiers, in place of the fast-mode switch.
	speed: "Speed",
	speedStandard: "Standard",
	speedFast: "Fast",
	speedUltrafast: "Ultrafast",
};

export type ModelPickerStrings = typeof en;

const zh: ModelPickerStrings = {
	thinkingLevel: (level) => THINKING_LABEL_ZH[level] ?? THINKING_LABEL[level] ?? level,
	modelSelector: "选择模型",
	noLevels: (model) => `${model} 没有可选的思考强度。`,
	pickModelFirst: "请先选择模型。",
	loading: "正在加载…",
	noModels: "没有模型，请在“AI 服务”里添加服务商密钥",
	sessionModel: "本会话的模型",
	strongDefault: "主模型，新会话默认使用",
	rejected: (status) => `设置被拒绝（${status}）`,
	unreachable: "无法连接服务器，请重试。",
	loadingModels: "正在加载模型…",
	nothingHere: "这里还没有模型，请在“更多模型”里勾选",
	currentModel: "当前模型",
	removeFromQuick: (model) => `从快捷菜单移除 ${model}`,
	removeFromQuickTitle: "从快捷菜单移除",
	effort: "思考强度",
	moreModels: "更多模型",
	moreProviders: "更多服务商",
	fastMode: "快速模式",
	enableFastMode: "启用快速模式",
	speed: "速度",
	speedStandard: "标准",
	speedFast: "快速",
	speedUltrafast: "极速",
};

export function modelPickerStrings(locale: AppLanguage): ModelPickerStrings {
	return locale === "zh" ? zh : en;
}

export function useModelPickerStrings(): ModelPickerStrings {
	return modelPickerStrings(useAppLocale());
}
