/**
 * The Antigravity CLI adapter against a synthetic `agy` process: a small Node
 * script that reads the workspace files the adapter wrote, prints scripted
 * stream-json lines, and makes real MCP requests to the loopback bridge. It
 * covers the adapter contract (arguments, workspace files, text and usage
 * mapping, tool admission, process reuse, refusals, cancellation, cleanup),
 * not live account eligibility or model behaviour.
 */

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { pathToFileURL } from "node:url";

import type { Api, AssistantMessage, AssistantMessageEvent, Message, Model } from "@earendil-works/pi-ai";
import { normalizeContext } from "@earendil-works/pi-ai/utils/transcript";
import { Type } from "typebox";

import { toAntigravityModels } from "../src/agent/antigravity/catalog.ts";
import { agyCliEnv } from "../src/agent/antigravity/installation.ts";
import { asAgentMessages, toLlmMessages, type LhMessage } from "../src/core/native-messages.ts";
import { todoReminderText } from "../src/core/todo.ts";
import { AGY_AGENT_NAME, AGY_NOT_FOUND_MESSAGE, AGY_REPLAY_PREFACE, AGY_SERVER_NAME, createAgyLauncher, createAntigravityStreamFunction, parseAgyLine, toAgyAgentFile, toAgyArgs, toAgyStdinLine, type RunAgyProcess } from "../src/agent/antigravity/stream.ts";

const requireFromRepo = createRequire(import.meta.url);
const sdk = (specifier: string) => pathToFileURL(requireFromRepo.resolve(specifier)).href;

/** The fake CLI. Scenario steps: {emit}, {call: {step, name, arguments, token?}}, {exit}, {hold}. */
const FAKE_AGY = `
import fs from "node:fs";
import { Client } from ${JSON.stringify(sdk("@modelcontextprotocol/sdk/client/index.js"))};
import { StreamableHTTPClientTransport } from ${JSON.stringify(sdk("@modelcontextprotocol/sdk/client/streamableHttp.js"))};
const scenario = JSON.parse(fs.readFileSync(process.env.FAKE_AGY_SCENARIO, "utf8"));
const record = { args: process.argv.slice(2), cwd: process.cwd(), agent: null, mcp: null, stdin: "" };
const agentFile = ".agents/agents/${AGY_AGENT_NAME}.md";
if (fs.existsSync(agentFile)) record.agent = fs.readFileSync(agentFile, "utf8");
if (fs.existsSync(".agents/mcp_config.json")) record.mcp = JSON.parse(fs.readFileSync(".agents/mcp_config.json", "utf8"));
for await (const chunk of process.stdin) record.stdin += chunk;
fs.appendFileSync(process.env.FAKE_AGY_RECORD, JSON.stringify(record) + "\\n");
const emit = (value) => process.stdout.write(JSON.stringify(value) + "\\n");
let client;
for (const step of scenario) {
	if (step.emit) emit(step.emit);
	if (step.exit !== undefined) process.exit(step.exit);
	if (step.hold) await new Promise(() => {});
	if (step.call) {
		const server = record.mcp.mcpServers[${JSON.stringify(AGY_SERVER_NAME)}];
		if (!client) {
			client = new Client({ name: "fake-agy", version: "1.0.0" });
			await client.connect(new StreamableHTTPClientTransport(new URL(server.serverUrl), { requestInit: { headers: server.headers } }));
		}
		const token = step.call.token === undefined ? "11111111-2222-3333-4444-555555555555:" + step.call.step : step.call.token;
		try {
			const result = await client.callTool({ name: step.call.name, arguments: step.call.arguments, ...(token === null ? {} : { _meta: { progressToken: token } }) }, undefined, { timeout: 60000 });
			fs.appendFileSync(process.env.FAKE_AGY_RESULTS, JSON.stringify(result.content) + "\\n");
			emit({ event: "step_update", step_update: { step_index: step.call.step, state: "DONE", step_type: "tool", tool_name: "mcp_${AGY_SERVER_NAME}_" + step.call.name, tool_info: { name: "mcp_${AGY_SERVER_NAME}_" + step.call.name, parameters: step.call.arguments, output: result.content?.[0]?.text } } });
		} catch (error) {
			emit({ event: "note", refused: String(error?.message ?? error) });
		}
	}
}
`;

