import React from "react";
import { AppearanceProvider } from "../components/settings/appearance.tsx";
import { DEFAULT_THEME } from "../src/core/index.ts";

/** Renders a component with Settings → Appearance → Show usage and debug
 *  figures on (finals-week plan #10 hides them by default). */
export function withTelemetry<P extends object>(Component: React.ComponentType<P>): React.ComponentType<P> {
	return function WithTelemetry(props: P) {
		return <AppearanceProvider initialAppearance={{ showTelemetry: true }} initialTheme={DEFAULT_THEME}><Component {...props} /></AppearanceProvider>;
	};
}
