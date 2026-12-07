"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { MessageSquarePlusIcon } from "lucide-react";
import { OPENING_PROMPT_FAILURE } from "@/components/opening-prompt";
import { PathText } from "@/components/file-path-chip";
import { SessionStarter } from "@/components/start-session";
import { useProject } from "@/components/project-context";
import { parseStartSessionDetails, startSessionOpeningMessage, type ArtifactPartProps, type StartSessionDetails } from "@/src/core";

/** Create the teaching session through the same path as the new-session
 *  draft (POST /api/chats, the opening prompt stashed) and return its
 *  /chat/<id> target. A fresh starter per call: every click makes another
 *  session. `projectId` is the offering session's project. */
export async function startOfferedSession(details: StartSessionDetails, fetchLike: typeof fetch, projectId?: string): Promise<string> {
	return new SessionStarter().start({ title: startSessionOpeningMessage(details), ...(projectId ? { projectId } : {}) }, fetchLike);
}

/**
 * The start_session card: an agent's offer of a new teaching session.
 * Renders only a settled, valid offer. Nothing is persisted: the button
 * creates a session on every click.
 */
export function StartSessionCard({ part }: ArtifactPartProps) {
	const details = part.state === "output-available" ? parseStartSessionDetails(part.output) : undefined;
	if (!details) return null;
	return <StartSessionView details={details} />;
}

function StartSessionView({ details }: { details: StartSessionDetails }) {
	const router = useRouter();
	// The card is only visible inside its own session, whose project is current.
	const { current: projectId } = useProject();
	const [busy, setBusy] = useState(false);
	const [failed, setFailed] = useState(false);

	const start = () => {
		if (busy) return;
		setBusy(true);
		setFailed(false);
		startOfferedSession(details, fetch, projectId)
			.then((target) => { router.push(target); setBusy(false); })
			.catch(() => { setBusy(false); setFailed(true); });
	};

	return (
		<div data-testid="start-session-card" className="my-3 rounded-xl border bg-card/60 p-3">
			<div className="mb-2 flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
				<MessageSquarePlusIcon aria-hidden="true" className="size-3.5 text-primary" />
				<span>New session</span>
			</div>
			<p className="text-sm font-medium">{details.topic}</p>
			{details.materials.length > 0 && (
				<div className="mt-2 flex flex-col gap-0.5 text-xs text-muted-foreground">
					{details.materials.map((m) => <span key={m}><PathText text={m} /></span>)}
				</div>
			)}
			<details className="mt-2">
				<summary className="cursor-pointer text-xs text-muted-foreground">Opening message</summary>
				<p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{startSessionOpeningMessage(details)}</p>
			</details>
			<div className="mt-3 flex items-center gap-3">
				<button
					type="button"
					disabled={busy}
					onClick={start}
					className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground transition-opacity enabled:hover:opacity-90 disabled:opacity-60"
				>
					{busy ? "Starting…" : "Start session"}
				</button>
				{failed && <span role="alert" className="text-xs text-error">{OPENING_PROMPT_FAILURE}</span>}
			</div>
		</div>
	);
}
