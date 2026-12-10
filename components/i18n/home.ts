/**
 * THE HOME AND DRAFT COMPOSERS' TEXT (components/home.tsx, new-session.tsx,
 * composer-actions.tsx, setup-cta.tsx, attach-files-button.tsx and the
 * setup card in intake-lock.tsx), in English and Chinese. The language is
 * the app's (components/app-locale.tsx).
 */

import type { AppLanguage } from "@/src/core";
import { useAppLocale } from "@/components/app-locale";
import { OPENING_PROMPT_FAILURE } from "@/components/opening-prompt";

const en = {
	// Home and the draft (/chat/new).
	startSession: "Start session",
	setUpModels: "Set up your models",
	openingFailure: OPENING_PROMPT_FAILURE,
	// The pick bar above the composer.
	nodesSelected: (count: number) => `${count} ${count === 1 ? "node" : "nodes"} selected`,
	pickNodes: "Pick nodes",
	clear: "Clear",
	// The zero-keys pill.
	addProviderKey: "Add a provider key",
	// The attach button and its menu.
	attachHint: "Attach files or a folder",
	attachFiles: "Attach files",
	uploadFiles: "Upload or add files",
	addFolder: "Add folder",
	folderFailed: "Could not choose a folder. Try again.",
	/** null: the drop zone's own English BROWSER_NOTICE (file-path-drop-zone.tsx). */
	browserNotice: null as string | null,
	// The setup card (intake-lock.tsx SetupLockScreen).
	welcome: "Welcome to Lumen Study",
	twoSteps: "Two quick steps and you're ready to learn.",
	steps: "Steps",
	connectProvider: "Connect a model provider",
	connectProviderDetail: "An API key or a subscription",
	connect: "Connect",
	chooseModels: "Choose your models",
	chooseModelsDetail: "The models your tutor uses",
	choose: "Choose",
	stepDone: " (done)",
	stepToDo: " (to do)",
	changeLater: "You can change these any time in Settings.",
};

export type HomeStrings = typeof en;

const zh: HomeStrings = {
	startSession: "开始会话",
	setUpModels: "设置模型",
	openingFailure: "会话没能打开。你的消息还在，请再发送一次。",
	nodesSelected: (count) => `已选 ${count} 个节点`,
	pickNodes: "选择节点",
	clear: "清除",
	addProviderKey: "添加服务商密钥",
	attachHint: "附加文件或文件夹",
	attachFiles: "附加文件",
	uploadFiles: "上传或添加文件",
	addFolder: "添加文件夹",
	folderFailed: "没能选择文件夹，请重试。",
	browserNotice: "只有桌面版能附加本地文件路径。你也可以直接粘贴完整路径。",
	welcome: "欢迎使用 Lumen Study",
	twoSteps: "只需两步，就可以开始学习。",
	steps: "步骤",
	connectProvider: "连接模型服务商",
	connectProviderDetail: "API 密钥或订阅",
	connect: "连接",
	chooseModels: "选择模型",
	chooseModelsDetail: "导师要用的模型",
	choose: "选择",
	stepDone: "（已完成）",
	stepToDo: "（待完成）",
	changeLater: "之后随时可以在设置里修改。",
};

export function homeStrings(locale: AppLanguage): HomeStrings {
	return locale === "zh" ? zh : en;
}

export function useHomeStrings(): HomeStrings {
	return homeStrings(useAppLocale());
}
