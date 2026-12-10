/**
 * SKILLS (core/skills.ts, agent/skills.ts, agent/tools/skills.ts): the
 * catalog under src/agent/prompts/skills/, the load_skill tool (dedupe
 * against the record and within the turn, unknown names, compaction), its
 * place in every tutor registry, the shared fragment's composition and the
 * status row. Runs under an isolated LH_DATA_DIR.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, describe, it } from "node:test";

const TMP_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "lh-skills-"));
process.env.LH_DATA_DIR = TMP_DATA;
process.env.LH_AUTH_FILE = path.join(TMP_DATA, "auth.json");
fs.writeFileSync(process.env.LH_AUTH_FILE, "{}\n");

import type { LhMessage } from "../src/core/native-messages.ts";
const { SKILLS, parseSkill } = await import("../src/agent/skills.ts");
const { loadSkillTool } = await import("../src/agent/tools/skills.ts");
const { tutorTools } = await import("../src/agent/tools/tutor.ts");
const { loadedSkills, LOAD_SKILL_TOOL } = await import("../src/core/skills.ts");
const { listSourceSegments } = await import("../src/agent/prompt-segments.ts");
const { CONVERSATION_TOOL_NAMES } = await import("../src/agent/teacher-agent.ts");
const { toolRowWords } = await import("../components/tool-row-words.ts");
const { QUIET_TOOLS } = await import("../components/tool-run-groups.ts");

after(() => fs.rmSync(TMP_DATA, { recursive: true, force: true }));

const SUBJECTS = ["biology", "chemistry", "computing", "economics", "foreign-language", "history-social-science", "math", "native-language", "philosophy-logic", "physics"];
const LEARNERS = ["learner-adult", "learner-advanced", "learner-anxious", "learner-child", "learner-exam-prep", "learner-gaps", "learner-switcher", "learner-teen", "learner-undergrad"];

function result(id: string, details: unknown, isError = false): LhMessage {
	return { id, role: "toolResult", toolCallId: id, toolName: LOAD_SKILL_TOOL, content: [{ type: "text", text: "…" }], details, isError, timestamp: 0 } as unknown as LhMessage;
}
function user(id: string): LhMessage {
	return { id, role: "user", content: "hi", timestamp: 0 } as unknown as LhMessage;
}
function compaction(id: string, firstKeptMessageId: string): LhMessage {
	return { id, role: "custom", customType: "compaction", content: "summary", display: false, details: { firstKeptMessageId }, timestamp: 0 } as unknown as LhMessage;
}

function storeWith(messages: LhMessage[]) {
	return { getChat: () => ({ messages }) } as never;
}
async function run(tool: ReturnType<typeof loadSkillTool>, names: string[]) {
	const res = await tool.execute("call", { names } as never);
	const text = res.content.map((c) => (c.type === "text" ? c.text : "")).join("");
	return { text, details: res.details as { ok?: boolean; loaded?: string[]; alreadyLoaded?: string[] }, isError: (res as { isError?: boolean }).isError === true };
}

describe("the skill catalog", () => {
	it("ships every approved subject and learner type", () => {
		assert.deepEqual(SKILLS.map((s) => s.name), [...SUBJECTS, ...LEARNERS].sort());
	});

	it("every skill has a description, three sections, and defers to the method", () => {
		for (const skill of SKILLS) {
			assert.ok(skill.description.length > 20, skill.name);
			for (const section of ["## Assess", "## Teach", "## Practice"]) assert.ok(skill.body.includes(section), `${skill.name}: ${section}`);
			assert.match(skill.body, /method wins any conflict/, skill.name);
			const words = skill.body.split(/\s+/).length;
			assert.ok(words >= 250 && words <= 550, `${skill.name}: ${words} words`);
		}
	});

	it("rejects malformed files", () => {
		assert.throws(() => parseSkill("x.md", "no front matter"), /front matter/);
		assert.throws(() => parseSkill("x.md", "---\nname: y\ndescription: d\n---\nbody"), /match the file name/);
		assert.throws(() => parseSkill("x.md", "---\nname: x\n---\nbody"), /description/);
		assert.deepEqual(parseSkill("x.md", "---\nname: x\ndescription: d\n---\n\nbody\n"), { name: "x", description: "d", body: "body" });
	});
});

describe("load_skill", () => {
	it("lists the catalog in its description, split into subjects and learner types", () => {
		const tool = loadSkillTool({ chatId: "c", chatStore: storeWith([]) });
		assert.ok(tool.description.includes("Subjects:\n- biology:"));
		assert.ok(tool.description.includes("Learner types:\n- learner-adult:"));
		assert.ok(!tool.description.split("Learner types:")[0]!.includes("- learner-"));
	});

	it("returns the bodies of several skills at once", async () => {
		const tool = loadSkillTool({ chatId: "c", chatStore: storeWith([]) });
		const { text, details } = await run(tool, ["math", "learner-child"]);
		assert.deepEqual(details, { ok: true, loaded: ["math", "learner-child"], alreadyLoaded: [] });
		assert.ok(text.includes("# Mathematics") && text.includes("# Learner: child"));
	});

	it("skips skills already loaded in the record and earlier this turn", async () => {
		const ctx = { chatId: "c", chatStore: storeWith([result("r1", { ok: true, loaded: ["physics"], alreadyLoaded: [] })]) };
		const first = await run(loadSkillTool(ctx), ["physics", "learner-teen"]);
		assert.deepEqual(first.details, { ok: true, loaded: ["learner-teen"], alreadyLoaded: ["physics"] });
		assert.ok(!first.text.includes("# Physics"));
		// A rebuilt registry on the same turn context (an auto mode switch) still knows.
		const second = await run(loadSkillTool(ctx), ["learner-teen"]);
		assert.deepEqual(second.details, { ok: true, loaded: [], alreadyLoaded: ["learner-teen"] });
	});

	it("refuses unknown names without loading anything", async () => {
		const ctx = { chatId: "c", chatStore: storeWith([]) };
		const res = await run(loadSkillTool(ctx), ["math", "astrology"]);
		assert.equal(res.isError, true);
		assert.match(res.text, /Unknown skill: astrology/);
		assert.deepEqual((await run(loadSkillTool(ctx), ["math"])).details.loaded, ["math"]);
	});

	it("is a tutor tool, reserved, and a quiet row", () => {
		assert.ok("load_skill" in tutorTools({ chatId: "c", chatStore: storeWith([]) as never, search: () => null }));
		assert.ok((CONVERSATION_TOOL_NAMES as readonly string[]).includes("load_skill"));
		assert.ok(QUIET_TOOLS.has("load_skill"));
		assert.deepEqual(toolRowWords("load_skill", { names: ["math", "learner-child"] }, true), { verb: "Loading skill", target: "math, learner-child" });
		assert.deepEqual(toolRowWords("load_skill", { names: ["math"] }, false), { verb: "Loaded skill", target: "math" });
	});
});

describe("the loaded-skills fold", () => {
	it("reads clean results only", () => {
		const messages = [
			result("r1", { ok: true, loaded: ["math"], alreadyLoaded: [] }),
			result("r2", { ok: true, loaded: ["physics"], alreadyLoaded: [] }, true),
			result("r3", { tool: "load_skill", problems: ["x"] }),
		];
		assert.deepEqual([...loadedSkills(messages)], ["math"]);
	});

	it("forgets skills a compaction cut dropped", () => {
		const messages = [
			result("r1", { ok: true, loaded: ["math"], alreadyLoaded: [] }),
			user("u1"),
			result("r2", { ok: true, loaded: ["learner-child"], alreadyLoaded: [] }),
			compaction("m1", "u1"),
		];
		assert.deepEqual([...loadedSkills(messages)], ["learner-child"]);
	});
});

describe("the skills fragment", () => {
	it("composes for every agent that carries the tutor tools, never intake", () => {
		for (const agent of ["prober", "teacher", "practice", "ask", "auto"] as const) {
			assert.ok(listSourceSegments(agent).some((s) => s.path === "shared/47-skills.md"), agent);
		}
		assert.ok(!listSourceSegments("intake").some((s) => s.path === "shared/47-skills.md"));
	});
});
