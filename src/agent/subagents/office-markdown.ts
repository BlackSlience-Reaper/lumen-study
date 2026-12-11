import { inflateRawSync } from "node:zlib";

/**
 * WORD AND POWERPOINT → MARKDOWN, by rule, no model (finals-week plan #7,
 * 2026-12-11). A .docx or .pptx is a ZIP of XML parts; this reads the parts
 * it needs with node:zlib and a small XML parser — no new dependency — and
 * writes the Markdown the notes import, the plugin document converter and the
 * agents' read tool already take for PDFs:
 *
 * - Word: headings (by style name or outline level, so localized style ids
 *   work), bullet and numbered lists, bold/italic, superscript/subscript
 *   text as <sup>/<sub>, tables as Markdown tables, equations (OMML) as
 *   LaTeX ($…$ inline, $$…$$ display).
 * - PowerPoint: one `--- Slide N ---` section per slide in presentation
 *   order (the PDF pages' `--- Page N ---` idiom), the title as a heading,
 *   text frames with their bullet levels, raised/lowered runs as
 *   <sup>/<sub>, tables, equations, and speaker notes.
 *
 * Pictures are counted, not read: the result says how many were skipped.
 * Bounded: the ZIP's entries are inflated with an output cap, so a crafted
 * archive cannot balloon memory.
 */

export type OfficeKind = "docx" | "pptx";

export interface OfficeMarkdown {
	markdown: string;
	/** Pictures, charts and other drawings left out. */
	images: number;
}

/** Thrown for a file that is not a readable document of its kind. */
export class OfficeDocumentError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "OfficeDocumentError";
	}
}

/** Inflated bytes per part, and for the parts read in total. */
const MAX_PART_BYTES = 48 * 1024 * 1024;
const MAX_TOTAL_BYTES = 128 * 1024 * 1024;

/** The kind by extension, when the bytes are a ZIP (an old binary .doc/.ppt is not). */
export function officeKindOf(name: string, bytes: Uint8Array): OfficeKind | null {
	const zip = bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
	if (!zip) return null;
	if (/\.docx$/i.test(name)) return "docx";
	if (/\.pptx$/i.test(name)) return "pptx";
	return null;
}

export function convertOfficeDocument(bytes: Uint8Array, kind: OfficeKind): OfficeMarkdown {
	const zip = openZip(bytes);
	return kind === "docx" ? docxToMarkdown(zip) : pptxToMarkdown(zip);
}

// ── ZIP ────────────────────────────────────────────────────────────────────

interface ZipReader {
	has(name: string): boolean;
	text(name: string): string | null;
}

function openZip(bytes: Uint8Array): ZipReader {
	const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const fail = () => new OfficeDocumentError("This file is damaged or is not a Word or PowerPoint document.");
	let eocd = -1;
	for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
		if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
	}
	if (eocd < 0) throw fail();
	const count = buf.readUInt16LE(eocd + 10);
	let at = buf.readUInt32LE(eocd + 16);
	const entries = new Map<string, { method: number; size: number; compressed: number; local: number; flags: number }>();
	for (let n = 0; n < count; n++) {
		if (at + 46 > buf.length || buf.readUInt32LE(at) !== 0x02014b50) throw fail();
		const flags = buf.readUInt16LE(at + 8);
		const method = buf.readUInt16LE(at + 10);
		const compressed = buf.readUInt32LE(at + 20);
		const size = buf.readUInt32LE(at + 24);
		const nameLength = buf.readUInt16LE(at + 28);
		const extraLength = buf.readUInt16LE(at + 30);
		const commentLength = buf.readUInt16LE(at + 32);
		const local = buf.readUInt32LE(at + 42);
		const name = buf.toString("utf-8", at + 46, at + 46 + nameLength);
		entries.set(name, { method, size, compressed, local, flags });
		at += 46 + nameLength + extraLength + commentLength;
	}
	let inflated = 0;
	return {
		has: (name) => entries.has(name),
		text(name) {
			const entry = entries.get(name);
			if (!entry) return null;
			if (entry.flags & 1) throw new OfficeDocumentError("This document is password-protected.");
			const local = entry.local;
			if (local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) throw fail();
			const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
			const data = buf.subarray(start, start + entry.compressed);
			let out: Buffer;
			try {
				if (entry.method === 0) out = data;
				else if (entry.method === 8) out = inflateRawSync(data, { maxOutputLength: MAX_PART_BYTES });
				else throw fail();
			} catch (error) {
				if (error instanceof OfficeDocumentError) throw error;
				throw fail();
			}
			inflated += out.length;
			if (inflated > MAX_TOTAL_BYTES) throw new OfficeDocumentError("This document is too large to convert.");
			return out.toString("utf-8");
		},
	};
}

// ── XML ────────────────────────────────────────────────────────────────────

export interface XmlElement {
	name: string;
	attrs: Record<string, string>;
	children: XmlNode[];
}
type XmlNode = XmlElement | string;

const ENTITIES: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: "\"", apos: "'" };

