"use client";

import { useContext, useEffect, useState } from "react";
import { CheckIcon, PanelTopOpenIcon, SettingsIcon, XIcon } from "lucide-react";
import { JobsContext } from "@/components/jobs-context";
import { ChatActionsContext } from "@/components/chat";
import { isModelsRefusal, isProviderKeyRefusal, steerIdOf, type JobKind, type JobRecord } from "@/src/core";
import { BrailleSpinner } from "@/components/braille-spinner";
import { useFigureWindow, type FigureWindowApi } from "@/components/figure-window-context";
import { demoItemKey, drawingItemKey, figureItemKey, type FigureWindowItem } from "@/components/figure-window-items";
import { useFigureStrings } from "@/components/i18n/figures";
import { cn } from "@/lib/utils";

/**
 * The dispatch card (contracts.ts "THE ASYNC PROTOCOL" §4): the tool-call
 * box for a background sub-agent. The tool part's output is the FIRE-AND-
 * FORGET ACK (a string) — never the result. Live status comes from the
 * chat-view jobs feed via JobsContext, matched by toolCallId:
 *
 *   job unknown → "dispatched" pulse (the jobs feed hasn't seen it yet)
 *   running     → live activity card (activity line + elapsed)
 *   done/error  → quiet one-liner ("finished" / "failed") — the artifact
 *                 itself arrives in the steer message right below, so the
 *                 box must not duplicate it.
 *
 * A finished figure or demo's line opens it in the figure window (owner,
 * 2026-12-12): the window shows it as soon as it is made, before it reaches
 * the transcript, and this line is the way back to it once the window is
 * closed. It stays a button after the delivery (the same window item).
 */
const KIND_LABEL: Record<JobKind, string> = {
	research: "Research agent",
	demo: "Demo agent",
	visual: "Figure agent",
	pdf: "PDF reader",
	plugin: "Plugin worker",
};

/** The window's item for a finished figure or demo job: the figure or demo
 *  itself (one key before and after its delivery), else the drawing that
 *  says it is ready while an open prediction question holds it back. */
function finishedJobItem(api: FigureWindowApi, job: JobRecord): FigureWindowItem | undefined {
	if (job.kind !== "demo" && job.kind !== "visual") return undefined;
	const messageId = steerIdOf(job.id);
	const made = api.itemOf(job.kind === "demo" ? demoItemKey(messageId) : figureItemKey(messageId));
	if (made) return made;
	const held = api.itemOf(drawingItemKey(job.id));
	return held?.kind === "drawing" && held.ready ? held : undefined;
}

export function DispatchCard({ toolCallId, kind }: { toolCallId: string; kind: JobKind }) {
	const jobs = useContext(JobsContext);
	const windowApi = useFigureWindow();
	const t = useFigureStrings();
	const job = jobs.find((j) => j.toolCallId === toolCallId) ?? null;
	const label = kind === "plugin" ? job?.plugin?.label || job?.plugin?.toolName || KIND_LABEL.plugin : KIND_LABEL[kind];

	if (!job || job.status === "running") {
		return <DispatchActivityCard job={job} label={label} />;
	}
	// BYOK (owner, 2026-09-22): a job refused for missing models is INFO,
	// not scary-error — gray glyph + "needs model setup" + the deep-link
	// into the SetupDialog (the same flow the send interception uses).
	// The provider-key refusal twin (zero-keys wave): a pinned model
	// whose key is gone reads as the key being needed — the deep-link
	// lands on the SetupDialog's first-key stage on its own.
	if (isModelsRefusal(job.error)) {
		return <DispatchRefusedCard label={label} line="needs model setup" button="Set up models" />;
	}
	if (isProviderKeyRefusal(job.error)) {
		return <DispatchRefusedCard label={label} line="needs a provider key" button="Add a key" />;
	}
	const failed = job.status === "error";
	const item = !failed && windowApi ? finishedJobItem(windowApi, job) : undefined;
	if (item && windowApi) {
		const showing = windowApi.current?.key === item.key;
		return (
			<button
				type="button"
				data-testid="dispatch-settled"
				data-item-kind={item.kind}
				aria-pressed={showing}
				title={showing ? t.closeFigureWindow : t.showInFigureWindow}
				onClick={() => windowApi.toggle(item)}
				className="-mx-1.5 flex w-fit max-w-full cursor-pointer items-center gap-2 rounded-md px-1.5 py-0.5 text-left text-xs text-muted-foreground transition-colors hover:bg-muted"
			>
				<CheckIcon className="size-3.5" />
				<span className="font-medium uppercase tracking-wide">{label}</span>
				<span>finished</span>
				<span className={cn("ml-1 flex shrink-0 items-center gap-1", showing && "text-primary")}>
					<PanelTopOpenIcon aria-hidden className="size-3.5" />
					{showing ? t.rowShowing : t.rowOpen}
				</span>
			</button>
		);
	}
	return (
		<div
			className="flex items-center gap-2 text-xs text-muted-foreground"
			data-testid="dispatch-settled"
		>
			{failed ? <XIcon className="size-3.5 text-error" /> : <CheckIcon className="size-3.5" />}
			<span className="font-medium uppercase tracking-wide">{label}</span>
			<span>{failed ? "failed" : "finished"}</span>
		</div>
	);
}

/** The refused card: quiet info tone — nothing red, nothing "failed". */
function DispatchRefusedCard({ label, line, button }: { label: string; line: string; button: string }) {
	const ctx = useContext(ChatActionsContext);
	return (
		<div
			className="flex items-center gap-2 text-xs text-muted-foreground"
			data-testid="dispatch-refused"
		>
			<SettingsIcon className="size-3.5" />
			<span className="font-medium uppercase tracking-wide">{label}</span>
			<span>{line}</span>
			{ctx && (
				<button
					type="button"
					data-testid="dispatch-setup-link"
					onClick={ctx.openSetup}
					className="ml-1 rounded-sm border border-border bg-card px-2 py-0.5 font-ui normal-case tracking-normal text-foreground transition-colors hover:border-muted-foreground/50"
				>
					{button}
				</button>
			)}
		</div>
	);
}

function DispatchActivityCard({ job, label }: { job: JobRecord | null; label: string }) {
	const createdAt = job?.createdAt;
	const createdMs = createdAt ? Date.parse(createdAt) : Number.NaN;
	const [now, setNow] = useState(() => Date.now());

	useEffect(() => {
		if (!Number.isFinite(createdMs)) return;
		setNow(Date.now());
		const timer = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(timer);
	}, [createdMs]);

	// Elapsed from createdAt — jobs appear here only via the jobs feed (post-mount),
	// so no SSR/hydration mismatch.
	const elapsed = Number.isFinite(createdMs) ? Math.max(0, Math.round((now - createdMs) / 1000)) : null;
	return (
		<div
			className="rounded-xl border bg-card p-4 text-card-foreground"
			data-testid="dispatch-card"
		>
			<div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
				{/* The working-state grammar (owner, streaming round 2026-10-01):
				    the Braille spinner replaces the pulsing dot — one indicator
				    everywhere. This is the ONLY dispatch-card change; the card's
				    shape is untouched. */}
				<BrailleSpinner label={`${label} running`} />
				{label}
				{elapsed !== null && <span className="font-normal">· {elapsed}s</span>}
			</div>
			{job?.activity && (
				<div className="mt-1 truncate text-sm text-muted-foreground" data-testid="dispatch-activity-line">
					{job.activity}
				</div>
			)}
			{!job && (
				<div className="mt-1 text-sm text-muted-foreground" data-testid="dispatch-pending">
					Dispatched…
				</div>
			)}
		</div>
	);
}
