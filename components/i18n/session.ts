/**
 * THE SESSION PAGE'S TEXT (top bar, transcript chrome, empty states), in
 * English and Chinese. The language is the app's (components/app-locale.tsx).
 */

import type { AppLanguage } from "@/src/core";
import { useAppLocale } from "@/components/app-locale";

const en = {
	// The top bar's reading width switch (finals-week plan #4).
	readingWidthWiden: "Full width",
	readingWidthNarrow: "Reading width",
	readingWidthFailed: "The width could not be saved.",
};

export type SessionStrings = typeof en;

const zh: SessionStrings = {
	readingWidthWiden: "全宽显示",
	readingWidthNarrow: "阅读宽度",
	readingWidthFailed: "宽度没有保存成功。",
};

export function sessionStrings(locale: AppLanguage): SessionStrings {
	return locale === "zh" ? zh : en;
}

export function useSessionStrings(): SessionStrings {
	return sessionStrings(useAppLocale());
}
