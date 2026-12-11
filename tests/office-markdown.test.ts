import assert from "node:assert/strict";
import { test } from "node:test";
import { convertOfficeDocument, officeKindOf, OfficeDocumentError, ommlToLatex, parseXml } from "../src/agent/subagents/office-markdown.ts";
import { makeDocx, makePptx, makeZip, shape } from "./office-zip.ts";

const run = (text: string, props = "") => `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ""}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const para = (inner: string, pPr = "") => `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ""}${inner}</w:p>`;

test("the kind comes from the extension, and only for a ZIP", () => {
	const zip = makeZip({ "a.txt": "x" });
	assert.equal(officeKindOf("Notes.DOCX", zip), "docx");
	assert.equal(officeKindOf("deck.pptx", zip), "pptx");
	assert.equal(officeKindOf("old.doc", zip), null);
	assert.equal(officeKindOf("fake.docx", new TextEncoder().encode("hello")), null);
});

test("Word: headings by style name, lists, bold and italic, tables", () => {
	const styles = `<w:styles xmlns:w="x"><w:style w:type="paragraph" w:styleId="1"><w:name w:val="heading 1"/></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/></w:style></w:styles>`;
	const numbering = `<w:numbering xmlns:w="x"><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl><w:lvl w:ilvl="1"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum><w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>`;
	const body = [
		para(run("第一章 热力学"), '<w:pStyle w:val="1"/>'),
		para(run("Energy is ") + run("conserved", "<w:b/>") + run(" in an ") + run("isolated", "<w:i/>") + run(" system.")),
		para(run("Second level"), '<w:pStyle w:val="Heading2"/>'),
		para(run("first point"), '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>'),
		para(run("nested point"), '<w:numPr><w:ilvl w:val="1"/><w:numId w:val="1"/></w:numPr>'),
		para(run("step one"), '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr>'),
		`<w:tbl><w:tr><w:tc>${para(run("Quantity"))}</w:tc><w:tc>${para(run("Unit"))}</w:tc></w:tr><w:tr><w:tc>${para(run("Work | W"))}</w:tc><w:tc>${para(run("J"))}</w:tc></w:tr></w:tbl>`,
		para(`<w:r><w:drawing/></w:r>`),
	].join("");
	const out = convertOfficeDocument(makeDocx(body, { "word/styles.xml": styles, "word/numbering.xml": numbering }), "docx");
	assert.equal(out.images, 1);
	assert.equal(out.markdown, [
		"# 第一章 热力学",
		"Energy is **conserved** in an *isolated* system.",
		"## Second level",
		"- first point\n  - nested point\n1. step one",
		"| Quantity | Unit |\n| --- | --- |\n| Work \\| W | J |",
	].join("\n\n"));
});

test("Word: a table cell keeps its cells when a backslash precedes a pipe, and its LaTeX as written", () => {
	const frac = `<m:oMath><m:f><m:num><m:r><m:t>a</m:t></m:r></m:num><m:den><m:r><m:t>b</m:t></m:r></m:den></m:f></m:oMath>`;
	const body = `<w:tbl><w:tr><w:tc>${para(run("Path"))}</w:tc><w:tc>${para(run("Ratio"))}</w:tc></w:tr><w:tr><w:tc>${para(run("C:\\dir\\|x"))}</w:tc><w:tc>${para(frac)}</w:tc></w:tr></w:tbl>`;
	const out = convertOfficeDocument(makeDocx(body), "docx");
	// C:\dir\|x → C:\dir\\\|x: the doubled backslash reads as one, the pipe stays escaped.
	assert.equal(out.markdown, "| Path | Ratio |\n| --- | --- |\n| C:\\dir\\\\\\|x | $\\frac{a}{b}$ |");
});

test("Word: superscript and subscript text runs keep their position as <sup>/<sub>", () => {
	const sup = '<w:vertAlign w:val="superscript"/>';
	const sub = '<w:vertAlign w:val="subscript"/>';
	const body = [
		para(run("E = mc") + run("2", sup) + run(", water is H") + run("2", sub) + run("O")),
		para(run("x") + run("i", sub) + run("+", sub) + run("1", sub) + run(" and the 1") + run("st", `<w:b/>${sup}`) + run(" law") + run("a&lt;b", sup) + run("1", '<w:vertAlign w:val="baseline"/>')),
	].join("");
	const out = convertOfficeDocument(makeDocx(body), "docx");
	assert.equal(out.markdown, [
		"E = mc<sup>2</sup>, water is H<sub>2</sub>O",
		"x<sub>i+1</sub> and the 1<sup>**st**</sup> law<sup>a&lt;b</sup>1",
	].join("\n\n"));
});

test("Word: equations become LaTeX, inline and display", () => {
	const frac = `<m:f><m:num><m:r><m:t>a</m:t></m:r></m:num><m:den><m:r><m:t>b</m:t></m:r></m:den></m:f>`;
	const sup = `<m:sSup><m:e><m:r><m:t>x</m:t></m:r></m:e><m:sup><m:r><m:t>2</m:t></m:r></m:sup></m:sSup>`;
	const body = [
		para(run("Ratio ") + `<m:oMath>${frac}</m:oMath>` + run(" here.")),
		para(`<m:oMathPara><m:oMath><m:r><m:t>E=m</m:t></m:r><m:sSup><m:e><m:r><m:t>c</m:t></m:r></m:e><m:sup><m:r><m:t>2</m:t></m:r></m:sup></m:sSup></m:oMath></m:oMathPara>`),
		para(`<m:oMath><m:nary><m:naryPr><m:chr m:val="∑"/></m:naryPr><m:sub><m:r><m:t>i=1</m:t></m:r></m:sub><m:sup><m:r><m:t>n</m:t></m:r></m:sup><m:e>${sup}</m:e></m:nary></m:oMath>`),
	].join("");
	const out = convertOfficeDocument(makeDocx(body), "docx");
	assert.equal(out.markdown, "Ratio $\\frac{a}{b}$ here.\n\n$$E=mc^{2}$$\n\n$\\sum_{i=1}^{n} x^{2}$");
});

test("OMML pieces: roots, delimiters, functions, Greek, limits, matrices", () => {
	const latex = (xml: string) => ommlToLatex(parseXml(`<m:oMath>${xml}</m:oMath>`).children[0] as never).replace(/\s+/g, " ").trim();
	assert.equal(latex(`<m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/><m:e><m:r><m:t>x</m:t></m:r></m:e></m:rad>`), "\\sqrt{x}");
	assert.equal(latex(`<m:rad><m:deg><m:r><m:t>3</m:t></m:r></m:deg><m:e><m:r><m:t>y</m:t></m:r></m:e></m:rad>`), "\\sqrt[3]{y}");
	assert.equal(latex(`<m:d><m:dPr><m:begChr m:val="["/><m:endChr m:val="]"/></m:dPr><m:e><m:r><m:t>a,b</m:t></m:r></m:e></m:d>`), "\\left[a,b\\right]");
	assert.equal(latex(`<m:func><m:fName><m:r><m:t>sin</m:t></m:r></m:fName><m:e><m:r><m:t>θ</m:t></m:r></m:e></m:func>`), "\\sin {\\theta}");
	assert.equal(latex(`<m:limLow><m:e><m:r><m:t>lim</m:t></m:r></m:e><m:lim><m:r><m:t>n→∞</m:t></m:r></m:lim></m:limLow>`), "\\lim_{n\\to \\infty }");
	assert.equal(latex(`<m:m><m:mr><m:e><m:r><m:t>1</m:t></m:r></m:e><m:e><m:r><m:t>0</m:t></m:r></m:e></m:mr><m:mr><m:e><m:r><m:t>0</m:t></m:r></m:e><m:e><m:r><m:t>1</m:t></m:r></m:e></m:mr></m:m>`), "\\begin{matrix}1 & 0 \\\\ 0 & 1\\end{matrix}");
});

test("PowerPoint: slides in order with titles, bullets, tables and notes", () => {
	const ap = (text: string, pPr = "") => `<a:p>${pPr}<a:r><a:t>${text}</a:t></a:r></a:p>`;
	const table = `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="4" name="t"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><a:graphic><a:graphicData><a:tbl><a:tr><a:tc><a:txBody>${ap("x")}</a:txBody></a:tc><a:tc><a:txBody>${ap("y")}</a:txBody></a:tc></a:tr><a:tr><a:tc><a:txBody>${ap("1")}</a:txBody></a:tc><a:tc><a:txBody>${ap("2")}</a:txBody></a:tc></a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
	const deck = makePptx([
		{ tree: shape("ctrTitle", [ap("Thermodynamics")]) + shape("subTitle", [ap("Lecture 3")]) },
		{ tree: shape("title", [ap("Laws")]) + shape(null, [ap("Energy is conserved"), ap("Entropy grows", '<a:pPr lvl="1"/>')].map((p) => p)) + shape("body", [ap("First law"), ap("ΔU = Q − W", '<a:pPr lvl="1"/>')]) + `<p:pic/>`, notes: "Stress the sign convention." },
		{ tree: shape("title", [ap("Data")]) + table + shape("sldNum", [ap("3")]) },
	]);
	const out = convertOfficeDocument(deck, "pptx");
	assert.equal(out.images, 1);
	assert.equal(out.markdown, [
		"--- Slide 1 ---\n\n## Thermodynamics\n\nLecture 3",
		"--- Slide 2 ---\n\n## Laws\n\nEnergy is conserved\nEntropy grows\n\n- First law\n  - ΔU = Q − W\n\n**Notes:** Stress the sign convention.",
		"--- Slide 3 ---\n\n## Data\n\n| x | y |\n| --- | --- |\n| 1 | 2 |",
	].join("\n\n"));
});

