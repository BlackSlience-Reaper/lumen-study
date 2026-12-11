"use client";

/**
 * THE LEARNER-PROFILE SURFACES' LANGUAGES (owner 2026-12-06: en / zh): the
 * profile card shown before the first lesson, the composer's "Complete your
 * learner profile" card and the /verify page's fixed text. The wording was
 * an identity check's until the finals-week plan #1 (2026-12-11) made it a
 * learner profile; the card's look and the lock itself are unchanged.
 *
 * The language is the app's (components/app-locale.tsx): Settings → General
 * → Language, else the system's. Inside /verify the fixed text then follows
 * the agent: once its screens are written in Chinese or English, the
 * buttons and labels switch with it (screenLocale). The footer's language
 * menu overrides both for the rest of the run and tells the agent
 * (owner 2026-12-09); it never changes Settings.
 */

import { createContext, useContext, type ReactNode } from "react";
import { useAppLocale } from "@/components/app-locale";

export type VerifyLocale = "en" | "zh";

/** The language these surfaces start in: the app's chosen language, else
 *  the system's. */
export function useSystemLocale(): VerifyLocale {
	return useAppLocale();
}

/** The locale of a step's `language` (its English name, as the agent writes
 *  it); null for a language without strings here. */
export function screenLocale(language: string | undefined): VerifyLocale | null {
	const name = (language ?? "").trim().toLowerCase();
	if (!name) return null;
	if (name.includes("chinese") || name.startsWith("zh") || name === "中文") return "zh";
	if (name === "english" || name.startsWith("en")) return "en";
	return null;
}

/** A language's name as the footer shows it: in that language, the way
 *  Persona's picker names languages. */
export function languageDisplayName(language: string | undefined, locale: VerifyLocale): string {
	const fromScreen = screenLocale(language);
	if (fromScreen === "zh" || (!language && locale === "zh")) return "中文";
	if (fromScreen === "en" || !language) return "English";
	return language;
}

/** The OS language's English name, for telling the agent where to start. */
export function systemLanguageName(locale: VerifyLocale): string {
	return locale === "zh" ? "Chinese" : "English";
}

/** The footer menu's choices, each named in its own language. */
export const VERIFY_LOCALES: ReadonlyArray<{ locale: VerifyLocale; label: string }> = [
	{ locale: "en", label: "English" },
	{ locale: "zh", label: "中文" },
];

const en = {
	// The Quick identity check card.
	checkTitle: "Set up your learner profile",
	checkBody: "We need to get to know you before your first lesson. This should only take 2–3 minutes.",
	checkNeed: "You'll need:",
	checkBackground: "Your background",
	checkLearn: "What you want to learn",
	checkNotes: "Any notes to share (optional)",
	checkWalk: "We'll walk you through a few quick steps to complete this.",
	checkStartNew: "Start over",
	checkStart: "Start",
	checkContinue: "Continue",
	close: "Close",
	// The composer's card.
	lockTitle: "Complete your learner profile",
	lockBody: "Tell your tutor a little about yourself to start learning. It takes 2–3 minutes.",
	lockButton: "Complete profile",
	// /verify.
	back: "Back",
	startTitle: "Getting started",
	startSubtitle: "We need some information to help your tutor get to know you.",
	consentBefore: "By clicking the button below, you agree that Lumen Study saves what you share here to your Memory, which your tutor reads at the start of every session. You can review or delete it any time in ",
	consentLink: "Settings → Memory",
	consentAfter: ".",
	begin: "Begin",
	startError: "We couldn't start. Try again.",
	waiting: "Just a moment…",
	errorTitle: "Something went wrong",
	tryAgain: "Try again",
	language: "Language",
	notSignedInTitle: "The model isn't signed in",
	notSignedInBody: "This model runs through Claude Code, which isn't signed in on this computer. Pick another model you've set up, or sign in to Claude Code in Settings → AI providers, then try again.",
	model: "Model",
	openSettings: "Open Settings",
	doneTitle: "Congratulations, you're done!",
	doneSubtitle: "Your tutor now knows where to start.",
	done: "Done",
	stalledTitle: "Let's keep going",
	stalledSubtitle: "The next step didn't load.",
	continue: "Continue",
	avatarAdd: "Add a picture (optional)",
	avatarChange: "Change picture",
	avatarRemove: "Remove",
	avatarFailed: "That picture could not be used. Try another image.",
	select: "Select",
	selectCountry: "Select a country",
	skip: "Skip",
	numberBetween: (min: number, max: number) => `Enter a number from ${min} to ${max}.`,
	numberAtLeast: (min: number) => `Enter ${min} or more.`,
	numberAtMost: (max: number) => `Enter ${max} or less.`,
	schoolPlaceholder: "Start typing your school's name",
	schoolSuggestions: "Matching schools",
	useTyped: (text: string) => `Use "${text}"`,
	notListed: "Not in the list",
	otherPlaceholder: "Type a few words",
	uploadFiles: "Upload files",
	chooseFolder: "Choose a folder",
	desktopOnly: "Attaching files works in the desktop app.",
	filesSkipped: (n: number) => `${n} file${n === 1 ? "" : "s"} could not be attached.`,
	folderError: "Could not choose a folder. Try again.",
	chosen: "Chosen",
	remove: (name: string) => `Remove ${name}`,
	confirm: "Confirm",
	notRight: "Something's not right?",
	correctionsLabel: "What should change?",
	correctionsPlaceholder: "Tell us what's wrong or missing",
	sendCorrections: "Send corrections",
	cancel: "Cancel",
};

