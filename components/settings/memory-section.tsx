"use client";
/**
 * Settings → Memory: what the app has learned about the learner.
 *
 * The switches and budgets are an ordinary settings section (one PUT per
 * commit, composed over the stored section). The memory itself is separate
 * data (/api/memory), shown for one project: the shared Profile and that
 * project's topics, listed as rows; a topic's entries load when it is
 * opened. The project is the app's current one until the picker beside
 * Topics names another (only this page follows it; the app stays put). The capacity row measures the whole memory. The learner edits
 * entries directly, or tells the manager what to change in the box at the
 * bottom, which runs one instruction at a time and reports what it did.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUpIcon, CheckIcon, ChevronRightIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import {
	MEMORY_CAPACITY_TOKENS_FLOOR,
	MEMORY_PROFILE_ID,
	MEMORY_UPDATE_CHUNK_TOKENS_FLOOR,
	resolveSettings,
	type MemoryEntry,
	type MemoryInstructionResult,
	type MemoryOp,
	type MemoryOpResult,
	type MemorySettings,
	type MemoryTopic,
	type MemoryTopicSummary,
	type AgentSettings,
	type MemoryView,
} from "@/src/core";
import { useNotifyHub } from "@/components/server-events";
import { MenuShell } from "@/components/menu-shell";
import { useInteractionLayers } from "@/components/interaction-layers";
import { useProject, type ProjectSummary } from "@/components/project-context";
import { timeAgo } from "@/components/sidebar";
import { formatTokens, formatUsd } from "@/components/usage-format";
import { CommitInput, SettingsAdvanced, SettingsCard, SettingsGroup, SettingsMenuTrigger, SettingsRow, Toggle, type SettingsCommitResult } from "./controls.tsx";
import { useSettingsStrings } from "./strings.ts";
import { RoleModelRow } from "./agent-section.tsx";
import { ComposerLock, INTAKE_LOCK_CLIENT_SEED, useIntakeLock, useQuickCheck } from "@/components/intake-lock";

const quietButton = "lh-press cursor-pointer rounded-md border border-border bg-(--lh-settings-control-bg) px-2.5 py-1.5 font-ui text-xs text-foreground hover:border-muted-foreground/60 hover:bg-accent/60 disabled:cursor-not-allowed disabled:opacity-40";
const textButton = "cursor-pointer font-ui text-xs text-muted-foreground underline-offset-2 transition-colors hover:text-foreground hover:underline disabled:cursor-not-allowed disabled:opacity-40";
const field = "w-full rounded-md border border-border bg-(--lh-settings-control-bg) px-2.5 py-1.5 font-prose text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground/60 focus:border-(--lh-accent)/75";

/** The first rejection's reason, or null when every operation applied. */
function rejectionOf(results: readonly MemoryOpResult[]): string | null {
	const rejected = results.find((result) => !result.ok);
	return rejected && !rejected.ok ? rejected.error : null;
}

