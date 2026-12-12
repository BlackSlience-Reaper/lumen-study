import { Agent } from "@earendil-works/pi-agent-core";
import type { AgentEvent, AgentMessage, AgentTool } from "@earendil-works/pi-agent-core";
import { invalidInputResult, questionResult } from "./tool-execute.ts";
import { providerEventObserver } from "./provider-events.ts";
import {
	createAssistantMessageEventStream,
	type Api,
	type AssistantMessage,
	type Model,
	type StreamFunction,
	type Usage,
} from "@earendil-works/pi-ai";
import { CUSTOM_PROVIDER } from "../core/auth-keys.ts";
import { PATHS } from "../../config.ts";
import { APP_IDENTITY, piEngineFor, type PiEngine } from "./models.ts";
import { effectivePromptSegments, listSourceSegments, readVerifyFlowBase } from "./prompt-segments.ts";
import {
	askUserQuestionTool,
	createProberTools,
	createTeacherTools,
	type ProbeDoneContext,
	type ProberToolContext,
	type TeacherToolContext,
} from "./tools.ts";
import { practiceTools, createPracticeGate, type PracticeGate, type PracticeToolContext } from "./tools/practice.ts";
import { intakeTools, type IntakeToolContext } from "./tools/intake.ts";
import { askTools, type AskToolContext } from "./tools/ask.ts";
import { AUTO_REGISTRY_MODES, autoTools, fixedAutoTools, type AutoToolContext } from "./tools/auto.ts";
import { LOAD_SKILL_TOOL } from "../core/skills.ts";
import { activeAutoMode, AUTO_MODES, LOAD_TOOL_NAMES, type AutoMode, type AutoModeGate } from "../core/auto-mode.ts";
import type { PromptAgent } from "../core/prompt-segments.ts";
import { pluginProblemTools, isPluginProblemPoseAcknowledgment, type NativePluginProblemContribution } from "./plugin-problem-tools.ts";
import { healToolRecord, withArgumentHeal } from "./tools/heal.ts";
import { endTurnAfterToolCall, sendToUserApplies, sendToUserTool } from "./tools/send-to-user.ts";
import { makeNarrationGuard, narrationGuardApplies, SEND_TO_USER_DELIVERY_RULE } from "./narration-guard.ts";
import { PAUSE_TOOL } from "../core/segments.ts";
import { createReadTool, readTool } from "./tools/read.ts";
import { withBatchTool } from "./tools/batch.ts";
import { BATCH_TOOL } from "../core/batch.ts";
import { quizInputObject, quizInputProblems } from "../core/question-core.ts";
import { thinkingTemplateProblems } from "../core/thinking-template.ts";
import { QUESTION_TOOLS, TOGGLEABLE_TOOLS, type EnabledTools } from "../core/pending.ts";
import type { PluginAgentKind, PluginToolContext } from "../core/plugins.ts";
import { toLlmMessages, nativeInputCause, PRACTICE_PROBLEM_TOOL } from "../core/native-messages.ts";
import type { ChatGPTRequestCycle } from "./chatgpt-request-cycle.ts";
import { usageWasAdmitted } from "./subscription-request-cycle.ts";
import { PluginQuestionLedger, type NativePluginQuestionContribution } from "./plugin-question-tools.ts";

/**
 * The two teaching-side agents (docs/archive/probe-teach-split.md): the PROBER and
 * the TEACHER. Same transcript, different prompts and tool sets; the
 * chat-handler constructs ONE per request off the transcript's seam
 * (probe_done = teacher) — the STATELESS per-turn engine (docs/
 * docs/archive/pi-engine-swap.md §2): the persisted record is the source of truth, the
 * agent is rebuilt from it every POST and discarded at turn end.
 *
 * Engines are injectable so tests can pass a scripted faux engine and drive
 * deterministic lessons (see tests/chat-flow.test.ts).
 *
 * System prompts are COMPOSED per agent: system-prompt.md (the shared base:
 * agent, voice, philosophy, accuracy) + every numeric-prefix fragment in
 * that agent's directory (src/agent/prompts/prober/ or
 * src/agent/prompts/teacher/), in sorted filename order, then the shared/
 * fragments as a trailing appendix (question tools, learner files,
 * formatting) — the 2026-09-27 reorder: the agent's job and method lead,
 * the mechanics trail. Joined with `---` separators.
 *
 * ONLY numeric-prefix files load — the loader enforces the convention, so
 * non-fragment documentation (README.md, …) can live in the directories
 * without ever leaking into the model's prompt.
 */

/** Which agent's prompt directory to compose. Practice (2026-10-04)
 *  composes ONLY its own directory — see prompt-segments.ts. */
export type AgentKind = "prober" | "teacher" | "practice" | "intake" | "ask" | "auto";

/** Reserve conversation builtins even when role/mechanics/settings gates hide them.
 * New builtin names must join this catalog; actual turn tools are reserved too. */
