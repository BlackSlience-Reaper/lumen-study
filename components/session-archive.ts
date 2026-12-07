/**
 * Archiving the session that is open in this window leaves its page: the
 * window goes to the new-session page (the sidebar's New session target).
 * Archiving any other session, or unarchiving, leaves the page as it is.
 */

export const NEW_SESSION_PATH = "/chat/new";

/** Where the window goes after an archive/unarchive, or null to stay.
 *  `doneIds` are the sessions whose change succeeded. */
export function archiveRedirect(pathname: string, doneIds: Iterable<string>, archived: boolean): string | null {
	if (!archived || !pathname.startsWith("/chat/")) return null;
	const openId = pathname.slice("/chat/".length);
	for (const id of doneIds) if (id === openId) return NEW_SESSION_PATH;
	return null;
}