export type VerifyStrings = typeof en;

const zh: VerifyStrings = {
	checkTitle: "建立学习画像",
	checkBody: "在第一节课之前，我们需要先了解你。大约只需要 2–3 分钟。",
	checkNeed: "你需要准备：",
	checkBackground: "你的背景信息",
	checkLearn: "你想学什么",
	checkNotes: "想分享的笔记（可选）",
	checkWalk: "我们会带你完成几个简单的步骤。",
	checkStartNew: "重新开始",
	checkStart: "开始",
	checkContinue: "继续",
	close: "关闭",
	lockTitle: "完善学习画像",
	lockBody: "花 2–3 分钟让导师了解你，就可以开始学习了。",
	lockButton: "完善学习画像",
	back: "返回",
	startTitle: "开始之前",
	startSubtitle: "我们需要一些信息，帮助你的导师了解你。",
	consentBefore: "点击下方按钮，即表示你同意 Lumen Study 将你在这里分享的内容保存到 Memory，导师会在每次课程开始时读取。你可以随时在 ",
	consentLink: "Settings → Memory",
	consentAfter: " 中查看或删除。",
	begin: "开始",
	startError: "无法开始，请重试。",
	waiting: "请稍候…",
	errorTitle: "出了点问题",
	tryAgain: "重试",
	language: "语言",
	notSignedInTitle: "当前模型未登录",
	notSignedInBody: "这个模型通过 Claude Code 运行，但这台电脑上的 Claude Code 还没有登录。可以换一个已经配置好的模型，或者在 设置 → AI 服务 里登录 Claude Code，然后重试。",
	model: "模型",
	openSettings: "打开设置",
	doneTitle: "恭喜，你已完成！",
	doneSubtitle: "导师已经了解你了，可以开始学习了。",
	done: "完成",
	stalledTitle: "继续吧",
	stalledSubtitle: "下一步没有加载出来。",
	continue: "继续",
	avatarAdd: "添加头像（可选）",
	avatarChange: "更换头像",
	avatarRemove: "移除",
	avatarFailed: "这张图片用不了，换一张试试。",
	select: "选择",
	selectCountry: "选择国家或地区",
	skip: "跳过",
	numberBetween: (min, max) => `请输入 ${min} 到 ${max} 之间的数字。`,
	numberAtLeast: (min) => `请输入不小于 ${min} 的数字。`,
	numberAtMost: (max) => `请输入不大于 ${max} 的数字。`,
	schoolPlaceholder: "输入学校名称，例如：上海交通",
	schoolSuggestions: "匹配的学校",
	useTyped: (text) => `使用“${text}”`,
	notListed: "列表中没有",
	otherPlaceholder: "简单写几个字",
	uploadFiles: "上传文件",
	chooseFolder: "选择文件夹",
	desktopOnly: "添加文件需要使用桌面版。",
	filesSkipped: (n) => `有 ${n} 个文件无法添加。`,
	folderError: "无法选择文件夹，请重试。",
	chosen: "已选择",
	remove: (name) => `移除 ${name}`,
	confirm: "确认",
	notRight: "有不对的地方？",
	correctionsLabel: "需要修改什么？",
	correctionsPlaceholder: "告诉我们哪里不对或有遗漏",
	sendCorrections: "提交修改",
	cancel: "取消",
};

export function verifyStrings(locale: VerifyLocale): VerifyStrings {
	return locale === "zh" ? zh : en;
}

const LocaleContext = createContext<VerifyLocale>("en");

export function VerifyLocaleProvider({ locale, children }: { locale: VerifyLocale; children: ReactNode }) {
	return <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>;
}

/** The locale a surface renders in (the nearest provider's). */
export function useVerifyLocale(): VerifyLocale {
	return useContext(LocaleContext);
}

export function useVerifyStrings(): VerifyStrings {
	return verifyStrings(useContext(LocaleContext));
}
