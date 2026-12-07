"use client";

import type { ComponentProps } from "react";

/** The core and controlled plugin pickers share the very same trigger renderer. */
export function ModelPickerPill({ children, plain = false, ...props }: ComponentProps<"button"> & {
	/** Borderless text button with no caret (the New session page, Claude style). */
	plain?: boolean;
}) {
	if (plain) {
		return <button type="button" data-lh-pill="" {...props}
			className="flex items-center rounded-md px-2 py-1 font-ui text-sm transition-colors hover:bg-accent">
			<span className="text-foreground">{children}</span>
		</button>;
	}
	return <button type="button" data-lh-pill="" {...props}
		className="flex items-center gap-1.5 rounded-full border bg-card/85 px-2.5 py-1 font-ui text-xs shadow-lg backdrop-blur transition-colors hover:border-border hover:bg-muted">
		<span className="text-card-foreground">{children}</span>
		<span aria-hidden className="text-xs text-muted-foreground">▾</span>
	</button>;
}