export const CONVERSATION_TOOL_NAMES = Object.freeze([
	...QUESTION_TOOLS, ...TOGGLEABLE_TOOLS, "probe_done", "read", "ls", "find", "grep",
	"plan_init", "plan_cancel", "list_sessions", "list_propositions", "problem", "conclude", "memory_read", "memory_commit", "offer_practice", BATCH_TOOL, sendToUserTool.name, PAUSE_TOOL,
	...AUTO_MODES.map((mode) => LOAD_TOOL_NAMES[mode]), LOAD_SKILL_TOOL,
] as const);

// P2 (2026-09-19): segment discovery + override resolution live in ONE
// canonical place now — src/store/prompt-overrides.ts (listSourceSegments
// mirrors this loader's rules, shared/ included). The agent imports it for
// the static-file seam; the local fragment discovery helpers are retired.

/** Exported for tests: assert what composes into the model's prompt.
 *  Composition order: shared base → shared/ fragments (both agents, the
 *  sources-v1 seam for cross-agent doctrine) → the agent's own fragments.
 *
 *  P2 reconciliation (2026-09-19): composition is DELEGATED to the store
 *  module's effectivePromptSegments — one canonical segment-discovery
 *  rule (its listSourceSegments mirrors this loader's, now including
 *  shared/) — so per-segment OVERRIDES ride the same path: a segment
 *  whose switch is ON and whose override file exists composes the
 *  override text instead of the source. `switches` is the settings
 *  record's agent.prompts map (absent key = off), threaded per turn via
 *  AgentBuildOptions.promptSwitches; a switches-less call composes pure
 *  source (byte-identical to the pre-refactor loader — pinned in
 *  tests/prompt-overrides.test.ts). Overrides are a static-file read
 *  through config paths, not request state — the store import carries no
 *  chat/job machinery. */
export function composeInstructions(kind: AgentKind, switches?: Record<string, boolean>): string {
	const segments = effectivePromptSegments(kind, switches ?? {});
	return segments
		.map((s) => (s.enabled ? s.overrideText! : s.sourceText))
		.map((t) => t.trim())
		.filter(Boolean)
		.join("\n\n---\n\n");
}

/** THE VERIFICATION FLOW'S PROMPT (owner 2026-12-06): the intake
 *  composition with its base swapped for prompts/intake/verify/00-base.md
 *  and the formatting guide dropped (no prose reaches the learner there —
 *  only ask_profile_step screens). The intake base's override switch has
 *  no effect here; the shared fragments keep theirs. */
export function composeVerifyFlowInstructions(switches?: Record<string, boolean>): string {
	const base = readVerifyFlowBase();
	return effectivePromptSegments("intake", switches ?? {})
		.filter((s) => s.path !== "shared/40-formatting.md")
		.map((s) => (s.path === "intake/00-base.md" ? base : s.enabled ? s.overrideText! : s.sourceText))
		.map((t) => t.trim())
		.filter(Boolean)
		.join("\n\n---\n\n");
}

// The switch-free source composition, cached per kind (module-load once).
// With promptSwitches provided, baseAgentOptions composes FRESH per turn —
// an override file written while its switch is ON must flip the next
// turn's composition; the cache serves only the switches-less path.
const composedInstructions: Record<AgentKind, string> = {
	prober: composeInstructions("prober"),
	teacher: composeInstructions("teacher"),
	practice: composeInstructions("practice"),
	intake: composeInstructions("intake"),
	ask: composeInstructions("ask"),
	auto: composeInstructions("auto"),
};

/** The agent whose prompt each auto mode loads. */
const MODE_PROMPT_AGENT: Record<AutoMode, PromptAgent> = { probe: "prober", teach: "teacher", practice: "practice", ask: "ask" };

/** WHAT A LOAD RETURNS (auto sessions): the mode's agent composition
 *  minus every segment the auto base already composes — for probe and
 *  teach the teaching base, their own fragments and the question,
 *  confidence and todo appendix; for practice its own base and doctrine
 *  plus mental-model and todo; for ask its base. Overrides honored by the
 *  same switches; read fresh per load. */
export function composeModeInstructions(mode: AutoMode, switches?: Record<string, boolean>): string {
	const inBase = new Set(listSourceSegments("auto").map((segment) => segment.path));
	return effectivePromptSegments(MODE_PROMPT_AGENT[mode], switches ?? {})
		.filter((s) => !inBase.has(s.path))
		.map((s) => (s.enabled ? s.overrideText! : s.sourceText))
		.map((t) => t.trim())
		.filter(Boolean)
		.join("\n\n---\n\n");
}

// Money channel (wave 4): the chat-handler passes a per-turn collector;
// every model call's usage lands in the chat record's turns log
// (ChatStore.appendTurnUsage). The narrow param keeps the seam honest.
export type StepUsageCollector = (usage: Usage) => void;

/** The plugin agents that take tools: every target but the side-question helper. */
export type PluginToolAgentKind = Exclude<PluginAgentKind, "side-question">;

/** What the enabled plugins add to one agent's turn. */
export interface PluginContributionSet {
	instructions: readonly string[];
	tools: readonly AgentTool<any>[];
	questionTypes?: readonly NativePluginQuestionContribution[];
	problemTypes?: readonly NativePluginProblemContribution[];
}