function decodeEntities(text: string): string {
	if (!text.includes("&")) return text;
	return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, body: string) => {
		if (body[0] === "#") {
			const code = body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
			return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
		}
		return ENTITIES[body] ?? whole;
	});
}

/** A small, forgiving XML parser: elements, attributes, text, CDATA; skips
 * the prolog, comments, processing instructions and doctype. */
export function parseXml(xml: string): XmlElement {
	const root: XmlElement = { name: "#root", attrs: {}, children: [] };
	const stack: XmlElement[] = [root];
	let i = xml.charCodeAt(0) === 0xfeff ? 1 : 0;
	const length = xml.length;
	while (i < length) {
		const lt = xml.indexOf("<", i);
		if (lt < 0) break;
		if (lt > i) {
			const text = xml.slice(i, lt);
			if (stack.length > 1) stack.at(-1)!.children.push(decodeEntities(text));
		}
		if (xml.startsWith("<!--", lt)) {
			const end = xml.indexOf("-->", lt + 4);
			i = end < 0 ? length : end + 3;
			continue;
		}
		if (xml.startsWith("<![CDATA[", lt)) {
			const end = xml.indexOf("]]>", lt + 9);
			if (stack.length > 1) stack.at(-1)!.children.push(xml.slice(lt + 9, end < 0 ? length : end));
			i = end < 0 ? length : end + 3;
			continue;
		}
		if (xml[lt + 1] === "?" || xml[lt + 1] === "!") {
			const end = xml.indexOf(">", lt + 2);
			i = end < 0 ? length : end + 1;
			continue;
		}
		// The tag's end: the first ">" outside a quoted attribute value.
		let end = lt + 1;
		let quote = "";
		for (; end < length; end++) {
			const c = xml[end];
			if (quote) { if (c === quote) quote = ""; }
			else if (c === "\"" || c === "'") quote = c;
			else if (c === ">") break;
		}
		const tag = xml.slice(lt + 1, end);
		i = end + 1;
		if (tag[0] === "/") {
			const name = tag.slice(1).trim();
			// Pop to the matching element (tolerates a stray close tag).
			for (let s = stack.length - 1; s > 0; s--) {
				if (stack[s]!.name === name) { stack.length = s; break; }
			}
			continue;
		}
		const selfClosing = tag.endsWith("/");
		const body = selfClosing ? tag.slice(0, -1) : tag;
		const nameEnd = body.search(/[\s]/);
		const name = nameEnd < 0 ? body : body.slice(0, nameEnd);
		const attrs: Record<string, string> = {};
		if (nameEnd >= 0) {
			const attrPattern = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
			let match: RegExpExecArray | null;
			while ((match = attrPattern.exec(body.slice(nameEnd))) !== null) {
				attrs[match[1]!] = decodeEntities(match[2] ?? match[3] ?? "");
			}
		}
		const element: XmlElement = { name, attrs, children: [] };
		stack.at(-1)!.children.push(element);
		if (!selfClosing) stack.push(element);
	}
	return root;
}

function elements(el: XmlElement | undefined): XmlElement[] {
	return el ? el.children.filter((c): c is XmlElement => typeof c !== "string") : [];
}
function child(el: XmlElement | undefined, name: string): XmlElement | undefined {
	return elements(el).find((c) => c.name === name);
}
function children(el: XmlElement | undefined, name: string): XmlElement[] {
	return elements(el).filter((c) => c.name === name);
}
function path(el: XmlElement | undefined, ...names: string[]): XmlElement | undefined {
	let at = el;
	for (const name of names) at = child(at, name);
	return at;
}
function descendants(el: XmlElement, name: string, out: XmlElement[] = []): XmlElement[] {
	for (const c of elements(el)) {
		if (c.name === name) out.push(c);
		descendants(c, name, out);
	}
	return out;
}
function rawText(el: XmlElement): string {
	return el.children.map((c) => (typeof c === "string" ? c : rawText(c))).join("");
}
function parsePart(zip: ZipReader, name: string): XmlElement | undefined {
	const text = zip.text(name);
	return text === null ? undefined : parseXml(text);
}
/** w:val-style switches: present and not "0"/"false"/"off". */
function on(el: XmlElement | undefined, attr: string): boolean {
	if (!el) return false;
	const value = el.attrs[attr];
	return value === undefined || !/^(0|false|off|none)$/i.test(value);
}

// ── Equations (OMML → LaTeX) ──────────────────────────────────────────────