test("PowerPoint: raised and lowered runs keep their position as <sup>/<sub>", () => {
	const r = (text: string, rPr = "") => `<a:r>${rPr}<a:t>${text}</a:t></a:r>`;
	const ap = (...runs: string[]) => `<a:p>${runs.join("")}</a:p>`;
	const deck = makePptx([{ tree: shape(null, [
		ap(r("E = mc"), r("2", '<a:rPr lang="en-US" baseline="30000"/>'), r(", water is H"), r("2", '<a:rPr baseline="-25000"/>'), r("O")),
		ap(r("the 1"), r("st", '<a:rPr b="1" baseline="30000"/>'), r(" law"), r("1", '<a:rPr baseline="0"/>')),
	]) }]);
	const out = convertOfficeDocument(deck, "pptx");
	assert.equal(out.markdown, "--- Slide 1 ---\n\nE = mc<sup>2</sup>, water is H<sub>2</sub>O\nthe 1<sup>**st**</sup> law1");
});

test("a broken or foreign archive is refused with a readable error", () => {
	assert.throws(() => convertOfficeDocument(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]), "docx"), OfficeDocumentError);
	assert.throws(() => convertOfficeDocument(makeZip({ "readme.txt": "hi" }), "docx"), /not a Word document/);
	assert.throws(() => convertOfficeDocument(makeZip({ "readme.txt": "hi" }), "pptx"), /not a PowerPoint presentation/);
});

test("the XML parser decodes entities and keeps CDATA", () => {
	const root = parseXml(`<?xml version="1.0"?><!-- c --><a x="1 &amp; 2"><b>&lt;tag&gt; &#x4E2D;&#25991;</b><![CDATA[<raw>]]></a>`);
	const a = root.children[0] as { attrs: Record<string, string>; children: unknown[] };
	assert.equal(a.attrs.x, "1 & 2");
	assert.deepEqual((a.children[0] as { children: string[] }).children, ["<tag> 中文"]);
	assert.equal(a.children[1], "<raw>");
});
