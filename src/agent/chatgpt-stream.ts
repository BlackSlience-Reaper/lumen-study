import type { Api, AssistantMessage, Message, Model, SimpleStreamOptions, StreamFunction, TranscriptContext } from "@earendil-works/pi-ai";
import { streamSimple } from "@earendil-works/pi-ai/api/openai-responses";
import { AssistantMessageEventStream } from "@earendil-works/pi-ai/utils/event-stream";
import { transformMessages } from "@earendil-works/pi-ai/api/transform-messages";
import { chatGPTAbortController, chatGPTScope, chatGPTScopeCurrent, chatGPTLease, chatGPTDenial } from "./chatgpt-bridge.ts";
import type { AdmissionScope, ChatGPTDispatchLifecycle } from "./chatgpt-request-cycle.ts";
import { capturePreparedBackgroundPayload } from "./background-capture.ts";
import { recordSubscriptionUsage } from "./subscription-usage.ts";
import { invalidateChatGPTUsage } from "./chatgpt-usage.ts";
import { emit } from "../core/events.ts";

const USAGE = "https://chatgpt.com/settings/usage";
export const CHATGPT_IMAGE_BYTE_BUDGET = 30 * 1024 * 1024;
const OMITTED_IMAGE_NOTE = "[Image omitted to stay within request size limit.]";
const TOOL_NAMESPACE = "lumen-study";
const LEGACY_TOOL_NAMESPACE = "learnharness";

/** A provider error code is shown and logged only when it looks like a code: its message text can echo lesson content. */
const PROVIDER_CODE = /^[A-Za-z0-9_.-]{1,64}$/;
export function chatGPTErrorCode(value: unknown): string | undefined {
	return typeof value === "string" && PROVIDER_CODE.test(value) ? value : undefined;
}

/** `detail` is a provider error code or "HTTP <status>", never provider message text. */
export function chatGPTStreamError(message: string, detail?: string): string {
	if (/\b413\b|payload too large|request too large|entity too large|body too large|request_too_large/i.test(message)) return "ChatGPT request exceeded the size limit (HTTP 413). Start a new session or use smaller images. No API-key fallback was used.";
	if (/subscription_sharing_usage_limit_exceeded|quota|429/.test(message)) return `ChatGPT plan usage limit reached. Manage usage at ${USAGE}. No API-key fallback was used.`;
	if (/scope|authorization_context|permission/.test(message)) return "ChatGPT plan permission is missing. Reconnect in Providers and authorize plan use. No API-key fallback was used.";
	if (/expired|invalid_grant|401|invalid_user/.test(message)) return "Your ChatGPT session expired. Reconnect in Providers. No API-key fallback was used.";
	if (/background|Background/.test(message)) return "ChatGPT background use is off in this app. Enable Allow background use for all ChatGPT accounts in Providers to run this work. No API-key fallback was used.";
	if (/eligible|403/.test(message)) return "This ChatGPT account or workspace does not permit this request. Check ChatGPT settings; reconnecting may not change eligibility.";
	if (/cancel|abort|closed|disconnect/i.test(message)) return "ChatGPT request cancelled or connection closed. No API-key fallback was used.";
	if (/catalog|model/.test(message)) return "The selected model is unavailable for this ChatGPT account. Refresh Providers and explicitly choose an available model. No API-key fallback was used.";
	if (/incomplete|terminal|interrupted|stop reason/.test(message)) return "ChatGPT returned an incomplete response. Retry when ready; no API-key fallback was used.";
	return `ChatGPT request failed${detail ? ` (${detail})` : ""}. Check your connection and ChatGPT usage, then retry. No API-key fallback was used.`;
}

