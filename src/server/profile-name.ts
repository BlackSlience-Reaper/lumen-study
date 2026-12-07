import type { LhMessage } from "../core/native-messages.ts";
import { PROFILE_STEP_TOOL } from "../core/question-core.ts";
import { cleanProfileName, CURRENT_SETTINGS_VERSION } from "../core/settings.ts";
import { emit } from "../core/events.ts";
import { stores } from "./stores.ts";

/**
 * The identity check's name screen (ask_profile_step widget "name"): its
 * answer becomes the display name in settings (profile.name), which the New
 * session page greets the learner with. A skipped screen (dontKnow) or an
 * empty answer leaves any earlier name in place.
 */
export function saveProfileNameAnswer(messages: readonly LhMessage[], toolCallId: string, answer: { text?: string; dontKnow?: boolean }): void {
	if (answer.dontKnow) return;
	const name = cleanProfileName(answer.text);
	if (!name || !isNameStep(messages, toolCallId)) return;
	const current = stores.settingsStore.readSettings();
	if (current?.profile?.name === name) return;
	try {
		stores.settingsStore.writeSettings({ ...(current ?? { version: CURRENT_SETTINGS_VERSION }), profile: { ...current?.profile, name } });
		emit("profile-changed", {});
	} catch (err) {
		// The answer itself still reaches the agent; only the greeting misses it.
		console.error("[profile] saving the display name failed:", err);
	}
}

function isNameStep(messages: readonly LhMessage[], toolCallId: string): boolean {
	for (let i = messages.length - 1; i >= 0; i--) {
		const message = messages[i]!;
		if (message.role !== "assistant") continue;
		for (const block of message.content) {
			if (block.type === "toolCall" && block.id === toolCallId) {
				return block.name === PROFILE_STEP_TOOL && (block.arguments as { widget?: unknown } | undefined)?.widget === "name";
			}
		}
	}
	return false;
}
