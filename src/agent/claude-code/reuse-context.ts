import type { Api, Message, Model, ToolResultMessage, TranscriptContext, UserMessage } from "@earendil-works/pi-ai";
import { getCurrentSystemPrompt, getCurrentTools } from "@earendil-works/pi-ai/utils/transcript";

import { isModelOnlyNote } from "../../core/native-messages.ts";
import type { ReplayEndsStorage } from "../../core/ports.ts";

/** Compare model-visible history, not app IDs, timestamps, usage, or Pi's added thinkingLevel. */
export function conversationForReuse(messages: Message[]): unknown[] {
	return messages.flatMap((message): unknown[] => {
		switch (message.role) {
			case "system": return [];
			case "user": return [{ role: message.role, content: message.content }];
			case "assistant": return [{ role: message.role, content: message.content }];
			case "toolResult": return [{
				role: message.role,
				toolCallId: message.toolCallId,
				toolName: message.toolName,
				content: message.content,
				isError: message.isError,
			}];
		}
	});
}

/** What follows a parked process's last assistant message, if a waiting CLI can take it: the
 *  tool results, then only the app's model-only notes (a todo reminder, side-question entries).
 *  Anything else (the learner's own input, a result after a note) is undefined: it needs a fresh
 *  process that replays it. Claude Code and Antigravity share this rule. */
export function trailingForReuse(trailing: readonly Message[]): { results: ToolResultMessage[]; notes: UserMessage[] } | undefined {
	const results = trailing.filter((message): message is ToolResultMessage => message.role === "toolResult");
	const notes = trailing.slice(results.length);
	if (trailing.slice(0, results.length).some((message) => message.role !== "toolResult")) return undefined;
	if (!notes.every((message): message is UserMessage => message.role === "user" && isModelOnlyNote(message))) return undefined;
	return { results, notes: notes as UserMessage[] };
}

/** A tool result with the content of the notes that follow it appended: the waiting CLI can only
 *  receive the notes inside a result, so the last result of the batch carries them. */
export function withNotes(result: ToolResultMessage, notes: readonly UserMessage[]): ToolResultMessage {
	if (notes.length === 0) return result;
	const content = notes.flatMap((note) => typeof note.content === "string" ? [{ type: "text" as const, text: note.content }] : note.content);
	return { ...result, content: [...result.content, ...content] };
}

const REPLAY_ENDS_PER_SESSION = 4;
const REPLAY_ENDS_SESSIONS = 200;

/** Where each session's recent replays ended, as replay lengths (transcript.ts replayLength).
 *  A fresh process replays the whole conversation as text; cutting that text where an earlier
 *  replay ended lets the new request read the prompt cache the earlier one wrote. Several ends
 *  are kept because a replay whose request failed wrote nothing. Without a `storage` they live
 *  in memory only, and after a restart the first replay of a session is written in full once
 *  more. */
export interface ReplayEnds {
	of(sessionId: string | undefined): readonly number[];
	remember(sessionId: string | undefined, length: number): void;
}

/** `storage` keeps the ends across restarts: read once, on first use, and saved after every
 *  change. A storage that fails is reported and the ends go on in memory. */
export function createReplayEnds(storage?: ReplayEndsStorage): ReplayEnds {
	let loaded: Map<string, number[]> | undefined;
	const all = (): Map<string, number[]> => {
		if (loaded) return loaded;
		loaded = new Map();
		if (!storage) return loaded;
		try {
			for (const [sessionId, ends] of storage.load().slice(-REPLAY_ENDS_SESSIONS)) loaded.set(sessionId, ends.slice(-REPLAY_ENDS_PER_SESSION));
		} catch (error) {
			console.error("claude CLI replay ends could not be read; starting without them:", error);
		}
		return loaded;
	};
	return {
		of: (sessionId) => (sessionId ? all().get(sessionId) : undefined) ?? [],
		remember(sessionId, length) {
			if (!sessionId) return;
			const ends = all();
			const kept = [...(ends.get(sessionId) ?? []).filter((end) => end !== length), length].slice(-REPLAY_ENDS_PER_SESSION);
			// Re-inserting moves the session to the end: the map drops the longest-idle one first.
			ends.delete(sessionId);
			ends.set(sessionId, kept);
			if (ends.size > REPLAY_ENDS_SESSIONS) ends.delete(ends.keys().next().value!);
			if (!storage) return;
			try { storage.save([...ends]); }
			catch (error) { console.error("claude CLI replay ends could not be saved; kept in memory:", error); }
		},
	};
}

const APP_ENDS_KEY = Symbol.for("lh.claude-code.replay-ends");
type AppEnds = { storage?: ReplayEndsStorage; ends?: ReplayEnds };
/** On globalThis: Next compiles each route entry separately, and they must share one copy. */
const appEnds = (): AppEnds => ((globalThis as typeof globalThis & { [APP_ENDS_KEY]?: AppEnds })[APP_ENDS_KEY] ??= {});
const appReplayEnds = (): ReplayEnds => (appEnds().ends ??= createReplayEnds(appEnds().storage));

/** The app's replay ends (stream.ts streamClaudeCode), one for the whole process. In memory
 *  unless the composition root gave them a storage before their first use. */
export const sharedReplayEnds: ReplayEnds = {
	of: (sessionId) => appReplayEnds().of(sessionId),
	remember: (sessionId, length) => appReplayEnds().remember(sessionId, length),
};

/** Keep the app's replay ends in `storage` (src/server/stores.ts, without this layer importing
 *  a store). The first call before the ends are used decides; later ones change nothing. */
export function configureReplayEndsStorage(storage: ReplayEndsStorage): void {
	const state = appEnds();
	if (!state.ends) state.storage ??= storage;
}

export function configurationForReuse(model: Model<Api>, context: TranscriptContext, effort: string, fastMode = false): unknown {
	const systemPrompt = getCurrentSystemPrompt(context.messages);
	const tools = getCurrentTools(context.messages);
	// The wire is JSON: TypeBox's schema symbols are not CLI configuration.
	// Fast mode is a launch flag, so toggling it must start a new process.
	return JSON.parse(JSON.stringify({ model, effort, fastMode, systemPrompt, tools })) as unknown;
}