/** Per-request construction options (the handler wires all of these). */
export interface AgentBuildOptions {
	/** Model + stream function — tests inject a scripted faux engine. */
	engine?: PiEngine;
	callPurpose?: { background: boolean };
	requestCycle?: ChatGPTRequestCycle;
	/** The initial transcript, as pi messages (the record IS agent state). */
	messages?: AgentMessage[];
	/** Money channel: one call per model request. */
	onUsage?: StepUsageCollector;
	/** Append-only reference updates before each already-scheduled internal
	 * model call. Does not schedule an extra call or interrupt live output. */
	contextUpdates?: (messages: readonly AgentMessage[]) => AgentMessage[];
	/** Validate the actual selected context after prepared/queued messages
	 * join, before dispatch. Throws through the SDK's normal failed-response
	 * lifecycle, never through the conversion seam. */
	validateContext?: (messages: readonly AgentMessage[]) => void;
	/** Tests may pass a bare tool registry to drive deterministic flows.
	 *  An explicit registry is NEVER toggle-filtered — the caller owns it. */
	tools?: Record<string, AgentTool<any>>;
	/** Server-owned per-turn resolver. Additive only; explicit tools test overrides
	 * bypass contributions entirely. No conversation identity means no factory call. */
	pluginContributions?: (context: PluginToolContext, reservedToolNames: readonly string[]) => PluginContributionSet;
	/** The auto session's resolver: every plugin agent's contributions at
	 *  once, since an auto session declares all of its modes' tools from its
	 *  start. An auto session without it gets no plugin contributions. */
	pluginAutoContributions?: (context: { chatId: string }, reservedToolNames: readonly string[]) => Record<PluginToolAgentKind, PluginContributionSet>;
	/** The resolved per-user tool toggles (core/pending EnabledTools — the
	 *  2026-09-19 P2 bridge: Platform's chat-handler passes
	 *  effective.agent.tools; the factories drop any tool explicitly false.
	 *  THE DEFINITIVE toggleable set is TOGGLEABLE_TOOLS (job tools only);
	 *  the filtering is generic, but writes validate against the list). */
	toolToggles?: EnabledTools;
	/** Per-segment system-prompt override SWITCHES (the settings record's
	 *  agent.prompts map, absent key = off — same keys the settings routes
	 *  and effectivePromptSegments use). Provided → the prompt composes
	 *  fresh per turn, honoring enabled overrides (switch on + file
	 *  exists); absent → the cached pure-source composition. */
	promptSwitches?: Record<string, boolean>;
	/** A whole replacement for the kind's composed instructions (the
	 *  verification flow's variant). Absent = the kind's own composition. */
	instructions?: string;
	/** Session-owned context appended to the composed prompt: the learner-
	 *  memory snapshot the session was born with. The caller passes the same
	 *  text every turn, so the system prompt stays stable for prompt caching.
	 *  Absent = nothing appended. */
	sessionContext?: string;
	/** Native conversation identity: the existing persisted chat id, reused
	 * across reconstructed prober, teacher, and practice Agents.
	 * Debug: when set AND LH_PROVIDER_EVENTS=1, raw provider stream events
	 *  (pre-normalization) append to data/debug/provider-events/
	 *  <chatId>.jsonl via providerEventObserver — the GLM-truncation /
	 *  DeepSeek-id incident layer. Absent or env-off → no observer. */
	chatId?: string;
}

/**
 * The turn's question-stop rule (docs/archive/pi-engine-swap.md §2; Wave A
 * 2026-09-26, owner Option A): a question tool call (quiz /
 * ask_user_question) that RESOLVED — its synthetic "question posed" result
 * is not an error — ends the run: the learner's answer arrives as the next
 * POST. A call that FAILED authoring validation (error result) must NOT
 * stop the run — the model retries within the same turn, exactly the old
 * InvalidToolInputError semantics.
 *
 * Question results also carry terminate: true (tool-execute's
 * questionResult), so single-question batches stop natively at the pi
 * loop's own batch check; this finishTurn hook (0.87.1 rename of
 * shouldStopAfterTurn) is the
 * belt-and-suspenders HALF for the mixed batch (a question + other calls
 * in one message) that terminate-only semantics would let run on — the
 * learner cannot answer while a turn is in flight (per-chat 409), so a
 * cleanly-posed question MUST always end the turn. Practice's problem pose
 * has the same wait-for-the-learner contract, including mixed output/problem
 * batches; failed poses must still retry. Prober's `probe_done` has the same
 * clean-stop contract: once `probe_done` concludes cleanly (`!isError` and
 * `details.ok !== false`), the turn ends immediately so the queued handoff
 * steer wakes the teacher without a redundant closing turn. A batch with
 * only refused or errored `probe_done` calls can still retry; any matching
 * clean result has already concluded the probe. maxTurns is gone
 * (owner ruling 2026-09-25: no maximum-agent-turns net on the teaching
 * turn).
 */