export function MemorySection({
	memory,
	projectId: currentProjectId,
	onSectionChange,
	agent,
	onAgentChange,
	onNavigate,
}: {
	memory: MemorySettings | undefined;
	/** The app's current project: its topics show until the picker names
	 *  another (the Profile is shared). */
	projectId: string;
	onSectionChange: (next: MemorySettings) => SettingsCommitResult;
	/** The agent section: the memory agents' model overrides live in
	 *  agent.models.memoryWorker / memoryManager. */
	agent: AgentSettings | undefined;
	/** Writes the composed WHOLE agent section. */
	onAgentChange: (next: AgentSettings) => unknown;
	/** Called when a link leaves Settings (the dialog closes itself). */
	onNavigate?: () => void;
}) {
	const s = useSettingsStrings();
	const resolved = resolveSettings(memory === undefined ? null : { version: 1, memory }).memory;
	const hub = useNotifyHub();
	const { projects } = useProject();
	// The project picked beside Topics, for this visit only; a project that
	// is gone (deleted meanwhile) falls back to the current one.
	const [picked, setPicked] = useState<string | null>(null);
	const projectId = picked !== null && projects.some((p) => p.id === picked) ? picked : currentProjectId;
	const [view, setView] = useState<MemoryView | null>(null);
	const [loadError, setLoadError] = useState<string | null>(null);
	const [openId, setOpenId] = useState<string | null>(null);
	const [topic, setTopic] = useState<MemoryTopic | null>(null);
	const [actionError, setActionError] = useState<string | null>(null);
	const [confirmClear, setConfirmClear] = useState(false);
	const [instruction, setInstruction] = useState("");
	const [running, setRunning] = useState(false);
	const [outcome, setOutcome] = useState<{ reply: string; changed: number; rejected: number } | { error: string } | null>(null);
	const openIdRef = useRef<string | null>(null);
	openIdRef.current = openId;
	const projectRef = useRef(projectId);
	projectRef.current = projectId;
	const query = `projectId=${encodeURIComponent(projectId)}`;
	// THE INTAKE LOCK (components/intake-lock.tsx): while memory is empty
	// only an intake may write it — an instruction or a hand edit opens the
	// quick identity check instead (what was typed stays); once the check
	// has been closed, the instruction box is the "Verification Required"
	// button. Start leaves Settings for the intake.
	const intakeLock = useIntakeLock(INTAKE_LOCK_CLIENT_SEED);
	const quickCheck = useQuickCheck(intakeLock, onNavigate);

	const loadTopic = useCallback(async (id: string) => {
		const res = await fetch(`/api/memory/topics/${encodeURIComponent(id)}?${query}`).catch(() => null);
		if (openIdRef.current !== id) return; // closed or switched while loading
		if (!res?.ok) {
			// The topic is gone (deleted or merged elsewhere): fold the row.
			setOpenId(null);
			setTopic(null);
			return;
		}
		setTopic(((await res.json()) as { topic: MemoryTopic }).topic);
	}, [query]);

	const load = useCallback(async () => {
		const res = await fetch(`/api/memory?${query}`).catch(() => null);
		const body = (await res?.json().catch(() => null)) as (MemoryView & { error?: string }) | null;
		if (projectRef.current !== projectId) return; // the project changed while loading
		if (!res?.ok || !body) {
			setLoadError(body?.error ?? s.memoryLoadError);
			return;
		}
		setLoadError(null);
		setView(body);
		if (openIdRef.current) void loadTopic(openIdRef.current);
	}, [loadTopic, query, projectId, s]);

	// Another project shows other topics: fold whatever was open, and drop
	// what was said about the last one.
	useEffect(() => {
		setOpenId(null);
		openIdRef.current = null;
		setTopic(null);
		setConfirmClear(false);
		setActionError(null);
		setOutcome(null);
	}, [projectId]);
	useEffect(() => { void load(); }, [load]);
	// Other writers (an intake session, the background worker) announce
	// their changes; refetch rather than trust a stale list.
	useEffect(() => {
		if (!hub) return;
		const offChange = hub.subscribe("memory-changed", () => void load());
		const offResync = hub.onResync(() => void load());
		return () => { offChange(); offResync(); };
	}, [hub, load]);

	const toggleTopic = (id: string) => {
		setActionError(null);
		if (openId === id) { setOpenId(null); setTopic(null); return; }
		setOpenId(id);
		openIdRef.current = id;
		setTopic(null);
		void loadTopic(id);
	};

	/** Apply the learner's own edits; true when every operation applied. An
	 *  answer that lands after the section moved to another project is the
	 *  last project's: only the caller hears how it went. */
	const applyOps = async (operations: MemoryOp[]): Promise<boolean> => {
		if (intakeLock.locked) { quickCheck.openCheck(); return false; }
		const requested = projectId;
		setActionError(null);
		const res = await fetch("/api/memory/ops", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ operations, projectId: requested }),
		}).catch(() => null);
		const body = (await res?.json().catch(() => null)) as { results?: MemoryOpResult[]; memory?: MemoryView; error?: string } | null;
		const current = projectRef.current === requested;
		if (!res?.ok || !body?.results || !body.memory) {
			if (current) setActionError(body?.error ?? s.memorySaveError);
			return false;
		}
		const rejection = rejectionOf(body.results);
		if (!current) return rejection === null;
		setView(body.memory);
		if (openIdRef.current) void loadTopic(openIdRef.current);
		if (rejection) setActionError(rejection);
		return rejection === null;
	};

	/** Delete the project's topics; the Profile stays. */
	const clearProjectTopics = async () => {
		const requested = projectId;
		setActionError(null);
		const res = await fetch("/api/memory", {
			method: "DELETE",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ projectId: requested }),
		}).catch(() => null);
		const body = (await res?.json().catch(() => null)) as (MemoryView & { error?: string }) | null;
		if (projectRef.current !== requested) return; // another project shows now
		setConfirmClear(false);
		if (!res?.ok || !body) { setActionError(body?.error ?? s.memoryClearError); return; }
		setView(body);
		setOpenId(null);
		setTopic(null);
	};

	const instruct = async () => {
		const text = instruction.trim();
		if (!text || running) return;
		if (intakeLock.locked) { quickCheck.openCheck(); return; }
		const requested = projectId;
		setRunning(true);
		setOutcome(null);
		const res = await fetch("/api/memory/instruct", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ instruction: text, projectId: requested }),
		}).catch(() => null);
		const body = (await res?.json().catch(() => null)) as (Partial<MemoryInstructionResult> & { error?: string; missing?: string[]; provider?: string }) | null;
		setRunning(false);
		// Another project shows now: the reply is about the last one's topics.
		if (projectRef.current !== requested) return;
		if (!res?.ok || !body || typeof body.reply !== "string") {
			// The model-readiness envelopes carry a machine code in `error`; say it plainly.
			const message = res?.status === 503
				? s.memoryManagerNotReady
					: body?.error ?? s.memoryInstructError;
			setOutcome({ error: message });
			return; // keep the text so it can be sent again
		}
		const results = body.results ?? [];
		setOutcome({ reply: body.reply, changed: results.filter((r) => r.ok).length, rejected: results.filter((r) => !r.ok).length });
		setInstruction("");
		void load();
	};

	const [profile, ...topics] = view?.topics ?? [];
	const used = view?.tokens ?? 0;
	const isEmpty = view !== null && view.entryCount === 0 && topics.length === 0;

	return (
		<>
			<SettingsCard>
				<SettingsRow label={s.memoryOn} hint={s.memoryOnHint} testid="memory-row-enabled">
					<Toggle
						checked={memory?.enabled ?? true}
						label={s.memoryOn}
						testid="toggle-memory-enabled"
						onChange={(on) => onSectionChange({ ...memory, enabled: on })}
					/>
				</SettingsRow>
				<SettingsRow
					label={s.memoryAuto}
					hint={s.memoryAutoHint}
					testid="memory-row-auto-update"
					dimmed={!resolved.enabled}
				>
					<Toggle
						checked={memory?.autoUpdate ?? true}
						disabled={!resolved.enabled}
						label={s.memoryAuto}
						testid="toggle-memory-auto-update"
						onChange={(on) => onSectionChange({ ...memory, autoUpdate: on })}
					/>
				</SettingsRow>
			</SettingsCard>

			{loadError && <p role="alert" data-testid="memory-load-error" className="text-xs text-error">{loadError}</p>}
			{actionError && <p role="alert" data-testid="memory-action-error" className="text-xs text-error">{actionError}</p>}

			{view && (
				<>
					<SettingsGroup label={s.memoryYou} testid="memory-group-you">
						{profile && (
							<TopicRow
								summary={profile}
								open={openId === profile.id}
								topic={openId === profile.id ? topic : null}
								onToggle={() => toggleTopic(profile.id)}
								onOps={applyOps}
								onNavigate={onNavigate}
							/>
						)}
					</SettingsGroup>
					<SettingsGroup
						label={s.memoryTopics}
						testid="memory-group-topics"
						action={projects.length > 1 ? <MemoryProjectPicker projects={projects} value={projectId} onPick={setPicked} /> : undefined}
					>
						{topics.length === 0 && (
							<p data-testid="memory-topics-empty" className="px-4 py-3 text-xs text-muted-foreground">
								{isEmpty ? s.memoryEmpty : s.memoryNoTopics}
							</p>
						)}
						{topics.map((summary) => (
							<TopicRow
								key={summary.id}
								summary={summary}
								open={openId === summary.id}
								topic={openId === summary.id ? topic : null}
								onToggle={() => toggleTopic(summary.id)}
								onOps={applyOps}
								onNavigate={onNavigate}
							/>
						))}
						<div className="px-4 py-2.5">
							<NewTopicForm onOps={applyOps} />
						</div>
					</SettingsGroup>

					<div className="flex flex-wrap items-center gap-3 px-1">
						<Link
							href="/chat/new?mode=intake"
							data-testid="memory-run-intake"
							onClick={onNavigate}
							className={quietButton}
						>
							{isEmpty ? s.memoryRunIntake : s.memoryRunIntakeAgain}
						</Link>
						{confirmClear ? (
							<span className="flex items-center gap-2 text-xs text-muted-foreground" data-testid="memory-clear-confirm">
								{s.memoryClearConfirm}
								<button type="button" data-testid="memory-clear-yes" className={cn(quietButton, "text-error")} onClick={() => void clearProjectTopics()}>{s.memoryDeleteTopics}</button>
								<button type="button" data-testid="memory-clear-no" className={textButton} onClick={() => setConfirmClear(false)}>{s.cancel}</button>
							</span>
						) : (
							<button type="button" data-testid="memory-clear" className={textButton} disabled={topics.length === 0} onClick={() => setConfirmClear(true)}>
								{s.memoryClear}
							</button>
						)}
						{view.spend.runs > 0 && (
							<span data-testid="memory-spend" className="ml-auto text-xs text-muted-foreground">
								{s.memorySpend(formatUsd(view.spend.dollars), view.spend.runs, view.spend.unpricedRuns)}
							</span>
						)}
					</div>

					<div className="mt-4">
						{outcome && (
							"error" in outcome ? (
								<p role="alert" data-testid="memory-instruct-error" className="mb-2 text-xs text-error">{outcome.error}</p>
							) : (
								<p data-testid="memory-instruct-reply" className="mb-2 font-prose text-sm text-foreground">
									{outcome.reply || s.memoryDone}
									<span className="ml-2 text-xs text-muted-foreground">
										{s.memoryChanges(outcome.changed, outcome.rejected)}
									</span>
								</p>
							)
						)}
						<ComposerLock locked={quickCheck.composerLocked} onVerify={quickCheck.openCheck}>
						<form
							data-testid="memory-instruct-form"
							className="flex items-end gap-1.5 rounded-xl border border-border/80 bg-(--lh-settings-card) p-1.5 transition-colors focus-within:border-(--lh-accent)/75"
							onSubmit={(e) => { e.preventDefault(); void instruct(); }}
						>
							<textarea
								value={instruction}
								onChange={(e) => setInstruction(e.target.value)}
								onKeyDown={(e) => {
									if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void instruct(); }
								}}
								rows={1}
								maxLength={2000}
								disabled={running}
								placeholder={running ? s.memoryWorking : s.memoryInstructPlaceholder}
								aria-label={s.memoryInstruction}
								data-testid="memory-instruct-input"
								className="field-sizing-content max-h-32 min-h-8 flex-1 resize-none bg-transparent px-2.5 py-1.5 font-prose text-sm text-foreground outline-none placeholder:text-muted-foreground"
							/>
							<button
								type="submit"
								aria-label={s.memorySend}
								data-testid="memory-instruct-send"
								disabled={running || !instruction.trim()}
								className="lh-press flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg bg-(--lh-accent) text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
							>
								<ArrowUpIcon aria-hidden="true" className="size-4" />
							</button>
						</form>
						</ComposerLock>
					</div>
				</>
			)}
			<SettingsAdvanced testid="memory-advanced">
			<SettingsCard>
			<SettingsRow
				label={s.memoryChunk}
				hint={`${s.memoryChunkHint} ${s.now(s.tokens(resolved.updateChunkTokens))}`}
				testid="memory-row-chunk-tokens"
				dimmed={!resolved.enabled || !resolved.autoUpdate}
			>
				<CommitInput
					type="number"
					value={String(memory?.updateChunkTokens ?? "")}
					placeholder={String(resolved.updateChunkTokens)}
					ariaLabel={s.memoryChunk}
					testid="input-memory-chunk-tokens"
					onCommit={(v) => {
						if (v === "") return onSectionChange({ ...memory, updateChunkTokens: undefined });
						const n = Number(v);
						if (!Number.isFinite(n) || n <= 0) return false;
						return onSectionChange({ ...memory, updateChunkTokens: Math.max(MEMORY_UPDATE_CHUNK_TOKENS_FLOOR, Math.round(n)) });
					}}
				/>
			</SettingsRow>
			<SettingsRow
				label={s.memoryCapacity}
				hint={`${s.memoryCapacityHint} ${view ? s.memoryUsed(formatTokens(used), formatTokens(resolved.capacityTokens)) : s.now(s.tokens(formatTokens(resolved.capacityTokens)))}`}
				testid="memory-row-capacity"
			>
				<CommitInput
					type="number"
					value={String(memory?.capacityTokens ?? "")}
					placeholder={String(resolved.capacityTokens)}
					ariaLabel={s.memoryCapacity}
					testid="input-memory-capacity"
					onCommit={(v) => {
						if (v === "") return onSectionChange({ ...memory, capacityTokens: undefined });
						const n = Number(v);
						if (!Number.isFinite(n) || n <= 0) return false;
						return onSectionChange({ ...memory, capacityTokens: Math.max(MEMORY_CAPACITY_TOKENS_FLOOR, Math.round(n)) });
					}}
				/>
			</SettingsRow>
			<RoleModelRow
				role="memoryWorker"
				label={s.memoryWorker}
				hint={s.memoryWorkerHint}
				footer={s.memoryWorkerFooter}
				agent={agent}
				onSectionChange={onAgentChange}
			/>
			<RoleModelRow
				role="memoryManager"
				label={s.memoryManager}
				hint={s.memoryManagerHint}
				footer={s.memoryManagerFooter}
				agent={agent}
				onSectionChange={onAgentChange}
			/>
			</SettingsCard>
			</SettingsAdvanced>
			{quickCheck.dialog}
		</>
	);
}

