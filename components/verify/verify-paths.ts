/** The verification flow's URLs (shared by the server page, the flow and the
 *  Quick identity check card, so a plain module, not a client one). */

/** A same-origin path to return to; anything else falls back to home. */
export function safeReturnPath(from: string | undefined): string {
	return from && from.startsWith("/") && !from.startsWith("//") && !from.startsWith("/verify") ? from : "/";
}

export function verifyHref(options: { from: string; chat?: string }): string {
	const params = new URLSearchParams();
	if (options.chat) params.set("chat", options.chat);
	params.set("from", options.from);
	return `/verify?${params.toString()}`;
}