type Step = { emit?: object; call?: { step: number; name: string; arguments: object; token?: string | null }; exit?: number; hold?: true };
type RunRecord = { args: string[]; cwd: string; agent: string | null; mcp: { mcpServers: Record<string, { serverUrl: string; headers: Record<string, string>; tools: Record<string, { eager: boolean }>; timeoutSeconds: number }> } | null; stdin: string };

const init = { emit: { event: "init", conversation_id: "conv-1", init: { model: "gemini-4-neon-high", tools: [] } } };
const text = (step: number, delta: string, done = false, usage?: object): Step => ({ emit: { event: "step_update", step_update: { step_index: step, state: done ? "DONE" : "ACTIVE", step_type: "agent_response", text_delta: delta, ...(usage ? { usage } : {}) } } });
const toolStep = (step: number, name: string, parameters: object, state = "ACTIVE"): Step => ({ emit: { event: "step_update", step_update: { step_index: step, state, step_type: "tool", tool_name: name, tool_info: { name, parameters } } } });
const result = (status = "SUCCESS", extra: object = {}): Step => ({ emit: { event: "result", result: { status, response: "", ...extra } } });
const usage = (input: number, output: number, cache = 0) => ({ input_tokens: input, output_tokens: output, thinking_tokens: 0, cache_read_tokens: cache, total_tokens: input + output });
const harness = (name: string) => `mcp_${AGY_SERVER_NAME}_${name}`;

const READ_TOOL = { name: "read_file", description: "Read a file", parameters: Type.Object({ path: Type.String() }) };
const HI: Message = { role: "user", content: "hi", timestamp: 0 };

function getModel(): Model<Api> {
	return toAntigravityModels([{ id: "gemini-4-neon-high", name: "Gemini 4 Neon (High)" }])[0]!;
}

function createFake(t: TestContext, scenario: Step[]) {
	const dir = mkdtempSync(join(tmpdir(), "antigravity-test-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const script = join(dir, "fake-agy.mjs"), scenarioFile = join(dir, "scenario.json"), recordFile = join(dir, "record.jsonl"), resultsFile = join(dir, "results.jsonl");
	writeFileSync(script, FAKE_AGY);
	writeFileSync(scenarioFile, JSON.stringify(scenario));
	const cleaned: string[] = [];
	const children: ReturnType<typeof spawn>[] = [];
	const runProcess: RunAgyProcess = (args, options) => {
		const child = spawn(process.execPath, [script, ...args], { cwd: options.cwd, env: { ...options.env, FAKE_AGY_SCENARIO: scenarioFile, FAKE_AGY_RECORD: recordFile, FAKE_AGY_RESULTS: resultsFile }, stdio: "pipe" });
		children.push(child);
		return child;
	};
	t.after(() => { for (const child of children) child.kill(); });
	const records = (): RunRecord[] => existsSync(recordFile) ? readFileSync(recordFile, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line) as RunRecord) : [];
	/** The MCP result content the fake CLI received, one entry per tool call. */
	const results = (): unknown[] => existsSync(resultsFile) ? readFileSync(resultsFile, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line) as unknown) : [];
	return { stream: createAntigravityStreamFunction(runProcess, (id) => cleaned.push(id)), records, results, cleaned, children };
}

async function collect(stream: AsyncIterable<AssistantMessageEvent>): Promise<{ events: AssistantMessageEvent[]; message: AssistantMessage }> {
	const events: AssistantMessageEvent[] = [];
	for await (const event of stream) events.push(event);
	const last = events.at(-1)!;
	assert.ok(last.type === "done" || last.type === "error", "stream must end with done or error");
	return { events, message: last.type === "done" ? last.message : last.error };
}