/** Which project's topics the page shows: a dropdown of the projects. Picking
 *  one changes this page only, never the app's current project. */
function MemoryProjectPicker({ projects, value, onPick }: {
	projects: readonly ProjectSummary[];
	value: string;
	onPick: (id: string) => void;
}) {
	const s = useSettingsStrings();
	const [open, setOpen] = useState(false);
	const triggerRef = useRef<HTMLButtonElement>(null);
	const interactions = useInteractionLayers();
	useEffect(() => {
		if (!open) return;
		const onPointerDown = (e: PointerEvent) => {
			if (!interactions.isElementEligible(document.querySelector<HTMLElement>('[data-testid="memory-project-menu"]'))) return;
			const target = e.target as Node;
			if (triggerRef.current?.contains(target)) return;
			if (target instanceof Element && target.closest("[data-lh-menu]")) return;
			setOpen(false);
		};
		document.addEventListener("pointerdown", onPointerDown);
		return () => document.removeEventListener("pointerdown", onPointerDown);
	}, [open, interactions]);
	const name = projects.find((p) => p.id === value)?.name ?? value;
	return (
		<>
			<SettingsMenuTrigger
				ref={triggerRef}
				value={name}
				aria-label={s.memoryTopicsProject(name)}
				aria-haspopup="menu"
				aria-expanded={open}
				data-testid="memory-project"
				onClick={() => setOpen((o) => !o)}
				className="h-7 min-w-24 max-w-56"
			/>
			{open && (
				<MenuShell
					anchorRef={triggerRef}
					testid="memory-project-menu"
					preferredSide="down"
					align="right"
					onClose={(reason) => { setOpen(false); if (reason === "escape") triggerRef.current?.focus(); return "closed"; }}
					menuClass="flex w-64 max-w-[calc(100vw-1rem)] flex-col gap-0.5 select-none rounded-xl border border-border bg-card p-2 text-xs shadow-xl"
				>
					{projects.map((p) => (
						<button
							key={p.id}
							type="button"
							role="menuitemradio"
							aria-checked={p.id === value}
							data-testid={`memory-project-option-${p.id}`}
							onClick={() => { setOpen(false); onPick(p.id); }}
							className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-card-foreground transition-colors hover:bg-accent"
						>
							<CheckIcon aria-hidden="true" className={cn("size-3 shrink-0", p.id === value ? "opacity-100" : "opacity-0")} />
							<span className="min-w-0 flex-1 truncate">{p.name}</span>
						</button>
					))}
				</MenuShell>
			)}
		</>
	);
}