function makeQuestionStopper(kind: AgentKind) {
	return (context: {
		message: { content: Array<{ type: string; id?: string; name?: string }> };
		toolResults: Array<{ toolCallId: string; isError?: boolean; details?: unknown }>;
	}): boolean => {
		const questionCalled = new Set<string>();
		const probeDoneCalled = new Set<string>();
		for (const c of context.message.content) {
			if (c.type !== "toolCall" || c.name === undefined || c.id === undefined) continue;
			if ((QUESTION_TOOLS as readonly string[]).includes(c.name) || ((kind === "practice" || kind === "auto") && c.name === PRACTICE_PROBLEM_TOOL)) {
				questionCalled.add(c.id);
			} else if ((kind === "prober" || kind === "auto") && c.name === "probe_done") {
				probeDoneCalled.add(c.id);
			}
		}
		if (questionCalled.size === 0 && probeDoneCalled.size === 0) return false;
		const resultsById = new Map(context.toolResults.map((result) => [result.toolCallId, result]));
		const allQuestionsClean = questionCalled.size > 0 && [...questionCalled].every((id) => {
			const result = resultsById.get(id);
			return result !== undefined && !result.isError;
		});
		const anyProbeDoneClean = [...probeDoneCalled].some((id) => {
			const result = resultsById.get(id);
			return result !== undefined && !result.isError && (result.details as { ok?: unknown } | null | undefined)?.ok !== false;
		});
		return allQuestionsClean || anyProbeDoneClean;
	};
}

function isEmptyLengthResponse(message: AssistantMessage): boolean {
	if (message.stopReason !== "length") return false;
	return !message.content.some(
		(block) =>
			block.type === "toolCall" ||
			(block.type === "text" && block.text.trim().length > 0),
	);
}

function emptyLengthErrorMessage(model: Model<Api>): string {
	// The engine's model metadata is not necessarily the limit used by the
	// provider for this call (custom endpoint pins can change mid-run).
	const customGuidance = model.provider === CUSTOM_PROVIDER.id
		? " Check the model's maximum output in Settings → AI providers → API keys → Custom endpoint."
		: "";
	return `The model hit an output limit before this response produced a reply. Lower the thinking level if supported.${customGuidance} If Retry isn't available, send a new message to continue.`;
}

function normalizeEmptyLengthResponse(message: AssistantMessage, model: Model<Api>): AssistantMessage {
	if (!isEmptyLengthResponse(message)) return message;
	return {
		...message,
		stopReason: "error",
		errorMessage: emptyLengthErrorMessage(model),
	};
}

/**
 * Guard foreground turns against silent empty length-truncated responses
 * (issue #642): when a model spends its entire output budget on thinking
 * (or emits no visible text and no tool calls) and stops with `length`,
 * surface it as a retryable provider error instead of ending the turn
 * silently. Partial visible text and truncated tool calls pass through
 * untouched (pi-agent-core handles truncated tool calls via error results).
 */
function guardEmptyLengthStream(streamFn: StreamFunction): StreamFunction {
	return (model, context, options) => {
		const source = streamFn(model, context, options);
		const output = createAssistantMessageEventStream();
		void (async () => {
			let terminal = false;
			try {
				for await (const event of source) {
					if (event.type === "done") {
						terminal = true;
						const normalized = normalizeEmptyLengthResponse(event.message, model);
						output.push(
							normalized === event.message
								? event
								: { type: "error", reason: "error", error: normalized },
						);
					} else {
						if (event.type === "error") terminal = true;
						output.push(event);
					}
				}
				if (!terminal) {
					const final = await source.result();
					output.end(normalizeEmptyLengthResponse(final, model));
					return;
				}
			} catch (err) {
				if (!terminal) {
					const reason = options?.signal?.aborted ? "aborted" : "error";
					output.push({
						type: "error",
						reason,
						error: {
							role: "assistant",
							api: model.api,
							provider: model.provider,
							model: model.id,
							content: [],
							usage: {
								input: 0,
								output: 0,
								cacheRead: 0,
								cacheWrite: 0,
								totalTokens: 0,
								cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
							},
							stopReason: reason,
							errorMessage: err instanceof Error ? err.message : String(err),
							timestamp: Date.now(),
						},
					});
				}
			} finally {
				output.end();
			}
		})();
		return output;
	};
}

/** An auto agent's mode runtime: the turn's mode gate, the builtin
 *  registry for each mode (null = the auto base), and the plugin
 *  instructions for each mode, which baseAgentOptions fills and the load
 *  tools return with the mode's own. The agent declares every mode's tools
 *  from the start (fixedAutoTools); the gate says which ones work. */
interface AutoRuntime {
	gate: AutoModeGate;
	toolsFor: (mode: AutoMode | null) => AgentTool<any, any>[];
	pluginInstructions: Partial<Record<AutoMode, readonly string[]>>;
}

/** The plugin agent behind each auto mode. The "auto" target is the whole
 *  auto session (autoRegistry). */
const AUTO_PLUGIN_AGENT: Readonly<Record<AutoMode, PluginToolAgentKind>> = { probe: "prober", teach: "teacher", practice: "practice", ask: "ask" };

