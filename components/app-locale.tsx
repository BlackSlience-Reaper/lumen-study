"use client";

/**
 * THE INTERFACE LANGUAGE (owner 2026-12-06: en / zh). Settings → General →
 * Language stores `general.language`; while nothing is stored the language
 * follows the system (navigator.language: zh-* reads as Chinese, anything
 * else as English). Settings and the identity-check surfaces have strings
 * for both; the rest of the app is English.
 *
 * The root layout seeds the stored choice, so a chosen language is already
 * in the server render. An unset one renders English first and switches on
 * the client when the system is Chinese.
 */

import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import type { AppLanguage } from "@/src/core";

const subscribe = (onChange: () => void) => {
	window.addEventListener("languagechange", onChange);
	return () => window.removeEventListener("languagechange", onChange);
};
const clientSystemLocale = (): AppLanguage => (navigator.language || "").toLowerCase().startsWith("zh") ? "zh" : "en";
/** The server render (and hydration) of an unset language is English. */
const serverSystemLocale = (): AppLanguage => "en";

interface AppLocaleValue {
	/** The stored choice; undefined = follow the system. */
	chosen: AppLanguage | undefined;
	/** Called after Settings saved the general section. */
	setChosen: (language: AppLanguage | undefined) => void;
}

const AppLocaleContext = createContext<AppLocaleValue>({ chosen: undefined, setChosen: () => {} });

export function AppLocaleProvider({ initialLanguage, children }: { initialLanguage: AppLanguage | undefined; children: ReactNode }) {
	const [chosen, setChosenState] = useState(initialLanguage);
	const setChosen = useCallback((language: AppLanguage | undefined) => setChosenState(language), []);
	const value = useMemo(() => ({ chosen, setChosen }), [chosen, setChosen]);
	return <AppLocaleContext.Provider value={value}>
		<HtmlLang />
		{children}
	</AppLocaleContext.Provider>;
}

/** Keeps <html lang> on the language in use. */
function HtmlLang() {
	const locale = useAppLocale();
	useEffect(() => { document.documentElement.lang = locale === "zh" ? "zh-CN" : "en"; }, [locale]);
	return null;
}

/** The language in use: the stored choice, else the system's. */
export function useAppLocale(): AppLanguage {
	const { chosen } = useContext(AppLocaleContext);
	const system = useSyncExternalStore(subscribe, clientSystemLocale, serverSystemLocale);
	return chosen ?? system;
}

/** The stored choice and its setter (Settings → General → Language). */
export function useAppLanguageChoice(): AppLocaleValue {
	return useContext(AppLocaleContext);
}