async function until(condition: () => boolean, label: string): Promise<void> {
	for (let i = 0; i < 200; i++) { if (condition()) return; await new Promise((resolve) => setTimeout(resolve, 25)); }
	assert.fail(`timed out waiting for ${label}`);
}

test("a text reply streams as one text block, with usage, and the CLI's saved conversation is removed", async (t) => {
	const fake = createFake(t, [init, text(1, "Hel"), text(1, "lo"), text(1, "\n", true, usage(100, 7, 40)), result()]);
	const { events, message } = await collect(fake.stream(getModel(), normalizeContext({ systemPrompt: "You are a tutor.", messages: [HI], tools: [] })));
	assert.equal(message.stopReason, "stop");
	assert.deepEqual(message.content, [{ type: "text", text: "Hello" }]);
	assert.deepEqual([message.usage.input, message.usage.output, message.usage.cacheRead, message.usage.totalTokens], [100, 7, 40, 147]);
	assert.deepEqual(events.map((event) => event.type), ["start", "text_start", "text_delta", "text_delta", "text_end", "done"]);
	assert.equal(message.provider, "antigravity");
	const [run] = fake.records();
	assert.deepEqual(run!.args, ["--input-format", "stream-json", "--output-format", "stream-json", "--agent", AGY_AGENT_NAME, "--model", "gemini-4-neon-high", "--disable-slash-commands"]);
	assert.equal(run!.agent, toAgyAgentFile("You are a tutor."));
	assert.equal(run!.mcp, null, "no tools: no MCP server and no permission rule");
	assert.deepEqual(JSON.parse(run!.stdin), { event: "user", message: { role: "user", content: [{ type: "text", text: "hi" }] } });
	await until(() => fake.cleaned.length === 1 && !existsSync(run!.cwd), "cleanup");
	assert.deepEqual(fake.cleaned, ["conv-1"]);
});

test("grouped Antigravity models map chosen reasoning effort to the matching CLI --model id", async (t) => {
	const grouped = toAntigravityModels([
		{ id: "gemini-4-neon-low", name: "Gemini 4 Neon (Low)" },
		{ id: "gemini-4-neon-xhigh", name: "Gemini 4 Neon (XHigh)" },
	])[0]!;
	const fake = createFake(t, [init, text(1, "ok\n", true, usage(10, 2)), result()]);
	await collect(fake.stream(grouped, normalizeContext({ messages: [HI], tools: [] }), { reasoning: "xhigh" }));
	const [run] = fake.records();
	const modelIdx = run!.args.indexOf("--model");
	assert.equal(run!.args[modelIdx + 1], "gemini-4-neon-xhigh");
});

test("a tool call is admitted only through the bridge, and its result continues the same process", async (t) => {
	const fake = createFake(t, [
		init, text(1, "", true, usage(200, 20)), toolStep(2, harness("read_file"), { path: "a.txt" }),
		{ call: { step: 2, name: "read_file", arguments: { path: "a.txt" } } },
		text(3, "It says "), text(3, "hello.\n", true, usage(30, 5, 180)), result(),
	]);
	const messages: Message[] = [HI];
	const context = () => normalizeContext({ systemPrompt: "You are a tutor.", messages: [...messages], tools: [READ_TOOL] });
	const first = await collect(fake.stream(getModel(), context(), { sessionId: "chat-1" }));
	assert.equal(first.message.stopReason, "toolUse");
	assert.deepEqual(first.message.content, [{ type: "toolCall", id: "agy_1111111122223333_2", name: "read_file", arguments: { path: "a.txt" } }]);
	assert.equal(first.message.usage.input, 200);
	const [run] = fake.records();
	const server = run!.mcp!.mcpServers[AGY_SERVER_NAME]!;
	assert.match(server.serverUrl, /^http:\/\/127\.0\.0\.1:\d+\/mcp$/);
	assert.match(server.headers.Authorization!, /^Bearer [0-9a-f]{64}$/);
	assert.deepEqual(server.tools, { read_file: { eager: true } });
	assert.equal(server.timeoutSeconds, -1);
	assert.deepEqual(run!.args.slice(-2), ["--settings", JSON.stringify({ permissions: { allow: [`mcp(${AGY_SERVER_NAME}/*)`] } })]);

	messages.push(first.message, { role: "toolResult", toolCallId: "agy_1111111122223333_2", toolName: "read_file", content: [{ type: "text", text: "hello" }], isError: false, timestamp: 0 });
	const second = await collect(fake.stream(getModel(), context(), { sessionId: "chat-1" }));
	assert.equal(second.message.stopReason, "stop");
	assert.deepEqual(second.message.content, [{ type: "text", text: "It says hello." }]);
	assert.deepEqual([second.message.usage.input, second.message.usage.cacheRead], [30, 180]);
	assert.equal(fake.records().length, 1, "the parked process answered; no second process");
	await until(() => fake.cleaned.length === 1, "cleanup");
});