/** The plugin agent a non-auto session's turn extends. Intake is never a
 *  plugin target: it is about the learner, not a lesson to extend. Auto
 *  sessions take every agent's at once (autoRegistry). */
function pluginAgentOf(kind: AgentKind): PluginToolAgentKind | null {
	return kind === "intake" || kind === "auto" ? null : kind;
}

interface AgentRegistry {
	tools: AgentTool<any, any>[];
	/** Plugin instructions that join the system prompt. */
	instructions: readonly string[];
	questionLedger?: PluginQuestionLedger;
	pluginAgent: PluginToolAgentKind | null;
}

/** A non-auto agent's registry: its builtins plus its plugin agent's
 *  contributions (pluginAgentOf). */
function agentRegistry(kind: AgentKind, opts: AgentBuildOptions, builtinTools: AgentTool<any, any>[],
	practice: { gate: PracticeGate; graphNodes: PracticeToolContext["graphNodes"] } | undefined, nodeExists?: (nodeId: string) => boolean): AgentRegistry {
	const pluginAgent = pluginAgentOf(kind);
	const contributions = pluginAgent && opts.tools === undefined && opts.chatId && opts.pluginContributions
		? opts.pluginContributions({ chatId: opts.chatId, agent: pluginAgent }, [...CONVERSATION_TOOL_NAMES, ...builtinTools.map(tool => tool.name)])
		: undefined;
	const questionLedger = contributions?.questionTypes?.length && opts.chatId
		? new PluginQuestionLedger(contributions.questionTypes, opts.chatId, nodeExists) : undefined;
	const problemTools = pluginAgent === "practice" && practice && opts.chatId
		? pluginProblemTools(contributions?.problemTypes ?? [], opts.chatId, practice.gate, practice.graphNodes) : [];
	const extraTools = contributions ? [...contributions.tools, ...(questionLedger?.tools ?? []), ...problemTools] : [];
	return { tools: [...builtinTools, ...extraTools], instructions: contributions?.instructions ?? [], questionLedger, pluginAgent };
}

/** THE FIXED AUTO REGISTRY: every mode's builtins and every plugin agent's
 *  tools, declared from the session's start and gated by the loaded mode
 *  (fixedAutoTools). The "auto" target is the whole session: its
 *  instructions join the system prompt and its tools work in every mode. A
 *  mode's plugin instructions go to its load result, less any text the
 *  system prompt already carries. */
function autoRegistry(auto: AutoRuntime, opts: AgentBuildOptions, bindRead: (list: readonly AgentTool<any, any>[]) => AgentTool<any, any>[],
	withSharedTools: (list: AgentTool<any, any>[]) => AgentTool<any, any>[],
	practice: { gate: PracticeGate; graphNodes: PracticeToolContext["graphNodes"] } | undefined, nodeExists?: (nodeId: string) => boolean): AgentRegistry {
	const registries = new Map(AUTO_REGISTRY_MODES.map((mode) => [mode, bindRead(auto.toolsFor(mode))]));
	const builtinNames = new Set([...registries.values()].flat().map((tool) => tool.name));
	const plugins = opts.chatId && opts.pluginAutoContributions
		? opts.pluginAutoContributions({ chatId: opts.chatId }, [...CONVERSATION_TOOL_NAMES, ...builtinNames, BATCH_TOOL, sendToUserTool.name])
		: undefined;
	if (!plugins) return { tools: withSharedTools(fixedAutoTools(registries, auto.gate)), instructions: [], pluginAgent: null };
	const questionTypes = Object.values(plugins).flatMap((set) => set.questionTypes ?? []);
	const questionLedger = questionTypes.length && opts.chatId ? new PluginQuestionLedger(questionTypes, opts.chatId, nodeExists) : undefined;
	const questionTools = (set: PluginContributionSet) => (set.questionTypes ?? []).map((type) =>
		questionLedger!.tools.find((tool) => tool.name === type.definition[type.variant]!.toolName)!);
	const problemTools = practice && opts.chatId
		? pluginProblemTools(plugins.practice.problemTypes ?? [], opts.chatId, practice.gate, practice.graphNodes) : [];
	const sessionInstructions = plugins.auto.instructions;
	registries.set(null, [...registries.get(null)!, ...plugins.auto.tools, ...questionTools(plugins.auto)]);
	for (const mode of AUTO_MODES) {
		const set = plugins[AUTO_PLUGIN_AGENT[mode]];
		auto.pluginInstructions[mode] = set.instructions.filter((text) => !sessionInstructions.includes(text));
		registries.set(mode, [...registries.get(mode)!, ...set.tools, ...questionTools(set), ...(mode === "practice" ? problemTools : [])]);
	}
	return { tools: withSharedTools(fixedAutoTools(registries, auto.gate)), instructions: sessionInstructions, questionLedger, pluginAgent: null };
}

