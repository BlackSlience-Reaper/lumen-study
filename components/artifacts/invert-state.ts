"use client";

import { useContext, useState } from "react";
import { ChatActionsContext } from "@/components/chat";

/**
 * The figure/demo brightness switch (owner, 2026-10-07): the state PERSISTS
 * on the steer record (details.ui.inverted), written through the silent
 * artifact-ui route on toggle. The view's copy of the record only refreshes
 * on the next sync, so a figure shown again (the figure window stepping
 * back to it) would read the old value: the last value set in this app
 * session wins over the record's. Without a chat page (tests, previews) the
 * switch stays local-only. A finished figure or demo the window shows before
 * its delivery has no steer yet: the route keeps the switch on its job, and
 * the delivery moves it onto the steer (owner, 2026-12-12).
 */
const latest = new Map<string, boolean>();

export function usePersistedInvert(messageId: string | undefined, initial: boolean): [boolean, (next: boolean) => void] {
	const actions = useContext(ChatActionsContext);
	const [inverted, setInverted] = useState(() => (messageId !== undefined && latest.has(messageId) ? latest.get(messageId)! : initial));
	const toggle = (next: boolean) => {
		setInverted(next);
		if (!actions?.chatId || !messageId) return;
		latest.set(messageId, next);
		void fetch(`/api/chats/${actions.chatId}/artifact-ui`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ input: { messageId, inverted: next } }),
		}).catch(() => {});
	};
	return [inverted, toggle];
}