/** The todo reminder as the agent loop hands it to a provider: a model-only note (core/native-messages.ts). */
function todoReminderNote(): Message {
	const marker: LhMessage = { id: "note-1", role: "custom", customType: "todo-reminder", content: todoReminderText("start"), display: false, details: null, timestamp: 0 };
	return toLlmMessages(asAgentMessages([marker]))[0]!;
}

test("an app note after a tool result rides that result into the parked process", async (t) => {
	const fake = createFake(t, [
		init, toolStep(2, harness("read_file"), { path: "a.txt" }),
		{ call: { step: 2, name: "read_file", arguments: { path: "a.txt" } } },
		text(3, "Noted.\n", true, usage(30, 5, 180)), result(),
	]);
	const messages: Message[] = [HI];
	const context = () => normalizeContext({ messages: [...messages], tools: [READ_TOOL] });
	const first = await collect(fake.stream(getModel(), context(), { sessionId: "chat-notes" }));
	assert.equal(first.message.stopReason, "toolUse");

	messages.push(first.message, { role: "toolResult", toolCallId: "agy_1111111122223333_2", toolName: "read_file", content: [{ type: "text", text: "hello" }], isError: false, timestamp: 0 }, todoReminderNote());
	const second = await collect(fake.stream(getModel(), context(), { sessionId: "chat-notes" }));
	assert.equal(second.message.stopReason, "stop");
	assert.deepEqual(second.message.content, [{ type: "text", text: "Noted." }]);
	assert.equal(fake.records().length, 1, "the note did not start a second process");
	assert.deepEqual(fake.results(), [[{ type: "text", text: "hello" }, { type: "text", text: todoReminderText("start") }]]);
});

test("the learner's own message after a tool result still starts a fresh process that replays it", async (t) => {
	const fake = createFake(t, [init, toolStep(2, harness("read_file"), { path: "a.txt" }), { call: { step: 2, name: "read_file", arguments: { path: "a.txt" } } }, { hold: true }]);
	const first = await collect(fake.stream(getModel(), normalizeContext({ messages: [HI], tools: [READ_TOOL] }), { sessionId: "chat-steer" }));
	assert.equal(first.message.stopReason, "toolUse");
	const messages: Message[] = [HI, first.message, { role: "toolResult", toolCallId: "agy_1111111122223333_2", toolName: "read_file", content: [{ type: "text", text: "hello" }], isError: false, timestamp: 0 }, { role: "user", content: "wait, read b.txt", timestamp: 0 }];
	const second = fake.stream(getModel(), normalizeContext({ messages, tools: [READ_TOOL] }), { sessionId: "chat-steer" });
	await until(() => fake.records().length === 2, "second process");
	const content = (JSON.parse(fake.records()[1]!.stdin) as { message: { content: { text: string }[] } }).message.content;
	assert.equal(content[0]!.text, `${AGY_REPLAY_PREFACE}\n\n`);
	assert.match(content[1]!.text, /\[user\]\nwait, read b\.txt$/);
	void collect(second).catch(() => {});
});

