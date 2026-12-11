import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { isDeepStrictEqual } from "node:util";

import {
	createAssistantMessageEventStream,
	type Api,
	type AssistantMessage,
	type AssistantMessageEventStream,
	type JsonObject,
	type Message,
	type Model,
	type SimpleStreamOptions,
	type StreamFunction,
	type Tool,
	type ToolCall,
	type ToolResultMessage,
	type TranscriptContext,
	type UserMessage,
} from "@earendil-works/pi-ai";

import { externalCliEnv } from "../../core/auth-env.ts";
import { ANTIGRAVITY_MINIMUM_VERSION } from "../../core/contracts/antigravity.ts";
import { addLiveProcess, getLiveProcess, removeLiveProcess, type LiveProcess } from "../claude-code/live-processes.ts";
import { configurationForReuse, conversationForReuse, trailingForReuse, withNotes } from "../claude-code/reuse-context.ts";
import { createToolBridge, type BridgeIdentity, type PendingToolCall, type ToolBridge } from "../claude-code/tool-bridge.ts";
import { replayLength, toClaudeInput } from "../claude-code/transcript.ts";
import { offerWorkerContinuation } from "../worker-request-admission.ts";
import { getAgyBinary } from "./binary.ts";
import { resolveAntigravityCliModelId } from "./catalog.ts";
import { inspectAgyInstallation, runAgy, type RunAgy } from "./installation.ts";

/**
 * The Antigravity CLI (`agy`) as a model engine, the way Claude Code is one
 * (docs/antigravity.md). Each request runs one headless `agy` process in an
 * empty temporary workspace that holds two files the CLI discovers itself:
 *
 *  - `.agents/agents/lumen-study.md`: a custom agent whose body is the system
 *    prompt and whose `tools: []` removes the CLI's own tools;
 *  - `.agents/mcp_config.json`: the token-protected loopback MCP bridge that
 *    exposes Lumen Study's tools, each marked eager so the model calls it
 *    directly as `mcp_lumen-study_<tool>`.
 *
 * The conversation goes in as one stream-json user message on stdin and the
 * reply comes back as stream-json steps. A tool step names the tool and its
 * parameters before the CLI sends the MCP request, and the request carries a
 * progress token ending in that step's index: a call is admitted only when the
 * two agree. The CLI runs tool calls one at a time, so every admission is a
 * single call, and the process stays alive, parked, until its result arrives.
 */

export const AGY_SERVER_NAME = "lumen-study";
export const AGY_AGENT_NAME = "lumen-study";
const AGY_TOOL_PREFIX = `mcp_${AGY_SERVER_NAME}_`;
/** The one tool the CLI keeps for a `tools: []` agent: its own task notes, with no effect outside the CLI. */
const AGY_INTERNAL_TOOLS: ReadonlySet<string> = new Set(["manage_task"]);

const PRIVATE_FILE_MODE = 0o600;
const ABORT_MESSAGE = "Request was aborted";
const START_FAILED_MESSAGE = "agy CLI failed to start";
export const AGY_NOT_FOUND_MESSAGE = "agy CLI not found";
const IMAGE_PLACEHOLDER = "[image]";
/** Before a replayed conversation (owner wording, 2026-12-07): without it the
 *  CLI's models repeat tool calls whose results the replay already shows, a
 *  question the learner answered included. */
export const AGY_REPLAY_PREFACE = "This is the conversation so far. It includes the tool calls you already made and the results they returned. Continue from where it ends, and do not repeat a tool call that already has a result.";

type RunAgyProcessOptions = { cwd: string; env: NodeJS.ProcessEnv; signal?: AbortSignal };
type AgyChild = ChildProcessWithoutNullStreams | null;
export type RunAgyProcess = (args: string[], options: RunAgyProcessOptions) => AgyChild | Promise<AgyChild>;
/** Deletes the conversation the CLI saved for one finished request. */
export type CleanAgyConversation = (conversationId: string) => void;

export class AgyLaunchError extends Error {}

