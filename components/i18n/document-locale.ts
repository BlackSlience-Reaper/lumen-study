/**
 * The language <html lang> says is in use (components/app-locale.tsx keeps
 * it current), for text built outside React by helpers whose callers pass
 * no language. English wherever there is no document (the server, tests).
 */

import type { AppLanguage } from "@/src/core";

export function documentLocale(): AppLanguage {
	return typeof document !== "undefined" && (document.documentElement?.lang ?? "").toLowerCase().startsWith("zh") ? "zh" : "en";
}
