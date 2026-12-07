import path from "node:path";
import { Worker } from "node:worker_threads";
import { Type } from "typebox";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import { serverExecute } from "../tool-execute.ts";

/**
 * calculate: evaluate math expressions with mathjs, in a worker thread that
 * is terminated after CALCULATE_TIMEOUT_MS (or on abort), so a runaway
 * expression never blocks the server. The expressions of one call share a
 * scope, in order; each call starts from an empty scope.
 */

const CALCULATE_TIMEOUT_MS = 5_000;
const MAX_EXPRESSIONS = 30;
const MAX_EXPRESSION_CHARS = 2_000;

const calculateInput = Type.Object({
	expressions: Type.Array(Type.String({ minLength: 1, maxLength: MAX_EXPRESSION_CHARS }), {
		minItems: 1,
		maxItems: MAX_EXPRESSIONS,
		description:
			"mathjs expressions, evaluated in order in one shared scope: an assignment (`R1 = 2 kohm`, `f(x) = x^2`) is visible to later expressions of the same call.",
	}),
});

interface CalculateResult {
	expression: string;
	value?: string;
	error?: string;
}

function runWorker(expressions: string[], signal?: AbortSignal): Promise<CalculateResult[]> {
	signal?.throwIfAborted();
	const worker = new Worker(path.join(process.cwd(), "src/agent/tools/calculate-worker.mjs"));
	return new Promise<CalculateResult[]>((resolve, reject) => {
		const timer = setTimeout(() => finish(() => reject(new Error(`stopped after ${CALCULATE_TIMEOUT_MS / 1000} s — simplify the expression or split it up`))), CALCULATE_TIMEOUT_MS);
		const abort = () => finish(() => reject(signal?.reason ?? new Error("Operation aborted")));
		let settled = false;
		function finish(settle: () => void) {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			signal?.removeEventListener("abort", abort);
			void worker.terminate();
			settle();
		}
		worker.once("message", (message: { results: CalculateResult[] }) => finish(() => resolve(message.results)));
		worker.once("error", (error) => finish(() => reject(error)));
		worker.once("exit", (code) => finish(() => reject(new Error(`the evaluator exited (${code})`))));
		signal?.addEventListener("abort", abort, { once: true });
		worker.postMessage({ expressions });
	});
}

export const calculateTool: AgentTool<typeof calculateInput> = {
	name: "calculate",
	label: "calculate",
	description:
		"Evaluate math expressions exactly (mathjs syntax) and return one result line per expression. " +
		"Supports units and conversion (`5 V / 1.2 kohm to mA`, SI prefixes), complex numbers (`3 + 4i`, `abs`, `arg`), " +
		"matrices (`[1, 2; 3, 4]`, `det`, `inv`, `*`), functions (`sqrt`, `log`, `log10`, `sin`, `exp`, …), " +
		"symbolic `derivative('x^2', 'x')` and `simplify('2x + 3x')`. " +
		"Expressions run in order in one shared scope; an error in one is reported on its line and the rest still run. " +
		`At most ${MAX_EXPRESSIONS} expressions per call; a call is stopped after ${CALCULATE_TIMEOUT_MS / 1000} s.`,
	parameters: calculateInput,
	execute: serverExecute("calculate", calculateInput, async ({ expressions }, { signal }): Promise<string> => {
		try {
			const results = await runWorker(expressions, signal);
			return results.map((r, i) => `${i + 1}. ${r.expression} → ${r.error !== undefined ? `ERROR: ${r.error}` : r.value}`).join("\n");
		} catch (error) {
			if (signal?.aborted) throw error;
			return `calculate failed: ${error instanceof Error ? error.message : String(error)}`;
		}
	}),
};