const MATH_SYMBOLS: Record<string, string> = {
	"α": "\\alpha", "β": "\\beta", "γ": "\\gamma", "δ": "\\delta", "ε": "\\varepsilon", "ϵ": "\\epsilon", "ζ": "\\zeta",
	"η": "\\eta", "θ": "\\theta", "ϑ": "\\vartheta", "ι": "\\iota", "κ": "\\kappa", "λ": "\\lambda", "μ": "\\mu",
	"ν": "\\nu", "ξ": "\\xi", "π": "\\pi", "ρ": "\\rho", "σ": "\\sigma", "τ": "\\tau", "υ": "\\upsilon",
	"φ": "\\varphi", "ϕ": "\\phi", "χ": "\\chi", "ψ": "\\psi", "ω": "\\omega",
	"Γ": "\\Gamma", "Δ": "\\Delta", "Θ": "\\Theta", "Λ": "\\Lambda", "Ξ": "\\Xi", "Π": "\\Pi", "Σ": "\\Sigma",
	"Υ": "\\Upsilon", "Φ": "\\Phi", "Ψ": "\\Psi", "Ω": "\\Omega",
	"∞": "\\infty", "→": "\\to", "←": "\\leftarrow", "⇒": "\\Rightarrow", "⇔": "\\Leftrightarrow", "↔": "\\leftrightarrow",
	"≤": "\\le", "≥": "\\ge", "≠": "\\ne", "≈": "\\approx", "≡": "\\equiv", "∼": "\\sim", "≅": "\\cong", "∝": "\\propto",
	"±": "\\pm", "∓": "\\mp", "×": "\\times", "÷": "\\div", "·": "\\cdot", "⋅": "\\cdot", "∘": "\\circ",
	"∂": "\\partial", "∇": "\\nabla", "∈": "\\in", "∉": "\\notin", "⊂": "\\subset", "⊆": "\\subseteq", "⊃": "\\supset",
	"⊇": "\\supseteq", "∪": "\\cup", "∩": "\\cap", "∅": "\\emptyset", "∀": "\\forall", "∃": "\\exists", "¬": "\\neg",
	"∧": "\\land", "∨": "\\lor", "…": "\\ldots", "⋯": "\\cdots", "⋮": "\\vdots", "⋱": "\\ddots", "′": "'", "″": "''",
	"ℝ": "\\mathbb{R}", "ℕ": "\\mathbb{N}", "ℤ": "\\mathbb{Z}", "ℚ": "\\mathbb{Q}", "ℂ": "\\mathbb{C}", "ℏ": "\\hbar",
	"−": "-", "∗": "*", "⊥": "\\perp", "∥": "\\parallel", "∠": "\\angle", "°": "^{\\circ}",
};

const NARY: Record<string, string> = {
	"∑": "\\sum", "∏": "\\prod", "∐": "\\coprod", "∫": "\\int", "∬": "\\iint", "∭": "\\iiint", "∮": "\\oint",
	"⋃": "\\bigcup", "⋂": "\\bigcap", "⋁": "\\bigvee", "⋀": "\\bigwedge",
};

const ACCENTS: Record<string, string> = {
	"̂": "\\hat", "̃": "\\tilde", "̄": "\\bar", "̅": "\\bar", "⃗": "\\vec", "̇": "\\dot",
	"̈": "\\ddot", "̌": "\\check", "́": "\\acute", "̀": "\\grave", "̆": "\\breve",
};

const DELIMITERS: Record<string, string> = {
	"": ".", "{": "\\{", "}": "\\}", "‖": "\\|", "⟨": "\\langle", "⟩": "\\rangle", "〈": "\\langle", "〉": "\\rangle",
	"⌊": "\\lfloor", "⌋": "\\rfloor", "⌈": "\\lceil", "⌉": "\\rceil",
};

const KNOWN_FUNCTIONS = new Set(["sin", "cos", "tan", "cot", "sec", "csc", "arcsin", "arccos", "arctan", "sinh", "cosh", "tanh",
	"log", "ln", "lg", "exp", "lim", "max", "min", "sup", "inf", "det", "dim", "ker", "deg", "gcd", "arg", "Pr"]);

function mathText(text: string): string {
	let out = "";
	for (const ch of text) {
		const mapped = MATH_SYMBOLS[ch];
		if (mapped) out += /^\\[a-zA-Z]+$/.test(mapped) ? `${mapped} ` : mapped;
		else if (ch === "{" || ch === "}" || ch === "%" || ch === "#" || ch === "&" || ch === "$" || ch === "_") out += `\\${ch}`;
		else out += ch;
	}
	return out;
}

function chrOf(props: XmlElement | undefined, fallback: string): string {
	const chr = child(props, "m:chr");
	return chr ? (chr.attrs["m:val"] ?? "") : fallback;
}

function group(latex: string): string {
	const trimmed = latex.trim();
	return trimmed.length === 1 ? trimmed : `{${trimmed}}`;
}

