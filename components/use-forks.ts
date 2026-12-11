"use client";

/** The transcript's forks (2026-12-11): every question the learner branches
 * off the lesson (the 分叉提问 button, a selection's Ask, a figure comment)
 * is its own durable side thread, shown as a fold under the segment it is
 * about. Several can answer at once, each on its own stream: the ask's POST,
 * or the thread's GET after a reload. Saved threads come from GET
 * /side-chats and its change events; a stream's newer text is never rewound
 * by an older read. */
import { useCallback, useEffect, useRef, useState } from "react";
import { serializeCitation, sideSegmentId, type LhMessage, type SideChatThread, type TextSelector } from "@/src/core";
import { useServerEvent, useServerResync } from "./server-events";

export interface SidePassage { text: string; sourceMessageId: string; selector?: Omit<TextSelector, "text"> }

/** A thread's answer in flight, or the last request's failure. */
export interface ForkLive {
	answering: boolean;
	/** The answer streamed so far (replacement snapshots, never deltas). */
	text: string;
	error?: string;
}

/** A new fork under a segment, or a follow-up in an existing one. */
export type ForkTarget = { segmentId: string; passage?: SidePassage } | { threadId: string };

type StreamEvent = { type: string; thread?: SideChatThread; text?: string; error?: string };

/** The key a new fork's draft and request identity live under. */
export const newForkKey = (segmentId: string) => `new:${segmentId}`;

