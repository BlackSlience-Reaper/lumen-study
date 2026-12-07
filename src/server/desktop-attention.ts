/**
 * Desktop attention (owner, 2026-12-06): when a turn settles, tell the
 * Electron shell which session it was and what it left the learner — a
 * question, a practice problem, a plan to approve, a finished reply or an
 * error. The shell decides the rest (electron/attention.cjs): only while its
 * window is in the background it highlights the taskbar button and sends a
 * system notification, each behind its own Settings → General
 * toggle.
 *
 * The message rides the server child's inherited IPC channel, so it exists
 * only in the packaged desktop app; a browser or `next dev` run sends
 * nothing.
 */

import { subscribe } from "../core/events.ts";
import { attentionKindOf, chatStatusOf, type AttentionKind } from "../core/chat-status.ts";
import type { ChatRecord } from "../core/contracts.ts";
import { stores } from "./stores.ts";
import { turnFailure } from "./turn-runs.ts";

export interface AttentionMessage {
	channel: "lh:attention";
	chatId: string;
	title: string;
	kind: AttentionKind;
}

/** The message for one settled turn, or null when the record is gone. */
export function attentionMessageFor(record: ChatRecord | null, turnFailed: boolean): AttentionMessage | null {
	if (!record) return null;
	return {
		channel: "lh:attention",
		chatId: record.id,
		title: record.title,
		kind: attentionKindOf(chatStatusOf(record), turnFailed),
	};
}

/** Same transport check as the ChatGPT bridge: IPC alone is not our desktop
 * transport (Next dev uses parent/child IPC too); require Electron's launch
 * markers. */
function desktopIPCConnected(): boolean {
	return process.env.LH_DESKTOP_SERVER === "1" && (process.env.LH_DESKTOP_API_SECRET?.length ?? 0) >= 64 && typeof process.send === "function" && process.connected === true;
}

const key = Symbol.for("lh.desktop.attention");

/** Called once from instrumentation; the globalThis mark keeps a second call
 * (another module instance) from subscribing twice. */
export function initializeDesktopAttention(): void {
	const g = globalThis as typeof globalThis & { [key]?: true };
	if (g[key] || !desktopIPCConnected()) return;
	g[key] = true;
	subscribe((event) => {
		if (event.type !== "turn-settled" || !desktopIPCConnected()) return;
		try {
			const message = attentionMessageFor(stores.chatStore.getChat(event.chatId), turnFailure(event.chatId) !== undefined);
			if (message) process.send!(message, (error: Error | null) => { if (error) console.error("[attention] send failed:", error.message); });
		} catch (error) {
			console.error("[attention] failed:", error);
		}
	});
}