/** One OMML element (or a run of siblings) as LaTeX. */
export function ommlToLatex(el: XmlElement): string {
	const arg = (name: string) => ommlChildren(child(el, name));
	switch (el.name) {
		case "m:r": {
			const t = child(el, "m:t");
			const text = t ? rawText(t) : "";
			// m:nor = plain (non-italic) text, as written in an equation.
			return path(el, "m:rPr", "m:nor") ? `\\text{${text}}` : mathText(text);
		}
		case "m:f": {
			const type = path(el, "m:fPr", "m:type")?.attrs["m:val"];
			if (type === "lin") return `${group(arg("m:num"))}/${group(arg("m:den"))}`;
			if (type === "noBar") return `\\genfrac{}{}{0pt}{}{${arg("m:num")}}{${arg("m:den")}}`;
			return `\\frac{${arg("m:num")}}{${arg("m:den")}}`;
		}
		case "m:sSup": return `${group(arg("m:e"))}^{${arg("m:sup")}}`;
		case "m:sSub": return `${group(arg("m:e"))}_{${arg("m:sub")}}`;
		case "m:sSubSup": return `${group(arg("m:e"))}_{${arg("m:sub")}}^{${arg("m:sup")}}`;
		case "m:sPre": return `{}_{${arg("m:sub")}}^{${arg("m:sup")}}${group(arg("m:e"))}`;
		case "m:rad": {
			const degree = arg("m:deg").trim();
			const hidden = on(path(el, "m:radPr", "m:degHide"), "m:val");
			return !hidden && degree ? `\\sqrt[${degree}]{${arg("m:e")}}` : `\\sqrt{${arg("m:e")}}`;
		}
		case "m:nary": {
			const props = child(el, "m:naryPr");
			const chr = chrOf(props, "∫");
			let op = NARY[chr] ?? mathText(chr);
			const sub = on(child(props, "m:subHide"), "m:val") ? "" : arg("m:sub").trim();
			const sup = on(child(props, "m:supHide"), "m:val") ? "" : arg("m:sup").trim();
			if (sub) op += `_{${sub}}`;
			if (sup) op += `^{${sup}}`;
			return `${op} ${arg("m:e")}`;
		}
		case "m:d": {
			const props = child(el, "m:dPr");
			const val = (name: string, fallback: string) => { const e = child(props, name); return e ? (e.attrs["m:val"] ?? "") : fallback; };
			const open = val("m:begChr", "(");
			const close = val("m:endChr", ")");
			const sep = val("m:sepChr", "|");
			const inner = children(el, "m:e").map((e) => ommlChildren(e)).join(sep === "|" ? " \\mid " : ` ${mathText(sep)} `);
			return `\\left${DELIMITERS[open] ?? open}${inner}\\right${DELIMITERS[close] ?? close}`;
		}
		case "m:func": {
			const name = arg("m:fName").trim();
			const fn = KNOWN_FUNCTIONS.has(name) ? `\\${name}` : /^[A-Za-z]+$/.test(name) ? `\\operatorname{${name}}` : name;
			return `${fn}${fn.startsWith("\\") && !/[_^]/.test(fn) ? " " : ""}${group(arg("m:e"))}`;
		}
		case "m:acc": {
			const chr = chrOf(child(el, "m:accPr"), "̂");
			return `${ACCENTS[chr] ?? "\\hat"}{${arg("m:e")}}`;
		}
		case "m:bar": {
			const pos = path(el, "m:barPr", "m:pos")?.attrs["m:val"];
			return pos === "bot" ? `\\underline{${arg("m:e")}}` : `\\overline{${arg("m:e")}}`;
		}
		case "m:groupChr": {
			const props = child(el, "m:groupChrPr");
			const chr = chrOf(props, "⏟");
			const top = path(el, "m:groupChrPr", "m:pos")?.attrs["m:val"] === "top";
			if (chr === "⏟" || chr === "⏞") return `${chr === "⏞" ? "\\overbrace" : "\\underbrace"}{${arg("m:e")}}`;
			return `${top ? "\\overset" : "\\underset"}{${mathText(chr)}}{${arg("m:e")}}`;
		}
		case "m:limLow": {
			const base = arg("m:e").trim();
			const lim = arg("m:lim");
			return /^\\(lim|max|min|sup|inf)\s*$/.test(base) || /^(lim|max|min|sup|inf)$/.test(base)
				? `${base.startsWith("\\") ? base.trim() : `\\${base}`}_{${lim}}`
				: `\\underset{${lim}}{${base}}`;
		}
		case "m:limUpp": return `\\overset{${arg("m:lim")}}{${arg("m:e")}}`;
		case "m:m": {
			const rows = children(el, "m:mr").map((row) => children(row, "m:e").map((e) => ommlChildren(e)).join(" & "));
			return `\\begin{matrix}${rows.join(" \\\\ ")}\\end{matrix}`;
		}
		case "m:eqArr": return `\\begin{aligned}${children(el, "m:e").map((e) => ommlChildren(e)).join(" \\\\ ")}\\end{aligned}`;
		case "m:t": return mathText(rawText(el));
		case "w:r": return mathText(descendants(el, "w:t").map(rawText).join(""));
		default:
			if (el.name.endsWith("Pr")) return "";
			return ommlChildren(el);
	}
}

function ommlChildren(el: XmlElement | undefined): string {
	return elements(el).map(ommlToLatex).join("");
}

function equation(el: XmlElement, display: boolean): string {
	const maths = el.name === "m:oMathPara" ? children(el, "m:oMath") : [el];
	const latex = maths.map((m) => ommlChildren(m).replace(/\s+/g, " ").trim()).filter(Boolean);
	if (latex.length === 0) return "";
	return display ? `$$${latex.join(" \\\\ ")}$$` : `$${latex.join(" ")}$`;
}

