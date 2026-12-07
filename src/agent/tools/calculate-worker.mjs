// The calculate tool's evaluator. It runs off the server thread so a runaway
// expression (a recursive function, a huge matrix) can be terminated by the
// caller's timeout instead of freezing the server.
import { parentPort } from "node:worker_threads";
import { all, create } from "mathjs";

const math = create(all);
// Held before the overrides below (the mathjs security recipe).
const evaluate = math.evaluate;
const format = math.format;
const disabled = (name) => () => { throw new Error(`Function ${name} is disabled`); };
// The functions that redefine the instance. The expression parser itself has
// no access to JavaScript, and each call gets a fresh worker, so nested
// parse/evaluate (which simplify and derivative rely on) stay available.
math.import({
	import: disabled("import"),
	createUnit: disabled("createUnit"),
	config: disabled("config"),
}, { override: true });

const MAX_RESULT_CHARS = 4000;

function formatValue(value) {
	if (value === undefined) return "undefined";
	if (typeof value === "function") return value.syntax ? `function ${value.syntax}` : "function";
	if (value && typeof value === "object" && value.isResultSet) {
		return value.entries.map(formatValue).join("; ");
	}
	if (value && typeof value === "object" && value.isNode) return value.toString();
	const text = format(value, { precision: 12 });
	return text.length > MAX_RESULT_CHARS ? `${text.slice(0, MAX_RESULT_CHARS)} …[truncated]` : text;
}

parentPort.once("message", ({ expressions }) => {
	const scope = new Map();
	const results = [];
	for (const expression of expressions) {
		try {
			results.push({ expression, value: formatValue(evaluate(expression, scope)) });
		} catch (error) {
			results.push({ expression, error: error instanceof Error ? error.message : String(error) });
		}
	}
	parentPort.postMessage({ results });
});