/** Injectable seams keep all verification offline; production uses the installed CLI. */
export function createAgyLauncher({
	findBinary = getAgyBinary,
	run = runAgy,
	spawnProcess = spawn,
}: { findBinary?: () => string | null; run?: RunAgy; spawnProcess?: typeof spawn } = {}): RunAgyProcess {
	return async (args, options) => {
		if (options.signal?.aborted) throw new AgyLaunchError(ABORT_MESSAGE);
		const binary = findBinary();
		if (!binary) return null;
		const status = await inspectAgyInstallation(() => binary, run);
		if (status.state === "update-required") {
			throw new AgyLaunchError(`Antigravity CLI ${status.version} requires an update. Lumen Study requires at least ${status.minimumVersion}; run \`agy update\`.`);
		}
		if (status.state !== "meets-minimum") {
			throw new AgyLaunchError(`The Antigravity CLI's version could not be checked. Lumen Study requires at least ${ANTIGRAVITY_MINIMUM_VERSION}.`);
		}
		if (options.signal?.aborted) throw new AgyLaunchError(ABORT_MESSAGE);
		return spawnProcess(binary, args, { cwd: options.cwd, env: options.env, stdio: "pipe", windowsHide: true });
	};
}

/** The CLI keeps every headless conversation on disk; this request's copy is removed once it ends. */
export const cleanAgyConversation: CleanAgyConversation = (conversationId) => {
	const binary = getAgyBinary();
	if (!binary) return;
	runAgy(binary, ["conversations", "clean", "--yes", conversationId], 30_000).catch((error: unknown) => {
		console.error("agy CLI conversation cleanup failed:", error);
	});
};

export function toAgyArgs(input: { model: string; hasTools: boolean }): string[] {
	return [
		"--input-format",
		"stream-json",
		"--output-format",
		"stream-json",
		"--agent",
		AGY_AGENT_NAME,
		"--model",
		input.model,
		"--disable-slash-commands",
		// Session-only settings, never saved: headless mode cannot prompt, so the
		// bridge's own tools are the one thing pre-approved.
		...(input.hasTools ? ["--settings", JSON.stringify({ permissions: { allow: [`mcp(${AGY_SERVER_NAME}/*)`] } })] : []),
	];
}

export function toAgyAgentFile(systemPrompt: string): string {
	return `---\nname: ${AGY_AGENT_NAME}\ndescription: Lumen Study session agent.\ntools: []\nmainAgent: true\nsubagent: false\n---\n\n${systemPrompt}\n`;
}

/** Every tool eager (called directly, not through the CLI's lazy `call_mcp_tool`),
 *  and no CLI-side timeout: a question tool waits for the learner. */
export function toAgyMcpConfig(endpoint: ToolBridge["endpoint"], tools: readonly Tool[]): string {
	return JSON.stringify({ mcpServers: { [AGY_SERVER_NAME]: {
		serverUrl: endpoint.url,
		headers: { Authorization: endpoint.authorization },
		tools: Object.fromEntries(tools.map((tool) => [tool.name, { eager: true }])),
		timeoutSeconds: -1,
	} } });
}

/** One stream-json user message: the first message as it is, or a prefaced replay
 *  of the conversation. Headless input takes text blocks only. */
export function toAgyStdinLine(messages: Message[]): string {
	const content = toClaudeInput(messages).userContent.map((block) => ({ type: "text", text: block.type === "text" ? block.text : IMAGE_PLACEHOLDER }));
	if (replayLength(messages) > 1) content.unshift({ type: "text", text: `${AGY_REPLAY_PREFACE}\n\n` });
	return JSON.stringify({ event: "user", message: { role: "user", content } });
}

type AgyUsage = { input: number; output: number; cacheRead: number };
export type AgyEvent =
	| { type: "init"; conversationId: string | undefined }
	| { type: "text"; step: number; delta: string; done: boolean; usage: AgyUsage | undefined }
	| { type: "tool"; step: number; state: string; name: string; parameters: JsonObject }
	| { type: "result"; ok: boolean; error: string };