/** mc:AlternateContent: the first choice that yields something, else the fallback. */
function alternateParts(el: XmlElement): XmlElement[] {
	const choice = child(el, "mc:Choice");
	const fallback = child(el, "mc:Fallback");
	return choice ? [choice, ...(fallback ? [fallback] : [])] : fallback ? [fallback] : [];
}

// ── Inline text (shared) ──────────────────────────────────────────────────

/** `vert`: a Word run raised or lowered as plain text (w:vertAlign), kept
 * as <sup>/<sub> so "mc²" or "H₂O" does not read as "mc2" or "H2O". */
interface Segment { text: string; bold: boolean; italic: boolean; raw?: boolean; vert?: "sup" | "sub" }

const escapeHtml = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function inlineMarkdown(segments: Segment[]): string {
	const merged: Segment[] = [];
	for (const s of segments) {
		const last = merged.at(-1);
		if (last && !last.raw && !s.raw && last.bold === s.bold && last.italic === s.italic && last.vert === s.vert) last.text += s.text;
		else merged.push({ ...s });
	}
	return merged.map((s) => {
		if (s.raw || (!s.bold && !s.italic && !s.vert) || !s.text.trim()) return s.text;
		const lead = s.text.match(/^\s*/)![0];
		const trail = s.text.match(/\s*$/)![0];
		let core = s.text.trim();
		if (s.vert) core = escapeHtml(core);
		if (s.bold || s.italic) {
			const marker = s.bold && s.italic ? "***" : s.bold ? "**" : "*";
			core = `${marker}${core}${marker}`;
		}
		// Emphasis goes inside the tag: "mc<sup>**2**</sup>" opens its bold,
		// "mc**<sup>2</sup>**" would not.
		if (s.vert) core = `<${s.vert}>${core}</${s.vert}>`;
		return `${lead}${core}${trail}`;
	}).join("");
}

function tableMarkdown(rows: string[][]): string {
	const width = Math.max(0, ...rows.map((r) => r.length));
	if (width === 0) return "";
	// A pipe is escaped as \|. A backslash run right before it is doubled
	// first, so the pipe's own escape stays odd and the row keeps its cells;
	// other backslashes (LaTeX in a cell) are left as they are.
	const cell = (text: string) => text.replace(/(\\*)\|/g, (_, slashes: string) => `${slashes}${slashes}\\|`).replace(/\s*\n\s*/g, "<br>").trim();
	const line = (r: string[]) => `| ${Array.from({ length: width }, (_, i) => cell(r[i] ?? "")).join(" | ")} |`;
	const [head, ...body] = rows;
	return [line(head!), `| ${Array.from({ length: width }, () => "---").join(" | ")} |`, ...body.map(line)].join("\n");
}

// ── Word ──────────────────────────────────────────────────────────────────

type Block = { text: string; list: boolean };

interface DocxContext {
	styles: Map<string, { heading?: number; numId?: string; level?: number }>;
	numbering: Map<string, Map<number, string>>;
	images: number;
	/** Text boxes met inside the current paragraph: they follow it. */
	floating: Block[];
}

function docxToMarkdown(zip: ZipReader): OfficeMarkdown {
	const document = parsePart(zip, "word/document.xml");
	const body = path(document, "w:document", "w:body");
	if (!body) throw new OfficeDocumentError("This file is damaged or is not a Word document.");
	const ctx: DocxContext = { styles: docxStyles(parsePart(zip, "word/styles.xml")), numbering: docxNumbering(parsePart(zip, "word/numbering.xml")), images: 0, floating: [] };
	const blocks: Block[] = [];
	docxBlocks(body, ctx, blocks);
	let markdown = "";
	for (let i = 0; i < blocks.length; i++) {
		const block = blocks[i]!;
		if (i > 0) markdown += block.list && blocks[i - 1]!.list ? "\n" : "\n\n";
		markdown += block.text;
	}
	return { markdown: markdown.trim(), images: ctx.images };
}

function docxStyles(styles: XmlElement | undefined): DocxContext["styles"] {
	const out: DocxContext["styles"] = new Map();
	for (const style of children(child(styles, "w:styles"), "w:style")) {
		const id = style.attrs["w:styleId"];
		if (!id) continue;
		// By name or id ("heading 1"/"Heading1", "Title"), else the outline
		// level: Word's localized templates keep the English name, others
		// only set an outline level.
		const name = (child(style, "w:name")?.attrs["w:val"] ?? "").toLowerCase();
		const outline = path(style, "w:pPr", "w:outlineLvl")?.attrs["w:val"];
		const heading = /^heading\s*(\d)$/.exec(name)?.[1] ?? /^heading(\d)$/i.exec(id)?.[1]
			?? (name === "title" || id.toLowerCase() === "title" ? "1" : outline !== undefined && Number(outline) < 9 ? String(Number(outline) + 1) : undefined);
		const numPr = path(style, "w:pPr", "w:numPr");
		const numId = path(numPr, "w:numId")?.attrs["w:val"];
		out.set(id, {
			...(heading ? { heading: Math.min(6, Number(heading)) } : {}),
			...(numId && numId !== "0" ? { numId, level: Number(path(numPr, "w:ilvl")?.attrs["w:val"] ?? 0) } : {}),
		});
	}
	return out;
}