/** Create a topic by hand: a name and the one-line description tutors choose by. */
function NewTopicForm({ onOps }: { onOps: (operations: MemoryOp[]) => Promise<boolean> }) {
	const [open, setOpen] = useState(false);
	const [name, setName] = useState("");
	const [description, setDescription] = useState("");
	const [busy, setBusy] = useState(false);
	const s = useSettingsStrings();
	if (!open) {
		return (
			<button type="button" data-testid="memory-topic-new" className={cn(textButton, "self-start")} onClick={() => setOpen(true)}>
				{s.memoryNewTopic}
			</button>
		);
	}
	return (
		<form
			data-testid="memory-topic-new-form"
			className="flex flex-wrap items-center gap-2"
			onSubmit={(e) => {
				e.preventDefault();
				if (busy || !name.trim() || !description.trim()) return;
				setBusy(true);
				void onOps([{ op: "create_topic", name: name.trim(), description: description.trim() }]).then((ok) => {
					setBusy(false);
					if (ok) { setName(""); setDescription(""); setOpen(false); }
				});
			}}
		>
			<input
				type="text"
				value={name}
				onChange={(e) => setName(e.target.value)}
				placeholder={s.memoryTopicName}
				aria-label={s.memoryNewTopicName}
				data-testid="memory-topic-new-name"
				className={cn(field, "w-44 flex-none")}
			/>
			<input
				type="text"
				value={description}
				onChange={(e) => setDescription(e.target.value)}
				placeholder={s.memoryTopicDescription}
				aria-label={s.memoryNewTopicDescription}
				data-testid="memory-topic-new-description"
				className={cn(field, "min-w-40 flex-1")}
			/>
			<button type="submit" data-testid="memory-topic-new-save" className={quietButton} disabled={busy || !name.trim() || !description.trim()}>{s.add}</button>
			<button type="button" className={textButton} onClick={() => setOpen(false)}>{s.cancel}</button>
		</form>
	);
}