/** Restrict the body at the final payload seam, even if caller samplingParams add fields. */
export function chatGPTPayload(raw: unknown, selectedModelId: string): Record<string, unknown> {
	const payload = raw as Record<string, unknown>;
	const out: Record<string, unknown> = { model: selectedModelId, store: false, stream: true };
	for (const key of ["instructions", "reasoning", "include", "text", "tool_choice", "parallel_tool_calls", "prompt_cache_key", "service_tier"]) {
		if (payload[key] !== undefined) out[key] = payload[key];
	}
	if (!Array.isArray(payload.input)) throw new Error("ChatGPT requires stateless input history");
	out.input = payload.input.map((item) => {
		if (item?.role === "system") return { ...item, role: "developer" };
		// Tool calls saved before the rename replay under the old namespace.
		if (item?.namespace === LEGACY_TOOL_NAMESPACE) return { ...item, namespace: TOOL_NAMESPACE };
		return item;
	});
	if (Array.isArray(payload.tools) && payload.tools.length) {
		if (payload.tools.some((tool) => tool.type !== "function" && tool.type !== "custom")) throw new Error("Unsupported ChatGPT tool capability");
		out.tools = [{ type: "namespace", name: TOOL_NAMESPACE, description: "Lumen Study local learning tools", tools: payload.tools }];
	}
	return out;
}

/** Bound base64 image data (not the whole request) to a contiguous newest-first suffix.
 * Once an image does not fit, omit it and all older images, without altering saved history. */
export function trimChatGPTImagesToBudget(messages: Message[], maxBytes: number = CHATGPT_IMAGE_BYTE_BUDGET): Message[] {
	let usedBytes = 0;
	let budgetExceeded = false;
	let anyChanged = false;
	const out = messages.slice();
	for (let i = messages.length - 1; i >= 0; i--) {
		const msg = messages[i]!;
		if ((msg.role !== "user" && msg.role !== "toolResult") || !Array.isArray(msg.content)) continue;
		let msgChanged = false;
		const nextContent = msg.content.slice();
		for (let j = msg.content.length - 1; j >= 0; j--) {
			const block = msg.content[j]!;
			if (block.type !== "image") continue;
			const bytes = Buffer.byteLength(block.data, "utf8");
			if (!budgetExceeded && usedBytes + bytes <= maxBytes) {
				usedBytes += bytes;
				continue;
			}
			budgetExceeded = true;
			msgChanged = true;
			nextContent[j] = { type: "text", text: OMITTED_IMAGE_NOTE };
		}
		if (msgChanged) {
			anyChanged = true;
			out[i] = { ...msg, content: nextContent };
		}
	}
	return anyChanged ? out : messages;
}

/** Only ChatGPT history is translated. Mixed API-key history keeps its actual identity. */
export function chatGPTHistory(context: TranscriptContext, logicalModel: Model<Api>): TranscriptContext {
	// Apply Pi's normal foreign-model signature treatment BEFORE the alias
	// becomes openai, or real API-key turns could look like subscription turns.
	const messages = trimChatGPTImagesToBudget(transformMessages(context.messages, logicalModel))
		.map((m) => m.role === "assistant" && m.provider === "chatgpt" ? { ...m, provider: "openai" } : m);
	return { ...context, messages };
}
type SSEErrorData = { code?: unknown; error?: { code?: unknown } };

/** Pass an SSE body through unchanged, reporting each error event (`event: error`,
 * or data with an `error` field). The OpenAI SDK throws on those while parsing,
 * so its stream consumers never see them. ChatGPT sign-in replies stream SSE
 * with no content-type header at all, so only a body declared as another type is skipped. */