function baseAgentOptions(kind: AgentKind, opts: AgentBuildOptions, tools: AgentTool<any, any>[], nodeExists?: (nodeId: string) => boolean,
	practice?: { gate: PracticeGate; graphNodes: PracticeToolContext["graphNodes"] }, auto?: AutoRuntime) {
	// Practice never reaches the role fallback (the handler ALWAYS injects
	// the session's conversation engine — practice rides the same
	// conversation-spec resolution as teaching); the cast keeps AgentKind
	// ("practice" is not a ModelRole) honest about that.
	const engine = opts.engine ?? piEngineFor(kind as "prober" | "teacher");
	const stopper = makeQuestionStopper(kind);
	const narrationGuard = narrationGuardApplies(kind, engine.model, opts.tools !== undefined);
	const narrationHooks = narrationGuard ? makeNarrationGuard() : undefined;
	const composedPrompt = opts.instructions
		?? (opts.promptSwitches ? composeInstructions(kind, opts.promptSwitches) : composedInstructions[kind]!);
	const guardedPrompt = narrationGuard ? `${composedPrompt}\n\n---\n\n${SEND_TO_USER_DELIVERY_RULE}` : composedPrompt;
	const builtinPrompt = opts.sessionContext ? `${guardedPrompt}\n\n---\n\n${opts.sessionContext}` : guardedPrompt;
	// Bind native read and preserve the kind/model-aware Claude output gate
	// before resolving additive plugins. Explicit registries remain caller-owned.
	// `batch` is built over the bound tools, so a batched read is this model's read.
	const bindRead = (list: readonly AgentTool<any, any>[]) => list.map((tool) => tool.name === "read" && tool.execute === readTool.execute
		? { ...tool, execute: createReadTool(engine.model).execute as AgentTool<any>["execute"] }
		: tool);
	const sendToUser = sendToUserApplies(kind, engine.model, opts.tools !== undefined) ? [withArgumentHeal(sendToUserTool)] : [];
	const withSharedTools = (list: AgentTool<any, any>[]) => [...(opts.tools === undefined ? withBatchTool(list) : list), ...sendToUser];
	const { tools: initialTools, instructions: pluginInstructions, questionLedger, pluginAgent } = auto
		? autoRegistry(auto, opts, bindRead, withSharedTools, practice, nodeExists)
		: agentRegistry(kind, opts, withSharedTools(bindRead(tools)), practice, nodeExists);
	// Never replace the builtin prompt or tools, or mutate an already-running Agent.
	// An auto session's mode instructions ride its load results instead.
	const systemPrompt = pluginInstructions.length
		? [builtinPrompt, ...pluginInstructions].join("\n\n---\n\n")
		: builtinPrompt;
	// Debug recorder (owner, 2026-10-04): raw provider events when
	// LH_PROVIDER_EVENTS=1 and the caller handed a chatId; undefined is
	// the normal no-observer path (tests, env-off).
	const providerEvents = opts.chatId ? providerEventObserver(opts.chatId, kind) : undefined;
	const seenInputs = new Set((opts.messages ?? []).map((m) => (m as { id?: string }).id).filter(Boolean));
	const agent = new Agent({
		identity: APP_IDENTITY,
		sessionId: opts.chatId,
		initialState: {
			systemPrompt,
			model: engine.model,
			thinkingLevel: engine.level,
			tools: initialTools,
			messages: opts.messages ?? [],
		},
		streamFn: guardEmptyLengthStream(engine.streamFn),
		...(providerEvents ? { onProviderStreamEvent: providerEvents } : {}),
		// Both policies share the SDK hook: preserve delivered-prose tracking
		// and exact plugin occurrence binding rather than overwriting either.
		...(questionLedger || narrationHooks ? {
			...narrationHooks,
			beforeToolCall: async (context: import("@earendil-works/pi-agent-core").BeforeToolCallContext) => {
				const guarded = await narrationHooks?.beforeToolCall?.(context);
				if (guarded?.block) return guarded;
				questionLedger?.validatedCall(context);
				return undefined;
			},
		} : {}),
		// A final send_to_user (end_turn) ends the turn natively: its batch
		// siblings terminate too, after the narration guard's own tracking.
		afterToolCall: async (context: import("@earendil-works/pi-agent-core").AfterToolCallContext) => {
			const guarded = await narrationHooks?.afterToolCall?.(context);
			const endTurn = endTurnAfterToolCall(context);
			return guarded || endTurn ? { ...guarded, ...endTurn } : undefined;
		},
		// 0.87.1: shouldStopAfterTurn → finishTurn. Same call point (after
		// tool results attach, before turn_end) and `{ action: "end" }` still
		// exits BEFORE the steering poll — the parked-marker stranding our
		// Wave C registerLiveAgent-before-runPiTurn design depends on.
		// undefined preserves normal scheduling (the old boolean false).
		finishTurn: (turn) => (turn.toolResults.some(result => questionLedger?.isAcknowledgment(result) || ((pluginAgent === "practice" || kind === "auto") && isPluginProblemPoseAcknowledgment(result))) || stopper(turn) ? { action: "end" } : undefined),
		// Wave C (2026-09-26, owner correction same day): markers handed to a
		// live run drain from pi's STEERING queue — the lesson loop is one
		// continuous teach→quiz→teach run, so delivery must inject at turn
		// boundaries INSIDE the run, not wait for it to stop (follow-ups).
		// "all" joins every handed marker at one boundary, matching the idle
		// wake's carry-everything semantics (the default "one-at-a-time"
		// would spend one teacher turn per marker).
		steeringMode: "all",
		// Wave B (owner-approved 2026-09-26): the model-facing conversion is
		// THE app seam — markers flatten to their canonical user text
		// (HANDOFF_TEXT / steer text, all single-sourced),
		// UI-only markers (plan-block) drop, the app's id fields strip, and
		// an abort's dangling question call gets its INTERRUPTED result. It
		// must never throw (pi's convertToLlm contract).
		convertToLlm: toLlmMessages,
		...(opts.contextUpdates ? { prepareNextTurnWithContext: ({ context }: { context: { messages: AgentMessage[] } }) => {
			const messages = opts.contextUpdates!(context.messages);
			return messages.length ? { messages } : undefined;
		} } : {}),
		prepareRequest: (request) => {
			if (opts.callPurpose) {
				let learner = false, automatic = false;
				const messages = request.context.messages;
				for (const message of messages) {
					const id = (message as { id?: string }).id;
					const cause = nativeInputCause(message, messages.slice(0, messages.indexOf(message)));
					if (cause === "neutral") continue;
					if (id && seenInputs.has(id)) continue;
					if (id) seenInputs.add(id);
					if (cause === "learner" && id) learner = true;
					else automatic = true; // missing/unrecognized identity never grants foreground
				}
				if (automatic) opts.callPurpose.background = true;
				else if (learner) opts.callPurpose.background = false;
			}
			opts.requestCycle?.prepare(request);
			try { opts.validateContext?.(request.context.messages); }
			catch (error) {
				opts.requestCycle?.rejectLocalRequest();
				throw error;
			}
		},
	});
	questionLedger?.bind(agent);
	if (opts.onUsage) {
		agent.subscribe((event: AgentEvent) => {
			if (event.type === "message_end" && event.message.role === "assistant" && "usage" in event.message) {
				// A cancelled call is not a billed step (partial/estimated
				// usage on an aborted message is not money spent).
				if (event.message.stopReason === "aborted" || !usageWasAdmitted(event.message.usage) || (opts.requestCycle && !opts.requestCycle.acceptsUsage(event.message))) return;
				opts.onUsage!(event.message.usage);
			}
		});
	}
	return agent;
}

