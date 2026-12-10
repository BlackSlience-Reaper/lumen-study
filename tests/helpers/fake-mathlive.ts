import { register } from "node:module";

/** Map the "mathlive" import to the fake in ./fake-mathlive-module.ts. Call
 *  once at the top of a test file, before the first formula field renders. */
export function installFakeMathlive(): void {
	const stub = new URL("./fake-mathlive-module.ts", import.meta.url).href;
	const hooks = `export async function resolve(specifier, context, next) {
		if (specifier === "mathlive") return { url: ${JSON.stringify(stub)}, shortCircuit: true };
		return next(specifier, context);
	}`;
	register(`data:text/javascript,${encodeURIComponent(hooks)}`);
}

/** Type into a rendered formula box: `host` is the MathField's outer span. */
export function typeIntoMathField(host: Element, latex: string): void {
	const field = host.querySelector("math-field") as (HTMLElement & { value: string }) | null;
	if (!field) throw new Error("the formula field has not mounted");
	field.value = latex;
	field.dispatchEvent(new (globalThis as unknown as { window: { Event: typeof Event } }).window.Event("input", { bubbles: true }));
}

/** Start recording focus() calls on the formula fields (linkedom tracks no
 *  focus); returns the live list, in call order. */
export function mathFieldFocusLog(): Element[] {
	const log: Element[] = [];
	(globalThis as { __fakeMathFocus?: Element[] }).__fakeMathFocus = log;
	return log;
}