export function watchSSEErrors(response: Response, onError: (data: SSEErrorData) => void, onBodyError?: (error: unknown) => void): Response {
	const contentType = response.headers.get("content-type");
	if (!response.body || (contentType !== null && !/text\/event-stream/i.test(contentType))) return response;
	const decoder = new TextDecoder();
	let buffer = "";
	const scan = (block: string) => {
		let event = "";
		const data: string[] = [];
		for (const line of block.split(/\r?\n/)) {
			if (line.startsWith("event:")) event = line.slice(6).trim();
			else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
		}
		if (!data.length) return;
		let parsed: unknown;
		try { parsed = JSON.parse(data.join("\n")); } catch { return; }
		if (!parsed || typeof parsed !== "object") return;
		if (event === "error" || (parsed as { error?: unknown }).error) onError(parsed as SSEErrorData);
	};
	const drain = (final: boolean) => {
		const blocks = buffer.split(/\r?\n\r?\n/);
		buffer = final ? "" : blocks.pop()!;
		for (const block of blocks) if (block.trim()) scan(block);
	};
	const reader = response.body.getReader();
	const body = new ReadableStream<Uint8Array>({
		async pull(controller) {
			let result: ReadableStreamReadResult<Uint8Array>;
			try { result = await reader.read(); }
			catch (error) { onBodyError?.(error); controller.error(error); return; }
			if (result.done) {
				buffer += decoder.decode();
				drain(true);
				controller.close();
				return;
			}
			buffer += decoder.decode(result.value, { stream: true });
			drain(false);
			controller.enqueue(result.value);
		},
		cancel(reason) { return reader.cancel(reason); },
	});
	return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
}

/** The first code-shaped value along an error's cause chain (`ECONNRESET`, `UND_ERR_SOCKET`). */
export function transportErrorCode(error: unknown): string | undefined {
	let current: unknown = error;
	for (let depth = 0; depth < 5 && current && typeof current === "object"; depth++) {
		const code = chatGPTErrorCode((current as { code?: unknown }).code);
		if (code) return code;
		current = (current as { cause?: unknown }).cause;
	}
	return undefined;
}

/** Error text for the opt-in raw-event recorder (LH_PROVIDER_EVENTS), which already holds full prompts. */
function errorChain(error: unknown): { name?: string; message: string; code?: unknown }[] {
	const chain: { name?: string; message: string; code?: unknown }[] = [];
	let current: unknown = error;
	for (let depth = 0; depth < 5 && current; depth++) {
		const value = current as { name?: unknown; message?: unknown; code?: unknown; cause?: unknown };
		chain.push({ name: typeof value.name === "string" ? value.name : undefined, message: typeof value.message === "string" ? value.message : String(current), code: value.code });
		current = typeof current === "object" ? value.cause : undefined;
	}
	return chain;
}