/**
 * The PROBER (agent A): the quizzing tool (quiz, or explain under free
 * recall — no nodeId either way) + ask + probe_done, lean on
 * probing doctrine. Its whole job is bracketing the learner's edge and
 * concluding with the assessment (probe_done) — which also queues the
 * handoff wake (see tools/probe.ts) and is the transcript seam the
 * handler keys teacher construction on.
 */
export function createProberAgent(ctx: ProberToolContext, opts: AgentBuildOptions = {}) {
	return baseAgentOptions("prober", opts, Object.values(createProberTools(ctx, opts.toolToggles)));
}

/**
 * The TEACHER (agent B): enters at planning (the probe is already
 * concluded — its assessment is in the transcript), owns plan_init and the
 * full toolset (teach questions with validated nodeId, the map, research,
 * demos).
 */
export function createTeacherAgent(
	// Optional so tests can construct a bare mock-driven agent (no storage
	// wiring): without ctx the tools fall back to the validation-free
	// question set. The handler ALWAYS passes ctx (the composition root).
	ctx?: TeacherToolContext,
	opts: AgentBuildOptions = {},
) {
	const tools = opts.tools ?? (ctx ? createTeacherTools(ctx, opts.toolToggles) : bareQuestionTools());
	return baseAgentOptions("teacher", opts, Object.values(tools), ctx
		? nodeId => ctx.chatStore.getChat(ctx.chatId)?.tree?.nodes.some(node => node.id === nodeId) ?? false
		: undefined);
}

/** The bare teach question set (tests, bare agents): quiz with the shared
 *  authoring refinement (quizInputProblems, run in execute — returns an
 *  invalidInputResult isError result the model retries on, pi 1.0
 *  convention) but NO per-session nodeId check (no record to read),
 *  plus ask. */
export function bareQuestionTools(): Record<string, AgentTool<any>> {
	// A typed const (not an inline literal): the specific AgentTool typing
	// gives execute its precise Static input; heterogeneous records take
	// AgentTool<any>, whose loose Static would smudge it to unknown.
	const quiz: AgentTool<typeof quizInputObject> = {
		name: "quiz",
		label: "quiz",
		description: "Ask the learner a graded question.",
		parameters: quizInputObject,
		executionMode: "sequential",
		execute: async (_toolCallId, input) => {
			const problems = [...quizInputProblems(input), ...thinkingTemplateProblems(input)];
			if (problems.length > 0) return invalidInputResult("quiz", problems);
			return questionResult();
		},
	};
	// healToolRecord (owner, 2026-10-09 — the whitehead generalization):
	// the bare quiz carried NO prepareArguments at all — not even the
	// options-unwrap; now it gets the full standard heal like every tool.
	return healToolRecord({
		quiz,
		ask_user_question: askUserQuestionTool,
	});
}

