/**
 * THE FIRST-PAINT THEME: what app/layout.tsx puts on <html> before any
 * client code runs — the record's appearance, the active theme (Dark or Light) and its color variables with every override applied.
 * The layout calls connection() first, so this never bakes into a prerender.
 */

import { effectiveColors, resolveTheme, themeVars, type AppLanguage, type AppearanceSettings, type ProfileSettings, type Theme } from "../core";
import { readSettings } from "../store/settings.ts";

/** Everything the layout needs for a flash-free first paint. */
export interface ThemeBoot {
	appearance: AppearanceSettings | undefined;
	theme: Theme;
	/** The CSS variables for <html style>. */
	vars: Record<string, string>;
	/** The chosen interface language; undefined = follow the system. */
	language: AppLanguage | undefined;
	/** The learner's name and avatar stamp, for the sidebar's first frame. */
	profile: ProfileSettings | undefined;
}

/** Read the record; resolve the active theme and its vars. */
export function readThemeBoot(): ThemeBoot {
	const record = readSettings();
	const appearance = record?.appearance;
	const theme = resolveTheme(appearance?.theme);
	return { appearance, theme, vars: themeVars(effectiveColors(theme, appearance), theme.mode), language: record?.general?.language, profile: record?.profile };
}
