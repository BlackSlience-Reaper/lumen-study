/**
 * A stand-in for the `mathlive` package in DOM-less test runs (MathLive's
 * custom element needs a real browser). `installFakeMathlive()` in
 * ./fake-mathlive.ts points the "mathlive" import here. The fake field is a
 * plain element carrying the bits components/math-field.tsx uses: `value`,
 * `readOnly`, `placeholder`, `menuItems`, `insert`, `executeCommand`. A test
 * "types" by setting `.value` and dispatching an `input` event on it.
 */
export class MathfieldElement {
	static fontsDirectory: unknown = undefined;
	static soundsDirectory: unknown = undefined;
	static keypressSound: unknown = undefined;
	static plonkSound: unknown = undefined;
	constructor() {
		const doc = (globalThis as unknown as { document: Document }).document;
		const el = doc.createElement("math-field") as HTMLElement & Record<string, unknown>;
		el.value = "";
		el.readOnly = false;
		el.placeholder = "";
		el.menuItems = [];
		el.mathVirtualKeyboardPolicy = "auto";
		el.insert = (latex: string) => { el.value = `${el.value as string}${latex}`; };
		el.executeCommand = () => {};
		// linkedom tracks no focus: a test reads the calls from mathFieldFocusLog().
		el.focus = () => { (globalThis as { __fakeMathFocus?: unknown[] }).__fakeMathFocus?.push(el); };
		return el as unknown as MathfieldElement;
	}
}