/**
 * The PRACTITIONER (practice sessions, owner design 2026-10-04): built
 * from turn 1 of a kind:"practice" session — no prober→teacher split,
 * no plan tools, no question tools. Its registry centres on
 * problem + conclude (tools/practice.ts), beside the rarely-needed set and
 * the shared tutor tools (tools/tutor.ts); the doctrine prompt
 * (prompts/practice/) carries the method. A successful problem pose ends
 * the run, natively for a problem-only batch and via the shared stop hook
 * for a mixed batch (including caller-injected legacy output tools).
 * Practice uses ordinary final prose, not the explicit output tool.
 */
export function createPracticeAgent(ctx: PracticeToolContext, opts: AgentBuildOptions = {}) {
	// Explicit test registries bypass all builtin construction and contributions.
	if (opts.tools !== undefined) return baseAgentOptions("practice", opts, Object.values(opts.tools));
	const gate = createPracticeGate(ctx);
	return baseAgentOptions("practice", opts, Object.values(practiceTools(ctx, gate)), undefined, { gate, graphNodes: ctx.graphNodes });
}

/**
 * The INTAKE agent (personal memory): built from turn 1 of a kind:"intake"
 * session. It reads the learner's material and earlier sessions, interviews
 * with ask_user_question, and writes the learner's memory (tools/intake.ts).
 * No prober→teacher split and no lesson tools. A verification-flow run
 * (ctx.verifyFlow) asks with ask_profile_step under the verify prompt.
 */
export function createIntakeAgent(ctx: IntakeToolContext, opts: AgentBuildOptions = {}) {
	const built = ctx.verifyFlow && opts.instructions === undefined
		? { ...opts, instructions: composeVerifyFlowInstructions(opts.promptSwitches) }
		: opts;
	if (built.tools !== undefined) return baseAgentOptions("intake", built, Object.values(built.tools));
	return baseAgentOptions("intake", built, Object.values(intakeTools(ctx)));
}

/**
 * The ASK agent (ask sessions): built from turn 1 of a kind:"ask" session.
 * It answers the learner's question directly from what they sent
 * (tools/ask.ts): no prober→teacher split, no plan, quiz or practice tools.
 */
export function createAskAgent(ctx: AskToolContext, opts: AgentBuildOptions = {}) {
	if (opts.tools !== undefined) return baseAgentOptions("ask", opts, Object.values(opts.tools));
	return baseAgentOptions("ask", opts, Object.values(askTools(ctx, opts.toolToggles)));
}

/**
 * The AUTO agent (kind "auto" sessions, core/auto-mode.ts): the auto base
 * prompt and one fixed tool list for the whole session: the general tools,
 * four load tools that each return one mode's instructions (with its
 * plugins' instructions) and unlock its tools, and every mode's own tools,
 * locked while their mode is not loaded. The turn starts on the mode the
 * transcript has loaded; the mode gate is turn-scoped like the practice
 * gate.
 */
export function createAutoAgent(ctx: AutoToolContext, opts: AgentBuildOptions = {}) {
	if (opts.tools !== undefined) return baseAgentOptions("auto", opts, Object.values(opts.tools));
	const record = ctx.teacher.chatStore.getChat(ctx.teacher.chatId);
	const gate: AutoModeGate = { mode: record ? activeAutoMode(record.messages) : null };
	const practiceGate = createPracticeGate(ctx.practice);
	const pluginInstructions: AutoRuntime["pluginInstructions"] = {};
	const instructionsFor = (mode: AutoMode) => [composeModeInstructions(mode, opts.promptSwitches), ...pluginInstructions[mode] ?? []].join("\n\n---\n\n");
	const toolsFor = (mode: AutoMode | null) => Object.values(autoTools(ctx, mode, { mode: gate, practice: practiceGate }, instructionsFor, opts.toolToggles));
	return baseAgentOptions("auto", opts, [],
		nodeId => ctx.teacher.chatStore.getChat(ctx.teacher.chatId)?.tree?.nodes.some(node => node.id === nodeId) ?? false,
		{ gate: practiceGate, graphNodes: ctx.practice.graphNodes }, { gate, toolsFor, pluginInstructions });
}

export type ProberAgent = ReturnType<typeof createProberAgent>;
export type TeacherAgent = ReturnType<typeof createTeacherAgent>;
export type PracticeAgent = ReturnType<typeof createPracticeAgent>;
export type IntakeAgent = ReturnType<typeof createIntakeAgent>;
export type AskAgent = ReturnType<typeof createAskAgent>;
export type AutoAgent = ReturnType<typeof createAutoAgent>;
export type TeachingAgent = ProberAgent | TeacherAgent | PracticeAgent | IntakeAgent | AskAgent | AutoAgent;