test("without a session the call is returned and the next request replays the conversation in a fresh process", async (t) => {
	const fake = createFake(t, [init, toolStep(2, harness("read_file"), { path: "a.txt" }), { call: { step: 2, name: "read_file", arguments: { path: "a.txt" } } }, { hold: true }]);
	const first = await collect(fake.stream(getModel(), normalizeContext({ messages: [HI], tools: [READ_TOOL] })));
	assert.equal(first.message.stopReason, "toolUse");
	await until(() => fake.children[0]!.exitCode !== null || fake.children[0]!.signalCode !== null, "first process to be stopped");
	const messages: Message[] = [HI, first.message, { role: "toolResult", toolCallId: "agy_1111111122223333_2", toolName: "read_file", content: [{ type: "text", text: "hello" }], isError: false, timestamp: 0 }];
	const second = fake.stream(getModel(), normalizeContext({ messages, tools: [READ_TOOL] }));
	await until(() => fake.records().length === 2, "second process");
	const content = (JSON.parse(fake.records()[1]!.stdin) as { message: { content: { text: string }[] } }).message.content;
	assert.equal(content[0]!.text, `${AGY_REPLAY_PREFACE}\n\n`);
	assert.equal(content[1]!.text, '[user]\nhi\n\n[tool call read_file] {"path":"a.txt"}\n\n[tool result read_file]\nhello');
	void collect(second).catch(() => {});
});

test("an MCP call that differs from its streamed tool step is refused", async (t) => {
	const fake = createFake(t, [init, toolStep(2, harness("read_file"), { path: "a.txt" }), { call: { step: 2, name: "read_file", arguments: { path: "secret.txt" } } }, { hold: true }]);
	const { message } = await collect(fake.stream(getModel(), normalizeContext({ messages: [HI], tools: [READ_TOOL] }), { sessionId: "chat-2" }));
	assert.equal(message.stopReason, "error");
	assert.equal(message.errorMessage, "agy CLI compatibility error: MCP call does not match its streamed tool step");
	assert.deepEqual(message.content, []);
});

test("an MCP call without a step progress token never reaches a tool", async (t) => {
	const fake = createFake(t, [init, toolStep(2, harness("read_file"), { path: "a.txt" }), { call: { step: 2, name: "read_file", arguments: { path: "a.txt" }, token: null } }, { hold: true }]);
	const { message } = await collect(fake.stream(getModel(), normalizeContext({ messages: [HI], tools: [READ_TOOL] }), { sessionId: "chat-3" }));
	assert.equal(message.stopReason, "error");
	assert.match(message.errorMessage!, /agy CLI compatibility error: MCP calls must include a unique step progress token$/);
	assert.deepEqual(message.content, []);
});

test("a native CLI tool call fails the turn; the CLI's own task notes are ignored", async (t) => {
	const native = createFake(t, [init, toolStep(2, "run_command", { command: "dir" }), { hold: true }]);
	const refused = await collect(native.stream(getModel(), normalizeContext({ messages: [HI], tools: [] })));
	assert.equal(refused.message.errorMessage, "agy CLI emitted an unsupported native tool call");

	const notes = createFake(t, [init, toolStep(2, "manage_task", {}), toolStep(2, "manage_task", {}, "DONE"), text(3, "ok\n", true), result()]);
	const fine = await collect(notes.stream(getModel(), normalizeContext({ messages: [HI], tools: [] })));
	assert.equal(fine.message.stopReason, "stop");
	assert.deepEqual(fine.message.content, [{ type: "text", text: "ok" }]);
});

test("a harness tool step that ends before reaching the bridge fails the turn", async (t) => {
	const fake = createFake(t, [init, toolStep(2, harness("read_file"), { path: "a.txt" }), toolStep(2, harness("read_file"), { path: "a.txt" }, "ERROR"), result("SUCCESS", { denied_actions: [{ action: "mcp" }] })]);
	const { message } = await collect(fake.stream(getModel(), normalizeContext({ messages: [HI], tools: [READ_TOOL] }), { sessionId: "chat-4" }));
	assert.equal(message.errorMessage, "agy CLI ended a harness tool call before MCP admission");
});

