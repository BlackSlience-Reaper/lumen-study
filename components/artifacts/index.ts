import type { ComponentType } from "react";
import type { ArtifactPartProps } from "@/src/core";
import { DemoCard } from "@/components/artifacts/demo-card";
import { JobCard, PdfJobCard } from "@/components/artifacts/job-card";
import { VisualCard } from "@/components/artifacts/visual-card";
import { ImageCard } from "@/components/artifacts/image-card";
import { ProbeDoneCard } from "@/components/artifacts/probe-done-card";
import { ToolCallCard } from "@/components/artifacts/tool-call-card";
import { BatchCallCard } from "@/components/artifacts/batch-call-card";
import { PracticeOfferCard } from "@/components/artifacts/practice-offer-card";
import { StartSessionCard } from "@/components/artifacts/start-session-card";
import { MemoryCommitCard } from "@/components/artifacts/memory-commit-card";
import { ProblemCard, ConcludeCard } from "@/components/practice-cards";

/**
 * Artifact renderer registry — the extension point for tool-part UI.
 *
 * chat.tsx renders any tool part it doesn't specially handle (i.e. not
 * quiz/ask) by looking the tool name up here. Add your renderer — do NOT
 * edit chat.tsx (see docs/archive/plan.md file-ownership rules).
 *
 * Typical shape: while the part is input-available render an activity card
 * (the chat view's jobs feed reads GET /api/jobs?chatId=…; on completion call
 * ChatActionsContext.syncFromServer()); when output-available render the
 * artifact itself from part.output.
 */
export const artifactRenderers: Record<string, ComponentType<ArtifactPartProps>> = {
	research: JobCard,
	pdf: PdfJobCard, // sources v0 — live smoke 2026-09-19 caught the gap: without this the tool-pdf dispatch part rendered nothing
	// plan_* parts render nothing inline by design: the phase seam is a
	// message-level boundary, drawn by PhaseDivider in chat.tsx (the old
	// part-level plan_init divider retired with it).
	// Artifacts (W6 fills in the components):
	demo: DemoCard,
	visual: VisualCard,
	// A learner image shown as-is (issue #363): the picture itself, inline.
	show_image: ImageCard,
	// The probe conclusion: the assessment belongs to the learner as much as
	// to the transcript (docs/archive/probe-teach-split.md §2). Plain v1 card.
	probe_done: ProbeDoneCard,
	// The learner-filesystem set (sources v1): one quiet expandable
	// tool-call card each — collapsed one-liner (tool name + headline
	// argument), full input/output on expand.
	read: ToolCallCard,
	ls: ToolCallCard,
	find: ToolCallCard,
	grep: ToolCallCard,
	// The practice pair (2026-10-04): the pose renders the statement ONLY
	// (the commitment lives in the call's arguments and never renders);
	// the conclusion carries the outcome + verdict + the reveal.
	problem: ProblemCard,
	conclude: ConcludeCard,
	// The prober's graph tools (wave 7): same quiet expandable card —
	// collapsed one-liner (tool name + the session id for
	// list_propositions), the tool's own compact row-per-line output
	// (name / level / date) verbatim on expand, exactly the read/ls
	// discipline (their results are pre-formatted strings too).
	list_sessions: ToolCallCard,
	list_propositions: ToolCallCard,
	// The learner-memory reader: the same quiet expandable card, the tool's
	// own index or topic text verbatim on expand.
	memory_read: ToolCallCard,
	// What an intake session wrote to memory: the applied and rejected
	// operations, collapsed to a count.
	memory_commit: MemoryCommitCard,
	// The teacher's offer of a practice session: a card with a Start
	// practice button (the click creates the session; nothing persists).
	offer_practice: PracticeOfferCard,
	// The shared tutor tools (agent/tools/tutor.ts): an offer of a new
	// teaching session (a card with a Start session button), and the quiet
	// one-line card for the lookups. `todo` renders at the session
	// area's left edge (components/todo-panel.tsx), never here.
	start_session: StartSessionCard,
	list_chats: ToolCallCard,
	read_chat: ToolCallCard,
	web_search: ToolCallCard,
	web_fetch: ToolCallCard,
	calculate: ToolCallCard,
	set_session_title: ToolCallCard,
	// Several lookups in one call (agent/tools/batch.ts): one line that
	// opens to an ordinary tool row per lookup.
	batch: BatchCallCard,
	// The teacher cancelling the plan: the quiet one-line card (the plan
	// itself just disappears from the chip and the margin).
	plan_cancel: ToolCallCard,
	// Auto sessions loading a mode: the quiet one-line card ("Loaded tool
	// teach"), the loaded instructions on expand.
	load_probe: ToolCallCard,
	load_teach: ToolCallCard,
	load_practice: ToolCallCard,
	load_ask: ToolCallCard,
	// Loading subject / learner-type skills: the same quiet card.
	load_skill: ToolCallCard,
};