function docxNumbering(numbering: XmlElement | undefined): DocxContext["numbering"] {
	const root = child(numbering, "w:numbering");
	const abstract = new Map<string, Map<number, string>>();
	for (const a of children(root, "w:abstractNum")) {
		const levels = new Map<number, string>();
		for (const lvl of children(a, "w:lvl")) levels.set(Number(lvl.attrs["w:ilvl"] ?? 0), child(lvl, "w:numFmt")?.attrs["w:val"] ?? "bullet");
		abstract.set(a.attrs["w:abstractNumId"] ?? "", levels);
	}
	const out: DocxContext["numbering"] = new Map();
	for (const num of children(root, "w:num")) {
		const levels = abstract.get(child(num, "w:abstractNumId")?.attrs["w:val"] ?? "");
		if (levels) out.set(num.attrs["w:numId"] ?? "", levels);
	}
	return out;
}

function docxBlocks(container: XmlElement, ctx: DocxContext, out: Block[]): void {
	for (const el of elements(container)) {
		if (el.name === "w:p") {
			const outer = ctx.floating;
			ctx.floating = [];
			const block = docxParagraph(el, ctx);
			if (block) out.push(block);
			out.push(...ctx.floating);
			ctx.floating = outer;
		} else if (el.name === "w:tbl") {
			const table = docxTable(el, ctx);
			if (table) out.push({ text: table, list: false });
		} else if (el.name === "w:sdt") {
			const content = child(el, "w:sdtContent");
			if (content) docxBlocks(content, ctx, out);
		} else if (el.name === "m:oMathPara") {
			const math = equation(el, true);
			if (math) out.push({ text: math, list: false });
		} else if (el.name === "mc:AlternateContent") {
			for (const part of alternateParts(el)) {
				const before = out.length;
				docxBlocks(part, ctx, out);
				if (out.length > before) break;
			}
		}
	}
}

function docxParagraph(p: XmlElement, ctx: DocxContext): Block | null {
	const props = child(p, "w:pPr");
	const styleId = path(props, "w:pStyle")?.attrs["w:val"];
	const style = styleId ? ctx.styles.get(styleId) : undefined;
	const segments: Segment[] = [];
	const displayMath: string[] = [];
	docxInline(p, ctx, segments, displayMath, false, false);
	const text = inlineMarkdown(segments).replace(/[ \t]+$/gm, "").trim();
	const display = displayMath.join("\n\n");
	if (!text) return display ? { text: display, list: false } : null;
	const outline = path(props, "w:outlineLvl")?.attrs["w:val"];
	const heading = style?.heading ?? (outline !== undefined && Number(outline) < 9 ? Math.min(6, Number(outline) + 1) : undefined);
	const withDisplay = (line: string) => (display ? `${line}\n\n${display}` : line);
	if (heading) return { text: withDisplay(`${"#".repeat(heading)} ${text.replace(/\n+/g, " ").replace(/^\*+|\*+$/g, "")}`), list: false };
	const numPr = path(props, "w:numPr");
	if (numPr || style?.numId) {
		const level = Number(path(numPr, "w:ilvl")?.attrs["w:val"] ?? style?.level ?? 0);
		const numId = path(numPr, "w:numId")?.attrs["w:val"] ?? style?.numId;
		if (numId !== "0") {
			const format = (numId ? ctx.numbering.get(numId)?.get(level) : undefined) ?? "bullet";
			const marker = format === "bullet" || format === "none" ? "-" : "1.";
			return { text: withDisplay(`${"  ".repeat(Math.max(0, Math.min(level, 8)))}${marker} ${text.replace(/\n/g, " ")}`), list: true };
		}
	}
	return { text: withDisplay(text), list: false };
}