function empty(model: Model<Api>): AssistantMessage {
	return { role: "assistant", api: model.api, provider: "chatgpt", model: model.id, content: [], stopReason: "error", timestamp: Date.now(), usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
}
export function chatGPTStream(background: () => boolean, lifecycle?: ChatGPTDispatchLifecycle): StreamFunction<Api, SimpleStreamOptions> {
	return (logicalModel, context, options) => {
		const output = new AssistantMessageEventStream();
		const purpose = background();
		const { controller, release } = chatGPTAbortController(purpose);
		const signal = options?.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal;
		void (async () => {
			let partial = empty(logicalModel);
			let completed = false;
			let failure = "";
			let providerCode: string | undefined;
			let httpStatus: number | undefined;
			let transportCode: string | undefined;
			const record = (event: Record<string, unknown>) => { void Promise.resolve(options?.onProviderStreamEvent?.(event, logicalModel)).catch(() => {}); };
			let scope: AdmissionScope | undefined;
			let committed = false;
			let terminal = false;
			const check = () => { if (signal.aborted || !scope || !chatGPTScopeCurrent(scope)) throw new Error("cancelled or catalog authority changed"); };
			try {
				if (logicalModel.provider !== "chatgpt") throw new Error("ChatGPT account catalog has no selected model");
				if (Object.keys(options?.headers ?? {}).some((key) => key.toLowerCase() === "authorization")) throw new Error("Authorization override is forbidden");
				scope = chatGPTScope(logicalModel.id);
				lifecycle?.captured(scope);
				const credentials = await chatGPTLease(scope, purpose);
				check();
				// NEVER dispatch through Models under openai: that would expose ambient API-key fallback.
				const transport: Model<"openai-responses"> = { ...logicalModel, api: "openai-responses", provider: "openai", baseUrl: "https://api.openai.com/v1", headers: undefined, samplingParams: undefined, compat: { ...logicalModel.compat, supportsDeveloperRole: true } };
				const delegate = options?.fetch ?? globalThis.fetch;
				const source = streamSimple(transport, chatGPTHistory(context, logicalModel), {
					...options,
					apiKey: credentials.accessToken,
					signal,
					maxRetries: 0,
					headers: { "OpenAI-Beta": null, ...options?.headers },
					fetch: (input, init) => {
						check();
						if (committed) throw new Error("ChatGPT does not retry admitted requests");
						lifecycle?.beforeDispatch(scope!);
						committed = true;
						return delegate(input, init).then((response) => watchSSEErrors(response, (data) => {
							// The OpenAI SDK throws on these before pi-ai or onProviderStreamEvent see them.
							const code = data.error?.code ?? data.code;
							if (typeof code === "string" && code) failure = code;
							providerCode = chatGPTErrorCode(code);
							void Promise.resolve(options?.onProviderStreamEvent?.(data, transport)).catch(() => {});
						}, (error) => {
							transportCode = transportErrorCode(error);
							record({ type: "lumen.body_error", chain: errorChain(error) });
						}));
					},
					onResponse: async (response, model) => {
						httpStatus = response.status;
						recordSubscriptionUsage("chatgpt", response.headers, credentials.accountId);
						// The reply used the plan: the next usage read asks ChatGPT again.
						invalidateChatGPTUsage();
						emit("subscription-usage-changed", {});
						await options?.onResponse?.(response, model);
					},
					onPayload: async (raw, model) => {
						const replacement = await options?.onPayload?.(raw, model);
						const payload = chatGPTPayload(replacement === undefined ? raw : replacement, logicalModel.id);
						check();
						capturePreparedBackgroundPayload(payload, logicalModel);
						return payload;
					},
					onProviderStreamEvent: async (raw, model) => {
						const event = raw as { type?: string; code?: string; error?: { code?: string }; response?: { error?: { code?: string }; status?: string } };
						if (event.type === "response.completed" && event.response?.status === "completed" && !event.response?.error) completed = true;
						if (["response.incomplete", "response.failed", "error"].includes(event.type ?? "") || event.response?.error) {
							failure = event.code || event.error?.code || event.response?.error?.code || "incomplete terminal response";
							providerCode = chatGPTErrorCode(event.code || event.error?.code || event.response?.error?.code);
						}
						await options?.onProviderStreamEvent?.(raw, model);
					},
				});
				for await (const event of source) {
					const message = "partial" in event ? event.partial : event.type === "done" ? event.message : event.error;
					// Copy the message, not its tool/reasoning blocks: IDs/signatures remain byte-for-byte intact.
					partial = { ...message, provider: "chatgpt" };
					if (event.type === "done") {
						if (!completed || failure) throw new Error(failure || "missing terminal response.completed");
						terminal = true;
						output.push({ ...event, message: partial });
					} else if (event.type === "error") {
						throw new Error(failure || event.error.errorMessage || "ChatGPT stream error");
					} else output.push({ ...event, partial });
				}
			} catch (err) {
				if (terminal) return;
				if (!committed) lifecycle?.noDispatch(await chatGPTDenial(scope, controller, options?.signal?.aborted === true, purpose));
				const detail = providerCode ?? (httpStatus !== undefined && httpStatus >= 400 ? `HTTP ${httpStatus}` : undefined);
				partial = { ...partial, stopReason: signal.aborted ? "aborted" : "error", errorMessage: chatGPTStreamError(err instanceof Error ? err.message : "", detail) };
				// Only codes, status and IDs: provider message text can echo lesson content.
				console.error(`[chatgpt] request failed: model=${logicalModel.id} code=${providerCode ?? "none"} status=${httpStatus ?? "none"} transport=${transportCode ?? "none"} responseId=${chatGPTErrorCode(partial.responseId) ?? "none"} dispatched=${committed} stop=${partial.stopReason}`);
				record({ type: "lumen.request_failed", chain: errorChain(err), shown: partial.errorMessage });
				output.push({ type: "error", reason: partial.stopReason as "error" | "aborted", error: partial });
			} finally { release(); output.end(); }
		})();
		return output;
	};
}