function record(value: unknown): Record<string, unknown> | undefined {
	return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function tokens(value: unknown): number {
	return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

/** The stream-json events the adapter acts on; every other line is null. */
export function parseAgyLine(line: string): AgyEvent | null {
	const raw = record(JSON.parse(line));
	if (!raw) return null;
	if (raw.event === "init") return { type: "init", conversationId: typeof raw.conversation_id === "string" ? raw.conversation_id : undefined };
	if (raw.event === "result") {
		const result = record(raw.result) ?? {};
		const denied = Array.isArray(result.denied_actions) && result.denied_actions.length > 0;
		const ok = result.status === "SUCCESS" && !denied;
		const error = typeof result.error === "string" && result.error.trim() ? result.error.trim()
			: denied ? "agy CLI denied a tool call it could not ask permission for"
			: `agy CLI finished with status ${typeof result.status === "string" ? result.status : "unknown"}`;
		return { type: "result", ok, error };
	}
	if (raw.event !== "step_update") return null;
	const step = record(raw.step_update);
	if (!step || typeof step.step_index !== "number" || !Number.isSafeInteger(step.step_index) || typeof step.state !== "string") return null;
	if (step.step_type === "agent_response") {
		const usage = record(step.usage);
		return {
			type: "text", step: step.step_index, delta: typeof step.text_delta === "string" ? step.text_delta : "", done: step.state === "DONE",
			usage: usage ? { input: tokens(usage.input_tokens), output: tokens(usage.output_tokens), cacheRead: tokens(usage.cache_read_tokens) } : undefined,
		};
	}
	if (step.step_type === "tool") {
		const info = record(step.tool_info);
		const name = typeof step.tool_name === "string" ? step.tool_name : typeof info?.name === "string" ? info.name : "";
		return { type: "tool", step: step.step_index, state: step.state, name, parameters: (record(info?.parameters) ?? {}) as JsonObject };
	}
	return null;
}

/** `<uuid>:<step index>`: unique per call, and its tail names the stream's tool step. */
const PROGRESS_TOKEN = /^([0-9a-f]{8}-[0-9a-f-]{27}):(\d{1,9})$/i;
const AGY_IDENTITY: BridgeIdentity = {
	callId: (meta) => typeof meta?.progressToken === "string" && PROGRESS_TOKEN.test(meta.progressToken) ? meta.progressToken : undefined,
	identityError: "agy CLI compatibility error: MCP calls must include a unique step progress token",
	undeclaredError: "agy CLI requested an undeclared harness tool",
};

function stepOf(token: string): number { return Number(PROGRESS_TOKEN.exec(token)![2]); }
/** The id Pi and the saved transcript know the call by. */
function toolCallIdOf(token: string): string {
	const [, uuid, step] = PROGRESS_TOKEN.exec(token)!;
	return `agy_${uuid!.replace(/-/g, "").slice(0, 16)}_${step}`;
}

function createOutput(model: Model<Api>): AssistantMessage {
	return {
		role: "assistant",
		content: [],
		api: model.api,
		provider: model.provider,
		model: model.id,
		usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
		stopReason: "pending",
		timestamp: Date.now(),
	};
}

/** One Pi response: the text and usage of the steps between two tool admissions. */
class AgyTurn {
	private readonly output: AssistantMessage;
	private openText: { step: number; contentIndex: number } | undefined;
	private started = false;
	finished = false;

	constructor(private readonly stream: AssistantMessageEventStream, model: Model<Api>) {
		this.output = createOutput(model);
	}

	getMessage(): AssistantMessage { return this.output; }

	text(step: number, delta: string, done: boolean, usage: AgyUsage | undefined): void {
		if (this.finished) return;
		// The CLI ends every response step with a newline of its own.
		const text = done && delta.endsWith("\n") ? delta.slice(0, -1) : delta;
		if (text) {
			if (this.openText && this.openText.step !== step) this.closeText();
			if (!this.openText) {
				this.start();
				this.openText = { step, contentIndex: this.output.content.length };
				this.output.content.push({ type: "text", text: "" });
				this.stream.push({ type: "text_start", contentIndex: this.openText.contentIndex, partial: this.output });
			}
			const block = this.output.content[this.openText.contentIndex]!;
			if (block.type === "text") block.text += text;
			this.stream.push({ type: "text_delta", contentIndex: this.openText.contentIndex, delta: text, partial: this.output });
		}
		if (!done) return;
		if (this.openText?.step === step) this.closeText();
		if (usage) {
			this.start();
			this.output.usage.input += usage.input;
			this.output.usage.output += usage.output;
			this.output.usage.cacheRead += usage.cacheRead;
			this.output.usage.totalTokens = this.output.usage.input + this.output.usage.output + this.output.usage.cacheRead;
		}
	}

	admit(calls: ToolCall[]): void {
		if (this.finished) return;
		this.start();
		this.closeText();
		for (const call of calls) {
			const contentIndex = this.output.content.length;
			this.output.content.push(call);
			this.stream.push({ type: "toolcall_start", contentIndex, partial: this.output });
			this.stream.push({ type: "toolcall_end", contentIndex, toolCall: call, partial: this.output });
		}
		this.output.stopReason = "toolUse";
		this.finished = true;
		this.stream.push({ type: "done", reason: "toolUse", message: this.output });
		this.stream.end();
	}

	complete(): void {
		if (this.finished) return;
		this.start();
		this.closeText();
		this.output.stopReason = "stop";
		this.finished = true;
		this.stream.push({ type: "done", reason: "stop", message: this.output });
		this.stream.end();
	}

	fail(message: string, reason: "aborted" | "error"): void {
		if (this.finished) return;
		this.finished = true;
		this.output.stopReason = reason;
		this.output.errorMessage = message;
		this.stream.push({ type: "error", reason, error: this.output });
		this.stream.end();
	}

	private start(): void {
		if (this.started) return;
		this.started = true;
		this.stream.push({ type: "start", partial: this.output });
	}

	private closeText(): void {
		if (!this.openText) return;
		const { contentIndex } = this.openText;
		this.openText = undefined;
		const block = this.output.content[contentIndex]!;
		this.stream.push({ type: "text_end", contentIndex, content: block.type === "text" ? block.text : "", partial: this.output });
	}
}

type TurnFiles = { cwd: string };

async function createTurnFiles(systemPrompt: string, mcpConfig: string | undefined): Promise<TurnFiles> {
	const cwd = await mkdtemp(join(tmpdir(), "antigravity-cwd-"));
	try {
		await mkdir(join(cwd, ".agents", "agents"), { recursive: true });
		await writeFile(join(cwd, ".agents", "agents", `${AGY_AGENT_NAME}.md`), toAgyAgentFile(systemPrompt), { mode: PRIVATE_FILE_MODE });
		if (mcpConfig) await writeFile(join(cwd, ".agents", "mcp_config.json"), mcpConfig, { mode: PRIVATE_FILE_MODE });
		return { cwd };
	} catch (error) {
		await rm(cwd, { recursive: true, force: true });
		throw error;
	}
}

async function removeTurnResources(bridge: ToolBridge, files: TurnFiles): Promise<void> {
	await Promise.all([bridge.close(), rm(files.cwd, { recursive: true, force: true })]);
}

type Admitted = { pending: PendingToolCall; callId: string };

class AgyProcess implements LiveProcess {
	toolCallIds: string[] = [];
	private stderr = "";
	private closed = false;
	private stopping = false;
	private killTimer: NodeJS.Timeout | undefined;
	private signal: AbortSignal | undefined;
	private workerOwner: AbortSignal | undefined;
	private conversationId: string | undefined;
	/** Harness tool steps the stream has announced, by step index. */
	private readonly intents = new Map<number, { name: string; arguments: JsonObject }>();
	/** Steps whose MCP request was admitted: their later step states are the tool's own outcome. */
	private readonly admittedSteps = new Set<number>();
	private admitted: Admitted[] = [];

	constructor(
		private readonly child: ChildProcessWithoutNullStreams,
		private readonly bridge: ToolBridge,
		private readonly files: TurnFiles,
		private turn: AgyTurn,
		readonly owner: symbol,
		readonly sessionId: string | undefined,
		private readonly configuration: unknown,
		private conversation: unknown[],
		private readonly cleanConversation: CleanAgyConversation,
	) {}

	start(stdinLine: string, signal: AbortSignal | undefined): void {
		this.child.once("close", (code: number | null) => this.handleClose(`agy CLI exited with code ${code}`));
		this.child.once("error", (error) => {
			console.error("agy CLI process failed:", error);
			this.turn.fail(START_FAILED_MESSAGE, "error");
			this.handleClose(START_FAILED_MESSAGE);
		});
		this.child.stderr.setEncoding("utf8");
		this.child.stderr.on("data", (chunk: string) => { this.stderr = (this.stderr + chunk).slice(-65_536); });
		this.child.stdin.on("error", (error) => console.error("agy CLI stdin closed early:", error));
		createInterface({ input: this.child.stdout }).on("line", (line) => {
			try { this.handleLine(line); }
			catch { this.fail("agy CLI emitted malformed stream output"); }
		});
		this.setSignal(signal);
		// One message, then end of input: the CLI finishes this turn and exits.
		if (!this.stopping) this.child.stdin.end(`${stdinLine}\n`);
	}

	canContinue(owner: symbol, sessionId: string | undefined, configuration: unknown, messages: Message[], results: ToolResultMessage[], notes: UserMessage[]): boolean {
		const conversation = conversationForReuse(messages);
		return !this.stopping && owner === this.owner && !!sessionId && sessionId === this.sessionId
			&& isDeepStrictEqual(configuration, this.configuration)
			&& isDeepStrictEqual(conversation.slice(0, this.conversation.length), this.conversation)
			&& conversation.length === this.conversation.length + this.admitted.length + notes.length
			&& results.length === this.admitted.length
			&& new Set(results.map((result) => result.toolCallId)).size === results.length
			&& this.admitted.every((call) => results.some((result) => result.toolCallId === call.callId && result.toolName === call.pending.name));
	}

	continueTurn(turn: AgyTurn, messages: Message[], results: ToolResultMessage[], notes: UserMessage[], signal: AbortSignal | undefined): void {
		removeLiveProcess(this);
		const admitted = this.admitted;
		this.admitted = [];
		this.toolCallIds = [];
		this.conversation = structuredClone(conversationForReuse(messages));
		this.turn = turn;
		this.workerOwner = undefined;
		this.setSignal(signal);
		if (this.stopping) return;
		admitted.forEach((call, index) => {
			const result = results.find((candidate) => candidate.toolCallId === call.callId)!;
			// The app's model-only notes (a todo reminder, side-question entries) follow the
			// results in the transcript; the waiting CLI can only receive them inside a result.
			this.bridge.resolveToolCall(call.pending, index === admitted.length - 1 ? withNotes(result, notes) : result);
		});
		this.flushAdmissions();
	}

	kill(): void {
		this.workerOwner = undefined;
		this.setSignal(undefined);
		removeLiveProcess(this);
		if (this.stopping || this.closed) return;
		this.stopping = true;
		this.child.kill();
		this.killTimer = setTimeout(() => this.child.kill("SIGKILL"), 1000);
		this.killTimer.unref();
	}

	fail(message: string): void {
		if (this.stopping || this.closed) return;
		this.turn.fail(message, "error");
		this.kill();
	}

	/** A request the CLI withdrew before admission must never become executable later. */
	cancelCall(call: PendingToolCall): void {
		this.intents.delete(stepOf(call.id));
	}

	/** Only an authenticated MCP request that matches its streamed tool step admits a side effect. */
	flushAdmissions(): void {
		if (this.stopping || this.turn.finished) return;
		const pending = this.bridge.getPendingToolCalls();
		if (pending.length === 0) return;
		const calls: ToolCall[] = [];
		for (const call of pending) {
			const intent = this.intents.get(stepOf(call.id));
			// The stream line for this step has not been read yet; it calls back here.
			if (!intent) return;
			if (intent.name !== call.name || !isDeepStrictEqual(intent.arguments, call.arguments)) {
				this.fail("agy CLI compatibility error: MCP call does not match its streamed tool step");
				return;
			}
			calls.push({ type: "toolCall", id: toolCallIdOf(call.id), name: call.name, arguments: call.arguments });
		}
		if (new Set(calls.map((call) => call.id)).size !== calls.length) {
			this.fail("agy CLI emitted an invalid tool batch");
			return;
		}
		for (const call of pending) { this.intents.delete(stepOf(call.id)); this.admittedSteps.add(stepOf(call.id)); }
		this.admitted = pending.map((call, index) => ({ pending: call, callId: calls[index]!.id }));
		this.toolCallIds = calls.map((call) => call.id);
		this.turn.admit(calls);
		this.conversation.push(...structuredClone(conversationForReuse([this.turn.getMessage()])));
		if (!this.sessionId) { this.kill(); return; } // No trusted scope: return the call, then use fresh replay.
		addLiveProcess(this);
		const parkedTurn = this.turn;
		const request = this.signal;
		offerWorkerContinuation(request, {
			message: parkedTurn.getMessage(),
			handoff: owner => {
				if (this.turn !== parkedTurn || this.signal !== request || this.stopping || this.closed) return;
				// Successful slice cleanup may still abort the request signal. The
				// parked child now belongs to the worker; continueTurn installs the
				// next request signal.
				this.workerOwner = owner;
				this.setSignal(owner);
				return () => { if (this.turn === parkedTurn && this.workerOwner === owner) this.kill(); };
			},
		});
	}

	private readonly abort = () => {
		this.turn.fail(ABORT_MESSAGE, "aborted");
		this.kill();
	};

	private setSignal(signal: AbortSignal | undefined): void {
		this.signal?.removeEventListener("abort", this.abort);
		this.signal = signal;
		signal?.addEventListener("abort", this.abort, { once: true });
		if (signal?.aborted) this.abort();
	}

	private handleLine(line: string): void {
		if (this.stopping || !line.trim()) return;
		const event = parseAgyLine(line);
		if (!event) return;
		if (event.type === "init") { this.conversationId ??= event.conversationId; return; }
		const harnessTool = event.type === "tool" && event.name.startsWith(AGY_TOOL_PREFIX);
		// A parked process is waiting for a tool result. Anything but the held
		// step's own bookkeeping means the CLI did not honor that wait.
		if (this.turn.finished) {
			if (event.type === "tool" && this.admittedSteps.has(event.step)) return;
			this.fail("agy CLI moved on while a harness tool call was waiting for its result");
			return;
		}
		switch (event.type) {
			case "text":
				this.turn.text(event.step, event.delta, event.done, event.usage);
				return;

			case "tool":
				if (!harnessTool) {
					if (!AGY_INTERNAL_TOOLS.has(event.name)) this.fail("agy CLI emitted an unsupported native tool call");
					return;
				}
				if (this.admittedSteps.has(event.step)) return;
				if (event.state === "ACTIVE") {
					this.intents.set(event.step, { name: event.name.slice(AGY_TOOL_PREFIX.length), arguments: event.parameters });
					this.flushAdmissions();
				} else {
					// Finished or failed without ever reaching the bridge (for example a denied permission).
					this.fail("agy CLI ended a harness tool call before MCP admission");
				}
				return;

			case "result":
				if (event.ok) { this.turn.complete(); this.kill(); }
				else this.fail(event.error);
				return;
		}
	}

	private handleClose(message: string): void {
		if (this.closed) return;
		this.closed = true;
		clearTimeout(this.killTimer);
		removeLiveProcess(this);
		this.setSignal(undefined);
		if (this.stderr.trim()) console.error("agy CLI stderr:", this.stderr.trim());
		this.turn.fail(message, "error");
		removeTurnResources(this.bridge, this.files).catch((error: unknown) => {
			console.error("agy CLI cleanup failed:", error);
		});
		if (this.conversationId) this.cleanConversation(this.conversationId);
	}
}

function continueLiveProcess(turn: AgyTurn, owner: symbol, sessionId: string | undefined, configuration: unknown, messages: Message[], signal: AbortSignal | undefined): boolean {
	const assistantIndex = messages.findLastIndex((message) => message.role === "assistant");
	const assistant = messages[assistantIndex];
	if (assistant?.role !== "assistant") return false;
	const ids = assistant.content.flatMap((block) => block.type === "toolCall" ? [block.id] : []);
	const process = getLiveProcess(ids, owner, sessionId);
	if (!(process instanceof AgyProcess)) return false;
	// After the results, only the app's model-only notes may follow (reuse-context.ts).
	const trailing = trailingForReuse(messages.slice(assistantIndex + 1));
	if (!trailing || !process.canContinue(owner, sessionId, configuration, messages, trailing.results, trailing.notes)) {
		process.kill();
		return false;
	}
	process.continueTurn(turn, messages, trailing.results, trailing.notes, signal);
	return true;
}

async function startProcess(
	runProcess: RunAgyProcess,
	cleanConversation: CleanAgyConversation,
	turn: AgyTurn,
	cliModel: string,
	context: TranscriptContext,
	options: SimpleStreamOptions | undefined,
	owner: symbol,
	configuration: unknown,
	env: NodeJS.ProcessEnv,
): Promise<void> {
	if (options?.signal?.aborted) { turn.fail(ABORT_MESSAGE, "aborted"); return; }
	const input = toClaudeInput(context.messages);
	let cliProcess: AgyProcess | undefined;
	const bridge = await createToolBridge(input.tools, {
		onCall: () => cliProcess?.flushAdmissions(),
		onError: (error) => cliProcess?.fail(error.message),
		onCancel: (call) => cliProcess?.cancelCall(call),
	}, AGY_IDENTITY);
	let files: TurnFiles;
	try {
		files = await createTurnFiles(input.systemPrompt, input.tools.length > 0 ? toAgyMcpConfig(bridge.endpoint, input.tools) : undefined);
	} catch (error) {
		await bridge.close();
		throw error;
	}
	if (options?.signal?.aborted) {
		turn.fail(ABORT_MESSAGE, "aborted");
		await removeTurnResources(bridge, files);
		return;
	}

	let child: AgyChild;
	try {
		child = await runProcess(toAgyArgs({ model: cliModel, hasTools: input.tools.length > 0 }), { cwd: files.cwd, env, signal: options?.signal });
	} catch (error) {
		await removeTurnResources(bridge, files);
		throw error;
	}
	if (!child) {
		turn.fail(AGY_NOT_FOUND_MESSAGE, "error");
		await removeTurnResources(bridge, files);
		return;
	}

	cliProcess = new AgyProcess(child, bridge, files, turn, owner, options?.sessionId, configuration, structuredClone(conversationForReuse(context.messages)), cleanConversation);
	cliProcess.start(toAgyStdinLine(context.messages), options?.signal);
}

export function createAntigravityStreamFunction(runProcess: RunAgyProcess, cleanConversation: CleanAgyConversation = () => {}): StreamFunction<Api, SimpleStreamOptions> {
	const owner = Symbol("antigravity stream owner");
	return (model, context, options) => {
		const stream = createAssistantMessageEventStream();
		const turn = new AgyTurn(stream, model);
		// External CLIs own their authentication: Lumen Study's saved keys are never passed.
		const env = externalCliEnv();
		// Map the grouped catalog model + chosen effort back to the CLI's real `--model` id.
		const cliModel = resolveAntigravityCliModelId(model, options?.reasoning);
		// An existing child must not retain stale authentication/routing or a different effort.
		const configuration = { request: configurationForReuse(model, context, cliModel), env };
		if (continueLiveProcess(turn, owner, options?.sessionId, configuration, context.messages, options?.signal)) return stream;

		startProcess(runProcess, cleanConversation, turn, cliModel, context, options, owner, configuration, env).catch((error: unknown) => {
			console.error("agy CLI turn failed:", error);
			turn.fail(options?.signal?.aborted ? ABORT_MESSAGE : error instanceof AgyLaunchError ? error.message : START_FAILED_MESSAGE, options?.signal?.aborted ? "aborted" : "error");
		});

		return stream;
	};
}

export const streamAntigravity = createAntigravityStreamFunction(createAgyLauncher(), cleanAgyConversation);