function docxInline(el: XmlElement, ctx: DocxContext, segments: Segment[], displayMath: string[], bold: boolean, italic: boolean): void {
	for (const c of elements(el)) {
		switch (c.name) {
			case "w:r": {
				const rPr = child(c, "w:rPr");
				const b = rPr ? (child(rPr, "w:b") ? on(child(rPr, "w:b"), "w:val") : bold) : bold;
				const i = rPr ? (child(rPr, "w:i") ? on(child(rPr, "w:i"), "w:val") : italic) : italic;
				const align = child(rPr, "w:vertAlign")?.attrs["w:val"];
				const vert = align === "superscript" ? { vert: "sup" as const } : align === "subscript" ? { vert: "sub" as const } : {};
				for (const part of elements(c)) {
					if (part.name === "w:t") segments.push({ text: rawText(part), bold: b, italic: i, ...vert });
					else if (part.name === "w:tab") segments.push({ text: "\t", bold: b, italic: i });
					else if (part.name === "w:br" || part.name === "w:cr") segments.push({ text: "\n", bold: false, italic: false });
					else if (part.name === "w:noBreakHyphen") segments.push({ text: "-", bold: b, italic: i, ...vert });
					else if (part.name === "w:drawing" || part.name === "w:pict" || part.name === "w:object" || part.name === "mc:AlternateContent") {
						// A text box's paragraphs follow the paragraph that anchors it;
						// a picture is only counted. Of a choice and its fallback, one.
						const owner = part.name === "mc:AlternateContent" ? alternateParts(part).find((alt) => descendants(alt, "w:txbxContent").length > 0) : part;
						const boxes = owner ? descendants(owner, "w:txbxContent") : [];
						if (boxes.length > 0) for (const box of boxes) docxBlocks(box, ctx, ctx.floating);
						else if (part.name !== "mc:AlternateContent" || descendants(part, "w:drawing").length || descendants(part, "w:pict").length) ctx.images++;
					}
				}
				break;
			}
			case "m:oMath": {
				const math = equation(c, false);
				if (math) segments.push({ text: math, bold: false, italic: false, raw: true });
				break;
			}
			case "m:oMathPara": {
				const math = equation(c, true);
				if (math) displayMath.push(math);
				break;
			}
			case "w:del": case "w:moveFrom": case "w:pPr": case "w:rPr": case "w:commentRangeStart": case "w:commentRangeEnd":
				break;
			case "mc:AlternateContent":
				for (const part of alternateParts(c)) {
					const before = segments.length + displayMath.length;
					docxInline(part, ctx, segments, displayMath, bold, italic);
					if (segments.length + displayMath.length > before) break;
				}
				break;
			default:
				// w:hyperlink, w:ins, w:smartTag, w:sdt/w:sdtContent, w:fldSimple, w:moveTo …
				docxInline(c, ctx, segments, displayMath, bold, italic);
		}
	}
}