test("a failed result, a silent exit and a missing CLI are reported as errors", async (t) => {
	const failed = createFake(t, [init, result("ERROR", { error: "quota exhausted" })]);
	assert.equal((await collect(failed.stream(getModel(), normalizeContext({ messages: [HI], tools: [] })))).message.errorMessage, "quota exhausted");

	const exited = createFake(t, [init, text(1, "par"), { exit: 3 }]);
	const partial = await collect(exited.stream(getModel(), normalizeContext({ messages: [HI], tools: [] })));
	assert.equal(partial.message.stopReason, "error");
	assert.equal(partial.message.errorMessage, "agy CLI exited with code 3");

	const missing = createAntigravityStreamFunction(createAgyLauncher({ findBinary: () => null }));
	assert.equal((await collect(missing(getModel(), normalizeContext({ messages: [HI], tools: [] })))).message.errorMessage, AGY_NOT_FOUND_MESSAGE);
});

test("a turn starts the CLI with the agy environment: no self-update on Windows", async () => {
	let env: NodeJS.ProcessEnv | undefined;
	const stream = createAntigravityStreamFunction((_args, options) => { env = options.env; return null; });
	await collect(stream(getModel(), normalizeContext({ messages: [HI], tools: [] })));
	assert.equal(env?.AGY_CLI_DISABLE_AUTO_UPDATE, agyCliEnv().AGY_CLI_DISABLE_AUTO_UPDATE);
	if (process.platform === "win32") assert.equal(env?.AGY_CLI_DISABLE_AUTO_UPDATE, "true");
});

test("the launcher refuses a CLI below the minimum version without starting it", async () => {
	const old = createAntigravityStreamFunction(createAgyLauncher({ findBinary: () => "/bin/agy", run: async () => "1.4.0\n", spawnProcess: (() => assert.fail("must not spawn")) as never }));
	const { message } = await collect(old(getModel(), normalizeContext({ messages: [HI], tools: [] })));
	assert.match(message.errorMessage!, /^Antigravity CLI 1\.4\.0 requires an update\./);
});

test("aborting stops the process and ends the stream as aborted", async (t) => {
	const fake = createFake(t, [init, text(1, "thinking"), { hold: true }]);
	const controller = new AbortController();
	const stream = fake.stream(getModel(), normalizeContext({ messages: [HI], tools: [] }), { signal: controller.signal });
	const events: AssistantMessageEvent[] = [];
	for await (const event of stream) {
		events.push(event);
		if (event.type === "text_delta") controller.abort();
	}
	const last = events.at(-1)!;
	assert.ok(last.type === "error" && last.reason === "aborted");
	await until(() => fake.children[0]!.exitCode !== null || fake.children[0]!.signalCode !== null, "process to stop");
});

test("replayed images become a text placeholder; a first message is sent as it is", () => {
	const line = toAgyStdinLine([{ role: "user", content: [{ type: "text", text: "look" }, { type: "image", data: "AAAA", mimeType: "image/png" }], timestamp: 0 }]);
	assert.deepEqual(JSON.parse(line), { event: "user", message: { role: "user", content: [{ type: "text", text: "look" }, { type: "text", text: "[image]" }] } });
});

test("stream lines the adapter does not act on parse to null", () => {
	assert.equal(parseAgyLine(JSON.stringify({ event: "step_update", step_update: { step_index: 0, state: "DONE", step_type: "user_input" } })), null);
	assert.equal(parseAgyLine(JSON.stringify({ event: "step_update", step_update: { step_index: 1, state: "DONE", step_type: "error_message" } })), null);
	assert.equal(parseAgyLine(JSON.stringify({ event: "note" })), null);
	assert.deepEqual(parseAgyLine(JSON.stringify({ event: "result", result: { status: "CANCELED" } })), { type: "result", ok: false, error: "agy CLI finished with status CANCELED" });
	assert.deepEqual(toAgyArgs({ model: "m", hasTools: false }).includes("--settings"), false);
});
