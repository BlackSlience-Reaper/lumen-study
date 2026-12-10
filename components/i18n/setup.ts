/**
 * THE FIRST-RUN MODEL SETUP'S TEXT (components/setup-dialog.tsx), in
 * English and Chinese. The language is the app's (components/app-locale.tsx).
 */

import type { AppLanguage, ModelSlotName } from "@/src/core";
import { useAppLocale } from "@/components/app-locale";

const en = {
	title: "Set up your models",
	close: "Close",
	closeSetup: "Close setup",
	catalogFailed: "Model catalog could not be loaded. Check the connection and retry.",
	retry: "Retry",
	loadingModels: "Loading models…",
	pickEachTier: "Pick the model for each tier. All three are required before chats can start.",
	slot: {
		strong: { label: "Strong", roster: "Prober, teacher" },
		cheap: { label: "Cheap", roster: "Researcher, demo builder, extractor, auditor" },
		vision: { label: "Vision", roster: "Visual maker + PDF reader" },
	} as Record<ModelSlotName, { label: string; roster: string }>,
	needed: "needed",
	pickModel: "Pick a model…",
	modelAria: (slot: string) => `${slot} model`,
	thinkingAria: (slot: string) => `${slot} thinking`,
	noVisionModels: "No image-capable models. Add a provider key with access to a vision model.",
	saving: "Saving…",
	saveModels: "Save models",
	saveFailed: (detail: string | number) => `Save failed: ${detail}`,
	saveFailedStatus: (status: number) => `Save failed (${status})`,
	saveOffline: "Save failed. Check your connection and try again.",
	/** One model for every tier (finals-week plan #1). */
	useForAll: "Use this model for all three",
	useForAllHint: "It accepts images, so it can fill every tier. You can still change each one below.",
	// The first-key screen.
	keysIntro: "Choose your AI provider and paste its API key. You’ll pick your models next.",
	provider: "Provider",
	pickProvider: "Pick a provider…",
	pasteKey: "Paste key…",
	keyAria: (provider: string) => `${provider} key`,
	saveKey: "Save key",
	subscriptions: "Subscriptions",
};

export type SetupStrings = typeof en;

const zh: SetupStrings = {
	title: "设置模型",
	close: "关闭",
	closeSetup: "关闭设置",
	catalogFailed: "模型列表加载失败，请检查网络后重试。",
	retry: "重试",
	loadingModels: "正在加载模型…",
	pickEachTier: "为每一档选一个模型。三档都选好后才能开始会话。",
	slot: {
		strong: { label: "主模型", roster: "摸底、讲课" },
		cheap: { label: "辅助模型", roster: "查资料、做演示、提取、审核" },
		vision: { label: "图像模型", roster: "画图、读 PDF" },
	},
	needed: "待选",
	pickModel: "选择模型…",
	modelAria: (slot) => `${slot}`,
	thinkingAria: (slot) => `${slot}的思考强度`,
	noVisionModels: "没有支持图片输入的模型。请添加能使用视觉模型的服务商密钥。",
	saving: "正在保存…",
	saveModels: "保存模型",
	saveFailed: (detail) => `保存失败：${detail}`,
	saveFailedStatus: (status) => `保存失败（${status}）`,
	saveOffline: "保存失败，请检查网络后重试。",
	useForAll: "三档都用这个模型",
	useForAllHint: "它支持图片输入，可以同时担任三档。下面仍可逐档调整。",
	keysIntro: "选择你的 AI 服务商并粘贴 API 密钥，下一步再选模型。",
	provider: "服务商",
	pickProvider: "选择服务商…",
	pasteKey: "粘贴密钥…",
	keyAria: (provider) => `${provider} 密钥`,
	saveKey: "保存密钥",
	subscriptions: "订阅",
};

export function setupStrings(locale: AppLanguage): SetupStrings {
	return locale === "zh" ? zh : en;
}

export function useSetupStrings(): SetupStrings {
	return setupStrings(useAppLocale());
}