/** One topic: a row (name, description, updated), and its entries when open. */
function TopicRow({
	summary,
	open,
	topic,
	onToggle,
	onOps,
	onNavigate,
}: {
	summary: MemoryTopicSummary;
	open: boolean;
	/** The loaded entries while open; null while they load. */
	topic: MemoryTopic | null;
	onToggle: () => void;
	onOps: (operations: MemoryOp[]) => Promise<boolean>;
	onNavigate?: () => void;
}) {
	const s = useSettingsStrings();
	const isProfile = summary.id === MEMORY_PROFILE_ID;
	const [editing, setEditing] = useState<string | null>(null);
	const [draft, setDraft] = useState("");
	const [adding, setAdding] = useState("");
	const [busy, setBusy] = useState(false);
	const [confirmDelete, setConfirmDelete] = useState(false);

	const run = async (operations: MemoryOp[], onDone?: () => void) => {
		if (busy) return;
		setBusy(true);
		const ok = await onOps(operations);
		setBusy(false);
		if (ok) onDone?.();
	};

	return (
		<div data-testid={`memory-topic-${summary.id}`}>
			<button
				type="button"
				data-testid={`memory-topic-toggle-${summary.id}`}
				aria-expanded={open}
				onClick={onToggle}
				className="lh-setting-row flex w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-left"
			>
				<ChevronRightIcon aria-hidden="true" className={cn("lh-chevron size-3.5 shrink-0 text-muted-foreground", open && "rotate-90 text-(--lh-accent)")} />
				<span className="w-44 shrink-0 truncate font-prose text-sm text-foreground">{summary.name}</span>
				<span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
					{summary.description}
					{summary.entryCount > 0 ? ` · ${summary.entryCount}` : ""}
				</span>
				<span className="shrink-0 text-xs text-muted-foreground/70">{s.memoryUpdated(timeAgo(summary.updatedAt, undefined, s.locale))}</span>
			</button>
			{open && (
				<div data-testid={`memory-topic-body-${summary.id}`} className="mb-3 ml-7 mr-4 mt-1 flex flex-col gap-2.5 border-l border-border/60 pl-3.5">
					{topic === null ? (
						<p className="text-xs text-muted-foreground">{s.memoryLoading}</p>
					) : (
						<>
							{topic.entries.length === 0 && <p className="text-xs text-muted-foreground">{s.memoryNoEntries}</p>}
							{topic.entries.map((entry) => (
								<div key={entry.id} data-testid={`memory-entry-${entry.id}`} className="flex flex-col gap-1">
									{editing === entry.id ? (
										<>
											<textarea
												value={draft}
												onChange={(e) => setDraft(e.target.value)}
												rows={2}
												aria-label={s.memoryEntryText}
												data-testid="memory-entry-edit"
												className={cn(field, "field-sizing-content resize-none")}
											/>
											<span className="flex items-center gap-3">
												<button
													type="button"
													data-testid="memory-entry-save"
													className={quietButton}
													disabled={busy || !draft.trim() || draft.trim() === entry.text}
													onClick={() => void run([{ op: "update_entry", entry: entry.id, text: draft.trim() }], () => setEditing(null))}
												>
													{s.save}
												</button>
												<button type="button" className={textButton} onClick={() => setEditing(null)}>{s.cancel}</button>
											</span>
										</>
									) : (
										<>
											<p className="font-prose text-sm text-foreground select-text">{entry.text}</p>
											<span className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground/80">
												<span>
													{entry.userEdited && entry.source.actor !== "user" ? s.memoryEditedByYou : s.memorySource[entry.source.actor]}
													{" · "}
													{timeAgo(entry.updatedAt, undefined, s.locale)}
												</span>
												{entry.source.chatId && (
													<Link href={`/chat/${entry.source.chatId}`} data-testid="memory-entry-session" onClick={onNavigate} className={textButton}>{s.memorySession}</Link>
												)}
												<button
													type="button"
													data-testid="memory-entry-edit-open"
													className={textButton}
													onClick={() => { setEditing(entry.id); setDraft(entry.text); }}
												>
													{s.edit}
												</button>
												<button
													type="button"
													data-testid="memory-entry-delete"
													className={textButton}
													disabled={busy}
													onClick={() => void run([{ op: "delete_entry", entry: entry.id }])}
												>
													{s.delete}
												</button>
											</span>
										</>
									)}
								</div>
							))}
							<form
								className="flex items-center gap-2"
								onSubmit={(e) => {
									e.preventDefault();
									if (adding.trim()) void run([{ op: "add_entry", topic: summary.id, text: adding.trim() }], () => setAdding(""));
								}}
							>
								<input
									type="text"
									value={adding}
									onChange={(e) => setAdding(e.target.value)}
									placeholder={s.memoryAddEntry}
									aria-label={s.memoryAddEntryTo(summary.name)}
									data-testid={`memory-entry-add-${summary.id}`}
									className={field}
								/>
								<button type="submit" data-testid={`memory-entry-add-save-${summary.id}`} className={quietButton} disabled={busy || !adding.trim()}>{s.add}</button>
							</form>
							{!isProfile && (
								confirmDelete ? (
									<span className="flex items-center gap-2 text-xs text-muted-foreground">
										{s.memoryDeleteTopicConfirm}
										<button
											type="button"
											data-testid="memory-topic-delete-yes"
											className={cn(quietButton, "text-error")}
											disabled={busy}
											onClick={() => void run([{ op: "delete_topic", topic: summary.id }])}
										>
											{s.memoryDeleteTopic}
										</button>
										<button type="button" className={textButton} onClick={() => setConfirmDelete(false)}>{s.cancel}</button>
									</span>
								) : (
									<button type="button" data-testid="memory-topic-delete" className={cn(textButton, "self-start")} onClick={() => setConfirmDelete(true)}>
										{s.memoryDeleteTopic}
									</button>
								)
							)}
						</>
					)}
				</div>
			)}
		</div>
	);
}