function docxTable(tbl: XmlElement, ctx: DocxContext): string {
	const rows: string[][] = [];
	for (const tr of children(tbl, "w:tr")) {
		const row: string[] = [];
		for (const tc of children(tr, "w:tc")) {
			const blocks: Block[] = [];
			docxBlocks(tc, ctx, blocks);
			const merged = path(tc, "w:tcPr", "w:vMerge");
			row.push(merged && merged.attrs["w:val"] !== "restart" ? "" : blocks.map((b) => b.text.replace(/^#+\s*/, "")).join("\n"));
			const span = Number(path(tc, "w:tcPr", "w:gridSpan")?.attrs["w:val"] ?? 1);
			for (let s = 1; s < Math.min(span, 64); s++) row.push("");
		}
		rows.push(row);
	}
	return tableMarkdown(rows);
}

// ── PowerPoint ────────────────────────────────────────────────────────────

function relationships(zip: ZipReader, part: string): Map<string, { target: string; type: string }> {
	const slash = part.lastIndexOf("/");
	const dir = part.slice(0, slash);
	const rels = parsePart(zip, `${dir}/_rels/${part.slice(slash + 1)}.rels`);
	const out = new Map<string, { target: string; type: string }>();
	for (const rel of children(child(rels, "Relationships"), "Relationship")) {
		const target = rel.attrs.Target ?? "";
		if (rel.attrs.TargetMode === "External") continue;
		out.set(rel.attrs.Id ?? "", { target: resolvePart(dir, target), type: rel.attrs.Type ?? "" });
	}
	return out;
}

function resolvePart(dir: string, target: string): string {
	const parts = target.startsWith("/") ? [] : dir.split("/").filter(Boolean);
	for (const piece of target.split("/")) {
		if (!piece || piece === ".") continue;
		if (piece === "..") parts.pop();
		else parts.push(piece);
	}
	return parts.join("/");
}

function pptxToMarkdown(zip: ZipReader): OfficeMarkdown {
	const presentation = parsePart(zip, "ppt/presentation.xml");
	const list = path(presentation, "p:presentation", "p:sldIdLst");
	if (!presentation || !list) throw new OfficeDocumentError("This file is damaged or is not a PowerPoint presentation.");
	const rels = relationships(zip, "ppt/presentation.xml");
	const counter = { images: 0 };
	const sections: string[] = [];
	let number = 0;
	for (const id of children(list, "p:sldId")) {
		const target = rels.get(id.attrs["r:id"] ?? "")?.target;
		if (!target || !zip.has(target)) continue;
		number++;
		if (id.attrs.show === "0") continue;
		const slide = parsePart(zip, target);
		const tree = path(slide, "p:sld", "p:cSld", "p:spTree");
		const title: string[] = [];
		const blocks: string[] = [];
		if (tree) pptxShapes(tree, title, blocks, counter);
		const notesPart = [...relationships(zip, target).values()].find((r) => r.type.endsWith("/notesSlide"))?.target;
		const notes = notesPart ? pptxNotes(parsePart(zip, notesPart)) : "";
		const heading = title.join(" ").replace(/\s+/g, " ").trim();
		const body = [heading ? `## ${heading}` : "", ...blocks, notes ? `**Notes:** ${notes}` : ""].filter(Boolean).join("\n\n");
		sections.push(`--- Slide ${number} ---${body ? `\n\n${body}` : ""}`);
	}
	return { markdown: sections.join("\n\n").trim(), images: counter.images };
}

function placeholderType(shape: XmlElement): string | undefined {
	const nv = child(shape, "p:nvSpPr") ?? child(shape, "p:nvGraphicFramePr") ?? child(shape, "p:nvPicPr");
	const ph = path(nv, "p:nvPr", "p:ph");
	return ph ? (ph.attrs.type ?? "body") : undefined;
}

function pptxShapes(tree: XmlElement, title: string[], blocks: string[], counter: { images: number }): void {
	for (const el of elements(tree)) {
		switch (el.name) {
			case "p:sp": {
				const type = placeholderType(el);
				if (type === "sldNum" || type === "dt" || type === "ftr" || type === "hdr") break;
				const text = pptxTextBody(child(el, "p:txBody"), type !== undefined && type !== "title" && type !== "ctrTitle" && type !== "subTitle");
				if (!text) break;
				if (type === "title" || type === "ctrTitle") title.push(text.replace(/\n+/g, " "));
				else blocks.push(text);
				break;
			}
			case "p:grpSp":
				pptxShapes(el, title, blocks, counter);
				break;
			case "p:graphicFrame": {
				const tbl = path(el, "a:graphic", "a:graphicData", "a:tbl");
				if (tbl) {
					const rows = children(tbl, "a:tr").map((tr) => children(tr, "a:tc").map((tc) => pptxTextBody(child(tc, "a:txBody"), false)));
					const table = tableMarkdown(rows);
					if (table) blocks.push(table);
				} else counter.images++;
				break;
			}
			case "p:pic":
				counter.images++;
				break;
			case "mc:AlternateContent":
				for (const part of alternateParts(el)) {
					const before = title.length + blocks.length;
					pptxShapes(part, title, blocks, counter);
					if (title.length + blocks.length > before) break;
				}
				break;
		}
	}
}

/** A text frame's paragraphs; bullets where the frame is a body placeholder
 * (bulleted by default) or the paragraph sets its own bullet. */
function pptxTextBody(body: XmlElement | undefined, bulletedByDefault: boolean): string {
	if (!body) return "";
	const lines: string[] = [];
	for (const p of children(body, "a:p")) {
		const segments: Segment[] = [];
		const display: string[] = [];
		pptxInline(p, segments, display);
		const text = inlineMarkdown(segments).replace(/\s+$/g, "").trim();
		if (!text && display.length === 0) continue;
		const pPr = child(p, "a:pPr");
		const level = Math.max(0, Math.min(8, Number(pPr?.attrs.lvl ?? 0)));
		const bullet = child(pPr, "a:buNone") ? false : child(pPr, "a:buChar") || child(pPr, "a:buAutoNum") ? true : bulletedByDefault;
		const numbered = !!child(pPr, "a:buAutoNum");
		if (text) lines.push(bullet ? `${"  ".repeat(level)}${numbered ? "1." : "-"} ${text.replace(/\n/g, " ")}` : text);
		lines.push(...display);
	}
	return lines.join("\n");
}

function pptxInline(el: XmlElement, segments: Segment[], display: string[]): void {
	for (const c of elements(el)) {
		if (c.name === "a:r" || c.name === "a:fld") {
			if (c.name === "a:fld" && /slidenum/i.test(c.attrs.type ?? "")) continue;
			const rPr = child(c, "a:rPr");
			const t = child(c, "a:t");
			// baseline is the run's raise in thousandths of a percent: "30000" superscript, "-25000" subscript.
			const baseline = Number(rPr?.attrs.baseline ?? 0);
			const vert = baseline > 0 ? { vert: "sup" as const } : baseline < 0 ? { vert: "sub" as const } : {};
			if (t) segments.push({ text: rawText(t), bold: rPr?.attrs.b === "1", italic: rPr?.attrs.i === "1", ...vert });
		} else if (c.name === "a:br") segments.push({ text: "\n", bold: false, italic: false });
		else if (c.name === "mc:AlternateContent") {
			for (const part of alternateParts(c)) {
				const before = segments.length + display.length;
				pptxInline(part, segments, display);
				if (segments.length + display.length > before) break;
			}
		} else if (c.name === "a14:m") {
			for (const math of elements(c)) {
				if (math.name === "m:oMathPara") { const latex = equation(math, true); if (latex) display.push(latex); }
				else if (math.name === "m:oMath") { const latex = equation(math, false); if (latex) segments.push({ text: latex, bold: false, italic: false, raw: true }); }
			}
		}
	}
}

function pptxNotes(notes: XmlElement | undefined): string {
	const tree = path(notes, "p:notes", "p:cSld", "p:spTree");
	if (!tree) return "";
	const parts: string[] = [];
	for (const sp of descendants(tree, "p:sp")) {
		if (placeholderType(sp) !== "body") continue;
		const text = pptxTextBody(child(sp, "p:txBody"), false);
		if (text) parts.push(text.replace(/\n+/g, " "));
	}
	return parts.join(" ").trim();
}
