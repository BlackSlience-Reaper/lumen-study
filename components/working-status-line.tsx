"use client";

import { useEffect, useMemo, useState } from "react";
import type { LhMessage } from "@/src/core";
import { formatTokens } from "@/components/usage-format";
import { estimateTextTokens } from "@/src/core";
import { useSessionStrings } from "@/components/i18n/session";

/** What the teacher is doing right now, from the newest view part. The
 *  values are keys; the line shows them in the app's language. */
export type WorkingActivity = "Thinking" | "Writing" | "Running tools" | "Evaluating";

/** "12s", "1m 12s", "1h 4m": the turn's elapsed time. */
export function formatElapsed(ms: number): string {
	const total = Math.max(0, Math.floor(ms / 1000));
	const h = Math.floor(total / 3600);
	const m = Math.floor((total % 3600) / 60);
	const s = total % 60;
	if (h > 0) return `${h}h ${m}m`;
	if (m > 0) return `${m}m ${s}s`;
	return `${s}s`;
}

/** The newest part decides the activity: a tool call still running →
 *  Running tools; streaming text → Writing; anything else (reasoning, no
 *  content yet) → Thinking. */
export function activityOf(parts: readonly { type: string; state?: string }[] | undefined, evaluating: boolean): WorkingActivity {
	if (evaluating) return "Evaluating";
	const last = parts?.[parts.length - 1];
	if (!last) return "Thinking";
	if ((last.type.startsWith("tool-") || last.type === "dynamic-tool") && last.state !== "output-available" && last.state !== "output-error") return "Running tools";
	if (last.type === "text") return "Writing";
	return "Thinking";
}

/** Estimated output tokens of one assistant step from what has streamed so
 *  far: its thinking, text and tool-call arguments. */
function streamedTokens(message: LhMessage): number {
	const content = (message as { content?: unknown }).content;
	if (!Array.isArray(content)) return 0;
	let sum = 0;
	for (const block of content as Array<Record<string, unknown>>) {
		if (block?.type === "text" && typeof block.text === "string") sum += estimateTextTokens(block.text);
		else if (block?.type === "thinking" && typeof block.thinking === "string") sum += estimateTextTokens(block.thinking);
		else if (block?.type === "toolCall" && block.arguments !== undefined) sum += estimateTextTokens(JSON.stringify(block.arguments) ?? "");
	}
	return sum;
}

/** Output tokens of the assistant steps from `from` on. A step's reported
 *  usage only lands when it ends (until then it holds message_start's few
 *  tokens), so each step counts the larger of its reported output and an
 *  estimate of what it has streamed: the count moves while the teacher
 *  thinks and writes, and never drops when the real number arrives. */
export function turnOutputTokens(messages: readonly LhMessage[], from: number): number {
	let sum = 0;
	for (let i = Math.max(0, from); i < messages.length; i++) {
		const message = messages[i]!;
		if (message.role !== "assistant") continue;
		const output = (message as { usage?: { output?: unknown } }).usage?.output;
		const reported = typeof output === "number" && Number.isFinite(output) ? output : 0;
		sum += Math.max(reported, streamedTokens(message));
	}
	return sum;
}

/** The turn's clock (owner, 2026-12-06: one clock for the turn, like
 *  Claude's): taken when a turn starts running in this view, dropped when it
 *  ends. A view that attaches to a turn already running counts from the
 *  moment it attached. `baseline`: the native messages before the turn, for
 *  its token count. */
export interface TurnClock {
	startedAt: number;
	baseline: number;
}

export function useTurnClock(running: boolean, messageCount: number): TurnClock | null {
	const [clock, setClock] = useState<TurnClock | null>(null);
	if (running && clock === null) {
		const next = { startedAt: Date.now(), baseline: messageCount };
		setClock(next);
		return next;
	}
	if (!running && clock !== null) {
		setClock(null);
		return null;
	}
	return clock;
}

/** The clay "···" of the live row: the working status line, and a running
 *  group's header (owner, 2026-12-06, like Claude's). */
export function WorkingDots() {
	return (
		<span aria-hidden="true" data-testid="working-dots" className="flex shrink-0 items-center gap-[3px]">
			{[0, 1, 2].map((i) => (
				<span key={i} className="lh-working-dot size-[5px] rounded-full bg-(--lh-accent)" style={{ animationDelay: `${i * 160}ms` }} />
			))}
		</span>
	);
}

/**
 * THE WORKING STATUS LINE (owner, 2026-12-06, Claude style): one line under
 * the transcript — clay "···", the time since the turn started, this turn's
 * output tokens (live while a step streams, see turnOutputTokens; hidden
 * until there is one), and what the teacher is doing. Replaces the old
 * THINKING… placeholder. While the turn's live tail is a running group, that
 * group's header is the one live row and this line steps aside (chat.tsx);
 * both count on the same TurnClock.
 */
export function WorkingStatusLine({ nativeMessages, clock, activity }: { nativeMessages: readonly LhMessage[]; clock: TurnClock; activity: WorkingActivity }) {
	const str = useSessionStrings();
	const label = str.activity[activity];
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		const id = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(id);
	}, []);
	const tokens = useMemo(() => turnOutputTokens(nativeMessages, clock.baseline), [nativeMessages, clock.baseline]);
	return (
		<div data-testid="working-status" role="status" aria-label={label} className="flex items-center gap-2 py-1 font-ui text-sm text-muted-foreground">
			<WorkingDots />
			<span className="tabular-nums">{formatElapsed(now - clock.startedAt)}</span>
			{tokens > 0 && (
				<>
					<span aria-hidden="true">·</span>
					<span className="tabular-nums">{formatTokens(tokens)} tokens</span>
				</>
			)}
			<span aria-hidden="true">·</span>
			<span>{label}</span>
		</div>
	);
}