export function useForks(chatId: string, messages: readonly LhMessage[], getWorking?: () => string) {
	const [threads, setThreads] = useState<SideChatThread[]>([]);
	const [live, setLive] = useState<Record<string, ForkLive>>({});
	/** The new-fork input open under a segment (one at a time), with the
	 *  passage its question will quote. */
	const [draft, setDraft] = useState<{ segmentId: string; passage?: SidePassage } | null>(null);
	const [draftError, setDraftError] = useState<string | null>(null);
	const messagesRef = useRef(messages); messagesRef.current = messages;
	const threadsRef = useRef(threads); threadsRef.current = threads;
	const liveRef = useRef(live); liveRef.current = live;
	const workingRef = useRef(getWorking); workingRef.current = getWorking;
	const connections = useRef(new Map<string, AbortController>());
	const revision = useRef(0);
	const refreshSerial = useRef(0);
	const uncertain = useRef(new Map<string, { text: string; quote?: string; requestId: string }>());
	const drafts = useRef(new Map<string, string>());
	const [, syncExternalDraft] = useState(0);

	const adopt = useCallback((thread: SideChatThread) => {
		revision.current++;
		setThreads((current) => current.some((entry) => entry.id === thread.id)
			? current.map((entry) => entry.id === thread.id ? thread : entry) : [...current, thread]);
	}, []);
	const patchLive = useCallback((threadId: string, patch: Partial<ForkLive>) => {
		setLive((current) => ({ ...current, [threadId]: { answering: false, text: "", ...current[threadId], ...patch } }));
	}, []);

	/** Read one NDJSON answer stream. `holder.threadId` is known up front for
	 *  a follow-up and from the first `thread` event for a new fork. */
	const readStream = useCallback(async (response: Response, controller: AbortController, holder: { threadId?: string }) => {
		const reader = response.body?.getReader();
		if (!reader) throw new Error("The side answer had no response stream.");
		const decoder = new TextDecoder();
		let buffer = "", terminal = false;
		const apply = (line: string) => {
			if (!line.trim() || controller.signal.aborted) return;
			const event = JSON.parse(line) as StreamEvent;
			if (event.thread) {
				const id = event.thread.id;
				holder.threadId = id;
				if (connections.current.get(id) !== controller) { connections.current.get(id)?.abort(); connections.current.set(id, controller); }
				adopt(event.thread);
				if (event.type === "done") { terminal = true; patchLive(id, { answering: false, text: "", error: undefined }); }
				else patchLive(id, { answering: true, error: undefined });
			} else if (event.type === "text" && holder.threadId) {
				revision.current++; // an older GET must not rewind a newer stream tail
				patchLive(holder.threadId, { answering: true, text: event.text ?? "" });
			} else if (event.type === "error") {
				terminal = true;
				throw new Error(event.error ?? "The side answer failed.");
			}
		};
		try {
			for (;;) {
				const { value, done } = await reader.read();
				if (done) { buffer += decoder.decode(); if (buffer.trim()) apply(buffer); break; }
				buffer += decoder.decode(value, { stream: true });
				let newline: number;
				while ((newline = buffer.indexOf("\n")) >= 0) { apply(buffer.slice(0, newline)); buffer = buffer.slice(newline + 1); }
			}
			if (!terminal && !controller.signal.aborted) throw new Error("The side answer disconnected. Reload to reconnect.");
		} finally {
			reader.releaseLock();
			if (holder.threadId && connections.current.get(holder.threadId) === controller) connections.current.delete(holder.threadId);
		}
	}, [adopt, patchLive]);

	const attach = useCallback((threadId: string) => {
		if (connections.current.has(threadId)) return;
		const controller = new AbortController();
		connections.current.set(threadId, controller);
		const holder = { threadId };
		void fetch(`/api/chats/${chatId}/side-chats/${threadId}`, { cache: "no-store", signal: controller.signal })
			.then(async (response) => {
				if (!response.ok) throw new Error("The side conversation could not be reached.");
				await readStream(response, controller, holder);
			})
			.catch((error: Error) => { if (!controller.signal.aborted) patchLive(threadId, { answering: false, error: String(error.message ?? error) }); })
			.finally(() => { if (connections.current.get(threadId) === controller) connections.current.delete(threadId); });
	}, [chatId, patchLive, readStream]);

	const refresh = useCallback(async () => {
		const request = ++refreshSerial.current;
		const before = revision.current;
		try {
			const response = await fetch(`/api/chats/${chatId}/side-chats`, { cache: "no-store" });
			if (!response.ok) return;
			const payload = await response.json() as { threads?: SideChatThread[]; answering?: Record<string, string> };
			if (request !== refreshSerial.current || before !== revision.current) return;
			const answering = payload.answering ?? {};
			setThreads(payload.threads ?? []);
			setLive((current) => {
				const next = { ...current };
				for (const [id, text] of Object.entries(answering)) if (!connections.current.has(id)) next[id] = { ...next[id], answering: true, text };
				for (const [id, value] of Object.entries(current)) {
					if (value.answering && !Object.hasOwn(answering, id) && !connections.current.has(id)) next[id] = { ...value, answering: false, text: "" };
				}
				return next;
			});
			for (const id of Object.keys(answering)) attach(id);
		} catch { /* a later change or resync reads again */ }
	}, [attach, chatId]);
	useEffect(() => {
		void refresh();
		const open = connections.current;
		return () => { refreshSerial.current++; for (const controller of open.values()) controller.abort(); open.clear(); };
	}, [refresh]);
	useServerEvent("side-chats-changed", (event) => { if (event.chatId === chatId) void refresh(); });
	useServerEvent("record-changed", (event) => { if (event.chatId === chatId) void refresh(); });
	useServerResync(() => { void refresh(); });

	/** Resolves true once the server accepted the question (the caller may
	 *  clear its input); false with the reason in `live` or `draftError`. A
	 *  new fork that fails (from any entry point) comes back as the open box
	 *  under its segment, holding the question, its passage and the error. */
	const ask = useCallback(async (target: ForkTarget, text: string, retry = false): Promise<boolean> => {
		const threadId = "threadId" in target ? target.threadId : undefined;
		if (threadId && liveRef.current[threadId]?.answering) return false;
		if (!text.trim() && !retry) return false;
		const segmentId = threadId ? threadsRef.current.find((thread) => thread.id === threadId)?.anchor.messageId : (target as { segmentId: string }).segmentId;
		if (!segmentId) return false;
		const passage = "passage" in target ? target.passage : undefined;
		const quote = passage ? serializeCitation({ version: 1, chatId, messageId: passage.sourceMessageId, text: passage.text,
			...(passage.selector ?? { start: 0, end: passage.text.length, prefix: "", suffix: "" }) }) : undefined;
		const key = threadId ?? newForkKey(segmentId);
		const previous = uncertain.current.get(key);
		const requestId = previous && previous.text === text && previous.quote === quote ? previous.requestId : `ask_${crypto.randomUUID().replaceAll("-", "")}`;
		uncertain.current.set(key, { text, quote, requestId });
		const controller = new AbortController();
		const holder: { threadId?: string } = { threadId };
		if (threadId) {
			connections.current.get(threadId)?.abort();
			connections.current.set(threadId, controller);
			patchLive(threadId, { answering: true, text: "", error: undefined });
		} else setDraftError(null);
		try {
			const working = segmentId === sideSegmentId(messagesRef.current) ? workingRef.current?.() : undefined;
			const response = await fetch(`/api/chats/${chatId}/side-chats`, {
				method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal,
				body: JSON.stringify({
					...(threadId ? { threadId } : { anchor: { messageId: segmentId, partId: `${segmentId}-t0`, blockIndex: 0, blockText: "This teaching segment and its question." } }),
					text, quotes: passage ? [passage.text] : [], ...(quote ? { quoteCitations: [quote] } : {}), requestId,
					...(retry ? { retry: true } : {}), ...(working ? { working } : {}),
				}),
			});
			if (!response.ok) {
				const body = await response.json().catch(() => null) as { error?: string | { message?: string } } | null;
				throw new Error(typeof body?.error === "string" ? body.error : body?.error?.message ?? "The side conversation could not be reached.");
			}
			uncertain.current.delete(key);
			void readStream(response, controller, holder).catch((error: Error) => {
				if (controller.signal.aborted) return;
				if (holder.threadId) patchLive(holder.threadId, { answering: false, error: String(error.message ?? error) });
				else setDraftError(String(error.message ?? error));
				void refresh();
			});
			return true;
		} catch (error) {
			if (controller.signal.aborted) return false;
			const message = String((error as Error).message ?? error);
			if (threadId) {
				if (connections.current.get(threadId) === controller) connections.current.delete(threadId);
				patchLive(threadId, { answering: false, error: message });
			} else {
				drafts.current.set(key, text);
				setDraft({ segmentId, ...(passage ? { passage } : {}) });
				setDraftError(message);
			}
			return false;
		}
	}, [chatId, patchLive, readStream, refresh]);

	const stop = useCallback((threadId: string) => {
		void fetch(`/api/chats/${chatId}/side-chats/${threadId}/stop`, { method: "POST" }).catch(() => {});
	}, [chatId]);

	/** Expand or collapse a fold; saved with the thread. */
	const setOpen = useCallback((threadId: string, open: boolean) => {
		revision.current++;
		setThreads((current) => current.map((thread) => thread.id === threadId ? { ...thread, open } : thread));
		void fetch(`/api/chats/${chatId}/side-chats/${threadId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ open }) })
			.then((response) => { if (!response.ok) void refresh(); })
			.catch(() => { void refresh(); });
	}, [chatId, refresh]);

	const openDraft = useCallback((segmentId: string, passage?: SidePassage) => { setDraftError(null); setDraft({ segmentId, ...(passage ? { passage } : {}) }); }, []);
	const closeDraft = useCallback(() => { setDraftError(null); setDraft(null); }, []);
	const draftFor = useCallback((key: string) => drafts.current.get(key) ?? "", []);
	const saveDraft = useCallback((key: string, text: string, notify = false) => {
		drafts.current.set(key, text);
		if (notify) syncExternalDraft((count) => count + 1);
	}, []);

	return { threads, live, draft, draftError, ask, stop, setOpen, openDraft, closeDraft, draftFor, saveDraft, refresh };
}

export type Forks = ReturnType<typeof useForks>;
